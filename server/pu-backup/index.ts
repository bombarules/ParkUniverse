// Park Universe weekly backup. Actions: run, check (practice restore), restore (add missing rows; schedule key only), status, link, saved.
// Callers: the weekly schedule (x-backup-key, kept in Vault) or a signed-in admin. verify_jwt is off because this file checks both itself.
// File: one .ndjson.gz made of gzip parts, one part per page of rows: {"t":"items","rows":[...]}. Photo files are {"t":"_file","path","b64"}.
import { createClient } from "npm:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const sb = createClient(URL_, KEY, { auth: { persistSession: false } });
const BUCKET = "pu-backups", KEEP = 8;
// table, primary key, rows per page, columns
const T: [string, string, number, string][] = [
  ["items", "id", 60, "*"], ["photos", "id", 500, "*"], ["pu_encounters", "id", 500, "*"], ["public_reports", "id", 20, "*"], ["pu_visits", "id", 1000, "*"],
  ["pu_item_history", "id", 1000, "*"], ["mca_kv", "k", 50, "*"], ["pu_guides", "path", 200, "path,title,folder,body,updated_at"], ["pool_maintenance_log", "id", 500, "*"],
  ["bambi_kv", "key", 200, "*"], ["bambi_notes", "id", 1000, "*"], ["bambi_reminders", "id", 1000, "*"], ["profiles", "id", 500, "*"]];
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (j: unknown, status = 200) => new Response(JSON.stringify(j), { status, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

async function gz(text: string) { return new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()); }
async function ungz(b: Blob) { return await new Response(b.stream().pipeThrough(new DecompressionStream("gzip"))).text(); }

async function run() {
  const parts: { t: string; o: number; l: number }[] = [], chunks: Uint8Array[] = [], tables: Record<string, number> = {};
  let off = 0, files = 0;
  const add = async (t: string, text: string) => { const z = await gz(text + "\n"); parts.push({ t, o: off, l: z.length }); chunks.push(z); off += z.length; };
  for (const [t, pk, size, cols] of T) {
    let n = 0;
    for (;;) {
      const r = await fetch(`${URL_}/rest/v1/${t}?select=${cols}&order=${pk}.asc&limit=${size}&offset=${n}`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, Prefer: "count=exact" } });
      if (!r.ok) throw new Error(`${t}: ${r.status} ${(await r.text()).slice(0, 200)}`);
      const total = +(r.headers.get("content-range") || "").split("/")[1], text = await r.text();
      if (text === "[]") break;
      await add(t, `{"t":"${t}","rows":${text}}`);
      n = Math.min(n + size, total); if (n >= total) break;
    }
    tables[t] = n;
  }
  const walk = async (dir: string): Promise<string[]> => {
    const all: string[] = [];
    for (let o = 0;; o += 1000) {
      const { data, error } = await sb.storage.from("pu-photos").list(dir, { limit: 1000, offset: o }); fail(error);
      for (const f of data!) { const p = dir ? `${dir}/${f.name}` : f.name; if (f.id) all.push(p); else all.push(...await walk(p)); }
      if (data!.length < 1000) return all;
    }
  };
  for (const p of await walk("")) {
    const { data, error } = await sb.storage.from("pu-photos").download(p); fail(error);
    await add("_file", JSON.stringify({ t: "_file", path: p, type: data!.type, b64: encodeBase64(await data!.arrayBuffer()) })); files++;
  }
  const path = `park-universe-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.ndjson.gz`;
  const up = await sb.storage.from(BUCKET).upload(path, new Blob(chunks as BlobPart[], { type: "application/gzip" }), { contentType: "application/gzip", upsert: true }); fail(up.error);
  const { data: row, error } = await sb.from("pu_backup_log").insert({ path, bytes: off, tables, parts, files }).select("id").single(); fail(error);
  // keep the newest 8, and never drop the last one that passed its check
  const { data: old } = await sb.from("pu_backup_log").select("id,path,ok").order("at", { ascending: false });
  const good = old?.find((x) => x.ok)?.id, drop = (old || []).slice(KEEP).filter((x) => x.id !== good);
  if (drop.length) { const d = await sb.storage.from(BUCKET).remove(drop.map((x) => x.path)); if (!d.error) await sb.from("pu_backup_log").delete().in("id", drop.map((x) => x.id)); }
  return { id: row!.id, path, bytes: off, tables, files };
}

