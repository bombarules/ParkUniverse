/* Park Universe: Pool data from Pool Check (the T-Deck Plus pool program)
 * Pool Check's ParkUniverse.csv is loaded into the items table (PoolCheck repo: tools/pool_to_sql.py) as
 * records in the "work" layer: poolread, poollog, poolcheck, poolvisit, poolfilter, poolwater, poolcount, poolstatus.
 * They sync to the team like tasks do and are never pins on the map. This file shows them:
 * a "Pool data" tile in Work, and a "Pool data" button on each pool's card.
 *
 * Needs: window.PU (index.html), window.PUAssets (assets.js), window.PUOps (ops.js).
 */
(function () {
  "use strict";
  var A = window.PUAssets, PU = window.PU, O = window.PUOps;
  if (!A || !PU || !O || !O.ui) return;
  var U = O.util, UI = O.ui, esc = U.esc, plural = U.plural;
  var KINDS = ["poolread", "poollog", "poolcheck", "poolvisit", "poolfilter", "poolwater", "poolcount", "poolstatus"];
  var RANGE = { fc: [1, 5], ph: [7.2, 7.8], cc: 0.4 };   /* same defaults as Pool Check and PoolCommand */

  function recs(park) { return A.all().filter(function (a) { return KINDS.indexOf(a.type) >= 0 && (!park || a.park === park); }); }
  function pools() { return PU.PL.filter(function (p) { return p.pool; }).map(function (p) { return p.n; }).sort(); }
  function newest(list) { return list.slice().sort(function (x, y) { return (y.created || 0) - (x.created || 0); }); }
  function num(v) { return v == null || v === "" || isNaN(+v) ? null : +v; }
  function rate(k, v) { v = num(v); if (v == null) return ""; if (k === "fc") return v < RANGE.fc[0] || v > RANGE.fc[1] * 2 ? "late" : v > RANGE.fc[1] ? "soon" : "ok";
    if (k === "ph") return v < RANGE.ph[0] - .2 || v > RANGE.ph[1] + .2 ? "late" : v < RANGE.ph[0] || v > RANGE.ph[1] ? "soon" : "ok";
    if (k === "cc") return v > RANGE.cc * 1.5 ? "late" : v > RANGE.cc ? "soon" : "ok"; return ""; }
  function pill(k, label, v) { v = num(v); return v == null ? "" : '<span class="when ' + rate(k, v) + '">' + label + " " + v + "</span>"; }
  function stamp(t) { if (!t) return ""; var d = new Date(t); return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }); }
  function ago(t) { if (!t) return "never"; var m = Math.round((Date.now() - t) / 6e4); if (m < 60) return m + " min ago"; var h = Math.round(m / 60); if (h < 48) return h + " h ago"; return Math.round(h / 24) + " days ago"; }

  function summary(park) {
    var all = recs(park), st = all.filter(function (a) { return a.type === "poolstatus"; })[0], rd = newest(all.filter(function (a) { return a.type === "poolread"; }))[0];
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var inc = all.filter(function (a) { return a.type === "poollog" && /Incident|Rescue|First aid/.test(a.label || "") && a.created >= today.getTime() - 6 * 864e5; }).length;
    return { status: st ? (st.cond || "") : "", read: rd, inc: inc, any: all.length };
  }
  function row(icon, title, sub, right, onclick) {
    var r = document.createElement("button"); r.className = "op-row";
    r.innerHTML = '<span style="font-size:24px;width:32px;text-align:center;flex:none">' + icon + '</span><span style="flex:1;min-width:0"><b></b><small></small></span>' + (right || "");
    r.querySelector("b").textContent = title; r.querySelector("small").textContent = sub; if (onclick) r.onclick = onclick; return r;
  }

  /* all pools */
  function screenAll() {
    UI.title("Pool data"); var b = UI.body();
    b.innerHTML = '<p class="mut" style="font-size:13px;margin:0 0 6px">From Pool Check on the T-Deck. Send its ParkUniverse.csv to Claude to load new data.</p><div id="pdRows"></div>';
    var box = document.getElementById("pdRows");
    pools().forEach(function (n) { var s = summary(n), r = s.read, p = (r && r.props) || {};
      box.appendChild(row("🏊", n, (s.status ? s.status + " · " : "") + (r ? "tested " + ago(r.created) : s.any ? "no readings" : "no Pool Check data yet") + (s.inc ? " · " + plural(s.inc, "incident") + " this week" : ""),
        r ? pill("fc", "Cl", p.fc) + " " + pill("ph", "pH", p.ph) : "", function () { UI.push(screenPool(n)); })); });
  }

  /* one pool */
  var SECTIONS = [["poolread", "Readings"], ["poollog", "Log, parts and incidents"], ["poolcheck", "Opening checks"], ["poolfilter", "Filter and flow"],
                  ["poolwater", "Water balance"], ["poolcount", "Bather counts"], ["poolvisit", "Visits"]];
  var pdTab = "poolread";
  function screenPool(park) { return function () {
    UI.title(park); var b = UI.body(), all = recs(park), s = summary(park), r = s.read, p = (r && r.props) || {};
    b.innerHTML = '<div class="op-note" id="pdTop"></div><div class="chips" id="pdChips" style="margin:6px 0"></div><div id="pdRows"></div>';
    document.getElementById("pdTop").innerHTML = "<b>" + esc(s.status || "Status unknown") + "</b>" + (r ? " · last tested " + esc(stamp(r.created)) + "<br>" + pill("fc", "Free Cl", p.fc) + " " + pill("cc", "Comb Cl", p.cc) + " " + pill("ph", "pH", p.ph) + (num(p.temp) != null ? " " + p.temp + "°F" : "") : "<br>No readings yet");
    SECTIONS.forEach(function (sec) { var n = all.filter(function (a) { return a.type === sec[0]; }).length; if (!n && sec[0] !== "poolread") return;
      var c = document.createElement("button"); c.textContent = sec[1] + " " + n; c.setAttribute("aria-pressed", pdTab === sec[0]); c.onclick = function () { pdTab = sec[0]; UI.redraw(); }; document.getElementById("pdChips").appendChild(c); });
    var list = newest(all.filter(function (a) { return a.type === pdTab; })).slice(0, 200), box = document.getElementById("pdRows");
    if (!list.length) { box.innerHTML = '<div class="empty">Nothing here yet.</div>'; return; }
    list.forEach(function (a) { var q = a.props || {}, by = q.by ? " · " + q.by : "";
      if (a.type === "poolread") box.appendChild(row("🧪", stamp(a.created), (a.notes || "") + (q.temp != null ? (a.notes ? " · " : "") + q.temp + "°F" : "") + by, pill("fc", "Cl", q.fc) + " " + pill("cc", "CC", q.cc) + " " + pill("ph", "pH", q.ph)));
      else if (a.type === "poollog") { var hot = /Incident|Rescue|First aid/.test(a.label || ""); box.appendChild(row(hot ? "⚠️" : a.label === "Part replaced" ? "🔩" : "📝", (a.label || "Log") + ": " + (a.notes || ""), stamp(a.created) + by, hot ? '<span class="when late">' + esc(a.label) + "</span>" : "")); }
      else if (a.type === "poolcheck") box.appendChild(row("☑️", a.label || "Opening checks", stamp(a.created) + (a.notes ? " · missed: " + a.notes : "") + by, q.done != null && q.done === q.total ? '<span class="when ok">all done</span>' : '<span class="when soon">' + (q.done || 0) + "/" + (q.total || "?") + "</span>"));
      else if (a.type === "poolfilter") box.appendChild(row("🔄", a.label || "Filter", stamp(a.created) + (q.flowGpm != null ? " · " + q.flowGpm + " gpm" : "") + (q.backwashed ? " · backwashed" : "") + by, ""));
      else if (a.type === "poolwater") box.appendChild(row("⚖️", a.label || "Water balance", stamp(a.created) + " · alk " + (q.alkalinity == null ? "-" : q.alkalinity) + ", Ca " + (q.calcium == null ? "-" : q.calcium) + ", CYA " + (q.cya == null ? "-" : q.cya) + by,
        '<span class="when ' + (a.cond === "Balanced" ? "ok" : "soon") + '">' + esc(a.cond || "") + "</span>"));
      else if (a.type === "poolcount") box.appendChild(row("👥", (q.count == null ? "?" : q.count) + " swimmers" + (q.capacity ? " of " + q.capacity : ""), stamp(a.created) + by, q.capacity && q.count > q.capacity ? '<span class="when late">over</span>' : ""));
      else box.appendChild(row("📍", a.label || "Visit", stamp(a.created) + (q.arrived ? " · " + q.arrived + " to " + (q.left || "?") : "") + by, ""));
    });
  }; }

  O.addTile({ id: "pooldata", icon: "🧪", title: "Pool data", sub: function () { var n = recs().filter(function (a) { return a.type === "poolread"; }).length; return n ? plural(n, "reading") + " from Pool Check" : "Readings and logs from Pool Check"; },
    badge: function () { return pools().filter(function (n) { var r = summary(n).read; return r && ["late"].indexOf(rate("fc", (r.props || {}).fc)) >= 0 || (r && rate("ph", (r.props || {}).ph) === "late"); }).length; }, hot: function () { return true; },
    open: function (openFn) { openFn(screenAll); } });
  window.PUPoolData = { open: function (park) { UI.start(park ? screenPool(park) : screenAll); }, records: recs };
})();
