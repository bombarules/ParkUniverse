// Bambi brain, running inside Park Universe (Supabase Edge Function "bambi").
// A port of the PC brain (bambi-brain/app.py + free_llm.py, version free-21) so Bambi works with the PC off.
// OpenAI-style /v1/chat/completions for the phone app, free models (Groq first, then the backup provider),
// Park Universe tools through the pu-mcp function, plus weather, news, web lookup, reminders and voice notes.
// Notes, reminders, pairing codes and the saved copies live in the bambi_* tables (service role only).
// Secrets (set from the PC, never in code): BAMBI_PROXY_TOKEN, LLM_API_KEY, PU_MCP_URL, PU_MCP_KEY,
// BACKUP_LLM_BASE_URL, BACKUP_LLM_MODEL, BACKUP_LLM_API_KEY, NTFY_TOPIC. Optional tuning: see env() below.

import PERSONA from "./persona.ts";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5";

const env = (k: string, d = "") => Deno.env.get(k) ?? d;
const VERSION = "pu-3";
const SUPABASE_URL = env("SUPABASE_URL");
const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
let PROXY_TOKEN = env("BAMBI_PROXY_TOKEN");
const LLM_URL = env("LLM_BASE_URL", "https://api.groq.com/openai/v1").replace(/\/+$/, "");
let LLM_KEY = env("LLM_API_KEY");
const LLM_MODEL = env("LLM_MODEL", "openai/gpt-oss-120b");
const LLM_FALLBACK_MODEL = env("LLM_FALLBACK_MODEL", "openai/gpt-oss-20b");
const LLM_EXTRA_MODELS = env("LLM_EXTRA_MODELS", "qwen/qwen3.8-27b").split(",").map((s) => s.trim()).filter(Boolean);
let BACKUP_URL = env("BACKUP_LLM_BASE_URL", "https://api.cerebras.ai/v1").replace(/\/+$/, "");
let BACKUP_KEY = env("BACKUP_LLM_API_KEY");
let BACKUP_MODEL = env("BACKUP_LLM_MODEL", "gpt-oss-120b");
let PU_MCP_URL = env("PU_MCP_URL", SUPABASE_URL ? SUPABASE_URL + "/functions/v1/pu-mcp" : "");
let PU_MCP_KEY = env("PU_MCP_KEY");
let NTFY_TOPIC = env("NTFY_TOPIC");
const NTFY_URL = env("NTFY_URL", "https://ntfy.sh").replace(/\/+$/, "");
const TZ = env("BAMBI_TZ", "America/Denver");
const TOOL_CHARS = +env("BAMBI_TOOL_CHARS", "1800");
const HISTORY_TURNS = +env("BAMBI_HISTORY_TURNS", "6");
const MAX_OUT_TOKENS = +env("BAMBI_MAX_OUT_TOKENS", "500");
const GROQ_REASONING = env("BAMBI_GROQ_EFFORT", env("BAMBI_GROQ_REASONING", "low"));
const GEMINI_EFFORT = env("BAMBI_GEMINI_EFFORT", "low");
const MAX_ROUNDS = +env("BAMBI_MAX_TOOL_ROUNDS", "4");
const LLM_TIMEOUT = +env("BAMBI_LLM_TIMEOUT", "9") * 1000;
const BACKUP_TIMEOUT = +env("BACKUP_LLM_TIMEOUT", "7") * 1000;
const MAX_SENTENCES = +env("BAMBI_MAX_SENTENCES", "4");
const BRIEF_FROM = +env("BAMBI_BRIEF_HOUR", "6"), BRIEF_UNTIL = +env("BAMBI_BRIEF_UNTIL", "12");
const TOOL_DESC_CHARS = +env("BAMBI_TOOL_DESC_CHARS", "110"), PARAM_DESC_CHARS = +env("BAMBI_PARAM_DESC_CHARS", "45");
const SORRY = "Sorry, I can't reach my data right now. D can confirm.";
const UA = "bambi-brain (parks crew speaker)";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, ngrok-skip-browser-warning" };

// ---------------------------------------------------------------- database (PostgREST, service role)
async function db(path: string, init: RequestInit = {}): Promise<any> {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: {
    apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json",
    Prefer: "return=representation", ...(init.headers || {}) } });
  const t = await r.text();
  if (!r.ok) throw new Error(`db ${r.status}: ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}
async function kvGet(key: string): Promise<any> {
  const rows = await db(`bambi_kv?key=eq.${encodeURIComponent(key)}&select=value`);
  return rows && rows.length ? rows[0].value : null;
}
async function kvPut(key: string, value: unknown) {
  await db("bambi_kv?on_conflict=key", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ key, value, updated_at: new Date().toISOString() }) });
}

// ---------------------------------------------------------------- keys
// Keys come from the function's secrets; any that are not set there are read once from the private
// bambi_kv row "config", which the PC fills one time through /setup (a one-time code, then it's gone).
const KEY_NAMES = ["BAMBI_PROXY_TOKEN", "LLM_API_KEY", "PU_MCP_URL", "PU_MCP_KEY", "BACKUP_LLM_BASE_URL", "BACKUP_LLM_MODEL", "BACKUP_LLM_API_KEY", "NTFY_TOPIC"];
let configAt = 0;
async function loadConfig(force = false) {
  if (!force && Date.now() - configAt < 300000) return;
  configAt = Date.now();
  let c: Record<string, string> = {};
  try { c = (await kvGet("config")) || {}; } catch (_) { return; }
  const pick = (k: string, cur: string) => Deno.env.get(k) || c[k] || cur;
  PROXY_TOKEN = pick("BAMBI_PROXY_TOKEN", PROXY_TOKEN); LLM_KEY = pick("LLM_API_KEY", LLM_KEY);
  PU_MCP_URL = pick("PU_MCP_URL", PU_MCP_URL); PU_MCP_KEY = pick("PU_MCP_KEY", PU_MCP_KEY);
  BACKUP_URL = pick("BACKUP_LLM_BASE_URL", BACKUP_URL).replace(/\/+$/, ""); BACKUP_MODEL = pick("BACKUP_LLM_MODEL", BACKUP_MODEL);
  BACKUP_KEY = pick("BACKUP_LLM_API_KEY", BACKUP_KEY); NTFY_TOPIC = pick("NTFY_TOPIC", NTFY_TOPIC);
}
async function sha256(t: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function setup(req: Request): Promise<Response> {
  const b = await req.json().catch(() => ({}));
  const want = await kvGet("setup_hash");
  if (!want?.hash || Date.now() > want.exp || !b.code || (await sha256(String(b.code))) !== want.hash) return json({ detail: "no setup waiting" }, 403);
  const old = (await kvGet("config")) || {};
  const keys: Record<string, string> = { ...old };
  for (const k of KEY_NAMES) if (typeof b.keys?.[k] === "string" && b.keys[k].trim()) keys[k] = b.keys[k].trim();
  await kvPut("config", keys); await kvPut("setup_hash", null);
  toolsCache = null; await loadConfig(true);
  return json({ saved: KEY_NAMES.filter((k) => keys[k]) });
}

// ---------------------------------------------------------------- time in Denver
function parts(d = new Date()) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, weekday: "long" });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(d)) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second, wd: o.weekday };
}
function fromLocal(y: number, m: number, d: number, h: number, mi: number): Date {
  // local Denver wall time -> Date (two passes handle daylight saving)
  let t = Date.UTC(y, m - 1, d, h, mi);
  for (let i = 0; i < 2; i++) {
    const p = parts(new Date(t));
    t += Date.UTC(y, m - 1, d, h, mi) - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
  }
  return new Date(t);
}
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, ...o }).format(d);
const isoDay = (d = new Date()) => { const p = parts(d); return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`; };

