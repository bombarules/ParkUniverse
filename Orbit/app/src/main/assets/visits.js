/* Park Universe: automatic check-ins (feeds Reports > Check-in history)
 * While Park Universe is open on a signed-in phone, it notices when you arrive at a park or pool and when you leave,
 * and records a visit: a "checkin" work record that syncs like tasks, props = { who, inAt, outAt, auto: true }.
 * No buttons. Nothing is recorded when the app is closed or in the background, and only the arrival point is kept,
 * never a trail. OFF unless a person turns it on in Reports > Check-in history (localStorage "pu-autovisit").
 * v2.41.2: off by default, and switched off once on every phone, because Work > Check In logs visits now and both together counted parks twice.
 *
 * Arrive: two or more location readings within 150 m of a property's center over at least 2 minutes.
 * Leave:  no reading within 250 m for 3 minutes (the visit ends at the last time you were seen there),
 *         or arriving at another property. A visit left open when the app closed ends at the last time seen.
 *
 * In the Android app the same rules run natively in VisitService (a location foreground service with a notification),
 * so visits keep being logged with the screen off; this file then only starts/stops it, hands it a fresh sign-in token,
 * and saves the visits it recorded into the phone's store when the app opens. On the web it runs here, page open only.
 *
 * Needs: window.PU (PU.PL, PU.toast), window.PUAssets, window.PUOps, window.PUSync.
 */
