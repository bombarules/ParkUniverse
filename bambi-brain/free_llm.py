"""
Free-model path for Bambi brain: any OpenAI-compatible chat API (Groq by default; also Gemini's
OpenAI endpoint or a local Ollama). The brain calls the Park Universe MCP tools itself, plus a
small Denver-weather tool from the free US National Weather Service API, a calendar tool,
and a free web_lookup tool (Groq compound model, else Wikipedia).
"""
from __future__ import annotations

import asyncio
import json
import re
import logging
import os
import time
from typing import Any

import httpx

log = logging.getLogger("bambi.free")

LLM_URL = os.getenv("LLM_BASE_URL", "https://api.groq.com/openai/v1").rstrip("/")
LLM_KEY = os.getenv("LLM_API_KEY", "")
LLM_MODEL = os.getenv("LLM_MODEL", "openai/gpt-oss-120b")
# Free limits are per model, so a busy minute on one model can roll over to another.
LLM_FALLBACK_MODEL = os.getenv("LLM_FALLBACK_MODEL", "openai/gpt-oss-20b")
# Third free Groq model (its own per-minute limit), then an optional second free provider such as
# Cerebras, Google Gemini or OpenRouter (any OpenAI-compatible API; add its key to keys.txt to turn it on).
LLM_EXTRA_MODELS = [m.strip() for m in os.getenv("LLM_EXTRA_MODELS", "qwen/qwen3.8-27b").split(",") if m.strip()]
BACKUP_URL = os.getenv("BACKUP_LLM_BASE_URL", "https://api.cerebras.ai/v1").rstrip("/")
BACKUP_KEY = os.getenv("BACKUP_LLM_API_KEY", "")
BACKUP_MODEL = os.getenv("BACKUP_LLM_MODEL", "gpt-oss-120b")
TZ_NAME = os.getenv("BAMBI_TZ", "America/Denver")
TOOL_CHARS = int(os.getenv("BAMBI_TOOL_CHARS", "1800"))       # free-19: was 2500
HISTORY_TURNS = int(os.getenv("BAMBI_HISTORY_TURNS", "6"))     # free-19: user+assistant messages kept
MAX_OUT_TOKENS = int(os.getenv("BAMBI_MAX_OUT_TOKENS", "500"))  # free-19: was 700; Groq counts it against the limit
GROQ_REASONING = os.getenv("BAMBI_GROQ_EFFORT", os.getenv("BAMBI_GROQ_REASONING", "low"))       # gpt-oss thinks less: faster, fewer tokens
PU_MCP_URL = os.getenv("PU_MCP_URL", "")
PU_MCP_KEY = os.getenv("PU_MCP_KEY", "")
MAX_ROUNDS = int(os.getenv("BAMBI_MAX_TOOL_ROUNDS", "4"))
LLM_TIMEOUT = float(os.getenv("BAMBI_LLM_TIMEOUT", "9"))          # Groq answers in about 1 s; 9 s means stuck
BACKUP_TIMEOUT = float(os.getenv("BACKUP_LLM_TIMEOUT", "7"))      # Gemini backup: give up fast, it once hung 15 s
GEMINI_EFFORT = os.getenv("BAMBI_GEMINI_EFFORT", "low")

_http = httpx.AsyncClient(timeout=40)
_tools_cache: list[dict] | None = None

# One or more calendar links (Google "secret address in iCal format", Outlook ICS), separated by spaces or
# commas, plus an optional second variable. Never logged: the links are secrets.
CALENDAR_URLS = [u.strip().replace("webcal://", "https://")
                 for u in re.split(r"[\s,]+", os.getenv("CALENDAR_ICS_URL", "") + " " + os.getenv("CALENDAR_ICS_URL_2", ""))
                 if u.strip()]
CALENDAR_URL = " ".join(CALENDAR_URLS)
CALENDAR_TOOL = {"type": "function", "function": {
    "name": "calendar",
    "description": "D's calendar events (Mountain time): today by default, or the next few days.",
    "parameters": {"type": "object", "properties": {
        "days": {"type": "integer", "description": "How many days to include, starting today (1 = today only, max 14)."}}}}}

WEATHER_TOOL = {"type": "function", "function": {
    "name": "denver_weather",
    "description": "Today's and tonight's Denver forecast from the National Weather Service (Fahrenheit).",
    "parameters": {"type": "object", "properties": {}}}}


WEB_LOOKUP = os.getenv("WEB_LOOKUP", "on").lower() not in ("off", "0", "no")
WEB_MODEL = os.getenv("WEB_MODEL", "")   # optional Groq search model; free accounts get 404
WEB_TOOL = {"type": "function", "function": {
    "name": "web_lookup",
    "description": "Search the internet for current facts, news, sports results, prices or anything not about the parks crew. Use it instead of guessing; answer from the results.",
    "parameters": {"type": "object", "properties": {
        "question": {"type": "string", "description": "The question to look up, in plain words."}},
        "required": ["question"]}}}


NEWS_TOOL = {"type": "function", "function": {
    "name": "world_news",
    "description": "Latest news headlines from BBC, NPR and Google News, updated live. Use for 'what's the news', world or US news, or news about a topic, place or person.",
    "parameters": {"type": "object", "properties": {
        "topic": {"type": "string", "description": "Optional topic, e.g. 'Ukraine', 'Denver', 'stock market'. Leave out for top world headlines."}}}}}

NEWS_FEEDS = [("BBC", "https://feeds.bbci.co.uk/news/world/rss.xml"),
              ("NPR", "https://feeds.npr.org/1004/rss.xml"),
              ("Google News", "https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en")]


