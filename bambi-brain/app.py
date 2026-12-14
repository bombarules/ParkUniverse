"""
Bambi brain: a small OpenAI-compatible endpoint that answers with Claude.

The open-source voice server (xiaozhi-esp32-server) does wake word follow-up,
speech-to-text and text-to-speech. It sends each finished question here as an
OpenAI-style /v1/chat/completions request. This service:

  1. replaces whatever system prompt the voice server sent with Bambi's persona
     (persona/bambi.md, re-read on every request so it can be edited live),
  2. asks Claude through the Anthropic SDK, with the Park Universe MCP server
     attached through the Claude API's MCP connector (Claude calls the tools itself),
  3. streams the answer back as OpenAI-style chunks, cleaned for speech.

Run:  uvicorn app:app --host 0.0.0.0 --port 8080
Env:  see .env.example. Never commit .env.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import time
import uuid
from pathlib import Path
from typing import Any, AsyncIterator

import anthropic
import free_llm
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse

log = logging.getLogger("bambi")
logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))

# ---- settings (all from the environment) ---------------------------------------------
PROVIDER = os.getenv("BAMBI_PROVIDER", "claude")       # "claude" or "free" (Groq / Gemini / Ollama)
MODEL = os.getenv("BAMBI_MODEL", "claude-sonnet-5-5")   # the model named in the original handoff
EFFORT = os.getenv("BAMBI_EFFORT", "low")                # low keeps spoken answers fast
MAX_TOKENS = int(os.getenv("BAMBI_MAX_TOKENS", "2000"))  # spoken answers are 1-3 sentences
PROXY_TOKEN = os.getenv("BAMBI_PROXY_TOKEN", "")         # the voice server sends this as its "api_key"
PU_MCP_URL = os.getenv("PU_MCP_URL", "")                 # Park Universe MCP URL WITHOUT ?key=
PU_MCP_KEY = os.getenv("PU_MCP_KEY", "")                 # sent as Authorization: Bearer
PERSONA_FILE = Path(os.getenv("BAMBI_PERSONA", Path(__file__).with_name("persona") / "bambi.md"))
MAX_HISTORY = int(os.getenv("BAMBI_MAX_HISTORY", "12"))  # messages of history to keep
WEB_SEARCH = os.getenv("BAMBI_WEB_SEARCH", "on") == "on"  # used only for the Denver weather

# Server-side refusal fallback exists for Sonnet/Opus/Fable, not for Haiku 5.5.
USE_FALLBACK = "haiku" not in MODEL
BETAS = ["server-side-fallback-2026-07-01"] if USE_FALLBACK else []
if PU_MCP_URL and PU_MCP_KEY:
    BETAS.append("mcp-client-2025-11-20")

client = anthropic.AsyncAnthropic() if PROVIDER == "claude" else None  # reads ANTHROPIC_API_KEY
app = FastAPI(title="Bambi brain")
# The phone app (Android WebView) calls from another origin, so allow cross-origin requests.
# The Bearer token check still guards every chat call.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def _start_refresh() -> None:
    if PROVIDER == "free":
        asyncio.create_task(free_llm.refresh_loop())
        asyncio.create_task(free_llm.alert_loop())


# ---- helpers ------------------------------------------------------------------------
def persona() -> str:
    try:
        return PERSONA_FILE.read_text(encoding="utf-8").strip()
    except OSError:
        log.error("persona file %s not found; using a minimal fallback", PERSONA_FILE)
        return "You are Bambi, a business-only voice assistant. Answer in one to three short spoken sentences, facts first."


def check_auth(authorization: str | None) -> None:
    if not PROXY_TOKEN:
        return  # open on a trusted LAN only; set BAMBI_PROXY_TOKEN before exposing it
    if authorization != f"Bearer {PROXY_TOKEN}":
        raise HTTPException(status_code=401, detail="bad token")


def text_of(content: Any) -> str:
    """OpenAI content may be a string or a list of parts."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return " ".join(p.get("text", "") for p in content if isinstance(p, dict) and p.get("type") == "text")
    return ""


