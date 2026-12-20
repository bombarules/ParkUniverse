/* Park Universe v2.37.0: signature pad.
 * PUSign.ask({ title, name, note }) opens a full-screen pad: type the name, sign with a finger, Save.
 * Resolves to { img: "data:image/png;base64,...", name, at } or null if cancelled. The picture is small (about 5-15 KB)
 * and goes in the record's props.sig, so it syncs with the record and prints on its PDF.
 * PUSign.html(sig) is the block for a screen or a PDF. Used by contractor pool visits and finished tasks. */
(function () {
  "use strict";
  var W = 900, H = 300;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  var css = "#sgPad{position:fixed;inset:0;z-index:30;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center}" +
    "#sgPad .sg-box{background:var(--glass2,#fff);color:var(--ink,#1d2a20);width:min(560px,100%);border-radius:22px 22px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom,0px));box-sizing:border-box}" +
    "#sgPad h3{margin:0 0 2px;font-size:18px}#sgPad p{margin:0 0 10px;font-size:13px;color:var(--mut,#5f6f62)}" +
    "#sgPad input{width:100%;box-sizing:border-box;padding:11px 12px;border:1px solid var(--line,#ccc);border-radius:12px;font:inherit;font-size:16px;margin-bottom:10px;background:#fff;color:#111}" +
    "#sgPad canvas{display:block;width:100%;aspect-ratio:3/1;background:#fff;border:1px solid var(--line,#ccc);border-radius:14px;touch-action:none}" +
    "#sgPad .sg-line{position:relative;height:0}#sgPad .sg-line:after{content:'Sign here';position:absolute;left:14px;top:-34px;font-size:11px;color:#999;border-top:1px solid #ccc;width:calc(100% - 28px);padding-top:2px}" +
    "#sgPad .sg-act{display:flex;gap:8px;margin-top:12px}#sgPad .sg-act button{flex:1;padding:12px;border-radius:14px;border:1px solid var(--line,#ccc);background:none;font:inherit;font-weight:800;color:inherit}" +
    "#sgPad .sg-act .p{background:var(--acc,#2f5d3a);color:#fff;border-color:transparent}#sgPad .sg-act .p:disabled{opacity:.45}" +
    ".sg-show{display:flex;align-items:center;gap:12px;padding:8px 10px;border:1px solid var(--line,#ddd);border-radius:14px;margin:8px 0;background:#fff;color:#111}" +
    ".sg-show img{height:54px;max-width:60%;object-fit:contain}.sg-show span{font-size:12.5px;line-height:1.35}.sg-show b{display:block;font-size:14px}";
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  function ask(o) {
    o = o || {};
    return new Promise(function (done) {
      var old = document.getElementById("sgPad"); if (old) old.remove();
      var d = document.createElement("div"); d.id = "sgPad";
      d.innerHTML = '<div class="sg-box" role="dialog" aria-label="Signature"><h3></h3><p></p><input id="sgName" placeholder="Name" autocomplete="name">' +
        '<canvas id="sgC" width="' + W + '" height="' + H + '"></canvas><div class="sg-line"></div>' +
        '<div class="sg-act"><button id="sgCancel">Cancel</button><button id="sgClear">Clear</button><button class="p" id="sgSave" disabled>Save</button></div></div>';
      d.querySelector("h3").textContent = o.title || "Signature";
      d.querySelector("p").textContent = o.note || "Sign with your finger.";
      document.body.appendChild(d);
      var c = d.querySelector("#sgC"), x = c.getContext("2d"), nm = d.querySelector("#sgName"), save = d.querySelector("#sgSave"), inked = 0, last = null;
      nm.value = o.name || "";
      x.lineWidth = 4.5; x.lineCap = "round"; x.lineJoin = "round"; x.strokeStyle = "#10233f";
      function pt(e) { var r = c.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; }
      function ok() { save.disabled = !(inked > 8 && nm.value.trim()); }
      c.addEventListener("pointerdown", function (e) { e.preventDefault(); try { c.setPointerCapture(e.pointerId); } catch (er) {} last = pt(e); x.beginPath(); x.arc(last[0], last[1], 2.2, 0, 7); x.fillStyle = x.strokeStyle; x.fill(); });
      c.addEventListener("pointermove", function (e) { if (!last) return; e.preventDefault(); var p = pt(e); x.beginPath(); x.moveTo(last[0], last[1]); x.lineTo(p[0], p[1]); x.stroke(); last = p; inked++; ok(); });
      ["pointerup", "pointercancel", "pointerleave"].forEach(function (k) { c.addEventListener(k, function () { last = null; }); });
      nm.oninput = ok;
      d.querySelector("#sgClear").onclick = function () { x.clearRect(0, 0, W, H); inked = 0; ok(); };
      d.querySelector("#sgCancel").onclick = function () { d.remove(); done(null); };
      save.onclick = function () {
        /* crop to the ink and shrink, so the stored picture stays small */
        var px = x.getImageData(0, 0, W, H).data, x0 = W, y0 = H, x1 = 0, y1 = 0;
        for (var yy = 0; yy < H; yy += 2) for (var xx = 0; xx < W; xx += 2) if (px[(yy * W + xx) * 4 + 3] > 20) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; }
        x0 = Math.max(0, x0 - 8); y0 = Math.max(0, y0 - 8); x1 = Math.min(W, x1 + 8); y1 = Math.min(H, y1 + 8);
        var s = Math.min(1, 110 / Math.max(1, y1 - y0), 420 / Math.max(1, x1 - x0)), o2 = document.createElement("canvas"); o2.width = Math.max(1, Math.round((x1 - x0) * s)); o2.height = Math.max(1, Math.round((y1 - y0) * s));
        o2.getContext("2d").drawImage(c, x0, y0, x1 - x0, y1 - y0, 0, 0, o2.width, o2.height);
        d.remove(); done({ img: o2.toDataURL("image/png"), name: nm.value.trim().slice(0, 60), at: Date.now() });
      };
      setTimeout(function () { if (!nm.value) nm.focus(); }, 50);
    });
  }
  function html(sig, label) {
    if (!sig || !sig.img || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(sig.img)) return "";
    return '<div class="sg-show"><img alt="Signature" src="' + sig.img + '"><span><b>' + esc(sig.name) + "</b>" + esc(label || "Signed") + " " +
      esc(new Date(sig.at).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })) + "</span></div>";
  }
  window.PUSign = { ask: ask, html: html };
})();
