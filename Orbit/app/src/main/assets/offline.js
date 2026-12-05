/* Park Universe: offline map and storage
 * Saves the satellite photo of every park onto the phone (USGS National Map imagery, public domain), so the map
 * still shows real ground with no signal. Your items, photos, checklists and reports are already kept on the phone;
 * this screen shows how much is stored and how many changes are waiting to upload.
 *
 * The saving itself is done by the phone app (OfflineTiles.java). On the web page this screen explains that.
 * Needs: window.PU, window.PUAssets, window.PUOps.
 */
(function () {
  "use strict";
  var A = window.PUAssets, PU = window.PU, O = window.PUOps;
  if (!A || !PU || !O || !O.ui) return;
  var U = O.util, UI = O.ui, $ = function (id) { return document.getElementById(id); }, esc = U.esc, plural = U.plural, LS = U.LS;
  var N = window.BombaNative && BombaNative.offlineDownload ? BombaNative : null;
  var KB_PER_TILE = 22;                  /* rough average for these photos */
  var LEVELS = { 18: "Standard", 19: "Sharpest" };
  var level = LS.get("pu-off-level", 18), run = null, info = { tiles: 0, bytes: 0 }, est = {}, store = null;

  /* the browser should never clear the phone's copy of your work to make room */
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}

  var css = '\
.off-bar{height:10px;border-radius:99px;background:rgba(255,255,255,.1);overflow:hidden;margin:8px 0 4px}.off-bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#34d399,#22d3ee);transition:width .3s}\
.off-big{font-size:20px;font-weight:800;margin:6px 0 0}.off-st{display:inline-block;font-size:12px;font-weight:800;padding:3px 9px;border-radius:99px;background:rgba(52,211,153,.2);color:#7ff0c2}\
.off-st.no{background:rgba(234,179,8,.22);color:#ffe08a}\
#offPill{position:fixed;left:50%;transform:translateX(-50%);top:calc(14px + env(safe-area-inset-top,0px));z-index:6;font-size:12.5px;font-weight:800;padding:6px 12px;border-radius:99px;\
background:rgba(10,18,30,.88);border:1px solid rgba(234,179,8,.5);color:#ffe08a;box-shadow:0 4px 14px rgba(0,0,0,.4);white-space:nowrap;max-width:calc(100vw - 140px);overflow:hidden;text-overflow:ellipsis}\
.gated #offPill,.touring #offPill{display:none}';
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  /* ---------- which map pieces cover the parks ---------- */
  function tileOf(lng, lat, z) { var n = Math.pow(2, z), r = lat * Math.PI / 180;
    return [Math.floor((lng + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n)]; }
  function box(ll, m) { var dLat = m / 111320, dLng = m / (111320 * Math.cos(ll[1] * Math.PI / 180)); return [ll[0] - dLng, ll[1] - dLat, ll[0] + dLng, ll[1] + dLat]; }
  function addBox(set, bb, z) { var a = tileOf(bb[0], bb[3], z), b = tileOf(bb[2], bb[1], z);
    for (var x = a[0]; x <= b[0]; x++) for (var y = a[1]; y <= b[1]; y++) set[z + "/" + x + "/" + y] = 1; }
  function tileList(maxZ) {
    var set = {}, pts = PU.PL.map(function (p) { return { ll: p.ll, r: p.n === "Central Park" ? 800 : 250 }; });
    A.all().forEach(function (a) { if (a.lng != null && a.lat != null && isFinite(a.lng) && isFinite(a.lat)) pts.push({ ll: [a.lng, a.lat], r: 60 }); });
    var lo = [180, 90], hi = [-180, -90];
    PU.PL.forEach(function (p) { lo = [Math.min(lo[0], p.ll[0]), Math.min(lo[1], p.ll[1])]; hi = [Math.max(hi[0], p.ll[0]), Math.max(hi[1], p.ll[1])]; });
    var all = [lo[0] - 0.012, lo[1] - 0.01, hi[0] + 0.012, hi[1] + 0.01];
    for (var z = 10; z <= 14; z++) addBox(set, all, z);                       /* the whole area, zoomed out */
    for (z = 15; z <= maxZ; z++) pts.forEach(function (p) { addBox(set, box(p.ll, p.r), z); });   /* close up around each park and item */
    return Object.keys(set); }
  function estimate() { [18, 19].forEach(function (z) { est[z] = tileList(z).length; }); }
  function mb(bytes) { return bytes < 1048576 ? Math.max(1, Math.round(bytes / 1024)) + " KB" : (bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0) + " MB"; }

  /* ---------- what is stored on the phone ---------- */
  function readInfo() { if (!N) return info; try { info = JSON.parse(N.offlineInfo() || "{}"); } catch (e) {} return info; }
  function waiting() { var n = A.all().filter(function (x) { return x.dirty !== false; }).length; return n + (LS.get("pu-del", []) || []).length; }
  function signedIn() { return !!(window.PUSync && PUSync.signedIn && PUSync.signedIn()); }
  function readStore() { var s = { items: 0, photos: 0, reports: 0 };
    A.all().forEach(function (a) { if (a.type === "frrep") s.reports++; else if (A.layerOf(a) !== "work" && A.layerOf(a) !== "places") s.items++; s.photos += a.photoCount || 0; });
    store = s;
    if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(function (e) { s.used = e.usage || 0; if (UI.isOpen() && $("offData")) drawData(); }, function () {});
    if (navigator.storage && navigator.storage.persisted) navigator.storage.persisted().then(function (p) { s.kept = p; }, function () {}); }

  /* ---------- the screen ---------- */
  function screen() {
    UI.title("Offline map"); var b = UI.body(), on = navigator.onLine !== false, meta = LS.get("pu-off-meta", null);
    readInfo(); if (!est[18]) estimate();
    var weak = on && PU.offline && PU.offline() && !(PU.previewing && PU.previewing());
    var h = '<p style="margin:2px 0 8px"><span class="off-st' + (on && !weak ? "" : " no") + '">' + (!on ? "● No signal" : weak ? "● Weak signal: using the saved map" : "● Online") + "</span></p>";
    h += '<div class="op-box"><h4>Saved satellite map</h4>';
    if (!N) h += '<p class="mut" style="margin:6px 0">Saving the map for offline use is done in the Park Universe phone app (version 2.10 or newer). This web page still keeps your own work on this device.</p>';
    else {
      h += info.tiles ? '<div class="off-big">' + mb(info.bytes) + '</div><div class="mut" style="font-size:13px">' + plural(info.tiles, "map piece") + (meta ? " · saved " + U.niceDay(U.ymd(new Date(meta.at))) + " · " + (LEVELS[meta.max] || "") : "") + "</div>"
        : '<p class="mut" style="margin:6px 0">Nothing saved yet. With no signal you’d see your parks and items on a plain background.</p>';
      h += '<div id="offRun"' + (run ? "" : " hidden") + '><div class="off-bar"><i id="offFill"></i></div><div class="mut" style="font-size:13px" id="offTxt"></div><div class="as-act"><button id="offStop">Cancel</button></div></div>';
      h += '<div id="offPick"' + (run ? " hidden" : "") + '><div class="as-seg" id="offLv" style="margin:10px 0 4px"></div>' +
        '<div class="as-act"><button class="p" id="offGo">⬇ ' + (info.tiles ? "Update saved map" : "Download for offline") + "</button></div>" +
        '<p class="src" id="offEst"></p></div>';
      h += '<div class="as-act">' + (info.tiles ? '<button id="offPrev">' + (PU.previewing && PU.previewing() ? "↩ Back to the normal map" : "👁 Preview the offline map") + '</button><button class="d" id="offDel">Delete</button>' : "") + "</div>";
    }
    h += "</div>";
    h += '<div class="op-box" id="offData"></div>';
    h += '<p class="src">Satellite photo: USGS The National Map (USDA NAIP orthoimagery), public domain. It covers every park in the app, 250 m around each (800 m around Central Park), and anything you’ve mapped outside them. ' +
      "Places you look at while online are also kept. Labels and street names from the normal map aren’t included; your park names and item labels are.</p>";
    b.innerHTML = h; drawData();
    if (!N) return;
    if ($("offLv")) [18, 19].forEach(function (z) { var c = document.createElement("button"); c.style.setProperty("--c", "#22d3ee"); c.setAttribute("aria-pressed", level === z);
      c.textContent = LEVELS[z] + " · about " + mb(est[z] * KB_PER_TILE * 1024); c.onclick = function () { level = z; LS.set("pu-off-level", z); UI.redraw(); }; $("offLv").appendChild(c); });
    if ($("offEst")) $("offEst").textContent = (level === 19 ? "Sharpest: close enough to see benches and paths. " : "Standard: good for finding things in a park. ") + plural(est[level], "map piece") + ". Use Wi-Fi if you can; it takes a few minutes and keeps going if you leave this screen.";
    if ($("offGo")) $("offGo").onclick = start;
    if ($("offStop")) $("offStop").onclick = function () { N.offlineCancel(); this.disabled = true; this.textContent = "Stopping…"; };
    if ($("offPrev")) $("offPrev").onclick = function () { var on2 = !(PU.previewing && PU.previewing()); PU.previewOffline(on2); UI.close(); PU.toast(on2 ? "Showing the offline map. Menu ⋮ → Offline map → Back to the normal map when you’re done." : "Back to the normal map.", 4500); };
    if ($("offDel")) $("offDel").onclick = function () { if (!confirm("Delete the saved map from this phone (" + mb(info.bytes) + ")? Your items, photos and reports stay.")) return;
      if (PU.previewing && PU.previewing()) PU.previewOffline(false); N.offlineClear(); LS.set("pu-off-meta", null); info = { tiles: 0, bytes: 0 }; PU.toast("Saved map deleted."); setTimeout(function () { UI.redraw(); }, 600); };
    if (run) progress(run.last || {});
  }
  function drawData() { var el = $("offData"); if (!el) return; if (!store) readStore(); var s = store, w = waiting();
    el.innerHTML = '<h4>Your work on this phone</h4>' +
      '<div class="op-mini"><span>Mapped items</span><small>' + s.items + "</small></div>" +
      '<div class="op-mini"><span>Photos</span><small>' + s.photos + "</small></div>" +
      '<div class="op-mini"><span>Field reports</span><small>' + s.reports + "</small></div>" +
      (s.used != null ? '<div class="op-mini"><span>Space used by the app’s data</span><small>' + mb(s.used) + "</small></div>" : "") +
      '<div class="op-mini"><span>Changes waiting to upload</span><small>' + (signedIn() ? w : "—") + "</small></div>" +
      '<p class="src">Everything you add, change, check off or photograph without signal is saved here right away and uploads by itself when you’re back online.</p>'; }
  function start() {
    var list = tileList(level), btn = $("offGo"); if (!list.length) return;
    if (navigator.onLine === false) { PU.toast("No signal. Connect to Wi-Fi to download the map."); return; }
    btn.disabled = true;
    run = { level: level, total: list.length, t0: Date.now(), last: null };
    $("offPick").hidden = true; $("offRun").hidden = false; progress({ total: list.length, done: 0 });
    try { N.offlineDownload(JSON.stringify({ tiles: list })); } catch (e) { run = null; PU.toast("Couldn’t start the download."); UI.redraw(); }
  }
  function progress(p) { if (!$("offFill")) return; var pct = p.total ? Math.round(100 * (p.done || 0) / p.total) : 0;
    $("offFill").style.width = pct + "%";
    var left = "", el = run ? (Date.now() - run.t0) / 1000 : 0; if (p.done > 20 && p.done < p.total && el > 3) { var s = el / p.done * (p.total - p.done); left = " · about " + (s < 90 ? Math.max(5, Math.round(s / 5) * 5) + " s" : Math.round(s / 60) + " min") + " left"; }
    $("offTxt").textContent = pct + "% · " + (p.done || 0) + " of " + p.total + (p.bytes ? " · " + mb(p.bytes) + " downloaded" : "") + (p.failed ? " · " + p.failed + " failed" : "") + left; }
  window.bombaOffline = function (p) {
    if (!run) run = { level: level, total: p.total || 0, t0: Date.now() };
    run.last = p; if (UI.isOpen() && $("offFill")) progress(p);
    if (!p.finished) return;
    var r = run; run = null; info = readInfo();
    if (p.error) { PU.toast("The download couldn’t start (" + p.error + ")."); }
    else if (p.cancelled) PU.toast("Download stopped. What was saved stays; tap Download again to finish.", 4500);
    else {
      var got = (p.done || 0) - (p.failed || 0);
      LS.set("pu-off-meta", { at: Date.now(), max: r.level, tiles: info.tiles, bytes: info.bytes });
      if (r.level > (LS.get("pu-off-max", 0) || 0) || !LS.get("pu-off-max", 0)) LS.set("pu-off-max", r.level);
      if (PU.reloadOffline) PU.reloadOffline();
      PU.toast(p.failed ? "Saved " + got + " of " + p.total + " map pieces. " + p.failed + " didn’t come through; tap Update saved map to fill the gaps." : "Offline map saved: " + mb(info.bytes) + ". It works with no signal now.", 6000);
    }
    if (UI.isOpen() && $("offData")) UI.redraw();
  };

  /* ---------- "No signal" pill ---------- */
  var pill = document.createElement("div"); pill.id = "offPill"; pill.hidden = true; pill.setAttribute("role", "status"); document.body.appendChild(pill);
  pill.onclick = function () { open(); };
  function pillDraw() {
    var off = navigator.onLine === false || (PU.offline && PU.offline() && !(PU.previewing && PU.previewing())), prev = PU.previewing && PU.previewing();
    if (!off && !prev) { pill.hidden = true; return; }
    var w = signedIn() ? waiting() : 0;
    pill.textContent = prev ? "👁 Offline map preview" : (navigator.onLine === false ? "📴 No signal" : "📶 Weak signal") + (w ? " · " + plural(w, "change") + " to upload" : " · saved on this phone");
    pill.hidden = false; }
  ["online", "offline"].forEach(function (ev) { window.addEventListener(ev, function () { setTimeout(pillDraw, 300); if (UI.isOpen() && $("offData")) UI.redraw(); }); });
  A.onChange(function () { pillDraw(); });
  if (window.PUSync && PUSync.onStatus) PUSync.onStatus(function () { pillDraw(); if (UI.isOpen() && $("offData")) drawData(); });
  setInterval(pillDraw, 5000); setTimeout(pillDraw, 1500);

  function open() { UI.start(screen); readStore(); }
  O.addTile({ id: "offline", icon: "💾", title: "Offline map", sub: function () { if (!N) return "Works without signal"; readInfo(); return info.tiles ? mb(info.bytes) + " saved on this phone" : "Save the parks for no signal"; },
    open: function (openFn) { openFn(screen); readStore(); } });
  /* a download that was running when the page reloaded: pick its progress back up */
  if (N) try { var i0 = JSON.parse(N.offlineInfo() || "{}"); if (i0.running) run = { level: level, total: 0, t0: Date.now() }; } catch (e) {}

  window.PUOffline = { open: open, tileList: tileList, estimate: function () { estimate(); return est; }, info: readInfo, waiting: waiting };
})();
