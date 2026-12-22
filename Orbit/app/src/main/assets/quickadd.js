/* Park Universe v2.36.0: one ➕ button on the map for the things you add most.
 * Report a problem, a task, a map item, or a snow storm (only in snow season, when none is running).
 * Each one starts at the park whose card is open, or the park you're standing in (within 400 m), so there's less to fill in. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  function O() { return window.PUOps || {}; }
  function ro() { var u = O().util; return u && u.ro ? u.ro() : false; }
  function here() {
    var PU = window.PU, A = window.PUAssets; if (!PU) return "";
    var i = PU.selected ? PU.selected() : -1; if (i != null && i >= 0 && PU.PL[i]) return PU.PL[i].n;
    var m = A && A.me && A.me(); if (!m || !A.meters) return "";
    var best = "", bd = 400; PU.PL.forEach(function (p) { var d = A.meters([m.lng, m.lat], p.ll); if (d < bd) { bd = d; best = p.n; } }); return best;
  }
  function snowSeason() { var d = new Date(), md = (d.getMonth() + 1) * 100 + d.getDate(); return md >= 1001 || md <= 430; }
  function items() {
    var park = here(), o = O(), out = [];
    out.push(["\ud83d\udcdd", "Report a problem", park ? "At " + park : "Pick the place on the report", function () {
      location.href = "apps/field-reports.html#new=" + encodeURIComponent(park && o.frName ? o.frName(park) : park || "Other"); }]);
    if ((window.BombaNative && BombaNative.listen) || window.SpeechRecognition || window.webkitSpeechRecognition)
      out.push(["\ud83c\udfa4", "Speak a report", "Say what\u2019s wrong and where", function () {
        location.href = "apps/field-reports.html#new=" + encodeURIComponent(park && o.frName ? o.frName(park) : park || "Other") + "&voice=1"; }]);
    if (!ro()) {
      out.push(["\ud83d\udd27", "Task", park ? "For " + park : "Something that needs doing", function () { if (o.newTaskScreen) o.newTaskScreen({ park: park }); }]);
      out.push(["\ud83d\udccd", "Add to the map", "A bench, tree, backflow, sign\u2026 with a photo", function () { if (window.PUAssets) PUAssets.startAdd(park ? { park: park } : {}); }]);
      if (snowSeason() && !(o.activeStormId && o.activeStormId()))
        out.push(["\u2744\ufe0f", "Start a snow storm", "Check places off as they\u2019re cleared", function () {
          o.startStorm("Storm " + new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" })).then(function () { o.open("storm"); }, function () {}); }]);
    }
    return out;
  }
  function close() { var m = $("qaMenu"); if (m) m.remove(); var b = $("qaBtn"); if (b) b.setAttribute("aria-expanded", "false"); }
  function open() {
    if ($("qaMenu")) { close(); return; }
    var m = document.createElement("div"); m.id = "qaMenu"; m.setAttribute("role", "menu");
    items().forEach(function (x) {
      var r = document.createElement("button"); r.setAttribute("role", "menuitem");
      r.innerHTML = "<i></i><span><b></b><small></small></span>";
      r.querySelector("i").textContent = x[0]; r.querySelector("b").textContent = x[1]; r.querySelector("small").textContent = x[2];
      r.onclick = function () { close(); x[3](); }; m.appendChild(r);
    });
    var bg = document.createElement("div"); bg.className = "qa-bg"; bg.onclick = close; m.appendChild(bg);
    document.body.appendChild(m); $("qaBtn").setAttribute("aria-expanded", "true");
  }
  var css = "#qaBtn{position:fixed;right:12px;bottom:calc(var(--dockH,84px) + 12px);z-index:5;width:42px;height:42px;border-radius:13px;border:0;background:var(--acc,#2f5d3a);color:#fff;font-size:24px;font-weight:400;line-height:1;box-shadow:0 4px 12px rgba(0,0,0,.22);display:flex;align-items:center;justify-content:center}" +
    "#qaBtn[aria-expanded=true]{transform:rotate(45deg)}#card:not([hidden])~#qaBtn{display:none}" +
    ".gated #qaBtn,.touring #qaBtn,.placing #qaBtn,.layering #qaBtn,.walking #qaBtn,.gated #qaMenu{display:none}" +
    "#qaMenu{position:fixed;left:0;right:0;margin:0 auto;bottom:calc(var(--dockH,84px) + 62px);z-index:7;display:flex;flex-direction:column;gap:6px;width:min(300px,calc(100% - 28px))}" +
    "#qaMenu>button{display:flex;align-items:center;gap:12px;text-align:left;padding:10px 14px;border:0;border-radius:16px;background:var(--glass2,#fff);color:var(--ink,#1b2a1f);box-shadow:0 6px 18px rgba(0,0,0,.18);font:inherit;position:relative;z-index:2}" +
    "#qaMenu>button i{font-style:normal;font-size:24px;width:30px;text-align:center}#qaMenu>button i img{width:30px;height:30px}#qaMenu b{display:block;font-size:15px}#qaMenu small{display:block;font-size:12.5px;color:var(--mut,#5b6b5f)}" +
    "#qaMenu .qa-bg{position:fixed;inset:0;z-index:1;background:rgba(0,0,0,.15)}";
  function init() {
    if ($("qaBtn") || !document.querySelector(".dock")) return;
    var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    var b = document.createElement("button"); b.id = "qaBtn"; b.textContent = "+"; b.setAttribute("aria-label", "Add"); b.setAttribute("aria-expanded", "false"); b.onclick = open;
    document.body.appendChild(b);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.PUQuickAdd = { open: open, close: close, here: here };
})();