async def _rss(source: str, url: str, limit: int = 6) -> list[tuple[float, str]]:
    import xml.etree.ElementTree as ET
    from email.utils import parsedate_to_datetime
    r = await _http.get(url, headers={"User-Agent": "Mozilla/5.0 bambi-brain"}, timeout=6, follow_redirects=True)
    out = []
    for it in ET.fromstring(r.content).iter("item"):
        title = (it.findtext("title") or "").strip()
        if not title:
            continue
        try:
            ts = parsedate_to_datetime(it.findtext("pubDate") or "").timestamp()
        except Exception:
            ts = 0.0
        desc = re.sub(r"<[^>]+>", "", it.findtext("description") or "").strip()
        line = f"{title} ({source})" + (f": {desc[:160]}" if desc and source != "Google News" else "")
        out.append((ts, line))
        if len(out) >= limit:
            break
    return out


async def _news(topic: str = "") -> str:
    from urllib.parse import quote_plus
    topic = (topic or "").strip()[:80]
    feeds = ([("Google News", f"https://news.google.com/rss/search?q={quote_plus(topic)}+when:2d&hl=en-US&gl=US&ceid=US:en")]
             if topic else NEWS_FEEDS)
    results = await asyncio.gather(*(_rss(n, u) for n, u in feeds), return_exceptions=True)
    items = [x for r in results if isinstance(r, list) for x in r]
    if not items:
        return "News feeds are not reachable right now."
    items.sort(key=lambda x: -x[0])
    seen, lines = set(), []
    for ts, line in items:
        key = line.split(" (")[0][:40].lower()
        if key in seen:
            continue
        seen.add(key)
        age = f"{int((time.time() - ts) // 3600)}h ago, " if ts else ""
        lines.append(f"- {age}{line}")
        if len(lines) >= 10:
            break
    return ("Headlines right now (" + time.strftime("%B %d, %Y") + "):\n" + "\n".join(lines))[:2500]


MORNING_TOOL = {"type": "function", "function": {
    "name": "morning_briefing",
    "description": "Everything for 'good morning' or a morning briefing in one call: Denver weather, snow alerts, what's due or overdue this week, the parks that most need the crew, and today's reminders.",
    "parameters": {"type": "object", "properties": {}}}}

STORM_TOOL = {"type": "function", "function": {
    "name": "storm_check",
    "description": "Snow storm check: National Weather Service winter alerts and snow in the Denver forecast, the crew's storm checklist, parks with mailboxes to clear, and the latest storm logged in Park Universe.",
    "parameters": {"type": "object", "properties": {}}}}

REMIND_TOOL = {"type": "function", "function": {
    "name": "set_reminder",
    "description": "Set a timer or reminder, e.g. 'remind me at 2 to test backflow' or 'set a timer for 10 minutes'. Give either at (local Mountain time) or in_minutes. Bambi says it the next time anyone talks to it after that time (and sends a phone alert if set up).",
    "parameters": {"type": "object", "properties": {
        "what": {"type": "string", "description": "What to remind about, short, e.g. 'test backflow'."},
        "at": {"type": "string", "description": "Local time as HH:MM 24-hour (e.g. '14:00' for 2 PM) or 'YYYY-MM-DD HH:MM'. 'At 2' during work hours means 14:00."},
        "in_minutes": {"type": "integer", "minimum": 1, "maximum": 10080, "description": "For timers: minutes from now."}},
        "required": ["what"]}}}

TAKE_NOTE_TOOL = {"type": "function", "function": {
    "name": "take_note",
    "description": "Save a voice note, e.g. 'take a note: the gate code at Founders changed', 'note that we need more ice melt', 'remember that ...'.",
    "parameters": {"type": "object", "properties": {
        "text": {"type": "string", "description": "The note in the speaker's own words, cleaned up into one or two sentences."}},
        "required": ["text"]}}}

NOTES_TOOL = {"type": "function", "function": {
    "name": "notes",
    "description": "Read back saved voice notes (newest first), find notes about something, or delete one. E.g. 'read my notes', 'what did I note about Founders', 'delete the note about ice melt'.",
    "parameters": {"type": "object", "properties": {
        "about": {"type": "string", "description": "Words to look for in the notes. Leave out for the latest notes."},
        "delete": {"type": "string", "description": "Words from the note to delete. Only when they clearly ask to delete."}}}}}

LIST_REMIND_TOOL = {"type": "function", "function": {
    "name": "reminders",
    "description": "List the reminders and timers still waiting, or cancel one by words from it.",
    "parameters": {"type": "object", "properties": {
        "cancel": {"type": "string", "description": "Words from the reminder to cancel. Leave out to just list."}}}}}

STORM_WORDS = re.compile(r"winter storm|blizzard|ice storm|winter weather|snow squall|freezing rain|heavy snow", re.I)
SNOW_FORECAST = re.compile(r"\bsnow\b", re.I)
DEFAULT_CHECKLIST = ("Load ice melt and check how many bags are left. Fuel and test the snow blowers and plow. "
                     "Shovels, scrapers and spreaders on the trucks. Start the storm in Park Universe so clearing is tracked. "
                     "Clear school routes, ramps and the mailbox parks first. Log crew hours and ice melt bags for each park.")


def _now():
    import datetime as dt
    from zoneinfo import ZoneInfo
    return dt.datetime.now(ZoneInfo(TZ_NAME))


def _checklist() -> str:
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "persona", "storm-checklist.txt")
    try:
        text = " ".join(open(p, encoding="utf-8").read().split())
        return text or DEFAULT_CHECKLIST
    except OSError:
        return DEFAULT_CHECKLIST


# ---- reminders (saved in the cache folder so they survive a restart) --------------
REMIND_FILE = os.path.join(os.path.dirname(os.getenv("PU_CACHE_FILE", "/app/cache/pu-cache.json")), "reminders.json")
NTFY_TOPIC = os.getenv("NTFY_TOPIC", "")      # optional: phone pop-ups through the free ntfy app
NTFY_URL = os.getenv("NTFY_URL", "https://ntfy.sh").rstrip("/")
try:
    _reminders: list = json.load(open(REMIND_FILE))
except Exception:
    _reminders = []
_storm_note: dict = {}   # {"id":..., "text":..., "said": bool}


NOTES_FILE = os.path.join(os.path.dirname(REMIND_FILE), "notes.json")
try:
    _notes: list = json.load(open(NOTES_FILE))
