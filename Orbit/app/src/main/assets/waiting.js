/* Park Universe: "Waiting on you" bell (v2.32.0)
 * One bell on the map (top right) with one number for everything that needs someone, and one list that says what each
 * thing is, where, and how long it has been waiting. Tap a line to go straight to it.
 *   - field reports not Done (Open or In progress)            -> opens that report
 *   - overdue dates (task due dates, backflow tests, meter reads, tree replacements) -> opens the item
 *   - open Safety tasks                                        -> opens the task
 *   - resident reports from park signs waiting for review       -> opens the review screen
 *   - supplies at or under their low level                      -> opens Supplies
 *   - changes that couldn't upload                              -> explains and opens Team sync
 * Colors: green = new, amber = 3+ days, red = a week or more (or Safety / High).
 * Also used by the Work screen: PUWaiting.openReports() names the oldest open report on the Reports tile.
 */
(function () {
  "use strict";
  var A = window.PUAssets, O = window.PUOps;
  if (!A || !O) return;
  var U = O.util || {}, DAY = 864e5;
  function $(id) { return document.getElementById(id); }
  function days(t) { var ms = typeof t === "number" ? t : Date.parse(t); return isFinite(ms) ? Math.max(0, Math.floor((Date.now() - ms) / DAY)) : 0; }
  function ageTxt(d) { return d <= 0 ? "today" : d === 1 ? "1 day" : d + " days"; }
  function level(d, hot) { return hot || d >= 7 ? "red" : d >= 3 ? "amber" : "green"; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  /* field reports that aren't Done, oldest first */
  function openReports() {
    var all = A.all(), last = {};
    all.forEach(function (a) { if (a.type !== "frupd" || a.deleted) return; var d = (a.props || {}).doc || {}; if (!d.reportId) return; var l = last[d.reportId]; if (!l || String(d.created) > String(l.created)) last[d.reportId] = d; });
    var out = [];
    all.forEach(function (a) { if (a.type !== "frrep" || a.deleted) return;
      var d = (a.props || {}).doc || {}, rid = a.id.slice(3), st = last[rid] ? last[rid].status : "Open"; if (st === "Done") return;
      var title = String(a.label || d.title || String(d.notes || "").split("\n")[0] || "Report").replace(/^Other:\s*/, ""), since = d.created || a.created;
      out.push({ kind: "report", id: rid, title: title, where: d.loc || d.site || a.park || "", status: st, pri: d.pri || "", since: since, age: days(since),
        hot: d.pri === "High" || d.pri === "Safety hazard", go: function () { location.href = "apps/field-reports.html#open=" + encodeURIComponent(rid); } }); });
    return out.sort(function (x, y) { return y.age - x.age; });
  }
  function collect() {
    var list = openReports().map(function (r) { return { icon: "memo", title: r.title, sub: [r.where, r.status, r.pri].filter(Boolean).join(" \u00b7 "), age: r.age, hot: r.hot, go: r.go }; });
    try { (O.dueList ? O.dueList() : []).forEach(function (x) { if (x.days >= 0) return;
      list.push({ icon: "due", title: x.what + (x.kind === "task" ? "" : ": " + (x.sub || "")), sub: (x.park || "") + " \u00b7 was due " + (U.niceDay ? U.niceDay(x.when) : x.when), age: -x.days, hot: -x.days >= 7,
        go: function () { O.ui && O.ui.openThing ? O.ui.openThing(x.id) : O.open("due"); } }); }); } catch (e) {}
    try { (O.tasks ? O.tasks() : []).forEach(function (t) { var p = t.props || {}; if (t.deleted || t.cond === "Done" || p.pri !== "Safety") return;
      if (p.due && U.daysUntil && U.daysUntil(p.due) < 0) return;   /* already listed as overdue */
      list.push({ icon: "tasks", title: t.label || "Safety task", sub: (t.park || "") + " \u00b7 Safety task" + (p.assignee ? " \u00b7 " + p.assignee : ""), age: days(t.created), hot: true,
        go: function () { O.ui && O.ui.openThing ? O.ui.openThing(t.id) : O.open("tasks"); } }); }); } catch (e) {}
    try { var reps = window.PUTeam && PUTeam._reps ? (PUTeam._reps() || []) : [];
      reps.filter(function (x) { return x.status === "new"; }).forEach(function (x) {
        list.push({ icon: "envelope", title: (x.category || "Resident report") + (x.message ? ": " + String(x.message).slice(0, 60) : ""), sub: (x.place || "") + " \u00b7 from a park sign, needs review", age: days(x.created_at),
          hot: x.category === "Safety hazard", go: function () { if (window.bombaOpen) window.bombaOpen("reports"); else O.open("reports2"); } }); }); } catch (e) {}
    try { var low = window.PUCrew && PUCrew.low ? PUCrew.low() : [];
      if (low.length) list.push({ icon: "package", title: low.length === 1 ? low[0].name + " is low" : low.length + " supplies are low", sub: low.slice(0, 4).map(function (s) { return s.name + " (" + s.qty + ")"; }).join(", ") + (low.length > 4 ? "\u2026" : ""),
        age: Math.max.apply(null, low.map(function (s) { return s.t ? days(s.t) : 0; })), hot: false, go: function () { O.open("supplies"); } }); } catch (e) {}
    try { var bad = (U.LS ? U.LS.get("pu-sync-bad", {}) : {}) || {}, nb = Object.keys(bad).length;
      if (nb) list.push({ icon: "cloud", title: nb === 1 ? "1 change couldn\u2019t upload" : nb + " changes couldn\u2019t upload", sub: "Tries again in 6 hours or when you edit it \u00b7 Menu \u22ee \u2192 Team sync", age: Math.max.apply(null, Object.keys(bad).map(function (k) { return days(bad[k].t); })), hot: false,
        go: function () { close(); var m = $("bMenu"); if (m) m.click(); } }); } catch (e) {}
    list.forEach(function (x) { x.lvl = level(x.age, x.hot); });
    var rank = { red: 0, amber: 1, green: 2 };
    return list.sort(function (x, y) { return rank[x.lvl] - rank[y.lvl] || y.age - x.age; });
  }

  /* bell + panel */
  var css = document.createElement("style");
  css.textContent =
    "#bWait{position:relative}#bWait img{width:26px;height:26px;object-fit:contain;display:block;margin:auto}" +
    "#bWait b{position:absolute;top:-5px;right:-5px;min-width:22px;height:22px;padding:0 6px;border-radius:11px;font:800 12px/22px Manrope,system-ui,sans-serif;color:#fff;text-align:center;box-shadow:0 0 0 2px #fff}" +
    "#bWait b.green{background:#2f7a52}#bWait b.amber{background:#c77d0a}#bWait b.red{background:#c62828}#bWait b[hidden]{display:none}" +
    ".wait{position:fixed;right:10px;left:10px;bottom:calc(var(--dockH,84px) + 10px);max-width:440px;margin:0 auto;border-radius:20px;z-index:8;max-height:calc(100vh - var(--dockH,84px) - 80px - env(safe-area-inset-top,0px));display:flex;flex-direction:column;overflow:hidden}" +
    ".wait[hidden]{display:none}.wait .wh{display:flex;align-items:center;gap:8px;padding:12px 14px 8px}.wait .wh h3{flex:1;margin:0;font-size:19px;font-weight:800}.wait .wh button{width:34px;height:34px;border-radius:50%;border:1px solid var(--line);background:rgba(29,42,32,.06);color:inherit}" +
    ".wait .wl{overflow:auto;padding:0 6px 8px}.wait .wr{display:flex;align-items:center;gap:11px;width:100%;text-align:left;border:0;background:none;color:inherit;padding:10px 8px;border-radius:14px;font:inherit}" +
    ".wait .wr:active{background:rgba(29,42,32,.07)}.wait .wr img{width:30px;height:30px;object-fit:contain;flex:none}.wait .wr .t{flex:1;min-width:0}.wait .wr b{display:block;font-size:15px;font-weight:800;line-height:1.25;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    ".wait .wr small{display:block;font-size:12.5px;color:var(--mut);margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    ".wait .ag{flex:none;font-size:12px;font-weight:800;padding:3px 9px;border-radius:99px}.ag.green{background:#dcf1e4;color:#2f7a52}.ag.amber{background:#fbf0d4;color:#8a5a00}.ag.red{background:#fbe4e4;color:#b42323}" +
    ".wait .wk{display:flex;gap:10px;padding:6px 14px 12px;font-size:11.5px;color:var(--mut);border-top:1px solid var(--line)}.wait .wk i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:4px;vertical-align:0}" +
    ".wait .we{padding:18px 16px 22px;text-align:center;color:var(--mut);font-size:14px}.wait .we img{width:44px;height:44px;display:block;margin:0 auto 8px}";
  document.head.appendChild(css);
  var col = document.querySelector(".top .rcol"); if (!col) return;
  var bell = document.createElement("button"); bell.className = "rbtn glass"; bell.id = "bWait"; bell.setAttribute("aria-label", "Waiting on you");
  bell.innerHTML = '<img alt="" src="icons/3d/bell.png"><b hidden></b>'; col.insertBefore(bell, col.firstChild);
  var panel = document.createElement("div"); panel.className = "wait glass"; panel.id = "waitP"; panel.hidden = true; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "Waiting on you");
  document.body.appendChild(panel);
  var ICON = { memo: "memo", due: "due", tasks: "tasks", envelope: "envelope", package: "package", cloud: "cloud" };

  function badge() { var L = collect(), b = bell.querySelector("b"); b.hidden = !L.length; b.textContent = L.length > 99 ? "99+" : L.length; b.className = L.length ? L[0].lvl : "";
    bell.setAttribute("aria-label", L.length ? "Waiting on you: " + L.length + (L[0].lvl === "red" ? ", some for a week or more" : "") : "Waiting on you: nothing"); return L; }
  function draw() { var L = badge();
    panel.innerHTML = '<div class="wh"><h3>Waiting on you</h3><button id="waitX" aria-label="Close">\u2715</button></div><div class="wl" id="waitL"></div>' +
      '<div class="wk"><span><i style="background:#2f7a52"></i>new</span><span><i style="background:#c77d0a"></i>3+ days</span><span><i style="background:#c62828"></i>a week+ or safety</span></div>';
    $("waitX").onclick = close; var box = $("waitL");
    if (!L.length) { box.innerHTML = '<div class="we"><img alt="" src="icons/3d/done.png">All clear. Nothing is waiting on you.</div>'; return; }
    L.forEach(function (x) { var r = document.createElement("button"); r.className = "wr";
      r.innerHTML = '<img alt="" src="icons/3d/' + (ICON[x.icon] || "memo") + '.png"><span class="t"><b>' + esc(x.title) + "</b><small>" + esc(x.sub) + '</small></span><span class="ag ' + x.lvl + '">' + ageTxt(x.age) + "</span>";
      r.onclick = function () { close(); x.go(); }; box.appendChild(r); }); }
  function open() { if (window.PUTeam && PUTeam.loadReps) PUTeam.loadReps().then(function () { if (!panel.hidden) draw(); }, function () {}); draw(); panel.hidden = false; bell.setAttribute("aria-expanded", "true"); }
  function close() { panel.hidden = true; bell.setAttribute("aria-expanded", "false"); }
  bell.onclick = function (e) { e.stopPropagation(); if (panel.hidden) open(); else close(); };
  document.addEventListener("click", function (e) { if (!panel.hidden && !panel.contains(e.target) && e.target !== bell) close(); });
  /* keep the number fresh: after Work badges refresh (sync, edits), and once a minute */
  var oldRB = O.refreshBadges; O.refreshBadges = function () { try { if (oldRB) oldRB(); } finally { try { badge(); } catch (e) {} } };
  (A.ready || Promise.resolve()).then(function () { setTimeout(badge, 1500); setInterval(badge, 60000); });
  window.PUWaiting = { collect: collect, openReports: openReports, open: open, refresh: badge, days: days, level: level, ageTxt: ageTxt };
})();
