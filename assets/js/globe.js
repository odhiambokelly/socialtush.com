/**
 * SocialTush dotted globe (canvas, no libraries).
 * Land dots come from Natural Earth outlines (assets/data/land-110m.json, public domain).
 * Probes and servers are drawn as pulsing markers with animated arcs between them.
 * Drag to turn it; it turns slowly on its own and stops for people who prefer reduced motion.
 */
const RAD = Math.PI / 180;
let landDots = null;

async function loadLand() {
  if (landDots) return landDots;
  const rings = await (await fetch('/assets/data/land-110m.json')).json();
  const polys = rings.map((r) => { let minx = 180, maxx = -180, miny = 90, maxy = -90; for (let i = 0; i < r.length; i += 2) { minx = Math.min(minx, r[i]); maxx = Math.max(maxx, r[i]); miny = Math.min(miny, r[i + 1]); maxy = Math.max(maxy, r[i + 1]); } return { r, minx, maxx, miny, maxy }; });
  const inside = (lon, lat) => {
    let c = false;
    for (const p of polys) {
      if (lon < p.minx || lon > p.maxx || lat < p.miny || lat > p.maxy) continue;
      const r = p.r;
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
        if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) c = !c;
      }
    }
    return c;
  };
  const dots = [], step = 2.2;
  for (let lat = -58; lat <= 82; lat += step) {
    const n = Math.max(1, Math.round(360 / step * Math.cos(lat * RAD)));
    for (let k = 0; k < n; k++) { const lon = -180 + (k + 0.5) * 360 / n; if (inside(lon, lat)) dots.push([lon, lat]); }
  }
  landDots = dots;
  return dots;
}