except Exception:
    _notes = []


def _save_notes() -> None:
    try:
        os.makedirs(os.path.dirname(NOTES_FILE), exist_ok=True)
        json.dump(_notes, open(NOTES_FILE + ".tmp", "w"), ensure_ascii=False, indent=1)
        os.replace(NOTES_FILE + ".tmp", NOTES_FILE)
    except Exception as e:
        log.warning("notes save failed: %s", e)


def _take_note(text: str) -> str:
    text = " ".join((text or "").split())[:500]
    if not text:
        return "No note text given."
    now = _now()
    _notes.append({"at": now.strftime("%Y-%m-%d %H:%M"), "text": text})
    _save_notes()
    return f"Saved note {len(_notes)}: {text}"


def _list_notes(about: str = "", delete: str = "") -> str:
    def match(words, n):
        t = n["text"].lower()
        return all(w in t for w in words.lower().split() if len(w) > 2)
    if delete:
        hits = [n for n in _notes if match(delete, n)]
        if not hits:
            return "No note matches that."
        _notes.remove(hits[-1])
        _save_notes()
        return "Deleted the note: " + hits[-1]["text"]
    pick = [n for n in _notes if match(about, n)] if about else list(_notes)
    if not pick:
        return "No notes found." if about else "There are no notes yet."
    pick = pick[::-1][:6]
    return f"{len(_notes)} notes saved. Newest first:\n" + "\n".join(f"{n['at']}: {n['text']}" for n in pick)


def _save_reminders() -> None:
    try:
        os.makedirs(os.path.dirname(REMIND_FILE), exist_ok=True)
        json.dump(_reminders, open(REMIND_FILE + ".tmp", "w"))
        os.replace(REMIND_FILE + ".tmp", REMIND_FILE)
    except Exception as e:
        log.warning("reminder save failed: %s", e)


def _set_reminder(what: str, at: str = "", in_minutes: int | None = None) -> str:
    import datetime as dt
    what = (what or "").strip()[:120]
    if not what:
        return "No reminder text given."
    now = _now()
    when = None
    if in_minutes:
        when = now + dt.timedelta(minutes=int(in_minutes))
    elif at:
        a = at.strip().upper().replace(".", "")
        for fmt in ("%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M", "%H:%M", "%I:%M %p", "%I %p", "%I:%M%p", "%I%p", "%H"):
            try:
                t = dt.datetime.strptime(a, fmt)
                break
            except ValueError:
                t = None
        if t is None:
            return "I couldn't understand that time. Say it like 2 PM or 14:00."
        if t.year > 1900:
            when = t.replace(tzinfo=now.tzinfo)
        else:
            hour = t.hour
            if 1 <= hour <= 6 and "M" not in a:
                hour += 12                                  # "at 2" on a work crew means 2 PM
            when = now.replace(hour=hour, minute=t.minute, second=0, microsecond=0)
            if when <= now:
                when = when + dt.timedelta(days=1)
    else:
        return "When should I remind you? Give a time or minutes."
    _reminders.append({"id": f"r{int(time.time()*1000)}", "what": what, "due": when.timestamp(),
                       "label": when.strftime("%a %I:%M %p").replace(" 0", " "), "said": False, "pushed": False})
    _save_reminders()
    return f"Reminder set for {when.strftime('%A at %I:%M %p').replace(' 0', ' ')}: {what}."


def _list_reminders(cancel: str = "") -> str:
    global _reminders
    waiting = [r for r in _reminders if not r["said"]]
    if cancel:
        words = cancel.lower().split()
        hit = [r for r in waiting if all(w in r["what"].lower() for w in words)] or \
              [r for r in waiting if any(w in r["what"].lower() for w in words)]
        if not hit:
            return "No waiting reminder matches that."
        _reminders = [r for r in _reminders if r["id"] != hit[0]["id"]]
        _save_reminders()
        return f"Cancelled the reminder to {hit[0]['what']}."
    if not waiting:
        return "No reminders waiting."
    return "Waiting reminders: " + "; ".join(f"{r['label']}: {r['what']}" for r in sorted(waiting, key=lambda r: r["due"]))


def due_notes() -> str:
    """Spoken lead-in for reminders that came due and the storm alert not yet said. Marks them said."""
    now = time.time()
    out = []
    due = [r for r in _reminders if not r["said"] and r["due"] <= now]
    for r in sorted(due, key=lambda r: r["due"]):
        out.append(f"Reminder from {r['label'].split(' ', 1)[-1]}: {r['what']}.")
        r["said"] = True
    if due:
        _reminders[:] = [r for r in _reminders if not r["said"] or r["due"] > now - 86400]
        _save_reminders()
    if _storm_note.get("text") and not _storm_note.get("said"):
        out.append("Heads up: " + _storm_note["text"] + " Ask me for the storm checklist.")
        _storm_note["said"] = True
    return " ".join(out)


def due_notes_reminders_only() -> str:
    _storm_note["said"] = True if _storm_note.get("text") else _storm_note.get("said", False)
    return due_notes()


async def _push(title: str, text: str) -> None:
    if not NTFY_TOPIC:
        return
    try:
        await _http.post(f"{NTFY_URL}/{NTFY_TOPIC}", content=text.encode("utf-8"),
                         headers={"Title": title, "Tags": "bell"})
    except Exception as e:
        log.warning("phone alert failed: %s", e)


def _real_snow(d: str) -> bool:
    """Snow worth a heads-up: likely, heavy, an inch amount, or a 50%+ chance. Not 'slight chance' or 'little or no'."""
    if not SNOW_FORECAST.search(d):
        return False
    inches = re.search(r"\d+\s*(to\s*\d+\s*)?inch", d, re.I)
    if re.search(r"little or no snow|slight chance", d, re.I) and not inches:
        return False
    pct = re.search(r"precipitation is (\d+)%", d)
    return bool(inches or re.search(r"snow likely|heavy snow", d, re.I) or (pct and int(pct.group(1)) >= 50))