// ---------------------------------------------------------------- built-in tools
const fn = (name: string, description: string, properties: Record<string, unknown> = {}, required?: string[]) =>
  ({ type: "function", function: { name, description, parameters: { type: "object", properties, ...(required ? { required } : {}) } } });
const BUILTIN = [
  fn("morning_briefing", "Everything for 'good morning' or a morning briefing in one call: Denver weather, snow alerts, what's due or overdue this week, the parks that most need the crew, and today's reminders."),
  fn("denver_weather", "Today's and tonight's Denver forecast from the National Weather Service (Fahrenheit)."),
  fn("storm_check", "Snow storm check: National Weather Service winter alerts and snow in the Denver forecast, the crew's storm checklist, parks with mailboxes to clear, and the latest storm logged in Park Universe."),
  fn("set_reminder", "Set a timer or reminder, e.g. 'remind me at 2 to test backflow' or 'set a timer for 10 minutes'. Give either at (local Mountain time) or in_minutes.", {
    what: { type: "string", description: "What to remind about, short, e.g. 'test backflow'." },
    at: { type: "string", description: "Local time as HH:MM 24-hour (e.g. '14:00' for 2 PM) or 'YYYY-MM-DD HH:MM'. 'At 2' during work hours means 14:00." },
    in_minutes: { type: "integer", description: "For timers: minutes from now." } }, ["what"]),
  fn("reminders", "List the reminders and timers still waiting, or cancel one by words from it.", {
    cancel: { type: "string", description: "Words from the reminder to cancel. Leave out to just list." } }),
  fn("take_note", "Save a voice note, e.g. 'take a note: the gate code at Founders changed', 'note that we need more ice melt', 'remember that ...'.", {
    text: { type: "string", description: "The note in the speaker's own words, cleaned up into one or two sentences." } }, ["text"]),
  fn("notes", "Read back saved voice notes (newest first), find notes about something, or delete one.", {
    about: { type: "string", description: "Words to look for in the notes. Leave out for the latest notes." },
    delete: { type: "string", description: "Words from the note to delete. Only when they clearly ask to delete." } }),
  fn("world_news", "Latest news headlines from BBC, NPR and Google News, updated live. Use for 'what's the news', world or US news, or news about a topic, place or person.", {
    topic: { type: "string", description: "Optional topic, e.g. 'Ukraine', 'Denver', 'stock market'. Leave out for top world headlines." } }),
  fn("web_lookup", "Search the internet for current facts, news, sports results, prices or anything not about the parks crew. Use it instead of guessing; answer from the results.", {
    question: { type: "string", description: "The question to look up, in plain words." } }, ["question"]),
];

const STORM_WORDS = /winter storm|blizzard|ice storm|winter weather|snow squall|freezing rain|heavy snow/i;
const CHECKLIST = "Load ice melt and check how many bags are left. Fuel and test the snow blowers and the plow. " +
  "Shovels, scrapers and spreaders on the trucks. Start the storm in Park Universe so clearing is tracked. " +
  "Clear school routes, ramps and the mailbox parks first. Log crew hours and ice melt bags for each park.";