(function () {
  "use strict";
  var A = window.PUAssets, PU = window.PU, O = window.PUOps;
  if (!A || !PU || !O || !navigator.geolocation) return;
  var U = O.util, LS = U.LS, MIN = 60000;
  var IN_M = 150, OUT_M = 250, DWELL = 2 * MIN, GONE = 3 * MIN, STALE = 10 * MIN, MAX_ACC = 80;
  var watch = null, cand = null;   /* cand = { park, first, last, n } while we wait to be sure you're there */

  if (!LS.get("pu-autovisit-off", false)) { LS.set("pu-autovisit", false); LS.set("pu-autovisit-off", true); }
  function on() { return LS.get("pu-autovisit", false) === true; }
  function who() { return (window.PUSync && PUSync.signedIn && PUSync.signedIn() && U.who()) || ""; }
  function m(a, b) { var R = 6371000, t = Math.PI / 180, dLat = (b[1] - a[1]) * t, dLng = (b[0] - a[0]) * t, x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a[1] * t) * Math.cos(b[1] * t) * Math.sin(dLng / 2) * Math.sin(dLng / 2); return 2 * R * Math.asin(Math.sqrt(x)); }
  function nearest(ll) { var best = null, bd = 1e12; (PU.PL || []).forEach(function (p) { if (!p.ll) return; var d = m(ll, p.ll); if (d < bd) { bd = d; best = p; } }); return best ? { n: best.n, ll: best.ll, d: bd } : null; }
  function cur() { return LS.get("pu-visit", null); }   /* { id, park, ll, last } for the visit in progress on this phone */
  function setCur(v) { LS.set("pu-visit", v); }

  function close(v, at) {
    setCur(null);
    var r = A.byId(v.id); if (!r || !r.props || r.props.outAt) return Promise.resolve();
    r.props = Object.assign({}, r.props, { outAt: Math.max(at || v.last, r.props.inAt) });
    return A.save(r).catch(function () {});
  }
  function open(park, ll, at) {
    var w = who(); if (!w || U.ro()) return Promise.resolve();
    var now = Date.now(), id = "ci-" + now.toString(36) + Math.random().toString(36).slice(2, 6);
    var rec = { id: id, type: "checkin", created: now, photoCount: 0, park: park, label: (w + " at " + park).slice(0, 80), notes: "", cond: "",
      lng: +ll[0].toFixed(6), lat: +ll[1].toFixed(6), props: { who: w, inAt: at, outAt: null, note: "", auto: true } };
    setCur({ id: id, park: park, ll: ll, last: now });
    return A.save(rec).then(function () { if (PU.toast) PU.toast("Checked in at " + park + " (automatic)", 2200); }, function () { setCur(null); });
  }

  function onFix(p) {
    if (!on() || !who()) return;
    if (p.coords.accuracy > MAX_ACC) return;
    var ll = [p.coords.longitude, p.coords.latitude], now = Date.now(), v = cur(), near = nearest(ll);
    if (v) {
      var r = A.byId(v.id);
      if (!r || (r.props && r.props.outAt)) { setCur(null); v = null; }
    }
    if (v) {
      var still = m(ll, v.ll) <= OUT_M;
      if (still) { v.last = now; setCur(v); cand = null; return; }
      if (now - v.last >= GONE) { close(v, v.last); v = null; }
      else if (!(near && near.d <= IN_M && near.n !== v.park)) return;   /* briefly away: wait */
    }
    if (!near || near.d > IN_M) { cand = null; return; }
    if (!cand || cand.park !== near.n) { cand = { park: near.n, ll: near.ll, first: now, n: 1 }; return; }
    cand.n++;
    if (cand.n >= 2 && now - cand.first >= DWELL) {
      var c = cand; cand = null;
      (v ? close(v, now) : Promise.resolve()).then(function () { return open(c.park, ll, c.first); });
    }
  }

  /* ---------- Android: the native background log ---------- */
  var NATIVE = !!(window.BombaNative && BombaNative.visitStart && BombaNative.visitTake);
  var lastTok = "";
  function parksList() { return (PU.PL || []).filter(function (p) { return p.ll; }).map(function (p) { return [p.n, p.ll[0], p.ll[1]]; }); }
  function takeNative() {
    var rows = []; try { rows = JSON.parse(BombaNative.visitTake() || "[]"); } catch (e) {}
    var q = Promise.resolve();
    rows.forEach(function (r) {
      q = q.then(function () {
        var have = A.byId(r.id), props = r.props || {};
        if (have && have.props && have.props.outAt && !props.outAt) return null;   /* ours already knows it ended */
        var rec = have || { id: r.id, type: "checkin", created: Date.parse(r.created_at) || props.inAt || Date.now(), photoCount: 0, notes: "", cond: "" };
        rec.park = r.park; rec.lng = r.lng; rec.lat = r.lat; rec.label = r.label; rec.props = props;
        return A.save(rec).catch(function () {});
      });
    });
    return q;
  }
  function nativeStart() {
    var a = window.PUSync && PUSync.auth && PUSync.auth(), w = who();
    if (!a || !w || U.ro()) return;
    lastTok = a.token;
    try { BombaNative.visitStart(JSON.stringify({ who: w, url: a.url, key: a.key, token: a.token, parks: parksList() })); } catch (e) {}
    var v = cur(); if (v) close(v, v.last);   /* a visit the page log had open ends now: the service takes over */
    takeNative();
  }
  function nativeToken() { var a = window.PUSync && PUSync.auth && PUSync.auth(); if (a && a.token && a.token !== lastTok) { lastTok = a.token; try { BombaNative.visitToken(a.token); } catch (e) {} } }

  function start() {
    if (NATIVE) { if (on() && who()) nativeStart(); else { try { BombaNative.visitStop(); } catch (e) {} takeNative(); } return; }
    if (!on()) { var o = cur(); if (o) close(o, o.last); stop(); return; }
    if (watch != null || !who()) return;
    /* a visit left open when the app was closed ends at the last time you were seen there */
    var v = cur(); if (v && Date.now() - v.last > STALE) close(v, v.last);
    watch = navigator.geolocation.watchPosition(onFix, function () {}, { enableHighAccuracy: true, maximumAge: 30000, timeout: 60000 });
  }
  function stop() { if (NATIVE) { try { BombaNative.visitStop(); } catch (e) {} return; } if (watch != null) { navigator.geolocation.clearWatch(watch); watch = null; } cand = null; }

  /* while the app is in the background nothing runs; on return, end a visit that went stale */
  document.addEventListener("visibilitychange", function () { if (document.hidden) return; if (NATIVE) { if (on() && who()) { nativeToken(); takeNative(); } return; } var v = cur(); if (v && Date.now() - v.last > STALE) close(v, v.last); if (on()) start(); });
  window.addEventListener("storage", function (e) { if (e.key === "pu-autovisit") { if (on()) start(); else { stop(); var v = cur(); if (v) close(v, Date.now()); } } });
  var started = false;
  if (window.PUSync && PUSync.onStatus) PUSync.onStatus(function () { if (who()) { if (NATIVE && started) nativeToken(); else { started = true; start(); } } else { started = false; stop(); } });
  try { LS.set("pu-parks-ll", (PU.PL || []).filter(function (p) { return p.ll; }).map(function (p) { return [p.n, p.ll]; })); } catch (e) {}
  (A.ready || Promise.resolve()).then(function () { setTimeout(function () { if (!started) { started = true; start(); } }, 3000); });
  window.PUVisits = { start: start, stop: stop, current: cur, native: NATIVE, take: takeNative, _fix: onFix };
})();
