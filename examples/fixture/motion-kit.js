/* motion-kit: browser-side motion vocabulary for seek(t) pages.
   @astalene-allow-wallclock (preview loop only; seek(t) paths never read the clock)
   Adapted from motion-graphics-main `motion-broll/engine/motion.js` (MIT) with additions.
   Every value is a pure function of t: closed-form springs, keyframe tracks, content swaps.
   No CSS transitions, no timers, no rAF-driven state (the preview loop at the bottom is the
   only rAF, and only when NOT rendering). */
(function () {
  const M = window.M = {};
  const clamp = M.clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  M.lerp = (a, b, u) => a + (b - a) * u;
  M.eo = x => { x = clamp(x); return 1 - Math.pow(1 - x, 3); };                     // ease-out cubic
  M.ei = x => { x = clamp(x); return x * x * x; };                                  // ease-in cubic
  M.eio = x => { x = clamp(x); return x * x * x * (x * (6 * x - 15) + 10); };       // smootherstep
  M.eexpo = x => { x = clamp(x); return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x); };
  M.eback = x => { x = clamp(x); const c = 1.70158; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };

  // closed-form spring step response 0 -> 1 (zero initial velocity). [tau, omega, zeta]
  const S = M.S = (tau, w, z) => {
    if (tau <= 0) return 0;
    if (!isFinite(w)) return 1;
    if (z < 1) { const wd = w * Math.sqrt(1 - z * z); return 1 - Math.exp(-z * w * tau) * (Math.cos(wd * tau) + z * w / wd * Math.sin(wd * tau)); }
    if (z > 1 + 1e-6) { const q = w * Math.sqrt(z * z - 1), r1 = -z * w + q, r2 = -z * w - q; return 1 - (r2 * Math.exp(r1 * tau) - r1 * Math.exp(r2 * tau)) / (r2 - r1); }
    return 1 - Math.exp(-w * tau) * (1 + w * tau);
  };
  // presets: [tau, omega, zeta]
  M.MORPH = [15, 0.84, 1]; M.FAST = [27, 0.86, 1]; M.SLOW = [12.5, 0.9, 1];
  M.SOFT = [10, 0.95, 1]; M.CAM = [7.5, 1, 1]; M.SNAP = [9, 1.05, 0.8]; M.INSTANT = [Infinity, 1, 1];

  // a value that changes target many times = the sum of one spring per change.
  // keys: [[t, value, preset?], ...]  period>0 folds the residue so t=period == t=0 (perfect loops).
  M.track = (v0, keys, def = M.MORPH, period = 0) => {
    let prev = v0; const ks = [];
    for (const k of keys) { const d = k[1] - prev; prev = k[1]; const sp = k[2] || def; if (d !== 0) ks.push([k[0], d, sp[0], sp[1], sp[2]]); }
    const loop = period > 0 && Math.abs(prev - v0) < 1e-9;
    return t => { let v = v0; for (const k of ks) { v += k[1] * S(t - k[0], k[2], k[3]); if (loop) v += k[1] * (S(t + period - k[0], k[2], k[3]) - 1); } return v; };
  };
  const hex = M.hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  M.ctrack = (h0, keys, def = [20, 1, 1], period = 0) => {
    const c0 = hex(h0); const tr = [0, 1, 2].map(i => M.track(c0[i], keys.map(k => [k[0], hex(k[1])[i], k[2]]), def, period));
    return t => `rgb(${tr.map(f => Math.round(clamp(f(t), 0, 255))).join(',')})`;
  };
  // stagger helper: shift a list of keys by i*step
  M.stagger = (keys, step) => keys.map((k, i) => [k[0] + i * step, ...k.slice(1)]);
  // step helper: pick the latest value whose time has passed
  M.step = (v0, keys) => t => { let v = v0; for (const k of keys) if (t >= k[0]) v = k[1]; return v; };

  // content swap: exit blurs out fast; enter waits, then blurs in (own timings -> no overlap)
  M.vis = (t, tin, tout, o = {}) => {
    const din = o.din ?? 0.07, lin = o.lin ?? 0.26, lout = o.lout ?? 0.12, bl = o.blur ?? 12;
    const a = tin == null ? 1 : M.eo((t - tin - din) / lin);
    const b = tout == null ? 0 : M.eo((t - tout) / lout);
    return { o: a * (1 - b), blur: (1 - a) * bl + b * bl * 0.8, s: (0.94 + 0.06 * a) * (1 - 0.03 * b), a, b };
  };
  M.apply = (el, v, extra = '') => {
    if (v.o < 0.002) { el.style.display = 'none'; return false; }
    el.style.display = ''; el.style.opacity = v.o.toFixed(4);
    el.style.filter = v.blur > 0.05 ? `blur(${v.blur.toFixed(2)}px)` : 'none';
    el.style.transform = `scale(${v.s.toFixed(4)})${extra}`;
    return true;
  };
  M.setText = (el, s) => { if (el._t !== s) { el.textContent = s; el._t = s; } };

  // cursor path: keyframes [t,x,y] in world coords, eased between keys with a slight human arc
  M.path = CK => t => {
    if (t <= CK[0][0]) return { x: CK[0][1], y: CK[0][2] };
    const L = CK[CK.length - 1]; if (t >= L[0]) return { x: L[1], y: L[2] };
    let i = 0; while (t >= CK[i + 1][0]) i++;
    const [t0, x0, y0] = CK[i], [t1, x1, y1] = CK[i + 1];
    const u = M.eio((t - t0) / (t1 - t0)), dx = x1 - x0, dy = y1 - y0, arc = Math.sin(Math.PI * u) * 0.06;
    return { x: x0 + dx * u - dy * arc, y: y0 + dy * u + dx * arc };
  };

  /* scene runner (single shape that never cuts; see motion-broll docs)
     cfg = { W,H, center:[x,y], bg:'#hex'|null(alpha), SH:{name:{w,h,r,bg,cam}}, start:'name',
             SEQ:[[t,'name'],...], layers:[{el,tin,tout,update(t,g,v)}], T }                */
  M.scene = cfg => {
    const $ = id => document.getElementById(id);
    const { W, H } = cfg; const [CX, CY] = cfg.center || [W / 2, H / 2];
    const stage = $('stage'), world = $('world'), shape = $('shape');
    stage.style.width = W + 'px'; stage.style.height = H + 'px';
    stage.style.background = cfg.bg || 'transparent';
    if (!cfg.bg) document.documentElement.classList.add('alpha');
    const P0 = cfg.SH[cfg.start], SEQ = cfg.SEQ;
    const tr = k => M.track(P0[k], SEQ.map(([t, n]) => [t, cfg.SH[n][k]]), cfg.spring || M.MORPH);
    const shW = tr('w'), shH = tr('h'), shR = tr('r');
    const shBG = M.ctrack(P0.bg, SEQ.map(([t, n]) => [t, cfg.SH[n].bg]), [20, 1]);
    const cam = M.track(P0.cam, SEQ.map(([t, n]) => [t, cfg.SH[n].cam]), M.CAM);
    const layers = (cfg.layers || []).map(L => ({ ...L, node: $(L.el) }));
    const seek = t => {
      let g = { t, w: shW(t), h: shH(t), r: shR(t), bg: shBG(t), s: cam(t), cx: 0, cy: 0 };
      g.r = Math.min(g.r, g.h / 2, g.w / 2);
      world.style.transform = `translate(${(CX - g.s * (g.fx || 0)).toFixed(3)}px,${(CY - g.s * (g.fy || 0)).toFixed(3)}px) scale(${g.s.toFixed(5)})`;
      const st = shape.style;
      st.left = (g.cx - g.w / 2).toFixed(3) + 'px'; st.top = (g.cy - g.h / 2).toFixed(3) + 'px';
      st.width = g.w.toFixed(3) + 'px'; st.height = g.h.toFixed(3) + 'px';
      st.borderRadius = g.r.toFixed(3) + 'px'; st.background = g.bg;
      for (const L of layers) { const v = M.vis(t, L.tin, L.tout, L.o || {}); if (M.apply(L.node, v) && L.update) L.update(t, g, v); }
      if (cfg.extra) cfg.extra(t, g);
    };
    window.seek = seek; window.DURATION = cfg.T;
    const RENDER = location.search.includes('render');
    seek(0);
    if (!RENDER) {
      const fit = () => { const k = Math.min(innerWidth / W, (innerHeight - 30) / H); const wr = $('wrap'); if (wr) wr.style.transform = `translate(-50%,-50%) scale(${k})`; };
      fit(); addEventListener('resize', fit);
      const t0 = performance.now();
      const loop = () => { seek(((performance.now() - t0) / 1000) % (cfg.T + 0.8)); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }
    return seek;
  };
})();
