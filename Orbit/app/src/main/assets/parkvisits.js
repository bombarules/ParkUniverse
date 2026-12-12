/* Park Universe: Park visits (Work > Park visits)
 *  - Visitor counts come from the QR code on each park sign (report.html): opening it counts one visit per phone per park
 *    every 2 hours (Supabase table pu_visits, written only through the pu_visit_log / pu_visit_party functions).
 *    Residents can add who's with them (adults, kids, dogs) and what brought them.
 *  - Dashboard: parks ranked by visits for a month, change from last month and from the same month last year,
 *    how each park compares with the others, busiest days and times, crew time on site from check-ins.
 *  - Zones: named areas drawn inside a park (map type "zone"). Each zone can have its own sign (report.html?p=Park&z=Zone),
 *    so a big park shows which parts get used.
 *  - Neighborhood: free US Census data (ACS 5-year) for the census tracts within about half a mile of a park:
 *    people, kids, ages, households, owners and renters, who moved in during the last year, and population change.
 *    Fetched on the phone from the Census (api.census.gov, tigerweb.geo.census.gov) and kept for 30 days.
 *
 * Needs: window.PU, window.PUAssets, window.PUOps, window.PUSync (signed in as admin, editor or viewer to read visits).
 */
(function () {
  "use strict";
  var A = window.PUAssets, PU = window.PU, O = window.PUOps;
  if (!A || !PU || !O || !O.ui) return;
  var U = O.util, UI = O.ui, esc = U.esc, plural = U.plural, MIN = 6e4, HOUR = 36e5, DAY = 864e5;
  var SIGN_URL = "https://bombarules.github.io/ParkUniverse/report.html";
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var SLOTS = [["Early", 5, 8, "5–8 AM"], ["Morning", 8, 11, "8–11 AM"], ["Midday", 11, 14, "11 AM–2 PM"], ["Afternoon", 14, 17, "2–5 PM"], ["Evening", 17, 20, "5–8 PM"], ["Night", 20, 29, "8 PM–5 AM"]];

  function $(id) { return document.getElementById(id); }
  function client() { return window.PUSync && PUSync._client ? PUSync._client() : null; }
  function key(n) { return String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
  function pct(a, b) { if (!b) return null; return Math.round((a - b) / b * 100); }
  function chg(p, what) { return p == null ? "" : (p > 0 ? "▲ " + p + "%" : p < 0 ? "▼ " + (-p) + "%" : "same") + " vs " + what; }
  function mStart(y, m) { return new Date(y, m, 1).getTime(); }
  function mName(t) { var d = new Date(t); return MONTHS[d.getMonth()] + " " + d.getFullYear(); }
  function hm(ms) { var m = Math.round(ms / MIN); return m < 60 ? m + "m" : Math.floor(m / 60) + "h " + ("0" + m % 60).slice(-2) + "m"; }
  function css() { if ($("pvCss")) return; var s = document.createElement("style"); s.id = "pvCss";
    s.textContent = ".pv-sum{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:8px 0}.pv-sum div{border:1px solid var(--line);border-radius:12px;padding:9px 11px}" +
      ".pv-sum b{display:block;font-size:22px}.pv-sum small{color:var(--mut);font-size:12.5px}.pv-bars{margin:6px 0 4px}.pv-bar{display:flex;align-items:center;gap:8px;font-size:13px;margin:3px 0}" +
      ".pv-bar span{width:74px;flex:none;color:var(--mut)}.pv-bar i{display:block;height:12px;border-radius:6px;background:var(--acc,#ffb86b);min-width:2px}.pv-bar em{font-style:normal;color:var(--mut);flex:none}" +
      ".pv-mon{display:flex;align-items:flex-end;gap:4px;height:96px;margin:8px 0 2px}.pv-mon div{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%}" +
      ".pv-mon i{display:block;width:100%;border-radius:4px 4px 0 0;background:var(--acc,#ffb86b);min-height:2px}.pv-mon i.cur{background:#9ddbb5}.pv-mon small{font-size:10.5px;color:var(--mut);margin-top:3px}" +
      ".pv-nav{display:flex;align-items:center;justify-content:space-between;margin:2px 0 6px}.pv-nav b{font-size:16px}.pv-nav button{width:40px;height:36px;border-radius:10px;border:1px solid var(--line);background:transparent;color:inherit;font-size:18px}" +
      ".pv-card{border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:8px 0}.pv-card p{margin:4px 0;font-size:14px}.pv-card small{color:var(--mut)}.op-row>.pv-rank{font-weight:800;color:var(--acc,#ffb86b);width:26px;flex:none}";
    document.head.appendChild(s); }
  function head(t) { var h = document.createElement("h4"); h.textContent = t; h.style.cssText = "margin:14px 0 2px;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:var(--mut)"; return h; }
  function note(t) { var p = document.createElement("p"); p.className = "mut"; p.style.cssText = "font-size:13px;margin:4px 0 6px"; p.textContent = t; return p; }
  function bars(list, unit) { var d = document.createElement("div"); d.className = "pv-bars"; var max = Math.max.apply(null, list.map(function (x) { return x[1]; }).concat([1]));
    list.forEach(function (x) { var r = document.createElement("div"); r.className = "pv-bar"; r.innerHTML = "<span></span><i></i><em></em>"; r.querySelector("span").textContent = x[0];
      r.querySelector("i").style.width = Math.round(x[1] / max * 62) + "%"; r.querySelector("em").textContent = x[1] + (unit ? " " + unit : ""); d.appendChild(r); }); return d; }

  /* ---------- visits from the server (kept on the phone for when it's offline) ---------- */
  var ROWS = null, loading = null, lastErr = "";
  try { ROWS = JSON.parse(localStorage.getItem("pu-pv-cache") || "null"); } catch (e) { ROWS = null; }
  function load(force) {
    if (loading) return loading; var c = client();
    if (!c) { lastErr = "signin"; return Promise.resolve(ROWS || []); }
    if (ROWS && !force && ROWS._at && Date.now() - ROWS._at < 5 * MIN) return Promise.resolve(ROWS);
    var since = new Date(new Date().getFullYear() - 1, new Date().getMonth() - 1, 1).toISOString(), out = [], from = 0;
    function page() { return c.from("pu_visits").select("created_at,park,zone,adults,kids,dogs,activity").gte("created_at", since).order("created_at").range(from, from + 999).then(function (r) {
      if (r.error) throw r.error; (r.data || []).forEach(function (x) { out.push([Date.parse(x.created_at), x.park, x.zone || "", x.adults, x.kids, x.dogs, x.activity || ""]); });
      if ((r.data || []).length === 1000 && from < 50000) { from += 1000; return page(); } }); }
    loading = page().then(function () { ROWS = out; ROWS._at = Date.now(); lastErr = "";
      try { localStorage.setItem("pu-pv-cache", JSON.stringify(out)); } catch (e) {} return ROWS; })
      .catch(function (e) { lastErr = String(e && e.message || e); return ROWS || []; })
      .then(function (r) { loading = null; return r; });
    return loading; }
  function rows(a, b, park) { var k = park ? key(park) : null; return (ROWS || []).filter(function (r) { return r[0] >= a && r[0] < b && (!k || key(r[1]) === k); }); }

  /* ---------- crew time from check-ins, overlapping records merged ---------- */
  function crewMs(park, a, b) { var k = key(park).replace(/ (pool|park)$/, ""), now = Date.now();
    var list = A.all().filter(function (x) { var p = x.props || {}; return x.type === "checkin" && !x.deleted && p.inAt >= a && p.inAt < b && key(x.park).replace(/ (pool|park)$/, "") === k; })
      .map(function (x) { var p = x.props; return [p.inAt, Math.max(p.inAt, p.outAt || Math.min(now, p.inAt + 12 * HOUR))]; }).sort(function (x, y) { return x[0] - y[0]; });
    var t = 0, end = 0; list.forEach(function (v) { var s = Math.max(v[0], end); if (v[1] > s) t += v[1] - s; end = Math.max(end, v[1]); }); return t; }

  /* ---------- zones ---------- */
  function zones(park) { var k = key(park); return A.all().filter(function (a) { return a.type === "zone" && !a.deleted && key(a.park) === k; }); }
  function inPoly(pt, poly) { var x = pt[0], y = pt[1], inside = false; for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) { var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside; } return inside; }
  function thingsIn(z) { if (!z.coords || z.coords.length < 3) return []; return A.all().filter(function (a) { return a.id !== z.id && !a.deleted && a.lng != null && a.type !== "zone" && a.type !== "checkin" && inPoly([a.lng, a.lat], z.coords); }); }

  /* ---------- month picker shared by both screens ---------- */
  var cur = (function () { var d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; })();
  function nav(redraw) { var d = document.createElement("div"); d.className = "pv-nav";
    d.innerHTML = '<button type="button" aria-label="Previous month">‹</button><b></b><button type="button" aria-label="Next month">›</button>';
    d.querySelector("b").textContent = mName(mStart(cur.y, cur.m)); var bs = d.querySelectorAll("button"), now = new Date();
    bs[0].onclick = function () { cur.m--; if (cur.m < 0) { cur.m = 11; cur.y--; } redraw(); };
    bs[1].disabled = cur.y === now.getFullYear() && cur.m === now.getMonth();
    bs[1].onclick = function () { if (bs[1].disabled) return; cur.m++; if (cur.m > 11) { cur.m = 0; cur.y++; } redraw(); };
    return d; }
  function span(dy) { var y = cur.y, m = cur.m + (dy || 0); return [mStart(y, m), mStart(y, m + 1)]; }
  function isNow() { var d = new Date(); return cur.y === d.getFullYear() && cur.m === d.getMonth(); }
  /* the month to compare with: the whole month, or while this month is still going, the same days of that month */
  function cmp(dm, dy) { var a = mStart(cur.y + (dy || 0), cur.m + (dm || 0)), z = mStart(cur.y + (dy || 0), cur.m + (dm || 0) + 1);
    if (isNow()) z = Math.min(z, a + (Date.now() - mStart(cur.y, cur.m))); return [a, z]; }
  function cmpWord(dm, dy) { var a = mStart(cur.y + (dy || 0), cur.m + (dm || 0)); return (isNow() ? "same days of " : "") + (dy ? mName(a) : MONTHS[new Date(a).getMonth()]); }

  function places() { return PU.PL.map(function (p) { return p.n; }); }
  function standing(park) { var r = span(0), counts = {}; rows(r[0], r[1]).forEach(function (x) { var k = key(x[1]); counts[k] = (counts[k] || 0) + 1; });
    var list = Object.keys(counts).map(function (k) { return [k, counts[k]]; }).sort(function (a, b) { return b[1] - a[1]; }), k = key(park), i = -1;
    list.forEach(function (x, j) { if (x[0] === k) i = j; }); var avg = list.length ? list.reduce(function (t, x) { return t + x[1]; }, 0) / list.length : 0;
    return { rank: i + 1, of: list.length, vsAvg: avg && counts[k] ? counts[k] / avg : null }; }

  /* ---------- main screen ---------- */
  function screenMain() {
    css(); UI.title("Park visits"); var b = UI.body(); b.innerHTML = "";
    b.appendChild(note("Visitors counted from the QR code on park signs: one visit per phone per park every 2 hours. Residents can add who's with them and why they came."));
    var box = document.createElement("div"); box.textContent = "Loading visits…"; box.className = "mut"; b.appendChild(box);
    load().then(function () { if (!UI.isOpen()) return; box.remove(); drawMain(b); });
  }
  function drawMain(b) {
    b.innerHTML = ""; b.appendChild(nav(function () { UI.redraw ? drawMain(UI.body()) : screenMain(); }));
    if (lastErr === "signin" && !ROWS) { b.appendChild(note("Sign in under Team sync (admin, editor or viewer) to see visitor counts.")); return actions(b); }
    if (lastErr && lastErr !== "signin") b.appendChild(note("Couldn't refresh (" + lastErr + "). Showing what this phone saved last."));
    var r = span(0), pr = cmp(-1), py = cmp(0, -1);
    var now = rows(r[0], r[1]), last = rows(pr[0], pr[1]), lastY = rows(py[0], py[1]);
    var by = {}, names = {}; now.forEach(function (x) { var k = key(x[1]); by[k] = (by[k] || 0) + 1; names[k] = names[k] || x[1]; });
    var byL = {}; last.forEach(function (x) { var k = key(x[1]); byL[k] = (byL[k] || 0) + 1; });
    var sum = document.createElement("div"); sum.className = "pv-sum";
    sum.innerHTML = "<div><b></b><small>visits</small></div><div><b></b><small>parks with visits</small></div><div><b></b><small>vs " + esc(cmpWord(-1)) + "</small></div><div><b></b><small>vs " + esc(cmpWord(0, -1)) + "</small></div>";
    var bb = sum.querySelectorAll("b"), pm = pct(now.length, last.length), pyy = pct(now.length, lastY.length);
    bb[0].textContent = now.length; bb[1].textContent = Object.keys(by).length; bb[2].textContent = pm == null ? "—" : (pm > 0 ? "+" : "") + pm + "%"; bb[3].textContent = pyy == null ? "—" : (pyy > 0 ? "+" : "") + pyy + "%";
    b.appendChild(sum);
    if (now.length) { var dw = [0, 0, 0, 0, 0, 0, 0], sl = SLOTS.map(function () { return 0; });
      now.forEach(function (x) { var d = new Date(x[0]), h = d.getHours(); dw[d.getDay()]++; SLOTS.forEach(function (s, i) { if ((h >= s[1] && h < s[2]) || (h + 24 >= s[1] && h + 24 < s[2])) sl[i]++; }); });
      var bd = dw.indexOf(Math.max.apply(null, dw)), bs = sl.indexOf(Math.max.apply(null, sl));
      b.appendChild(note("Busiest: " + DAYS[bd] + "s, and " + SLOTS[bs][0].toLowerCase() + " (" + SLOTS[bs][3] + ").")); }
    var ranked = Object.keys(by).sort(function (x, y) { return by[y] - by[x]; });
    b.appendChild(head(ranked.length ? "Parks by visits" : "No visits this month"));
    if (!ranked.length) b.appendChild(note("Nothing counted yet. Visits appear when residents scan a park sign. Print signs below if a park doesn't have one."));
    ranked.forEach(function (k, i) { var n = names[k], st = crewMs(n, r[0], r[1]), p = pct(by[k], byL[k]);
      var row = document.createElement("button"); row.className = "op-row"; row.style.cssText = "display:flex;align-items:center;gap:8px;width:100%;text-align:left";
      row.innerHTML = '<span class="pv-rank"></span><span style="flex:1;min-width:0"><b></b><small></small></span>';
      row.querySelector(".pv-rank").textContent = i + 1; row.querySelector("b").textContent = n;
      row.querySelector("small").textContent = plural(by[k], "visit") + (p != null ? " · " + chg(p, cmpWord(-1)) : "") + (st ? " · crew " + hm(st) : "");
      row.onclick = function () { UI.push(function () { screenPark(n); }); }; b.appendChild(row); });
    var quiet = places().filter(function (n) { return !by[key(n)]; });
    if (quiet.length && ranked.length) { b.appendChild(head("No visits counted this month")); b.appendChild(note(quiet.sort().join(" · "))); }
    actions(b);
  }
  function actions(b) {
    var act = document.createElement("div"); act.className = "as-act"; act.style.marginTop = "12px";
    act.innerHTML = '<button id="pvAll">📈 Any park</button><button id="pvRef">↻ Refresh</button><button id="pvSigns">🖨 Park signs</button>'; b.appendChild(act);
    $("pvRef").onclick = function () { this.disabled = true; this.textContent = "Refreshing…"; load(true).then(function () { drawMain(UI.body()); }); };
    $("pvSigns").onclick = function () { printSigns(places().sort().map(function (n) { return [n, ""]; })); };
    $("pvAll").onclick = function () { var sel = document.createElement("select"); sel.innerHTML = "<option value=''>Pick a park or pool…</option>" + places().sort().map(function (n) { return "<option>" + esc(n) + "</option>"; }).join("");
      sel.style.cssText = "width:100%;margin-top:8px"; sel.onchange = function () { if (sel.value) UI.push(function () { screenPark(sel.value); }); }; act.after(sel); sel.focus(); };
  }

  /* ---------- one park ---------- */
  function screenPark(park) { css(); UI.title(park); var b = UI.body(); b.innerHTML = ""; b.appendChild(note("Loading…")); load().then(function () { if (UI.isOpen()) drawPark(park); }); }
  function drawPark(park) {
    var b = UI.body(); b.innerHTML = ""; b.appendChild(nav(function () { drawPark(park); }));
    var r = span(0), now = rows(r[0], r[1], park), last = rows(cmp(-1)[0], cmp(-1)[1], park), lastY = rows(cmp(0, -1)[0], cmp(0, -1)[1], park), st = standing(park);
    var sum = document.createElement("div"); sum.className = "pv-sum";
    sum.innerHTML = "<div><b></b><small>visits</small></div><div><b></b><small>among parks</small></div><div><b></b><small>vs " + esc(cmpWord(-1)) + "</small></div><div><b></b><small>vs " + esc(cmpWord(0, -1)) + "</small></div>";
    var bb = sum.querySelectorAll("b"), pm = pct(now.length, last.length), pyy = pct(now.length, lastY.length);
    bb[0].textContent = now.length; bb[1].textContent = st.rank ? "#" + st.rank + " of " + st.of : "—";
    bb[2].textContent = pm == null ? "—" : (pm > 0 ? "+" : "") + pm + "%"; bb[3].textContent = pyy == null ? "—" : (pyy > 0 ? "+" : "") + pyy + "%"; b.appendChild(sum);
    if (st.vsAvg) b.appendChild(note(st.vsAvg >= 1.05 ? (Math.round(st.vsAvg * 10) / 10) + "× the visits of the average park this month." : st.vsAvg <= .95 ? "About " + Math.round(st.vsAvg * 100) + "% of the average park's visits this month." : "About the same as the average park this month."));
    /* 12 months */
    b.appendChild(head("Last 12 months")); var mon = document.createElement("div"), cnts = []; mon.className = "pv-mon";
    for (var i = 11; i >= 0; i--) { var a = mStart(cur.y, cur.m - i), z = mStart(cur.y, cur.m - i + 1); cnts.push([MONTHS[new Date(a).getMonth()], rows(a, z, park).length, i === 0]); }
    var mx = Math.max.apply(null, cnts.map(function (c) { return c[1]; }).concat([1]));
    cnts.forEach(function (c) { var d = document.createElement("div"); d.title = c[0] + ": " + c[1]; d.innerHTML = "<i" + (c[2] ? ' class="cur"' : "") + "></i><small></small>"; d.querySelector("i").style.height = Math.round(c[1] / mx * 80) + "%"; d.querySelector("small").textContent = c[0][0]; mon.appendChild(d); });
    b.appendChild(mon);
    if (now.length) {
      var dw = [0, 0, 0, 0, 0, 0, 0], sl = SLOTS.map(function () { return 0; });
      now.forEach(function (x) { var d = new Date(x[0]), h = d.getHours(); dw[d.getDay()]++; SLOTS.forEach(function (s, i) { if ((h >= s[1] && h < s[2]) || (h + 24 >= s[1] && h + 24 < s[2])) sl[i]++; }); });
      b.appendChild(head("Day of the week")); b.appendChild(bars([1, 2, 3, 4, 5, 6, 0].map(function (i) { return [DOW[i], dw[i]]; })));
      b.appendChild(head("Time of day")); b.appendChild(bars(SLOTS.map(function (s, i) { return [s[0], sl[i]]; })));
      var told = now.filter(function (x) { return x[3] != null || x[4] != null || x[5] != null; }), ad = 0, kd = 0, dg = 0, wk = 0, wd = 0, acts = {};
      told.forEach(function (x) { ad += x[3] || 0; kd += x[4] || 0; dg += x[5] || 0; if (x[4]) wk++; if (x[5]) wd++; });
      now.forEach(function (x) { if (x[6]) acts[x[6]] = (acts[x[6]] || 0) + 1; });
      b.appendChild(head("Who's visiting"));
      if (told.length) { b.appendChild(note(told.length + " of " + plural(now.length, "visitor") + " said who was with them: " + plural(ad, "adult") + ", " + plural(kd, "kid") + ", " + plural(dg, "dog") + ". " +
          Math.round(wk / told.length * 100) + "% came with kids, " + Math.round(wd / told.length * 100) + "% with a dog."));
        b.appendChild(note("About " + Math.round((ad + kd) / told.length * 10) / 10 + " people per visit, so roughly " + Math.round((ad + kd) / told.length * now.length) + " people this month.")); }
      else b.appendChild(note("Nobody has said who was with them yet."));
      var ak = Object.keys(acts).sort(function (x, y) { return acts[y] - acts[x]; });
      if (ak.length) { b.appendChild(head("What brought them")); b.appendChild(bars(ak.map(function (k) { return [k, acts[k]]; }))); }
    }
    /* zones */
    b.appendChild(head("Zones")); var zs = zones(park), drawn = {}; zs.forEach(function (z) { drawn[key(z.label || "Zone")] = 1; });
    var signOnly = {}; now.forEach(function (x) { if (x[2] && !drawn[key(x[2])]) signOnly[x[2]] = (signOnly[x[2]] || 0) + 1; });
    if (!zs.length && !Object.keys(signOnly).length) b.appendChild(note("Draw zones (playground, dog park, ball field…) to see which parts of the park get used. Each zone can have its own sign."));
    Object.keys(signOnly).sort(function (x, y) { return signOnly[y] - signOnly[x]; }).forEach(function (zn) { var row = document.createElement("div"); row.className = "op-row"; row.style.cssText = "display:flex;align-items:center;gap:8px";
      row.innerHTML = '<span style="font-size:22px;width:30px;text-align:center;flex:none">🟧</span><span style="flex:1;min-width:0"><b></b><small></small></span>'; row.querySelector("b").textContent = zn;
      row.querySelector("small").textContent = plural(signOnly[zn], "visit") + " from its sign · not drawn on the map yet"; b.appendChild(row); });
    zs.forEach(function (z) { var zn = z.label || "Zone", zc = now.filter(function (x) { return key(x[2]) === key(zn); }).length, inside = thingsIn(z), bad = inside.filter(function (a) { return A.isBad && A.isBad(a); }).length;
      var row = document.createElement("button"); row.className = "op-row"; row.style.cssText = "display:flex;align-items:center;gap:8px;width:100%;text-align:left";
      row.innerHTML = '<span style="font-size:22px;width:30px;text-align:center;flex:none">🟧</span><span style="flex:1;min-width:0"><b></b><small></small></span>'; row.querySelector("b").textContent = zn;
      row.querySelector("small").textContent = plural(zc, "visit") + " from its sign · " + plural(inside.length, "mapped item") + (bad ? " (" + bad + " need work)" : "") + (A.measure ? " · " + A.measure(z) : "");
      row.onclick = function () { UI.hide && UI.hide(); A.openAsset(z.id, true); }; b.appendChild(row); });
    if (!(A.readOnly && A.readOnly())) { var zf = document.createElement("div"); zf.className = "as-f"; zf.style.marginTop = "8px";
      zf.innerHTML = '<label for="pvZn">New zone name</label><input id="pvZn" maxlength="60" placeholder="Playground, Dog park, North field…"><div class="as-act"><button id="pvZd">✏️ Draw it on the map</button></div>'; b.appendChild(zf);
      $("pvZd").onclick = function () { var nm = $("pvZn").value.trim(); if (!nm) { $("pvZn").focus(); PU.toast("Name the zone first."); return; }
        UI.hide && UI.hide(); var pl = PU.PL.filter(function (p) { return p.n === park; })[0], map = PU.map(); if (pl && map) map.jumpTo({ center: pl.ll, zoom: Math.max(map.getZoom(), 17.5) });
        PU.toast("Tap the corners of " + nm + ", then ✓. Use Satellite to see it.", 4200);
        A.startDraw("zone", { park: park, sat: true, after: function (a) { a.label = nm; a.park = park; A.save(a).then(function () { PU.toast(nm + " saved. Its sign is under Park visits › " + park + "."); }); } }); }; }
    /* crew */
    var ms = crewMs(park, r[0], r[1]); b.appendChild(head("Crew this month")); b.appendChild(note(ms ? hm(ms) + " on site from check-ins." : "No crew check-ins this month."));
    /* neighborhood */
    b.appendChild(head("Neighborhood (US Census)")); var nb = document.createElement("div"); nb.className = "pv-card"; nb.innerHTML = "<small>Looking up the census tracts around the park…</small>"; b.appendChild(nb);
    census(park).then(function (c) { drawCensus(nb, c); }).catch(function (e) { nb.innerHTML = "<small></small>"; nb.querySelector("small").textContent = "Couldn't reach the Census right now (" + (e && e.message || e) + "). Try again with a connection."; });
    var act = document.createElement("div"); act.className = "as-act"; act.style.marginTop = "12px";
    act.innerHTML = '<button id="pvPs">🖨 Signs for this park' + (zs.length ? " and its zones" : "") + "</button>"; b.appendChild(act);
    $("pvPs").onclick = function () { printSigns([[park, ""]].concat(zs.map(function (z) { return [park, z.label || "Zone"]; }))); };
  }

  /* ---------- printable signs (park and zone) ---------- */
  function printSigns(list) {
    U.lib("vendor/qrcode.js", function () { return !!window.qrcode; }).then(function () { var pages = [];
      for (var i = 0; i < list.length; i += 2) pages.push('<div class="signpage">' + list.slice(i, i + 2).map(function (x) {
        var url = SIGN_URL + "?p=" + encodeURIComponent(x[0]) + (x[1] ? "&z=" + encodeURIComponent(x[1]) : "");
        return '<div class="sign"><h3>Welcome! Scan me</h3><p>Say you’re here, or tell the park crew about a problem.</p><img alt="" src="' + U.qrURL(url) + '"><p><b>' + esc(x[0]) + "</b>" + (x[1] ? "<br>" + esc(x[1]) : "") + "</p><small>No app or sign-in. For emergencies call 911.</small></div>"; }).join("") + "</div>");
      U.printView(plural(list.length, "sign"), pages.join(""), { file: "Park visit signs" }); });
  }

  /* ---------- US Census: tracts within ~800 m of the park, ACS 5-year ---------- */
  var TIGER = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Current/MapServer", ACS = "https://api.census.gov/data/";
  var V = { pop: "B01003_001E", kids: "B09001_001E", age: "B01002_001E", hh: "B11001_001E", hhKids: "B11005_002E", own: "B25003_002E", rent: "B25003_003E", mob: "B07001_001E", same: "B07001_017E", state: "B07001_065E", abroad: "B07001_081E" };
  var tractLayer = null;
  function getJSON(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }); }
  function tracts(ll) {
    var lp = tractLayer != null ? Promise.resolve(tractLayer) : getJSON(TIGER + "?f=json").then(function (j) { var l = (j.layers || []).filter(function (x) { return /^Census Tracts$/i.test(x.name); })[0]; if (!l) throw new Error("no tract layer"); tractLayer = l.id; return l.id; });
    return lp.then(function (id) { return getJSON(TIGER + "/" + id + "/query?geometry=" + ll[0] + "," + ll[1] + "&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&distance=800&units=esriSRUnit_Meter&outFields=STATE,COUNTY,TRACT&returnGeometry=false&f=json"); })
      .then(function (j) { if (j.error) throw new Error(j.error.message || "TIGERweb"); return (j.features || []).map(function (f) { return f.attributes; }); }); }
  function acs(year, list, vars) { var byCo = {}; list.forEach(function (t) { (byCo[t.STATE + ":" + t.COUNTY] = byCo[t.STATE + ":" + t.COUNTY] || []).push(t.TRACT); });
    return Promise.all(Object.keys(byCo).map(function (k) { var sc = k.split(":");
      return getJSON(ACS + year + "/acs/acs5?get=" + vars.join(",") + "&for=tract:" + byCo[k].join(",") + "&in=state:" + sc[0] + "%20county:" + sc[1]); }))
      .then(function (parts) { var out = []; parts.forEach(function (j) { var h = j[0]; j.slice(1).forEach(function (r) { var o = {}; h.forEach(function (c, i) { o[c] = r[i]; }); out.push(o); }); }); return out; }); }
  function census(park) {
    var ck = "pu-census:" + key(park); try { var c = JSON.parse(localStorage.getItem(ck) || "null"); if (c && Date.now() - c.at < 30 * DAY) return Promise.resolve(c); } catch (e) {}
    var pl = PU.PL.filter(function (p) { return p.n === park; })[0]; if (!pl || !pl.ll) return Promise.reject(new Error("no location for this park"));
    var vars = Object.keys(V).map(function (k) { return V[k]; });
    return tracts(pl.ll).then(function (ts) { if (!ts.length) throw new Error("no census tracts found");
      var tryYear = function (ys) { var y = ys.shift(); return acs(y, ts, vars).then(function (r) { return { y: y, r: r }; }, function (e) { if (ys.length) return tryYear(ys); throw e; }); };
      var yNow = new Date().getFullYear();
      return tryYear([yNow - 1, yNow - 2, yNow - 3]).then(function (cur) {
        return acs(2022, ts, [V.pop]).then(function (old) { return { cur: cur, old: old }; }, function () { return { cur: cur, old: null }; }); })
        .then(function (x) { var n = function (v) { v = +v; return isFinite(v) && v >= 0 ? v : 0; }, s = {}, agew = 0;
          Object.keys(V).forEach(function (k) { s[k] = 0; }); x.cur.r.forEach(function (row) { Object.keys(V).forEach(function (k) { if (k !== "age") s[k] += n(row[V[k]]); }); agew += n(row[V.age]) * n(row[V.pop]); });
          var res = { at: Date.now(), year: x.cur.y, tracts: ts.length, pop: s.pop, kids: s.kids, age: s.pop ? agew / s.pop : 0, hh: s.hh, hhKids: s.hhKids, own: s.own, rent: s.rent, mob: s.mob, moved: Math.max(0, s.mob - s.same), state: s.state, abroad: s.abroad, pop22: null };
          if (x.old && x.cur.y > 2022) res.pop22 = x.old.reduce(function (t, row) { return t + n(row[V.pop]); }, 0);
          try { localStorage.setItem(ck, JSON.stringify(res)); } catch (e) {} return res; }); }); }
  function drawCensus(el, c) {
    var p = function (a, b) { return b ? Math.round(a / b * 100) + "%" : "—"; }, f = function (v) { return Math.round(v).toLocaleString(); };
    var ch = c.pop22 ? pct(c.pop, c.pop22) : null;
    el.innerHTML = "<p></p><p></p><p></p><p></p><p></p><small></small>"; var ps = el.querySelectorAll("p");
    ps[0].textContent = f(c.pop) + " people live within about half a mile · " + p(c.kids, c.pop) + " are kids under 18 · median age about " + Math.round(c.age) + ".";
    ps[1].textContent = f(c.hh) + " households · " + p(c.hhKids, c.hh) + " have kids · " + p(c.own, c.own + c.rent) + " own their home, " + p(c.rent, c.own + c.rent) + " rent.";
    ps[2].textContent = "Moved in during the last year: " + p(c.moved, c.mob) + " of residents (" + p(c.state + c.abroad, c.mob) + " from another state or country).";
    ps[3].textContent = ch == null ? "" : "Population change since the 2022 estimates: " + (ch > 0 ? "+" : "") + ch + "%.";
    ps[4].textContent = "These describe who lives near the park, not who visits it.";
    el.querySelector("small").textContent = "US Census Bureau, American Community Survey " + (c.year - 4) + "–" + c.year + " 5-year estimates, " + plural(c.tracts, "census tract") + " within 800 m. Updated " + new Date(c.at).toLocaleDateString() + ".";
  }

  O.addTile({ id: "parkvisits", icon: "📈", title: "Park visits", after: "supplies",
    sub: function () { if (!ROWS) return "Visitors from the park-sign QR codes"; var d = new Date(), n = (ROWS || []).filter(function (x) { return x[0] >= mStart(d.getFullYear(), d.getMonth()); }).length; return plural(n, "visit") + " this month"; },
    open: function (openFn) { cur = (function () { var d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; })(); openFn(screenMain); } });
  window.PUParkVisits = { load: load, census: census, rows: function () { return ROWS; }, printSigns: printSigns };
})();