async def _storm_alerts() -> tuple[str, str]:
    """(id, spoken text) for active NWS winter alerts or snow in the next two forecast periods; ('', '') if none."""
    h = {"User-Agent": "bambi-brain (parks crew speaker)", "Accept": "application/geo+json"}
    a = (await _http.get("https://api.weather.gov/alerts/active", params={"point": "39.7392,-104.9903"}, headers=h)).json()
    hits = [f["properties"] for f in a.get("features", []) if STORM_WORDS.search(f["properties"].get("event", ""))]
    if hits:
        p = hits[0]
        text = (p.get("headline") or f"The Weather Service has a {p.get('event')}").strip().rstrip(".") + "."
        return p.get("id", text), text[:300]
    pt = (await _http.get("https://api.weather.gov/points/39.7392,-104.9903", headers=h)).json()
    f = (await _http.get(pt["properties"]["forecast"], headers=h)).json()
    for per in f["properties"]["periods"][:3]:
        d = per.get("detailedForecast", "")
        if _real_snow(d):
            return "fc-" + per.get("startTime", "")[:10], (f"Snow is in the forecast. {per['name']}: {d}"[:300]).rstrip(".") + "."
    return "", ""


async def alert_loop() -> None:
    """Every 15 minutes: send phone alerts for reminders that came due, and every 30 minutes check for snow storms."""
    n = 0
    while True:
        try:
            now = time.time()
            for r in _reminders:
                if not r.get("pushed") and r["due"] <= now:
                    r["pushed"] = True
                    _save_reminders()
                    await _push("Bambi reminder", r["what"])
            if n % 2 == 0:
                sid, text = await _storm_alerts()
                if sid and sid != _storm_note.get("id"):
                    _storm_note.clear()
                    _storm_note.update({"id": sid, "text": text, "said": False})
                    await _push("Bambi snow alert", text + " Storm checklist: " + _checklist())
                elif not sid:
                    _storm_note.clear()
        except Exception as e:
            log.info("alert check skipped: %s", e)
        n += 1
        await asyncio.sleep(int(os.getenv("BAMBI_ALERT_SECONDS", "60")) if any(not r["said"] for r in _reminders) else 900)


async def _storm_check() -> str:
    parts = []
    try:
        sid, text = await _storm_alerts()
        parts.append(text or "No winter storm alerts or snow in the Denver forecast right now.")
    except Exception as e:
        parts.append(f"Weather alerts unavailable ({e}).")
    parts.append("Storm checklist: " + _checklist())
    try:
        parts.append("Park Universe storm info: " + await _pu_call("work", {"section": "storm"}))
    except Exception as e:
        saved = _cache_get("work", {"section": "storm"})
        if saved:
            parts.append(saved)
    return "\n".join(parts)[:TOOL_CHARS + 800]


_brief = {"alert": False}


async def _morning() -> str:
    async def safe(label, coro):
        try:
            return f"{label}: {await coro}"
        except Exception as e:
            return f"{label}: unavailable ({e})"
    jobs = [safe("Weather", _weather()),
            safe("What's due", _pu_call("work", {"section": "due", "days": 7})),
            safe("Parks needing attention", _pu_call("parks_needing_attention", {"limit": 3}))]
    res = await asyncio.gather(*jobs)
    try:
        sid, text = await _storm_alerts()
        _brief["alert"] = bool(text)
        if text:
            res.append("Snow alert: " + text + " Storm checklist: " + _checklist())
        else:
            res.append("Snow alert: NONE. Do not say snow alert; mention any snow chance only with the weather.")
    except Exception:
        pass
    today = _now().date()
    import datetime as dt
    mine = [r for r in _reminders if not r["said"] and dt.datetime.fromtimestamp(r["due"], _now().tzinfo).date() == today]
    if mine:
        res.append("Today's reminders: " + "; ".join(f"{r['label']}: {r['what']}" for r in mine))
    if CALENDAR_URL:
        try:
            res.append("Calendar today: " + await _calendar(1))
        except Exception:
            pass
    return "\n".join(res)[:TOOL_CHARS + 1500]


# Backup copy of Park Universe answers, used when Park Universe can't be reached.
CACHE_FILE = os.getenv("PU_CACHE_FILE", "/app/cache/pu-cache.json")
REFRESH_TOOLS = ["open_work", "week_summary", "parks_needing_attention", "supplies", "properties",
                 "runs", "safety_checks", "recent_reports"]
NO_CACHE = {"log_problem", "create_task"}
try:
    _cache: dict = json.load(open(CACHE_FILE))
except Exception:
    _cache = {}


def _cache_key(name: str, args: dict) -> str:
    return name + json.dumps(args or {}, sort_keys=True)


def _cache_put(name: str, args: dict, text: str) -> None:
    import datetime as dt
    from zoneinfo import ZoneInfo
    now = dt.datetime.now(ZoneInfo("America/Denver")).strftime("%b %d %I:%M %p")
    _cache[_cache_key(name, args)] = {"t": now, "text": text}
    try:
        os.makedirs(os.path.dirname(CACHE_FILE), exist_ok=True)
        tmp = CACHE_FILE + ".tmp"
        json.dump(_cache, open(tmp, "w"))
        os.replace(tmp, CACHE_FILE)
    except Exception as e:
        log.warning("cache save failed: %s", e)


def _cache_get(name: str, args: dict) -> str | None:
    hit = _cache.get(_cache_key(name, args)) or (_cache.get(_cache_key(name, {})) if args else None)
    if hit:
        return f"(Park Universe is offline. Saved copy from {hit['t']}.) " + hit["text"]
    return None


async def refresh_loop() -> None:
    """Every hour, save fresh copies of the main Park Universe answers."""
    while True:
        if PU_MCP_URL and PU_MCP_KEY:
            for name in REFRESH_TOOLS:
                try:
                    await _pu_call(name, {})
                except Exception as e:
                    log.info("refresh %s skipped: %s", name, e)
                await asyncio.sleep(2)
        await asyncio.sleep(int(os.getenv("PU_REFRESH_SECONDS", "3600")))


