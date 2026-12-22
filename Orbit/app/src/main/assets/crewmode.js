/* Park Universe v2.41.0: the crew page is Park Pool Check itself (its own repo: bombarules/PhoneParkPoolCheck; the copy in parkpoolcheck/
 * is refreshed by the build). It uses this app's sign-in, and its "Map" button comes back here.
 *  - Open it: Work > Park Check. To make it the first page on a phone: the switch in Park Check (More > Settings > Start on this page),
 *    or open the app link with #crew once. index.html jumps there at startup (LS "pu-crew-mode"), once per launch, so Map always works.
 * (v2.40 had a four-button page here; repeating rounds are ticked on the task screen now.) */
(function () {
  "use strict";
  var O = window.PUOps, PAGE = "parkpoolcheck/index.html"; if (!O || !O.addTile) return;
  function go() { try { sessionStorage.setItem("pu-started", "1"); } catch (e) {} location.href = PAGE; }
  O.addTile({ id: "crewmode", icon: "✅", title: "Park Check", at: 0, sub: function () { return "Check in, safety checks, pools, storm"; }, open: go });
  function hash() { if (location.hash !== "#crew") return; try { history.replaceState(null, "", location.pathname + location.search); localStorage.setItem("pu-crew-mode", "true"); } catch (e) {}
    if (localStorage.getItem("pu-auth")) go(); }
  window.addEventListener("hashchange", hash); hash();
})();