def to_claude_messages(oa_messages: list[dict]) -> list[dict]:
    """Keep user/assistant turns only; drop the voice server's own system prompt and tool turns."""
    out: list[dict] = []
    for m in oa_messages:
        role = m.get("role")
        if role not in ("user", "assistant"):
            continue
        text = text_of(m.get("content")).strip()
        if not text:
            continue
        if out and out[-1]["role"] == role:          # Claude needs alternating roles
            out[-1]["content"] += "\n" + text
        else:
            out.append({"role": role, "content": text})
    while out and out[0]["role"] != "user":
        out.pop(0)
    out = out[-MAX_HISTORY:]
    while out and out[0]["role"] != "user":
        out.pop(0)
    return out or [{"role": "user", "content": "Hello"}]


# Symbols only. Bullet dashes are not stripped here: streamed chunks can start mid-line,
# so a leading "-" in a chunk may belong to a number like "40-45". The persona forbids lists.
_SPEECH_STRIP = re.compile(r"[*_#`>|~•●▪]")
_URL = re.compile(r"https?://\S+")


_ASCII = str.maketrans({"\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": ", ",
                        "\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "\u00a0": " ",
                        "\u202f": " ", "\u2009": " ", "\u2026": "..."})


_DEGREES = re.compile(r"\s*\u00b0\s*([FC])?\b")


def for_speech(text: str) -> str:
    """Belt and braces: the persona already forbids lists and symbols. Fancy dashes/quotes become plain ones."""
    text = _DEGREES.sub(lambda m: " degrees" + ({"C": " Celsius"}.get(m.group(1) or "", "")), text)
    return _URL.sub("", _SPEECH_STRIP.sub("", text.translate(_ASCII)))


def request_kwargs(messages: list[dict]) -> dict:
    kw: dict[str, Any] = dict(
        model=MODEL,
        max_tokens=MAX_TOKENS,
        system=[{"type": "text", "text": persona(), "cache_control": {"type": "ephemeral"}}],
        messages=messages,
        output_config={"effort": EFFORT},
        betas=BETAS,
    )
    if USE_FALLBACK:
        kw["fallbacks"] = "default"
    if "mcp-client-2025-11-20" in BETAS:
        kw["mcp_servers"] = [{
            "type": "url",
            "url": PU_MCP_URL,
            "name": "park-universe",
            "authorization_token": PU_MCP_KEY,
        }]
        kw["tools"] = [{"type": "mcp_toolset", "mcp_server_name": "park-universe"}]
    if WEB_SEARCH:
        kw.setdefault("tools", []).append({
            "type": "web_search_20260318", "name": "web_search", "max_uses": 1,
            "allowed_domains": ["weather.gov"],
            "user_location": {"type": "approximate", "city": "Denver", "region": "Colorado",
                              "country": "US", "timezone": "America/Denver"},
        })
    return kw


def chunk(cid: str, delta: dict, finish: str | None = None) -> str:
    body = {
        "id": cid, "object": "chat.completion.chunk", "created": int(time.time()), "model": MODEL,
        "choices": [{"index": 0, "delta": delta, "finish_reason": finish}],
    }
    return f"data: {json.dumps(body)}\n\n"


SORRY = "Sorry, I can't reach my data right now. D can confirm."
VERSION = "free-21"

# ---- background talk: the speaker hears crew chatter; skip it without a model call --------------
_KEYWORDS = set("""
weather crew park parks pool pools task tasks log report reports remind reminder reminders storm snow briefing
calendar search news who what when where how why which is are can could would will do does did tell say set add
read give show check find list start stop cancel update call open close any anything help bambi temperature
forecast rain wind due overdue schedule meeting time today tomorrow tonight week supplies safety
hi hello hey morning afternoon evening thanks thank goodbye bye yes yeah yep yup no nope ok okay sure correct
right please repeat again done
""".split())


def _stray_text(q: str) -> bool:
    q = q.strip()
    words = [w.split("'")[0] for w in re.findall(r"[a-z']+", q.lower())]
    if any(w in _KEYWORDS for w in words):
        return False
    return len(words) < 3 or q.endswith(("...", "â€¦"))


