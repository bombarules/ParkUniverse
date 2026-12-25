/* Park Universe: handheld layout and keyboard shortcuts (v2.46.0).
 *
 * Handheld layout: on short, wide screens (a UMPC like the UB02, a phone held sideways) the dock becomes a slim
 * row, the round buttons shrink, and the menu, park card and Work/Assets sheets open as side panels so the map
 * stays visible. Menu > Layout switches it Auto / On / Off. H hides the dock and buttons for a full-screen map.
 *
 * Keyboard (when you're not typing in a box):
 *   / search places   M menu   P Places   F Fly over   A Assets   W Work   L Live   1-6 dock buttons
 *   D What's due   S Storm   T QR tags   G USB GPS   C my location   V whole community
 *   arrows move the map (Shift = farther)   + / - zoom   H hide/show bars   Esc close   ? this list
 * In the menu and lists, Up/Down move between items and Enter opens one.
 */
(function () {
  "use strict";
  var KEY = "pu-handheld";                  // "auto" | "on" | "off"
  var root = document.documentElement;
  function $(id) { return document.getElementById(id); }
  function ls(k, v) { try { if (arguments.length > 1) localStorage.setItem(k, v); return localStorage.getItem(k); } catch (e) { return null; } }
  function mode() { var m = ls(KEY); return m === "on" || m === "off" ? m : "auto"; }
  function shortWide() { return window.innerHeight <= 620 && window.innerWidth >= window.innerHeight * 1.3; }
  function active() { var m = mode(); return m === "on" || (m === "auto" && shortWide()); }

  /* ---------------- layout ---------------- */
  var css = document.createElement("style");
  css.textContent = [
    /* slim dock: icon and label side by side */
    /* the bar stays above the Mapbox logo and credits, which must stay visible */
    "html.hh .dock{bottom:25px!important;padding:4px;gap:2px;border-radius:18px;width:auto;max-width:calc(100% - 16px)}",
    "html.hh .dock button{flex:0 0 auto;flex-direction:row;gap:6px;padding:6px 11px;border-radius:14px;font-size:12.5px}",
    "html.hh .dock button i{font-size:18px}html.hh .dock i[data-3d] .i3d{width:20px;height:20px}",
    "html.hh .dock .bdg{position:static;margin-left:2px}",
    /* smaller round buttons */
    "html.hh .top{padding-top:8px}html.hh .rcol{gap:6px}",
    "html.hh .rbtn{width:38px;height:38px;border-radius:12px;font-size:17px}",
    "html.hh .brand:not(.open){padding:6px;border-radius:12px}",
    "html.hh #qaBtn{width:38px;height:38px;border-radius:12px;font-size:21px;bottom:calc(var(--dockH,69px) + 5px)}",
    /* menu: full-height panel on the right */
    "html.hh .menu{top:8px!important;bottom:8px!important;right:56px!important;left:auto!important;margin:0!important;width:min(340px,calc(100% - 72px))!important;max-height:none!important;overflow:auto}",
    "html.hh .menu button{padding:9px 12px;font-size:14.5px}",
    /* park / item card: panel on the left, under the logo */
    "html.hh .card{left:8px!important;right:auto!important;top:58px!important;bottom:auto!important;margin:0!important;width:min(460px,48vw)!important;max-width:none!important;max-height:calc(100% - 58px - var(--dockH,52px) - 8px)!important;zoom:1!important}",
    /* Places, Work and Assets sheets: tall panel on the left */
    "html.hh .sheet,html.hh .as-sheet{top:8px!important;bottom:calc(var(--dockH,52px) + 4px)!important;left:8px!important;right:auto!important;height:auto!important;max-height:none!important;width:min(480px,50vw)!important;max-width:none!important;border-radius:20px!important;margin:0!important;padding-top:0!important}",
    "html.hh .drawer{top:8px;bottom:calc(var(--dockH,52px) + 4px)}",
    /* bars hidden (H) */
    "html.hb .dock,html.hb .top .rcol,html.hb #brand{display:none!important}",
    ".hb-show{position:fixed;right:10px;bottom:10px;z-index:7;width:40px;height:40px;border-radius:12px;border:1px solid var(--line,#d6dfd3);font-size:18px;display:none}",
    "html.hb .hb-show{display:grid;place-items:center}",
    /* shortcuts list */
    ".kb-help{position:fixed;inset:0;z-index:40;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;padding:10px}",
    ".kb-help>div{max-width:640px;width:100%;max-height:100%;overflow:auto;border-radius:20px;padding:14px 18px;box-sizing:border-box}",
    ".kb-help h3{margin:0 0 8px;font-size:18px}.kb-help table{width:100%;border-collapse:collapse;font-size:14px}",
    ".kb-help td{padding:4px 6px;vertical-align:top}.kb-help td:first-child{white-space:nowrap;width:1%}",
    ".kb-help kbd{display:inline-block;min-width:20px;text-align:center;padding:1px 6px;margin:1px 2px 1px 0;border:1px solid var(--line,#d6dfd3);border-bottom-width:2px;border-radius:6px;font:700 12.5px system-ui,sans-serif;background:rgba(255,255,255,.6)}",
    ".kb-help .cols{display:grid;grid-template-columns:1fr 1fr;gap:0 18px}@media (max-width:560px){.kb-help .cols{grid-template-columns:1fr}}",
    ".kb-help p{margin:8px 0 0;color:var(--mut,#5f6f62);font-size:13px}",
    /* keyboard focus you can see */
    "html.kb :focus-visible{outline:3px solid var(--acc,#2f5d3a);outline-offset:2px}"
  ].join("");
  document.head.appendChild(css);

  var last = null;
  function apply() {
    var on = active();
    if (on === last) return;
    last = on;
    root.classList.toggle("hh", on);
    if (!on) root.classList.remove("hb");
    // let the app re-measure the dock (it sizes the card and menu from it)
    setTimeout(function () { window.dispatchEvent(new Event("resize")); }, 30);
    label();
  }
  window.addEventListener("resize", apply);
  window.addEventListener("orientationchange", function () { setTimeout(apply, 200); });

  /* ---------------- menu items ---------------- */
  function label() { var t = $("mHHT"); if (t) t.textContent = "Layout: " + { auto: "Handheld when it fits", on: "Handheld", off: "Standard" }[mode()]; }
  function addMenu() {
    var menu = $("menu"), anchor = $("mHome");
    if (!menu || $("mHH")) return;
    var b = document.createElement("button"); b.id = "mHH"; b.setAttribute("role", "menuitem");
    b.innerHTML = '<i>&#128241;</i><span id="mHHT"></span>';
    b.onclick = function () { var n = { auto: "on", on: "off", off: "auto" }[mode()]; ls(KEY, n); last = null; apply(); label(); };
    menu.insertBefore(b, anchor || null);
    if (!(matchMedia("(hover:none)").matches && matchMedia("(pointer:coarse)").matches)) {
      var k = document.createElement("button"); k.id = "mKeys"; k.setAttribute("role", "menuitem");
      k.innerHTML = "<i>&#9000;</i>Keyboard shortcuts <small style=\"margin-left:auto;color:var(--mut)\">?</small>";
      k.onclick = function () { menu.hidden = true; help(); };
      menu.insertBefore(k, anchor || null);
    }
    label();
  }

  /* ---------------- hide / show bars ---------------- */
  var showBtn;
  function toggleBars() {
    root.classList.toggle("hb");
    if (window.PU && PU.toast) PU.toast(root.classList.contains("hb") ? "Bars hidden. Press H or tap \u25b4 to bring them back." : "Bars back.", 2200);
  }

  /* ---------------- shortcuts ---------------- */
  function click(id) { var e = $(id); if (e) e.click(); return !!e; }
  function go(hash) {
    if (location.hash === hash) history.replaceState(null, "", location.pathname + location.search);
    location.hash = hash;
  }
  function map() { return window.PU && PU.map ? PU.map() : null; }
  // (offsetParent is null for position:fixed panels, so check the box instead)
  function visible(el) { return !!el && !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden"; }
  function openPanel() {
    // the panel whose items arrow keys should move through, topmost first
    var ids = ["menu", "opSheet", "asList", "asSheet", "sheet", "drawer", "card"];
    for (var i = 0; i < ids.length; i++) { var e = $(ids[i]); if (visible(e)) return e; }
    return null;
  }
  function items(panel) {
    var list = [].slice.call(panel.querySelectorAll("button, a[href], [role=button], .row, input, select"));
    if (panel.id === "menu") list = list.filter(function (e) { return e.id !== "menuX"; });
    return list.filter(function (e) {
      if (e.disabled || !visible(e)) return false;
      if (e.classList.contains("row") && !e.hasAttribute("tabindex")) e.tabIndex = 0;
      return true;
    });
  }
  function moveFocus(dir) {
    var p = openPanel(); if (!p) return false;
    var list = items(p); if (!list.length) return false;
    var i = list.indexOf(document.activeElement);
    var n = i < 0 ? (dir > 0 ? 0 : list.length - 1) : Math.max(0, Math.min(list.length - 1, i + dir));
    list[n].focus(); if (list[n].scrollIntoView) list[n].scrollIntoView({ block: "nearest" });
    return true;
  }
  function dockButton(n) { var b = document.querySelectorAll(".dock > button")[n]; if (b) b.click(); }
  function typing(t) { return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)); }

  document.addEventListener("keydown", function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    if (document.body.classList.contains("gated")) return;
    var t = e.target, k = e.key;
    if ($("kbHelp")) { closeHelp(); if (k !== "?") { e.preventDefault(); return; } }
    if (typing(t)) {
      // from the search box, Down goes into the results
      if (k === "ArrowDown" && (t.id === "q" || t.type === "search")) { var p = openPanel(); if (p) { var all = items(p), rows = all.filter(function (x) { return x.classList.contains("row") || x.classList.contains("op-row"); }), l = rows.length ? rows : all.filter(function (x) { return x !== t && x.tagName !== "INPUT"; }); if (l.length) { e.preventDefault(); l[0].focus(); } } }
      return;
    }
    // the map itself already handles arrows and +/- when it has focus
    if (t && t.classList && t.classList.contains("mapboxgl-canvas") && /^(Arrow|\+|-|=|_)/.test(k)) return;
    root.classList.add("kb");
    // inside the menu or a list: arrows move between items
    if ((k === "ArrowDown" || k === "ArrowUp") && openPanel() && openPanel().id !== "card") { if (moveFocus(k === "ArrowDown" ? 1 : -1)) { e.preventDefault(); return; } }
    if (k === "Enter" && t && t.classList && t.classList.contains("row") && t.tagName !== "BUTTON") { e.preventDefault(); t.click(); return; }
    var m = map(), step = e.shiftKey ? 360 : 120, done = true;
    switch (k) {
      case "/": click("dPlaces"); setTimeout(function () { var q = $("q"); if (q) q.focus(); }, 80); break;
      case "m": case "M": click("bMenu"); setTimeout(function () { if (visible($("menu"))) moveFocus(1); }, 60); break;
      case "p": case "P": click("dPlaces"); break;
      case "f": case "F": click("dFly"); break;
      case "a": case "A": click("dAssets"); break;
      case "w": case "W": click("dWork"); break;
      case "l": case "L": click("dLive"); break;
      case "d": case "D": go("#due"); break;
      case "s": case "S": go("#storm"); break;
      case "t": case "T": go("#tags"); break;
      case "g": case "G": if (window.PUUsbGps) PUUsbGps.open(); else if (window.PU && PU.toast) PU.toast("USB GPS works in Edge or Chrome on a computer."); break;
      case "c": case "C": click("bMe"); break;
      case "v": case "V": click("bView"); break;
      case "h": case "H": toggleBars(); break;
      case "?": help(); break;
      case "+": case "=": if (m) m.zoomIn(); break;
      case "-": case "_": if (m) m.zoomOut(); break;
      case "ArrowLeft": if (m) m.panBy([-step, 0], { duration: 200 }); break;
      case "ArrowRight": if (m) m.panBy([step, 0], { duration: 200 }); break;
      case "ArrowUp": if (m) m.panBy([0, -step], { duration: 200 }); break;
      case "ArrowDown": if (m) m.panBy([0, step], { duration: 200 }); break;
      default:
        if (/^[1-9]$/.test(k)) dockButton(+k - 1); else done = false;
    }
    if (done) e.preventDefault();
  });
  document.addEventListener("pointerdown", function () { root.classList.remove("kb"); }, true);

  /* ---------------- shortcuts list ---------------- */
  var ROWS = [
    [["/"], "Search places"], [["M"], "Map menu"], [["P"], "Places"], [["F"], "Fly over"],
    [["A"], "Assets"], [["W"], "Work"], [["L"], "Live"], [["1", "\u2013", "6"], "Dock buttons in order"],
    [["D"], "What's due"], [["S"], "Storm check-offs"], [["T"], "Print QR tags"], [["G"], "USB GPS (WAAS)"],
    [["C"], "Show where I am"], [["V"], "Whole community"], [["\u2190", "\u2191", "\u2192", "\u2193"], "Move the map (Shift = farther)"],
    [["+", "\u2212"], "Zoom in / out"], [["H"], "Hide / show the bars"], [["Esc"], "Close"],
    [["\u2191", "\u2193", "Enter"], "In the menu and lists: move and open"], [["?"], "This list"]
  ];
  function help() {
    if ($("kbHelp")) return closeHelp();
    var d = document.createElement("div"); d.className = "kb-help"; d.id = "kbHelp";
    var half = Math.ceil(ROWS.length / 2), col = function (rs) { return "<table>" + rs.map(function (r) { return "<tr><td>" + r[0].map(function (x) { return "<kbd>" + x + "</kbd>"; }).join("") + "</td><td>" + r[1] + "</td></tr>"; }).join("") + "</table>"; };
    d.innerHTML = '<div class="glass" role="dialog" aria-label="Keyboard shortcuts"><h3>Keyboard shortcuts</h3><div class="cols">' + col(ROWS.slice(0, half)) + col(ROWS.slice(half)) +
      "</div><p>Shortcuts work when you're not typing in a box. Menu \u22ee \u2192 Layout switches the handheld layout (now: " + (active() ? "on" : "off") + "). Press any key to close.</p></div>";
    d.onclick = closeHelp;
    document.body.appendChild(d);
  }
  function closeHelp() { var d = $("kbHelp"); if (d) d.remove(); }

  function init() {
    showBtn = document.createElement("button"); showBtn.className = "hb-show glass"; showBtn.setAttribute("aria-label", "Show the bars"); showBtn.innerHTML = "&#9652;";
    showBtn.onclick = toggleBars; document.body.appendChild(showBtn);
    addMenu();
    // ops.js adds its menu items later; keep ours in place before Home screen settings
    setTimeout(addMenu, 1500);
    apply();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.PUHandheld = { active: active, apply: function () { last = null; apply(); }, help: help };
})();
