/* Park Universe: homeless encounters (admins only)
 * These live in their own server table, pu_encounters, which only admins can read or change. They never go into
 * the shared items sync, the phone's item store or the offline cache, and the tile and map layer appear only for admins.
 * Photos stay in the private records file; each encounter keeps its photo number (PU26-…).
 *
 * Needs: window.PU, window.PUOps, window.PUSync, the map (PU.map()) and mapboxgl.
 */
(function () {
  "use strict";
  var PU = window.PU, O = window.PUOps;
  if (!PU || !O || !O.ui) return;
  var U = O.util, UI = O.ui, esc = U.esc, plural = U.plural, LS = U.LS;
  var $ = function (id) { return document.getElementById(id); };
  var MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var rows = [], err = "", loaded = false, busy = false, showOnMap = LS.get("pu-enc-show", true), monthF = "", popup = null, editing = null;

  function mp() { return PU.map ? PU.map() : null; }
  function client() { return window.PUSync && PUSync._client ? PUSync._client() : null; }
  function isAdmin() { return !!(window.PUSync && PUSync.signedIn && PUSync.signedIn() && PUSync.role && PUSync.role() === "admin"); }
  function day(d) { if (!d) return ""; var p = String(d).split("-"); return MON[+p[1] - 1].slice(0, 3) + " " + (+p[2]); }

  function load() {
    var c = client();
    if (!c || !isAdmin()) { rows = []; loaded = false; drawMap(); return Promise.resolve(rows); }
    if (busy) return Promise.resolve(rows); busy = true;
    return c.from("pu_encounters").select("*").order("seen_on", { ascending: false }).order("seen_at", { ascending: false }).then(function (r) {
      busy = false;
      if (r.error) err = /does not exist|schema cache/i.test(r.error.message) ? "The encounters table isn’t set up on the server yet." : r.error.message;
      else { err = ""; rows = r.data || []; loaded = true; }
      drawMap(); if (O.refreshBadges) O.refreshBadges(); return rows;
    }, function () { busy = false; return rows; });
  }

  /* ---------- map layer: one circle per place with the number of encounters inside (v2.33.1; all the same size); hollow = place guessed from the description ---------- */
  function spots() {
    var by = {};
    rows.forEach(function (r) {
      if (r.lat == null || r.lng == null) return;
      if (monthF && String(r.seen_on).slice(0, 7) !== monthF) return;
      var k = r.place + "|" + (r.guessed ? 1 : 0), s = by[k] || (by[k] = { place: r.place || "Unnamed spot", guessed: !!r.guessed, lat: r.lat, lng: r.lng, list: [] });
      s.list.push(r);
    });
    return Object.keys(by).map(function (k) { return by[k]; });
  }
  function geo() {
    return { type: "FeatureCollection", features: spots().map(function (s, i) {
      var ll = s.guessed ? [s.lng + 0.0011, s.lat + 0.0009] : [s.lng, s.lat];   /* guessed spots sit just beside a confirmed one at the same place */
      return { type: "Feature", id: i, geometry: { type: "Point", coordinates: ll }, properties: { i: i, n: s.list.length, g: s.guessed ? 1 : 0 } };
    }) };
  }
  var current = [];
  function drawMap() {
    var m = mp(); if (!m || !m.getStyle || !m.isStyleLoaded || !m.isStyleLoaded()) return;
    var on = isAdmin() && showOnMap && rows.length > 0;
    current = spots();
    try {
      if (!m.getSource("pu-enc")) {
        if (!on) return;
        m.addSource("pu-enc", { type: "geojson", data: geo() });
        m.addLayer({ id: "pu-enc-c", type: "circle", source: "pu-enc", paint: {
          "circle-radius": ["case", [">", ["get", "n"], 9], 12, 10.5],   /* v2.33.1: every spot the same size; the count is written inside */
          "circle-color": "#8e4ec6", "circle-opacity": ["case", ["==", ["get", "g"], 1], 0.12, 0.85],
          "circle-stroke-color": ["case", ["==", ["get", "g"], 1], "#8e4ec6", "#ffffff"], "circle-stroke-width": ["case", ["==", ["get", "g"], 1], 3, 2] } });
        m.addLayer({ id: "pu-enc-n", type: "symbol", source: "pu-enc", filter: [">", ["get", "n"], 1],
          layout: { "text-field": ["to-string", ["get", "n"]], "text-size": 12, "text-allow-overlap": true, "text-ignore-placement": true },
          paint: { "text-color": ["case", ["==", ["get", "g"], 1], "#8e4ec6", "#ffffff"] } });
        m.on("click", "pu-enc-c", function (e) { var f = e.features && e.features[0]; if (f) openSpot(f.properties.i, e.lngLat); });
        m.on("mouseenter", "pu-enc-c", function () { m.getCanvas().style.cursor = "pointer"; });
        m.on("mouseleave", "pu-enc-c", function () { m.getCanvas().style.cursor = ""; });
      } else m.getSource("pu-enc").setData(geo());
      m.setLayoutProperty("pu-enc-c", "visibility", on ? "visible" : "none"); if (m.getLayer("pu-enc-n")) m.setLayoutProperty("pu-enc-n", "visibility", on ? "visible" : "none");
      if (!on && popup) { popup.remove(); popup = null; }
    } catch (e) {}
  }
  function openSpot(i, ll) {
    var s = current[i], m = mp(); if (!s || !m || !window.mapboxgl) return;
    var box = document.createElement("div"); box.className = "enc-pop";
    var h = document.createElement("b"); h.textContent = s.place; box.appendChild(h);
    var sub = document.createElement("small"); sub.textContent = plural(s.list.length, "encounter") + (s.guessed ? " · place guessed from the photo description" : ""); box.appendChild(sub);
    s.list.slice(0, 6).forEach(function (r) { var p = document.createElement("p"); p.textContent = day(r.seen_on) + ": " + r.descr; box.appendChild(p); });
    if (s.list.length > 6) { var more = document.createElement("p"); more.textContent = "…and " + (s.list.length - 6) + " more"; box.appendChild(more); }
    var b = document.createElement("button"); b.textContent = "Open the list"; b.onclick = function () { if (popup) popup.remove(); O.open("encounters"); }; box.appendChild(b);
    var mv = document.createElement("button"); mv.textContent = "\u270b Move this spot"; mv.style.marginLeft = "6px";
    mv.onclick = function () { moveRows(s.list, [s.lng, s.lat], "Move \u201c" + s.place + "\u201d (" + plural(s.list.length, "encounter") + ")"); }; box.appendChild(mv);
    if (popup) popup.remove();
    popup = new mapboxgl.Popup({ maxWidth: "300px" }).setLngLat(ll).setDOMContent(box).addTo(m);
  }

  /* ---------- screens ---------- */
  /* v2.35.0: hotspot trends. The busiest places, each with a bar per month for the last 12 months, so you can see whether
     cleanups and trimming are working (compares the last 3 months with the 3 before) */
  function trends(el) { if (!el) return; var now = new Date(), keys = [];
    for (var k = 11; k >= 0; k--) { var d = new Date(now.getFullYear(), now.getMonth() - k, 1); keys.push(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0")); }
    var by = {}; rows.forEach(function (r) { var p = r.place || "Unnamed spot", m = String(r.seen_on).slice(0, 7); var o = by[p] || (by[p] = { n: 0, m: {} }); o.n++; o.m[m] = (o.m[m] || 0) + 1; });
    var top = Object.keys(by).sort(function (a, b) { return by[b].n - by[a].n; }).filter(function (p) { return by[p].n >= 2; }).slice(0, 5);
    if (!top.length) { el.innerHTML = ""; return; }
    var h = '<h4 class="enc-mon">Hotspots, last 12 months</h4>';
    top.forEach(function (p) { var o = by[p], v = keys.map(function (k) { return o.m[k] || 0; }), mx = Math.max.apply(null, v.concat([1]));
      var a = v.slice(9).reduce(function (x, y) { return x + y; }, 0), bb = v.slice(6, 9).reduce(function (x, y) { return x + y; }, 0);
      var word = a === bb ? "same as the 3 months before" : a < bb ? "\u2193 " + (bb - a) + " fewer than the 3 months before" : "\u2191 " + (a - bb) + " more than the 3 months before";
      var bars = v.map(function (n, i) { var hh = Math.round(n / mx * 26); return '<i title="' + MON[+keys[i].slice(5) - 1] + ": " + n + '" style="height:' + Math.max(n ? 3 : 1, hh) + 'px;' + (n ? "" : "opacity:.35") + '"></i>'; }).join("");
      h += '<div class="enc-tr"><div class="enc-trh"><b></b><span>' + o.n + ' total</span></div><div class="enc-bars">' + bars + '</div><small class="' + (a < bb ? "dn" : a > bb ? "up" : "") + '">Last 3 months: ' + a + " \u00b7 " + word + "</small></div>"; });
    el.innerHTML = h; var bs = el.querySelectorAll(".enc-trh b"); top.forEach(function (p, i) { bs[i].textContent = p; });
    if (!$("encTrCss")) { var st = document.createElement("style"); st.id = "encTrCss";
      st.textContent = ".enc-tr{padding:10px 2px;border-bottom:1px solid var(--line)}.enc-trh{display:flex;gap:8px;align-items:baseline}.enc-trh b{flex:1;font-size:14.5px}.enc-trh span{font-size:12.5px;color:var(--mut);font-weight:700}" +
        ".enc-bars{display:flex;align-items:flex-end;gap:3px;height:28px;margin:6px 0 4px}.enc-bars i{flex:1;background:#8e4ec6;border-radius:3px 3px 1px 1px}.enc-tr small{font-size:12.5px;color:var(--mut)}.enc-tr small.dn{color:#2f7a52}.enc-tr small.up{color:#b42323}";
      document.head.appendChild(st); } }
  function screenList() {
    UI.title("Homeless encounters");
    if (isAdmin()) UI.action("➕ Add", function () { editing = null; UI.push(screenEdit); });
    var b = UI.body();
    if (!isAdmin()) { b.innerHTML = '<div class="empty">Only admins can see homeless encounters.</div>'; return; }
    if (!loaded && !err) { b.innerHTML = '<div class="empty">Loading…</div>'; load().then(function () { UI.redraw(); }); return; }
    var months = []; rows.forEach(function (r) { var k = String(r.seen_on).slice(0, 7); if (months.indexOf(k) < 0) months.push(k); });
    var list = rows.filter(function (r) { return !monthF || String(r.seen_on).slice(0, 7) === monthF; });
    var placed = list.filter(function (r) { return r.lat != null; }).length, guessed = list.filter(function (r) { return r.guessed; }).length;
    b.innerHTML = (err ? '<div class="op-note warn"></div>' : "") +
      '<div class="as-act"><button id="encMap" aria-pressed="' + showOnMap + '">' + (showOnMap ? "🗺 On the map" : "🗺 Show on the map") + '</button>' +
      '<select id="encM" aria-label="Month"><option value="">All months</option>' + months.map(function (k) { return '<option value="' + k + '"' + (k === monthF ? " selected" : "") + ">" + MON[+k.slice(5) - 1] + " " + k.slice(0, 4) + "</option>"; }).join("") + "</select></div>" +
      '<p class="src" id="encSum"></p><div id="encTrend"></div><div id="encRows"></div>' +
      '<p class="src">Only admins can see these. Purple circles on the map; a hollow circle means the place was guessed from the photo’s description. Photos are in your private records file, by photo number.</p>';
    if (err) b.querySelector(".op-note").textContent = err;
    $("encSum").textContent = plural(list.length, "encounter") + " · " + placed + " on the map" + (guessed ? " (" + guessed + " guessed)" : "") + " · " + (list.length - placed) + " with no place";
    $("encMap").onclick = function () { showOnMap = !showOnMap; LS.set("pu-enc-show", showOnMap); drawMap(); UI.redraw(); };
    $("encM").onchange = function () { monthF = this.value; drawMap(); UI.redraw(); };
    trends($("encTrend"));
    var box = $("encRows"), last = "";
    if (!list.length) box.innerHTML = '<div class="empty">No encounters' + (monthF ? " this month" : " yet") + ".</div>";
    list.forEach(function (r) {
      var mk = String(r.seen_on).slice(0, 7);
      if (mk !== last) { last = mk; var hh = document.createElement("h4"); hh.className = "enc-mon"; hh.textContent = MON[+mk.slice(5) - 1] + " " + mk.slice(0, 4); box.appendChild(hh); }
      var el = document.createElement("button"); el.className = "op-mini"; el.innerHTML = "<span></span><small></small>";
      el.querySelector("span").textContent = r.descr || "Encounter";
      el.querySelector("small").textContent = day(r.seen_on) + (r.seen_at ? " " + r.seen_at : "") + " · " + (r.place ? r.place + (r.guessed ? " (guessed)" : "") : "no place") + (r.photo_ref ? " · " + r.photo_ref : "");
      el.onclick = function () { editing = r; if (r.lat != null && mp()) { try { mp().flyTo({ center: [r.lng, r.lat], zoom: 16 }); } catch (e) {} } UI.push(screenEdit); };
      box.appendChild(el);
    });
  }
  function screenEdit() {
    var r = editing || {}, isNew = !r.id, m = mp(), pos = null;
    UI.title(isNew ? "New encounter" : "Encounter");
    var b = UI.body();
    b.innerHTML = '<div class="as-2"><div class="as-f"><label for="enD">Date</label><input id="enD" type="date"></div><div class="as-f"><label for="enT">Time</label><input id="enT" type="time"></div></div>' +
      '<div class="as-f"><label for="enX">What you saw</label><textarea id="enX" rows="3" maxlength="400"></textarea></div>' +
      '<div class="as-f"><label for="enP">Place</label><input id="enP" maxlength="120" placeholder="Street, bridge or park"></div>' +
      '<div class="as-f"><label for="enN">Notes</label><textarea id="enN" rows="2" maxlength="600" placeholder="Follow-up, who was called, cleanup"></textarea></div>' +
      '<p class="src" id="enPos"></p>' +
      '<div class="as-act"><button id="enHere">📍 Use where I am</button><button id="enCtr">⌖ Use the map center</button>' + (isNew ? "" : '<button id="enMove">✋ Drag the pin on the map</button>') + (r.lat != null ? '<button id="enClr">Remove the pin</button>' : "") + "</div>" +
      '<div class="as-act" style="margin-top:10px"><button class="p" id="enSave">Save</button>' + (isNew ? "" : '<button id="enDel">Delete</button>') + "</div><p class=\"src\" id=\"enMsg\"></p>";
    var now = new Date();
    $("enD").value = r.seen_on || U.ymd(now); $("enT").value = r.seen_at || (isNew ? String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0") : "");
    $("enX").value = r.descr || ""; $("enP").value = r.place || ""; $("enN").value = r.notes || "";
    if (r.lat != null) pos = { lat: r.lat, lng: r.lng, guessed: !!r.guessed };
    function showPos() { $("enPos").textContent = pos ? "Pin: " + (+pos.lat).toFixed(5) + ", " + (+pos.lng).toFixed(5) + (pos.guessed ? " (guessed)" : "") : "No pin yet: this one won’t show on the map."; }
    showPos();
    $("enHere").onclick = function () {
      if (!navigator.geolocation) { $("enMsg").textContent = "This device can’t share its location."; return; }
      $("enMsg").textContent = "Finding you…";
      navigator.geolocation.getCurrentPosition(function (p) { pos = { lat: p.coords.latitude, lng: p.coords.longitude, guessed: false }; $("enMsg").textContent = ""; showPos(); },
        function () { $("enMsg").textContent = "Couldn’t get your location. Use the map center instead."; }, { enableHighAccuracy: true, timeout: 15000 });
    };
    $("enCtr").onclick = function () { if (!m) return; var c = m.getCenter(); pos = { lat: c.lat, lng: c.lng, guessed: false }; showPos(); };
    if ($("enClr")) $("enClr").onclick = function () { pos = null; showPos(); };
    if ($("enMove")) $("enMove").onclick = function () {
      moveRows([r], pos ? [pos.lng, pos.lat] : null, "Move this encounter\u2019s pin", function (p) { if (p) { editing = rows.filter(function (x) { return x.id === r.id; })[0] || r; } O.open("encounters"); UI.push(screenEdit); });
    };
    $("enSave").onclick = function () {
      var c = client(); if (!c || !isAdmin()) { $("enMsg").textContent = "Sign in as an admin to save."; return; }
      var row = { id: r.id || "enc-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kind: "homeless", seen_on: $("enD").value || U.ymd(new Date()), seen_at: $("enT").value || null,
        descr: $("enX").value.trim(), place: $("enP").value.trim() || null, notes: $("enN").value.trim() || null, lat: pos ? pos.lat : null, lng: pos ? pos.lng : null,
        guessed: pos ? !!pos.guessed : false, photo_ref: r.photo_ref || null, created_by: r.created_by || (U.who && U.who()) || null, updated_at: new Date().toISOString() };
      if (!row.descr) { $("enMsg").textContent = "Say what you saw first."; return; }
      $("enSave").disabled = true;
      c.from("pu_encounters").upsert(row).then(function (x) { if (x.error) throw x.error; return load(); })
        .then(function () { if (PU.toast) PU.toast("Encounter saved.", 2000); O.open("encounters"); },
          function (e) { $("enSave").disabled = false; $("enMsg").textContent = "Couldn’t save: " + (e.message || e); });
    };
    if ($("enDel")) $("enDel").onclick = function () {
      var btn = $("enDel");
      if (btn.dataset.sure !== "1") { btn.dataset.sure = "1"; btn.textContent = "Tap again to delete"; return; }
      var c = client(); if (!c) return;
      c.from("pu_encounters").delete().eq("id", r.id).then(function (x) { if (x.error) throw x.error; return load(); })
        .then(function () { O.open("encounters"); }, function (e) { $("enMsg").textContent = "Couldn’t delete: " + (e.message || e); });
    };
  }

  O.addTile({ id: "encounters", icon: "🏕", title: "Homeless encounters", show: isAdmin,
    sub: function () { return loaded ? plural(rows.length, "encounter") + " · admins only" : "Admins only"; },
    open: function (openFn) { if (!loaded) load(); openFn(screenList); } });

  /* ---------- a row in Map layers (admins only) ---------- */
  (window.PULayerExtras = window.PULayerExtras || []).push(function (box) {
    if (!isAdmin()) return;
    var lb = document.createElement("label"); lb.innerHTML = '<input type="checkbox"><span></span><small></small>';
    lb.querySelector("input").checked = !!showOnMap; lb.querySelector("span").textContent = "\ud83c\udfd5 Homeless";
    function cnt() { var n = rows.filter(function (r) { return r.lat != null; }).length; lb.querySelector("small").textContent = loaded ? n + " mapped \u00b7 admins" : "admins only"; }
    cnt(); if (!loaded) load().then(cnt);
    lb.querySelector("input").onchange = function () { showOnMap = this.checked; LS.set("pu-enc-show", showOnMap); if (showOnMap && !loaded) load(); else drawMap(); };
    box.appendChild(lb);
  });

  /* ---------- move pins: drag a pin (or tap the map) to the right spot ---------- */
  var mover = null;
  function moveRows(list, startLL, label, after) {
    var m = mp(); if (!m || !window.mapboxgl || !list.length) return;
    endMove();
    var ll = startLL || (list[0].lat != null ? [list[0].lng, list[0].lat] : [m.getCenter().lng, m.getCenter().lat]);
    UI.close(); if (PU.closeAll) PU.closeAll(); ["asScrim", "asSheet"].forEach(function (id) { var el = document.getElementById(id); if (el) el.hidden = true; }); if (popup) { popup.remove(); popup = null; }
    var mk = new mapboxgl.Marker({ draggable: true, color: "#8e4ec6" }).setLngLat(ll).addTo(m);
    var bar = document.createElement("div"); bar.className = "enc-move glass"; bar.setAttribute("role", "dialog"); bar.setAttribute("aria-label", "Move the pin");
    bar.innerHTML = "<b></b><small>Drag the purple pin, or tap the map where it should go.</small><div><button class=\"p\">Save spot</button><button>Cancel</button></div><small class=\"m\"></small>";
    bar.querySelector("b").textContent = label; document.body.appendChild(bar);
    function tap(e) { mk.setLngLat(e.lngLat); }
    m.on("click", tap);
    try { m.easeTo({ center: ll, zoom: Math.max(m.getZoom(), 16.5) }); } catch (e) {}
    mover = { mk: mk, bar: bar, tap: tap };
    var btns = bar.querySelectorAll("button");
    btns[1].onclick = function () { endMove(); if (after) after(null); };
    btns[0].onclick = function () {
      var p = mk.getLngLat(), c = client(); if (!c || !isAdmin()) { bar.querySelector(".m").textContent = "Sign in as an admin to save."; return; }
      btns[0].disabled = true; bar.querySelector(".m").textContent = "Saving\u2026";
      var stamp = new Date().toISOString();
      var up = list.map(function (r) { return { id: r.id, kind: r.kind || "homeless", seen_on: r.seen_on, seen_at: r.seen_at, descr: r.descr, place: r.place, notes: r.notes, photo_ref: r.photo_ref, created_by: r.created_by,
        lat: +p.lat.toFixed(7), lng: +p.lng.toFixed(7), guessed: false, updated_at: stamp }; });
      c.from("pu_encounters").upsert(up).then(function (x) { if (x.error) throw x.error; return load(); }).then(function () {
        endMove(); if (PU.toast) PU.toast(list.length > 1 ? "Moved " + list.length + " encounters." : "Pin moved.", 2200); if (after) after(p);
      }, function (e) { btns[0].disabled = false; bar.querySelector(".m").textContent = "Couldn\u2019t save: " + (e.message || e); });
    };
  }
  function endMove() { if (!mover) return; var m = mp(); try { mover.mk.remove(); if (m) m.off("click", mover.tap); } catch (e) {} if (mover.bar.parentNode) mover.bar.parentNode.removeChild(mover.bar); mover = null; }

  var css = document.createElement("style");
  css.textContent = ".enc-pop{font:13px/1.35 system-ui,sans-serif;color:#1b1f24}.enc-pop b{display:block;font-size:14px}.enc-pop small{display:block;color:#5b6470;margin-bottom:4px}" +
    ".enc-pop p{margin:3px 0}.enc-pop button{margin-top:6px;border:0;border-radius:8px;background:#8e4ec6;color:#fff;padding:7px 10px;font:600 13px system-ui,sans-serif}" +
    ".enc-mon{margin:14px 0 4px;font-size:14px;color:var(--mut,#8a94a3)}" +
    ".enc-move{position:fixed;left:50%;bottom:calc(18px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:60;width:min(440px,calc(100% - 24px));padding:14px 16px;border-radius:18px;display:flex;flex-direction:column;gap:6px}" +
    ".enc-move b{font-size:16px}.enc-move small{opacity:.8}.enc-move div{display:flex;gap:8px}.enc-move button{flex:1;min-height:46px;border-radius:12px;border:1px solid rgba(150,170,200,.35);background:rgba(29,42,32,.06);color:inherit;font:600 15px system-ui,sans-serif}" +
    ".enc-move button.p{background:#8e4ec6;border-color:#8e4ec6;color:#fff}";
  document.head.appendChild(css);

  if (mp() && mp().on) mp().on("style.load", function () { drawMap(); });
  if (window.PUSync && PUSync.onStatus) PUSync.onStatus(function () { if (isAdmin()) { if (!loaded) load(); } else if (loaded || rows.length) { rows = []; loaded = false; drawMap(); } });
  setTimeout(function () { if (isAdmin()) load(); }, 1500);
  window.PUEncounters = { reload: load };
})();