async function load(mode: "drill" | "restore", id?: number) {
  let q = sb.from("pu_backup_log").select("*").order("at", { ascending: false }).limit(1); if (id) q = q.eq("id", id);
  const { data, error } = await q; fail(error); const b = data?.[0]; if (!b) throw new Error("No backup yet");
  const f = await sb.storage.from(BUCKET).download(b.path); fail(f.error);
  if (mode === "drill") fail((await sb.rpc("pu_backup_drill_start")).error);
  let files = 0, bad = 0; const added: Record<string, number> = {};
  for (const p of b.parts) {
    const text = await ungz(f.data!.slice(p.o, p.o + p.l));
    if (p.t === "_file") {
      if (mode === "restore") { const j = JSON.parse(text); const u = Uint8Array.from(atob(j.b64), (c) => c.charCodeAt(0)); await sb.storage.from("pu-photos").upload(j.path, u, { contentType: j.type, upsert: false }); }
      else if (!/"b64":"[^"]+"\}\s*$/.test(text)) bad++;
      files++; continue;
    }
    const rows = text.trim().slice(`{"t":"${p.t}","rows":`.length, -1);
    const r = await fetch(`${URL_}/rest/v1/rpc/pu_backup_load`, { method: "POST", headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" }, body: `{"p_table":"${p.t}","p_mode":"${mode}","p_rows":${rows}}` });
    const t = await r.text(); if (!r.ok) throw new Error(`${p.t}: ${t.slice(0, 300)}`);
    added[p.t] = (added[p.t] || 0) + +t;
  }
  if (mode === "restore") return { from: b.path, added, files };
  const d = await sb.rpc("pu_backup_drill_finish", { p_id: b.id }); fail(d.error);
  if (files !== b.files || bad) { await sb.from("pu_backup_log").update({ ok: false }).eq("id", b.id); return { ...d.data, ok: false, files, bad }; }
  return { ...d.data, files };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json().catch(() => ({})), key = req.headers.get("x-backup-key"); let who = "";
    if (key) { const k = await sb.rpc("pu_backup_key_ok", { p_key: key }); if (k.data !== true) return out({ error: "Not allowed" }, 401); }
    else {
      const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""), u = jwt ? await sb.auth.getUser(jwt) : null;
      if (!u?.data?.user) return out({ error: "Sign in first" }, 401);
      const p = await sb.from("profiles").select("role,name").eq("id", u.data.user.id).single();
      if (p.data?.role !== "admin") return out({ error: "Admins only" }, 403); who = p.data.name || "admin";
    }
    if (body.action === "run") return out(await run());
    if (body.action === "check") return out(await load("drill", body.id));
    if (body.action === "restore") return key ? out(await load("restore", body.id)) : out({ error: "Not allowed" }, 403);
    if (body.action === "status") { const { data, error } = await sb.from("pu_backup_log").select("id,at,bytes,tables,files,checked_at,ok,saved_at").order("at", { ascending: false }).limit(KEEP + 1); fail(error); return out({ backups: data }); }
    if (body.action === "link") {
      const { data, error } = await sb.from("pu_backup_log").select("id,path").order("at", { ascending: false }).limit(1); fail(error); if (!data?.length) return out({ error: "No backup yet" }, 404);
      const s = await sb.storage.from(BUCKET).createSignedUrl(data[0].path, 600, { download: data[0].path }); fail(s.error);
      await sb.from("pu_backup_log").update({ saved_at: new Date().toISOString(), saved_by: who }).eq("id", data[0].id);
      return out({ url: s.data!.signedUrl, name: data[0].path });
    }
    return out({ error: "Unknown action" }, 400);
  } catch (e) { console.error(e); return out({ error: (e as Error).message }, 500); }
});