def _drop_empty(x):
    """Remove null / empty fields from tool results (free-19: fewer tokens, nothing the model could say)."""
    if isinstance(x, dict):
        return {k: _drop_empty(v) for k, v in x.items() if v not in (None, "", [], {})}
    if isinstance(x, list):
        return [_drop_empty(v) for v in x]
    return x


async def _pu_call(name: str, args: dict) -> str:
    res = await _mcp("tools/call", {"name": name, "arguments": args})
    if res.get("isError"):
        raise RuntimeError("; ".join(c.get("text", "") for c in res.get("content", [])))
    if isinstance(res.get("structuredContent"), (dict, list)):   # compact JSON = fewer tokens
        text = json.dumps(_drop_empty(res["structuredContent"]), separators=(",", ":"), ensure_ascii=False)
    else:
        text = "\n".join(c.get("text", "") for c in res.get("content", []))
    text = text[:TOOL_CHARS]
    if name not in NO_CACHE:
        _cache_put(name, args, text)
    return text


async def _mcp(method: str, params: dict | None = None) -> Any:
    r = await _http.post(PU_MCP_URL, headers={"Authorization": f"Bearer {PU_MCP_KEY}",
                                              "Accept": "application/json, text/event-stream"},
                         json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}})
    r.raise_for_status()
    body = r.json()
    if "error" in body:
        raise RuntimeError(body["error"].get("message", "MCP error"))
    return body["result"]


async def tools() -> list[dict]:
    global _tools_cache
    if _tools_cache is None:
        out = [MORNING_TOOL, WEATHER_TOOL, STORM_TOOL, REMIND_TOOL, LIST_REMIND_TOOL, TAKE_NOTE_TOOL, NOTES_TOOL, NEWS_TOOL] + \
              ([CALENDAR_TOOL] if CALENDAR_URL else []) + ([WEB_TOOL] if WEB_LOOKUP else [])
        if PU_MCP_URL and PU_MCP_KEY:
            try:
                listed = (await _mcp("tools/list"))["tools"]
                _cache_put("__tools__", {}, json.dumps(listed))
            except Exception as e:
                saved = _cache.get(_cache_key("__tools__", {}))
                log.warning("tools/list failed, using saved list (%s): %s", bool(saved), e)
                listed = json.loads(saved["text"]) if saved else []
            for t in listed:
                out.append({"type": "function", "function": {
                    "name": t["name"], "description": t.get("description", ""),
                    "parameters": t.get("inputSchema") or {"type": "object", "properties": {}}}})
            if not listed:      # try again on the next question
                return [_compact_tool(t) for t in out]
        _tools_cache = [_compact_tool(t) for t in out]
        log.info("tool list: %d tools, %d chars", len(_tools_cache), len(json.dumps(_tools_cache)))
    return _tools_cache


def _short(text: str, n: int) -> str:
    """First sentence, cut at a word boundary to about n characters."""
    text = " ".join((text or "").split())
    first = re.split(r"(?<=[.!?])\s", text, 1)[0]
    if len(first) <= n:
        return first.rstrip(".")
    return text[:n].rsplit(" ", 1)[0].rstrip(",;:(")


# free-19: every question sends the whole tool list, so keep it small: short descriptions, no min/max/defaults.
TOOL_DESC_CHARS = int(os.getenv("BAMBI_TOOL_DESC_CHARS", "110"))
PARAM_DESC_CHARS = int(os.getenv("BAMBI_PARAM_DESC_CHARS", "45"))
_KEEP_PARAM_DESC = {"at", "priority", "section", "days", "status", "question", "topic", "what", "in_minutes"}


def _compact_tool(t: dict) -> dict:
    f = t["function"]
    params = f.get("parameters") or {"type": "object", "properties": {}}
    props = {}
    for k, v in (params.get("properties") or {}).items():
        p = {x: v[x] for x in ("type", "enum", "items") if x in v}
        if k in _KEEP_PARAM_DESC and v.get("description"):
            p["description"] = _short(v["description"], PARAM_DESC_CHARS)
        props[k] = p or {"type": "string"}
    np = {"type": "object", "properties": props}
    if params.get("required"):
        np["required"] = params["required"]
    return {"type": "function", "function": {"name": f["name"], "description": _short(f.get("description", ""), TOOL_DESC_CHARS),
                                             "parameters": np}}


async def _weather() -> str:
    h = {"User-Agent": "bambi-brain (parks crew speaker)", "Accept": "application/geo+json"}
    p = (await _http.get("https://api.weather.gov/points/39.7392,-104.9903", headers=h)).json()
    f = (await _http.get(p["properties"]["forecast"], headers=h)).json()
    return " ".join(f"{x['name']} ({'high' if x.get('isDaytime') else 'low'} {x.get('temperature')} degrees): {x['detailedForecast']}"
                    for x in f["properties"]["periods"][:3])


async def _calendar(days: int = 1) -> str:
    import datetime as dt
    from zoneinfo import ZoneInfo
    import icalendar, recurring_ical_events
    days = max(1, min(int(days or 1), 14))
    tz = ZoneInfo("America/Denver")
    start = dt.datetime.now(tz).replace(hour=0, minute=0, second=0, microsecond=0)
    end = start + dt.timedelta(days=days)
    async def one(i: int, url: str) -> list:
        try:
            r = await _http.get(url, follow_redirects=True, timeout=8)
            r.raise_for_status()
            return list(recurring_ical_events.of(icalendar.Calendar.from_ical(r.content)).between(start, end))
        except Exception as e:      # never log the link itself
            log.warning("calendar %d of %d failed: %s", i + 1, len(CALENDAR_URLS), type(e).__name__)
            return None
    found = await asyncio.gather(*(one(i, u) for i, u in enumerate(CALENDAR_URLS)))
    if all(f is None for f in found):
        return "The calendar could not be reached right now."
    found = [f or [] for f in found]

    def key(ev):
        t = ev.get("DTSTART").dt
        return t.astimezone(tz) if isinstance(t, dt.datetime) else dt.datetime.combine(t, dt.time(0), tz)
    lines, seen = [], set()
    for ev in sorted((e for f in found for e in f), key=key):
        t = ev.get("DTSTART").dt
        when = (t.astimezone(tz).strftime("%a %b %d %I:%M %p") if isinstance(t, dt.datetime)
                else t.strftime("%a %b %d") + " all day")
        loc = f" at {ev.get('LOCATION')}" if ev.get("LOCATION") else ""
        line = f"{when}: {ev.get('SUMMARY', 'Busy')}{loc}"
        if line not in seen:        # same meeting on both calendars: say it once
            seen.add(line)
            lines.append(line)
    return "\n".join(lines[:25]) or "No events in that time."