export function createGlobe(canvas, { onHover } = {}) {
  const ctx = canvas.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lam = -20, phi = 18, W = 0, H = 0, R = 0, cx = 0, cy = 0, dpr = 1, dots = [], raf = 0, dragging = null, hover = null, t0 = performance.now(), spin = !reduce;
  let probes = [], servers = [], links = [];
  const C = { ocean: '#0b3b3a', rim: 'rgba(122, 220, 200, .35)', land: 'rgba(190, 250, 235, .9)', ok: '#22c55e', bad: '#ef4444', wait: '#facc15', server: '#38bdf8', text: '#e6fffa' };

  function size() {
    const r = canvas.getBoundingClientRect(); dpr = Math.min(2, window.devicePixelRatio || 1);
    W = r.width; H = r.height; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    R = Math.min(W, H) / 2 - 18; cx = W / 2; cy = H / 2;
  }
  function project(lon, lat) {
    const l = (lon - lam) * RAD, p = lat * RAD, p0 = phi * RAD;
    const cosc = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l);
    return { x: cx + R * Math.cos(p) * Math.sin(l), y: cy - R * (Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l)), v: cosc };
  }
  function slerp(a, b, f) { // great-circle point between two [lon,lat]
    const toV = ([lo, la]) => [Math.cos(la * RAD) * Math.cos(lo * RAD), Math.cos(la * RAD) * Math.sin(lo * RAD), Math.sin(la * RAD)];
    const A = toV(a), B = toV(b), d = Math.acos(Math.min(1, Math.max(-1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])));
    if (d < 1e-6) return a;
    const s1 = Math.sin((1 - f) * d) / Math.sin(d), s2 = Math.sin(f * d) / Math.sin(d);
    const v = [A[0] * s1 + B[0] * s2, A[1] * s1 + B[1] * s2, A[2] * s1 + B[2] * s2];
    return [Math.atan2(v[1], v[0]) / RAD, Math.atan2(v[2], Math.hypot(v[0], v[1])) / RAD];
  }
  function pulse(x, y, color, now, r0, phase = 0) {
    const k = ((now / 1600) + phase) % 1;
    ctx.beginPath(); ctx.arc(x, y, r0 + k * 14, 0, 7); ctx.strokeStyle = color; ctx.globalAlpha = 1 - k; ctx.lineWidth = 2; ctx.stroke(); ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(x, y, r0, 0, 7); ctx.fillStyle = color; ctx.fill();
  }
  function draw(now) {
    if (spin && !dragging) lam -= 0.05 * Math.min(50, now - t0) / 16;
    t0 = now;
    if (R < 20) { raf = requestAnimationFrame(draw); return; } // not laid out yet
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const g = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R);
    g.addColorStop(0, '#12605d'); g.addColorStop(1, C.ocean);
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = C.rim; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = C.land;
    const ds = Math.max(1.4, R / 170);
    for (const [lo, la] of dots) { const p = project(lo, la); if (p.v > 0) { ctx.globalAlpha = 0.35 + 0.65 * p.v; ctx.fillRect(p.x - ds / 2, p.y - ds / 2, ds, ds); } }
    ctx.globalAlpha = 1;
    // arcs
    for (const L of links) {
      const col = L.ok === false ? C.bad : L.ok === true ? C.ok : C.wait;
      ctx.strokeStyle = col; ctx.globalAlpha = 0.55; ctx.lineWidth = 1.4; ctx.beginPath();
      let pen = false;
      for (let i = 0; i <= 40; i++) { const q = slerp(L.from, L.to, i / 40), p = project(q[0], q[1]); if (p.v > 0) { pen ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); pen = true; } else pen = false; }
      ctx.stroke(); ctx.globalAlpha = 1;
      const f = ((now / 2200) + L.phase) % 1, q = slerp(L.from, L.to, f), p = project(q[0], q[1]);
      if (p.v > 0) { ctx.beginPath(); ctx.arc(p.x, p.y, 2.4, 0, 7); ctx.fillStyle = col; ctx.fill(); }
    }
    const marks = [];
    for (const s of servers) { const p = project(s.lon, s.lat); if (p.v > 0) { pulse(p.x, p.y, C.server, now, 6, s.phase); marks.push({ p, m: s }); } }
    for (const m of probes) { const p = project(m.lon, m.lat); if (p.v > 0) { pulse(p.x, p.y, m.ok === false ? C.bad : m.ok === true ? C.ok : C.wait, now, 4, m.phase); marks.push({ p, m }); } }
    ctx.font = '600 11px system-ui, sans-serif'; ctx.textBaseline = 'middle';
    const groups = new Map();
    for (const s of servers) { const k = s.lat.toFixed(1) + ',' + s.lon.toFixed(1); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
    for (const list of groups.values()) { list.sort((a, b) => (a.ip.includes(':') - b.ip.includes(':'))); const s = list[0]; const p = project(s.lon, s.lat); if (p.v > 0.15) { const t = s.ip + (list.length > 1 ? '  +' + (list.length - 1) + ' more' : ''); ctx.fillStyle = 'rgba(3, 30, 29, .8)'; const w = ctx.measureText(t).width + 10; ctx.fillRect(p.x + 10, p.y - 9, w, 18); ctx.fillStyle = C.text; ctx.fillText(t, p.x + 15, p.y); } }
    if (hover) {
      const hit = marks.find(({ p }) => Math.hypot(p.x - hover.x, p.y - hover.y) < 12);
      canvas.style.cursor = hit ? 'pointer' : dragging ? 'grabbing' : 'grab';
      if (onHover) onHover(hit ? hit.m : null);
    }
    raf = requestAnimationFrame(draw);
  }
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  canvas.addEventListener('pointerdown', (e) => { dragging = { ...pos(e), lam, phi }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    hover = pos(e);
    if (!dragging) return;
    lam = dragging.lam - (hover.x - dragging.x) * 180 / (Math.PI * R);
    phi = Math.max(-70, Math.min(70, dragging.phi + (hover.y - dragging.y) * 180 / (Math.PI * R)));
  });
  const end = () => { dragging = null; };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => { hover = null; if (onHover) onHover(null); });
  const ro = new ResizeObserver(size); ro.observe(canvas);
  size();
  loadLand().then((d) => { dots = d; }).catch(() => { dots = []; });
  raf = requestAnimationFrame(draw);

  return {
    set(data) {
      probes = (data.probes || []).map((m, i) => ({ ...m, phase: i * 0.17 }));
      servers = (data.servers || []).map((s, i) => ({ ...s, phase: i * 0.31 }));
      links = (data.links || []).map((l, i) => ({ ...l, phase: i * 0.13 }));
    },
    focus(lon, lat) { lam = lon; phi = Math.max(-50, Math.min(50, lat)); },
    toggleSpin(on) { spin = on; },
    destroy() { cancelAnimationFrame(raf); ro.disconnect(); }
  };
}
