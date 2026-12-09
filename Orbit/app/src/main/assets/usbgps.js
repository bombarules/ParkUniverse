/* USB GPS with WAAS for Park Universe on a Windows PC / UMPC (Edge or Chrome).
 *
 * Plug any USB GPS that sends NMEA (u-blox, MediaTek, SiRF, ...). The page talks to it over Web Serial, so it does
 * not need to be a "Windows location sensor". While it has a fix, every part of the app that asks for the location
 * (blue dot, Save GPS spot, Walk a park, photos, visits) gets the USB GPS position instead of the WiFi guess.
 *
 * WAAS (free satellite corrections, built in): on connect the page asks the receiver to use SBAS/WAAS
 * (u-blox UBX-CFG-SBAS, MediaTek PMTK313/301, SiRF PSRF151). A fix that used WAAS (GGA quality 2 / RMC mode D)
 * is saved on the item as props.fix = "waas", the same as T-Deck marks, so its card shows "GPS ±m · WAAS".
 *
 * Not in the Android app (no Web Serial there); the phone keeps using its own GPS.
 */
(function () {
  "use strict";
  if (!("serial" in navigator) || !navigator.geolocation || window.BombaNative) return;

  var geo = navigator.geolocation;
  var orig = { get: geo.getCurrentPosition.bind(geo), watch: geo.watchPosition.bind(geo), clear: geo.clearWatch.bind(geo) };
  var KEY = "pu-usbgps-on";
  var S = { port: null, reader: null, baud: 0, open: false, busy: false, err: "",
    q: 0, sats: 0, hdop: null, alt: null, lat: null, lng: null, t: 0, speed: null, course: null, mode: "",
    gst: null, gstT: 0, fixType: 0, sbasPrns: {}, sbasT: 0, lines: 0, lastLine: 0 };
  var recent = [];                          // fixes handed to the app: {lat, lng, kind, t}
  var watchers = {}, nextId = 900001;

  /* ---------------- position the app sees ---------------- */
  function live() { return S.open && S.q > 0 && S.lat != null && Date.now() - S.t < 3000; }
  function kind() { return S.q === 2 || S.mode === "D" ? "waas" : "gps"; }
  function accuracy() {
    if (S.gst && Date.now() - S.gstT < 3000 && isFinite(S.gst.lat) && isFinite(S.gst.lng)) return Math.max(0.5, Math.sqrt(S.gst.lat * S.gst.lat + S.gst.lng * S.gst.lng));
    var h = S.hdop == null ? 2 : S.hdop; return Math.max(1, h * (kind() === "waas" ? 2.0 : 4.5));
  }
  function position() {
    var acc = +accuracy().toFixed(1);
    var c = { latitude: S.lat, longitude: S.lng, accuracy: acc, altitude: S.alt, altitudeAccuracy: null,
      heading: S.course, speed: S.speed, usbFix: kind() };
    c.toJSON = function () { return { latitude: c.latitude, longitude: c.longitude, accuracy: c.accuracy, altitude: c.altitude, heading: c.heading, speed: c.speed }; };
    return { coords: c, timestamp: S.t, toJSON: function () { return { coords: c.toJSON(), timestamp: S.t }; } };
  }
  function deliver() {
    var p = position();
    recent.push({ lat: S.lat, lng: S.lng, kind: p.coords.usbFix, t: Date.now() }); if (recent.length > 400) recent.splice(0, recent.length - 400);
    Object.keys(watchers).forEach(function (id) { try { watchers[id].ok(p); } catch (e) {} });
  }
  geo.watchPosition = function (ok, err, opt) {
    var id = nextId++, w = { ok: ok, err: err };
    w.nid = orig.watch(function (p) { if (!live()) ok(p); }, function (e) { if (!live() && err) err(e); }, opt);
    watchers[id] = w; if (live()) setTimeout(function () { if (watchers[id]) ok(position()); }, 0);
    return id;
  };
  geo.clearWatch = function (id) { var w = watchers[id]; if (w) { orig.clear(w.nid); delete watchers[id]; } else orig.clear(id); };
  geo.getCurrentPosition = function (ok, err, opt) {
    if (live()) { setTimeout(function () { ok(position()); }, 0); return; }
    orig.get(ok, err, opt);
  };

  /* Which kind of fix (waas / gps) produced these coordinates? Used when an item is saved. */
  function fixFor(lat, lng) {
    if (lat == null || lng == null) return null; var cut = Date.now() - 10 * 60000;
    for (var i = recent.length - 1; i >= 0; i--) { var r = recent[i]; if (r.t < cut) break;
      if (Math.abs(r.lat - lat) < 2e-7 && Math.abs(r.lng - lng) < 2e-7) return r.kind; }
    return null;
  }

  /* ---------------- NMEA ---------------- */
  function nmeaSum(body) { var x = 0; for (var i = 0; i < body.length; i++) x ^= body.charCodeAt(i); return ("0" + x.toString(16).toUpperCase()).slice(-2); }
  function nmea(body) { return "$" + body + "*" + nmeaSum(body) + "\r\n"; }
  function deg(v, h) { if (!v) return null; var d = v.indexOf("."), dd = parseFloat(v.slice(0, d - 2)), mm = parseFloat(v.slice(d - 2)); var x = dd + mm / 60; return h === "S" || h === "W" ? -x : x; }
  function num(v) { return v === "" || v == null ? null : +v; }
  function line(s) {
    s = s.trim(); var m = /^\$([^*$]+)\*([0-9A-Fa-f]{2})$/.exec(s); if (!m) return false;
    if (nmeaSum(m[1]) !== m[2].toUpperCase()) return false;
    S.lines++; S.lastLine = Date.now();
    var f = m[1].split(","), id = f[0].slice(-3);
    if (id === "GGA") {
      S.q = +f[6] || 0; S.sats = +f[7] || 0; S.hdop = num(f[8]); S.alt = num(f[9]);
      if (S.q > 0 && f[2] && f[4]) { S.lat = deg(f[2], f[3]); S.lng = deg(f[4], f[5]); S.t = Date.now(); deliver(); }
      paint();
    } else if (id === "RMC") {
      S.mode = f[12] ? f[12].charAt(0) : ""; var kn = num(f[7]); S.speed = kn == null ? null : kn * 0.514444; S.course = num(f[8]);
    } else if (id === "GST") {
      var la = num(f[6]), lo = num(f[7]); if (la != null && lo != null) { S.gst = { lat: la, lng: lo }; S.gstT = Date.now(); }
    } else if (id === "GSA") {
      S.fixType = +f[2] || 0;
    } else if (id === "GSV") {
      for (var i = 4; i + 3 < f.length; i += 4) { var prn = +f[i];   // SBAS shows as 33-64 (NMEA) or 120-158 (PRN)
        if ((prn >= 33 && prn <= 64) || (prn >= 120 && prn <= 158)) { S.sbasPrns[prn >= 120 ? prn : prn + 87] = Date.now(); S.sbasT = Date.now(); } }
    }
    return true;
  }

  /* ---------------- receiver commands: WAAS on ---------------- */
  function ubx(cls, id, payload) {
    var n = payload.length, b = [0xB5, 0x62, cls, id, n & 255, n >> 8].concat(payload), a = 0, c = 0;
    for (var i = 2; i < b.length; i++) { a = (a + b[i]) & 255; c = (c + a) & 255; }
    return new Uint8Array(b.concat([a, c]));
  }
  function waasCommands() {
    var te = new TextEncoder();
    return [
      ubx(0x06, 0x16, [0x01, 0x07, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00]),  // u-blox 6/7/8: SBAS on, use ranging + corrections + integrity, auto PRN
      ubx(0x06, 0x01, [0xF0, 0x07, 0x01]),                                // u-blox: send NMEA GST (accuracy) every fix
      te.encode(nmea("PMTK313,1")),                                       // MediaTek: search for SBAS satellites
      te.encode(nmea("PMTK301,2")),                                       // MediaTek: use WAAS corrections
      te.encode(nmea("PSRF151,01"))                                       // SiRF: WAAS on
    ];                                                                    // u-blox M9/M10: SBAS is on from the factory
  }
  function sendWaas() {
    if (!S.port || !S.port.writable) return Promise.resolve(false);
    var w = S.port.writable.getWriter(), q = Promise.resolve();
    waasCommands().forEach(function (b) { q = q.then(function () { return w.write(b); }).then(function () { return new Promise(function (r) { setTimeout(r, 120); }); }); });
    return q.then(function () { w.releaseLock(); return true; }, function () { try { w.releaseLock(); } catch (e) {} return false; });
  }

  /* ---------------- serial ---------------- */
  var BAUDS = [9600, 38400, 115200, 4800, 57600, 19200];
  /* Reads NMEA from the port. Resolves `detected` with true at the first good sentence (and keeps reading),
     or false if nothing good arrives within `wait` ms (then stops). `ended` resolves when reading stops. */
  function startReading(port, wait) {
    var reader = port.readable.getReader(), dec = new TextDecoder(), buf = "", good = false, settle;
    S.reader = reader;
    var detected = new Promise(function (r) { settle = r; });
    var stopT = setTimeout(function () { if (!good) { settle(false); try { reader.cancel(); } catch (e) {} } }, wait);
    function pump() {
      return reader.read().then(function (r) {
        if (r.done) return;
        buf += dec.decode(r.value, { stream: true });
        var parts = buf.split(/\r?\n/); buf = parts.pop(); if (buf.length > 512) buf = "";
        parts.forEach(function (l) { if (line(l) && !good) { good = true; clearTimeout(stopT); settle(true); } });
        return pump();
      });
    }
    var ended = pump().catch(function () {}).then(function () { clearTimeout(stopT); settle(good); try { reader.releaseLock(); } catch (e) {} if (S.reader === reader) S.reader = null; });
    return { detected: detected, ended: ended };
  }
  function openAt(port, baud) { return port.open({ baudRate: baud, bufferSize: 4096 }).then(function () { return true; }, function (e) { if (/already open/i.test(String(e && e.message))) return true; throw e; }); }
  function tryBauds(port, i) {
    if (i >= BAUDS.length) return Promise.resolve(null);
    return openAt(port, BAUDS[i]).then(function () { var rd = startReading(port, 2600);
      return rd.detected.then(function (ok) {
        if (ok) return { baud: BAUDS[i], ended: rd.ended };
        return rd.ended.then(function () { return port.close().catch(function () {}); }).then(function () { return tryBauds(port, i + 1); });
      }); });
  }
  function connect(port) {
    if (S.busy) return Promise.resolve(); S.busy = true; S.err = ""; paint("Looking for GPS sentences…");
    return tryBauds(port, 0).then(function (got) {
      S.busy = false; var baud = got && got.baud;
      if (!baud) { S.err = "No GPS data from that device. Is it a GPS? Try unplugging it and plugging it back in."; try { port.close(); } catch (e) {} paint(); return; }
      S.port = port; S.baud = baud; S.open = true; ls(KEY, "1"); paint();
      toast("USB GPS connected. Turning on WAAS…");
      sendWaas().then(function () { paint(); });
      watchEnd(port, got.ended, 0);
    }, function (e) { S.busy = false; S.err = "Couldn’t open the GPS: " + (e && e.message || e); paint(); });
  }
  function watchEnd(port, ended, tries) {     // if reading stops while still connected (USB hiccup), start again; give up after 5 tries
    ended.then(function () {
      if (S.port !== port) return;               // disconnected on purpose
      if (S.open && port.readable && tries < 5) { setTimeout(function () { if (S.port === port && port.readable) watchEnd(port, startReading(port, 1e9).ended, tries + 1); }, 1000); return; }
      S.open = false; S.port = null; S.q = 0; paint(); toast("USB GPS stopped. Back to this device\u2019s location.");
    });
  }
  function disconnect(forget) {
    var p = S.port; S.port = null; S.open = false; S.q = 0; ls(KEY, forget ? "" : ls(KEY));
    var r = S.reader; (r ? r.cancel().catch(function () {}) : Promise.resolve()).then(function () { return p ? p.close().catch(function () {}) : null; })
      .then(function () { if (forget && p && p.forget) return p.forget().catch(function () {}); }).then(function () { paint(); });
  }
  function pick() {
    navigator.serial.requestPort({}).then(connect, function (e) { if (e && e.name !== "NotFoundError") { S.err = String(e.message || e); paint(); } });
  }
  function autoConnect() {
    if (ls(KEY) !== "1" || S.open || S.busy) return;
    navigator.serial.getPorts().then(function (ps) { if (ps.length && !S.open) connect(ps[0]); });
  }
  navigator.serial.addEventListener("connect", function () { setTimeout(autoConnect, 800); });
  navigator.serial.addEventListener("disconnect", function (e) { if (S.port && e.target === S.port) { S.port = null; S.open = false; S.q = 0; paint(); toast("USB GPS unplugged."); } });

  /* ---------------- UI ---------------- */
  function ls(k, v) { try { if (arguments.length > 1) { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } return localStorage.getItem(k); } catch (e) { return null; } }
  function toast(m) { if (window.PU && PU.toast) PU.toast(m, 3500); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  var chip, panel, msg = "";
  function css() {
    var st = document.createElement("style");
    st.textContent = ".ug-chip[hidden],.ug-p[hidden]{display:none!important}.ug-chip{position:fixed;left:12px;bottom:calc(env(safe-area-inset-bottom,0px) + 92px);z-index:40;display:flex;gap:6px;align-items:center;padding:7px 11px;border-radius:999px;border:1px solid var(--line,#3a4a5e);background:rgba(15,23,32,.86);color:#fff;font:700 13px system-ui,sans-serif;cursor:pointer;backdrop-filter:blur(8px)}" +
      ".ug-chip i{width:9px;height:9px;border-radius:50%;background:#64748b;display:inline-block}.ug-chip.waas i{background:#22c55e}.ug-chip.gps i{background:#eab308}.ug-chip.nofix i{background:#ef4444}" +
      ".ug-chip b{color:#22d3ee}.ug-p{position:fixed;inset:0;z-index:60;background:rgba(0,0,0,.5);display:flex;align-items:flex-end;justify-content:center}" +
      ".ug-s{width:min(520px,100%);max-height:88vh;overflow:auto;box-sizing:border-box;background:var(--bg2,#1e2733);color:var(--ink,#fff);border-radius:18px 18px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom,0px));font:15px/1.45 system-ui,sans-serif}" +
      ".ug-s h3{margin:0 0 8px;font-size:19px;display:flex;justify-content:space-between;align-items:center}.ug-s h3 button{border:0;background:none;color:inherit;font-size:22px;cursor:pointer}" +
      ".ug-r{display:flex;justify-content:space-between;gap:10px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,.08)}.ug-r span{color:var(--mut,#9fb0c4)}.ug-r b{text-align:right}" +
      ".ug-a{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.ug-a button{flex:1 1 140px;padding:11px 12px;border-radius:12px;border:1px solid var(--line,#3a4a5e);background:rgba(255,255,255,.07);color:inherit;font:700 14px system-ui,sans-serif;cursor:pointer}" +
      ".ug-a .go{background:linear-gradient(90deg,#14b8a6,#22d3ee);color:#04252b;border:0}.ug-n{color:var(--mut,#9fb0c4);font-size:13.5px;margin-top:10px}.ug-e{color:#fca5a5;margin-top:8px}" +
      ".ug-r .ug-good,.ug-good{color:#4ade80}.ug-r .ug-ok,.ug-ok{color:#facc15}.ug-r .ug-bad,.ug-bad{color:#f87171}";
    document.head.appendChild(st);
  }
  function sbasList() { var cut = Date.now() - 60000; return Object.keys(S.sbasPrns).filter(function (k) { return S.sbasPrns[k] > cut; }); }
  function paint(note) {
    if (note != null) msg = note; else if (!S.busy) msg = "";
    if (chip) {
      chip.hidden = !(S.open || S.busy);
      var k = S.open ? (live() ? kind() : "nofix") : "";
      chip.className = "ug-chip " + k;
      chip.innerHTML = "<i></i>" + (S.busy ? "USB GPS…" : !live() ? "USB GPS · no fix" : "USB GPS <b>±" + accuracy().toFixed(1) + " m</b>" + (k === "waas" ? " · WAAS" : ""));
    }
    if (panel && !panel.hidden) drawPanel();
  }
  function row(a, b) { return '<div class="ug-r"><span>' + esc(a) + "</span><b>" + b + "</b></div>"; }
  function drawPanel() {
    var s = panel.querySelector(".ug-s"), h = '<h3>🛰 USB GPS <button aria-label="Close">✕</button></h3>';
    if (!S.open) {
      h += '<div class="ug-n" style="margin-top:0">Plug a USB GPS into this computer, then tap <b>Connect USB GPS</b> and pick it from the list ' +
        "(it may be called “USB Serial”, “u-blox GNSS” or a COM port). Any GPS that sends NMEA works; it doesn’t need a Windows driver.</div>";
      if (msg) h += '<div class="ug-n">' + esc(msg) + "</div>";
    } else {
      var k = kind(), fixTxt = !live() ? '<span class="ug-bad">No fix yet</span>' : k === "waas" ? '<span class="ug-good">WAAS (corrected)</span>' : '<span class="ug-ok">' + (S.fixType === 2 ? "2D" : "3D") + " GPS</span>",
        acc = live() ? accuracy() : null, src = S.gst && Date.now() - S.gstT < 3000 ? "from the receiver" : "estimated from HDOP",
        sb = sbasList();
      h += row("Fix", fixTxt);
      h += row("Accuracy", acc == null ? "—" : '<span class="' + (acc <= 3 ? "ug-good" : acc <= 8 ? "ug-ok" : "ug-bad") + '">±' + acc.toFixed(1) + " m</span> <small style=\"color:var(--mut,#9fb0c4);font-weight:500\">" + src + "</small>");
      h += row("Satellites used", S.sats || "—");
      h += row("HDOP", S.hdop == null ? "—" : S.hdop.toFixed(1));
      h += row("WAAS satellites heard", sb.length ? sb.map(function (p) { return "PRN " + p; }).join(", ") : '<span style="color:var(--mut,#9fb0c4)">none yet</span>');
      if (live()) h += row("Position", S.lat.toFixed(7) + ", " + S.lng.toFixed(7));
      h += row("Connection", S.baud + " baud · " + S.lines + " sentences");
      h += '<div class="ug-n">WAAS (free satellite corrections, built in) is turned on each time the GPS connects. Outdoors it usually kicks in ' +
        "1–5 minutes after the first fix; the WAAS satellites sit low in the southern sky, so give the GPS a clear view south. " +
        "While connected, Save GPS spot, Walk a park, photos and the blue dot all use this GPS, and items saved with a WAAS fix show “GPS ±m · WAAS”.</div>";
    }
    if (S.err) h += '<div class="ug-e">' + esc(S.err) + "</div>";
    h += '<div class="ug-a">' + (S.open ? '<button id="ugW">Turn WAAS on again</button><button id="ugD">Disconnect</button><button id="ugF">Forget this GPS</button>'
      : '<button id="ugC" class="go"' + (S.busy ? " disabled" : "") + ">" + (S.busy ? "Connecting…" : "Connect USB GPS") + "</button>") + "</div>";
    s.innerHTML = h;
    s.querySelector("h3 button").onclick = close;
    var b;
    if ((b = s.querySelector("#ugC"))) b.onclick = pick;
    if ((b = s.querySelector("#ugD"))) b.onclick = function () { ls(KEY, ""); disconnect(false); };
    if ((b = s.querySelector("#ugF"))) b.onclick = function () { disconnect(true); };
    if ((b = s.querySelector("#ugW"))) b.onclick = function () { sendWaas().then(function (ok) { toast(ok ? "WAAS turned on." : "Couldn’t send to the GPS."); }); };
  }
  var tick = null;
  function open() { if (!panel) return; panel.hidden = false; drawPanel(); clearInterval(tick); tick = setInterval(function () { if (!panel.hidden) drawPanel(); }, 1000); }
  function close() { panel.hidden = true; clearInterval(tick); }
  function ui() {
    css();
    chip = document.createElement("button"); chip.type = "button"; chip.hidden = true; chip.onclick = open; document.body.appendChild(chip);
    panel = document.createElement("div"); panel.className = "ug-p"; panel.hidden = true; panel.innerHTML = '<div class="ug-s" role="dialog" aria-label="USB GPS"></div>';
    panel.onclick = function (e) { if (e.target === panel) close(); }; document.body.appendChild(panel);
    var menu = document.getElementById("menu"), before = document.getElementById("mHome");
    if (menu) { var mb = document.createElement("button"); mb.id = "mUsbGps"; mb.setAttribute("role", "menuitem"); mb.innerHTML = "<i>&#128752;</i>USB GPS (WAAS)&hellip;";
      mb.onclick = function () { menu.hidden = true; open(); }; menu.insertBefore(mb, before || null); }
    paint(); autoConnect();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ui); else ui();

  window.PUUsbGps = { fixFor: fixFor, live: live, open: open, state: function () { return S; }, _line: line, _waas: waasCommands };
})();