async def _ddg(question: str) -> str:
    """Free web search with no key: DuckDuckGo's plain HTML page, top results' titles and snippets."""
    import html as _html
    r = await _http.get("https://html.duckduckgo.com/html/", params={"q": question, "kl": "us-en"},
                        headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                                               "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"},
                        timeout=6, follow_redirects=True)
    page = r.text
    clean = lambda x: _html.unescape(re.sub(r"<[^>]+>", "", x)).strip()
    titles = [clean(t) for t in re.findall(r'class="result__a"[^>]*>(.*?)</a>', page, re.S)]
    snips = [clean(t) for t in re.findall(r'class="result__snippet"[^>]*>(.*?)</a>', page, re.S)]
    out = [f"- {t}: {sn}" for t, sn in zip(titles, snips) if sn][:5]
    return "\n".join(out)


async def _web(question: str) -> str:
    """Free web answer: DuckDuckGo results, else Wikipedia (optionally a Groq search model first)."""
    question = (question or "").strip()[:300]
    if not question:
        return "No question given."
    if WEB_MODEL and LLM_KEY and "groq.com" in LLM_URL:
        try:
            r = await _http.post(f"{LLM_URL}/chat/completions", headers={"Authorization": f"Bearer {LLM_KEY}"},
                                 json={"model": WEB_MODEL, "max_tokens": 400, "messages": [{"role": "user",
                                       "content": question + "\nAnswer with the facts in 2 or 3 short sentences."}]},
                                 timeout=8)
            if r.status_code == 200:
                text = (r.json()["choices"][0]["message"].get("content") or "").strip()
                if text:
                    return text[:TOOL_CHARS]
            log.warning("web model %s: %s", r.status_code, r.text[:200])
        except Exception as e:
            log.warning("web model failed: %s", e)
    try:
        found = await _ddg(question)
        if found:
            log.info("web search: %d chars from DuckDuckGo", len(found))
            return ("Web search results (today is " + time.strftime("%B %d, %Y") + "):\n" + found)[:1500]
        log.warning("DuckDuckGo gave no results")
    except Exception as e:
        log.warning("DuckDuckGo failed: %s", e)
    # free-19: DuckDuckGo blocks this PC, so also search Google News (free RSS, current) next to Wikipedia.
    async def wiki() -> str:
        h = {"User-Agent": "bambi-brain (parks crew speaker)"}
        s = (await _http.get("https://en.wikipedia.org/w/api.php", headers=h, params={
            "action": "query", "list": "search", "srsearch": question, "srlimit": 1, "format": "json"}, timeout=6)).json()
        hits = s.get("query", {}).get("search", [])
        if not hits:
            return ""
        title = hits[0]["title"].replace(" ", "_")
        summ = (await _http.get(f"https://en.wikipedia.org/api/rest_v1/page/summary/{title}", headers=h, timeout=6)).json()
        return "From Wikipedia (may be out of date): " + summ.get("extract", "")[:700]

    async def gnews() -> str:
        from urllib.parse import quote_plus
        items = await _rss("Google News", "https://news.google.com/rss/search?q=" + quote_plus(question) +
                           "&hl=en-US&gl=US&ceid=US:en", limit=6)
        items.sort(key=lambda x: -x[0])
        return ("Recent news headlines (newest first):\n" + "\n".join(
            time.strftime("%b %d %Y", time.localtime(ts)) + ": " + line for ts, line in items)) if items else ""

    res = await asyncio.gather(gnews(), wiki(), return_exceptions=True)
    parts = [r for r in res if isinstance(r, str) and r]
    for r in res:
        if isinstance(r, Exception):
            log.warning("web fallback failed: %r", r)
    if not parts:
        return "Nothing found online."
    return (f"Today is {time.strftime('%B %d, %Y')}. " + "\n".join(parts))[:1500]


async def _run_tool(name: str, args: dict) -> str:
    try:
        if name == "denver_weather":
            return await _weather()
        if name == "calendar":
            return await _calendar(args.get("days", 1))
        if name == "world_news":
            return await _news(args.get("topic", "") or "")
        if name == "web_lookup":
            return await _web(args.get("question", ""))
        if name == "morning_briefing":
            return await _morning()
        if name == "storm_check":
            return await _storm_check()
        if name == "set_reminder":
            return _set_reminder(args.get("what", ""), args.get("at", "") or "", args.get("in_minutes"))
        if name == "take_note":
            return _take_note(args.get("text", ""))
        if name == "notes":
            return _list_notes(args.get("about", "") or "", args.get("delete", "") or "")
        if name == "reminders":
            return _list_reminders(args.get("cancel", "") or "")
        return await _pu_call(name, args)
    except Exception as e:  # use the saved copy, else tell the model so it says it can't confirm
        log.error("tool %s failed: %s", name, e)
        saved = None if name in NO_CACHE else _cache_get(name, args)
        return saved or f"Tool failed: {e}"


_SENT = re.compile(r"(?<=[.!?])\s*(?=[A-Z0-9])")
MAX_SENTENCES = int(os.getenv("BAMBI_MAX_SENTENCES", "4"))


