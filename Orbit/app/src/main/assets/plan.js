/* Park Universe: Today's plan (Work > Today's plan)
 *  1. Needs attention: every park and pool scored from the last 30 days, with the reasons spelled out:
 *       open problems there (repair tasks by priority, open field reports, mapped items marked as needing work),
 *       days since the crew last checked in, and how busy it is (visits from the park-sign QR codes) compared with
 *       the crew time it got.
 *  2. Route for today: the top parks in driving order from where you are (nearest next, then tidied so the route
 *     doesn't cross itself), ticked off by today's check-ins, with a Google Maps link for turn-by-turn.
 * Needs: window.PU (PU.PL park list), window.PUAssets, window.PUOps; window.PUParkVisits for visit counts (optional).
 */
(function () {
  "use strict";
  var A = window.PUAssets, PU = window.PU, O = window.PUOps;
  if (!A || !PU || !O || !O.ui) return;
  var U = O.util, UI = O.ui, esc = U.esc, plural = U.plural, MIN = 6e4, HOUR = 36e5, DAY = 864e5, WIN = 30 * DAY;

  function $(id) { return document.getElementById(id); }
  function key(n) { return String(n || "").toLowerCase().replace(/[‘’']/g, "").replace(/[^a-z0-9]+/g, " ").replace(/ (pool|park)$/, "").trim(); }
  function km(a, b) { var R = 6371, t = Math.PI / 180, dl = (b[1] - a[1]) * t, dg = (b[0] - a[0]) * t, x = Math.sin(dl / 2) * Math.sin(dl / 2) + Math.cos(a[1] * t) * Math.cos(b[1] * t) * Math.sin(dg / 2) * Math.sin(dg / 2); return 2 * R * Math.asin(Math.sqrt(x)); }
  function mi(k) { var m = k * 0.621371; return m < 0.1 ? Math.round(m * 5280 / 10) * 10 + " ft" : (Math.round(m * 10) / 10) + " mi"; }
  function hm(ms) { var m = Math.round(ms / MIN); return m < 60 ? m + "m" : Math.floor(m / 60) + "h " + ("0" + m % 60).slice(-2) + "m"; }
  function css() { if ($("plCss")) return; var s = document.createElement("style"); s.id = "plCss";
    s.textContent = ".pl-score{flex:none;min-width:40px;text-align:center;font-weight:800;border-radius:10px;padding:5px 6px;background:#d6dfd3}.pl-score.h{background:#2f5d3a;color:#ffffff}.pl-score.m{background:#3d2a14;color:#ffcf96}" +
      ".pl-stop{flex:none;width:30px;height:30px;border-radius:50%;display:grid;place-items:center;font-weight:800;background:#2f5d3a;color:#ffffff}.pl-stop.done{background:#1f3329;color:#9ddbb5}" +
      ".op-row.pl-done b{text-decoration:line-through;opacity:.7}.op-row>.pl-score,.op-row>.pl-stop{flex:none}.pl-why{display:block;color:var(--mut);font-size:12.5px;white-space:normal}";
    document.head.appendChild(s); }
  function head(t) { var h = document.createElement("h4"); h.textContent = t; h.style.cssText = "margin:14px 0 2px;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:var(--mut)"; return h; }
  function note(t) { var p = document.createElement("p"); p.className = "mut"; p.style.cssText = "font-size:13px;margin:4px 0 6px"; p.textContent = t; return p; }

  /* ---------- the numbers behind each park ---------- */
  function reportsOpen() { var reps = {}, ups = {};
    A.all().forEach(function (a) { var d = (a.props || {}).doc; if (!d || a.deleted) return; if (a.type === "frrep") reps[d.id] = d; else if (a.type === "frupd") (ups[d.reportId] = ups[d.reportId] || []).push(d); });
    return Object.keys(reps).map(function (id) { var u = (ups[id] || []).sort(function (x, y) { return Date.parse(x.created) - Date.parse(y.created); }); return { d: reps[id], st: u.length ? u[u.length - 1].status : "Open" }; })
      .filter(function (r) { return r.st !== "Done"; }); }
  function compute() {
    var now = Date.now(), from = now - WIN, all = A.all(), parks = PU.PL.filter(function (p) { return p.ll; }), by = {};
    parks.forEach(function (p) { by[key(p.n)] = { p: p, tasks: 0, safety: 0, high: 0, reps: 0, bad: 0, visits: 0, crew: 0, last: 0, today: false, why: [] }; });
    function at(name) { return by[key(name)] || null; }
    var t0 = new Date(); t0 = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate()).getTime();
    var cks = {}; all.forEach(function (a) { var p = a.props || {}; if (a.deleted) return;
      if (a.type === "task" && a.cond !== "Done") { var x = at(a.park); if (x) { x.tasks++; if (p.pri === "Safety") x.safety++; else if (p.pri === "High") x.high++; } }
      else if (a.type === "checkin" && p.inAt) { var c = at(a.park); if (!c) return; c.last = Math.max(c.last, p.outAt || p.inAt); if (p.inAt >= t0) c.today = true;
        if (p.inAt >= from) (cks[key(a.park)] = cks[key(a.park)] || []).push([p.inAt, Math.max(p.inAt, p.outAt || Math.min(now, p.inAt + 12 * HOUR))]); }
      else if (A.isBad && !A.isRec(a) && a.lng != null && A.isBad(a)) { var b = at(a.park); if (b) b.bad++; } });
    Object.keys(cks).forEach(function (k) { var t = 0, end = 0; cks[k].sort(function (x, y) { return x[0] - y[0]; }).forEach(function (v) { var s = Math.max(v[0], end); if (v[1] > s) t += v[1] - s; end = Math.max(end, v[1]); }); by[k].crew = t; });
    reportsOpen().forEach(function (r) { var lk = key(r.d.loc); if (!lk) return; var hit = by[lk];
      if (!hit) Object.keys(by).some(function (k) { if (k.length > 3 && (" " + lk + " ").indexOf(" " + k + " ") >= 0) { hit = by[k]; return true; } return false; });
      if (hit) { hit.reps++; if (r.d.pri === "High") hit.high++; } });
    var rows = window.PUParkVisits && PUParkVisits.rows ? PUParkVisits.rows() || [] : [];
    rows.forEach(function (r) { if (r[0] >= from) { var x = at(r[1]); if (x) x.visits++; } });
    var list = Object.keys(by).map(function (k) { return by[k]; }), sumV = 0, sumC = 0; list.forEach(function (x) { sumV += x.visits; sumC += x.crew; });
    list.forEach(function (x) {
      var probs = x.tasks + x.reps + Math.min(x.bad, 5), days = x.last ? Math.floor((now - x.last) / DAY) : null, s = 0;
      s += 3 * x.tasks + 6 * x.safety + 2 * x.high + 2 * x.reps + Math.min(x.bad, 5);
      s += days == null ? 2 : Math.min(days, 30) / 4;
      var share = sumV ? x.visits / sumV : 0, cshare = sumC ? x.crew / sumC : 0, ratio = share ? share / Math.max(cshare, 0.05) : 0;
      if (sumV && ratio > 1.5) s += Math.min(6, 1.5 * (ratio - 1));
      if (sumV) s += Math.min(4, x.visits / Math.max(5, sumV / list.length));
      x.score = Math.round(s); x.days = days; x.ratio = ratio;
      if (x.safety) x.why.push(plural(x.safety, "safety task")); if (x.tasks - x.safety) x.why.push(plural(x.tasks - x.safety, "open task"));
      if (x.reps) x.why.push(plural(x.reps, "open report")); if (x.bad) x.why.push(plural(x.bad, "item") + " needing work");
      x.why.push(days == null ? "no crew check-in on record" : days === 0 ? "crew there today" : "last crew visit " + plural(days, "day") + " ago");
      if (x.visits) x.why.push(plural(x.visits, "visit") + " in 30 days" + (ratio > 1.5 ? ", busy for the crew time it gets" : ""));
      x.probs = probs; });
    return list.sort(function (a, b) { return b.score - a.score || a.p.n.localeCompare(b.p.n); }); }

  /* ---------- route: nearest next, then 2-opt so it doesn't cross itself ---------- */
  function route(stops, start) {
    if (!stops.length) return []; var left = stops.slice(), out = [], here = start || left[0].p.ll;
    while (left.length) { var bi = 0, bd = Infinity; left.forEach(function (s, i) { var d = km(here, s.p.ll); if (d < bd) { bd = d; bi = i; } }); var n = left.splice(bi, 1)[0]; out.push(n); here = n.p.ll; }
    var pts = function (i) { return i < 0 ? (start || out[0].p.ll) : out[i].p.ll; }, better = true, guard = 0;
    while (better && guard++ < 50) { better = false;
      for (var i = 0; i < out.length - 1; i++) for (var j = i + 1; j < out.length; j++) {
        var a = pts(i - 1), b = pts(i), c = pts(j), d = j + 1 < out.length ? pts(j + 1) : null;
        var before = km(a, b) + (d ? km(c, d) : 0), after = km(a, c) + (d ? km(b, d) : 0);
        if (after + 1e-9 < before) { var seg = out.slice(i, j + 1).reverse(); Array.prototype.splice.apply(out, [i, seg.length].concat(seg)); better = true; } } }
    return out; }

  var nStops = 8, NEED = 5;
  try { nStops = +localStorage.getItem("pu-plan-n") || 8; } catch (e) {}
  function screen() {
    css(); UI.title("Today’s plan"); var b = UI.body(); b.innerHTML = ""; b.appendChild(note("Loading…"));
    var p = window.PUParkVisits && PUParkVisits.load ? PUParkVisits.load() : Promise.resolve();
    p.then(function () { if (UI.isOpen()) draw(); }, function () { if (UI.isOpen()) draw(); }); }
  /* Keep today's top 5 as one small record ("plan-today", type "plan") so the T-Deck can show it after its sync.
     The ParkPoolCheck phone app writes the same record after it syncs. Notes: "score|park|why ;; score|park|why ..." */
  function share(list) {
    try { if ((U.ro && U.ro()) || !A.save) return; var day = U.ymd(), top = list.filter(function (x) { return x.score >= NEED; }).slice(0, 5), old = A.byId && A.byId("plan-today");
      var sig = top.map(function (x) { return x.p.n + ":" + x.score; }).join("|"); if (old && old.props && old.props.day === day && old.props.sig === sig) return;
      var clean = function (t) { return String(t).replace(/[|;"\n\r,]+/g, " ").trim(); };
      A.save({ id: "plan-today", type: "plan", created: old ? old.created : Date.now(), photoCount: 0, park: "", cond: "", label: "Today’s plan " + day,
        notes: top.map(function (x) { return x.score + "|" + clean(x.p.n) + "|" + clean(x.why.slice(0, 2).join(" / ")); }).join(" ;; "),
        props: { day: day, sig: sig, at: Date.now(), by: U.who ? U.who() : "", src: "web", top: top.map(function (x) { return { park: x.p.n, score: x.score, why: x.why }; }) } }).catch(function () {}); } catch (e) {} }
  function draw() {
    var b = UI.body(); b.innerHTML = ""; var list = compute(), me = A.me && A.me(), start = me ? [me.lng, me.lat] : null;
    share(list);
    var pick = list.filter(function (x) { return x.score >= NEED; }).slice(0, nStops), r = route(pick, start), done = r.filter(function (x) { return x.today; }).length;
    var total = 0, prev = start; r.forEach(function (x) { if (prev) total += km(prev, x.p.ll); prev = x.p.ll; });
    b.appendChild(note("Parks scored from the last 30 days: open problems, days since the crew was there, and visits from the park signs compared with crew time. Check-ins tick stops off."));
    var ch = document.createElement("div"); ch.className = "chips"; ch.style.margin = "6px 0";
    [5, 8, 12].forEach(function (n) { var c = document.createElement("button"); c.textContent = n + " stops"; c.setAttribute("aria-pressed", n === nStops); c.onclick = function () { nStops = n; try { localStorage.setItem("pu-plan-n", n); } catch (e) {} draw(); }; ch.appendChild(c); });
    b.appendChild(ch);
    b.appendChild(head("Route for today · " + done + " of " + r.length + " done" + (total ? " · about " + mi(total * 1.3) + " driving" : "")));
    if (!start) b.appendChild(note("Starts at the first stop. Turn on your location (📍 on the map) to start from where you are."));
    if (!r.length) b.appendChild(note("Nothing needs attention right now. Nice work."));
    var next = r.filter(function (x) { return !x.today; })[0];
    prev = start; r.forEach(function (x, i) { var d = prev ? km(prev, x.p.ll) : 0; prev = x.p.ll;
      var row = document.createElement("button"); row.className = "op-row" + (x.today ? " pl-done" : "");
      row.innerHTML = '<span class="pl-stop' + (x.today ? " done" : "") + '"></span><span><b></b><small class="pl-why"></small></span>';
      row.querySelector(".pl-stop").textContent = x.today ? "✓" : i + 1; row.querySelector("b").textContent = x.p.n + (x === next ? "  ← next" : "");
      row.querySelector("small").textContent = (d ? mi(d) + " · " : "") + x.why.join(" · ");
      row.onclick = function () { detail(x); }; b.appendChild(row); });
    var act = document.createElement("div"); act.className = "as-act"; act.style.marginTop = "10px";
    var todo = r.filter(function (x) { return !x.today; });
    if (todo.length) { var ll = function (x) { return x.p.ll[1].toFixed(6) + "," + x.p.ll[0].toFixed(6); }, dest = todo[todo.length - 1], way = todo.slice(0, -1).slice(0, 9);
      var url = "https://www.google.com/maps/dir/?api=1&travelmode=driving" + (start ? "&origin=" + start[1].toFixed(6) + "," + start[0].toFixed(6) : "") + "&destination=" + ll(dest) + (way.length ? "&waypoints=" + way.map(ll).join("%7C") : "");
      act.innerHTML = '<button id="plGo">🧭 Directions in Google Maps</button><button id="plMap">🗺 Show on map</button>';
      b.appendChild(act); $("plGo").onclick = function () { window.open(url, "_blank"); };
      $("plMap").onclick = function () { var map = PU.map(); if (!map) return; UI.hide && UI.hide(); var bb = todo.reduce(function (m, x) { return [Math.min(m[0], x.p.ll[0]), Math.min(m[1], x.p.ll[1]), Math.max(m[2], x.p.ll[0]), Math.max(m[3], x.p.ll[1])]; }, [180, 90, -180, -90]);
        map.fitBounds([[bb[0], bb[1]], [bb[2], bb[3]]], { padding: 70, duration: 800 }); PU.toast("Next stop: " + todo[0].p.n, 3000); }; }
    b.appendChild(head("Needs attention · all parks and pools"));
    list.forEach(function (x) { var row = document.createElement("button"); row.className = "op-row";
      row.innerHTML = '<span class="pl-score' + (x.score >= 12 ? " h" : x.score >= NEED ? " m" : "") + '"></span><span><b></b><small class="pl-why"></small></span>';
      row.querySelector(".pl-score").textContent = x.score; row.querySelector("b").textContent = x.p.n; row.querySelector("small").textContent = x.why.join(" · ");
      row.onclick = function () { detail(x); }; b.appendChild(row); });
  }
  function detail(x) { UI.push(function () { css(); UI.title(x.p.n); var b = UI.body(); b.innerHTML = "";
    b.appendChild(note("Attention score " + x.score + ". Higher means it needs the crew sooner."));
    [["Open repair tasks", x.tasks + (x.safety ? " (" + x.safety + " safety)" : "")], ["Open field reports", x.reps], ["Mapped items needing work", x.bad],
     ["Last crew visit", x.days == null ? "none on record" : x.days === 0 ? "today" : plural(x.days, "day") + " ago"], ["Crew time, last 30 days", x.crew ? hm(x.crew) : "none"],
     ["Visits from the park sign, last 30 days", x.visits]].forEach(function (r) { var p = document.createElement("div"); p.className = "op-row"; p.innerHTML = "<span><b></b><small></small></span>";
      p.querySelector("b").textContent = r[1]; p.querySelector("small").textContent = r[0]; b.appendChild(p); });
    var act = document.createElement("div"); act.className = "as-act"; act.style.marginTop = "10px";
    act.innerHTML = '<button id="plFly">🗺 Show on map</button><button id="plTasks">🛠 Tasks here</button>' + (window.PUParkVisits ? '<button id="plPv">📈 Park visits</button>' : ""); b.appendChild(act);
    $("plFly").onclick = function () { var map = PU.map(); UI.hide && UI.hide(); if (map) map.flyTo({ center: x.p.ll, zoom: 17.5, duration: 900 }); };
    $("plTasks").onclick = function () { if (O.taskScreen) UI.push(O.taskScreen({ park: x.p.n })); else A.openList({ park: x.p.n }); };
    if ($("plPv")) $("plPv").onclick = function () { location.hash = "#tool=parkvisits"; }; }); }

  O.addTile({ id: "plan", icon: "🧭", title: "Today’s plan", after: "due",
    sub: function () { try { var l = compute().filter(function (x) { return x.score >= NEED; }); return l.length ? (l.length === 1 ? "1 park needs" : l.length + " parks need") + " attention" : "All parks look good"; } catch (e) { return "Route and parks needing attention"; } },
    open: function (openFn) { openFn(screen); } });
  window.PUPlan = { compute: compute, route: route };
})();
