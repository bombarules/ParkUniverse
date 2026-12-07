/* Park Universe: crew check-in
 * Each crew member checks in at a park when they start there and checks out when they leave (or moves to the next park,
 * which does both). Everyone on the team sees who is checked in where right now, today's visits and the hours per person
 * for this week and last, with a printable timesheet.
 *
 * A check-in is a work record (type "checkin") so it syncs like tasks: props = { who, inAt, outAt, note, outBy }.
 * Location is read once, when someone checks in, to suggest the nearest park. Nobody is tracked after that.
 *
 * Needs: window.PU, window.PUAssets, window.PUOps.
 */
(function () {
  "use strict";
  var A = window.PUAssets, PU = window.PU, O = window.PUOps;
  if (!A || !PU || !O || !O.ui) return;
  var U = O.util, UI = O.ui, $ = function (id) { return document.getElementById(id); }, esc = U.esc, plural = U.plural, LS = U.LS;
  var HOUR = 3600000, DAY = 86400000, LONG = 14 * HOUR;   /* open longer than this = probably forgot to check out */

  function all() { return U.recs("checkin").filter(function (r) { return r.props && r.props.inAt; }); }
  function open() { return all().filter(function (r) { return !r.props.outAt; }).sort(function (a, b) { return b.props.inAt - a.props.inAt; }); }
  function mine() { var w = U.who(); return w ? open().filter(function (r) { return r.props.who === w; })[0] || null : null; }
  function dur(ms) { ms = Math.max(0, ms); var h = Math.floor(ms / HOUR), m = Math.round((ms % HOUR) / 60000); if (m === 60) { h++; m = 0; } return h ? h + "h " + (m < 10 ? "0" : "") + m + "m" : m + "m"; }
  function hrs(ms) { return (Math.round(ms / HOUR * 10) / 10).toFixed(1); }
  function canEdit() { return !U.ro(); }
  function isAdmin() { return window.PUSync && PUSync.role && PUSync.role() === "admin"; }
  function km(a, b) { var R = 6371, t = Math.PI / 180, dLat = (b[1] - a[1]) * t, dLng = (b[0] - a[0]) * t, x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a[1] * t) * Math.cos(b[1] * t) * Math.sin(dLng / 2) * Math.sin(dLng / 2); return 2 * R * Math.asin(Math.sqrt(x)); }
  function nearest(ll) { var best = null, bd = 1e9; (PU.PL || []).forEach(function (p) { if (!p.ll) return; var d = km(ll, p.ll); if (d < bd) { bd = d; best = p; } }); return best ? { n: best.n, km: bd } : null; }
  function parkLL(name) { var p = (PU.PL || []).filter(function (x) { return x.n === name; })[0]; return p ? p.ll : null; }
  function weekStart(d) { d = new Date(d); d.setHours(0, 0, 0, 0); var wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return d.getTime(); }   /* Monday */
  function spent(r, from, to) { var a = Math.max(r.props.inAt, from), b = Math.min(r.props.outAt || Date.now(), to); return Math.max(0, b - a); }

  function checkIn(park, note, ll) {
    var w = U.needWho(); if (!w) return Promise.reject(new Error("no name"));
    var now = Date.now(), cur = mine(), q = Promise.resolve();
    if (cur) q = q.then(function () { return closeOne(cur, now, w); });
    var rec = { id: "ci-" + now.toString(36) + Math.random().toString(36).slice(2, 6), type: "checkin", created: now, photoCount: 0, park: park || "",
      label: (w + " at " + (park || "work")).slice(0, 80), notes: note || "", cond: "", lng: ll ? +ll[0].toFixed(6) : null, lat: ll ? +ll[1].toFixed(6) : null,
      props: { who: w, inAt: now, outAt: null, note: note || "" } };
    LS.set("pu-ci-last", park || "");
    return q.then(function () { return A.save(rec); }).then(function () { O.refreshBadges(); return rec; });
  }
  function closeOne(r, at, by) { var cur = A.byId(r.id) || r; cur.props = Object.assign({}, cur.props, { outAt: at || Date.now(), outBy: by || U.who() || "" }); return A.save(cur); }

  /* ---------- screens ---------- */
  function screenHome() {
    UI.title("Crew check-in");
    UI.action("\ud83d\udcdd Reports", function () { location.href = "apps/field-reports.html#crew"; });
    var b = UI.body(), me = mine(), now = Date.now(), here = open(), w = U.who();
    var dayStart = new Date(); dayStart.setHours(0, 0, 0, 0); dayStart = dayStart.getTime();
    var today = all().filter(function (r) { return r.props.inAt >= dayStart || (r.props.outAt || now) >= dayStart; }).sort(function (a, b) { return b.props.inAt - a.props.inAt; });
    var html = '<div class="ci-me" id="ciMe"></div>';
    html += '<h4 class="ci-h">Checked in now</h4><div id="ciNow"></div>';
    html += '<h4 class="ci-h">Today</h4><div id="ciToday"></div>';
    html += '<div class="as-act" style="margin-top:12px"><button id="ciWeek">📅 Hours this week</button></div>';
    html += '<p class="src">Your location is read once when you check in, only to suggest the nearest park. Nobody is tracked after that.</p>';
    b.innerHTML = html;
    /* me */
    var box = $("ciMe");
    if (me) {
      box.innerHTML = '<b></b><small></small><div class="as-act"><button class="p" id="ciOut">Check out</button><button id="ciMove">Move to another park</button></div>';
      box.querySelector("b").textContent = "You’re checked in at " + (me.park || "work");
      box.querySelector("small").textContent = "Since " + U.niceTime(me.props.inAt) + " · " + dur(now - me.props.inAt) + (me.props.note ? " · " + me.props.note : "");
      $("ciOut").onclick = function () { closeOne(me, Date.now(), w).then(function () { PU.toast("Checked out · " + dur(Date.now() - me.props.inAt) + " at " + (me.park || "work") + ".", 2600); O.refreshBadges(); UI.redraw(); }); };
      $("ciMove").onclick = function () { UI.push(screenCheckIn); };
    } else if (canEdit()) {
      box.innerHTML = '<b></b><small></small><div class="as-act"><button class="p" id="ciIn">Check in</button></div>';
      box.querySelector("b").textContent = w ? "Hi " + w + ", you’re not checked in" : "You’re not checked in";
      box.querySelector("small").textContent = "Check in when you start at a park, and out when you leave.";
      $("ciIn").onclick = function () { UI.push(screenCheckIn); };
    } else box.innerHTML = "<small>View only: ask an admin for editor access to check in.</small>";
    /* now */
    var nb = $("ciNow");
    if (!here.length) nb.innerHTML = '<div class="empty">Nobody is checked in.</div>';
    here.forEach(function (r) {
      var el = document.createElement("div"); el.className = "ci-row"; var late = now - r.props.inAt > LONG;
      el.innerHTML = "<span><b></b><small></small></span>";
      el.querySelector("b").textContent = r.props.who + (r.props.who === w ? " (you)" : "");
      el.querySelector("small").textContent = (r.park || "work") + " · since " + U.niceStamp(r.props.inAt) + " · " + dur(now - r.props.inAt) + (late ? " · forgot to check out?" : "") + (r.props.note ? " · " + r.props.note : "");
      if (late) el.classList.add("late");
      var ll = parkLL(r.park) || (r.lng != null ? [r.lng, r.lat] : null);
      if (ll) { var go = document.createElement("button"); go.textContent = "Map"; go.onclick = function () { try { UI.close(); PU.map().flyTo({ center: ll, zoom: 16.5 }); } catch (e) {} }; el.appendChild(go); }
      if (r.props.who !== w && canEdit() && (isAdmin() || late)) {
        var out = document.createElement("button"); out.textContent = "Check out"; out.onclick = function () {
          if (out.dataset.sure !== "1") { out.dataset.sure = "1"; out.textContent = late ? "End at last activity?" : "Tap again"; return; }
          var end = late ? Math.min(Date.now(), r.props.inAt + 8 * HOUR) : Date.now();   /* a forgotten one is closed at 8 hours, not 20 */
          closeOne(r, end, w).then(function () { PU.toast(r.props.who + " checked out" + (late ? " (closed at 8 hours)" : "") + ".", 2600); O.refreshBadges(); UI.redraw(); });
        }; el.appendChild(out);
      }
      nb.appendChild(el);
    });
    /* today */
    var tb = $("ciToday"), done = today.filter(function (r) { return r.props.outAt; });
    if (!done.length) tb.innerHTML = '<div class="empty">No finished visits today yet.</div>';
    var per = {};
    done.forEach(function (r) {
      per[r.props.who] = (per[r.props.who] || 0) + spent(r, dayStart, dayStart + DAY);
      var el = document.createElement("div"); el.className = "ci-row"; el.innerHTML = "<span><b></b><small></small></span>";
      el.querySelector("b").textContent = r.props.who + " · " + (r.park || "work");
      el.querySelector("small").textContent = U.niceTime(r.props.inAt) + " – " + U.niceTime(r.props.outAt) + " · " + dur(r.props.outAt - r.props.inAt) + (r.props.note ? " · " + r.props.note : "") + (r.props.outBy && r.props.outBy !== r.props.who ? " · checked out by " + r.props.outBy : "");
      tb.appendChild(el);
    });
    here.forEach(function (r) { per[r.props.who] = (per[r.props.who] || 0) + spent(r, dayStart, dayStart + DAY); });
    var names = Object.keys(per).sort();
    if (names.length) { var t = document.createElement("p"); t.className = "src"; t.textContent = "Hours today: " + names.map(function (n) { return n + " " + hrs(per[n]); }).join(" · "); tb.appendChild(t); }
    $("ciWeek").onclick = function () { UI.push(screenWeek); };
  }

  function screenCheckIn() {
    var me = mine();
    UI.title(me ? "Move to another park" : "Check in");
    var b = UI.body(), parks = (PU.PL || []).map(function (p) { return p.n; }).sort(), last = LS.get("pu-ci-last", ""), ll = null;
    b.innerHTML = '<div class="as-f"><label for="ciPark">Park</label><select id="ciPark"><option value="">Other / not at a park</option>' + parks.map(function (n) { return "<option>" + esc(n) + "</option>"; }).join("") + "</select></div>" +
      '<p class="src" id="ciGps">Finding the nearest park…</p>' +
      '<div class="as-f"><label for="ciNote">What you’re doing (optional)</label><input id="ciNote" maxlength="80" placeholder="Mowing, pool plant, irrigation…"></div>' +
      '<div class="as-act"><button class="p" id="ciGo">' + (me ? "Check out and in here" : "Check in") + "</button></div>" +
      (me ? '<p class="src">This checks you out of ' + esc(me.park || "work") + " and in here in one step.</p>" : "");
    if (last && parks.indexOf(last) >= 0) $("ciPark").value = last;
    function useFix(m) { if (!m || ll) return; ll = [m.lng, m.lat]; var n = nearest(ll); if (n && n.km < 0.8) { $("ciPark").value = n.n; $("ciGps").textContent = "Nearest park: " + n.n + " (" + Math.round(n.km * 1000) + " m away)."; } else $("ciGps").textContent = n ? "You’re " + n.km.toFixed(1) + " km from the nearest park (" + n.n + "). Pick one, or leave Other." : "Pick the park."; }
    var fix = A.me && A.me();
    if (fix && Date.now() - (fix.t || 0) < 5 * 60000) useFix(fix);
    else if (navigator.geolocation) navigator.geolocation.getCurrentPosition(function (p) { useFix({ lng: p.coords.longitude, lat: p.coords.latitude }); }, function () { if (!ll) $("ciGps").textContent = "Couldn’t get your location. Pick the park."; }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 120000 });
    else $("ciGps").textContent = "Pick the park.";
    $("ciGo").onclick = function () {
      var park = $("ciPark").value, note = $("ciNote").value.trim();
      $("ciGo").disabled = true;
      checkIn(park, note, ll).then(function () { PU.toast("Checked in at " + (park || "work") + ".", 2200); O.open("checkin"); }, function () { $("ciGo").disabled = false; });
    };
  }

  function screenWeek() {
    UI.title("Hours by week");
    var b = UI.body(), w0 = weekStart(Date.now()), weeks = [[w0, "This week"], [w0 - 7 * DAY, "Last week"]];
    b.innerHTML = '<div id="ciWk"></div><div class="as-act" style="margin-top:12px"><button id="ciPrint">🖨 Printable timesheet</button></div><p class="src">Weeks run Monday to Sunday. Someone still checked in counts up to now.</p>';
    var box = $("ciWk");
    weeks.forEach(function (wk) {
      var from = wk[0], to = from + 7 * DAY, per = {};
      all().forEach(function (r) { var ms = spent(r, from, to); if (ms) { var p = per[r.props.who] || (per[r.props.who] = { ms: 0, parks: {}, visits: 0 }); p.ms += ms; p.visits++; p.parks[r.park || "Other"] = 1; } });
      var h = document.createElement("h4"); h.className = "ci-h"; h.textContent = wk[1] + " · from " + new Date(from).toLocaleDateString(undefined, { month: "short", day: "numeric" }); box.appendChild(h);
      var names = Object.keys(per).sort();
      if (!names.length) { var e = document.createElement("div"); e.className = "empty"; e.textContent = "No check-ins."; box.appendChild(e); }
      names.forEach(function (n) { var p = per[n], el = document.createElement("div"); el.className = "ci-row"; el.innerHTML = "<span><b></b><small></small></span><em></em>";
        el.querySelector("b").textContent = n; el.querySelector("small").textContent = plural(p.visits, "visit") + " · " + plural(Object.keys(p.parks).length, "park"); el.querySelector("em").textContent = hrs(p.ms) + " h"; box.appendChild(el); });
    });
    $("ciPrint").onclick = function () { printSheet(w0); };
  }
  function printSheet(from) {
    var to = from + 7 * DAY, rows = all().filter(function (r) { return spent(r, from, to); }).sort(function (a, b) { return a.props.who === b.props.who ? a.props.inAt - b.props.inAt : a.props.who < b.props.who ? -1 : 1; });
    var per = {}, body = rows.map(function (r) { var ms = spent(r, from, to); per[r.props.who] = (per[r.props.who] || 0) + ms;
      return "<tr><td>" + esc(r.props.who) + "</td><td>" + esc(new Date(r.props.inAt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })) + "</td><td>" + esc(r.park || "Other") + "</td><td>" + esc(U.niceTime(r.props.inAt)) + "</td><td>" + (r.props.outAt ? esc(U.niceTime(r.props.outAt)) : "still in") + '</td><td class="r">' + hrs(ms) + "</td><td>" + esc(r.props.note || "") + "</td></tr>"; }).join("");
    var tot = Object.keys(per).sort().map(function (n) { return "<tr><td><b>" + esc(n) + '</b></td><td colspan="4">Total</td><td class="r"><b>' + hrs(per[n]) + "</b></td><td></td></tr>"; }).join("");
    O.util.printView("Crew timesheet", '<div class="page" style="background:#fff;color:#111;padding:28px;max-width:8.5in;margin:14px auto;font:13px/1.4 system-ui,sans-serif"><h2 style="margin:0 0 4px">Crew timesheet</h2><p style="margin:0 0 12px;color:#555">Week of ' + esc(new Date(from).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })) + " (Mon–Sun), from Park Universe check-ins</p>" +
      '<table style="width:100%;border-collapse:collapse" border="1" cellpadding="5"><thead><tr><th>Name</th><th>Day</th><th>Park</th><th>In</th><th>Out</th><th>Hours</th><th>Note</th></tr></thead><tbody>' + (body || '<tr><td colspan="7">No check-ins this week.</td></tr>') + tot + "</tbody></table></div>");
  }

  O.addTile({ id: "checkin", icon: "🙋", title: "Crew check-in", show: function () { return false; },   /* opened from Reports, not the Work hub */ on: function () { return !!mine(); },
    sub: function () { var n = open().length, me = mine(); return me ? "You’re at " + (me.park || "work") + " · " + n + " in" : n ? plural(n, "person", "people") + " checked in" : "Check in at a park"; },
    badge: function () { return open().length; },
    open: function (openFn) { openFn(screenHome); } });

  var css = document.createElement("style");
  css.textContent = ".ci-me{border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin:4px 0 8px;background:rgba(34,197,94,.08)}.ci-me b{display:block;font-size:16px}.ci-me small{display:block;color:var(--mut);margin:2px 0 8px}" +
    ".ci-h{margin:16px 0 6px;font-size:14px;color:var(--mut)}.ci-row{display:flex;align-items:center;gap:8px;padding:9px 0;border-bottom:1px solid var(--line)}.ci-row span{flex:1;min-width:0}.ci-row b{display:block;font-size:15px}" +
    ".ci-row small{display:block;color:var(--mut);font-size:13px}.ci-row.late small{color:#f59e0b}.ci-row button{border:1px solid var(--line);background:rgba(255,255,255,.06);color:inherit;border-radius:10px;padding:8px 10px;font-weight:700;min-height:40px}" +
    ".ci-row em{font-style:normal;font-weight:800;font-variant-numeric:tabular-nums}";
  document.head.appendChild(css);
  try { LS.set("pu-parks-ll", (PU.PL || []).filter(function (p) { return p.ll; }).map(function (p) { return [p.n, p.ll]; })); } catch (e) {}   /* for Reports › Check-in "Nearest" */
  window.PUCheckin = { open: open, all: all };
})();
