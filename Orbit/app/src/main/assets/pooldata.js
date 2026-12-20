/* Park Universe: pool Reports for the boss, from the contractors' Pool Check T-Decks
 *
 * A contractor's T-Deck (Pool Check, private repo PoolCheck) uploads on Send, into the items table:
 *  - "checkin" records for every clock in / clock out at a pool: props = { who, inAt, outAt, minutes, inBy, outBy, source: "pool-check",
 *    device: "T-Deck", fix: "waas" | "gps" } with lat/lng where the clock started (fix: were WAAS corrections in use, Pool Check v4.5). They are the same records the phones make, so they also show in
 *    Reports > Check-in history. A visit still open on the T-Deck when it sent has outAt null: "on site now".
 *  - Work records: poolread, poollog, poolcheck, poolvisit, poolfilter, poolwater, poolcount, poolstatus (park "<Pool> Pool").
 *  - Winterizing / Opening checklist ticks ("tick" records, same ids as Work > Pool checklists).
 * They sync to every signed-in phone like tasks do and are never pins on the map.
 *
 * This file turns them into each pool's Reports:
 *  - Each visit is a report: who, clock in and out, time on site, GPS, and everything done in that window
 *    (readings, checklist steps, log and parts, filter, water balance, bather counts). Tap one for the full report; Print / PDF.
 *  - A pool's card: the 📝 Reports button opens it (field reports for the pool are one row inside).
 *  - Work > Pool reports: who is on site now, and every pool with its last visit, status and latest chlorine and pH.
 *
 * Needs: window.PU (index.html), window.PUAssets (assets.js), window.PUOps (ops.js).
 */
