/* Park Universe: record history and the team activity feed (v2.30.0)
 *  - Every add, edit and removal of an item is written by the database itself (trigger items_history -> table
 *    pu_item_history): who, when, and what changed (condition, label, notes, park, moved, shape, photos, fields).
 *    It works for every phone, the T-Decks and Bomba, and nobody can edit or fake it from the app.
 *  - History on an item's card: its full change list, newest first.
 *  - Work > Office > Activity: the team's latest changes, filtered by person, park or what happened, with CSV export.
 *  You only see history for items you're allowed to see (same rules as the items themselves).
 * Needs: window.PUAssets, window.PUOps, window.PUSync (signed in).
 */
(function () {
  "use strict";
  var A = window.PUAssets, O = window.PUOps;
  if (!A || !O || !O.ui) return;
  var U = O.util, UI = O.ui, esc = U.esc, plural = U.plural;
  var NAMES = { cond: "Condition", label: "Name", notes: "Notes", park: "Park", moved: "Moved", shape: "Shape", photos: "Photos" };
  var FIELD = { status: "Status", priority: "Priority", assignee: "Assigned to", assigned: "Assigned to", due: "Due", done: "Done", title: "Title",
    category: "Category", cat: "Category", species: "Species", dbh: "Trunk size", qty: "Quantity", note: "Note", result: "Result", by: "By" };

  function $(id) { return document.getElementById(id); }
  function client() { if (!window.PUSync || !PUSync._client || (PUSync.auth && !PUSync.auth())) return null; return PUSync._client(); }   /* signed in only */
  function tname(t) { var T = A.T && A.T[t]; return T ? T.name : String(t || "Item"); }
  function val(v) { if (v == null || v === "") return "blank"; if (typeof v === "boolean") return v ? "yes" : "no"; if (typeof v === "object") return "(list)"; var s = String(v); return s.length > 60 ? s.slice(0, 57) + "\u2026" : s; }
  function meters(a, b) { var R = 6371000, toR = Math.PI / 180, dLat = (b[1] - a[1]) * toR, dLng = (b[0] - a[0]) * toR * Math.cos(a[1] * toR); return Math.round(R * Math.sqrt(dLat * dLat + dLng * dLng)); }

  /* one plain-English line per change */
  function describe(r) {
    if (r.action === "added") return "Added";
    if (r.action === "removed") return "Removed";
    if (r.action === "restored") return "Put back";
    var out = [], c = r.changes || {};
    Object.keys(c).forEach(function (k) { var v = c[k], ov = Array.isArray(v) ? v[0] : null, nv = Array.isArray(v) ? v[1] : null;
      if (k === "moved") { var m = meters(ov, nv); out.push("Moved " + (m < 1000 ? m + " m" : (m / 1609).toFixed(1) + " mi")); return; }
      if (k === "shape") { out.push("Shape changed (" + nv + " points)"); return; }
      if (k === "photos") { var d = (nv || 0) - (ov || 0); out.push(d === 1 ? "Photo added" : plural(d, "photo") + " added"); return; }
      if (k === "notes") { out.push(ov ? "Notes edited" : "Notes added"); return; }
      if (k.indexOf("p.") === 0) { var f = k.slice(2), nm = FIELD[f] || f.replace(/[_-]+/g, " ").replace(/^./, function (x) { return x.toUpperCase(); });
        out.push(v === "(changed)" ? nm + " changed" : nm + ": " + val(ov) + " \u2192 " + val(nv)); return; }
      out.push((NAMES[k] || k) + ": " + val(ov) + " \u2192 " + val(nv)); });
    return out.join(" \u00b7 ") || "Edited";
  }
  function when(t) { var d = new Date(t); return d.toLocaleDateString([], { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); }

  function forItem(id) { var c = client(); if (!c) return Promise.reject(new Error("Sign in (Menu \u22ee \u2192 Team sync) to see history."));
    return c.from("pu_item_history").select("at,by_name,action,changes").eq("item_id", id).order("at", { ascending: false }).limit(200)
      .then(function (r) { if (r.error) throw r.error; return r.data || []; }); }
  function recent(days) { var c = client(); if (!c) return Promise.reject(new Error("Sign in (Menu \u22ee \u2192 Team sync) to see the team's activity."));
    return c.from("pu_item_history").select("item_id,at,by_name,action,type,park,label,changes").gte("at", new Date(Date.now() - days * 864e5).toISOString())
      .order("at", { ascending: false }).limit(1000).then(function (r) { if (r.error) throw r.error; return r.data || []; }); }

  function css() { if ($("phCss")) return; var s = document.createElement("style"); s.id = "phCss";
    s.textContent = ".ph-list{margin:8px 0 2px;border-top:1px solid var(--line)}.ph-row{padding:9px 2px;border-bottom:1px solid var(--line);font-size:14px;line-height:1.35}" +
      ".ph-row b{display:block;font-size:14.5px}.ph-row small{color:var(--mut);font-size:12.5px}.ph-row .ph-a{display:inline-block;font-size:11.5px;font-weight:800;padding:1px 7px;border-radius:99px;margin-right:6px;background:rgba(29,42,32,.08)}" +
      ".ph-row .ph-a.added{background:#dcf1e4;color:#2f7a52}.ph-row .ph-a.removed{background:#fbe4e4;color:#b42323}.ph-row button.ph-go{border:0;background:none;padding:0;color:inherit;font:inherit;text-align:left;cursor:pointer}" +
      ".ph-fil{display:flex;gap:8px;flex-wrap:wrap;margin:4px 0 8px}.ph-fil select{flex:1 1 120px;min-width:0;padding:9px 10px;border-radius:12px;border:1px solid var(--line);background:#fff;color:inherit;font:inherit;font-size:14px}" +
      ".ph-sum{color:var(--mut);font-size:13px;margin:2px 0 6px}#asHistBox{margin-top:10px}#asHistBox .ph-list{max-height:46vh;overflow:auto}";
    document.head.appendChild(s); }

  /* item card: History button toggles the list under the card's buttons */
  function cardHistory(id, btn) { css(); var box = $("asHistBox");
    if (box) { box.remove(); btn.setAttribute("aria-pressed", "false"); return; }
    box = document.createElement("div"); box.id = "asHistBox"; box.innerHTML = '<p class="ph-sum">Loading history\u2026</p>';
    btn.closest(".as-act").after(box); btn.setAttribute("aria-pressed", "true");
    forItem(id).then(function (rows) {
      if (!rows.length) { box.innerHTML = '<p class="ph-sum">No changes recorded yet. History starts from December 18, 2026; changes made on this phone show up after they sync.</p>'; return; }
      box.innerHTML = '<p class="ph-sum">' + plural(rows.length, "change") + ', newest first</p><div class="ph-list"></div>';
      var L = box.querySelector(".ph-list");
      rows.forEach(function (r) { var d = document.createElement("div"); d.className = "ph-row";
        d.innerHTML = '<b></b><small></small>'; d.querySelector("b").textContent = describe(r);
        d.querySelector("small").textContent = when(r.at) + " \u00b7 " + (r.by_name || "Someone"); L.appendChild(d); });
    }).catch(function (e) { box.innerHTML = '<p class="ph-sum"></p>'; box.firstChild.textContent = e.message || String(e); });
  }
  A.onOpen && A.onOpen(function (a) { var del = $("asDel"), act = del && del.parentNode; if (!act || $("asHist") || !a) return;
    var b = document.createElement("button"); b.id = "asHist"; b.textContent = "\ud83d\udd58 History"; b.setAttribute("aria-pressed", "false");
    b.onclick = function () { cardHistory(a.id, b); }; var nav = $("asNav"); act.insertBefore(b, nav && nav.parentNode === act ? nav : del); });

  /* Work > Office > Activity */
  var RANGE = 7, F = { who: "", park: "", act: "" }, DATA = null, ERR = "";
  function load() { DATA = null; ERR = ""; UI.redraw(); recent(RANGE).then(function (rows) { DATA = rows; UI.redraw(); }, function (e) { ERR = e.message || String(e); UI.redraw(); }); }
  function q(v) { v = String(v == null ? "" : v); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function shown() { return (DATA || []).filter(function (r) { return (!F.who || (r.by_name || "Someone") === F.who) && (!F.park || (r.park || "") === F.park) && (!F.act || r.action === F.act); }); }
  function csv(rows) { var L = ["When,Who,What happened,Item,Name,Park,Details"];
    rows.forEach(function (r) { L.push([new Date(r.at).toISOString(), r.by_name || "", r.action, tname(r.type), r.label || "", r.park || "", describe(r)].map(q).join(",")); });
    return L.join("\r\n") + "\r\n"; }
  function sel(opts, cur, ph, on) { var s = document.createElement("select"); var o0 = document.createElement("option"); o0.value = ""; o0.textContent = ph; s.appendChild(o0);
    opts.forEach(function (v) { var o = document.createElement("option"); o.value = v[0]; o.textContent = v[1]; if (v[0] === cur) o.selected = true; s.appendChild(o); });
    s.onchange = function () { on(s.value); UI.redraw(); }; return s; }
  function screenActivity() {
    css(); UI.title("Activity"); var b = UI.body(); b.innerHTML = "";
    UI.action("CSV", function () { if (!DATA) return; A.saveFile("park-universe-activity-" + U.ymd(Date.now()) + ".csv", csv(shown()), "text/csv"); });
    var fil = document.createElement("div"); fil.className = "ph-fil";
    fil.appendChild(sel([[1, "Today"], [7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"]].map(function (x) { return [String(x[0]), x[1]]; }), String(RANGE), "Range",
      function (v) { RANGE = +v || 7; load(); }));
    var people = {}, parks = {}; (DATA || []).forEach(function (r) { people[r.by_name || "Someone"] = 1; if (r.park) parks[r.park] = 1; });
    fil.appendChild(sel(Object.keys(people).sort().map(function (x) { return [x, x]; }), F.who, "Everyone", function (v) { F.who = v; }));
    fil.appendChild(sel(Object.keys(parks).sort().map(function (x) { return [x, x]; }), F.park, "All parks", function (v) { F.park = v; }));
    fil.appendChild(sel([["added", "Added"], ["edited", "Edited"], ["removed", "Removed"]], F.act, "All changes", function (v) { F.act = v; }));
    fil.firstChild.removeChild(fil.firstChild.firstChild); b.appendChild(fil);
    var sum = document.createElement("p"); sum.className = "ph-sum"; b.appendChild(sum);
    if (ERR) { sum.textContent = ERR; return; }
    if (!DATA) { sum.textContent = "Loading the team's changes\u2026"; return; }
    var rows = shown(); sum.textContent = plural(rows.length, "change") + (rows.length >= 1000 ? " (newest 1,000)" : "") + " \u00b7 tap one to open the item. Recorded by the server for every phone, T-Deck and Bomba.";
    var L = document.createElement("div"); L.className = "ph-list"; b.appendChild(L);
    rows.slice(0, 300).forEach(function (r) { var d = document.createElement("div"); d.className = "ph-row";
      d.innerHTML = '<button class="ph-go"><span class="ph-a"></span><b style="display:inline"></b><br><span class="ph-d"></span><br><small></small></button>';
      var a = d.querySelector(".ph-a"); a.textContent = r.action === "added" ? "Added" : r.action === "removed" ? "Removed" : r.action === "restored" ? "Put back" : "Edited"; a.className = "ph-a " + r.action;
      d.querySelector("b").textContent = (r.label ? r.label + " \u00b7 " : "") + tname(r.type);
      d.querySelector(".ph-d").textContent = r.action === "edited" ? describe(r) : "";
      d.querySelector("small").textContent = when(r.at) + " \u00b7 " + (r.by_name || "Someone") + (r.park ? " \u00b7 " + r.park : "");
      d.querySelector("button").onclick = function () { if (A.byId(r.item_id) && O.openThing) O.openThing(r.item_id); else U.toast && U.toast("That item isn't on this phone (removed, or not synced yet)."); };
      L.appendChild(d); });
    if (rows.length > 300) { var m = document.createElement("p"); m.className = "ph-sum"; m.textContent = "Showing the newest 300. Use CSV for all of them."; b.appendChild(m); }
  }
  O.addTile({ id: "activity", icon: "\ud83d\udd58", title: "Activity", after: "summary",
    sub: function () { return "Who changed what, from every phone"; },
    open: function (openFn) { F = { who: "", park: "", act: "" }; load(); openFn(screenActivity); } });

  window.PUHistory = { forItem: forItem, recent: recent, describe: describe };
})();