def _tidy(text: str, limit: int = MAX_SENTENCES) -> str:
    """Spoken answers: drop a repeated second take and keep at most a few sentences."""
    out: list[str] = []
    seen: set[str] = set()
    for sent in _SENT.split(text):
        key = " ".join(sent.lower().split()[:5])
        if not sent.strip() or key in seen:
            continue
        # a sentence that restarts the same topic as the first one means the model answered twice
        if out and " ".join(sent.lower().split()[:2]) == " ".join(out[0].lower().split()[:2]):
            break
        seen.add(key)
        out.append(sent.strip())
        if len(out) >= limit:
            break
    return " ".join(out)


_cooldown: dict[str, float] = {}     # model -> time it can be tried again
_retry_at: dict[str, float] = {}     # when each rate-limited model said it frees up
_dead: set[str] = set()              # models this account can't use (404 / not found)


def _for_gemini(body: dict) -> dict:
    """Gemini wants a thought signature on earlier tool calls; calls made by another model have none."""
    msgs = []
    for m in body.get("messages", []):
        if m.get("tool_calls"):
            m = {**m, "tool_calls": [c if c.get("extra_content") else
                 {**c, "extra_content": {"google": {"thought_signature": "skip_thought_signature_validator"}}}
                 for c in m["tool_calls"]]}
        msgs.append(m)
    return {**body, "messages": msgs}


def _candidates() -> list[tuple[str, str, str]]:
    """(url, key, model) in order of preference; models resting after a rate limit go last."""
    # free-18: the other Groq models (about 1 s, own per-minute limits) before the slower backup provider.
    out = [(LLM_URL, LLM_KEY, m) for m in [LLM_MODEL, LLM_FALLBACK_MODEL, *LLM_EXTRA_MODELS] if m]
    if BACKUP_KEY and BACKUP_MODEL:
        out.append((BACKUP_URL, BACKUP_KEY, BACKUP_MODEL))
    seen, uniq = set(), []
    for c in out:
        if c[2] not in seen and c[2] not in _dead:
            seen.add(c[2]); uniq.append(c)
    now = time.time()
    return [c for c in uniq if _cooldown.get(c[2], 0) <= now] + \
           sorted([c for c in uniq if _cooldown.get(c[2], 0) > now], key=lambda c: _cooldown[c[2]])


async def _post_llm(body: dict) -> httpx.Response:
    """Free tiers have small per-minute limits, counted per model. On a limit, go straight to the next free model
    (another Groq model, then the backup provider if one is set) instead of waiting, and rest that model a while."""
    r = None
    tries = 0
    for url, key, model in _candidates():
        for again in range(2):
            tries += 1
            try:
                r = await _http.post(f"{url}/chat/completions", json={**(_for_gemini(body) if "googleapis" in url else body), "model": model, **({"reasoning_effort": GEMINI_EFFORT} if "googleapis" in url and GEMINI_EFFORT else {}), **({"reasoning_effort": GROQ_REASONING} if "groq.com" in url and "gpt-oss" in model and GROQ_REASONING else {})},
                                     headers={"Authorization": f"Bearer {key}"}, timeout=LLM_TIMEOUT if url == LLM_URL else BACKUP_TIMEOUT)
            except httpx.HTTPError as e:
                log.warning("%s unreachable or too slow: %r", model, e)
                _cooldown[model] = time.time() + 120
                r = None
                break
            if r.status_code in (413, 429):
                try:
                    wait = float(r.headers.get("retry-after", "5"))
                except ValueError:
                    wait = 5.0
                m_ = re.search(r"try again in (?:(\d+)h)?(?:(\d+)m)?([\d.]+)s", r.text)
                if m_:
                    wait = max(wait, int(m_.group(1) or 0) * 3600 + int(m_.group(2) or 0) * 60 + float(m_.group(3)))
                if "(TPD)" in r.text or "(RPD)" in r.text or "per day" in r.text:
                    wait = max(wait, 900)   # daily cap: skip this model for a while instead of retrying every question
                _cooldown[model] = time.time() + max(wait, 20)
                _retry_at[model] = time.time() + wait      # the real wait the provider asked for
                log.warning("free limit hit on %s (%s, wait %.1fs), trying the next model", model, r.status_code, wait)
                if wait <= 2 and again == 0 and r.status_code == 429:
                    await asyncio.sleep(wait + 0.3)
                    continue
                break
            if r.status_code in (401, 403, 404) or (r.status_code == 400 and "model" in r.text.lower() and "not" in r.text.lower()):
                _dead.add(model)
                log.warning("model %s not available (%s): %s", model, r.status_code, r.text[:200])
                break
            if r.status_code >= 400:
                log.warning("model %s error %s: %s", model, r.status_code, " ".join(r.text.split())[:400])
                break
            if tries > 1:
                log.info("answered by %s", model)
            return r
    # free-18: every model busy this minute. If the soonest one frees up within a few seconds, wait for it
    # once instead of saying sorry (a 5 s pause beats no answer).
    groq = [m for m in [LLM_MODEL, LLM_FALLBACK_MODEL, *LLM_EXTRA_MODELS] if m and m not in _dead]
    if groq:
        m = min(groq, key=lambda x: _retry_at.get(x, 0))
        wait = _retry_at.get(m, 0) - time.time()
        if 0 < wait <= float(os.getenv("BAMBI_MAX_LIMIT_WAIT", "6")):
            log.info("all free models busy; waiting %.1fs for %s", wait, m)
            await asyncio.sleep(wait + 0.3)
            try:
                r2 = await _http.post(f"{LLM_URL}/chat/completions", json={**body, "model": m, **({"reasoning_effort": GROQ_REASONING} if "gpt-oss" in m and GROQ_REASONING else {})},
                                      headers={"Authorization": f"Bearer {LLM_KEY}"}, timeout=LLM_TIMEOUT)
                if r2.status_code < 400:
                    log.info("answered by %s after waiting", m)
                    return r2
                r = r2
            except httpx.HTTPError as e:
                log.warning("%s still unreachable: %r", m, e)
    if r is None:
        raise RuntimeError("no model reachable")
    return r


