/* Park Universe v2.40.0: crew mode. A simple full-screen home for the crew: Check in, Today's jobs, Report a problem, Done.
 *  - Turned on per phone: Work > Crew mode, or open the app with #crew on the link. "Full app" at the bottom turns it off.
 *  - Check in / out writes the same "checkin" records as the automatic check-ins, so time sheets work as before
 *    (overlapping visits are already merged there).
 *  - Today's jobs = open tasks due today or earlier (or with no date) that are yours or nobody's.
 *    A round (task props.stops = [park names]) shows a tick per stop, kept in props.stopsDone = { park: time }.
 * Needs: window.PU, PUAssets, PUOps; uses PUSync. */
(function () {
  "use strict";
  var A = window.PUAssets, PU = window.PU, O = window.PUOps; if (!A || !PU || !O || !O.ui) return;
  var U = O.util, LS = U.LS, esc = U.esc, DAY = 864e5, KEY = "pu-crew-mode", el = null, stack = [];
  function $(id) { return document.getElementById(id); }
  function same(a, b) { return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase(); }
  function me() { return String(U.who() || "").trim(); }
  function isOpen(t) { return !t.deleted && (t.cond || "Open") !== "Done"; }
  function dayOf(t) { return U.ymd(t); }
  function mine(t) { var a = (t.props || {}).assignee; return !String(a || "").trim() || same(a, me()); }
  function jobs() { var today = U.ymd(), rank = { Safety: 0, High: 1 };
    var list = U.recs("task").filter(function (t) { var p = t.props || {}; return isOpen(t) && mine(t) && (!p.due || p.due <= today); });
    list = U.nearSort(list, function (t) { return t.park; });
    return list.map(function (t, i) { return [t, i]; }).sort(function (x, y) { var a = x[0].props || {}, b = y[0].props || {}, ra = rank[a.pri] == null ? 2 : rank[a.pri], rb = rank[b.pri] == null ? 2 : rank[b.pri];
      return ra - rb || String(a.due || "9").localeCompare(String(b.due || "9")) || x[1] - y[1]; }).map(function (x) { return x[0]; }); }
  function doneToday() { var today = U.ymd(); return U.recs("task").filter(function (t) { var p = t.props || {}; return !isOpen(t) && p.doneAt && dayOf(p.doneAt) === today && same(p.doneBy, me()); }); }
  function visit() { var best = null; U.recs("checkin").forEach(function (v) { var p = v.props || {}; if (v.deleted || p.outAt || !same(p.who, me()) || dayOf(p.inAt) !== U.ymd()) return; if (!best || p.inAt > best.props.inAt) best = v; }); return best; }
  function near(max) { var m = A.me && A.me(); if (!m) return ""; var b = "", d0 = max || 400; PU.PL.forEach(function (p) { if (!p.ll) return; var d = A.meters([m.lng, m.lat], p.ll); if (d < d0) { d0 = d; b = p.n; } }); return b; }
  function viewOnly() { return U.ro(); }

  function draw() { if (!el) return; var s = stack[stack.length - 1] || home; el.scrollTop = 0; el.innerHTML = ""; s(); if (window.PUIcons && PUIcons.scan) try { PUIcons.scan(el); } catch (e) {} }
  function go(fn) { stack.push(fn); draw(); }
  function back() { stack.pop(); draw(); }
  function head(title, sub) { var h = document.createElement("div"); h.className = "cm-head"; h.innerHTML = (stack.length ? '<button class="cm-back" aria-label="Back">‹ Back</button>' : "") + "<h1></h1><p></p>";
    h.querySelector("h1").textContent = title; h.querySelector("p").textContent = sub || ""; if (stack.length) h.querySelector(".cm-back").onclick = back; el.appendChild(h); }
  function big(icon, title, sub, cls, fn) { var b = document.createElement("button"); b.className = "cm-big " + (cls || ""); b.innerHTML = "<i>" + icon + "</i><span><b></b><small></small></span>"; b.querySelector("b").textContent = title; b.querySelector("small").textContent = sub || ""; b.onclick = fn; el.appendChild(b); return b; }
  function para(t, cls) { var p = document.createElement("p"); p.className = "cm-p " + (cls || ""); p.textContent = t; el.appendChild(p); return p; }

  function home() {
    var v = visit(), j = jobs(), d = doneToday(), late = j.filter(function (t) { return (t.props || {}).due && t.props.due < U.ymd(); }).length, w = me();
    head(w ? "Hi " + w.split(" ")[0] : "Park crew", new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }));
    if (viewOnly()) para("This account can only look. Ask your lead to change it to Editor (Team sync, People) so you can check in and finish jobs.", "warn");
    if (v) big("👋", "Check out", "At " + v.park + " since " + U.niceTime(v.props.inAt), "in", function () { checkOut(v); });
    else big("📍", "Check in", near() ? "You're at " + near() : "Pick the park you're at", "", function () { go(pickPark); });
    big("📋", "Today's jobs", j.length ? U.plural(j.length, "job") + (late ? " · " + late + " late" : "") : "Nothing waiting", late ? "late" : "", function () { go(jobList); });
    big("⚠️", "Report a problem", "Broken, dirty or unsafe", "", function () { var p = (v && v.park) || near(); location.href = "apps/field-reports.html#new=" + encodeURIComponent(p ? (O.frName ? O.frName(p) : p) : "Other"); });
    big("✅", "Done", d.length ? U.plural(d.length, "job") + " finished today" : "Log work you finished", "", function () { go(doneScreen); });
    var f = document.createElement("button"); f.className = "cm-link"; f.textContent = "Open the full app"; f.onclick = function () { off(); }; el.appendChild(f);
  }

  function pickPark() { head("Check in", "Where are you?");
    if (viewOnly()) { para("This account can only look.", "warn"); return; }
    if (A.locateMe && !(A.me && A.me())) { var g = big("🛰️", "Use my location", "Puts the closest park first", "sm", function () { try { A.locateMe(); } catch (e) {} setTimeout(function () { if (el && stack[stack.length - 1] === pickPark) draw(); }, 3500); }); g.id = "cmLoc"; }
    var s = document.createElement("input"); s.className = "cm-in"; s.placeholder = "Search parks"; s.setAttribute("aria-label", "Search parks"); el.appendChild(s);
    var box = document.createElement("div"); el.appendChild(box);
    var names = U.nearSort(PU.PL.map(function (p) { return { n: p.n }; }).sort(function (a, b) { return a.n.localeCompare(b.n); }), function (x) { return x.n; });
    var fill = function () { box.innerHTML = ""; var q = s.value.trim().toLowerCase(); names.filter(function (x) { return x.n.toLowerCase().indexOf(q) >= 0; }).forEach(function (x) { var b = document.createElement("button"); b.className = "cm-row"; b.textContent = x.n; b.onclick = function () { checkIn(x.n); }; box.appendChild(b); }); };
    s.oninput = fill; fill(); }
  function checkIn(park) { var w = me() || U.needWho(); if (!w || viewOnly()) return; var now = Date.now(), pl = PU.PL.filter(function (p) { return p.n === park; })[0], m = A.me && A.me(), ll = m && pl && pl.ll && A.meters([m.lng, m.lat], pl.ll) < 600 ? [m.lng, m.lat] : pl && pl.ll;
    A.save({ id: "ci-" + now.toString(36) + Math.random().toString(36).slice(2, 6), type: "checkin", created: now, photoCount: 0, park: park, label: (w + " at " + park).slice(0, 80), notes: "", cond: "", lng: ll ? +(+ll[0]).toFixed(6) : null, lat: ll ? +(+ll[1]).toFixed(6) : null,
      props: { who: w, inAt: now, outAt: null, note: "", auto: false, source: "crew" } }).then(function () { PU.toast("Checked in at " + park + "."); stack = []; draw(); }, function () { PU.toast("Couldn't save. Try again."); }); }
  function checkOut(v) { if (viewOnly()) return; var r = A.byId(v.id); if (!r) return; r.props = Object.assign({}, r.props, { outAt: Date.now() }); A.save(r).then(function () { PU.toast("Checked out of " + r.park + "."); draw(); }, function () { PU.toast("Couldn't save. Try again."); }); }

  function jobSub(t) { var p = t.props || {}, b = []; if (p.stops && p.stops.length) b.push(Object.keys(p.stopsDone || {}).length + " of " + U.plural(p.stops.length, "stop")); else if (t.park) b.push(t.park);
    if (p.pri === "Safety") b.push("Safety"); if (p.due) b.push(p.due < U.ymd() ? "was due " + U.niceDay(p.due) : p.due === U.ymd() ? "due today" : "due " + U.niceDay(p.due)); return b.join(" · "); }
  function jobList() { var j = jobs(); head("Today's jobs", j.length ? U.plural(j.length, "job") : ""); if (!j.length) { para("Nothing waiting. Nice work."); return; }
    j.forEach(function (t) { var p = t.props || {}; big(p.stops && p.stops.length ? "🗺️" : "🔧", t.label || "Job", jobSub(t), "sm" + (p.pri === "Safety" || (p.due && p.due < U.ymd()) ? " late" : ""), function () { go(job(t.id)); }); }); }
  function job(id) { return function () { var t = A.byId(id); if (!t) { stack.pop(); return draw(); } var p = t.props = t.props || {};
    head(t.label || "Job", jobSub(t)); if (t.notes) para(t.notes);
    if (p.stops && p.stops.length) { var dn = p.stopsDone || {};
      p.stops.forEach(function (n) { var b = document.createElement("button"); b.className = "cm-row tick" + (dn[n] ? " on" : ""); b.setAttribute("aria-pressed", !!dn[n]); b.innerHTML = "<i>" + (dn[n] ? "✓" : "") + "</i><span></span>"; b.querySelector("span").textContent = n; b.disabled = viewOnly() || !isOpen(t);
        b.onclick = function () { var c = Object.assign({}, p.stopsDone || {}); if (c[n]) delete c[n]; else c[n] = Date.now(); p.stopsDone = c; A.save(t).then(function () { var y = el.scrollTop; draw(); el.scrollTop = y; }); }; el.appendChild(b); }); }
    else { var pl = PU.PL.filter(function (x) { return x.n === t.park; })[0]; if (pl && pl.ll) big("🧭", "Directions", t.park, "sm", function () { location.href = "https://www.google.com/maps/dir/?api=1&destination=" + pl.ll[1].toFixed(6) + "," + pl.ll[0].toFixed(6); }); }
    if (viewOnly()) return;
    if (!isOpen(t)) { para("Finished" + (p.doneAt ? " at " + U.niceTime(p.doneAt) : "") + "."); big("↩️", "Not finished after all", "Puts it back on the list", "sm", function () { t.cond = "Open"; delete p.doneAt; delete p.doneBy; A.save(t).then(draw); }); return; }
    big("📷", "Take a photo", t.photoCount ? U.plural(t.photoCount, "photo") + " so far" : "Before or after", "sm", function () { A.pickPhoto(true, function (f) { A.addPhoto(t, f).then(function () { PU.toast("Photo saved."); draw(); }, function () { PU.toast("Couldn't read that photo."); }); }); });
    big("✅", "Done", "Mark this job finished", "go", function () { var left = (p.stops || []).filter(function (n) { return !(p.stopsDone || {})[n]; }).length;
      if (left && !confirm(U.plural(left, "stop") + " not ticked. Finish the job anyway?")) return; finish(t).then(function () { PU.toast("Done: " + (t.label || "job") + "."); stack.pop(); draw(); }); }); }; }
  function finish(t) { t.cond = "Done"; t.props.doneAt = Date.now(); t.props.doneBy = me() || U.needWho(); return A.save(t).then(function () { if (O.refreshBadges) O.refreshBadges(); }); }

  function doneScreen() { var d = doneToday(), v = visit(); head("Done", d.length ? U.plural(d.length, "job") + " finished today" : "What did you finish?");
    if (!viewOnly()) { var i = document.createElement("input"); i.className = "cm-in"; i.maxLength = 80; i.placeholder = "e.g. Emptied trash, fixed gate"; i.setAttribute("aria-label", "What did you finish?"); el.appendChild(i);
      var s = document.createElement("select"); s.className = "cm-in"; s.setAttribute("aria-label", "Park"); s.innerHTML = '<option value="">No park</option>' + PU.PL.map(function (p) { return p.n; }).sort().map(function (n) { return "<option>" + esc(n) + "</option>"; }).join(""); s.value = (v && v.park) || near() || ""; el.appendChild(s);
      big("✅", "Save it as done", "", "go", function () { var ti = i.value.trim(); if (!ti) { PU.toast("Say what you finished."); i.focus(); return; }
        O.newTask({ title: ti, park: s.value, assignee: me(), src: "crew" }).then(finish).then(function () { PU.toast("Saved."); draw(); }, function () {}); }); }
    d.sort(function (a, b) { return b.props.doneAt - a.props.doneAt; }).forEach(function (t) { var b = document.createElement("button"); b.className = "cm-row"; b.textContent = "✓ " + (t.label || "Job") + (t.park ? " · " + t.park : "") + " · " + U.niceTime(t.props.doneAt); b.onclick = function () { go(job(t.id)); }; el.appendChild(b); }); }

  var css = "#crewMode{position:fixed;inset:0;z-index:12;overflow:auto;background:#F2F0E5;color:#1b2a1f;padding:calc(18px + env(safe-area-inset-top,0px)) 16px calc(24px + env(safe-area-inset-bottom,0px))}.gated #crewMode{display:none}#crewMode>*{max-width:560px;margin-left:auto;margin-right:auto}" +
    ".cm-head{margin-bottom:14px}.cm-head h1{font-size:30px;margin:4px 0 2px;line-height:1.15}.cm-head p{margin:0;font-size:17px;color:#4d5c51}.cm-back{border:0;background:#dfe5d8;color:#1b2a1f;border-radius:12px;font:inherit;font-size:17px;font-weight:700;padding:11px 16px;margin-bottom:8px}" +
    ".cm-big{display:flex;align-items:center;gap:16px;width:100%;text-align:left;min-height:104px;padding:16px 18px;margin-top:12px;margin-bottom:0;border:1px solid #d5dccd;border-radius:22px;background:#fff;color:#1b2a1f;font:inherit}.cm-big:active{background:#eaf0e4}" +
    ".cm-big i{font-style:normal;font-size:40px;width:48px;text-align:center;flex:none}.cm-big i img{width:46px;height:46px}.cm-big span{min-width:0}.cm-big b{display:block;font-size:23px;line-height:1.2}.cm-big small{display:block;font-size:16px;color:#4d5c51;margin-top:3px}" +
    ".cm-big.sm{min-height:76px}.cm-big.sm b{font-size:19px}.cm-big.sm i{font-size:30px}.cm-big.sm i img{width:34px;height:34px}.cm-big.in,.cm-big.go{background:#2f5d3a;border-color:#2f5d3a;color:#fff}.cm-big.in small,.cm-big.go small{color:#dcebdf}.cm-big.late{border-color:#c2410c;border-width:2px}.cm-big.late small{color:#9a3412;font-weight:700}" +
    ".cm-row{display:flex;align-items:center;gap:12px;width:100%;min-height:56px;text-align:left;padding:12px 14px;margin-top:8px;border:1px solid #d5dccd;border-radius:14px;background:#fff;color:#1b2a1f;font:inherit;font-size:18px}.cm-row.tick i{flex:none;width:32px;height:32px;border:2px solid #8a998d;border-radius:9px;display:grid;place-items:center;font-style:normal;font-weight:800;color:#fff}.cm-row.tick.on i{background:#2f5d3a;border-color:#2f5d3a}.cm-row.tick.on span{color:#4d5c51}" +
    ".cm-in{display:block;width:100%;box-sizing:border-box;font:inherit;font-size:18px;padding:14px;margin-top:10px;border:1px solid #b9c4b3;border-radius:14px;background:#fff;color:#1b2a1f}.cm-p{font-size:17px;line-height:1.4;white-space:pre-wrap}.cm-p.warn{background:#fff3d6;border-radius:14px;padding:12px 14px}.cm-link{display:block;border:0;background:none;color:#2f5d3a;font:inherit;font-size:16px;font-weight:700;text-decoration:underline;padding:14px;margin-top:18px}";
  function on(save) { if (save !== false) LS.set(KEY, true); if (el) { stack = []; return draw(); } if (PU.closeAll) PU.closeAll(); if (O.close) O.close();
    if (!$("crewCss")) { var st = document.createElement("style"); st.id = "crewCss"; st.textContent = css; document.head.appendChild(st); }
    el = document.createElement("div"); el.id = "crewMode"; el.setAttribute("role", "main"); document.body.appendChild(el); stack = []; draw(); }
  function off() { LS.set(KEY, false); if (el) el.remove(); el = null; stack = []; }
  function busy() { var a = document.activeElement; return !!(a && el && el.contains(a) && /INPUT|SELECT/.test(a.tagName)); }
  /* keep it fresh as the team's changes arrive, but never while someone is typing or part way down a list */
  function fresh() { if (el && !stack.length && !busy()) draw(); }
  O.addTile({ id: "crewmode", icon: "👷", title: "Crew mode", at: 0, sub: function () { return "Four big buttons for the crew"; }, open: function () { on(); } });
  function hash() { if (location.hash === "#crew") { try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {} on(); } }
  window.addEventListener("hashchange", hash);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) fresh(); });
  if (window.PUSync && PUSync.onStatus) PUSync.onStatus(function () { fresh(); });
  setInterval(fresh, 60000);
  (A.ready || Promise.resolve()).then(function () { if (location.hash === "#crew") hash(); else if (LS.get(KEY, false)) on(false); });
  window.PUCrewMode = { on: on, off: off, jobs: jobs, visit: visit };
})();