def is_stray(messages: list[dict]) -> bool:
    """True for chatter the speaker overheard: very short with no question/command word, or a trailing-off
    fragment ('Four of my five...') with no keyword. Greetings, yes/no and replies to Bambi's own question count.
    An ignored line gets no reply, so the voice server glues it to the next question; drop those lines here."""
    if not messages or messages[-1]["role"] != "user":
        return False
    if len(messages) >= 2 and messages[-2]["role"] == "assistant" and messages[-2]["content"].rstrip().endswith("?"):
        return False                                   # answering Bambi's question ("Founders", "the second one")
    lines = [ln for ln in messages[-1]["content"].split("\n") if ln.strip()]
    if lines and _stray_text(lines[-1]):
        return True
    keep = [ln for ln in lines if not _stray_text(ln)]
    if keep and len(keep) < len(lines):
        messages[-1]["content"] = "\n".join(keep)
    return False


# ---- routes -------------------------------------------------------------------------
@app.get("/health")
async def health() -> dict:
    if PROVIDER != "claude":
        return {"ok": True, "version": VERSION, "provider": "free", "model": free_llm.LLM_MODEL, "llm": free_llm.LLM_URL,
                "park_universe": bool(free_llm.PU_MCP_URL and free_llm.PU_MCP_KEY), "persona_chars": len(persona())}
    return {"ok": True, "provider": "claude", "model": MODEL, "effort": EFFORT, "park_universe": "mcp-client-2025-11-20" in BETAS,
            "persona_chars": len(persona())}


# ---- phone pairing: the phone gets the token with a 6-digit code shown on this PC ------
import secrets  # noqa: E402
from fastapi.responses import HTMLResponse  # noqa: E402

PAIR_TTL = 300          # a code lasts 5 minutes
PAIR_MAX_TRIES = 5      # wrong guesses before the code is thrown away
_pair: dict = {"code": None, "exp": 0.0, "tries": 0}


def _pair_is_local(request: Request) -> bool:
    """True only for direct calls to port 8080 on this PC, never via the gate/ngrok."""
    h = request.headers
    if h.get("x-forwarded-for") or h.get("x-forwarded-host") or h.get("x-forwarded-proto"):
        return False
    if any(k.lower().startswith("ngrok") for k in h.keys()):
        return False
    if "ngrok" in (h.get("host") or ""):
        return False
    return True


@app.get("/pair")
async def pair_page(request: Request):
    if not _pair_is_local(request):
        raise HTTPException(status_code=404, detail="Not Found")
    code = f"{secrets.randbelow(1_000_000):06d}"
    _pair.update(code=code, exp=time.time() + PAIR_TTL, tries=0)
    log.info("pairing code issued (valid %ss)", PAIR_TTL)
    html = (
        "<!doctype html><html><head><meta charset='utf-8'><title>Pair Bambi</title>"
        "<style>body{font-family:system-ui,sans-serif;text-align:center;padding:60px;background:#111;color:#eee}"
        "#c{font-size:96px;letter-spacing:12px;font-weight:700;margin:30px 0}</style></head><body>"
        "<h1>Bambi phone pairing</h1><p>Enter this code in the phone app:</p>"
        f"<div id='c'>{code}</div>"
        f"<p>Valid for {PAIR_TTL // 60} minutes, one use. Reload this page for a new code.</p>"
        "</body></html>"
    )
    return HTMLResponse(html, headers={"Cache-Control": "no-store"})


@app.post("/pair/new")
async def pair_new(authorization: str | None = Header(default=None)):
    """A device that already has the token makes a one-time code for a new phone (no PC step)."""
    check_auth(authorization)
    if not PROXY_TOKEN:
        raise HTTPException(status_code=503, detail="BAMBI_PROXY_TOKEN is not set")
    code = f"{secrets.randbelow(1_000_000):06d}"
    _pair.update(code=code, exp=time.time() + 600, tries=0)
    log.info("pairing code issued from a paired device (valid 600s)")
    return JSONResponse({"code": code}, headers={"Cache-Control": "no-store"})


@app.get("/pair/claim")
async def pair_claim(code: str = "") -> JSONResponse:
    now = time.time()
    current = _pair.get("code")
    if not current or now > _pair["exp"]:
        _pair.update(code=None, exp=0.0, tries=0)
        raise HTTPException(status_code=404, detail="no active pairing code; reload /pair on the PC")
    if not secrets.compare_digest(code.strip(), current):
        _pair["tries"] += 1
        if _pair["tries"] >= PAIR_MAX_TRIES:
            _pair.update(code=None, exp=0.0, tries=0)
        raise HTTPException(status_code=403, detail="wrong code")
    _pair.update(code=None, exp=0.0, tries=0)  # one use only
    if not PROXY_TOKEN:
        raise HTTPException(status_code=503, detail="BAMBI_PROXY_TOKEN is not set")
    log.info("pairing code claimed")
    return JSONResponse({"token": PROXY_TOKEN}, headers={"Cache-Control": "no-store"})


