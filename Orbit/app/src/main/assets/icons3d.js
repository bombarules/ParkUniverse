/* Park Universe: picture icons (v2.26.0).
 * Swaps the plain symbols on the dock, the park card tabs, the Work tiles and the ⋮ menu
 * for 3D picture icons (Microsoft Fluent Emoji 3D, MIT license, see icons/3d/LICENSE-fluentui-emoji.txt).
 * Anything without a picture keeps its symbol. */
(function () {
  "use strict";
  var DIR = "icons/3d/";
  var BY_CHAR = {
    "⏰": "due", "🔧": "tasks", "❄": "snow", "💧": "water", "🏊": "swim",
    "📷": "camera", "🏷": "label", "📄": "page", "📝": "memo", "🕑": "stopwatch",
    "🌇": "sunset", "📦": "package", "💾": "floppy", "🌟": "star", "📈": "chart",
    "➕": "plus", "🧭": "compass", "🏕": "camping", "🔁": "repeat", "📨": "envelope",
    "📍": "pin", "🌳": "tree", "⚾": "baseball", "⬇": "down", "☑": "check", "🕘": "clock"
  };
  var BY_ID = { dPlaces: "map", dFly: "plane", dAssets: "pin", dApps: "toolbox", dLive: "antenna", dWork: "check", hub_pooldata: "wave",
    mSat: "map", mLight: "moon", m3d: "tree", mSync: "cloud", mWork: "check", mLayers: "dividers", mDl: "down", mOff: "floppy",
    mCopy: "clipboard", mHome: "house", mUpd: "up", mUsbGps: "satellite" };
  function key(t) { return String(t || "").replace(/[︎️\s]/g, ""); }
  function swap(i) {
    if (!i || i.getAttribute("data-3d")) return;
    var host = i.parentNode, name = (host && BY_ID[host.id]) || BY_CHAR[key(i.textContent)];
    if (!name) return;
    i.setAttribute("data-3d", name);
    i.innerHTML = '<img class="i3d" alt="" draggable="false" src="' + DIR + name + '.png">';
  }
  function scan(root) {
    (root || document).querySelectorAll(".dock button > i, .lytabs button > i, .op-tile > i, #menu > button > i, #qaMenu > button > i").forEach(swap);
  }
  var css = document.createElement("style");
  css.textContent =
    "i[data-3d]{font-style:normal;display:flex;align-items:center;justify-content:center;filter:none!important;opacity:1!important}" +
    ".i3d{display:block;object-fit:contain;pointer-events:none}" +
    ".dock i[data-3d] .i3d{width:28px;height:28px}" +
    ".lytabs i[data-3d] .i3d{width:26px;height:26px}" +
    "#qaMenu i[data-3d] .i3d{width:30px;height:30px}#menu i[data-3d]{width:28px}#menu i[data-3d] .i3d{width:24px;height:24px}" +
    ".op-tile i[data-3d]{width:46px;height:46px;border-radius:14px;background:rgba(47,93,58,.08);margin-bottom:4px}" +
    ".op-tile i[data-3d] .i3d{width:34px;height:34px}";
  document.head.appendChild(css);
  var queued = false;
  function later() { if (queued) return; queued = true; requestAnimationFrame(function () { queued = false; scan(document); }); }
  scan(document);
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
})();
