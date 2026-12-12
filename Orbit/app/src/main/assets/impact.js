/* Park Universe: MCA Monthly Impact, the executive director's report
 *
 * Work > MCA Monthly Impact (web link: #impact). One page per month, or the whole year, set out by the director's six areas:
 * Aquatics, Communications, Administration / Finance, General community changes, Maintenance / public spaces, Events.
 * Each area leads with one number that matters, a photo, a sentence about who it helped, and the top highlights.
 *
 * Everything comes from records the team already syncs: field reports (frrep) and their updates (frupd), tasks,
 * storms, check-ins, pool records and supply uses, plus resident reports from the park-sign QR form when they load.
 * Admins and editors can write each area's "who it helped" sentence and pick its photo; those are kept in the team
 * settings record (props.impact["YYYY-MM" or "YYYY"][area] = { text, photo, by, at }), so they sync and print too.
 * Viewers (the board, the director) see the same page and can only read and print it.
 *
 * Needs: window.PU, window.PUAssets, window.PUOps.
 */
(function () {
  "use strict";
  var A = window.PUAssets, PU = window.PU, O = window.PUOps;
  if (!A || !PU || !O || !O.ui) return;
  var U = O.util, esc = U.esc, plural = U.plural, HOUR = 36e5, DAY = 864e5;

  /* Report categories (Reports > New report) grouped into the director's areas. */
  var AREAS = [
    { id: "aquatics", name: "Aquatics", icon: "🏊", cats: ["Pools"], noun: ["pool item", "pool items"],
      empty: "Log pool work in Reports under Pools, or clock in at a pool, and it shows here." },
    { id: "comms", name: "Communications", icon: "📣", cats: ["Signs", "Contacts", "Maps"], noun: ["sign, map or contact", "signs, maps and contacts"],
      empty: "Log signs, maps and resident contacts in Reports under Signs, Contacts or Maps and they show here." },
    { id: "admin", name: "Administration / Finance", icon: "💼", cats: ["HR", "Days", "Cool"], noun: ["admin and team item", "admin and team items"],
      empty: "Crew hours come from check-ins; HR, Days and team (Cool) reports show here too." },
    { id: "community", name: "General community changes", icon: "🏘", cats: ["Residence", "Graffiti", "Security", "Cops", "Homeless", "Abandoned vehicles"], noun: ["resident and safety issue", "resident and safety issues"],
      empty: "Resident requests, graffiti and safety reports show here." },
    { id: "maint", name: "Maintenance / public spaces", icon: "🛠", cats: ["Parks", "Playground", "Electrical", "Equipment", "Water irrigation", "Trees", "Gardens", "Forebays", "Trash Cans", "Recycling", "Wildlife and habitat", "Trails and bikeways", "Baseball", "Snow", "Yard"], noun: ["park and public space fix", "park and public space fixes"],
      empty: "Repairs, irrigation, trees, playgrounds and snow work show here." },
    { id: "events", name: "Events", icon: "🎉", cats: ["Events"], noun: ["event item", "event items"],
      empty: "Log event setups and recaps in Reports under Events and they show here." }];
  var AREA_OF = {}; AREAS.forEach(function (a) { a.cats.forEach(function (c) { AREA_OF[c] = a.id; }); });
  function areaOf(cat) { return AREA_OF[cat] || "maint"; }

  var css = document.createElement("style");
  css.textContent =
    "#puPrint .imp-top{display:flex;gap:12px;align-items:flex-end;justify-content:space-between;flex-wrap:wrap}" +
    "#puPrint .imp-area{border:1px solid #d1d5db;border-radius:12px;padding:14px 16px;margin:14px 0;break-inside:avoid;page-break-inside:avoid}" +
    "#puPrint .imp-head{display:flex;align-items:center;gap:8px;margin:0 0 8px}#puPrint .imp-head h2{flex:1;margin:0;border:0;padding:0;font-size:17px}" +
    "#puPrint .imp-head i{font-style:normal;font-size:22px}" +
    "#puPrint .imp-grid{display:grid;grid-template-columns:1fr 2.3in;gap:14px;align-items:start}" +
    "#puPrint .imp-big{font-size:40px;font-weight:800;line-height:1;color:#c2410c}#puPrint .imp-lbl{font-size:13px;color:#374151;margin:2px 0 6px}" +
    "#puPrint .imp-delta{font-size:12px;color:#4b5563}#puPrint .imp-delta.up{color:#15803d}#puPrint .imp-delta.dn{color:#b91c1c}" +
    "#puPrint .imp-story{font-size:14.5px;margin:8px 0;padding:8px 10px;background:#fff7ed;border-left:4px solid #f97316;border-radius:4px}" +
    "#puPrint .imp-story.auto{background:#f8fafc;border-left-color:#94a3b8;color:#374151}" +
    "#puPrint .imp-stats{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}#puPrint .imp-stats span{font-size:12px;background:#f1f5f9;border-radius:999px;padding:3px 9px}" +
    "#puPrint .imp-hl{margin:6px 0 0;padding-left:18px;font-size:13px}#puPrint .imp-hl li{margin:2px 0}#puPrint .imp-hl small{color:#6b7280}" +
    "#puPrint .imp-photo img{width:100%;height:1.7in;object-fit:cover;border-radius:8px;display:block}#puPrint .imp-photo figcaption{font-size:11px;color:#4b5563;margin-top:3px}" +
    "#puPrint .imp-photo{margin:0}#puPrint .imp-ed{border:1px solid #f97316;background:#fff;color:#c2410c;border-radius:8px;padding:4px 10px;font-weight:700;font-size:12px;cursor:pointer}" +
    "#puPrint .imp-pick{border:0;background:none;color:#c2410c;font-size:12px;cursor:pointer;padding:0 0 0 4px}" +
    "#puPrint .imp-bars{display:flex;gap:2px;align-items:flex-end;height:34px;margin:6px 0 0}#puPrint .imp-bars b{flex:1;background:#fdba74;border-radius:2px 2px 0 0;min-height:1px}" +
    "#puPrint .imp-bars b.on{background:#ea580c}#puPrint .imp-mo{display:flex;gap:2px;font-size:9px;color:#6b7280}#puPrint .imp-mo span{flex:1;text-align:center}" +
    "#puPrint .imp-share{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:0 0 6px;font-size:12.5px;color:#4b5563}" +
    "#puPrint .imp-share input{flex:1;min-width:220px;font:12px ui-monospace,Menlo,monospace;padding:5px 8px;border:1px solid #d1d5db;border-radius:6px}" +
    "@media screen and (max-width:640px){#puPrint .imp-grid{grid-template-columns:1fr}#puPrint .imp-photo img{height:2.2in}" +
    "#puPrint .pbar:has(#impPer){gap:6px;padding-left:8px;padding-right:8px}#puPrint .pbar:has(#impPer) b{display:none}#puPrint .pbar #impPer{flex:1;min-width:0}" +
    "#puPrint .pbar:has(#impPer) button{padding:8px 10px}#puPrint .imp-share input{min-width:0}}" +
    "@media print{#puPrint .imp-bars b,#puPrint .imp-story,#puPrint .imp-stats span{-webkit-print-color-adjust:exact;print-color-adjust:exact}#puPrint .imp-area{border-color:#9ca3af}#puPrint .imp-ed,#puPrint .imp-pick,#puPrint .imp-share{display:none!important}}";
  document.head.appendChild(css);

  /* ---------------- data ---------------- */
  function live(a) { return a && !a.deleted; }
  function ms(v) { return typeof v === "number" ? v : Date.parse(v) || 0; }
  function settingsRec() { return O.settings ? O.settings() : A.byId("settings"); }
  function okPhoto(s) { return typeof s === "string" && /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(s) ? s : ""; }
  function reportsAll() {
    var all = A.all().filter(live), last = {}, done = {};
    all.forEach(function (a) { if (a.type !== "frupd") return; var d = (a.props || {}).doc || {}; if (!d.reportId) return;
      if (!last[d.reportId] || String(d.created) > String(last[d.reportId].created)) last[d.reportId] = d;
      if (d.status === "Done" && (!done[d.reportId] || String(d.created) > String(done[d.reportId]))) done[d.reportId] = d.created; });
    return all.filter(function (a) { return a.type === "frrep"; }).map(function (a) { var d = (a.props || {}).doc || {}, rid = a.id.slice(3), st = last[rid] ? last[rid].status : "Open";
      return { id: rid, t: ms(d.created) || a.created || 0, title: String(d.title || a.label || "Report"), cat: d.cat || "", area: areaOf(d.cat || ""), place: d.loc || d.site || a.park || "",
        pri: d.pri || "", status: st, doneAt: st === "Done" && done[rid] ? ms(done[rid]) : 0, photo: okPhoto(d.photo) }; }); }
  function recsOf(type) { return A.all().filter(function (a) { return live(a) && a.type === type; }); }
  function isPool(name) { return /pool\b/i.test(String(name || "")); }

  /* period: { kind: "month"|"year", y, m } -> [lo, hi), key, name */
  function bounds(p) { var lo = p.kind === "year" ? new Date(p.y, 0, 1) : new Date(p.y, p.m, 1), hi = p.kind === "year" ? new Date(p.y + 1, 0, 1) : new Date(p.y, p.m + 1, 1); return [lo.getTime(), hi.getTime()]; }
  function keyOf(p) { return p.kind === "year" ? String(p.y) : p.y + "-" + ("0" + (p.m + 1)).slice(-2); }
  function nameOf(p) { return p.kind === "year" ? (p.y === new Date().getFullYear() ? p.y + " so far" : String(p.y)) : new Date(p.y, p.m, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" }); }
  function prevOf(p) { return p.kind === "year" ? { kind: "year", y: p.y - 1 } : (p.m ? { kind: "month", y: p.y, m: p.m - 1 } : { kind: "month", y: p.y - 1, m: 11 }); }

  /* Everything one period needs, by area. */
  function crunch(p) {
    var b = bounds(p), lo = b[0], hi = b[1], inP = function (t) { t = ms(t); return t >= lo && t < hi; };
    var R = reportsAll(), out = {}, places = {};
    AREAS.forEach(function (a) { out[a.id] = { n: 0, done: 0, hot: 0, places: {}, list: [], photos: [], extra: [] }; });
    R.forEach(function (r) { var x = out[r.area];
      if (inP(r.t)) { x.n++; x.list.push(r); if (r.place) { x.places[r.place] = 1; places[r.place] = 1; } if (r.pri === "High" || r.pri === "Safety hazard") x.hot++; if (r.photo) x.photos.push(r); }
      if (r.doneAt && inP(r.doneAt)) x.done++; });

    /* check-ins (phones and T-Decks): crew hours, and pool visits for Aquatics */
    var ck = recsOf("checkin").filter(function (a) { return (a.props || {}).inAt && inP(a.props.inAt); }), mins = 0, people = {}, poolVisits = 0, poolMins = 0, poolSet = {};
    ck.forEach(function (a) { var pp = a.props, end = pp.outAt || Math.min(Date.now(), pp.inAt + 8 * HOUR), m = pp.minutes != null ? +pp.minutes : Math.max(0, (end - pp.inAt) / 6e4);
      if (!(m >= 0)) m = 0; m = Math.min(m, 16 * 60); mins += m; if (pp.who) people[pp.who] = 1; if (a.park) places[a.park] = 1;
      if (isPool(a.park)) { poolVisits++; poolMins += m; poolSet[a.park] = 1; } });
    var poolRecs = ["poolread", "poollog", "poolcheck", "poolfilter", "poolwater", "poolcount", "poolstatus"].reduce(function (n, t) { return n + recsOf(t).filter(function (a) { return inP(a.created); }).length; }, 0);
    var used = recsOf("supuse").filter(function (a) { return inP(a.created); }).length;

    /* tasks, storms, backflow tests and trees, from the monthly summary (one call per month) */
    var months = [], d0 = new Date(lo); while (d0.getTime() < hi) { months.push(new Date(d0)); d0 = new Date(d0.getFullYear(), d0.getMonth() + 1, 1); }
    var S = { opened: 0, closed: 0, storms: 0, stormHours: 0, stormCost: 0, anyCost: false, tests: 0, planted: 0, closedList: [] };
    if (O.summaryData) months.forEach(function (m) { try { var D = O.summaryData(m); S.opened += D.opened.length; S.closed += D.closed.length; S.closedList = S.closedList.concat(D.closed); S.storms += D.storms.length; S.tests += D.tests.length; S.planted += D.planted.length;
      D.storms.forEach(function (r) { var ut = O.usageTot(r), sp = (settingsRec() || {}).props || {}; S.stormHours += ut.hours; if (+sp.bagCost || +sp.hourRate) { S.anyCost = true; S.stormCost += ut.bags * (+sp.bagCost || 0) + ut.hours * (+sp.hourRate || 0); } }); } catch (e) {} });

    /* resident reports from the park-sign QR form (loaded by team.js for admins, editors and viewers) */
    var res = (window.PUTeam && PUTeam._reps ? PUTeam._reps() || [] : []).filter(function (x) { return inP(x.created_at); });

    var q = out.aquatics; q.n += 0; if (poolVisits) q.extra.push(plural(poolVisits, "pool visit") + (poolMins ? " · " + Math.round(poolMins / 60) + " h on site" : "")); if (Object.keys(poolSet).length) q.extra.push(plural(Object.keys(poolSet).length, "pool") + " covered"); if (poolRecs) q.extra.push(plural(poolRecs, "pool record") + " (readings, logs, checks)");
    q.headline = q.n + poolVisits; q.label = q.n && poolVisits ? "pool items and visits" : poolVisits ? "pool visits" : null;
    var adm = out.admin; adm.hours = Math.round(mins / 60); if (adm.hours) adm.extra.push(adm.hours + " crew hours on site"); if (Object.keys(people).length) adm.extra.push(plural(Object.keys(people).length, "person", "people") + " checked in");
    if (used) adm.extra.push(plural(used, "supply use")); if (S.anyCost && S.stormCost) adm.extra.push("Snow cost est. $" + Math.round(S.stormCost).toLocaleString());
    if (adm.hours && adm.hours >= adm.n) { adm.headline = adm.hours; adm.label = "crew hours on site"; }
    var mt = out.maint; if (S.closed) mt.extra.push(plural(S.closed, "repair") + " closed"); if (S.opened) mt.extra.push(plural(S.opened, "repair") + " opened"); if (S.storms) mt.extra.push(plural(S.storms, "snow event") + (S.stormHours ? " · " + Math.round(S.stormHours) + " crew h" : ""));
    if (S.tests) mt.extra.push(plural(S.tests, "backflow test")); if (S.planted) mt.extra.push(plural(S.planted, "tree") + " planted");
    mt.headline = mt.n + S.closed; mt.closedList = S.closedList;
    var cm = out.community; if (res.length) { cm.extra.push(plural(res.length, "resident report") + " from park signs"); cm.headline = cm.n + res.length; }

    AREAS.forEach(function (a) { var x = out[a.id]; if (x.headline == null) x.headline = x.n; if (!x.label) x.label = x.headline === 1 ? a.noun[0] : a.noun[1];
      x.list.sort(function (u, v) { return (v.status === "Done") - (u.status === "Done") || (v.pri === "Safety hazard" || v.pri === "High") - (u.pri === "Safety hazard" || u.pri === "High") || v.t - u.t; });
      x.photos.sort(function (u, v) { return (v.status === "Done") - (u.status === "Done") || v.t - u.t; }); });
    var tot = { photos: AREAS.reduce(function (n, a) { return n + out[a.id].photos.length; }, 0), hot: AREAS.reduce(function (n, a) { return n + out[a.id].hot; }, 0), reports: R.filter(function (r) { return inP(r.t); }).length, done: R.filter(function (r) { return r.doneAt && inP(r.doneAt); }).length, places: Object.keys(places).length, hours: Math.round(mins / 60) };
    return { p: p, lo: lo, hi: hi, areas: out, tot: tot, byId: R.reduce(function (m, r) { m[r.id] = r; return m; }, {}) };
  }
  /* reports per month for the year sparkline */
  function perMonth(y) { var c = {}; AREAS.forEach(function (a) { c[a.id] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; });
    reportsAll().forEach(function (r) { var d = new Date(r.t); if (d.getFullYear() === y) c[r.area][d.getMonth()]++; }); return c; }

  /* ---------------- stories (who it helped) ---------------- */
  function stories(key) { var s = settingsRec(); return (((s && s.props) || {}).impact || {})[key] || {}; }
  function saveStory(key, area, patch) {
    var s = A.byId("settings") || settingsRec(); if (!s) return Promise.resolve();
    s.props = s.props || {}; var all = s.props.impact = s.props.impact || {}, k = all[key] = all[key] || {}, cur = k[area] || {};
    k[area] = Object.assign({}, cur, patch, { by: U.who() || "", at: Date.now() });
    return A.save(s); }
  function autoStory(a, x) { var pl = Object.keys(x.places);
    if (!x.headline) return "";
    var where = pl.length ? (pl.length === 1 ? " at " + pl[0] : " across " + plural(pl.length, "property", "properties") + ", including " + pl.slice(0, 2).join(" and ")) : "";
    var done = x.done && x.done <= x.headline ? (x.done === x.headline ? (x.done === 1 ? ", and it\u2019s finished" : ", and every one is finished") : ", and finished " + x.done + " of them") : "";
    return "Our team handled " + x.headline + " " + x.label + where + done + "."; }

  /* ---------------- page ---------------- */
  var cur = null;
  function oldest() { var t = Date.now(); reportsAll().forEach(function (r) { if (r.t && r.t < t) t = r.t; }); return new Date(Math.max(t, Date.now() - 5 * 365 * DAY)); }
  function picker(p) { var now = new Date(), o = oldest(), opts = [], val = keyOf(p);
    for (var y = now.getFullYear(); y >= o.getFullYear(); y--) opts.push('<option value="' + y + '">Whole year ' + (y === now.getFullYear() ? y + " so far" : y) + "</option>");
    for (var d = new Date(now.getFullYear(), now.getMonth(), 1); d >= new Date(o.getFullYear(), o.getMonth(), 1); d = new Date(d.getFullYear(), d.getMonth() - 1, 1))
      opts.push('<option value="' + d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + '">' + esc(d.toLocaleDateString(undefined, { month: "long", year: "numeric" })) + "</option>");
    return '<select id="impPer" aria-label="Report period">' + opts.join("").replace('value="' + val + '"', 'value="' + val + '" selected') + "</select>"; }
  function parseKey(v) { var m = /^(\d{4})(?:-(\d{2}))?$/.exec(v || ""); if (!m) return null; return m[2] ? { kind: "month", y: +m[1], m: +m[2] - 1 } : { kind: "year", y: +m[1] }; }
  function defaultPeriod() { var n = new Date(); /* early in a month, the month that just ended is the one people ask for */
    return n.getDate() <= 7 ? { kind: "month", y: n.getMonth() ? n.getFullYear() : n.getFullYear() - 1, m: n.getMonth() ? n.getMonth() - 1 : 11 } : { kind: "month", y: n.getFullYear(), m: n.getMonth() }; }
  function shareURL(p) { var base = location.href.split("#")[0].split("?")[0]; if (!/^https?:/.test(base)) base = "https://bombarules.github.io/ParkUniverse/"; return base + "#impact=" + keyOf(p); }
  var MO = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

  function render(p) {
    cur = p = p || cur || defaultPeriod(); var D = crunch(p), P = crunch(prevOf(p)), key = keyOf(p), st = stories(key), canEdit = !U.ro();
    var pm = p.kind === "year" ? perMonth(p.y) : null, fact = function (n, l) { return '<div class="fact"><b>' + n + "</b><span>" + esc(l) + "</span></div>"; };
    var h = '<div class="paper"><div class="imp-top"><div><h1>MCA Monthly Impact — ' + esc(nameOf(p)) + '</h1><p class="sub">Central Park · parks, pools and public spaces · prepared ' +
      esc(new Date().toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })) + (U.who() ? " by " + esc(U.who()) : "") + "</p></div></div>" +
      '<div class="imp-share noprint"><span>Link for the director:</span><input id="impLink" readonly value="' + esc(shareURL(p)) + '"><button class="imp-ed" id="impCopy" type="button">Copy</button></div>' +
      '<div class="facts">' + fact(D.tot.reports, "reports logged") + fact(D.tot.done, "finished") + (D.tot.hot ? fact(D.tot.hot, "safety and high priority") : fact(D.tot.photos, "with a photo")) + fact(D.tot.hours || "—", "crew hours on site") + "</div>";
    AREAS.forEach(function (a) { var x = D.areas[a.id], px = P.areas[a.id], s = st[a.id] || {}, story = String(s.text || "").trim();
      var ph = (s.photo && D.byId[s.photo] && D.byId[s.photo].photo) ? D.byId[s.photo] : x.photos[0];
      var diff = x.headline - px.headline, delta = p.kind === "month" && (x.headline || px.headline) ? '<div class="imp-delta ' + (diff > 0 ? "up" : diff < 0 ? "dn" : "") + '">' + (diff > 0 ? "▲ " + diff : diff < 0 ? "▼ " + (-diff) : "Same as") + " " + (diff ? "vs " : "") + esc(nameOf(prevOf(p))) + "</div>" : "";
      var hl = x.list.slice(0, 4).map(function (r) { return "<li>" + esc(r.title) + " <small>· " + esc([r.place, new Date(r.t).toLocaleDateString(undefined, { month: "short", day: "numeric" })].filter(Boolean).join(" · ")) + (r.status === "Done" ? " · ✓ done" : "") + "</small>" +
        (canEdit && r.photo ? ' <button class="imp-pick noprint" data-area="' + a.id + '" data-r="' + esc(r.id) + '" type="button" title="Use this photo for ' + esc(a.name) + '" aria-label="Use this photo">📷</button>' : "") + "</li>"; });
      if (a.id === "maint" && x.closedList && x.closedList.length && hl.length < 4) x.closedList.slice(0, 4 - hl.length).forEach(function (t) { hl.push("<li>Repair closed: " + esc(t.label || "Task") + " <small>· " + esc(t.park || "") + "</small></li>"); });
      var bars = pm ? (function () { var arr = pm[a.id], mx = Math.max.apply(null, arr.concat([1])); return '<div class="imp-bars" aria-label="Reports per month">' + arr.map(function (n, i) { return '<b style="height:' + Math.max(2, Math.round(n / mx * 100)) + '%" title="' + n + '" class="' + (n === mx && n ? "on" : "") + '"></b>'; }).join("") + '</div><div class="imp-mo">' + MO.map(function (m) { return "<span>" + m + "</span>"; }).join("") + "</div>"; })() : "";
      var auto = autoStory(a, x);
      h += '<section class="imp-area" data-area="' + a.id + '"><div class="imp-head"><i>' + a.icon + "</i><h2>" + esc(a.name) + "</h2>" + (canEdit ? '<button class="imp-ed noprint" data-edit="' + a.id + '" type="button">✎ Who it helped</button>' : "") + "</div>" +
        '<div class="imp-grid"><div><div class="imp-big">' + x.headline + '</div><div class="imp-lbl">' + esc(x.label) + (x.done && a.id !== "admin" ? " · " + x.done + " finished" : "") + "</div>" + delta +
        (story ? '<p class="imp-story">' + esc(story) + "</p>" : auto ? '<p class="imp-story auto">' + esc(auto) + "</p>" : '<p class="none">' + esc(a.empty) + "</p>") +
        (x.extra.length ? '<div class="imp-stats">' + x.extra.map(function (e) { return "<span>" + esc(e) + "</span>"; }).join("") + "</div>" : "") +
        (hl.length ? '<ul class="imp-hl">' + hl.join("") + "</ul>" : "") + bars + "</div>" +
        (ph ? '<figure class="imp-photo"><img alt="" data-src="' + esc(ph.id) + '"><figcaption>' + esc(ph.title) + (ph.place ? " · " + esc(ph.place) : "") + "</figcaption></figure>" : "<div></div>") + "</div></section>"; });
    h += '<p class="sub" style="margin-top:12px;font-size:11.5px">How areas are counted: field reports by category (Aquatics = Pools; Communications = Signs, Contacts, Maps; Administration = HR, Days, team; Community = Residence, Graffiti, Security, Homeless, Abandoned vehicles; Events = Events; everything else is Maintenance), plus check-ins, repairs, storms and resident reports from park signs. "Finished" counts reports marked Done in this period.</p></div>';

    if (!render.t0) render.t0 = document.title; document.title = "MCA Monthly Impact · " + nameOf(p);
    U.printView("MCA Monthly Impact · " + nameOf(p), h, { file: "MCA Monthly Impact " + key, back: function () { document.title = render.t0 || document.title; if (location.hash.indexOf("#impact") === 0) try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {} },
      bar: '<button id="impPrev" aria-label="Previous">‹</button>' + picker(p) + '<button id="impNext" aria-label="Next">›</button>',
      after: function (v) {
        v.querySelector("#impPrev").onclick = function () { render(prevOf(cur)); };
        v.querySelector("#impNext").onclick = function () { render(cur.kind === "year" ? { kind: "year", y: cur.y + 1 } : cur.m === 11 ? { kind: "month", y: cur.y + 1, m: 0 } : { kind: "month", y: cur.y, m: cur.m + 1 }); };
        v.querySelector("#impPer").onchange = function () { var q = parseKey(this.value); if (q) render(q); };
        [].forEach.call(v.querySelectorAll("img[data-src]"), function (im) { var r = D.byId[im.getAttribute("data-src")]; if (r && r.photo) im.src = r.photo; });
        var cp = v.querySelector("#impCopy"); if (cp) cp.onclick = function () { var inp = v.querySelector("#impLink"); inp.select(); var ok = function () { PU.toast("Link copied. The director signs in with a Viewer account to open it.", 4000); };
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(inp.value).then(ok, function () { try { document.execCommand("copy"); ok(); } catch (e) {} }); else { try { document.execCommand("copy"); ok(); } catch (e) {} } };
        [].forEach.call(v.querySelectorAll("[data-edit]"), function (b) { b.onclick = function () { var id = b.getAttribute("data-edit"), a = AREAS.filter(function (z) { return z.id === id; })[0], old = (stories(key)[id] || {}).text || autoStory(a, D.areas[id]);
          var t = window.prompt(a.name + " — " + nameOf(p) + "\nOne sentence about who this helped (leave empty to use the automatic one):", old); if (t == null) return;
          saveStory(key, id, { text: t.trim().slice(0, 400) }).then(function () { render(cur); }); }; });
        [].forEach.call(v.querySelectorAll("[data-r]"), function (b) { b.onclick = function () { saveStory(key, b.getAttribute("data-area"), { photo: b.getAttribute("data-r") }).then(function () { PU.toast("Photo set for this area.", 2500); render(cur); }); }; });
      } });
  }

  O.addTile({ id: "impact", icon: "🌟", title: "MCA Monthly Impact", after: "summary", sub: function () { return "Director’s six areas, by month or year"; },
    open: function () { if (window.PUTeam && PUTeam.loadReps) PUTeam.loadReps().then(function () { if (document.getElementById("puPrint") && cur) render(cur); }, function () {}); render(null); } });

  /* #impact or #impact=2026-11 / #impact=2026 opens the report straight away (the link the director keeps) */
  /* Wait for the sign-in page to go away first (it sits under the report), and put the report back after a sign-in if it was waiting. */
  function gatedNow() { return document.body.classList.contains("gated"); }
  function whenIn(fn) { if (!gatedNow()) return fn(); var mo = new MutationObserver(function () { if (!gatedNow()) { mo.disconnect(); setTimeout(fn, 300); } }); mo.observe(document.body, { attributes: true, attributeFilter: ["class"] }); }
  function fromHash() { var m = /^#impact(?:=(\d{4}(?:-\d{2})?))?$/.exec(location.hash || ""); if (!m) return false; whenIn(function () { render(parseKey(m[1]) || null); }); return true; }
  new MutationObserver(function () { var v = document.getElementById("puPrint"); if (gatedNow() && v && document.getElementById("impPer")) { v.remove(); var k = keyOf(cur); whenIn(function () { render(parseKey(k)); }); } }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("hashchange", fromHash);
  (A.ready || Promise.resolve()).then(function () { if (/^#impact/.test(location.hash || "")) { fromHash(); if (window.PUTeam && PUTeam.loadReps) setTimeout(function () { PUTeam.loadReps().then(function () { if (document.getElementById("puPrint") && cur) render(cur); }, function () {}); }, 1500); } });
  /* re-draw when the team's records finish syncing in, if the report is open */
  var rt = 0; A.onChange && A.onChange(function () { if (!document.getElementById("puPrint") || !cur || !document.getElementById("impPer")) return; clearTimeout(rt); rt = setTimeout(function () { var sc = document.getElementById("puPrint").scrollTop; render(cur); var v = document.getElementById("puPrint"); if (v) v.scrollTop = sc; }, 800); });

  window.PUImpact = { open: function (key) { render(parseKey(key) || null); }, crunch: crunch, AREAS: AREAS };
})();