# ---- App updates: the phone app asks here for its newest version (needs the token) ----
APP_UPDATES = Path(os.getenv("APP_UPDATES_DIR", "/app/app-updates"))


@app.get("/app/latest.json")
async def app_latest(authorization: str | None = Header(default=None)):
    check_auth(authorization)
    f = APP_UPDATES / "latest.json"
    if not f.is_file():
        raise HTTPException(404, "no update published yet")
    return JSONResponse(json.loads(f.read_text(encoding="utf-8")), headers={"Cache-Control": "no-store"})


@app.get("/app/apk")
async def app_apk(authorization: str | None = Header(default=None)):
    check_auth(authorization)
    f = APP_UPDATES / "BambiAiUiOs.apk"
    if not f.is_file():
        raise HTTPException(404, "no update published yet")
    return FileResponse(f, media_type="application/vnd.android.package-archive", filename="BambiAiUiOs.apk")


# ---- Desktop app: the owl page for an Edge app window on this PC (localhost only) ----
# Files live in app-updates/desktop (copied there by update-app.ps1 from each GitHub release).
# The page gets desktop.js first, which speaks/listens with Edge and pairs itself.
from fastapi.responses import HTMLResponse as _DeskHTML, RedirectResponse as _DeskRedirect

DESKTOP_DIR = APP_UPDATES / "desktop"
_DESK_TYPES = {".js": "text/javascript", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon",
               ".webmanifest": "application/manifest+json", ".json": "application/json", ".css": "text/css"}


@app.get("/desktop")
async def desktop_root(request: Request):
    if not _pair_is_local(request):
        raise HTTPException(status_code=404, detail="not found")
    return _DeskRedirect("/desktop/")


@app.get("/desktop/{path:path}")
async def desktop_files(path: str, request: Request):
    if not _pair_is_local(request):
        raise HTTPException(status_code=404, detail="not found")
    root = DESKTOP_DIR.resolve()
    f = (root / (path or "index.html")).resolve()
    if root not in f.parents or not f.is_file():
        raise HTTPException(status_code=404, detail="not found")
    if f.name == "index.html":
        html = f.read_text(encoding="utf-8")
        html = html.replace("<head>", '<head>\n<script src="desktop.js"></script>', 1)
        html = re.sub(r"<title>.*?</title>", "<title>BambAI</title>", html, count=1)
        return _DeskHTML(html, headers={"Cache-Control": "no-store"})
    return FileResponse(f, media_type=_DESK_TYPES.get(f.suffix.lower()), headers={"Cache-Control": "no-cache"})


# ---- Phone page: the same owl app, opened in any phone browser (through the gate: /bambi/phone/) ----
from fastapi.responses import RedirectResponse as _PhoneRedirect  # noqa: E402

PHONE_DIR = Path(__file__).with_name("phone")
_PHONE_FILES = {"index.html": "text/html", "manifest.webmanifest": "application/manifest+json",
                "icon-192.png": "image/png", "icon-512.png": "image/png", "owl-bw.jpg": "image/jpeg",
                "photo-owl.js": "text/javascript", "three.min.js": "text/javascript",
                "bomba.js": "text/javascript", "brain.js": "text/javascript"}


@app.get("/phone")
async def phone_root():
    return _PhoneRedirect("phone/", status_code=307)


@app.get("/phone/")
@app.get("/phone/{name}")
async def phone_files(name: str = "index.html"):
    kind = _PHONE_FILES.get(name)
    f = PHONE_DIR / name
    if not kind or not f.is_file():
        raise HTTPException(status_code=404, detail="not found")
    return FileResponse(f, media_type=kind, headers={"Cache-Control": "no-cache"})


@app.get("/v1/models")
async def models(authorization: str | None = Header(default=None)) -> dict:
    check_auth(authorization)
    return {"object": "list", "data": [{"id": "bambi", "object": "model", "owned_by": "bambi"}]}


