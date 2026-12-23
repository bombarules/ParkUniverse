/* Park Universe: Facilities Monthly Impact, the executive director's report
 *
 * Work > Facilities Monthly Impact (web link: #impact). One page per month, or the whole year, set out by the director's six areas:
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
    "#puPrint .imp-q{margin:8px 0;padding:8px 12px;border-left:4px solid #f59e0b;background:#fdf8f2;border-radius:0 8px 8px 0;font-size:14.5px;line-height:1.45}#puPrint .imp-q small{display:block;color:#6b5e50;font-size:12px;margin-top:4px}" +
    "#puPrint .imp-x{border:0;background:none;color:#9a8b7a;cursor:pointer;font-size:13px}#puPrint .imp-form{margin-top:10px;padding:10px;border:1px solid #f3e1c8;border-radius:10px;background:#fffaf3}" +
    "#puPrint .imp-form label{display:block;font-size:12.5px;font-weight:700;color:#4b3f33;margin:6px 0}#puPrint .imp-form textarea,#puPrint .imp-form input,#puPrint .imp-form select{display:block;width:100%;box-sizing:border-box;margin-top:3px;padding:7px;border:1px solid #d6ccbf;border-radius:7px;font:inherit;font-weight:400}" +
    "#puPrint .imp-row{display:flex;gap:8px;flex-wrap:wrap}#puPrint .imp-row label{flex:1;min-width:140px}#puPrint .imp-ck{display:flex!important;gap:8px;align-items:flex-start;font-weight:600!important}#puPrint .imp-ck input{width:auto!important;margin-top:2px}#puPrint .imp-msg{color:#b8442f;font-size:12.5px;margin:4px 0}" +
    "#puPrint .imp-tmp{display:flex;flex-wrap:wrap;gap:8px}#puPrint .imp-tmp:not(:empty){margin:8px 0 4px}#puPrint .imp-tmp figure{margin:0;break-inside:avoid}#puPrint .imp-tmp img{height:1.5in;max-width:100%;object-fit:cover;border-radius:8px;display:block;cursor:pointer}#puPrint .imp-tmp button{margin-top:4px}" +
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
        pri: d.pri || "", status: st, doneAt: st === "Done" && done[rid] ? ms(done[rid]) : 0, photo: okPhoto(d.photo), star: !!d.star }; }); }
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
      x.photos.sort(function (u, v) { return (v.star === true) - (u.star === true) || (v.status === "Done") - (u.status === "Done") || v.t - u.t; }); });  /* crews star their best shots on the phone (doc.star) */
    var tot = { photos: AREAS.reduce(function (n, a) { return n + out[a.id].photos.length; }, 0), hot: AREAS.reduce(function (n, a) { return n + out[a.id].hot; }, 0), reports: R.filter(function (r) { return inP(r.t); }).length, done: R.filter(function (r) { return r.doneAt && inP(r.doneAt); }).length, places: Object.keys(places).length, hours: Math.round(mins / 60) };
    return { p: p, lo: lo, hi: hi, areas: out, tot: tot, byId: R.reduce(function (m, r) { m[r.id] = r; return m; }, {}) };
  }
  /* reports per month for the year sparkline */
  function perMonth(y) { var c = {}; AREAS.forEach(function (a) { c[a.id] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; });
    reportsAll().forEach(function (r) { var d = new Date(r.t); if (d.getFullYear() === y) c[r.area][d.getMonth()]++; }); return c; }

  /* ---------------- stories (who it helped) ---------------- */
  /* v2.37.0: faces are blurred on Impact photos (screen and slides). Saved blur spots for that photo win; otherwise the phone
     looks for faces each time. "🙂 Blur faces" lets an editor fix what it missed. Originals in the report are never changed. */
  function blurredSrc(s, ph) { var B = window.PUBlur; if (!B || !ph || !ph.photo) return Promise.resolve(ph && ph.photo);
    var R = s && s.blurFor === ph.id && s.blur ? s.blur : null;
    return (R ? Promise.resolve(R) : B.detect(ph.photo)).then(function (R2) { return R2 && R2.length ? B.apply(ph.photo, R2) : ph.photo; }, function () { return ph.photo; }); }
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
  /* always the public web map: inside the phone app the page runs at a private address (/park-universe/) that only exists on the phone (v2.27.1) */
  function shareURL(p) { return "https://bombarules.github.io/ParkUniverse/#impact=" + keyOf(p); }
  var MO = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

  /* ---------- Testimonials: what residents, visitors and staff said, kept as "testimonial" records so they sync ---------- */
  var ROLES = ["Resident", "Visitor", "Parent", "Staff", "Contractor", "Board member"];
  function tmAll() { return recsOf("testimonial").filter(function (a) { return String(a.label || "").trim(); }); }
  function tmIn(p) { var b = bounds(p); return tmAll().filter(function (a) { var t = ms((a.props || {}).date ? (a.props.date + "T12:00:00") : a.created); return t >= b[0] && t < b[1]; })
    .sort(function (x, y) { return ms((y.props || {}).date || y.created) - ms((x.props || {}).date || x.created); }); }
  /* v2.43.0: pictures on a testimonial (from the phone's "What a resident said", or added here). Oldest first, faces blurred like every Impact photo;
     blur spots fixed by hand are kept on the testimonial (props.blur by photo id). Gives [{ph, src}], skipping any not downloaded. */
  function tmPhotos(m) { return A.photosOf(m.id).then(function (ph) { return Promise.all(ph.slice().reverse().map(function (p) {
    return A.blobOf(p).then(function (b) { if (!b) return null; var B = window.PUBlur, R = ((m.props || {}).blur || {})[p.id];
      if (!B) return dataURL(b).then(function (u) { return { ph: p, src: u }; });
      return (R ? Promise.resolve(R) : B.detect(b)).then(function (R2) { return B.apply(b, R2 || []); }).then(function (u) { return { ph: p, src: u }; }); }).catch(function () { return null; }); })); })
    .then(function (L) { return L.filter(Boolean); }); }
  function dataURL(b) { return new Promise(function (ok, bad) { var r = new FileReader(); r.onload = function () { ok(r.result); }; r.onerror = bad; r.readAsDataURL(b); }); }
  function tmShow(v, m, canEdit) { var box = v.querySelector('[data-tmph="' + m.id + '"]'); if (!box) return;
    tmPhotos(m).then(function (L) { box.innerHTML = ""; L.forEach(function (x, i) { var f = document.createElement("figure"), im = document.createElement("img"); im.alt = "Photo " + (i + 1) + " with this comment"; im.src = x.src; f.appendChild(im);
      if (canEdit) im.onclick = function () { A.viewPhotos(L.map(function (y) { return y.ph; }), i); };
      if (canEdit && window.PUBlur) { var b = document.createElement("button"); b.type = "button"; b.className = "imp-ed noprint"; b.textContent = "🙂 Blur faces"; f.appendChild(b);
        b.onclick = function () { PUBlur.edit(x.ph.blob, ((m.props || {}).blur || {})[x.ph.id] || null, "Blur faces").then(function (R) { if (!R) return;
          var a = A.byId(m.id) || m; a.props = a.props || {}; a.props.blur = Object.assign({}, a.props.blur); a.props.blur[x.ph.id] = R;
          A.save(a).then(function () { PU.toast(R.length ? "Faces blurred on this photo." : "No blur on this photo.", 2500); tmShow(v, a, canEdit); }); }); }; }
      box.appendChild(f); }); }); }
  function tmWho(a) { var p = a.props || {}; return [p.who, p.role && p.who && p.who.indexOf(p.role) >= 0 ? "" : p.role, a.park].filter(Boolean).join(", "); }
  function tmForm(v, done) { var f = v.querySelector("#tmForm"); if (!f) return; f.hidden = false; f.scrollIntoView({ block: "center", behavior: "smooth" });
    f.querySelector("#tmSave").onclick = function () { var q = f.querySelector("#tmQ").value.trim(), ok = f.querySelector("#tmOk").checked, msg = f.querySelector("#tmMsg");
      if (q.length < 8) { msg.textContent = "Write what they said (a sentence or two)."; return; }
      if (!ok) { msg.textContent = "Check the box once they've said it's OK to share."; return; }
      var rec = { id: "tm" + A.uid(), type: "testimonial", created: Date.now(), photoCount: 0, cond: "Good", notes: "", park: f.querySelector("#tmPark").value, label: q.slice(0, 600),
        props: { who: f.querySelector("#tmWho").value.trim().slice(0, 80), role: f.querySelector("#tmRole").value, area: f.querySelector("#tmArea").value, date: f.querySelector("#tmDate").value || U.ymd(), ok: true, by: U.who() } };
      A.save(rec).then(function () { PU.toast("Testimonial saved. It syncs to the team.", 2500); done(); }, function () { msg.textContent = "Couldn't save. View-only accounts can't add testimonials."; }); };
    f.querySelector("#tmCancel").onclick = function () { f.hidden = true; }; }

  /* ---------- PowerPoint: one slide per area in the director's format, plus testimonials ---------- */

  /* 80238Bubble numbers for one period: money spent, resident happiness, visitors (v2.39.0) */
  function bub(p) { if (!window.PUBubble || !PUBubble.ready()) return null; var b = bounds(p), x = PUBubble.period(b[0], b[1]); return x && x.any ? x : null; }
  function bubLines(x) { var out = [];
    if (x.spend) out.push(PUBubble.money(x.spend) + " spent" + (x.cats.length ? " (" + x.cats.slice(0, 3).map(function (c) { return c[0] + " " + PUBubble.money(c[1]); }).join(", ") + ")" : ""));
    if (x.rating != null) out.push("Residents rated the parks " + x.rating.toFixed(1) + " of 5 (" + x.ratings + " rating" + (x.ratings === 1 ? "" : "s") + ")" + (x.low.length && x.low[0].avg < 3.5 ? "; lowest: " + x.low.filter(function (l) { return l.avg < 3.5; }).map(function (l) { return l.park + " " + l.avg.toFixed(1); }).join(", ") : ""));
    if (x.visitors) out.push(x.visitors.toLocaleString() + " visitors counted");
    return out; }
  function slides(p) {
    var D = crunch(p), P = crunch(prevOf(p)), st = stories(keyOf(p)), tms = tmIn(p), pm = p.kind === "year" ? perMonth(p.y) : null, who = U.who();
    var BL = {}, TP = {};
    return U.lib("vendor/pptxgen.bundle.js", function () { return !!window.PptxGenJS; }).then(function () {
      return Promise.all(AREAS.map(function (a) { var s = st[a.id] || {}, x = D.areas[a.id], ph = (s.photo && D.byId[s.photo] && D.byId[s.photo].photo) ? D.byId[s.photo] : x.photos[0];
        if (ph && ph.photo) return blurredSrc(s, ph).then(function (u) { BL[ph.id] = u; }); }).concat(tms.slice(0, 9).map(function (m) { return tmPhotos(m).then(function (L) { if (L[0]) TP[m.id] = L[0].src.replace(/^data:/, ""); }); }))); }).then(function () {
      var X = new PptxGenJS(); X.layout = "LAYOUT_WIDE"; X.author = who || "Facilities"; X.company = "Facilities"; X.title = "Facilities Monthly Impact — " + nameOf(p);
      var INK = "1D1A17", ORG = "F59E0B", MUT = "6B5E50", PAPER = "FFFFFF", FONT = "Calibri";
      var foot = function (s, n) { s.addText("Facilities · " + nameOf(p), { x: 0.5, y: 7.0, w: 8, h: 0.3, fontSize: 10, color: MUT, fontFace: FONT });
        s.addText(String(n), { x: 12.3, y: 7.0, w: 0.6, h: 0.3, fontSize: 10, color: MUT, align: "right", fontFace: FONT }); };
      var img = function (r) { var d = r && (BL[r.id] || r.photo); if (!d) return null; return d.replace(/^data:/, ""); };
      var n = 1, t = X.addSlide(); t.background = { color: INK };
      t.addShape(X.ShapeType.rect, { x: 0.6, y: 2.2, w: 0.12, h: 2.2, fill: { color: ORG }, line: { color: ORG } });
      t.addText("Facilities Monthly Impact", { x: 0.95, y: 2.0, w: 11, h: 1.0, fontSize: 44, bold: true, color: "FFFFFF", fontFace: FONT });
      t.addText(nameOf(p), { x: 0.95, y: 2.95, w: 11, h: 0.8, fontSize: 30, color: "FFB86B", fontFace: FONT });
      t.addText("Facilities · parks, pools and public spaces", { x: 0.95, y: 3.75, w: 11, h: 0.5, fontSize: 18, color: "D6CCBF", fontFace: FONT });
      t.addText("Prepared " + new Date().toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }) + (who ? " by " + who : ""), { x: 0.95, y: 6.4, w: 11, h: 0.4, fontSize: 12, color: "B8AA98", fontFace: FONT });
      var g = X.addSlide(); g.background = { color: PAPER }; n++;
      g.addText("At a glance", { x: 0.5, y: 0.4, w: 12, h: 0.8, fontSize: 32, bold: true, color: INK, fontFace: FONT });
      [[D.tot.reports, "reports logged"], [D.tot.done, "finished"], [D.tot.hot || D.tot.photos, D.tot.hot ? "safety and high priority" : "with a photo"], [D.tot.hours || "—", "crew hours on site"]].forEach(function (f, i) {
        var x = 0.5 + i * 3.1; g.addShape(X.ShapeType.roundRect, { x: x, y: 2.0, w: 2.85, h: 2.6, fill: { color: "FDF3E6" }, line: { color: "F3E1C8" }, rectRadius: 0.15 });
        g.addText(String(f[0]), { x: x, y: 2.25, w: 2.85, h: 1.3, fontSize: 54, bold: true, color: "B45309", align: "center", fontFace: FONT });
        g.addText(f[1], { x: x + 0.2, y: 3.6, w: 2.45, h: 0.7, fontSize: 16, color: INK, align: "center", fontFace: FONT }); });
      g.addText(AREAS.map(function (a) { return a.name + ": " + D.areas[a.id].headline; }).join("   ·   "), { x: 0.5, y: 5.3, w: 12.3, h: 0.6, fontSize: 13, color: MUT, align: "center", fontFace: FONT });
      foot(g, n);
      AREAS.forEach(function (a) { var x = D.areas[a.id], px = P.areas[a.id], s = st[a.id] || {}, story = String(s.text || "").trim() || autoStory(a, x) || "";
        var ph = (s.photo && D.byId[s.photo] && D.byId[s.photo].photo) ? D.byId[s.photo] : x.photos[0], empty = !x.headline && !x.n && !story && !ph;
        var sl = X.addSlide(); sl.background = { color: PAPER }; n++;
        sl.addShape(X.ShapeType.rect, { x: 0, y: 0, w: 13.33, h: 0.16, fill: { color: ORG }, line: { color: ORG } });
        sl.addText(a.icon + "  " + a.name, { x: 0.5, y: 0.35, w: 7, h: 0.6, fontSize: 22, bold: true, color: INK, fontFace: FONT });
        if (empty) { sl.addText("Nothing logged in Park Universe for " + nameOf(p) + ".\nAdd one number that matters, a photo and a sentence about who it helped.", { x: 0.5, y: 2.5, w: 12.3, h: 2, fontSize: 22, color: MUT, align: "center", fontFace: FONT });
          sl.addNotes(a.empty); foot(sl, n); return; }
        sl.addText(String(x.headline), { x: 0.5, y: 1.1, w: 6.4, h: 1.5, fontSize: 88, bold: true, color: "B45309", fontFace: FONT });
        var diff = x.headline - px.headline, sub = x.label + (x.done && a.id !== "admin" ? " · " + x.done + " finished" : "") + (p.kind === "month" && (x.headline || px.headline) ? "   " + (diff > 0 ? "▲ " + diff : diff < 0 ? "▼ " + (-diff) : "same") + " vs " + nameOf(prevOf(p)) : "");
        sl.addText(sub, { x: 0.5, y: 2.6, w: 6.6, h: 0.5, fontSize: 16, color: MUT, fontFace: FONT });
        if (story) sl.addText(story, { x: 0.5, y: 3.2, w: 6.4, h: 1.5, fontSize: 20, color: INK, italic: !s.text, valign: "top", fontFace: FONT });
        var hl = x.list.slice(0, 3).map(function (r) { return { text: r.title + (r.place ? " · " + r.place : "") + (r.status === "Done" ? " ✓" : ""), options: { bullet: true, breakLine: true } }; });
        if (hl.length) sl.addText(hl, { x: 0.5, y: 4.75, w: 6.4, h: 1.4, fontSize: 14, color: INK, valign: "top", fontFace: FONT });
        var q = tms.filter(function (m) { return (m.props || {}).area === a.id; })[0];
        if (q) sl.addText([{ text: "“" + q.label + "”", options: { italic: true, breakLine: true } }, { text: "— " + tmWho(q), options: { fontSize: 12, color: MUT } }], { x: 0.5, y: 6.1, w: 6.4, h: 0.85, fontSize: 14, color: INK, fontFace: FONT });
        if (img(ph)) { sl.addImage({ data: img(ph), x: 7.3, y: 1.1, w: 5.55, h: pm ? 3.7 : 5.0, sizing: { type: "cover", w: 5.55, h: pm ? 3.7 : 5.0 } });
          sl.addText(ph.title + (ph.place ? " · " + ph.place : ""), { x: 7.3, y: pm ? 4.85 : 6.15, w: 5.55, h: 0.4, fontSize: 11, color: MUT, fontFace: FONT }); }
        else sl.addText("Add a photo here", { x: 7.3, y: 1.1, w: 5.55, h: pm ? 3.7 : 5.0, fontSize: 16, color: "B8AA98", align: "center", fill: { color: "F5F0EA" }, fontFace: FONT });
        if (pm) sl.addChart(X.ChartType.bar, [{ name: a.name, labels: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], values: pm[a.id] }], { x: 7.2, y: 5.25, w: 5.75, h: 1.7, barDir: "col", chartColors: [ORG], showLegend: false, catAxisLabelFontSize: 9, valAxisHidden: true, valGridLine: { style: "none" }, showValue: false });
        sl.addNotes([story, x.list.slice(0, 6).map(function (r) { return "- " + r.title + (r.place ? " (" + r.place + ")" : ""); }).join("\n"), x.extra.join(" · ")].filter(Boolean).join("\n\n"));
        foot(sl, n); });
      var bx = bub(p); if (bx) { var bs = X.addSlide(); bs.background = { color: PAPER }; n++;
        bs.addShape(X.ShapeType.rect, { x: 0, y: 0, w: 13.33, h: 0.16, fill: { color: ORG }, line: { color: ORG } });
        bs.addText("\ud83e\udee7  Money, happiness and visitors", { x: 0.5, y: 0.35, w: 12, h: 0.6, fontSize: 22, bold: true, color: INK, fontFace: FONT });
        [[bx.spend ? PUBubble.money(bx.spend) : "\u2014", "spent"], [bx.rating != null ? bx.rating.toFixed(1) : "\u2014", "of 5 from residents"], [bx.visitors ? bx.visitors.toLocaleString() : "\u2014", "visitors counted"]].forEach(function (f, j) {
          var x = 0.5 + j * 4.15; bs.addShape(X.ShapeType.roundRect, { x: x, y: 1.4, w: 3.9, h: 2.4, fill: { color: "FDF3E6" }, line: { color: "F3E1C8" }, rectRadius: 0.15 });
          bs.addText(String(f[0]), { x: x, y: 1.6, w: 3.9, h: 1.3, fontSize: 50, bold: true, color: "B45309", align: "center", fontFace: FONT });
          bs.addText(f[1], { x: x + 0.2, y: 2.9, w: 3.5, h: 0.6, fontSize: 16, color: INK, align: "center", fontFace: FONT }); });
        bs.addText(bubLines(bx).map(function (l) { return { text: l, options: { bullet: true, breakLine: true } }; }), { x: 0.5, y: 4.2, w: 12.3, h: 2.4, fontSize: 16, color: INK, valign: "top", fontFace: FONT });
        foot(bs, n); }
      for (var i = 0; i < tms.length && i < 9; i += 3) { var ts = X.addSlide(); ts.background = { color: "FDF8F2" }; n++;
        ts.addText("In their words", { x: 0.5, y: 0.4, w: 12, h: 0.8, fontSize: 32, bold: true, color: INK, fontFace: FONT });
        tms.slice(i, i + 3).forEach(function (m, j) { var y = 1.45 + j * 1.85;
          ts.addShape(X.ShapeType.rect, { x: 0.5, y: y, w: 0.08, h: 1.55, fill: { color: ORG }, line: { color: ORG } });
          ts.addText([{ text: "“" + m.label + "”", options: { fontSize: 20, color: INK, breakLine: true } }, { text: "— " + tmWho(m), options: { fontSize: 13, color: MUT } }], { x: 0.8, y: y, w: TP[m.id] ? 9.4 : 12, h: 1.55, valign: "middle", fontFace: FONT });
          if (TP[m.id]) ts.addImage({ data: TP[m.id], x: 10.4, y: y, w: 2.4, h: 1.55, sizing: { type: "cover", w: 2.4, h: 1.55 } }); });
        foot(ts, n); }
      var e = X.addSlide(); e.background = { color: INK }; n++;
      e.addText("Thank you", { x: 0.95, y: 2.6, w: 11, h: 1.0, fontSize: 44, bold: true, color: "FFFFFF", fontFace: FONT });
      e.addText(D.tot.reports + " reports · " + D.tot.done + " finished" + (D.tot.hours ? " · " + D.tot.hours + " crew hours on site" : "") + " · " + nameOf(p), { x: 0.95, y: 3.6, w: 11, h: 0.6, fontSize: 18, color: "FFB86B", fontFace: FONT });
      var file = "Facilities Monthly Impact slides " + keyOf(p) + ".pptx";
      if (window.AndroidApp && AndroidApp.saveBase64) return X.write({ outputType: "base64" }).then(function (b64) { AndroidApp.saveBase64(file, "application/vnd.openxmlformats-officedocument.presentationml.presentation", b64); return n; });
      return X.writeFile({ fileName: file }).then(function () { return n; }); }); }

  function render(p) {
    cur = p = p || cur || defaultPeriod(); var D = crunch(p), P = crunch(prevOf(p)), key = keyOf(p), st = stories(key), canEdit = !U.ro();
    var pm = p.kind === "year" ? perMonth(p.y) : null, fact = function (n, l) { return '<div class="fact"><b>' + n + "</b><span>" + esc(l) + "</span></div>"; };
    var h = '<div class="paper"><div class="imp-top"><div><h1>Facilities Monthly Impact — ' + esc(nameOf(p)) + '</h1><p class="sub">Central Park · parks, pools and public spaces · prepared ' +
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
        (ph ? '<figure class="imp-photo"><img alt="" data-area="' + a.id + '" data-src="' + esc(ph.id) + '"><figcaption>' + esc(ph.title) + (ph.place ? " · " + esc(ph.place) : "") +
          (canEdit && window.PUBlur ? ' <button class="imp-ed noprint" data-blur="' + a.id + '" data-ph="' + esc(ph.id) + '" type="button">🙂 Blur faces</button>' : "") + "</figcaption></figure>" : "<div></div>") + "</div></section>"; });
    var bx = bub(p); if (bx) h += '<section class="imp-area" data-area="bubble"><div class="imp-head"><i>\ud83e\udee7</i><h2>Money, happiness and visitors</h2></div><div class="imp-stats">' +
      (bx.spend ? '<span>' + esc(PUBubble.money(bx.spend)) + " spent</span>" : "") + (bx.rating != null ? "<span>\ud83d\ude42 " + bx.rating.toFixed(1) + " of 5 from " + bx.ratings + " resident rating" + (bx.ratings === 1 ? "" : "s") + "</span>" : "") + (bx.visitors ? "<span>" + bx.visitors.toLocaleString() + " visitors counted</span>" : "") + "</div>" +
      '<ul class="imp-hl">' + bubLines(bx).map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("") + '</ul><p class="sub" style="font-size:11.5px">From 80238Bubble.</p></section>';
    else if (window.PUBubble && !PUBubble.ready()) PUBubble.load().then(function (d) { if (d && cur === p && document.querySelector(".imp-area")) render(p); });
    var tms = tmIn(p), areaName = function (id) { var z = AREAS.filter(function (q) { return q.id === id; })[0]; return z ? z.name : ""; };
    h += '<section class="imp-area imp-tm"><div class="imp-head"><i>💬</i><h2>In their words</h2>' + (canEdit ? '<button class="imp-ed noprint" id="tmAdd" type="button">＋ Testimonial</button>' : "") + "</div>" +
      (tms.length ? tms.map(function (m) { return '<blockquote class="imp-q">“' + esc(m.label) + '”<div class="imp-tmp" data-tmph="' + esc(m.id) + '"></div><small>— ' + esc(tmWho(m)) + (areaName((m.props || {}).area) ? " · " + esc(areaName(m.props.area)) : "") +
        (canEdit ? ' <button class="imp-ed noprint" data-tmadd="' + esc(m.id) + '" type="button">＋ Photo</button> <button class="imp-x noprint" data-tmdel="' + esc(m.id) + '" type="button" aria-label="Remove">✕</button>' : "") + "</small></blockquote>"; }).join("")
        : '<p class="none">No testimonials for ' + esc(nameOf(p)) + ' yet. ' + (canEdit ? "Add what residents, visitors and staff said about the work, with their OK to share." : "") + "</p>") +
      (canEdit ? '<div id="tmForm" class="imp-form noprint" hidden><label>What they said<textarea id="tmQ" rows="3" maxlength="600" placeholder="The new swings at Elmira Park are the reason we go every day."></textarea></label>' +
        '<div class="imp-row"><label>Who (first name or description)<input id="tmWho" maxlength="80" placeholder="Maria, mom of two"></label><label>They are a<select id="tmRole">' + ROLES.map(function (r) { return "<option>" + r + "</option>"; }).join("") + "</select></label></div>" +
        '<div class="imp-row"><label>Area<select id="tmArea">' + AREAS.map(function (a) { return '<option value="' + a.id + '">' + esc(a.name) + "</option>"; }).join("") + '</select></label><label>Park or place<select id="tmPark"><option value="">—</option>' +
        PU.PL.map(function (q) { return q.n; }).sort().map(function (n) { return "<option>" + esc(n) + "</option>"; }).join("") + '</select></label><label>Date<input id="tmDate" type="date" value="' + esc(p.kind === "month" && keyOf(p) !== U.ymd().slice(0, 7) ? keyOf(p) + "-15" : U.ymd()) + '"></label></div>' +
        '<label class="imp-ck"><input type="checkbox" id="tmOk"> They said it\u2019s OK to share this at the annual meeting and in MCA reports.</label><p id="tmMsg" class="imp-msg"></p>' +
        '<button class="imp-ed" id="tmSave" type="button">Save testimonial</button> <button class="imp-ed" id="tmCancel" type="button" style="border-color:#d6ccbf;color:#6b5e50">Cancel</button></div>' : "") + "</section>";
    h += '<p class="sub" style="margin-top:12px;font-size:11.5px">How areas are counted: field reports by category (Aquatics = Pools; Communications = Signs, Contacts, Maps; Administration = HR, Days, team; Community = Residence, Graffiti, Security, Homeless, Abandoned vehicles; Events = Events; everything else is Maintenance), plus check-ins, repairs, storms and resident reports from park signs. "Finished" counts reports marked Done in this period.</p></div>';

    if (!render.t0) render.t0 = document.title; document.title = "Facilities Monthly Impact · " + nameOf(p);
    U.printView("Facilities Monthly Impact · " + nameOf(p), h, { file: "Facilities Monthly Impact " + key, back: function () { document.title = render.t0 || document.title; if (location.hash.indexOf("#impact") === 0) try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {} },
      bar: '<button id="impPrev" aria-label="Previous">‹</button>' + picker(p) + '<button id="impNext" aria-label="Next">›</button><button id="impPptx" title="Download PowerPoint slides">⬇ Slides</button>',
      after: function (v) {
        v.querySelector("#impPrev").onclick = function () { render(prevOf(cur)); };
        v.querySelector("#impNext").onclick = function () { render(cur.kind === "year" ? { kind: "year", y: cur.y + 1 } : cur.m === 11 ? { kind: "month", y: cur.y + 1, m: 0 } : { kind: "month", y: cur.y, m: cur.m + 1 }); };
        v.querySelector("#impPer").onchange = function () { var q = parseKey(this.value); if (q) render(q); };
        var pb = v.querySelector("#impPptx"); if (pb) pb.onclick = function () { pb.disabled = true; pb.textContent = "Making slides…";
          slides(cur).then(function (n) { PU.toast(n + " slides saved as a PowerPoint file.", 3500); }, function (e) { PU.toast("Couldn't make the slides: " + (e && e.message || e), 5000); })
            .then(function () { pb.disabled = false; pb.textContent = "⬇ Slides"; }); };
        var ta = v.querySelector("#tmAdd"); if (ta) ta.onclick = function () { tmForm(v, function () { render(cur); }); };
        tms.forEach(function (m) { tmShow(v, m, canEdit); });
        [].forEach.call(v.querySelectorAll("[data-tmadd]"), function (b) { b.onclick = function () { var a = A.byId(b.getAttribute("data-tmadd")); if (!a) return;
          A.pickPhoto(false, function (f) { A.addPhoto(a, f, true).then(function () { PU.toast("Photo added. It syncs to the team.", 2500); tmShow(v, A.byId(a.id) || a, canEdit); }, function () { PU.toast("Couldn't read that photo."); }); }); }; });
        [].forEach.call(v.querySelectorAll("[data-tmdel]"), function (b) { b.onclick = function () { var a = A.byId(b.getAttribute("data-tmdel")); if (!a || !confirm("Remove this testimonial?")) return; A.remove(a).then(function () { render(cur); }); }; });
        [].forEach.call(v.querySelectorAll("img[data-src]"), function (im) { var r = D.byId[im.getAttribute("data-src")]; if (!r || !r.photo) return;
          blurredSrc(stories(key)[im.getAttribute("data-area")] || {}, r).then(function (u) { im.src = u; }); });
        [].forEach.call(v.querySelectorAll("[data-blur]"), function (b) { b.onclick = function () { var area = b.getAttribute("data-blur"), r = D.byId[b.getAttribute("data-ph")], s0 = stories(key)[area] || {}; if (!r) return;
          PUBlur.edit(r.photo, s0.blurFor === r.id && s0.blur ? s0.blur : null, "Blur faces: " + r.title).then(function (R) { if (!R) return;
            saveStory(key, area, { blur: R, blurFor: r.id }).then(function () { PU.toast(R.length ? "Faces blurred on this photo." : "No blur on this photo.", 2500); render(cur); }); }); }; });
        var cp = v.querySelector("#impCopy"); if (cp) cp.onclick = function () { var inp = v.querySelector("#impLink"); inp.select(); var ok = function () { PU.toast("Link copied. The director signs in with a Viewer account to open it.", 4000); };
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(inp.value).then(ok, function () { try { document.execCommand("copy"); ok(); } catch (e) {} }); else { try { document.execCommand("copy"); ok(); } catch (e) {} } };
        [].forEach.call(v.querySelectorAll("[data-edit]"), function (b) { b.onclick = function () { var id = b.getAttribute("data-edit"), a = AREAS.filter(function (z) { return z.id === id; })[0], old = (stories(key)[id] || {}).text || autoStory(a, D.areas[id]);
          var t = window.prompt(a.name + " — " + nameOf(p) + "\nOne sentence about who this helped (leave empty to use the automatic one):", old); if (t == null) return;
          saveStory(key, id, { text: t.trim().slice(0, 400) }).then(function () { render(cur); }); }; });
        [].forEach.call(v.querySelectorAll("[data-r]"), function (b) { b.onclick = function () { saveStory(key, b.getAttribute("data-area"), { photo: b.getAttribute("data-r") }).then(function () { PU.toast("Photo set for this area.", 2500); render(cur); }); }; });
      } });
  }

  O.addTile({ id: "impact", icon: "🌟", title: "Facilities Monthly Impact", after: "summary", sub: function () { return "Director’s six areas, by month or year"; },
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