async function getJSON(url: string, headers: Record<string, string> = {}, ms = 8000) {
  const r = await fetch(url, { headers: { "User-Agent": UA, ...headers }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);
  return await r.json();
}
const NWS = { Accept: "application/geo+json" };
async function forecast() {
  const p = await getJSON("https://api.weather.gov/points/39.7392,-104.9903", NWS);
  return (await getJSON(p.properties.forecast, NWS)).properties.periods as any[];
}
async function weather(): Promise<string> {
  return (await forecast()).slice(0, 3).map((x) =>
    `${x.name} (${x.isDaytime ? "high" : "low"} ${x.temperature} degrees): ${x.detailedForecast}`).join(" ");
}
function realSnow(d: string) {
  if (!/\bsnow\b/i.test(d)) return false;
  const inches = /\d+\s*(to\s*\d+\s*)?inch/i.test(d);
  if (/little or no snow|slight chance/i.test(d) && !inches) return false;
  const pct = /precipitation is (\d+)%/.exec(d);
  return inches || /snow likely|heavy snow/i.test(d) || (!!pct && +pct[1] >= 50);
}
async function stormAlerts(): Promise<[string, string]> {
  const a = await getJSON("https://api.weather.gov/alerts/active?point=39.7392,-104.9903", NWS);
  const hits = (a.features || []).map((f: any) => f.properties).filter((p: any) => STORM_WORDS.test(p.event || ""));
  if (hits.length) {
    const p = hits[0];
    const text = (p.headline || `The Weather Service has a ${p.event}`).trim().replace(/\.$/, "") + ".";
    return [p.id || text, text.slice(0, 300)];
  }
  for (const per of (await forecast()).slice(0, 3)) {
    const d = per.detailedForecast || "";
    if (realSnow(d)) return ["fc-" + (per.startTime || "").slice(0, 10), `Snow is in the forecast. ${per.name}: ${d}`.slice(0, 300).replace(/\.$/, "") + "."];
  }
  return ["", ""];
}

// news and web
const decode = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&");
async function rss(source: string, url: string, limit = 6): Promise<[number, string][]> {
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 bambi-brain" }, signal: AbortSignal.timeout(6000) });
  const xml = await r.text();
  const out: [number, string][] = [];
  for (const m of xml.matchAll(/<item\b[\s\S]*?<\/item>/g)) {
    const tag = (t: string) => { const x = new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`).exec(m[0]); return x ? decode(x[1]).trim() : ""; };
    const title = tag("title"); if (!title) continue;
    const ts = Date.parse(tag("pubDate")) || 0;
    const desc = tag("description").replace(/<[^>]+>/g, "").trim();
    out.push([ts, `${title} (${source})` + (desc && source !== "Google News" ? `: ${desc.slice(0, 160)}` : "")]);
    if (out.length >= limit) break;
  }
  return out;
}
const today = () => fmt(new Date(), { month: "long", day: "numeric", year: "numeric" });
async function news(topic = ""): Promise<string> {
  topic = topic.trim().slice(0, 80);
  const feeds: [string, string][] = topic
    ? [["Google News", `https://news.google.com/rss/search?q=${encodeURIComponent(topic)}+when:2d&hl=en-US&gl=US&ceid=US:en`]]
    : [["BBC", "https://feeds.bbci.co.uk/news/world/rss.xml"], ["NPR", "https://feeds.npr.org/1004/rss.xml"],
       ["Google News", "https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en"]];
  const res = await Promise.allSettled(feeds.map(([n, u]) => rss(n, u)));
  const items = res.flatMap((r) => r.status === "fulfilled" ? r.value : []).sort((a, b) => b[0] - a[0]);
  if (!items.length) return "News feeds are not reachable right now.";
  const seen = new Set<string>(), lines: string[] = [];
  for (const [ts, line] of items) {
    const k = line.split(" (")[0].slice(0, 40).toLowerCase(); if (seen.has(k)) continue; seen.add(k);
    lines.push(`- ${ts ? Math.floor((Date.now() - ts) / 3600000) + "h ago, " : ""}${line}`);
    if (lines.length >= 10) break;
  }
  return (`Headlines right now (${today()}):\n` + lines.join("\n")).slice(0, 2500);
}
async function ddg(q: string): Promise<string> {
  const r = await fetch("https://html.duckduckgo.com/html/?" + new URLSearchParams({ q, kl: "us-en" }), {
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" },
    signal: AbortSignal.timeout(6000) });
  const page = await r.text();
  const clean = (x: string) => decode(x.replace(/<[^>]+>/g, "")).trim();
  const titles = [...page.matchAll(/class="result__a"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => clean(m[1]));
  const snips = [...page.matchAll(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => clean(m[1]));
  return titles.map((t, i) => snips[i] ? `- ${t}: ${snips[i]}` : "").filter(Boolean).slice(0, 5).join("\n");
}
async function web(question: string): Promise<string> {
  question = (question || "").trim().slice(0, 300);
  if (!question) return "No question given.";
  try { const f = await ddg(question); if (f) return (`Web search results (today is ${today()}):\n` + f).slice(0, 1500); } catch (_) { /* fall back */ }
  const wiki = async () => {
    const s = await getJSON("https://en.wikipedia.org/w/api.php?" + new URLSearchParams({ action: "query", list: "search", srsearch: question, srlimit: "1", format: "json" }), {}, 6000);
    const hit = s.query?.search?.[0]; if (!hit) return "";
    const summ = await getJSON(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title.replace(/ /g, "_"))}`, {}, 6000);
    return "From Wikipedia (may be out of date): " + (summ.extract || "").slice(0, 700);
  };
  const gnews = async () => {
    const items = (await rss("Google News", "https://news.google.com/rss/search?q=" + encodeURIComponent(question) + "&hl=en-US&gl=US&ceid=US:en", 6)).sort((a, b) => b[0] - a[0]);
    return items.length ? "Recent news headlines (newest first):\n" + items.map(([ts, l]) => fmt(new Date(ts), { month: "short", day: "2-digit", year: "numeric" }) + ": " + l).join("\n") : "";
  };
  const parts_ = (await Promise.allSettled([gnews(), wiki()])).flatMap((r) => r.status === "fulfilled" && r.value ? [r.value] : []);
  return parts_.length ? (`Today is ${today()}. ` + parts_.join("\n")).slice(0, 1500) : "Nothing found online.";
}

// reminders and notes
async function setReminder(what: string, at = "", inMinutes?: number): Promise<string> {
  what = (what || "").trim().slice(0, 120);
  if (!what) return "No reminder text given.";
  const now = new Date();
  let when: Date | null = null;
  if (inMinutes) when = new Date(now.getTime() + Math.round(+inMinutes) * 60000);
  else if (at) {
    const a = at.trim().toUpperCase().replace(/\./g, "");
    let m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/.exec(a);
    if (m) when = fromLocal(+m[1], +m[2], +m[3], +m[4], +m[5]);
    else {
      m = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/.exec(a);
      if (!m) return "I couldn't understand that time. Say it like 2 PM or 14:00.";
      let h = +m[1]; const mi = +(m[2] || 0);
      if (m[3] === "PM" && h < 12) h += 12; if (m[3] === "AM" && h === 12) h = 0;
      if (!m[3] && h >= 1 && h <= 6) h += 12;            // "at 2" on a work crew means 2 PM
      if (h > 23 || mi > 59) return "I couldn't understand that time. Say it like 2 PM or 14:00.";
      const p = parts(now);
      when = fromLocal(p.y, p.m, p.d, h, mi);
      if (when <= now) when = new Date(when.getTime() + 86400000);
    }
  } else return "When should I remind you? Give a time or minutes.";
  const label = fmt(when, { weekday: "short", hour: "numeric", minute: "2-digit" });
  await db("bambi_reminders", { method: "POST", body: JSON.stringify({ what, due: when.toISOString(), label }) });
  return `Reminder set for ${fmt(when, { weekday: "long" })} at ${fmt(when, { hour: "numeric", minute: "2-digit" })}: ${what}.`;
}
async function listReminders(cancel = ""): Promise<string> {
  const waiting: any[] = await db("bambi_reminders?said=eq.false&order=due.asc");
  if (cancel) {
    const words = cancel.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = waiting.filter((r) => words.every((w) => r.what.toLowerCase().includes(w)))[0] ||
      waiting.filter((r) => words.some((w) => r.what.toLowerCase().includes(w)))[0];
    if (!hit) return "No waiting reminder matches that.";
    await db(`bambi_reminders?id=eq.${hit.id}`, { method: "DELETE" });
    return `Cancelled the reminder to ${hit.what}.`;
  }
  return waiting.length ? "Waiting reminders: " + waiting.map((r) => `${r.label}: ${r.what}`).join("; ") : "No reminders waiting.";
}
async function takeNote(text: string): Promise<string> {
  text = (text || "").split(/\s+/).join(" ").trim().slice(0, 500);
  if (!text) return "No note text given.";
  await db("bambi_notes", { method: "POST", body: JSON.stringify({ text }) });
  const all: any[] = await db("bambi_notes?select=id");
  return `Saved note ${all.length}: ${text}`;
}
async function listNotes(about = "", del = ""): Promise<string> {
  const notes: any[] = await db("bambi_notes?order=at.asc");
  const match = (words: string, n: any) => words.toLowerCase().split(/\s+/).filter((w) => w.length > 2).every((w) => n.text.toLowerCase().includes(w));
  if (del) {
    const hits = notes.filter((n) => match(del, n));
    if (!hits.length) return "No note matches that.";
    const h = hits[hits.length - 1];
    await db(`bambi_notes?id=eq.${h.id}`, { method: "DELETE" });
    return "Deleted the note: " + h.text;
  }
  const pick = (about ? notes.filter((n) => match(about, n)) : notes).reverse().slice(0, 6);
  if (!pick.length) return about ? "No notes found." : "There are no notes yet.";
  return `${notes.length} notes saved. Newest first:\n` + pick.map((n) => `${fmt(new Date(n.at), { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}: ${n.text}`).join("\n");
}
async function push(title: string, text: string) {
  if (!NTFY_TOPIC) return;
  try { await fetch(`${NTFY_URL}/${NTFY_TOPIC}`, { method: "POST", body: text, headers: { Title: title, Tags: "bell" } }); } catch (_) { /* optional */ }
}
async function dueNotes(includeStorm = true): Promise<string> {
  const out: string[] = [];
  const due: any[] = await db(`bambi_reminders?said=eq.false&due=lte.${new Date().toISOString()}&order=due.asc`);
  for (const r of due) out.push(`Reminder from ${r.label.split(" ").slice(1).join(" ")}: ${r.what}.`);
  if (due.length) {
    await db(`bambi_reminders?id=in.(${due.map((r) => r.id).join(",")})`, { method: "PATCH", body: JSON.stringify({ said: true }) });
    await db(`bambi_reminders?said=eq.true&due=lt.${new Date(Date.now() - 86400000).toISOString()}`, { method: "DELETE" });
  }
  const storm = await kvGet("storm_note");
  if (storm?.text && !storm.said) {
    if (includeStorm) out.push("Heads up: " + storm.text + " Ask me for the storm checklist.");
    await kvPut("storm_note", { ...storm, said: true });
  }
  return out.join(" ");
}

// Park Universe (through the pu-mcp function), with a saved copy for when it can't answer
const NO_CACHE = new Set(["log_problem", "create_task"]);
const REFRESH_TOOLS = ["open_work", "week_summary", "parks_needing_attention", "supplies", "properties", "runs", "safety_checks", "recent_reports"];
const ckey = (name: string, args: unknown) => "pu:" + name + JSON.stringify(sortKeys(args || {}));
function sortKeys(o: any): any { return o && typeof o === "object" && !Array.isArray(o) ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, sortKeys(o[k])])) : o; }
function dropEmpty(x: any): any {
  if (Array.isArray(x)) return x.map(dropEmpty);
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).filter(([, v]) =>
    !(v === null || v === "" || (Array.isArray(v) && !v.length) || (v && typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length))).map(([k, v]) => [k, dropEmpty(v)]));
  return x;
}
async function mcp(method: string, params: Record<string, unknown> = {}): Promise<any> {
  const r = await fetch(PU_MCP_URL, { method: "POST", signal: AbortSignal.timeout(15000), headers: {
    Authorization: `Bearer ${PU_MCP_KEY}`, Accept: "application/json, text/event-stream", "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  if (!r.ok) throw new Error(`Park Universe ${r.status}`);
  const b = await r.json();
  if (b.error) throw new Error(b.error.message || "MCP error");
  return b.result;
}
async function puCall(name: string, args: Record<string, unknown>): Promise<string> {
  const res = await mcp("tools/call", { name, arguments: args });
  if (res.isError) throw new Error((res.content || []).map((c: any) => c.text || "").join("; "));
  let text = res.structuredContent && typeof res.structuredContent === "object"
    ? JSON.stringify(dropEmpty(res.structuredContent)) : (res.content || []).map((c: any) => c.text || "").join("\n");
  text = text.slice(0, TOOL_CHARS);
  if (!NO_CACHE.has(name)) kvPut(ckey(name, args), { t: fmt(new Date(), { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" }), text }).catch(() => {});
  return text;
}
async function cacheGet(name: string, args: Record<string, unknown>): Promise<string | null> {
  const hit = (await kvGet(ckey(name, args)).catch(() => null)) || (Object.keys(args || {}).length ? await kvGet(ckey(name, {})).catch(() => null) : null);
  return hit ? `(Park Universe is offline. Saved copy from ${hit.t}.) ${hit.text}` : null;
}

function short(text: string, n: number) {
  text = (text || "").split(/\s+/).join(" ").trim();
  const first = text.split(/(?<=[.!?])\s/)[0];
  if (first.length <= n) return first.replace(/\.$/, "");
  return text.slice(0, n).replace(/\s+\S*$/, "").replace(/[,;:(]+$/, "");
}
const KEEP_PARAM_DESC = new Set(["at", "priority", "section", "days", "status", "question", "topic", "what", "in_minutes"]);
function compact(t: any) {
  const f = t.function, params = f.parameters || { type: "object", properties: {} };
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries<any>(params.properties || {})) {
    const p: Record<string, unknown> = {};
    for (const x of ["type", "enum", "items"]) if (x in v) p[x] = v[x];
    if (KEEP_PARAM_DESC.has(k) && v.description) p.description = short(v.description, PARAM_DESC_CHARS);
    props[k] = Object.keys(p).length ? p : { type: "string" };
  }
  return { type: "function", function: { name: f.name, description: short(f.description || "", TOOL_DESC_CHARS),
    parameters: { type: "object", properties: props, ...(params.required ? { required: params.required } : {}) } } };
}
let toolsCache: any[] | null = null;
async function tools(): Promise<any[]> {
  if (toolsCache) return toolsCache;
  let listed: any[] = [];
  if (PU_MCP_URL && PU_MCP_KEY) {
    try { listed = (await mcp("tools/list")).tools; kvPut("pu:__tools__", listed).catch(() => {}); }
    catch (_) { listed = (await kvGet("pu:__tools__").catch(() => null)) || []; }
  }
  const out = [...BUILTIN, ...listed.map((t) => ({ type: "function", function: { name: t.name, description: t.description || "",
    parameters: t.inputSchema || { type: "object", properties: {} } } }))].map(compact);
  if (listed.length) toolsCache = out;
  return out;
}

const brief = { alert: false };
async function morning(): Promise<string> {
  const safe = async (label: string, p: Promise<string>) => { try { return `${label}: ${await p}`; } catch (e) { return `${label}: unavailable (${(e as Error).message})`; } };
  const res = await Promise.all([safe("Weather", weather()), safe("What's due", puCall("work", { section: "due", days: 7 })),
    safe("Parks needing attention", puCall("parks_needing_attention", { limit: 3 }))]);
  try {
    const [, text] = await stormAlerts();
    brief.alert = !!text;
    res.push(text ? "Snow alert: " + text + " Storm checklist: " + CHECKLIST
      : "Snow alert: NONE. Do not say snow alert; mention any snow chance only with the weather.");
  } catch (_) { /* skip */ }
  const day = isoDay();
  const mine = (await db("bambi_reminders?said=eq.false&order=due.asc").catch(() => []) as any[]).filter((r) => isoDay(new Date(r.due)) === day);
  if (mine.length) res.push("Today's reminders: " + mine.map((r) => `${r.label}: ${r.what}`).join("; "));
  return res.join("\n").slice(0, TOOL_CHARS + 1500);
}
async function stormCheck(): Promise<string> {
  const out: string[] = [];
  try { out.push((await stormAlerts())[1] || "No winter storm alerts or snow in the Denver forecast right now."); }
  catch (e) { out.push(`Weather alerts unavailable (${(e as Error).message}).`); }
  out.push("Storm checklist: " + CHECKLIST);
  try { out.push("Park Universe storm info: " + await puCall("work", { section: "storm" })); }
  catch (_) { const s = await cacheGet("work", { section: "storm" }); if (s) out.push(s); }
  return out.join("\n").slice(0, TOOL_CHARS + 800);
}

async function runTool(name: string, a: any): Promise<string> {
  try {
    switch (name) {
      case "denver_weather": return await weather();
      case "world_news": return await news(a.topic || "");
      case "web_lookup": return await web(a.question || "");
      case "morning_briefing": return await morning();
      case "storm_check": return await stormCheck();
      case "set_reminder": return await setReminder(a.what || "", a.at || "", a.in_minutes);
      case "reminders": return await listReminders(a.cancel || "");
      case "take_note": return await takeNote(a.text || "");
      case "notes": return await listNotes(a.about || "", a.delete || "");
      default: return await puCall(name, a);
    }
  } catch (e) {
    const saved = NO_CACHE.has(name) ? null : await cacheGet(name, a);
    return saved || `Tool failed: ${(e as Error).message}`;
  }
}

// ---------------------------------------------------------------- models (free tiers, per-model limits)
const cooldown = new Map<string, number>(), retryAt = new Map<string, number>(), dead = new Set<string>();
function candidates(): [string, string, string][] {
  const out: [string, string, string][] = [LLM_MODEL, LLM_FALLBACK_MODEL, ...LLM_EXTRA_MODELS].filter(Boolean).map((m) => [LLM_URL, LLM_KEY, m]);
  if (BACKUP_KEY && BACKUP_MODEL) out.push([BACKUP_URL, BACKUP_KEY, BACKUP_MODEL]);
  const seen = new Set<string>(), uniq = out.filter((c) => !seen.has(c[2]) && !dead.has(c[2]) && seen.add(c[2]));
  const now = Date.now(), cd = (m: string) => cooldown.get(m) || 0;
  return [...uniq.filter((c) => cd(c[2]) <= now), ...uniq.filter((c) => cd(c[2]) > now).sort((a, b) => cd(a[2]) - cd(b[2]))];
}
function forGemini(body: any) {
  return { ...body, messages: body.messages.map((m: any) => m.tool_calls ? { ...m, tool_calls: m.tool_calls.map((c: any) =>
    c.extra_content ? c : { ...c, extra_content: { google: { thought_signature: "skip_thought_signature_validator" } } }) } : m) };
}
function bodyFor(url: string, model: string, body: any) {
  const g = url.includes("googleapis");
  return { ...(g ? forGemini(body) : body), model,
    ...(g && GEMINI_EFFORT ? { reasoning_effort: GEMINI_EFFORT } : {}),
    ...(url.includes("groq.com") && model.includes("gpt-oss") && GROQ_REASONING ? { reasoning_effort: GROQ_REASONING } : {}) };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function postLLM(body: any): Promise<Response> {
  let last: Response | null = null;
  for (const [url, key, model] of candidates()) {
    for (let again = 0; again < 2; again++) {
      let r: Response;
      try {
        r = await fetch(`${url}/chat/completions`, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify(bodyFor(url, model, body)), signal: AbortSignal.timeout(url === LLM_URL ? LLM_TIMEOUT : BACKUP_TIMEOUT) });
      } catch (e) { console.warn(`${model} unreachable or slow: ${e}`); cooldown.set(model, Date.now() + 120000); break; }
      if (r.status === 413 || r.status === 429) {
        const t = await r.text();
        let wait = parseFloat(r.headers.get("retry-after") || "5") || 5;
        const m = /try again in (?:(\d+)h)?(?:(\d+)m)?([\d.]+)s/.exec(t);
        if (m) wait = Math.max(wait, +(m[1] || 0) * 3600 + +(m[2] || 0) * 60 + +m[3]);
        if (/\(TPD\)|\(RPD\)|per day/.test(t)) wait = Math.max(wait, 900);
        cooldown.set(model, Date.now() + Math.max(wait, 20) * 1000); retryAt.set(model, Date.now() + wait * 1000);
        last = new Response(t, { status: r.status });
        if (wait <= 2 && again === 0 && r.status === 429) { await sleep(wait * 1000 + 300); continue; }
        break;
      }
      if ([401, 403, 404].includes(r.status)) { dead.add(model); last = r; break; }
      if (r.status === 400) { const t = await r.text(); if (/model/i.test(t) && /not/i.test(t)) dead.add(model); last = new Response(t, { status: 400 }); break; }
      if (r.status >= 400) { last = r; break; }
      return r;
    }
  }
  // every model busy this minute: wait once for the soonest Groq model if it frees up within a few seconds
  const groq = [LLM_MODEL, LLM_FALLBACK_MODEL, ...LLM_EXTRA_MODELS].filter((m) => m && !dead.has(m));
  if (groq.length) {
    const m = groq.reduce((a, b) => (retryAt.get(a) || 0) <= (retryAt.get(b) || 0) ? a : b);
    const wait = (retryAt.get(m) || 0) - Date.now();
    if (wait > 0 && wait <= +env("BAMBI_MAX_LIMIT_WAIT", "6") * 1000) {
      await sleep(wait + 300);
      try {
        const r2 = await fetch(`${LLM_URL}/chat/completions`, { method: "POST", headers: { Authorization: `Bearer ${LLM_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify(bodyFor(LLM_URL, m, body)), signal: AbortSignal.timeout(LLM_TIMEOUT) });
        if (r2.ok) return r2; last = r2;
      } catch (_) { /* give up below */ }
    }
  }
  if (!last) throw new Error("no model reachable");
  return last;
}

// ---------------------------------------------------------------- the answer loop
const SKILLS =
  " SKILLS: Good morning or morning briefing: call morning_briefing; up to six short sentences: snow alert first only if" +
  " the Snow alert line is not NONE, then Safety/High and overdue items, due this week, top parks to visit, weather, today's reminders." +
  " Weather: name the period for each temperature (tonight's low, tomorrow's high); never mix periods." +
  " Problem or task to log: repeat it back in one sentence and ask 'Should I log it?'; only after yes call create_task" +
  " (Normal; High if urgent; Safety if someone could get hurt now). Say exactly what the result says; never claim it was logged otherwise." +
  " Snow or storms: storm_check, read the checklist in order. Who's on site, crew check-ins, pools to visit: work section crew." +
  " Reminders and timers: set_reminder ('at 2' = 14:00), confirm the time; list or cancel with reminders." +
  " Reports: recent_reports or report. Numbers: week_summary, impact, open_work, park, park_visits, parks_needing_attention." +
  " For voice notes ('take a note', 'note that', 'remember that') call take_note with their words and answer only" +
  " 'Got it, noted.' For 'read my notes' or 'what did I note about X' call notes and read them back briefly, newest" +
  " first, with the day; to delete a note call notes with delete, only when they ask." +
  " News: world_news, three or four biggest stories, one neutral sentence each, naming the source (news is allowed)," +
  " told as one short spoken paragraph." +
  " Every answer is spoken aloud: plain sentences only, never bullets, dashes, numbered lists, headings or markdown," +
  " even when a tool result is a list.";
const LONG_TOOLS = ["morning_briefing", "storm_check", "world_news"];
const THINK = /<think>[\s\S]*?(<\/think>|$)/g;
const MORNING_Q = /good morning|morning briefing|briefing/i;

function tidy(text: string, limit = MAX_SENTENCES) {
  const out: string[] = [], seen = new Set<string>();
  for (const sent of text.split(/(?<=[.!?])\s*(?=[A-Z0-9])/)) {
    const key = sent.toLowerCase().split(/\s+/).slice(0, 5).join(" ");
    if (!sent.trim() || seen.has(key)) continue;
    if (out.length && sent.toLowerCase().split(/\s+/).slice(0, 2).join(" ") === out[0].toLowerCase().split(/\s+/).slice(0, 2).join(" ")) break;
    seen.add(key); out.push(sent.trim());
    if (out.length >= limit) break;
  }
  return out.join(" ");
}

async function answer(messages: { role: string; content: string }[]): Promise<string> {
  const now = new Date(), p = parts(now);
  const used = new Set<string>();
  let extra = "";
  if (p.h >= BRIEF_FROM && p.h < BRIEF_UNTIL && (await kvGet("last_briefing").catch(() => null)) !== isoDay(now)) {
    await kvPut("last_briefing", isoDay(now)).catch(() => {});
    const q = messages.length ? messages[messages.length - 1].content : "";
    if (!MORNING_Q.test(q)) {
      try {
        const data = await Promise.race([morning(), sleep(12000).then(() => { throw new Error("slow"); })]) as string;
        used.add("morning_briefing");
        extra = "\n\nFIRST QUESTION OF THE DAY: begin with the morning briefing from this data (rules as for" +
          " morning_briefing, up to five short sentences), then say 'Now, your question:' and answer it.\nMORNING BRIEFING DATA:\n" + data;
      } catch (_) { /* skip */ }
    }
  }
  messages = messages.slice(-HISTORY_TURNS);
  while (messages.length > 1 && messages[0].role !== "user") messages = messages.slice(1);
  const stamp = `${p.wd} ${fmt(now, { month: "long", day: "2-digit", year: "numeric" })}, ${fmt(now, { hour: "2-digit", minute: "2-digit" })}`;
  const msgs: any[] = [{ role: "system", content: PERSONA + `\n\nIt is now ${stamp} Mountain time. The weather tool is denver_weather.` +
    " For general facts or news use web_lookup. Give the facts only: no advice, pep talk or guesses about why, unless asked." + SKILLS + extra }, ...messages];
  const tl = await tools();
  let text = "";
  for (let round = 0; round <= MAX_ROUNDS; round++) {
    const body: any = { messages: msgs, temperature: 0.3, max_tokens: MAX_OUT_TOKENS };
    if (round < MAX_ROUNDS) body.tools = tl;
    const r = await postLLM(body);
    if (!r.ok) throw new Error(`LLM error ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const m = (await r.json()).choices[0].message;
    const calls = m.tool_calls || [];
    if (!calls.length) {
      let raw = (m.content || "").replace(THINK, "").trim();
      if (used.has("morning_briefing") && !brief.alert) {
        raw = raw.replace(/^\s*(heads up[,:]?\s*)?(there is |there are )?(no )?snow alerts?( today| right now| tonight)?\s*[:,.;-]?\s*/i, "");
        raw = raw.slice(0, 1).toUpperCase() + raw.slice(1);
      }
      text = tidy(raw, LONG_TOOLS.some((t) => used.has(t)) ? (extra ? 9 : 7) : MAX_SENTENCES);
      break;
    }
    msgs.push({ role: "assistant", content: m.content || "", tool_calls: calls });
    for (const c of calls) {
      let args: any = {}; try { args = JSON.parse(c.function.arguments || "{}"); } catch (_) { /* empty */ }
      used.add(c.function.name);
      msgs.push({ role: "tool", tool_call_id: c.id, content: await runTool(c.function.name, args) });
    }
  }
  const lead = await dueNotes(!used.has("morning_briefing") && !used.has("storm_check")).catch(() => "");
  return lead ? (lead + " " + text).trim() : text;
}

// ---------------------------------------------------------------- speech clean-up and overheard chatter
const ASCII: Record<string, string> = { "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": ", ", "\u2018": "'", "\u2019": "'",
  "\u201c": '"', "\u201d": '"', "\u00a0": " ", "\u202f": " ", "\u2009": " ", "\u2026": "..." };
function forSpeech(t: string) {
  t = t.replace(/\s*\u00b0\s*([FC])?\b/g, (_, u) => " degrees" + (u === "C" ? " Celsius" : ""));
  t = t.replace(/[\u2010-\u2014\u2018\u2019\u201c\u201d\u00a0\u202f\u2009\u2026]/g, (c) => ASCII[c] || c);
  return t.replace(/[*_#`>|~\u2022\u25cf\u25aa]/g, "").replace(/https?:\/\/\S+/g, "");
}
const KEYWORDS = new Set(`weather crew park parks pool pools task tasks log report reports remind reminder reminders storm snow briefing
calendar search news who what when where how why which is are can could would will do does did tell say set add
read give show check find list start stop cancel update call open close any anything help bambi temperature
forecast rain wind due overdue schedule meeting time today tomorrow tonight week supplies safety
hi hello hey morning afternoon evening thanks thank goodbye bye yes yeah yep yup no nope ok okay sure correct
right please repeat again done note notes`.split(/\s+/));
function strayText(q: string) {
  q = q.trim();
  const words = (q.toLowerCase().match(/[a-z']+/g) || []).map((w) => w.split("'")[0]);
  if (words.some((w) => KEYWORDS.has(w))) return false;
  return words.length < 3 || q.endsWith("...") || q.endsWith("\u2026");
}
function isStray(m: { role: string; content: string }[]) {
  if (!m.length || m[m.length - 1].role !== "user") return false;
  if (m.length >= 2 && m[m.length - 2].role === "assistant" && m[m.length - 2].content.trimEnd().endsWith("?")) return false;
  const lines = m[m.length - 1].content.split("\n").filter((l) => l.trim());
  if (lines.length && strayText(lines[lines.length - 1])) return true;
  const keep = lines.filter((l) => !strayText(l));
  if (keep.length && keep.length < lines.length) m[m.length - 1].content = keep.join("\n");
  return false;
}
function toMessages(raw: any[]): { role: string; content: string }[] {
  const out: { role: string; content: string }[] = [];
  for (const m of raw || []) {
    if (m.role !== "user" && m.role !== "assistant") continue;
    const text = (typeof m.content === "string" ? m.content : Array.isArray(m.content)
      ? m.content.filter((p: any) => p?.type === "text").map((p: any) => p.text || "").join(" ") : "").trim();
    if (!text) continue;
    if (out.length && out[out.length - 1].role === m.role) out[out.length - 1].content += "\n" + text;
    else out.push({ role: m.role, content: text });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out.length ? out.slice(-12) : [{ role: "user", content: "Hello" }];
}

// ---------------------------------------------------------------- background: reminders to phones, snow alerts
async function tick(): Promise<Record<string, unknown>> {
  const due: any[] = await db(`bambi_reminders?pushed=eq.false&due=lte.${new Date().toISOString()}`);
  for (const r of due) { await push("Bambi reminder", r.what); await db(`bambi_reminders?id=eq.${r.id}`, { method: "PATCH", body: JSON.stringify({ pushed: true }) }); }
  let storm = "";
  try {
    const [sid, text] = await stormAlerts();
    const old = await kvGet("storm_note");
    if (sid && sid !== old?.id) { await kvPut("storm_note", { id: sid, text, said: false }); await push("Bambi snow alert", text + " Storm checklist: " + CHECKLIST); storm = "new"; }
    else if (!sid && old) await kvPut("storm_note", null);
  } catch (_) { storm = "skipped"; }
  let refreshed = 0;
  if (parts().mi < 15 && PU_MCP_URL && PU_MCP_KEY) for (const n of REFRESH_TOOLS) { try { await puCall(n, {}); refreshed++; } catch (_) { /* later */ } }
  return { reminders_pushed: due.length, storm, refreshed };
}

// ---------------------------------------------------------------- app version (from the app's own GitHub build)
// No shared password: GitHub signs a short-lived token for the build (OIDC); we check the signature, the repo and the branch.
const GH_ISS = "https://token.actions.githubusercontent.com";
const GH_JWKS = createRemoteJWKSet(new URL(GH_ISS + "/.well-known/jwks"));
async function appVersion(req: Request): Promise<Response> {
  try {
    const { payload: p } = await jwtVerify(req.headers.get("x-github-token") || "", GH_JWKS, { issuer: GH_ISS, audience: "bambi-app" });
    if (String(p.repository).toLowerCase() !== "bombarules/bambiaiuios" || p.ref !== "refs/heads/main" || String(p.event_name).startsWith("pull_request")) throw new Error("no");
  } catch (_) { return json({ detail: "not allowed" }, 401); }
  const b = await req.json().catch(() => ({}));
  const vc = +b.versionCode, vn = String(b.versionName || "").replace(/[^\w.\- ]/g, "").slice(0, 20);
  if (!Number.isInteger(vc) || vc < 1) return json({ detail: "bad version" }, 400);
  await kvPut("app_version", { versionCode: vc, versionName: vn, at: new Date().toISOString() });
  return json({ ok: true, versionCode: vc });
}

// ---------------------------------------------------------------- HTTP
const json = (b: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store", ...extra } });
function authed(req: Request) { return !!PROXY_TOKEN && req.headers.get("authorization") === `Bearer ${PROXY_TOKEN}`; }
function chunk(id: string, delta: unknown, finish: string | null = null) {
  return `data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model: "bambi",
    choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
function randomCode() { const a = new Uint32Array(1); crypto.getRandomValues(a); return String(a[0] % 1000000).padStart(6, "0"); }
function safeEqual(a: string, b: string) { if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }

async function chat(req: Request): Promise<Response> {
  const body = await req.json().catch(() => ({}));
  const messages = toMessages(body.messages);
  const id = "chatcmpl-" + crypto.randomUUID().replace(/-/g, "").slice(0, 24);
  const reply = (content: string) => json({ id, object: "chat.completion", created: Math.floor(Date.now() / 1000), model: "bambi",
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] });
  const sse = (gen: (send: (s: string) => void) => Promise<void>) => {
    const enc = new TextEncoder();
    const stream = new ReadableStream({ async start(ctrl) { await gen((s) => ctrl.enqueue(enc.encode(s))); ctrl.close(); } });
    return new Response(stream, { headers: { ...CORS, "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
  };
  if (isStray(messages)) {
    if (!body.stream) return reply("");
    return sse(async (send) => { send(chunk(id, { role: "assistant", content: "" })); send(chunk(id, {}, "stop")); send("data: [DONE]\n\n"); });
  }
  const work = (async () => { try { return forSpeech(await answer(messages)) || SORRY; } catch (e) { console.error("answer failed:", e); return SORRY; } })();
  if (!body.stream) return reply(await work);
  return sse(async (send) => {
    send(chunk(id, { role: "assistant", content: "" }));
    let done = false; work.then(() => { done = true; });
    await Promise.race([work, sleep(2500)]);
    if (!done) {                       // slow answer: say something now so they know Bambi heard
      send(chunk(id, { content: "One sec. " }));
      while (!done) { await Promise.race([work, sleep(10000)]); if (!done) send(chunk(id, { content: "" })); }
    }
    send(chunk(id, { content: await work })); send(chunk(id, {}, "stop")); send("data: [DONE]\n\n");
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*?\/bambi(?=\/|$)/, "") || "/";
  try {
    await loadConfig();
    if (path === "/setup" && req.method === "POST") return await setup(req);
    if (path === "/app/version" && req.method === "POST") return await appVersion(req);
    if (path === "/" || path === "/health")
      return json({ ok: true, version: VERSION, provider: "free", model: LLM_MODEL, home: "park-universe",
        park_universe: !!(PU_MCP_URL && PU_MCP_KEY), llm_key: !!LLM_KEY, token_set: !!PROXY_TOKEN, persona_chars: PERSONA.length });
    if (path === "/pair/claim" && req.method === "GET") {
      const code = (url.searchParams.get("code") || "").replace(/\D/g, "");
      const p = await kvGet("pair");
      if (!p?.code || Date.now() > p.exp) { await kvPut("pair", null); return json({ detail: "no active pairing code" }, 410); }
      if (!safeEqual(code, p.code)) {
        const tries = (p.tries || 0) + 1;
        await kvPut("pair", tries >= 5 ? null : { ...p, tries });
        return json({ detail: "wrong code" }, 403);
      }
      await kvPut("pair", null);
      if (!PROXY_TOKEN) return json({ detail: "BAMBI_PROXY_TOKEN is not set" }, 503);
      return json({ token: PROXY_TOKEN });
    }
    if (!authed(req)) return json({ detail: "bad token" }, 401);
    if (path === "/v1/models") return json({ object: "list", data: [{ id: "bambi", object: "model", owned_by: "bambi" }] });
    if (path === "/v1/chat/completions" && req.method === "POST") return await chat(req);
    if (path === "/pair/new" && req.method === "POST") {
      const code = randomCode();
      await kvPut("pair", { code, exp: Date.now() + 600000, tries: 0 });
      return json({ code });
    }
    if (path === "/tick") return json(await tick());
    // App updates: each GitHub build puts the newest installer (bambi.apk) in Park Universe's private bucket, then tells us its version.
    if (path === "/app/latest.json" || path === "/app/apk") {
      const v = await kvGet("app_version");
      if (!v?.versionCode) return json({ detail: "no update published yet" }, 404);
      if (path === "/app/latest.json") return json({ versionCode: v.versionCode, versionName: v.versionName || "" });
      const r = await fetch(`${SUPABASE_URL}/storage/v1/object/pu-private-apps/bambi.apk`, { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } });
      if (!r.ok) { await r.body?.cancel(); return json({ detail: "no update published yet" }, 404); }
      const h: Record<string, string> = { ...CORS, "Content-Type": "application/vnd.android.package-archive", "Cache-Control": "no-store",
        "Content-Disposition": 'attachment; filename="BambiAiUiOs.apk"' };
      const len = r.headers.get("content-length"); if (len) h["Content-Length"] = len;
      return new Response(r.body, { headers: h });
    }
    return json({ detail: "not found" }, 404);
  } catch (e) {
    console.error(e);
    return json({ detail: "server error" }, 500);
  }
});
