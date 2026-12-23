/* Park Universe team sync (Supabase)
 * Sign in -> every item and photo syncs to the cloud and to every teammate's phone, live.
 * Works offline: changes wait on the phone and upload when signal returns.
 * Roles: admin (everything + people), editor (add/change), viewer (look only), pending (waiting for approval).
 * Also: back up everything to a file (save it to OneDrive) and restore from one.
 */
(function () {
  "use strict";
  var URL_ = "https://obfembzzqikqufuyniuc.supabase.co";
  var KEY = "sb_publishable_0V-jBlBehb8fOwx-W_A6pg_lejmjqxs";
  var FN = URL_ + "/functions/v1/pu-admin";
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var LS = { get: function (k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  var toast = function (t, ms) { if (window.PU && PU.toast) PU.toast(t, ms); };
  var A = function () { return window.PUAssets && PUAssets._sync; };

  var sb = null, session = null, profile = null, busy = false, again = false, timer = 0, live = null, lastErr = "", lastSync = LS.get("pu-sync-at", 0), online = navigator.onLine !== false;
  function client() {
    if (!sb && window.supabase && supabase.createClient) sb = supabase.createClient(URL_, KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "pu-auth" } });
    return sb;
  }
  function role() { return profile ? profile.role : null; }
  function canWrite() { return role() === "admin" || role() === "editor"; }
  function canRead() { return canWrite() || role() === "viewer"; }

  /* ---------------- status ---------------- */
  function pendingCount() { var a = A(); if (!a) return 0; var n = a.all().filter(function (x) { return x.dirty !== false; }).length; return n + LS.get("pu-del", []).length; }
  function ago(t) { if (!t) return "never"; var s = Math.round((Date.now() - t) / 1000); return s < 60 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : s < 86400 ? Math.round(s / 3600) + " h ago" : new Date(t).toLocaleDateString(); }
  function statusText() {
    if (!session) return "Not signed in \u00b7 data stays on this phone";
    if (!profile) return "Signing in\u2026";
    if (role() === "pending") return "Waiting for an admin to approve you";
    if (busy) return "Syncing\u2026";
    var p = pendingCount();
    if (!online) return "Offline \u00b7 " + p + " change" + (p === 1 ? "" : "s") + " waiting";
    if (lastErr) return "Sync problem: " + lastErr;
    var nb = Object.keys(LS.get("pu-sync-bad", {}) || {}).length;
    return "Synced " + ago(lastSync) + (p && canWrite() ? " \u00b7 " + p + " waiting" : "") + (nb ? " \u00b7 " + nb + " couldn\u2019t upload (tries again in 6 h or when edited)" : "") + (role() === "viewer" ? " \u00b7 view only" : "");
  }
  var statusCbs = [];
  function emit() { var t = statusText(); statusCbs.forEach(function (f) { try { f(t); } catch (e) {} }); var el = $("syStatus"); if (el) el.textContent = t; }

  /* ---------------- rows <-> items ---------------- */
  function num(v) { return typeof v === "number" && isFinite(v) ? v : null; }
  function toRow(a) { var s = A(); return { id: a.id, layer: s.layerOf(a) || "assets", type: a.type || "other", park: a.park || null, lng: num(a.lng), lat: num(a.lat), acc: num(a.acc),
    coords: a.coords || null, cond: a.cond || null, label: a.label || null, notes: a.notes || null, props: a.props || {}, photo_count: Math.max(0, Math.round(+a.photoCount || 0)),
    last_photo: a.lastPhoto ? new Date(a.lastPhoto).toISOString() : null, deleted: false, created_at: new Date(a.created || Date.now()).toISOString() }; }
  function fromRow(r) { return { id: r.id, type: r.type, park: r.park || "", lng: r.lng, lat: r.lat, acc: r.acc, coords: r.coords || undefined, cond: r.cond || undefined, label: r.label || "", notes: r.notes || "",
    props: r.props || {}, photoCount: r.photo_count || 0, lastPhoto: r.last_photo ? Date.parse(r.last_photo) : null, created: Date.parse(r.created_at), updated: Date.parse(r.updated_at), dirty: false, synced: true }; }

  /* ---------------- sync ---------------- */
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(syncNow, ms == null ? 2500 : ms); }
  function syncNow() {
    if (!session || !canRead() || !online) { emit(); return Promise.resolve(); }
    if (busy) { again = true; return Promise.resolve(); }
    busy = true; emit();
    var p = canWrite() ? push() : Promise.resolve();
    return p.then(pull).then(function () { lastSync = Date.now(); LS.set("pu-sync-at", lastSync); lastErr = ""; })
      .catch(function (e) { lastErr = /failed to fetch|network/i.test(String(e && e.message || e)) ? "can't reach the server" : String(e && e.message || e).slice(0, 80); })
      .then(function () { busy = false; emit(); if (again) { again = false; schedule(500); } });
  }
  /* keep each upload small: records with inline photos (field reports) can be ~50 KB each */
  function sizeChunks(a) { var o = [], cur = [], sz = 0;
    a.forEach(function (x) { var n = 0; try { n = JSON.stringify(toRow(x)).length; } catch (e) {}
      if (cur.length && (cur.length >= 200 || sz + n > 1500000)) { o.push(cur); cur = []; sz = 0; } cur.push(x); sz += n; });
    if (cur.length) o.push(cur); return o; }
  function chunk(a, n) { var o = []; for (var i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; }
  function push() {
    var s = A(), dirty = s.all().filter(function (x) { return x.dirty !== false; }), stamps = {};
    dirty.forEach(function (x) { stamps[x.id] = x.updated; });
    var seq = Promise.resolve();
    /* v2.29.0: if the server turns a batch down, send its records one by one so a single bad record can't hold up the rest
       (it used to fail the whole batch, retry every minute, and leave its photos with nothing to attach to) */
    var bad = LS.get("pu-sync-bad", {}) || {}, now = Date.now();
    dirty = dirty.filter(function (x) { var b = bad[x.id]; return !b || b.u !== x.updated || now - b.t > 6 * 3600000; });
    var one = function (x) { return sb.from("items").upsert(toRow(x)).then(function (r) {
      if (r.error) { if (/^(4|5)\d\d$/.test(String(r.status)) && r.status !== 401 && r.status !== 403 && r.status < 500) { bad[x.id] = { t: Date.now(), u: x.updated, m: String(r.error.message || r.error.code || "").slice(0, 120) }; LS.set("pu-sync-bad", bad); return; } throw r.error; }
      if (bad[x.id]) { delete bad[x.id]; LS.set("pu-sync-bad", bad); } return s.markClean(x.id, stamps[x.id]); }); };
    sizeChunks(dirty).forEach(function (part) { seq = seq.then(function () { return sb.from("items").upsert(part.map(toRow)).then(function (r) {
      if (r.error) { if (r.status === 401 || r.status === 403 || r.status >= 500 || !r.status) throw r.error;
        var q = Promise.resolve(); part.forEach(function (x) { q = q.then(function () { return one(x); }); }); return q; }
      return Promise.all(part.map(function (x) { return s.markClean(x.id, stamps[x.id]); })); }); }); });
    seq = seq.then(function () { var del = LS.get("pu-del", []); if (!del.length) return;
      var row = function (d) { return { id: d.id, layer: d.layer || "assets", type: d.type || "other", deleted: true }; };
      var drop = function () { var now = LS.get("pu-del", []); LS.set("pu-del", now.slice(del.length)); };
      return sb.from("items").upsert(del.map(row)).then(function (r) { if (!r.error) return drop();
        if (r.status === 401 || r.status === 403 || r.status >= 500 || !r.status) throw r.error;
        /* one at a time; a delete the server can't take (nothing there to delete) is dropped instead of retried forever */
        var q = Promise.resolve(); del.forEach(function (d) { q = q.then(function () { return sb.from("items").upsert(row(d)); }); }); return q.then(drop); }); });
    seq = seq.then(function () { return s.photos(); }).then(function (ps) {
      var items = {}; s.all().forEach(function (x) { items[x.id] = x; });
      var todo = ps.filter(function (p) { return p.synced === false || (p.synced == null && p.blob); }), q = Promise.resolve();
      todo.forEach(function (p) { var it = items[p.asset];
        if (!it) { p.synced = true; p.orphan = true; q = q.then(function () { return s.putPhoto(p); }); return; }   /* its item was deleted: nothing to attach to */
        if (it.dirty !== false) return;                                                                         /* wait until the item itself is on the server */
        q = q.then(function () { var path = p.asset + "/" + p.id + ".jpg";
        return sb.storage.from("pu-photos").upload(path, p.blob, { contentType: "image/jpeg", upsert: true }).then(function (r) { if (r.error) throw r.error;
          return sb.from("photos").upsert({ id: p.id, item_id: p.asset, path: path, taken_at: new Date(p.date).toISOString(), lat: p.lat, lng: p.lng, acc: p.acc }); })
          .then(function (r) { if (r.error) { if (r.error.code === "23503") return; throw r.error; } p.synced = true; p.path = path; return s.putPhoto(p); }); }); });
      return q; });
    return seq;
  }
  function since(key) { var t = LS.get(key, null); return t ? new Date(Date.parse(t) - 10000).toISOString() : "1970-01-01T00:00:00Z"; }
  function pullTable(table, key, apply) {
    var mark = LS.get(key, null), from = since(key);
    /* Pages go by (updated_at, id), not updated_at alone: one bulk upload gives hundreds of rows the same updated_at,
       and paging past a timestamp used to skip the rest of the rows that shared it. */
    function page(afterT, afterId) {
      var q = sb.from(table).select("*").order("updated_at", { ascending: true }).order("id", { ascending: true }).limit(500);
      q = afterId ? q.or('updated_at.gt."' + afterT + '",and(updated_at.eq."' + afterT + '",id.gt."' + afterId + '")') : q.gt("updated_at", afterT);
      return q.then(function (r) {
        if (r.error) throw r.error; var rows = r.data || [], seq = Promise.resolve();
        rows.forEach(function (row) { seq = seq.then(function () { return apply(row); }); if (!mark || row.updated_at > mark) mark = row.updated_at; });
        return seq.then(function () { if (mark) LS.set(key, mark); if (rows.length === 500) { var last = rows[rows.length - 1]; return page(last.updated_at, last.id); } });
      });
    }
    return page(from, null);
  }
  /* Phones and browsers that pulled before the paging fix may have skipped rows: read everything once more. */
  if (LS.get("pu-wm-pullv", 0) < 2) { try { localStorage.removeItem("pu-wm-items"); localStorage.removeItem("pu-wm-photos"); } catch (e) {} LS.set("pu-wm-pullv", 2); }
  function pull() {
    var s = A(), touched = false;
    return pullTable("items", "pu-wm-items", function (row) {
      if (row.deleted) return s.removeRemote(row.id).then(function (c) { touched = touched || c; });
      return s.applyRemote(fromRow(row)).then(function (c) { touched = touched || c; });
    }).then(function () { return s.photos(); }).then(function (local) {
      var have = {}, items = {}; local.forEach(function (p) { have[p.id] = p; }); s.all().forEach(function (a) { items[a.id] = 1; });
      return pullTable("photos", "pu-wm-photos", function (row) {
        if (row.deleted) { if (have[row.id]) { touched = true; return s.delPhoto(row.id); } return; }
        if (have[row.id] || !items[row.item_id]) return;   /* skip photos of items that were deleted */
        touched = true;
        return s.putPhoto({ id: row.id, asset: row.item_id, date: Date.parse(row.taken_at), lat: row.lat, lng: row.lng, acc: row.acc, path: row.path, synced: true, blob: null });
      });
    }).then(function () { if (touched) return s.recount().then(function () { s.refresh(); }); });
  }
  function download(path) { if (!sb || !session) return Promise.resolve(null); return sb.storage.from("pu-photos").download(path).then(function (r) { return r.error ? null : r.data; }); }

  function goLive() {
    if (live || !sb || document.hidden) return;
    live = sb.channel("pu-live").on("postgres_changes", { event: "*", schema: "public", table: "items" }, function () { schedule(800); })
      .on("postgres_changes", { event: "*", schema: "public", table: "photos" }, function () { schedule(800); }).subscribe();
  }
  function stopLive() { if (live && sb) { try { sb.removeChannel(live); } catch (e) {} try { sb.realtime.disconnect(); } catch (e) {} } live = null; }

  /* ---------------- accounts ---------------- */
  function loadProfile() {
    if (!session) { profile = null; return Promise.resolve(); }
    return sb.from("profiles").select("*").eq("id", session.user.id).maybeSingle().then(function (r) {
      var cached = LS.get("pu-profile", null);
      if (r.error && cached && cached.id === session.user.id) profile = cached;            /* offline: use the last known role */
      else if (r.error) profile = { id: session.user.id, email: session.user.email, role: "editor", name: "", guess: true };   /* offline, first time on v2.8: the server still checks every change */
      else { profile = r.data || { id: session.user.id, email: session.user.email, role: "pending", name: "" }; LS.set("pu-profile", profile); }
      if (window.PUAssets && PUAssets.setReadOnly) PUAssets.setReadOnly(profile.role === "viewer" || profile.role === "pending" || profile.role === "contractor");
    });
  }
  function afterAuth() { return loadProfile().then(function () { emit(); if (canRead()) { goLive(); return syncNow(); } }); }
  function signIn(email, pw) { var em = String(email).trim().toLowerCase(); return sb.auth.signInWithPassword({ email: em, password: pw }).then(function (r) { if (r.error) throw r.error; session = r.data.session; LS.set("pu-last-email", em); return afterAuth(); }); }
  function signOut() { stopLive(); try { if (window.caches) caches.delete("pu-mine"); localStorage.removeItem("bambi.token"); localStorage.removeItem("bambi.turns"); } catch (e) {} return sb.auth.signOut({ scope: "local" }).catch(function () {}).then(function () { session = null; profile = null; LS.set("pu-wm-items", null); LS.set("pu-wm-photos", null); LS.set("pu-profile", null);
    if (window.PUAssets && PUAssets.setReadOnly) PUAssets.setReadOnly(false); emit(); gate("signin"); }); }
  function callAdmin(body) {
    var h = { "Content-Type": "application/json", apikey: KEY }; if (session) h.Authorization = "Bearer " + session.access_token;
    return fetch(FN, { method: "POST", headers: h, body: JSON.stringify(body) }).then(function (r) { return r.json().catch(function () { return { error: "Server error " + r.status }; }); })
      .then(function (j) { if (j.error) throw new Error(j.error); return j; });
  }

  /* ---------------- backup to a file (OneDrive) ---------------- */
  function b64(blob) { return new Promise(function (res) { var r = new FileReader(); r.onload = function () { res(String(r.result).split(",")[1]); }; r.onerror = function () { res(null); }; r.readAsDataURL(blob); }); }
  function backup(withPhotos) {
    var s = A(); toast("Making the backup\u2026");
    var ids = {}; s.all().forEach(function (a) { ids[a.id] = 1; });
    return s.photos().then(function (ps) {
      ps = ps.filter(function (p) { return ids[p.asset]; });
      var out = { app: "Park Universe", kind: "backup", version: 1, made: new Date().toISOString(), items: s.all().map(function (a) { var c = JSON.parse(JSON.stringify(a)); delete c.dirty; return c; }), photos: [] };
      if (!withPhotos) { out.photos = ps.map(function (p) { return { id: p.id, asset: p.asset, date: p.date, lat: p.lat, lng: p.lng, acc: p.acc, path: p.path || null }; }); return out; }
      var q = Promise.resolve();
      ps.forEach(function (p) { q = q.then(function () { return s.blobOf(p); }).then(function (bl) { return bl ? b64(bl) : null; }).then(function (d) {
        out.photos.push({ id: p.id, asset: p.asset, date: p.date, lat: p.lat, lng: p.lng, acc: p.acc, path: p.path || null, jpeg: d }); }); });
      return q.then(function () { return out; });
    }).then(function (out) {
      var name = "park-universe-backup-" + new Date().toISOString().slice(0, 10) + (withPhotos ? "-with-photos" : "") + ".json", text = JSON.stringify(out);
      if (window.AndroidApp && AndroidApp.saveText) AndroidApp.saveText(name, text);
      else { var b = new Blob([text], { type: "application/json" }), u = URL.createObjectURL(b), l = document.createElement("a"); l.href = u; l.download = name; document.body.appendChild(l); l.click(); setTimeout(function () { URL.revokeObjectURL(u); l.remove(); }, 3000); }
      toast("Choose OneDrive (or any folder) in the save screen.", 4000);
      return { items: out.items.length, photos: out.photos.length };
    });
  }
  function restoreFile(file) {
    var s = A();
    return file.text().then(function (t) { var j = JSON.parse(t); if (!j || j.app !== "Park Universe" || !Array.isArray(j.items)) throw new Error("That isn't a Park Universe backup.");
      var mine = {}; s.all().forEach(function (a) { mine[a.id] = a; }); var added = 0, q = Promise.resolve();
      j.items.forEach(function (a) { var l = mine[a.id]; if (l && (l.updated || 0) >= (a.updated || 0)) return; added++;
        q = q.then(function () { a.dirty = true; return s.applyRemote(Object.assign({}, a, { dirty: true })).then(function () { return null; }); }); });
      return q.then(function () { return s.photos(); }).then(function (ps) { var have = {}; ps.forEach(function (p) { have[p.id] = 1; }); var pq = Promise.resolve(), np = 0;
        (j.photos || []).forEach(function (p) { if (have[p.id]) return; np++;
          pq = pq.then(function () { var blob = null; if (p.jpeg) { var bin = atob(p.jpeg), u8 = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); blob = new Blob([u8], { type: "image/jpeg" }); }
            return s.putPhoto({ id: p.id, asset: p.asset, date: p.date, lat: p.lat, lng: p.lng, acc: p.acc, path: p.path, blob: blob, synced: blob ? false : !!p.path }); }); });
        return pq.then(function () { return s.recount(); }).then(function () { s.refresh(); schedule(300); return { items: added, photos: np }; }); });
    });
  }

  /* ---------------- UI ---------------- */
  var st = document.createElement("style");
  st.textContent = ".sy-badge{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:800;padding:3px 10px;border-radius:99px;background:rgba(29,42,32,.08);text-transform:capitalize}" +
    ".sy-badge.admin{background:#7c3aed;color:#fff}.sy-badge.editor{background:#0e7490;color:#fff}.sy-badge.viewer{background:#475569;color:#fff}.sy-badge.contractor{background:#b45309;color:#fff}.sy-badge.pending{background:#a16207;color:#fff}" +
    ".sy-status{margin:8px 0 2px;font-size:13.5px;color:var(--mut)}.sy-user{display:grid;grid-template-columns:1fr auto;gap:4px 8px;align-items:center;padding:10px 2px;border-bottom:1px solid var(--line)}" +
    ".sy-user b{font-size:14.5px}.sy-user small{color:var(--mut);display:block}.sy-user select{padding:7px 8px;border-radius:10px;border:1px solid var(--line);background:rgba(29,42,32,.07);color:var(--ink)}" +
    ".sy-user .ub{grid-column:1/-1;display:flex;gap:6px}.sy-user .ub button{flex:1;padding:7px;border-radius:10px;border:1px solid var(--line);background:rgba(29,42,32,.05);font-size:12.5px;font-weight:700}" +
    ".sy-err{color:#ff8a80;font-size:13px;margin:6px 0}.sy-link{background:none;border:0;color:#7cc0ff;font-weight:700;padding:8px 0;font-size:13.5px}";
  document.head.appendChild(st);
  var shell = document.createElement("div");
  shell.innerHTML = '<div class="as-sheet glass" id="sySheet" hidden role="dialog" aria-label="Team sync"><div class="hd2"><h3 id="syT">Team sync</h3><button class="x" style="position:static" id="syX" aria-label="Close">&#10005;</button></div><div class="as-body" id="syBody"></div></div>';
  document.body.appendChild(shell);
  function show(on) { $("sySheet").hidden = !on; var sc = $("asScrim"); if (sc) sc.hidden = !on; }
  $("syX").onclick = function () { show(false); };
  function field(id, label, type, ph, extra) { return '<div class="as-f"><label for="' + id + '">' + label + '</label><input id="' + id + '" type="' + (type || "text") + '" placeholder="' + (ph || "") + '" ' + (extra || "") + "></div>"; }
  function open() { if (gated()) { render(); return; } if (window.PU && PU.closeAll) PU.closeAll(); show(true); render(); }
  /* the sign-in screens draw into the full-screen gate when it is up, otherwise into the Team sync sheet */
  function bodyEl() { return gated() ? $("gtBody") : $("syBody"); }
  function setTitle(t) { var el = gated() ? $("gtT") : $("syT"); if (el) el.textContent = t; }
  function render() {
    if (gated()) return gateRender();
    var b = $("syBody");
    if (!client()) { b.innerHTML = '<p class="sy-err">The sync library didn\u2019t load. Reopen Park Universe.</p>'; return; }
    if (!session) {
      $("syT").textContent = "Sign in to your team";
      b.innerHTML = '<p class="mut" style="margin:0 0 6px">Sign in so everything you map is saved to the cloud and shared with your team. Without signing in, data stays on this phone only.</p>' +
        field("syEmail", "Email", "email", "you@mca80238.com", 'autocomplete="username"') + field("syPw", "Password", "password", "", 'autocomplete="current-password"') +
        '<div class="sy-err" id="syErr" hidden></div><div class="as-act"><button class="p" id="syIn">Sign in</button></div>' +
        '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><button class="sy-link" id="syForgot">Forgot password?</button><button class="sy-link" id="syBoot">Owner setup or new password</button></div>' + backupBlock();
      $("syIn").onclick = function () { var e = $("syEmail").value, p = $("syPw").value; if (!e || !p) return err("Enter your email and password.");
        this.disabled = true; signIn(e, p).then(function () { toast("Signed in."); render(); }, function (x) { err(/invalid/i.test(x.message) ? "Wrong email or password." : x.message); $("syIn").disabled = false; }); };
      $("syBoot").onclick = renderBoot; $("syForgot").onclick = renderForgot; wireBackup(); return;
    }
    $("syT").textContent = "Team sync";
    var r = role() || "pending";
    b.innerHTML = '<div style="display:flex;align-items:center;gap:10px"><div style="flex:1;min-width:0"><b style="font-size:16px">' + esc(profile && profile.name || session.user.email) + '</b><div class="mut" style="font-size:13px">' + esc(session.user.email) + '</div></div><span class="sy-badge ' + r + '">' + r + '</span></div>' +
      '<p class="sy-status" id="syStatus">' + esc(statusText()) + '</p>' +
      (r === "pending" ? '<p class="mut">An admin needs to approve your account before you can see the team\u2019s maps. Ask them to open Team sync \u2192 People.</p>' : '<div class="as-act"><button class="p" id="syNow">\u21bb Sync now</button></div>') +
      (r === "admin" ? '<div class="as-sec">People</div><div id="syUsers"><div class="mut">Loading\u2026</div></div><div class="as-sec">Add a person</div>' +
        field("syNName", "Name", "text", "First Last") + field("syNEmail", "Email", "email", "name@mca80238.com") + field("syNPw", "Starting password (8+ characters)", "text", "", 'autocomplete="off"') +
        '<div class="as-f"><label for="syNRole">Role</label><select id="syNRole"><option value="editor">Editor \u2014 can add and change</option><option value="viewer">Viewer \u2014 look only</option><option value="admin">Admin \u2014 everything + people</option></select></div>' +
        '<div class="sy-err" id="syErr" hidden></div><div class="as-act"><button class="p" id="syAdd">Add person</button></div><p class="src">Give them the email and starting password. They sign in from Team sync on their phone.</p>' : "") +
      (r === "admin" ? '<div class="as-sec">Weekly backup</div><div id="syWk"><div class="mut">Checking\u2026</div></div>' : "") + backupBlock() + '<div class="as-act"><button class="d" id="syOut">Sign out</button></div>';
    if ($("syNow")) $("syNow").onclick = function () { syncNow().then(render); };
    $("syOut").onclick = function () { signOut().then(render); };
    wireBackup();
    if (r === "admin") { loadWeekly(); loadUsers(); $("syAdd").onclick = addPerson; }
  }
  /* v2.40.0: the server backs everything up every Sunday and practices restoring it (pu-backup). Admins see the result here. */
  function callBackup(action, id) { return fetch(URL_ + "/functions/v1/pu-backup", { method: "POST", headers: { "Content-Type": "application/json", apikey: KEY, Authorization: "Bearer " + session.access_token }, body: JSON.stringify({ action: action, id: id }) })
    .then(function (r) { return r.json().catch(function () { return { error: "Server error " + r.status }; }); }).then(function (j) { if (j.error) throw new Error(j.error); return j; }); }
  function loadWeekly() { if (!session || !$("syWk")) return; callBackup("status").then(function (j) { var box = $("syWk"); if (!box) return; var l = (j.backups || [])[0], sv = (j.backups || []).filter(function (x) { return x.saved_at; })[0];
      var day = function (t) { return new Date(t).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }); }, n = l ? Object.keys(l.tables || {}).reduce(function (s, k) { return s + (+l.tables[k] || 0); }, 0) : 0;
      box.innerHTML = '<p class="sy-status"></p><p class="sy-status"></p><div class="as-act"><button class="p" id="syWkGet"' + (l ? "" : " disabled") + '>\u2b07 Save a copy off the server</button><button id="syWkRun">Back up now</button></div><p class="src">Every Sunday night the server saves all records and photos, then practices restoring them. It keeps the last 8 weeks. Save a copy to OneDrive or a computer about once a month. The file has private reports in it, so keep it somewhere only you can open.</p>';
      var p = box.querySelectorAll(".sy-status"); p[0].textContent = !l ? "No backup yet." : "Last backup " + day(l.at) + ": " + n.toLocaleString() + " records, " + (l.bytes / 1048576).toFixed(1) + " MB. " + (l.ok ? "\u2713 Practice restore passed." : l.ok === false ? "\u26a0 Practice restore FAILED." : "Practice restore not run yet.");
      p[1].textContent = sv ? "Last copy taken off the server: " + day(sv.saved_at) + "." : "No copy taken off the server yet.";
      $("syWkGet").onclick = function () { var b = this; b.disabled = true; callBackup("link").then(function (x) { toast("Downloading " + x.name + ". Move it to OneDrive when it finishes.", 5000); location.href = x.url; setTimeout(loadWeekly, 1500); }, function (x) { toast(friendly(x.message)); b.disabled = false; }); };
      $("syWkRun").onclick = function () { var b = this; b.disabled = true; b.textContent = "Backing up\u2026"; callBackup("run").then(function (x) { if ($("syWkRun")) $("syWkRun").textContent = "Checking it\u2026"; return callBackup("check", x.id); }).then(function (x) { toast(x.ok ? "Backed up, and the practice restore passed." : "Backed up, but the practice restore failed.", 4000); loadWeekly(); }, function (x) { toast(friendly(x.message), 5000); loadWeekly(); }); };
    }, function (x) { var box = $("syWk"); if (box) box.innerHTML = '<div class="mut"></div>', box.firstChild.textContent = friendly(x.message); }); }
  function friendly(t) { return /failed to fetch|network|load failed|networkerror/i.test(String(t)) ? "Can't reach the server \u2014 check your connection and try again." : t; }
  function err(t) { var e = $("syErr"); if (e) { e.textContent = friendly(t); e.hidden = !t; } }
  function backupBlock() { return '<div class="as-sec">Backup (OneDrive)</div><div class="as-act"><button id="syBk">\u2b07 Back up everything</button><button id="syBkP">\u2b07 Back up with photos</button><button id="syRs">\u2b06 Restore a backup</button></div>' +
    '<p class="src">The backup saves to any folder you pick, including OneDrive. Restore adds anything missing from this phone.</p>'; }
  function wireBackup() {
    $("syBk").onclick = function () { backup(false); }; $("syBkP").onclick = function () { backup(true); };
    $("syRs").onclick = function () { var i = document.createElement("input"); i.type = "file"; i.accept = "application/json,.json"; i.style.display = "none"; document.body.appendChild(i);
      i.onchange = function () { if (i.files && i.files[0]) restoreFile(i.files[0]).then(function (n) { toast("Restored " + n.items + " items and " + n.photos + " photos."); }, function (x) { toast(x.message || "Couldn't read that backup."); }); };
      i.click(); setTimeout(function () { i.remove(); }, 60000); };
  }
  function renderForgot() {
    setTitle("Forgot password");
    bodyEl().innerHTML = '<p class="mut" style="margin:0 0 6px">Enter your email. Your admin will see the request in Team sync, set a new password and tell you what it is.</p>' +
      field("syFEmail", "Email", "email", "you@mca80238.com") + '<div class="sy-err" id="syErr" hidden></div><p class="mut" id="syFDone" hidden style="color:#2f7a52">Request sent. Ask your admin to check Team sync \u2192 People.</p>' +
      '<div class="as-act"><button class="p" id="syFGo">Ask an admin for a new password</button><button id="syFBack">Back</button></div>' +
      '<p class="src">Are you an owner (dchagolla@mca80238.com or bombarules@gmail.com)? Use <b>Owner setup or new password</b> with the setup code to set a new password yourself.</p>';
    $("syFBack").onclick = render;
    $("syFGo").onclick = function () { var e = $("syFEmail").value.trim(); if (!e) return err("Enter your email."); var btn = this; btn.disabled = true;
      callAdmin({ action: "request_reset", email: e }).then(function () { err(""); $("syFDone").hidden = false; }, function (x) { err(x.message); btn.disabled = false; }); };
  }
  function renderBoot() {
    setTitle("Owner setup or new password");
    bodyEl().innerHTML = '<p class="mut" style="margin:0 0 6px">For the owner emails only. Enter the setup code and choose a password. The first time, this makes your admin account; after that it sets a new password if you forgot yours.</p>' +
      field("syCode", "Setup code", "text", "XXXX-XXXX-XXXX", 'autocapitalize="characters" autocomplete="off"') + field("syBName", "Your name", "text", "") +
      field("syBEmail", "Owner email", "email", "") + field("syBPw", "New password (8+ characters)", "password", "", 'autocomplete="new-password"') + field("syBPw2", "Repeat password", "password", "", 'autocomplete="new-password"') +
      '<div class="sy-err" id="syErr" hidden></div><div class="as-act"><button class="p" id="syBGo">Save and sign in</button><button id="syBBack">Back</button></div>';
    $("syBBack").onclick = render;
    $("syBGo").onclick = function () { var c = $("syCode").value, e = $("syBEmail").value.trim().toLowerCase(), p = $("syBPw").value;
      if (p !== $("syBPw2").value) return err("The passwords don't match."); if (p.length < 8) return err("Use at least 8 characters.");
      this.disabled = true; var btn = this;
      var wasReset = false;
      callAdmin({ action: "bootstrap", code: c, email: e, password: p, name: $("syBName").value }).then(function (r) { wasReset = !!r.reset; return signIn(e, p); })
        .then(function () { toast(wasReset ? "New password saved. You're signed in." : "Admin account ready. You're signed in."); afterGate(); render(); }, function (x) { err(x.message); btn.disabled = false; }); };
  }
  function loadUsers() {
    sb.from("profiles").select("*").order("role").order("email").then(function (r) {
      var box = $("syUsers"); if (!box) return; if (r.error) { box.innerHTML = '<div class="sy-err">' + esc(r.error.message) + "</div>"; return; }
      box.innerHTML = "";
      shareRoster(r.data || []);
      (r.data || []).forEach(function (u) { var d = document.createElement("div"); d.className = "sy-user"; var meRow = session && u.id === session.user.id;
        d.innerHTML = '<div><b></b><small></small></div><select aria-label="Role"><option value="admin">Admin</option><option value="editor">Editor</option><option value="viewer">Viewer</option><option value="contractor">Contractor</option><option value="pending">Pending</option></select>' +
          (meRow ? "" : '<div class="ub"><button class="pw">Reset password</button><button class="rm">Remove</button></div>');
        d.querySelector("b").textContent = (u.reset_requested_at ? "\ud83d\udd11 " : "") + (u.name || u.email); d.querySelector("small").textContent = u.email + (meRow ? " (you)" : "") + (u.reset_requested_at ? " \u00b7 asked for a new password" : "");
        if (u.reset_requested_at && !meRow) d.style.background = "rgba(234,179,8,.10)";
        var sel = d.querySelector("select"); sel.value = u.role; sel.disabled = meRow;
        sel.onchange = function () { sb.from("profiles").update({ role: sel.value }).eq("id", u.id).then(function (x) { toast(x.error ? x.error.message : (u.name || u.email) + " is now " + sel.value + "."); }); };
        if (!meRow) {
          d.querySelector(".pw").onclick = function () { var p = prompt("New password for " + u.email + " (8+ characters)"); if (!p) return;
            callAdmin({ action: "set_password", user_id: u.id, password: p }).then(function () { toast("Password changed. Tell " + (u.name || u.email) + "."); loadUsers(); }, function (x) { toast(x.message); }); };
          if (u.reset_requested_at) { var pb = d.querySelector(".pw"); pb.textContent = "\ud83d\udd11 Set new password"; pb.style.borderColor = "#eab308"; }
          d.querySelector(".rm").onclick = function () { if (!confirm("Remove " + u.email + " from Park Universe?")) return;
            callAdmin({ action: "delete_user", user_id: u.id }).then(function () { toast("Removed."); loadUsers(); }, function (x) { toast(x.message); }); };
        }
        box.appendChild(d); });
    });
  }
  /* the team's names (no emails) saved as a synced record, so anyone can pick who a task is for */
  function shareRoster(users) {
    var s = window.PUAssets; if (!s || !s.byId || role() !== "admin") return;
    var names = users.filter(function (u) { return u.role === "admin" || u.role === "editor"; }).map(function (u) { return (u.name || String(u.email || "").split("@")[0]).trim(); }).filter(Boolean).sort();
    var a = s.byId("roster") || { id: "roster", type: "roster", created: Date.now(), photoCount: 0, park: "", label: "Team", notes: "", props: {} };
    if (JSON.stringify((a.props || {}).names || []) === JSON.stringify(names)) return;
    a.props = { names: names }; s.save(a).catch(function () {});
  }
  function addPerson() {
    var name = $("syNName").value, email = $("syNEmail").value, pw = $("syNPw").value, r = $("syNRole").value;
    if (!email || pw.length < 8) return err("Enter an email and a starting password of 8+ characters.");
    err(""); $("syAdd").disabled = true;
    callAdmin({ action: "create_user", name: name, email: email, password: pw, role: r }).then(function () { toast(email + " added as " + r + "."); render(); },
      function (x) { err(x.message); $("syAdd").disabled = false; });
  }


  /* ---------------- sign-in screen: the first page ---------------- */
  var gst = document.createElement("style");
  gst.textContent = "#gate{position:fixed;inset:0;z-index:15;overflow:auto;background:radial-gradient(120% 70% at 50% 0%,#14304a 0%,#08121c 55%,#05080d 100%);color:var(--ink);" +
    "padding:calc(28px + env(safe-area-inset-top,0px)) 16px calc(24px + env(safe-area-inset-bottom,0px))}" +
    "#gate .gw{max-width:420px;margin:0 auto}#gate .gl{display:flex;align-items:center;gap:12px;margin:8px 0 26px}#gate .gl svg{width:52px;height:52px;flex:none}" +
    "#gate .gl b{display:block;font-size:24px;letter-spacing:-.01em}#gate .gl small{display:block;color:var(--mut);font-size:13.5px}" +
    "#gate h2{font-size:19px;margin:0 0 4px}#gate .gc{background:rgba(10,18,30,.78);border:1px solid var(--line);border-radius:20px;padding:16px 16px 10px;box-shadow:0 10px 30px rgba(0,0,0,.4)}" +
    "#gate .as-f input{width:100%;box-sizing:border-box;padding:12px;border-radius:12px;border:1px solid var(--line);background:rgba(29,42,32,.07);color:var(--ink);font:inherit;font-size:16px}" +
    "#gate .as-f{display:flex;flex-direction:column;gap:5px;margin:10px 0}" +
    "#gate .as-act button.p{background:linear-gradient(135deg,#3a6e46,#2f5d3a);color:#ffffff;border:0;padding:13px 8px;font-size:15px}" +
    "#gate .gx{display:flex;gap:8px;margin-top:18px}#gate .gx button{flex:1;padding:11px 8px;border-radius:14px;border:1px solid var(--line);background:rgba(29,42,32,.05);font-weight:700;font-size:13.5px;color:var(--ink)}" +
    "#gate .gf{color:var(--mut);font-size:12px;text-align:center;margin-top:16px}" +
    "body.gated .dock,body.gated .top{visibility:hidden}body.gated #drawer{z-index:16}";
  document.head.appendChild(gst);
  var gateEl = document.createElement("div"); gateEl.id = "gate"; gateEl.hidden = true; gateEl.setAttribute("role", "dialog"); gateEl.setAttribute("aria-label", "Sign in to Park Universe");
  var logo = (document.querySelector("#brand svg") || {}).outerHTML || "";
  gateEl.innerHTML = '<div class="gw"><div class="gl">' + logo + '<div><b>Park Universe</b><small>Central Park parks, pools and grounds</small></div></div>' +
    '<div class="gc"><h2 id="gtT">Sign in</h2><div id="gtBody"></div></div><div class="gx" id="gtX"></div><p class="gf" id="gtF"></p></div>';
  document.body.appendChild(gateEl);
  var gateState = "", gateWhy = "", typedEmail = "";
  function gated() { return !gateEl.hidden; }
  function gate(state, why) { gateState = state || "signin"; gateWhy = why || ""; gateEl.hidden = false; document.body.classList.add("gated"); if (window.PU && PU.closeAll) try { PU.closeAll(); } catch (e) {} show(false); gateRender(); }
  function ungate() { if (!gated()) return; gateEl.hidden = true; document.body.classList.remove("gated"); }
  function afterGate() { if (!session) return gate("signin"); if (role() === "pending") return gate("pending"); ungate(); }
  function gateRender() {
    var b = $("gtBody"), x = $("gtX"), native = !!window.BombaNative;
    x.innerHTML = native ? '<button id="gtApps">▦ Apps</button><button id="gtHome">🏠 Home screen</button>' : "";
    if ($("gtApps")) $("gtApps").onclick = function () { if (window.PU && PU.openApps) PU.openApps(); };
    if ($("gtHome")) $("gtHome").onclick = function () { try { BombaNative.homeSettings(); } catch (e) {} };
    $("gtF").textContent = "Version " + ((window.PoolBridge && PoolBridge.version && (function () { try { return PoolBridge.version(); } catch (e) { return ""; } })()) || "web");
    if (!client()) { setTitle("Can’t start"); b.innerHTML = '<p class="sy-err">The sign-in library didn’t load. Close Park Universe and open it again.</p>'; return; }
    if (gateState === "pending" && session) {
      setTitle("Waiting for approval");
      b.innerHTML = '<p class="mut" style="margin:0 0 6px">You’re signed in as <b>' + esc(session.user.email) + '</b>. An admin needs to approve your account before you can see the team’s map. Ask them to open Menu ⋮ → Team sync → People and set your role.</p>' +
        '<div class="sy-err" id="syErr" hidden></div><div class="as-act"><button class="p" id="gtAgain">Check again</button><button id="gtOut">Sign out</button></div>';
      $("gtAgain").onclick = function () { var btn = this; btn.disabled = true; loadProfile().then(function () { if (role() !== "pending") { afterAuth(); afterGate(); toast("You’re approved. Welcome."); } else { err("Not approved yet."); btn.disabled = false; } }, function () { btn.disabled = false; }); };
      $("gtOut").onclick = function () { signOut(); };
      return;
    }
    setTitle("Sign in");
    b.innerHTML = '<p class="mut" style="margin:0 0 4px">Use the email and password your admin gave you.</p>' + (gateWhy ? '<p class="sy-err">' + esc(gateWhy) + "</p>" : "") +
      field("syEmail", "Email", "email", "you@mca80238.com", 'autocomplete="username" autocapitalize="off"') + field("syPw", "Password", "password", "", 'autocomplete="current-password"') +
      '<div class="sy-err" id="syErr" hidden></div><div class="as-act"><button class="p" id="syIn">Sign in</button></div>' +
      '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><button class="sy-link" id="syForgot">Forgot password?</button><button class="sy-link" id="syBoot">Owner setup</button></div>';
    $("syEmail").value = typedEmail || LS.get("pu-last-email", "") || ""; $("syEmail").oninput = function () { typedEmail = this.value; };
    var go = function () { var e = $("syEmail").value, p = $("syPw").value; if (!e || !p) return err("Enter your email and password.");
      if (navigator.onLine === false) return err("No signal. Signing in the first time needs the internet; after that the app works offline.");
      $("syIn").disabled = true; $("syIn").textContent = "Signing in…";
      signIn(e, p).then(function () { afterGate(); if (!gated()) toast("Welcome" + (profile && profile.name ? ", " + profile.name.split(" ")[0] : "") + "."); },
        function (x) { err(/invalid/i.test(x.message) ? "Wrong email or password." : x.message); $("syIn").disabled = false; $("syIn").textContent = "Sign in"; }); };
    $("syIn").onclick = go; $("syPw").onkeydown = function (ev) { if (ev.key === "Enter") go(); };
    $("syForgot").onclick = renderForgot; $("syBoot").onclick = renderBoot;
    setTimeout(function () { try { ($("syEmail").value ? $("syPw") : $("syEmail")).focus(); } catch (e) {} }, 60);
  }
  /* show the sign-in screen right away when this phone has never signed in, so the map never flashes first */
  try { if (!localStorage.getItem("pu-auth")) gate("signin"); } catch (e) { gate("signin"); }

  /* ---------------- start ---------------- */
  function start() {
    if (!client()) { emit(); gate("signin"); return; }
    sb.auth.getSession().then(function (r) { session = r.data && r.data.session || null; if (!session) { emit(); gate("signin"); return; } return afterAuth().then(afterGate); })
      .catch(function () { emit(); if (!session) gate("signin"); });
    sb.auth.onAuthStateChange(function (ev, s) { if (ev === "TOKEN_REFRESHED" || ev === "SIGNED_IN") session = s; if (ev === "SIGNED_OUT") { session = null; profile = null; emit(); gate("signin", "You were signed out. Sign in again."); } });
    if (window.PUAssets && PUAssets.onChange) PUAssets.onChange(function () { if (session && canWrite()) schedule(); else emit(); });
    window.addEventListener("online", function () { online = true; schedule(300); });
    window.addEventListener("offline", function () { online = false; emit(); });
    /* off screen: close the live connection so the phone uses no data; back on screen: reconnect and catch up */
    document.addEventListener("visibilitychange", function () { if (document.hidden) { stopLive(); return; } if (session) { if (canRead()) goLive(); schedule(400); } });
    setInterval(function () { if (session && !document.hidden) syncNow(); else emit(); }, 60000);
  }
  window.PUSync = { auth: function () { return session ? { url: URL_, key: KEY, token: session.access_token } : null; }, open: open, syncNow: syncNow, status: statusText, onStatus: function (f) { statusCbs.push(f); }, download: download, role: role, backup: backup, restoreFile: restoreFile,
    signIn: function (e, p) { return signIn(e, p).then(afterGate); }, signOut: signOut, pending: pendingCount, email: function () { return session && session.user && session.user.email || ""; }, signedIn: function () { return !!session; }, gated: gated,
    who: function () { return profile && String(profile.name || "").trim() ? String(profile.name).trim() : session && session.user && session.user.email ? session.user.email.split("@")[0] : ""; }, _state: function () { return { session: !!session, profile: profile, busy: busy, lastErr: lastErr }; }, _client: function () { return sb; } };
  if (window.PUAssets && PUAssets.ready) PUAssets.ready.then(start); else start();
})();
