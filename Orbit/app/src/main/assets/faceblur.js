/* Park Universe v2.37.0: face blur, on the phone. Nothing is uploaded anywhere.
 * - Finding faces: the Android app uses the phone's built-in face finder (BombaNative.faces); a browser that has the
 *   FaceDetector API uses that. It finds faces looking at the camera; anything it misses, tap to blur by hand.
 * - Blur = heavy pixelation in an oval, so it can't be undone from the shared copy. Originals are never changed.
 * - Rects are [x, y, w, h] as fractions of the photo, so they're tiny and can be saved with a report setting.
 * PUBlur.detect(src) -> rects · PUBlur.apply(src, rects) -> JPEG data URL · PUBlur.edit(src, rects, title) -> rects or null
 * PUBlur.share(blob, name) opens the editor and shares (or saves) the blurred copy. */
(function () {
  "use strict";
  function load(src) { return new Promise(function (ok, bad) { var im = new Image(); im.onload = function () { ok(im); }; im.onerror = bad; im.src = typeof src === "string" ? src : URL.createObjectURL(src); }); }
  function scaled(im, max) { var s = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas");
    c.width = Math.max(2, Math.round(im.naturalWidth * s) & ~1); c.height = Math.max(1, Math.round(im.naturalHeight * s)); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); return c; }
  function detect(src) {
    return load(src).then(function (im) {
      var c = scaled(im, 1024), N = window.BombaNative;
      if (N && N.faces) { try { var j = JSON.parse(N.faces(c.toDataURL("image/jpeg", 0.85).split(",")[1]) || "[]"); return j.map(function (f) { return [f.x, f.y, f.w, f.h]; }).filter(ok4); } catch (e) { return []; } }
      if (window.FaceDetector) { try { return new FaceDetector({ fastMode: false, maxDetectedFaces: 20 }).detect(c).then(function (fs) { return fs.map(function (f) { var b = f.boundingBox; return pad([b.x / c.width, b.y / c.height, b.width / c.width, b.height / c.height]); }).filter(ok4); }, function () { return []; }); } catch (e) {} }
      return [];
    }, function () { return []; });
  }
  function ok4(r) { return r && r.length === 4 && r.every(function (v) { return isFinite(v); }) && r[2] > 0 && r[3] > 0; }
  function pad(r) { var dx = r[2] * 0.15, dy = r[3] * 0.2; return [r[0] - dx, r[1] - dy, r[2] + 2 * dx, r[3] + 2 * dy]; }
  function paint(ctx, W, H, rects) {
    rects.forEach(function (r) {
      var x = Math.max(0, r[0] * W), y = Math.max(0, r[1] * H), w = Math.min(W - x, r[2] * W), h = Math.min(H - y, r[3] * H); if (w < 2 || h < 2) return;
      var b = Math.max(8, Math.round(Math.max(w, h) / 5)), t = document.createElement("canvas"); t.width = Math.max(1, Math.round(w / b)); t.height = Math.max(1, Math.round(h / b));
      t.getContext("2d").drawImage(ctx.canvas, x, y, w, h, 0, 0, t.width, t.height);
      ctx.save(); ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 7); ctx.clip();
      ctx.imageSmoothingEnabled = false; ctx.drawImage(t, 0, 0, t.width, t.height, x, y, w, h); ctx.restore();
    });
  }
  function apply(src, rects) {
    return load(src).then(function (im) { var c = scaled(im, 1600), x = c.getContext("2d"); paint(x, c.width, c.height, rects || []); return c.toDataURL("image/jpeg", 0.86); });
  }
  function edit(src, rects, title) {
    return load(src).then(function (im) {
      return (rects ? Promise.resolve(rects.slice()) : detect(src)).then(function (R) { return new Promise(function (done) {
        var old = document.getElementById("fbEd"); if (old) old.remove();
        var d = document.createElement("div"); d.id = "fbEd";
        d.innerHTML = '<div class="fb-top"><b></b><small id="fbMsg"></small></div><div class="fb-wrap"><canvas id="fbC"></canvas></div>' +
          '<div class="fb-act"><button id="fbCancel">Cancel</button><button id="fbAuto">Find faces</button><button id="fbClear">Clear</button><button class="p" id="fbSave">Done</button></div>';
        d.querySelector("b").textContent = title || "Blur faces";
        document.body.appendChild(d);
        var base = scaled(im, 1400), c = d.querySelector("#fbC"), x = c.getContext("2d"), msg = d.querySelector("#fbMsg");
        c.width = base.width; c.height = base.height;
        function draw() { x.drawImage(base, 0, 0); paint(x, c.width, c.height, R);
          x.lineWidth = Math.max(2, c.width / 400); x.strokeStyle = "rgba(255,214,0,.9)"; R.forEach(function (r) { x.beginPath(); x.ellipse((r[0] + r[2] / 2) * c.width, (r[1] + r[3] / 2) * c.height, r[2] * c.width / 2, r[3] * c.height / 2, 0, 0, 7); x.stroke(); });
          msg.textContent = (R.length ? R.length + (R.length === 1 ? " face blurred" : " faces blurred") : "No faces blurred") + ". Tap a face to blur it, tap a blur to remove it."; }
        c.onclick = function (e) { var b = c.getBoundingClientRect(), px = (e.clientX - b.left) / b.width, py = (e.clientY - b.top) / b.height;
          for (var i = R.length - 1; i >= 0; i--) { var r = R[i]; if (px >= r[0] && px <= r[0] + r[2] && py >= r[1] && py <= r[1] + r[3]) { R.splice(i, 1); draw(); return; } }
          var w = 0.14, h = w * c.width / c.height * 1.25; R.push([px - w / 2, py - h / 2, w, h]); draw(); };
        d.querySelector("#fbAuto").onclick = function () { msg.textContent = "Looking for faces\u2026"; detect(src).then(function (F) { var add = F.filter(function (f) { return !R.some(function (r) { return Math.abs(r[0] - f[0]) < 0.05 && Math.abs(r[1] - f[1]) < 0.05; }); }); R = R.concat(add); draw(); if (!F.length) msg.textContent = "No faces found automatically. Tap each face to blur it."; }); };
        d.querySelector("#fbClear").onclick = function () { R = []; draw(); };
        d.querySelector("#fbCancel").onclick = function () { d.remove(); done(null); };
        d.querySelector("#fbSave").onclick = function () { d.remove(); done(R.map(function (r) { return r.map(function (v) { return Math.round(v * 1e4) / 1e4; }); })); };
        draw();
      }); });
    });
  }
  function share(blob, name) {
    return edit(blob, null, "Share without faces").then(function (R) { if (!R) return;
      return apply(blob, R).then(function (u) { name = (name || "photo") + (R.length ? " (faces blurred)" : "") + ".jpg";
        var N = window.AndroidApp; if (N && N.saveBase64) { N.saveBase64(name, "image/jpeg", u.split(",")[1]); return; }
        return fetch(u).then(function (r) { return r.blob(); }).then(function (b) { var f = new File([b], name, { type: "image/jpeg" });
          if (navigator.canShare && navigator.canShare({ files: [f] })) return navigator.share({ files: [f], title: name }).catch(function () {});
          var l = document.createElement("a"); l.href = URL.createObjectURL(b); l.download = name; document.body.appendChild(l); l.click(); setTimeout(function () { l.remove(); }, 2000); }); }); });
  }
  var st = document.createElement("style");
  st.textContent = "#fbEd{position:fixed;inset:0;z-index:40;background:#0b0f0c;color:#fff;display:flex;flex-direction:column;padding:calc(env(safe-area-inset-top,0px) + 10px) 10px calc(env(safe-area-inset-bottom,0px) + 10px)}" +
    "#fbEd .fb-top b{display:block;font-size:17px}#fbEd .fb-top small{font-size:13px;opacity:.8}#fbEd .fb-wrap{flex:1;display:flex;align-items:center;justify-content:center;min-height:0;margin:10px 0}" +
    "#fbEd canvas{max-width:100%;max-height:100%;border-radius:8px;touch-action:manipulation}#fbEd .fb-act{display:flex;gap:8px}" +
    "#fbEd .fb-act button{flex:1;padding:12px 6px;border-radius:14px;border:1px solid rgba(255,255,255,.25);background:none;color:#fff;font:inherit;font-weight:800}#fbEd .fb-act .p{background:#ffd600;color:#111;border-color:transparent}";
  document.head.appendChild(st);
  window.PUBlur = { detect: detect, apply: apply, edit: edit, share: share };
})();