@app.post("/v1/chat/completions")
async def chat(request: Request, authorization: str | None = Header(default=None)):
    check_auth(authorization)
    body = await request.json()
    messages = to_claude_messages(body.get("messages", []))
    kw = request_kwargs(messages)
    cid = f"chatcmpl-{uuid.uuid4().hex[:24]}"
    log.info("question: %s", messages[-1]["content"][:200])

    if PROVIDER != "claude" and is_stray(messages):
        log.info("ignored stray: %s", messages[-1]["content"].strip().split("\n")[-1][:120])
        if body.get("stream"):
            async def gen_empty() -> AsyncIterator[str]:
                yield chunk(cid, {"role": "assistant", "content": ""})   # nothing to say: speaker just goes back to listening
                yield chunk(cid, {}, "stop")
                yield "data: [DONE]\n\n"
            return StreamingResponse(gen_empty(), media_type="text/event-stream")
        return JSONResponse({"id": cid, "object": "chat.completion", "created": int(time.time()), "model": "bambi",
                             "choices": [{"index": 0, "message": {"role": "assistant", "content": ""},
                                          "finish_reason": "stop"}]})

    if PROVIDER != "claude":
        async def work() -> str:
            t0 = time.time()
            try:
                a = for_speech(await free_llm.answer(persona(), messages)) or SORRY
            except Exception as e:
                log.error("free model error: %s", e)
                a = SORRY
            log.info("timing: answered in %.1fs", time.time() - t0)
            return a
        if body.get("stream"):
            async def gen_free() -> AsyncIterator[str]:
                yield chunk(cid, {"role": "assistant", "content": ""})
                task = asyncio.create_task(work())
                done, _ = await asyncio.wait({task}, timeout=2.5)
                if not done:   # slow answer: say something now so the speaker knows Bambi heard
                    yield chunk(cid, {"content": "One sec. "})
                    while not done:
                        done, _ = await asyncio.wait({task}, timeout=10)
                        if not done:
                            yield chunk(cid, {"content": ""})   # keep the line alive
                yield chunk(cid, {"content": task.result()})
                yield chunk(cid, {}, "stop")
                yield "data: [DONE]\n\n"
            return StreamingResponse(gen_free(), media_type="text/event-stream")
        answer = await work()
        return JSONResponse({"id": cid, "object": "chat.completion", "created": int(time.time()), "model": "bambi",
                             "choices": [{"index": 0, "message": {"role": "assistant", "content": answer},
                                          "finish_reason": "stop"}]})

    if body.get("stream"):
        async def gen() -> AsyncIterator[str]:
            yield chunk(cid, {"role": "assistant", "content": ""})
            try:
                async with client.beta.messages.stream(**kw) as stream:
                    async for text in stream.text_stream:
                        clean = for_speech(text)
                        if clean:
                            yield chunk(cid, {"content": clean})
                    final = await stream.get_final_message()
                    if final.stop_reason == "refusal":
                        yield chunk(cid, {"content": " D can help with that one."})
            except anthropic.APIStatusError as e:
                log.error("Claude API error %s: %s", e.status_code, e.message)
                yield chunk(cid, {"content": SORRY})
            except anthropic.APIConnectionError as e:
                log.error("Claude connection error: %s", e)
                yield chunk(cid, {"content": SORRY})
            yield chunk(cid, {}, "stop")
            yield "data: [DONE]\n\n"

        return StreamingResponse(gen(), media_type="text/event-stream")

    try:
        async with client.beta.messages.stream(**kw) as stream:
            final = await stream.get_final_message()
        answer = "".join(b.text for b in final.content if b.type == "text")
        if final.stop_reason == "refusal":
            answer = answer or "D can help with that one."
    except anthropic.APIStatusError as e:
        log.error("Claude API error %s: %s", e.status_code, e.message)
        answer = SORRY
    except anthropic.APIConnectionError as e:
        log.error("Claude connection error: %s", e)
        answer = SORRY
    return JSONResponse({
        "id": cid, "object": "chat.completion", "created": int(time.time()), "model": MODEL,
        "choices": [{"index": 0, "message": {"role": "assistant", "content": for_speech(answer)},
                     "finish_reason": "stop"}],
    })
