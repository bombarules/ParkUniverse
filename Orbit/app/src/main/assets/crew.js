/* Park Universe: crew screens for the Park Pool Check phone app's data (and the app's own check-ins)
 *  - Work > Time sheets: hours per person per day from "checkin" records (first in to last out, and time on site), by pay period,
 *    with a CSV for payroll.
 *  - Work > Daily wrap-up: one day at a glance: who was out, parks and pools visited, time on site, issues reported and fixed,
 *    safety checks, pool readings and supplies used.
 *  - Work > Supplies: each phone's supply list ("supply" records, props {name, unit, qty, low, cat, by}) with low-stock flags,
 *    and what was used where ("supuse" records, props {item, unit, qty, by}).
 * All of it syncs like tasks; nothing here writes records.
 *
 * Needs: window.PU, window.PUAssets, window.PUOps.
 */
(function () {
  "use strict";
  var A = window.PUAssets, PU = window.PU, O = window.PUOps;
  if (!A || !PU || !O || !O.ui) return;
  var U = O.util, UI = O.ui, esc = U.esc, plural = U.plural, MIN = 6e4, HOUR = 36e5, DAY = 864e5;

  function live(a) { return a && !a.deleted; }
  function recs(t) { return A.all().filter(function (a) { return live(a) && a.type === t; }); }
  function row(icon, title, sub, right, onclick) {
    var r = document.createElement(onclick ? "button" : "div"); r.className = "op-row";
    r.innerHTML = '<span style="font-size:24px;width:32px;text-align:center;flex:none">' + icon + '</span><span style="flex:1;min-width:0"><b></b><small></small></span>' + (right || "");
    r.querySelector("b").textContent = title; r.querySelector("small").textContent = sub; if (onclick) r.onclick = onclick; return r;
  }
  function head(t) { var h = document.createElement("h4"); h.textContent = t; h.style.cssText = "margin:14px 0 2px;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:var(--mut)"; return h; }
  function note(html) { var d = document.createElement("p"); d.className = "mut"; d.style.cssText = "font-size:13px;margin:0 0 6px"; d.innerHTML = html; return d; }
  function chips(list, cur, onPick) { var c = document.createElement("div"); c.className = "chips"; c.style.cssText = "margin:8px 0 6px";
    list.forEach(function (x) { var b = document.createElement("button"); b.textContent = x[1]; b.setAttribute("aria-pressed", x[0] === cur); b.onclick = function () { onPick(x[0]); }; c.appendChild(b); }); return c; }
  function hrs(m) { return (m / 60).toFixed(2); }
  function hm(m) { m = Math.round(m); return Math.floor(m / 60) + "h " + ("0" + m % 60).slice(-2) + "m"; }
  function q(c) { c = c == null ? "" : String(c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }
  function dayStart(ymd) { return U.parseYmd(ymd).getTime(); }

  /* visits = checkin records, ended ones (an open visit counts up to now) */
  function visits(a, b) { var now = Date.now();
    return recs("checkin").filter(function (v) { var p = v.props || {}; return p.inAt && p.who && p.inAt >= a && p.inAt < b; })
      .map(function (v) { var p = v.props, out = p.outAt || Math.min(now, p.inAt + 12 * HOUR); return { who: String(p.who).trim(), park: v.park, inAt: p.inAt, outAt: Math.max(out, p.inAt), open: !p.outAt, src: p.source || (p.auto ? "auto" : "") }; })
      .sort(function (x, y) { return x.inAt - y.inAt; }); }
  /* minutes on site with overlapping visits merged, so two records for one stop don't count twice */
  function onSite(list) { var t = 0, end = 0; list.slice().sort(function (x, y) { return x.inAt - y.inAt; }).forEach(function (v) { var s = Math.max(v.inAt, end); if (v.outAt > s) t += v.outAt - s; end = Math.max(end, v.outAt); }); return t / MIN; }
  function byDay(list) { var m = {}; list.forEach(function (v) { var d = U.ymd(v.inAt); (m[d] = m[d] || []).push(v); }); return m; }
  function daySum(vs) { var first = vs[0].inAt, last = Math.max.apply(null, vs.map(function (v) { return v.outAt; }));
    return { first: first, last: last, span: (last - first) / MIN, on: onSite(vs), stops: vs.length, places: vs.map(function (v) { return v.park; }).filter(function (p, i, a) { return a.indexOf(p) === i; }) }; }

  /* ---------- Time sheets ---------- */
  var PERIODS = [["this", "This week"], ["last", "Last week"], ["two", "Last 2 weeks"], ["month", "This month"], ["pmonth", "Last month"]];
  var tsPer = "this";
  function period(p) { var today = U.ymd(), d = U.parseYmd(today), wd = (d.getDay() + 6) % 7, ws = U.addDays(today, -wd);
    if (p === "last") return [U.addDays(ws, -7), U.addDays(ws, -1)];
    if (p === "two") return [U.addDays(ws, -7), today];
    if (p === "month") return [today.slice(0, 8) + "01", today];
    if (p === "pmonth") { var f = new Date(d.getFullYear(), d.getMonth() - 1, 1); return [U.ymd(f), U.addDays(today.slice(0, 8) + "01", -1)]; }
    return [ws, today]; }
  function sheet(p) { var r = period(p), vs = visits(dayStart(r[0]), dayStart(U.addDays(r[1], 1))), people = {};
    vs.forEach(function (v) { (people[v.who] = people[v.who] || []).push(v); });
    var out = Object.keys(people).sort().map(function (w) { var days = byDay(people[w]), list = Object.keys(days).sort().map(function (d) { var s = daySum(days[d]); s.d = d; s.vs = days[d]; return s; });
      return { who: w, days: list, span: list.reduce(function (t, x) { return t + x.span; }, 0), on: list.reduce(function (t, x) { return t + x.on; }, 0) }; });
    return { a: r[0], b: r[1], people: out }; }
  function csv(T, only) { var L = [["Name", "Date", "First check-in", "Last check-out", "Hours first to last", "Hours on site", "Stops", "Places"].join(",")];
    T.people.forEach(function (P) { if (only && P.who !== only) return; P.days.forEach(function (x) { L.push([P.who, x.d, U.niceTime(x.first), U.niceTime(x.last), hrs(x.span), hrs(x.on), x.stops, x.places.join("; ")].map(q).join(",")); });
      L.push([P.who, "Total", "", "", hrs(P.span), hrs(P.on), P.days.reduce(function (t, x) { return t + x.stops; }, 0), ""].map(q).join(",")); });
    return L.join("\r\n") + "\r\n"; }
  function screenTime() {
    UI.title("Time sheets"); var b = UI.body(), T = sheet(tsPer);
    UI.action("CSV", function () { A.saveFile("time-sheets-" + T.a + "-to-" + T.b + ".csv", csv(T), "text/csv"); });
    b.innerHTML = ""; b.appendChild(note("Hours from check-ins: the phone app (Park Pool Check), the T-Decks and Park Universe's automatic check-ins. " + esc(U.niceDay(T.a)) + " to " + esc(U.niceDay(T.b)) + ". Weeks start Monday."));
    b.appendChild(chips(PERIODS, tsPer, function (p) { tsPer = p; UI.redraw(); }));
    if (!T.people.length) { b.appendChild(Object.assign(document.createElement("div"), { className: "empty", textContent: "No check-ins in this period." })); return; }
    T.people.forEach(function (P) { b.appendChild(row("🕑", P.who, plural(P.days.length, "day") + " · " + hrs(P.on) + " h on site", '<span class="when">' + hrs(P.span) + " h</span>", function () { UI.push(screenPerson(P.who)); })); });
  }
  function screenPerson(who) { return function () {
    var T = sheet(tsPer), P = T.people.filter(function (x) { return x.who === who; })[0]; UI.title(who + " · time sheet"); var b = UI.body(); b.innerHTML = "";
    UI.action("CSV", function () { A.saveFile("time-sheet-" + U.slug(who) + "-" + T.a + "-to-" + T.b + ".csv", csv(T, who), "text/csv"); });
    if (!P) { b.appendChild(Object.assign(document.createElement("div"), { className: "empty", textContent: "No check-ins in this period." })); return; }
    b.appendChild(note(esc(U.niceDay(T.a)) + " to " + esc(U.niceDay(T.b)) + ": <b>" + hrs(P.span) + " h</b> first in to last out, " + hrs(P.on) + " h on site."));
    P.days.slice().reverse().forEach(function (x) { b.appendChild(head(U.parseYmd(x.d).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }) + " · " + hrs(x.span) + " h"));
      x.vs.forEach(function (v) { b.appendChild(row(v.src === "phone" ? "📱" : v.src === "auto" ? "🛰️" : "📟", v.park, U.niceTime(v.inAt) + " to " + (v.open ? "now (still on site)" : U.niceTime(v.outAt)) + " · " + hm((v.outAt - v.inAt) / MIN), "")); }); });
  }; }

  /* ---------- Daily wrap-up ---------- */
  var wDay = "";
  function inDay(t, a) { return t >= a && t < a + DAY; }
  function screenWrap() {
    var d = wDay || U.ymd(), a = dayStart(d), vs = visits(a, a + DAY), people = {}, b = UI.body();
    UI.title("Daily wrap-up"); b.innerHTML = "";
    var nav = document.createElement("div"); nav.style.cssText = "display:flex;align-items:center;gap:8px;justify-content:center;margin:4px 0 8px";
    nav.innerHTML = '<button id="wuPrev" aria-label="Day before">‹</button><b style="min-width:180px;text-align:center">' + esc(U.parseYmd(d).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })) + '</b><button id="wuNext" aria-label="Next day"' + (d >= U.ymd() ? " disabled" : "") + ">›</button>";
    b.appendChild(nav); nav.querySelector("#wuPrev").onclick = function () { wDay = U.addDays(d, -1); UI.redraw(); }; nav.querySelector("#wuNext").onclick = function () { if (d < U.ymd()) { wDay = U.addDays(d, 1); UI.redraw(); } };
    var made = function (t) { return recs(t).filter(function (x) { return inDay(x.created, a); }); };
    var found = made("frrep"), fixed = recs("frupd").filter(function (x) { var doc = (x.props && x.props.doc) || {}; return /done/i.test(doc.status || "") && inDay(doc.created || x.created, a); });
    var safety = recs("tick").filter(function (x) { var p = x.props || {}; return p.run === "safety" && inDay(p.t || x.created, a); }), reads = made("poolread"), used = made("supuse");
    var places = vs.map(function (v) { return v.park; }).filter(function (p, i, l) { return l.indexOf(p) === i; });
    var f = document.createElement("div"); f.style.cssText = "display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:4px 0 8px";
    [[places.length, "places visited"], [hm(onSite(vs)), "time on site"], [Object.keys(byDay(vs)).length ? vs.map(function (v) { return v.who; }).filter(function (p, i, l) { return l.indexOf(p) === i; }).length : 0, "people out"],
      [found.length, "issues reported"], [fixed.length, "issues fixed"], [safety.length, "safety checks"]].forEach(function (x) {
      var c = document.createElement("div"); c.className = "op-mini"; c.style.cssText = "text-align:center;padding:8px"; c.innerHTML = '<b style="font-size:20px;display:block">' + esc(String(x[0])) + '</b><small class="mut">' + x[1] + "</small>"; f.appendChild(c); });
    b.appendChild(f);
    vs.forEach(function (v) { (people[v.who] = people[v.who] || []).push(v); });
    b.appendChild(head("People"));
    if (!vs.length) b.appendChild(Object.assign(document.createElement("div"), { className: "empty", textContent: "No check-ins this day." }));
    Object.keys(people).sort().forEach(function (w) { var s = daySum(people[w]);
      b.appendChild(row("🧑‍🔧", w, U.niceTime(s.first) + " to " + U.niceTime(s.last) + " · " + plural(s.stops, "stop") + " · " + hm(s.on) + " on site · " + s.places.join(", "), '<span class="when">' + hrs(s.span) + " h</span>", function () { tsPer = "this"; UI.push(screenPerson(w)); })); });
    if (found.length) { b.appendChild(head("Issues reported")); found.forEach(function (x) { b.appendChild(row("⚠️", x.label || "Issue", (x.park || "") + " · " + U.niceTime(x.created), "", function () { location.href = "apps/field-reports.html#prop=" + encodeURIComponent(x.park || ""); })); }); }
    if (fixed.length) { b.appendChild(head("Issues fixed")); fixed.forEach(function (x) { var doc = x.props.doc || {}; b.appendChild(row("✅", (x.label || doc.note || "Fixed"), (x.park || "") + (doc.by ? " · " + doc.by : ""), "")); }); }
    if (reads.length) { b.appendChild(head("Pool readings")); reads.forEach(function (x) { var p = x.props || {}; b.appendChild(row("🧪", x.park, U.niceTime(x.created) + " · Cl " + (p.fc == null ? "–" : p.fc) + " · pH " + (p.ph == null ? "–" : p.ph) + (p.by ? " · " + p.by : ""), "")); }); }
    if (used.length) { b.appendChild(head("Supplies used")); used.forEach(function (x) { var p = x.props || {}; b.appendChild(row("📦", p.qty + " " + (p.unit || "") + " " + (p.item || x.label), (x.park || "") + " · " + U.niceTime(x.created) + (p.by ? " · " + p.by : ""), "")); }); }
  }

  /* ---------- Supplies ---------- */
  function supplies() { return recs("supply").map(function (x) { var p = x.props || {}; return { id: x.id, name: p.name || x.label, unit: p.unit || "", qty: +p.qty || 0, low: +p.low || 0, cat: p.cat || "", by: p.by || "", t: p.updated || x.updated || x.created }; }); }
  function lowOnes() { return supplies().filter(function (s) { return s.qty <= s.low; }); }
  function screenSup() {
    UI.title("Supplies"); var b = UI.body(), all = supplies(), by = {}; b.innerHTML = "";
    var used = recs("supuse").filter(function (x) { return x.created > Date.now() - 30 * DAY; }).sort(function (x, y) { return y.created - x.created; });
    UI.action("CSV", function () { var L = [["Kept by", "Item", "Unit", "On hand", "Low at", "Group", "Updated"].join(",")];
      all.forEach(function (s) { L.push([s.by, s.name, s.unit, s.qty, s.low, s.cat, s.t ? U.ymd(s.t) : ""].map(q).join(",")); });
      L.push("", ["Used", "Time", "Item", "Amount", "Unit", "Where", "By", "Note"].join(","));
      used.forEach(function (x) { var p = x.props || {}; L.push(["", new Date(x.created).toLocaleString(), p.item || x.label, p.qty, p.unit, x.park, p.by, x.notes].map(q).join(",")); });
      A.saveFile("supplies-" + U.ymd() + ".csv", L.join("\r\n") + "\r\n", "text/csv"); });
    b.appendChild(note("Supply counts from the Park Pool Check phones. Each phone keeps its own list; counts change there (Use, + and −) and arrive when it syncs."));
    if (!all.length) { b.appendChild(Object.assign(document.createElement("div"), { className: "empty", textContent: "No supply lists yet. They arrive when a phone with Park Pool Check syncs." })); return; }
    all.forEach(function (s) { (by[s.by] = by[s.by] || []).push(s); });
    Object.keys(by).sort().forEach(function (w) { var list = by[w].sort(function (x, y) { return (x.qty <= x.low ? 0 : 1) - (y.qty <= y.low ? 0 : 1) || x.name.localeCompare(y.name); });
      b.appendChild(head((w || "Phone") + " · " + plural(list.filter(function (s) { return s.qty <= s.low; }).length, "low item")));
      list.forEach(function (s) { b.appendChild(row(s.qty <= s.low ? "🔻" : "📦", s.name, (s.cat ? s.cat + " · " : "") + "low at " + s.low + " " + s.unit, '<span class="when' + (s.qty <= s.low ? " late" : "") + '">' + esc(s.qty + " " + s.unit) + "</span>")); }); });
    if (used.length) { b.appendChild(head("Used in the last 30 days")); used.slice(0, 100).forEach(function (x) { var p = x.props || {};
      b.appendChild(row("➖", p.qty + " " + (p.unit || "") + " " + (p.item || x.label), U.niceStamp ? U.niceStamp(x.created) + (x.park ? " · " + x.park : "") + (p.by ? " · " + p.by : "") : "", "")); }); }
  }

  O.addTile({ id: "timesheets", icon: "🕑", title: "Time sheets", after: "pooldata",
    sub: function () { var T = sheet("this"); return T.people.length ? plural(T.people.length, "person", "people") + " this week · " + hrs(T.people.reduce(function (t, P) { return t + P.span; }, 0)) + " h" : "Hours from check-ins, for payroll"; },
    badge: function () { return 0; }, hot: function () { return false; }, open: function (openFn) { openFn(screenTime); } });
  O.addTile({ id: "wrapup", icon: "🌇", title: "Daily wrap-up", after: "timesheets",
    sub: function () { var a = dayStart(U.ymd()), vs = visits(a, a + DAY); return vs.length ? plural(vs.length, "check-in") + " today" : "Who was out, where, issues found and fixed"; },
    badge: function () { return 0; }, hot: function () { return false; }, open: function (openFn) { wDay = ""; openFn(screenWrap); } });
  O.addTile({ id: "supplies", icon: "📦", title: "Supplies", after: "wrapup",
    sub: function () { var l = lowOnes().length; return l ? plural(l, "item") + " low" : "Chemicals and parts on hand"; },
    badge: function () { return lowOnes().length; }, hot: function () { return lowOnes().length > 0; }, open: function (openFn) { openFn(screenSup); } });
  window.PUCrew = { sheet: sheet, csv: csv, visits: visits, supplies: supplies, low: lowOnes };
})();
