/* Facilities Monthly Impact: the executive director's monthly report, on its own page.
 *
 * Reads the Park Universe team data (Supabase project "ParkUniverse", table `items`) after sign-in. Any Park Universe
 * account with the Viewer, Editor or Admin role can read it; Editors and Admins can also write each area's
 * "who it helped" sentence and choose its photo. Those are kept in the team settings record
 * (props.impact["YYYY-MM" or "YYYY"][area] = { text, photo, by, at }), the same place the Park Universe app uses,
 * so both show the same report.
 *
 * Field reports carry their photo inline (about 56 KB each), so the list is loaded without photos and only the
 * few photos on screen are fetched, by id.
 *
 * Links: #2026-11 opens November 2026, #2026 the whole year. #impact=2026-11 (the Park Universe form) works too.
 */
(function () {
  "use strict";
  var SUPA_URL = "https://obfembzzqikqufuyniuc.supabase.co";
  var SUPA_KEY = "sb_publishable_0V-jBlBehb8fOwx-W_A6pg_lejmjqxs"; /* publishable key: safe in a web page, the data is protected by sign-in rules */
  var HOUR = 36e5;
  var sb = supabase.createClient(SUPA_URL, SUPA_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "mca-impact-auth" } });
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : (many || one + "s")); }
  function ms(v) { if (typeof v === "number") return v; if (v && /^\d{10,}$/.test(v)) return +v; return Date.parse(v) || 0; }
  function toast(t, wait) { var d = document.createElement("div"); d.className = "toast"; d.textContent = t; document.body.appendChild(d); setTimeout(function () { d.remove(); }, wait || 2800); }

  /* Report categories grouped into the director's six areas (same as Park Universe impact.js). */
  var AREAS = [
    { id: "aquatics", name: "Aquatics", icon: "🏊", cats: ["Pools"], noun: ["pool item", "pool items"],
      empty: "Pool work logged in Park Universe Reports under Pools, and pool check-ins, show here." },
    { id: "comms", name: "Communications", icon: "📣", cats: ["Signs", "Contacts", "Maps"], noun: ["sign, map or contact", "signs, maps and contacts"],
      empty: "Signs, maps and resident contacts logged in Park Universe Reports show here." },
    { id: "admin", name: "Administration / Finance", icon: "💼", cats: ["HR", "Days", "Cool"], noun: ["admin and team item", "admin and team items"],
      empty: "Crew hours come from check-ins; HR, Days and team reports show here too." },
    { id: "community", name: "General community changes", icon: "🏘", cats: ["Residence", "Graffiti", "Security", "Cops", "Homeless", "Abandoned vehicles"], noun: ["resident and safety issue", "resident and safety issues"],
      empty: "Resident requests, graffiti and safety reports show here." },
    { id: "maint", name: "Maintenance / public spaces", icon: "🛠", cats: ["Parks", "Playground", "Electrical", "Equipment", "Water irrigation", "Trees", "Gardens", "Forebays", "Trash Cans", "Recycling", "Wildlife and habitat", "Trails and bikeways", "Baseball", "Snow", "Yard"], noun: ["park and public space fix", "park and public space fixes"],
      empty: "Repairs, irrigation, trees, playgrounds and snow work show here." },
    { id: "events", name: "Events", icon: "🎉", cats: ["Events"], noun: ["event item", "event items"],
      empty: "Event setups and recaps logged in Park Universe Reports under Events show here." }];
  var AREA_OF = {}; AREAS.forEach(function (a) { a.cats.forEach(function (c) { AREA_OF[c] = a.id; }); });
  var MO = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

  /* ---------------- state ---------------- */
  var me = null;            /* { id, email, name, role } */
  var DATA = null;          /* loaded records */
  var impact = {};          /* settings props.impact */
  var photos = {};          /* report id -> data URL ("" when none) */
  var cur = null;           /* current period */
  var editing = null;       /* area id being edited */

  /* ---------------- sign-in ---------------- */
  function show(view) { $("signin").hidden = view !== "signin"; $("report").hidden = view !== "report"; $("bar").hidden = view !== "report"; $("loading").hidden = view !== "loading"; }
  $("form").onsubmit = function (e) {
    e.preventDefault(); $("err").textContent = "";
    var btn = this.querySelector("button"); btn.disabled = true; btn.textContent = "Signing in…";
    sb.auth.signInWithPassword({ email: $("email").value.trim(), password: $("pass").value }).then(function (r) {
      btn.disabled = false; btn.textContent = "Sign in";
      if (r.error) { $("err").textContent = /invalid/i.test(r.error.message) ? "That email and password don't match. Try again, or ask the admin to reset it." : r.error.message; return; }
      start(r.data.session);
    }, function () { btn.disabled = false; btn.textContent = "Sign in"; $("err").textContent = "Can't reach the server. Check the internet connection."; });
  };
  $("signout").onclick = function () { sb.auth.signOut().then(function () { DATA = null; me = null; $("menuBox").hidden = true; show("signin"); }); };

  function start(session) {
    if (!session) { show("signin"); return; }
    show("loading"); $("loading").textContent = "Loading the report…";
    sb.from("profiles").select("id,email,name,role").eq("id", session.user.id).maybeSingle().then(function (r) {
      me = r.data || { id: session.user.id, email: session.user.email, role: null };
      if (["admin", "editor", "viewer"].indexOf(me.role) < 0) {
        show("signin"); $("err").textContent = me.role === "pending" ? "Your account is waiting for the admin to approve it." : "This account can't see team data yet. Ask the admin to make it a Viewer.";
        sb.auth.signOut(); return; }
      $("whoami").textContent = "Signed in as " + (me.name || me.email || "") + " · " + me.role;
      return load().then(function () { show("report"); render(fromHash() || cur || defaultPeriod()); });
    }).catch(function (e) { show("signin"); $("err").textContent = "Couldn't load the report: " + (e && e.message || e); });
  }

  /* ---------------- data ---------------- */
  function all(q) { /* page past the 1000-row limit */
    var out = [];
    function page(from) { return q().range(from, from + 999).then(function (r) { if (r.error) throw r.error; out = out.concat(r.data || []); return r.data && r.data.length === 1000 ? page(from + 1000) : out; }); }
    return page(0); }
  function items(type, cols) { return all(function () { return sb.from("items").select(cols).eq("type", type).not("deleted", "is", true).order("id"); }); }
  function load() {
    return Promise.all([
      items("frrep", "id,park,created_at,title:props->doc->>title,cat:props->doc->>cat,loc:props->doc->>loc,site:props->doc->>site,pri:props->doc->>pri,created:props->doc->>created,label"),
      items("frupd", "id,rid:props->doc->>reportId,status:props->doc->>status,created:props->doc->>created"),
      items("checkin", "id,park,inAt:props->inAt,outAt:props->outAt,minutes:props->minutes,who:props->who"),
      items("run", "id,park,kind:props->>kind,started:props->started"),
      sb.from("items").select("impact:props->impact").eq("id", "settings").maybeSingle().then(function (r) { return r.data || {}; }),
      all(function () { return sb.from("public_reports").select("id,created_at,place,category").order("created_at"); }).catch(function () { return []; })
    ]).then(function (res) {
      var last = {}, done = {};
      res[1].forEach(function (u) { if (!u.rid) return;
        if (!last[u.rid] || String(u.created) > String(last[u.rid].created)) last[u.rid] = u;
        if (u.status === "Done" && (!done[u.rid] || String(u.created) > String(done[u.rid]))) done[u.rid] = u.created; });
      var reports = res[0].map(function (a) { var rid = a.id.slice(3), st = last[rid] ? last[rid].status : "Open";
        return { id: a.id, t: ms(a.created) || ms(a.created_at), title: String(a.title || a.label || "Report"), area: AREA_OF[a.cat] || "maint", place: a.loc || a.site || a.park || "",
          pri: a.pri || "", status: st || "Open", doneAt: st === "Done" && done[rid] ? ms(done[rid]) : 0 }; });
      DATA = { reports: reports, checkins: res[2], runs: res[3], residents: res[5], byId: {} };
      reports.forEach(function (r) { DATA.byId[r.id] = r; });
      impact = (res[4] && res[4].impact) || {};
    }); }

  function fetchPhotos(ids) {
    ids = ids.filter(function (id) { return id && !(id in photos); });
    if (!ids.length) return Promise.resolve();
    return sb.from("items").select("id,photo:props->doc->>photo").in("id", ids).then(function (r) {
      ids.forEach(function (id) { photos[id] = ""; });
      (r.data || []).forEach(function (x) { photos[x.id] = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(x.photo || "") ? x.photo : ""; });
    }); }

  /* ---------------- periods ---------------- */
  function bounds(p) { return p.kind === "year" ? [new Date(p.y, 0, 1).getTime(), new Date(p.y + 1, 0, 1).getTime()] : [new Date(p.y, p.m, 1).getTime(), new Date(p.y, p.m + 1, 1).getTime()]; }
  function keyOf(p) { return p.kind === "year" ? String(p.y) : p.y + "-" + ("0" + (p.m + 1)).slice(-2); }
  function nameOf(p) { return p.kind === "year" ? (p.y === new Date().getFullYear() ? p.y + " (year so far)" : String(p.y)) : new Date(p.y, p.m, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" }); }
  function prevOf(p) { return p.kind === "year" ? { kind: "year", y: p.y - 1 } : p.m ? { kind: "month", y: p.y, m: p.m - 1 } : { kind: "month", y: p.y - 1, m: 11 }; }
  function nextOf(p) { return p.kind === "year" ? { kind: "year", y: p.y + 1 } : p.m === 11 ? { kind: "month", y: p.y + 1, m: 0 } : { kind: "month", y: p.y, m: p.m + 1 }; }
  function parseKey(v) { var m = /^(\d{4})(?:-(\d{2}))?$/.exec(v || ""); if (!m) return null; return m[2] ? { kind: "month", y: +m[1], m: +m[2] - 1 } : { kind: "year", y: +m[1] }; }
  function fromHash() { var m = /^#(?:impact=?)?(\d{4}(?:-\d{2})?)?$/.exec(location.hash || ""); return m ? parseKey(m[1]) : null; }
  function defaultPeriod() { var n = new Date(); /* early in a month, the month that just ended is the one people want */
    return n.getDate() <= 7 ? { kind: "month", y: n.getMonth() ? n.getFullYear() : n.getFullYear() - 1, m: n.getMonth() ? n.getMonth() - 1 : 11 } : { kind: "month", y: n.getFullYear(), m: n.getMonth() }; }
  function oldestYear() { var t = Date.now(); DATA.reports.forEach(function (r) { if (r.t && r.t < t) t = r.t; }); return Math.max(new Date(t).getFullYear(), new Date().getFullYear() - 5); }

  /* ---------------- numbers ---------------- */
  function crunch(p) {
    var b = bounds(p), lo = b[0], hi = b[1], inP = function (t) { t = ms(t); return t >= lo && t < hi; }, out = {}, places = {};
    AREAS.forEach(function (a) { out[a.id] = { n: 0, done: 0, hot: 0, places: {}, list: [], extra: [] }; });
    DATA.reports.forEach(function (r) { var x = out[r.area];
      if (inP(r.t)) { x.n++; x.list.push(r); if (r.place) { x.places[r.place] = 1; places[r.place] = 1; } if (r.pri === "High" || r.pri === "Safety hazard") x.hot++; }
      if (r.doneAt && inP(r.doneAt)) x.done++; });

    var mins = 0, people = {}, poolVisits = 0, poolMins = 0, poolSet = {};
    DATA.checkins.forEach(function (c) { var inAt = ms(c.inAt); if (!inAt || !inP(inAt)) return;
      var end = ms(c.outAt) || Math.min(Date.now(), inAt + 8 * HOUR), m = c.minutes != null && c.minutes !== "" ? +c.minutes : Math.max(0, (end - inAt) / 6e4);
      if (!(m >= 0)) m = 0; m = Math.min(m, 16 * 60); mins += m; if (c.who) people[String(c.who).trim()] = 1; if (c.park) places[c.park] = 1;
      if (/pool\b/i.test(c.park || "")) { poolVisits++; poolMins += m; poolSet[c.park] = 1; } });
    var runs = DATA.runs.filter(function (r) { return inP(r.started); }), kind = function (k) { return runs.filter(function (r) { return r.kind === k; }).length; };
    var residents = DATA.residents.filter(function (x) { return inP(x.created_at); }).length;

    var q = out.aquatics, pools = Object.keys(poolSet).length, closings = kind("pclose");
    if (poolVisits) q.extra.push(plural(poolVisits, "pool visit") + (poolMins >= 30 ? " · " + Math.round(poolMins / 60) + " h on site" : ""));
    if (pools) q.extra.push(plural(pools, "pool") + " covered");
    if (closings) q.extra.push(plural(closings, "pool closed for the season", "pools closed for the season"));
    q.headline = q.n + poolVisits; q.label = q.n && poolVisits ? "pool items and visits" : poolVisits ? "pool visits" : null;

    var adm = out.admin, hours = Math.round(mins / 60), ppl = Object.keys(people).length;
    if (hours) adm.extra.push(hours + " crew hours on site"); if (ppl) adm.extra.push(plural(ppl, "person", "people") + " checked in");
    if (hours && hours >= adm.n) { adm.headline = hours; adm.label = "crew hours on site"; }

    var mt = out.maint, storms = kind("storm"), blow = kind("blowout");
    if (mt.done) mt.extra.push(plural(mt.done, "fix", "fixes") + " finished");
    if (storms) mt.extra.push(plural(storms, "snow event")); if (blow) mt.extra.push(plural(blow, "irrigation blowout"));

    var cm = out.community; if (residents) { cm.extra.push(plural(residents, "resident report") + " from park signs"); cm.headline = cm.n + residents; }

    AREAS.forEach(function (a) { var x = out[a.id]; if (x.headline == null) x.headline = x.n; if (!x.label) x.label = x.headline === 1 ? a.noun[0] : a.noun[1];
      x.list.sort(function (u, v) { return (v.status === "Done") - (u.status === "Done") || ((v.pri === "Safety hazard" || v.pri === "High") - (u.pri === "Safety hazard" || u.pri === "High")) || v.t - u.t; }); });
    var R = DATA.reports;
    return { areas: out, tot: { reports: R.filter(function (r) { return inP(r.t); }).length, done: R.filter(function (r) { return r.doneAt && inP(r.doneAt); }).length,
      hot: AREAS.reduce(function (n, a) { return n + out[a.id].hot; }, 0), places: Object.keys(places).length, hours: hours } };
  }
  function perMonth(y) { var c = {}; AREAS.forEach(function (a) { c[a.id] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; });
    DATA.reports.forEach(function (r) { var d = new Date(r.t); if (d.getFullYear() === y) c[r.area][d.getMonth()]++; }); return c; }
  function autoStory(x) { if (!x.headline) return "";
    var pl = Object.keys(x.places), where = pl.length ? (pl.length === 1 ? " at " + pl[0] : " across " + plural(pl.length, "property", "properties") + ", including " + pl.slice(0, 2).join(" and ")) : "";
    var done = x.done && x.done <= x.headline ? (x.done === x.headline ? (x.done === 1 ? ", and it’s finished" : ", and every one is finished") : ", and finished " + x.done + " of them") : "";
    return "Our team handled " + x.headline + " " + x.label + where + done + "."; }

  /* ---------------- stories (who it helped) ---------------- */
  function canEdit() { return me && (me.role === "admin" || me.role === "editor"); }
  function saveStory(key, area, patch) {
    /* read the latest settings record, change only this one entry, write it back */
    return sb.from("items").select("props").eq("id", "settings").maybeSingle().then(function (r) {
      if (r.error) throw r.error; if (!r.data) throw new Error("The team settings record is missing. Open Park Universe once as an admin.");
      var props = r.data.props || {}, all = props.impact = props.impact || {}, k = all[key] = all[key] || {};
      k[area] = Object.assign({}, k[area] || {}, patch, { by: me.name || me.email || "", at: Date.now() });
      return sb.from("items").update({ props: props, updated_by: me.id }).eq("id", "settings").select("id").then(function (w) {
        if (w.error) throw w.error; if (!w.data || !w.data.length) throw new Error("Not saved: this account can only read.");
        impact = props.impact; }); }); }

  /* ---------------- page ---------------- */
  function picker(p) { var now = new Date(), o = oldestYear(), opts = [], val = keyOf(p);
    for (var y = now.getFullYear(); y >= o; y--) opts.push('<option value="' + y + '">Year ' + y + "</option>");
    for (var d = new Date(now.getFullYear(), now.getMonth(), 1); d.getFullYear() >= o; d = new Date(d.getFullYear(), d.getMonth() - 1, 1))
      opts.push('<option value="' + d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + '">' + esc(d.toLocaleDateString(undefined, { month: "long", year: "numeric" })) + "</option>");
    if (!opts.some(function (o) { return o.indexOf('value="' + val + '"') >= 0; })) opts.unshift('<option value="' + val + '">' + esc(nameOf(p)) + "</option>");
    $("period").innerHTML = opts.join(""); $("period").value = val; }

  function render(p) {
    cur = p; var key = keyOf(p), D = crunch(p), P = crunch(prevOf(p)), st = impact[key] || {}, edit = canEdit(), pm = p.kind === "year" ? perMonth(p.y) : null, want = [];
    picker(p);
    if (location.hash !== "#" + key) try { history.replaceState(null, "", "#" + key); } catch (e) {}
    document.title = "Facilities Monthly Impact " + key;
    var fact = function (n, l) { return '<div class="fact"><b>' + n + "</b><span>" + esc(l) + "</span></div>"; };
    var h = "<h1>Facilities Monthly Impact — " + esc(nameOf(p)) + '</h1><p class="sub">Parks, pools and public spaces · prepared ' +
      esc(new Date().toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })) + "</p>" +
      '<div class="facts">' + fact(D.tot.reports, "reports logged") + fact(D.tot.done, "finished") + (D.tot.hot ? fact(D.tot.hot, "safety and high priority") : fact(D.tot.places || "—", D.tot.places === 1 ? "place served" : "places served")) + fact(D.tot.hours || "—", "crew hours on site") + "</div>";
    AREAS.forEach(function (a) {
      var x = D.areas[a.id], px = P.areas[a.id], s = st[a.id] || {}, story = String(s.text || "").trim(), auto = autoStory(x);
      var chosen = s.photo && DATA.byId[s.photo] ? DATA.byId[s.photo] : null;
      var ph = chosen || x.list.filter(function (r) { return photos[r.id] !== ""; })[0];
      if (ph) want.push(ph.id);
      var diff = x.headline - px.headline, delta = p.kind === "month" && (x.headline || px.headline) ? '<div class="delta ' + (diff > 0 ? "up" : diff < 0 ? "dn" : "") + '">' +
        (diff > 0 ? "▲ " + diff + " vs " : diff < 0 ? "▼ " + (-diff) + " vs " : "Same as ") + esc(nameOf(prevOf(p))) + "</div>" : "";
      var hl = x.list.slice(0, 4).map(function (r) { return "<li>" + esc(r.title) + " <small>· " + esc([r.place, new Date(r.t).toLocaleDateString(undefined, { month: "short", day: "numeric" })].filter(Boolean).join(" · ")) +
        (r.status === "Done" ? " · ✓ done" : "") + "</small>" + (edit ? ' <button class="pick" data-area="' + a.id + '" data-r="' + esc(r.id) + '" type="button" title="Use this photo" aria-label="Use this photo">📷</button>' : "") + "</li>"; }).join("");
      var bars = "";
      if (pm) { var arr = pm[a.id], mx = Math.max.apply(null, arr.concat([1]));
        bars = '<div class="bars" aria-label="Reports per month">' + arr.map(function (n) { return '<b style="height:' + Math.max(2, Math.round(n / mx * 100)) + '%" title="' + n + '" class="' + (n === mx && n ? "on" : "") + '"></b>'; }).join("") +
          '</div><div class="mo">' + MO.map(function (m) { return "<span>" + m + "</span>"; }).join("") + "</div>"; }
      var storyHtml = editing === a.id
        ? '<div class="editor"><textarea id="storyText" maxlength="400" placeholder="One or two sentences about who this helped">' + esc(story || auto) + '</textarea><div><button class="primary" id="storySave" type="button">Save</button><button id="storyCancel" type="button">Cancel</button>' +
          (story ? '<button id="storyClear" type="button">Use the automatic one</button>' : "") + "</div></div>"
        : story ? '<p class="story">' + esc(story) + "</p>" : auto ? '<p class="story auto">' + esc(auto) + "</p>" : '<p class="none">' + esc(a.empty) + "</p>";
      h += '<section class="area"><div class="head"><i>' + a.icon + "</i><h2>" + esc(a.name) + "</h2>" + (edit && editing !== a.id ? '<button class="ed" data-edit="' + a.id + '" type="button">✎ Who it helped</button>' : "") + "</div>" +
        '<div class="grid"><div><div class="big">' + x.headline + '</div><div class="lbl">' + esc(x.label) + (x.done && a.id !== "admin" && a.id !== "maint" ? " · " + x.done + " finished" : "") + "</div>" + delta + storyHtml +
        (x.extra.length ? '<div class="stats">' + x.extra.map(function (e) { return "<span>" + esc(e) + "</span>"; }).join("") + "</div>" : "") +
        (hl ? '<ul class="hl">' + hl + "</ul>" : "") + bars + "</div>" +
        (ph ? '<figure class="photo" data-ph="' + esc(ph.id) + '"><div class="ph"><img alt=""></div><figcaption>' + esc(ph.title) + (ph.place ? " · " + esc(ph.place) : "") + "</figcaption></figure>" : "<div></div>") + "</div></section>";
    });
    h += '<p class="foot">How areas are counted: Park Universe field reports by category (Aquatics = Pools; Communications = Signs, Contacts, Maps; Administration = HR, Days, team photos; ' +
      "Community = Residence, Graffiti, Security, Homeless, Abandoned vehicles; Events = Events; everything else is Maintenance), plus crew check-ins, seasonal runs and resident reports from park signs. " +
      "“Finished” counts reports marked Done in this period.</p>";
    var view = $("report"); view.innerHTML = h;
    wire(view, key);
    fillPhotos(view);
    fetchPhotos(want).then(function () { if (cur !== p) return;
      /* an area whose first report has no photo: try the next few */
      var more = []; AREAS.forEach(function (a) { var s = st[a.id] || {}; if (s.photo && DATA.byId[s.photo]) return;
        var list = D.areas[a.id].list, firstOk = list.filter(function (r) { return photos[r.id]; })[0]; if (!firstOk) more = more.concat(list.slice(0, 6).map(function (r) { return r.id; })); });
      var redo = function () { if (cur === p) { var sc = window.scrollY; render(p); window.scrollTo(0, sc); } };
      fillPhotos(view);
      var missing = want.some(function (id) { return photos[id] === ""; });
      if (more.length) fetchPhotos(more).then(function () { if (more.some(function (id) { return photos[id]; }) || missing) redo(); }); else if (missing) redo();
    }, function () {});
  }
  function fillPhotos(view) { [].forEach.call(view.querySelectorAll("[data-ph]"), function (f) { var src = photos[f.getAttribute("data-ph")]; var im = f.querySelector("img"); if (src && im.getAttribute("src") !== src) im.src = src; }); }

  function wire(view, key) {
    [].forEach.call(view.querySelectorAll("[data-edit]"), function (b) { b.onclick = function () { editing = b.getAttribute("data-edit"); render(cur); var t = $("storyText"); if (t) t.focus(); }; });
    [].forEach.call(view.querySelectorAll("[data-r]"), function (b) { b.onclick = function () { b.disabled = true;
      saveStory(key, b.getAttribute("data-area"), { photo: b.getAttribute("data-r") }).then(function () { toast("Photo set for this area."); render(cur); }, function (e) { b.disabled = false; toast(e.message || String(e), 4000); }); }; });
    var save = $("storySave"), cancel = $("storyCancel"), clear = $("storyClear");
    if (cancel) cancel.onclick = function () { editing = null; render(cur); };
    function put(text) { var area = editing; save.disabled = true;
      saveStory(key, area, { text: text }).then(function () { editing = null; toast("Saved. It shows in Park Universe too."); render(cur); }, function (e) { save.disabled = false; toast(e.message || String(e), 4000); }); }
    if (save) save.onclick = function () { put($("storyText").value.trim().slice(0, 400)); };
    if (clear) clear.onclick = function () { put(""); };
  }

  /* ---------------- bar ---------------- */
  function go(p) { editing = null; render(p); window.scrollTo(0, 0); }
  $("prev").onclick = function () { go(prevOf(cur)); };
  $("next").onclick = function () { go(nextOf(cur)); };
  $("period").onchange = function () { var q = parseKey(this.value); if (q) go(q); };
  $("print").onclick = function () { window.print(); };
  $("menu").onclick = function (e) { e.stopPropagation(); $("menuBox").hidden = !$("menuBox").hidden; };
  document.addEventListener("click", function (e) { if (!$("menuBox").contains(e.target)) $("menuBox").hidden = true; });
  $("copy").onclick = function () { var url = location.href.split("#")[0] + "#" + keyOf(cur), ok = function () { toast("Link copied."); };
    if (navigator.share && /Mobi/i.test(navigator.userAgent)) navigator.share({ title: document.title, url: url }).catch(function () {});
    else if (navigator.clipboard) navigator.clipboard.writeText(url).then(ok, function () { window.prompt("Copy this link:", url); });
    else window.prompt("Copy this link:", url); $("menuBox").hidden = true; };
  $("reload").onclick = function () { $("menuBox").hidden = true; photos = {}; show("loading"); load().then(function () { show("report"); render(cur); }, function (e) { show("report"); toast("Couldn't refresh: " + (e.message || e), 4000); }); };
  window.addEventListener("hashchange", function () { var q = fromHash(); if (q && DATA && keyOf(q) !== keyOf(cur)) go(q); });

  sb.auth.getSession().then(function (r) { start(r.data && r.data.session); }, function () { show("signin"); });
})();