SKILLS = (
    " SKILLS: Good morning or morning briefing: call morning_briefing; up to six short sentences: snow alert first only if"
    " the Snow alert line is not NONE, then Safety/High and overdue items, due this week, top parks to visit, weather, today's reminders."
    " Weather: name the period for each temperature (tonight's low, tomorrow's high); never mix periods."
    " Problem or task to log: repeat it back in one sentence and ask 'Should I log it?'; only after yes call create_task"
    " (Normal; High if urgent; Safety if someone could get hurt now). Say exactly what the result says; never claim it was logged otherwise."
    " Snow or storms: storm_check, read the checklist in order. Who's on site, crew check-ins, pools to visit: work section crew."
    " Reminders and timers: set_reminder ('at 2' = 14:00), confirm the time; list or cancel with reminders."
    " Reports: recent_reports or report. Numbers: week_summary, impact, open_work, park, park_visits, parks_needing_attention."
    " For voice notes ('take a note', 'note that', 'remember that') call take_note with their words and answer only"
    " 'Got it, noted.' For 'read my notes' or 'what did I note about X' call notes and read them back briefly, newest"
    " first, with the day; to delete a note call notes with delete, only when they ask."
    " News: world_news, three or four biggest stories, one neutral sentence each, naming the source (news is allowed),"
    " told as one short spoken paragraph."
    " Every answer is spoken aloud: plain sentences only, never bullets, dashes, numbered lists, headings or markdown,"
    " even when a tool result is a list.")
LONG_TOOLS = {"morning_briefing", "storm_check", "world_news"}
_THINK = re.compile(r"<think>.*?(</think>|$)", re.S)


# The speaker can't be woken by the server, so the 6 AM briefing is given with the first question after 6 AM
# (until noon), once a day. The date is saved so a restart doesn't repeat it.
BRIEF_FILE = os.path.join(os.path.dirname(CACHE_FILE), "last-briefing.txt")
BRIEF_FROM, BRIEF_UNTIL = int(os.getenv("BAMBI_BRIEF_HOUR", "6")), int(os.getenv("BAMBI_BRIEF_UNTIL", "12"))


def _briefing_due(now) -> bool:
    if not (BRIEF_FROM <= now.hour < BRIEF_UNTIL):
        return False
    try:
        return open(BRIEF_FILE).read().strip() != now.date().isoformat()
    except OSError:
        return True


def _briefing_given(now) -> None:
    try:
        os.makedirs(os.path.dirname(BRIEF_FILE), exist_ok=True)
        open(BRIEF_FILE, "w").write(now.date().isoformat())
    except OSError as e:
        log.warning("briefing date save failed: %s", e)


_MORNING_Q = re.compile(r"good morning|morning briefing|briefing", re.I)


async def answer(system: str, messages: list[dict]) -> str:
    now = _now()
    used: set[str] = set()
    extra = ""
    if _briefing_due(now):
        _briefing_given(now)
        q = messages[-1]["content"] if messages else ""
        if not _MORNING_Q.search(q):    # "good morning" already calls the briefing tool itself
            try:
                data = await asyncio.wait_for(_morning(), 12)
                used.add("morning_briefing")
                log.info("first question after %d AM: briefing added", BRIEF_FROM)
                extra = ("\n\nFIRST QUESTION OF THE DAY: begin with the morning briefing from this data (rules as for"
                         " morning_briefing, up to five short sentences), then say 'Now, your question:' and answer it."
                         "\nMORNING BRIEFING DATA:\n" + data)
            except Exception as e:
                log.info("morning briefing skipped: %s", e)
    # free-19: last few turns only (every token counts against the free per-minute limit)
    messages = messages[-HISTORY_TURNS:]
    while len(messages) > 1 and messages[0]["role"] != "user":
        messages = messages[1:]
    msgs: list[dict] = [{"role": "system", "content": system +
                         f"\n\nIt is now {now.strftime('%A %B %d, %Y, %I:%M %p')} Mountain time. The weather tool is denver_weather."
                         " For general facts or news use web_lookup."
                         " Give the facts only: no advice, pep talk or guesses about why, unless asked." + SKILLS + extra}] + messages
    tl = await tools()
    text = ""
    for _ in range(MAX_ROUNDS + 1):
        body: dict[str, Any] = {"model": LLM_MODEL, "messages": msgs, "temperature": 0.3, "max_tokens": MAX_OUT_TOKENS}
        if _ < MAX_ROUNDS:
            body["tools"] = tl
        t0 = time.time()
        r = await _post_llm(body)
        try:
            used_tok = r.json().get("usage", {}).get("prompt_tokens")
        except Exception:
            used_tok = None
        log.info("timing: model round %.1fs (prompt %s tokens)", time.time() - t0, used_tok)
        if r.status_code >= 400:
            log.error("LLM error %s: %s", r.status_code, r.text[:300])
            r.raise_for_status()
        m = r.json()["choices"][0]["message"]
        calls = m.get("tool_calls") or []
        if not calls:
            raw = _THINK.sub("", m.get("content") or "").strip()
            if "morning_briefing" in used and not _brief["alert"]:   # never call a slight chance an alert
                raw = re.sub(r"^\s*(heads up[,:]?\s*)?(there is |there are )?(no )?snow alerts?( today| right now| tonight)?\s*[:,.;-]?\s*", "", raw, flags=re.I)
                raw = raw[:1].upper() + raw[1:]
            text = _tidy(raw, (9 if extra else 7) if used & LONG_TOOLS else MAX_SENTENCES)
            break
        msgs.append({"role": "assistant", "content": m.get("content") or "", "tool_calls": calls})
        for c in calls:
            try:
                args = json.loads(c["function"].get("arguments") or "{}")
            except json.JSONDecodeError:
                args = {}
            log.info("tool: %s %s", c["function"]["name"], args)
            used.add(c["function"]["name"])
            msgs.append({"role": "tool", "tool_call_id": c["id"],
                         "content": await _run_tool(c["function"]["name"], args)})
    lead = due_notes() if "morning_briefing" not in used and "storm_check" not in used else due_notes_reminders_only()
    return (lead + " " + text).strip() if lead else text