(function () {
  "use strict";
  var A = window.PUAssets, PU = window.PU, O = window.PUOps;
  if (!A || !PU || !O || !O.ui) return;
  var U = O.util, UI = O.ui, esc = U.esc, plural = U.plural, MIN = 6e4, HOUR = 36e5, DAY = 864e5;
  var KINDS = ["poolread", "poollog", "poolcheck", "poolvisit", "poolfilter", "poolwater", "poolcount", "poolstatus"];
  var RANGE = { fc: [1, 5], ph: [7.2, 7.8], cc: 0.4 };   /* same defaults as Pool Check and PoolCommand */
  var CL_NAME = { pclose: "Winterizing", popen: "Opening" };

  function live(a) { return a && !a.deleted; }
  function recs(park) { return A.all().filter(function (a) { return live(a) && KINDS.indexOf(a.type) >= 0 && (!park || a.park === park); }); }
  function pools() { return PU.PL.filter(function (p) { return p.pool; }).map(function (p) { return p.n; }).sort(); }
  function isPool(n) { return pools().indexOf(n) >= 0; }
  function newest(list) { return list.slice().sort(function (x, y) { return (y.created || 0) - (x.created || 0); }); }
  function num(v) { return v == null || v === "" || isNaN(+v) ? null : +v; }
  function rate(k, v) { v = num(v); if (v == null) return ""; if (k === "fc") return v < RANGE.fc[0] || v > RANGE.fc[1] * 2 ? "late" : v > RANGE.fc[1] ? "soon" : "ok";
    if (k === "ph") return v < RANGE.ph[0] - .2 || v > RANGE.ph[1] + .2 ? "late" : v < RANGE.ph[0] || v > RANGE.ph[1] ? "soon" : "ok";
    if (k === "cc") return v > RANGE.cc * 1.5 ? "late" : v > RANGE.cc ? "soon" : "ok"; return ""; }
  function pill(k, label, v) { v = num(v); return v == null ? "" : '<span class="when ' + rate(k, v) + '">' + label + " " + v + "</span>"; }
  function tm(t) { return new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }); }
  function day(t) { var d = new Date(t), n = new Date(); n.setHours(0, 0, 0, 0); if (t >= n.getTime()) return "Today"; if (t >= n.getTime() - DAY) return "Yesterday";
    return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }); }
  function stamp(t) { return t ? day(t) + " " + tm(t) : ""; }
  function dur(ms) { var m = Math.max(0, Math.round(ms / MIN)); return m >= 60 ? Math.floor(m / 60) + " h " + (m % 60) + " min" : m + " min"; }
  function ago(t) { if (!t) return "never"; var m = Math.round((Date.now() - t) / MIN); if (m < 60) return m + " min ago"; var h = Math.round(m / 60); if (h < 48) return h + " h ago"; return Math.round(h / 24) + " days ago"; }

  /* ---------- visits = reports ---------- */
  function visits(park) { return A.all().filter(function (a) { return live(a) && a.type === "checkin" && a.props && a.props.inAt && (!park || a.park === park); })
    .sort(function (x, y) { return y.props.inAt - x.props.inAt; }); }
  function onSite(park) { var now = Date.now(); return visits(park).filter(function (v) { return !v.props.outAt && now - v.props.inAt < 14 * HOUR; }); }
  function fromTDeck(v) { return (v.props || {}).source === "pool-check"; }
  function stepText(t) { var p = t.props || {}, m = /^run-(pclose|popen)-/.exec(p.run || ""), key = String(p.item || "").replace(/^step:/, "");
    var list = m && O.POOL_STEPS ? O.POOL_STEPS[m[1]] || [] : [], hit = list.filter(function (x) { return x[0] === key; })[0];
    return { list: m ? CL_NAME[m[1]] : "Checklist", text: hit ? hit[1] : key.replace(/_/g, " ") }; }
  /* everything done at the pool while the visit was open (a few minutes of slack on each side: the T-Deck keeps minutes, not seconds) */
  function report(v) {
    var p = v.props, a = p.inAt - 2 * MIN, b = (p.outAt || Date.now()) + 2 * MIN, park = v.park, r = { v: v, read: [], log: [], check: [], filter: [], water: [], count: [], ticks: [] };
    recs(park).forEach(function (x) { if (x.created < a || x.created > b) return;
      var k = { poolread: "read", poollog: "log", poolcheck: "check", poolfilter: "filter", poolwater: "water", poolcount: "count" }[x.type]; if (k) r[k].push(x); });
    A.all().forEach(function (t) { if (!live(t) || t.type !== "tick" || t.park !== park) return; var tt = (t.props || {}).t || t.created; if (tt >= a && tt <= b) r.ticks.push(t); });
    Object.keys(r).forEach(function (k) { if (Array.isArray(r[k])) r[k].sort(function (x, y) { return (x.created || 0) - (y.created || 0); }); });
    r.ticks.sort(function (x, y) { return ((x.props || {}).t || 0) - ((y.props || {}).t || 0); });
    return r; }
  function did(r) { var s = []; if (r.read.length) s.push(plural(r.read.length, "reading")); if (r.ticks.length) s.push(plural(r.ticks.length, "checklist step"));
    if (r.log.length) s.push(plural(r.log.length, "log entry").replace("entrys", "entries")); if (r.filter.length) s.push("filter"); if (r.water.length) s.push("water balance"); if (r.count.length) s.push("bather count");
    return s.length ? s.join(", ") : "no entries"; }
  function how(p) { if (!p.inBy && p.auto) return "clocked in by GPS"; if (!p.inBy) return ""; return p.inBy === "gps" ? "clocked in by GPS" + (p.outBy === "gps" ? ", out by GPS" : p.outBy ? ", out by tap" : "") : "clocked in by tap" + (p.outBy === "gps" ? ", out by GPS" : ""); }
  function span(p) { return tm(p.inAt) + " – " + (p.outAt ? tm(p.outAt) : "now") + " · " + dur((p.outAt || Date.now()) - p.inAt); }

  function summary(park) {
    var all = recs(park), st = all.filter(function (a) { return a.type === "poolstatus"; })[0], rd = newest(all.filter(function (a) { return a.type === "poolread"; }))[0];
    var since = Date.now() - 7 * DAY, inc = all.filter(function (a) { return a.type === "poollog" && /Incident|Rescue|First aid/.test(a.label || "") && a.created >= since; }).length;
    var vs = visits(park);
    return { status: st ? (st.cond || "") : "", read: rd, inc: inc, any: all.length, last: vs[0], now: onSite(park), week: vs.filter(function (v) { return v.props.inAt >= since; }) };
  }
  function row(icon, title, sub, right, onclick) {
    var r = document.createElement("button"); r.className = "op-row";
    r.innerHTML = '<span style="font-size:24px;width:32px;text-align:center;flex:none">' + icon + '</span><span style="flex:1;min-width:0"><b></b><small></small></span>' + (right || "");
    r.querySelector("b").textContent = title; r.querySelector("small").textContent = sub; if (onclick) r.onclick = onclick; return r;
  }
  function head(t) { var h = document.createElement("h4"); h.textContent = t; h.style.cssText = "margin:14px 0 2px;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:var(--mut)"; return h; }
  function frCount(park) { try { return O.frAt ? O.frAt(park) : { n: 0, open: 0 }; } catch (e) { return { n: 0, open: 0 }; } }
  function visitRow(v, showPark) { var p = v.props, r = report(v), open = !p.outAt, rd = r.read[r.read.length - 1], q = (rd && rd.props) || {};
    return row(fromTDeck(v) ? "📟" : "🙋", (showPark ? v.park + " · " : "") + p.who, day(p.inAt) + " · " + span(p) + " · " + did(r),
      open ? '<span class="when ok">on site</span>' : rd ? pill("fc", "Cl", q.fc) + " " + pill("ph", "pH", q.ph) : "", function () { UI.push(screenVisit(v.id)); }); }

  /* ---------- Work > Pool reports: all pools ---------- */
  function screenAll() {
    UI.title("Pool reports"); var b = UI.body(), here = onSite();
    b.innerHTML = '<p class="mut" style="font-size:13px;margin:0 0 6px">Contractors’ visits from the Pool Check T-Decks: clock in and out by GPS, readings and checklists. They arrive when a T-Deck taps Send.</p><div id="pdNow"></div><div id="pdRows"></div>';
    var nb = document.getElementById("pdNow");
    nb.appendChild(head(here.length ? "On site now · " + here.length : "On site now"));
    if (here.length) here.forEach(function (v) { nb.appendChild(visitRow(v, true)); });
    else nb.appendChild(Object.assign(document.createElement("div"), { className: "op-mini", innerHTML: '<span style="color:var(--mut)">Nobody is clocked in at a pool.</span>' }));
    var box = document.getElementById("pdRows"); box.appendChild(head("Pools"));
    pools().forEach(function (n) { var s = summary(n), r = s.read, p = (r && r.props) || {}, l = s.last;
      var sub = [s.status, l ? "last visit " + ago(l.props.outAt || l.props.inAt) + " (" + l.props.who + ")" : "no visits yet", s.week.length ? plural(s.week.length, "visit") + " this week" : "", s.inc ? plural(s.inc, "incident") + " this week" : ""].filter(Boolean).join(" · ");
      box.appendChild(row("🏊", n, sub, s.now.length ? '<span class="when ok">on site</span>' : r ? pill("fc", "Cl", p.fc) + " " + pill("ph", "pH", p.ph) : "", function () { UI.push(screenPool(n)); })); });
  }

  /* ---------- one pool's Reports ---------- */
  var SECTIONS = [["visits", "Visits"], ["poolread", "Readings"], ["poollog", "Log and parts"], ["poolcheck", "Opening checks"], ["poolfilter", "Filter"],
                  ["poolwater", "Water balance"], ["poolcount", "Bathers"]];
  var pdTab = "visits";
  function screenPool(park) { return function () {
    UI.title(park + " · Reports"); var b = UI.body(), all = recs(park), s = summary(park), r = s.read, p = (r && r.props) || {}, fr = frCount(park);
    b.innerHTML = '<div class="op-note" id="pdTop"></div><div id="pdFr"></div><div class="chips" id="pdChips" style="margin:8px 0 6px"></div><div id="pdRows"></div>';
    var top = (s.now.length ? "<b>On site now:</b> " + s.now.map(function (v) { return esc(v.props.who) + " since " + esc(tm(v.props.inAt)); }).join(", ") + "<br>" : "") +
      "<b>" + esc(s.status || "Status not sent yet") + "</b>" + (r ? " · last tested " + esc(stamp(r.created)) + "<br>" + pill("fc", "Free Cl", p.fc) + " " + pill("cc", "Comb Cl", p.cc) + " " + pill("ph", "pH", p.ph) + (num(p.temp) != null ? " " + esc(p.temp) + "°F" : "") : "");
    document.getElementById("pdTop").innerHTML = top;
    document.getElementById("pdFr").appendChild(row("📝", "Field reports", fr.n ? (fr.open ? fr.open + " open of " + fr.n : plural(fr.n, "report") + ", all done") : "Report something you saw at this pool",
      '<span class="go">' + (fr.n ? "Open" : "＋ New") + "</span>", function () { location.href = "apps/field-reports.html#" + (fr.n ? "prop=" : "new=") + encodeURIComponent(O.frName ? O.frName(park) : park); }));
    var vs = visits(park);
    SECTIONS.forEach(function (sec) { var n = sec[0] === "visits" ? vs.length : all.filter(function (a) { return a.type === sec[0]; }).length; if (!n && sec[0] !== "visits" && sec[0] !== "poolread") return;
      var c = document.createElement("button"); c.textContent = sec[1] + " " + n; c.setAttribute("aria-pressed", pdTab === sec[0]); c.onclick = function () { pdTab = sec[0]; UI.redraw(); }; document.getElementById("pdChips").appendChild(c); });
    var box = document.getElementById("pdRows");
    if (pdTab === "visits") {
      if (!vs.length) { box.innerHTML = '<div class="empty">No visits yet. A contractor’s T-Deck clocks in here by GPS; its visits arrive when it taps Send.</div>'; return; }
      vs.slice(0, 120).forEach(function (v) { box.appendChild(visitRow(v, false)); }); return; }
    var list = newest(all.filter(function (a) { return a.type === pdTab; })).slice(0, 200);
    if (!list.length) { box.innerHTML = '<div class="empty">Nothing here yet.</div>'; return; }
    list.forEach(function (a) { box.appendChild(recRow(a, true)); });
  }; }
  function recRow(a, withDay) { var q = a.props || {}, by = q.by ? " · " + q.by : "", when = withDay ? stamp(a.created) : tm(a.created);
    if (a.type === "poolread") return row("🧪", when, (a.notes || "") + (q.temp != null ? (a.notes ? " · " : "") + q.temp + "°F" : "") + by, pill("fc", "Cl", q.fc) + " " + pill("cc", "CC", q.cc) + " " + pill("ph", "pH", q.ph));
    if (a.type === "poollog") { var hot = /Incident|Rescue|First aid/.test(a.label || ""); return row(hot ? "⚠️" : a.label === "Part replaced" ? "🔩" : "📝", (a.label || "Log") + ": " + (a.notes || ""), when + by, hot ? '<span class="when late">' + esc(a.label) + "</span>" : ""); }
    if (a.type === "poolcheck") return row("☑️", a.label || "Opening checks", when + (a.notes ? " · missed: " + a.notes : "") + by, q.done != null && q.done === q.total ? '<span class="when ok">all done</span>' : '<span class="when soon">' + (q.done || 0) + "/" + (q.total || "?") + "</span>");
    if (a.type === "poolfilter") return row("🔄", a.label || "Filter", when + (q.flowGpm != null ? " · " + q.flowGpm + " gpm" : "") + (q.backwashed === "Yes" || q.backwashed === true ? " · backwashed" : "") + by, "");
    if (a.type === "poolwater") return row("⚖️", a.label || "Water balance", when + " · alk " + (q.alkalinity == null ? "-" : q.alkalinity) + ", Ca " + (q.calcium == null ? "-" : q.calcium) + ", CYA " + (q.cya == null ? "-" : q.cya) + by,
      '<span class="when ' + (a.cond === "Balanced" ? "ok" : "soon") + '">' + esc(a.cond || "") + "</span>");
    if (a.type === "poolcount") return row("👥", (q.count == null ? "?" : q.count) + " swimmers" + (q.capacity ? " of " + q.capacity : ""), when + by, q.capacity && q.count > q.capacity ? '<span class="when late">over</span>' : "");
    return row("📍", a.label || "Visit", when + (q.arrived ? " · " + q.arrived + " to " + (q.left || "?") : "") + by, ""); }

  /* ---------- one visit: the contractor's report ---------- */
  function mapLink(v) { return v.lat != null && v.lng != null ? "https://www.google.com/maps?q=" + v.lat + "," + v.lng : ""; }
  function screenVisit(id) { return function () {
    var v = A.byId(id); if (!v) { UI.body().innerHTML = '<div class="empty">This visit was removed.</div>'; return; }
    var p = v.props, r = report(v), b = UI.body(), open = !p.outAt;
    UI.title(p.who + " · " + v.park); UI.action("Print / PDF", function () { printVisit(v); });
    b.innerHTML = '<div class="op-note" id="vsTop"></div><div id="vsSig"></div><div id="vsRows"></div>';
    /* v2.37.0: the contractor signs off the visit on the crew lead's phone; it prints on the PDF */
    (function () { var sb = document.getElementById("vsSig"), sg = window.PUSign; if (!sb || !sg) return;
      if (p.sig) sb.innerHTML = sg.html(p.sig, "signed off this visit");
      if (U.ro()) return; var bt = document.createElement("button"); bt.className = "op-seas"; bt.textContent = p.sig ? "\u270d\ufe0f Sign again" : "\u270d\ufe0f Contractor signs off this visit"; sb.appendChild(bt);
      bt.onclick = function () { sg.ask({ title: "Sign off: " + v.park, name: (p.sig && p.sig.name) || p.who || "", note: "The contractor signs to confirm the visit, readings and work listed here." }).then(function (z) { if (!z) return; p.sig = z; A.save(v).then(function () { UI.redraw(); PU.toast("Signature saved."); }); }); }; })();
    document.getElementById("vsTop").innerHTML = "<b>" + esc(day(p.inAt)) + " · " + esc(span(p)) + "</b>" + (open ? ' <span class="when ok" style="padding:2px 8px;border-radius:99px">on site now</span>' : "") +
      "<br>" + esc([fromTDeck(v) ? "Pool Check T-Deck" : "Park Universe phone", how(p)].filter(Boolean).join(" · ")) +
      (v.lat != null ? '<br>' + (p.fix === "waas" ? "GPS with WAAS " : "GPS ") + (+v.lat).toFixed(5) + ", " + (+v.lng).toFixed(5) + ' · <a href="' + mapLink(v) + '" target="_blank" rel="noopener" style="color:var(--acc,#7dd3fc)">map</a>' : "") +
      (p.note ? "<br>" + esc(p.note) : "");
    var box = document.getElementById("vsRows");
    var sec = function (title, list, fn) { if (!list.length) return; box.appendChild(head(title + " · " + list.length)); list.forEach(function (x) { box.appendChild(fn(x)); }); };
    sec("Readings", r.read, function (x) { return recRow(x, false); });
    var byList = {}; r.ticks.forEach(function (t) { var s = stepText(t); (byList[s.list] = byList[s.list] || []).push({ t: t, s: s }); });
    Object.keys(byList).forEach(function (k) { sec(k + " checklist", byList[k], function (x) { return row("✔️", x.s.text, tm((x.t.props || {}).t || x.t.created) + ((x.t.props || {}).by ? " · " + x.t.props.by : ""), ""); }); });
    sec("Log and parts", r.log, function (x) { return recRow(x, false); });
    sec("Opening checks", r.check, function (x) { return recRow(x, false); });
    sec("Filter and flow", r.filter, function (x) { return recRow(x, false); });
    sec("Water balance", r.water, function (x) { return recRow(x, false); });
    sec("Bather counts", r.count, function (x) { return recRow(x, false); });
    if (!box.children.length) box.innerHTML = '<div class="empty">' + (open ? "Still on site. Entries show here after the T-Deck sends." : "Clocked in and out, no entries made during this visit.") + "</div>";
  }; }
  function printVisit(v) { var p = v.props, r = report(v), td = function (x) { return "<td>" + esc(x == null ? "" : x) + "</td>"; };
    var tbl = function (title, heads, list, cells) { return list.length ? "<h2>" + esc(title) + "</h2><table><tr>" + heads.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") + "</tr>" + list.map(function (x) { return "<tr>" + cells(x).map(td).join("") + "</tr>"; }).join("") + "</table>" : ""; };
    var h = '<div class="paper"><h1>' + esc(v.park) + " · contractor visit</h1>" +
      '<p class="sub">' + esc(p.who) + " · " + esc(new Date(p.inAt).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" })) + "</p>" +
      "<table><tr><th>Clocked in</th><th>Clocked out</th><th>Time on site</th><th>How</th><th>GPS</th></tr><tr>" + td(tm(p.inAt)) + td(p.outAt ? tm(p.outAt) : "still on site") + td(dur((p.outAt || Date.now()) - p.inAt)) + td(how(p) || "") +
      td(v.lat != null ? (+v.lat).toFixed(5) + ", " + (+v.lng).toFixed(5) + (p.fix === "waas" ? " (WAAS)" : "") : "") + "</tr></table>" +
      tbl("Readings", ["Time", "Free Cl", "Comb Cl", "pH", "Temp", "Note"], r.read, function (x) { var q = x.props || {}; return [tm(x.created), q.fc, q.cc, q.ph, q.temp, x.notes]; }) +
      tbl("Checklist steps done", ["Time", "Checklist", "Step", "By"], r.ticks, function (t) { var s = stepText(t); return [tm((t.props || {}).t || t.created), s.list, s.text, (t.props || {}).by]; }) +
      tbl("Log and parts", ["Time", "Type", "Entry"], r.log, function (x) { return [tm(x.created), x.label, x.notes]; }) +
      tbl("Filter and flow", ["Time", "In psi", "Out psi", "Diff", "Flow gpm", "Backwashed"], r.filter, function (x) { var q = x.props || {}; return [tm(x.created), q.influentPsi, q.effluentPsi, q.diffPsi, q.flowGpm, q.backwashed]; }) +
      tbl("Water balance", ["Time", "pH", "Alk", "Ca", "CYA", "LSI", "Result"], r.water, function (x) { var q = x.props || {}; return [tm(x.created), q.ph, q.alkalinity, q.calcium, q.cya, q.lsi, x.cond]; }) +
      tbl("Bather counts", ["Time", "Swimmers", "Capacity"], r.count, function (x) { var q = x.props || {}; return [tm(x.created), q.count, q.capacity]; }) +
      tbl("Opening checks", ["Time", "Result", "Missed"], r.check, function (x) { return [tm(x.created), x.label, x.notes]; }) +
      (p.sig && window.PUSign ? "<h2>Contractor sign-off</h2>" + PUSign.html(p.sig, "signed") : "") + "</div>";
    U.printView(v.park + " · " + p.who, h, { file: v.park + " visit " + U.ymd(new Date(p.inAt)) + " " + p.who, back: function () { UI.start(screenPool(v.park)); UI.push(screenVisit(v.id)); } }); }

  O.addTile({ id: "pooldata", icon: "🏊", title: "Pool reports", after: "pools",
    sub: function () { var n = onSite().filter(function (v) { return isPool(v.park); }).length; return n ? plural(n, "contractor") + " on site now" : "Contractor visits, readings, checklists"; },
    badge: function () { return onSite().filter(function (v) { return isPool(v.park); }).length; }, hot: function () { return false; },
    open: function (openFn) { openFn(screenAll); } });
  window.PUPoolData = { open: function (park) { UI.start(park ? screenPool(park) : screenAll); }, openVisit: function (id) { var v = A.byId(id); if (!v) return; UI.start(screenPool(v.park)); UI.push(screenVisit(id)); },
    records: recs, visits: visits, onSite: onSite, report: report, isPool: isPool };
})();
