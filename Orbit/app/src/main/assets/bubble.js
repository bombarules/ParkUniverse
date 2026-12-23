/* 80238Bubble link (v2.39.0)
 * 80238Bubble (the Park Facilities app) keeps its data in the same Supabase project, in the mca_kv table.
 * This file reads it for signed-in team members and shares it with the rest of Park Universe:
 *   - places removed in 80238Bubble are hidden here too (and putting one back clears it there)
 *   - park card: "Open in 80238Bubble" plus its money, happiness and visitor numbers
 *   - storm screen: "cleared in 80238Bubble" per park
 *   - Facilities Monthly Impact: money spent, happiness and visitors
 * Photos (photo:*) are never downloaded here, and resident names on 80238Bubble issues are never shown. */
(function () {
  "use strict";
  var BUBBLE = "https://bombarules.github.io/80238Bubble/";
  var D = null, at = 0, busy = null, cbs = [];
  var KINDS = { exp: 1, rate: 1, visit: 1, issue: 1, log: 1 };

  function slug(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
  function sb() { return window.PUSync && PUSync._client ? PUSync._client() : null; }
  function dayMs(d) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || "")); return m ? new Date(+m[1], m[2] - 1, +m[3], 12).getTime() : (+d || 0); }
  function money(n) { return "$" + Math.round(n).toLocaleString(); }

  function index(rows) {
    var o = { exp: [], rate: [], visit: [], issue: [], log: [], del: {}, n: 0 };
    rows.forEach(function (r) { var v = r.v; if (!v || typeof v !== "object") return; var k = String(r.k), kind = k.split(":")[0];
      if (kind === "del") { o.del[k.slice(4)] = v; o.n++; return; }
      if (!KINDS[kind] || String(v.id || "").indexOf("demo") === 0) return;
      o[kind].push(v); o.n++; });
    return o;
  }
  function load(force) {
    if (busy) return busy;
    if (!force && D && Date.now() - at < 10 * 60000) return Promise.resolve(D);
    var c = sb(); if (!c) return Promise.resolve(D);
    var rows = [];
    var page = function (from) { return c.from("mca_kv").select("k,v,t").not("k", "like", "photo:%").order("k").range(from, from + 999).then(function (r) {
      if (r.error) throw r.error; rows = rows.concat(r.data || []); return (r.data || []).length === 1000 ? page(from + 1000) : rows; }); };
    busy = page(0).then(function () { var had = D ? JSON.stringify(D.del) + D.n : "", hadDel = D ? JSON.stringify(D.del) : "{}"; D = index(rows); at = Date.now(); busy = null;
      var changed = had !== JSON.stringify(D.del) + D.n; cbs.forEach(function (f) { try { f(D, changed); } catch (e) {} });
      if (hadDel !== JSON.stringify(D.del) && window.PU && PU.mergePlaces) try { PU.mergePlaces(); } catch (e) {} return D; },
      function () { busy = null; return D; });
    return busy;
  }

  function of(list, name) { var s = slug(name); return list.filter(function (x) { return x.p === s; }); }
  function park(name) {
    if (!D) return null; var y0 = new Date(new Date().getFullYear(), 0, 1).getTime(), yr = Date.now() - 365 * 864e5;
    var sp = of(D.exp, name).filter(function (x) { return dayMs(x.d || x.at) >= y0; }).reduce(function (s, x) { return s + (+x.amt || 0); }, 0);
    var rt = of(D.rate, name).filter(function (x) { return dayMs(x.d || x.at) >= yr && +x.s >= 1; });
    var vi = of(D.visit, name).filter(function (x) { return dayMs(x.d || x.at) >= y0; }).reduce(function (s, x) { return s + (+x.n || 0); }, 0);
    var op = of(D.issue, name).filter(function (x) { return (x.st || "open") === "open"; }).length;
    return { spend: sp, rating: rt.length ? rt.reduce(function (s, x) { return s + +x.s; }, 0) / rt.length : null, ratings: rt.length, visitors: vi, open: op };
  }
  function period(lo, hi) {
    if (!D) return null; var inP = function (x) { var t = dayMs(x.d || x.at); return t >= lo && t < hi; };
    var ex = D.exp.filter(inP), rt = D.rate.filter(function (x) { return inP(x) && +x.s >= 1; }), vi = D.visit.filter(inP), cats = {}, parks = {};
    ex.forEach(function (x) { var c = x.cat || "Other"; cats[c] = (cats[c] || 0) + (+x.amt || 0); });
    rt.forEach(function (x) { var q = parks[x.p] || (parks[x.p] = { s: 0, n: 0 }); q.s += +x.s; q.n++; });
    var low = Object.keys(parks).map(function (k) { return { park: nameOf(k), avg: parks[k].s / parks[k].n, n: parks[k].n }; }).sort(function (a, b) { return a.avg - b.avg || b.n - a.n; });
    return { spend: ex.reduce(function (s, x) { return s + (+x.amt || 0); }, 0), cats: Object.keys(cats).map(function (k) { return [k, cats[k]]; }).sort(function (a, b) { return b[1] - a[1]; }),
      rating: rt.length ? rt.reduce(function (s, x) { return s + +x.s; }, 0) / rt.length : null, ratings: rt.length, low: low.slice(0, 3),
      visitors: vi.reduce(function (s, x) { return s + (+x.n || 0); }, 0), any: ex.length + rt.length + vi.length > 0 };
  }
  function nameOf(s) { var pl = (window.PU && PU.PL) || []; for (var i = 0; i < pl.length; i++) if (slug(pl[i].n) === s) return pl[i].n; return String(s).replace(/-/g, " ").replace(/\b\w/g, function (c) { return c.toUpperCase(); }); }
  function cleared(name, from, to) {
    if (!D) return null; var s = slug(name), hi = to ? +to : Infinity, best = null;
    D.log.forEach(function (x) { if (x.p === s && /snow/i.test(x.ty || "") && +x.at >= +from && +x.at <= hi && (!best || x.at > best.at)) best = x; });
    return best;
  }
  function gone(name) { return !!(D && D.del[slug(name)]); }
  /* Putting a place back in Park Universe also puts it back in 80238Bubble. */
  function restore(name) { var s = slug(name), c = sb(); if (!D || !D.del[s] || !c) return Promise.resolve();
    return c.from("mca_kv").upsert({ k: "del:" + s, v: null, t: Date.now() }).then(function (r) { if (!r.error) delete D.del[s]; }); }

  function decorateCard(p, el) {
    if (!p || p.pool || p.custom) return; var src = el.querySelector("#cSrc"); if (!src || el.querySelector("#cBub")) return;
    var box = document.createElement("div"); box.id = "cBub"; box.className = "am"; box.style.flexWrap = "wrap"; box.style.overflow = "visible";
    var a = document.createElement("a"); a.href = BUBBLE + "#/p/" + slug(p.n); a.target = "_blank"; a.rel = "noopener"; a.textContent = "\ud83e\udee7 Open in 80238Bubble";
    a.style.cssText = "text-decoration:none;color:inherit;font-weight:600";
    var sp = document.createElement("span"); sp.appendChild(a); box.appendChild(sp);
    src.parentNode.insertBefore(box, src);
    var fill = function () { var q = park(p.n); if (!q || !box.isConnected) return; var bits = [];
      if (q.spend) bits.push(money(q.spend) + " spent this year"); if (q.rating != null) bits.push("\ud83d\ude42 " + q.rating.toFixed(1) + " of 5 (" + q.ratings + ")");
      if (q.visitors) bits.push(q.visitors + " visitors counted"); if (q.open) bits.push(q.open + " open in 80238Bubble");
      bits.forEach(function (t) { var s = document.createElement("span"); s.textContent = t; box.appendChild(s); }); };
    if (D) fill(); else load().then(fill);
  }

  window.PUBubble = { url: function (name) { return BUBBLE + (name ? "#/p/" + slug(name) : ""); }, load: load, ready: function () { return !!D; }, data: function () { return D; },
    onLoad: function (f) { cbs.push(f); }, park: park, period: period, cleared: cleared, gone: gone, restore: restore, decorateCard: decorateCard, slug: slug, money: money };

  /* Load once the team sign-in is ready, then every 10 minutes while the app is open. */
  setTimeout(function () { load(); }, 4000);
  setInterval(function () { if (document.visibilityState === "visible") load(); }, 10 * 60000);
})();
