/* ============================================================
   routing.js  -  real walking routes from the OSM paths
   Load AFTER app.js and map3d-style.js.

   - builds a walking graph from university_buildings.geojson (no server, works offline)
   - Dijkstra shortest path, turn-by-turn steps in Persian
   - draws the route on the 2D (Leaflet) and the 3D (MapLibre) map
   - live GPS: blue dot, "start guidance", off-route detection and automatic re-route
   - replaces goRoute() / clearRoute() from app.js, takes over the "my location" button

   Fix a missing connection without touching OSM: 3d-overrides.json ->
     "routing": { "block": ["way/123"], "extra": [[[lat,lng],[lat,lng]]] }
   ============================================================ */
(() => {
  'use strict';

  const LAT0 = 30.2429, LNG0 = 57.0775;
  const KLAT = 111320, KLNG = 111320 * Math.cos(LAT0 * Math.PI / 180);
  const toM = c => [(c[0] - LNG0) * KLNG, (c[1] - LAT0) * KLAT];

  // highway -> cost multiplier (1 = the pedestrian's favorite). Motorways and secondary roads are not walkable.
  const WALK = {
    footway: 1.0, pedestrian: 1.0, path: 1.05, cycleway: 1.1, steps: 1.7,
    service: 1.1, residential: 1.15, living_street: 1.1, unclassified: 1.25,
    tertiary: 1.4, tertiary_link: 1.5, track: 1.3
  };
  const MAX_SNAP = 180;     // meters from a place to the nearest mapped path
  const WELD = 3;           // paths whose ends are closer than this (m) are treated as connected
  const SPEED = 75;         // meters per minute (same as before)

  const num = n => (typeof fa === 'function' ? fa(n) : String(n));
  const $ = id => document.getElementById(id);
  const escH = s => (typeof esc === 'function' ? esc(s) : String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  /* ================= graph ================= */
  function buildGraph(geo, ov) {
    const idx = new Map(), nodes = [], nm = [], adj = [], segs = [], par = [];
    const find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
    const union = (a, b) => { par[find(a)] = find(b); };
    const node = c => {
      const k = c[0].toFixed(7) + ',' + c[1].toFixed(7);
      let i = idx.get(k);
      if (i === undefined) { i = nodes.length; idx.set(k, i); nodes.push([c[0], c[1]]); nm.push(toM(c)); adj.push([]); par.push(i); }
      return i;
    };
    const link = (a, b, m, name, hw) => {
      const len = Math.hypot(nm[a][0] - nm[b][0], nm[a][1] - nm[b][1]);
      const si = segs.length;
      segs.push({ a, b, len, m, name: name || '', hw });
      adj[a].push({ to: b, w: len * m, len, seg: si });
      adj[b].push({ to: a, w: len * m, len, seg: si });
      union(a, b);
    };
    const addLine = (coords, hw, name) => {
      const m = WALK[hw];
      if (!m) return;
      for (let i = 1; i < coords.length; i++) {
        const a = node(coords[i - 1]), b = node(coords[i]);
        if (a !== b) link(a, b, m, name, hw);
      }
    };

    const rt = (ov && ov.routing) || {};
    const block = new Set((rt.block || []).map(String));
    (geo.features || []).forEach(f => {
      const p = f.properties || {};
      if (!f.geometry || !p.highway) return;
      if (block.has(String(f.id || p['@id'] || ''))) return;
      const g = f.geometry;
      if (g.type === 'LineString') addLine(g.coordinates, p.highway, p.name);
      else if (g.type === 'MultiLineString') g.coordinates.forEach(c => addLine(c, p.highway, p.name));
    });
    (rt.extra || []).forEach(line => {
      if (Array.isArray(line) && line.length > 1) addLine(line.map(([la, ln]) => [ln, la]), 'footway', '');
    });

    // weld tiny gaps between separate pieces
    const cell = 4, grid = new Map();
    nm.forEach((p, i) => {
      const k = Math.floor(p[0] / cell) + ',' + Math.floor(p[1] / cell);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(i);
    });
    let welded = 0;
    nm.forEach((p, a) => {
      const cx = Math.floor(p[0] / cell), cy = Math.floor(p[1] / cell);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const list = grid.get((cx + dx) + ',' + (cy + dy));
          if (!list) continue;
          list.forEach(b => {
            if (b <= a || find(a) === find(b)) return;
            if (Math.hypot(p[0] - nm[b][0], p[1] - nm[b][1]) <= WELD) { link(a, b, 1.5, '', 'link'); welded++; }
          });
        }
      }
    });

    // the biggest connected piece is "the network"; places snap only to it
    const size = new Map();
    nodes.forEach((_, i) => { const r = find(i); size.set(r, (size.get(r) || 0) + 1); });
    let main = -1, best = 0;
    size.forEach((n, r) => { if (n > best) { best = n; main = r; } });
    segs.forEach(s => { s.main = find(s.a) === main; });

    return { src: geo, nodes, nm, adj, segs, stats: { nodes: nodes.length, segs: segs.length, components: size.size, mainNodes: best, welded } };
  }

  /* ================= snapping + shortest path ================= */
  function snap(G, ll) {            // ll = [lng, lat]
    const [x, y] = toM(ll);
    let best = null;
    for (let i = 0; i < G.segs.length; i++) {
      const s = G.segs[i];
      if (!s.main) continue;
      const A = G.nm[s.a], B = G.nm[s.b];
      const dx = B[0] - A[0], dy = B[1] - A[1], l2 = dx * dx + dy * dy;
      let t = l2 ? ((x - A[0]) * dx + (y - A[1]) * dy) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(x - (A[0] + t * dx), y - (A[1] + t * dy));
      if (!best || d < best.d) best = { seg: i, t, d };
    }
    if (!best) return null;
    const s = G.segs[best.seg], a = G.nodes[s.a], b = G.nodes[s.b];
    best.q = [a[0] + (b[0] - a[0]) * best.t, a[1] + (b[1] - a[1]) * best.t];
    return best;
  }

  class Heap {
    constructor() { this.k = []; this.v = []; }
    get size() { return this.k.length; }
    push(key, val) {
      const k = this.k, v = this.v;
      let i = k.length;
      k.push(key); v.push(val);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (k[p] <= key) break;
        k[i] = k[p]; v[i] = v[p]; i = p;
      }
      k[i] = key; v[i] = val;
    }
    pop() {
      const k = this.k, v = this.v;
      const top = v[0], lk = k.pop(), lv = v.pop();
      const n = k.length;
      if (n) {
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= n) break;
          if (c + 1 < n && k[c + 1] < k[c]) c++;
          if (k[c] >= lk) break;
          k[i] = k[c]; v[i] = v[c]; i = c;
        }
        k[i] = lk; v[i] = lv;
      }
      return top;
    }
  }

  // temporary node sitting on a segment; removed again by detach()
  function attach(G, sn, undo) {
    const s = G.segs[sn.seg];
    const id = G.nodes.length;
    G.nodes.push(sn.q); G.nm.push(toM(sn.q));
    const l1 = sn.t * s.len, l2 = (1 - sn.t) * s.len;
    G.adj.push([{ to: s.a, w: l1 * s.m, len: l1, seg: sn.seg }, { to: s.b, w: l2 * s.m, len: l2, seg: sn.seg }]);
    G.adj[s.a].push({ to: id, w: l1 * s.m, len: l1, seg: sn.seg });
    G.adj[s.b].push({ to: id, w: l2 * s.m, len: l2, seg: sn.seg });
    undo.push(s);
    return id;
  }
  function detach(G, undo) {
    while (undo.length) {
      const s = undo.pop();
      G.adj[s.a].pop(); G.adj[s.b].pop();
      G.adj.pop(); G.nodes.pop(); G.nm.pop();
    }
  }

  function dijkstra(G, src, dst) {
    const N = G.nodes.length;
    const dist = new Float64Array(N).fill(Infinity);
    const prev = new Int32Array(N).fill(-1), pseg = new Int32Array(N).fill(-1);
    const h = new Heap();
    dist[src] = 0; h.push(0, src);
    while (h.size) {
      const u = h.pop();
      if (u === dst) break;
      const du = dist[u];
      const es = G.adj[u];
      for (let i = 0; i < es.length; i++) {
        const e = es[i], nd = du + e.w;
        if (nd < dist[e.to]) { dist[e.to] = nd; prev[e.to] = u; pseg[e.to] = e.seg; h.push(nd, e.to); }
      }
    }
    if (!isFinite(dist[dst])) return null;
    const path = [], segsUsed = [];
    for (let v = dst; v !== -1; v = prev[v]) { path.push(v); if (prev[v] !== -1) segsUsed.push(pseg[v]); }
    path.reverse(); segsUsed.reverse();
    return { path, segsUsed };
  }

  // from / to are [lat, lng] like data.js
  function findRoute(G, from, to) {
    const a = snap(G, [from[1], from[0]]), b = snap(G, [to[1], to[0]]);
    if (!a || !b) return { error: 'شبکه‌ی راه‌ها بارگذاری نشده است.' };
    if (a.d > MAX_SNAP || b.d > MAX_SNAP) return { error: 'موقعیت شروع یا مقصد خیلی از راه‌های نقشه دور است.' };
    const undo = [];
    let res;
    try {
      const va = attach(G, a, undo), vb = attach(G, b, undo);
      if (a.seg === b.seg) {                       // both on the same piece of path
        const s = G.segs[a.seg], l = Math.abs(a.t - b.t) * s.len;
        G.adj[va].push({ to: vb, w: l * s.m, len: l, seg: a.seg });
        G.adj[vb].push({ to: va, w: l * s.m, len: l, seg: a.seg });
      }
      const r = dijkstra(G, va, vb);
      if (!r) return { error: 'مسیری بین این دو مکان پیدا نشد.' };
      const pts = r.path.map(i => [G.nodes[i][0], G.nodes[i][1]]);
      const names = r.segsUsed.map(si => G.segs[si].name || '');
      res = { pts, names, a, b };
    } finally { detach(G, undo); }

    // full polyline: place -> (dashed leg) -> path -> (dashed leg) -> place
    const full = [], fnames = [];
    const push = (p, nameBefore) => {
      const last = full[full.length - 1];
      if (last && Math.hypot((p[0] - last[0]) * KLNG, (p[1] - last[1]) * KLAT) < 0.05) return;
      if (last) fnames.push(nameBefore || '');
      full.push(p);
    };
    push([from[1], from[0]]);
    res.pts.forEach((p, i) => push(p, i === 0 ? '' : res.names[i - 1]));
    push([to[1], to[0]]);

    let walk = 0;
    for (let i = 1; i < res.pts.length; i++) walk += Math.hypot((res.pts[i][0] - res.pts[i - 1][0]) * KLNG, (res.pts[i][1] - res.pts[i - 1][1]) * KLAT);
    const total = walk + a.d + b.d;
    return {
      pts: res.pts, full, fnames,
      leg0: [[from[1], from[0]], res.pts[0]],
      leg1: [res.pts[res.pts.length - 1], [to[1], to[0]]],
      walk, total, access: [a.d, b.d],
      approx: a.d > 70 || b.d > 70,
      steps: buildSteps(full, fnames, total)
    };
  }

  /* ================= turn-by-turn ================= */
  const DIRS = ['شمال', 'شمال‌شرق', 'شرق', 'جنوب‌شرق', 'جنوب', 'جنوب‌غرب', 'غرب', 'شمال‌غرب'];
  const bearing = (a, b) => (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI + 360) % 360;
  const angDiff = (a, b) => { let d = b - a; while (d > 180) d -= 360; while (d <= -180) d += 360; return d; };

  function turnText(d) {
    const ad = Math.abs(d), right = d > 0;
    if (ad > 165) return { icon: '↩', text: 'دور بزنید' };
    if (ad > 125) return { icon: right ? '↘' : '↙', text: right ? 'تند به راست بپیچید' : 'تند به چپ بپیچید' };
    if (ad > 70) return { icon: right ? '➡' : '⬅', text: right ? 'به راست بپیچید' : 'به چپ بپیچید' };
    return { icon: right ? '↗' : '↖', text: right ? 'کمی به راست بپیچید' : 'کمی به چپ بپیچید' };
  }

  function buildSteps(full, fnames, total) {
    const P = full.map(toM);
    const cum = [0];
    for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const L = cum[cum.length - 1] || 0;
    const at = s => {
      s = Math.max(0, Math.min(L, s));
      let i = 1;
      while (i < cum.length - 1 && cum[i] < s) i++;
      const seg = cum[i] - cum[i - 1] || 1, t = (s - cum[i - 1]) / seg;
      return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t];
    };
    const segAt = s => { let i = 1; while (i < cum.length - 1 && cum[i] < s) i++; return i - 1; };
    const lonlat = s => { const q = at(s); return [LNG0 + q[0] / KLNG, LAT0 + q[1] / KLAT]; };

    const steps = [];
    if (L < 1) return [{ s: 0, icon: '🏁', text: 'همین‌جا هستید', at: full[0] }];
    const b0 = bearing(at(0), at(Math.min(L, 12)));
    steps.push({ s: 0, icon: '⬆', text: 'به سمت ' + DIRS[Math.round(b0 / 45) % 8] + ' حرکت کنید', at: full[0] });

    // candidate turns, smoothed over 15 m on both sides so curves don't spam steps
    const cands = [];
    for (let i = 1; i < P.length - 1; i++) {
      const s = cum[i];
      if (s < 8 || L - s < 8) continue;
      const d = angDiff(bearing(at(Math.max(0, s - 15)), P[i]), bearing(P[i], at(Math.min(L, s + 15))));
      if (Math.abs(d) >= 35) cands.push({ s, d });
    }
    const picked = [];
    cands.forEach(c => {
      const last = picked[picked.length - 1];
      if (last && c.s - last.s < 15) { if (Math.abs(c.d) > Math.abs(last.d)) picked[picked.length - 1] = c; }
      else picked.push(c);
    });
    // one long curve = one step: merge neighbouring turns in the same direction
    const merged = [];
    picked.forEach(c => {
      const last = merged[merged.length - 1];
      if (last && c.s - last.s < 40 && (c.d > 0) === (last.d > 0)) { last.s = (last.s + c.s) / 2; last.d += c.d; }
      else merged.push({ s: c.s, d: c.d });
    });
    merged.forEach(c => {
      const t = turnText(c.d);
      const nm = fnames[segAt(Math.min(L, c.s + 2))] || '';
      steps.push({ s: c.s, icon: t.icon, text: t.text + (nm ? ' · ' + nm : ''), at: lonlat(c.s), d: c.d });
    });
    steps.push({ s: L, icon: '🏁', text: 'به مقصد رسیده‌اید', at: full[full.length - 1] });
    for (let i = 0; i < steps.length - 1; i++) steps[i].dist = steps[i + 1].s - steps[i].s;
    return steps;
  }

  /* ================= state ================= */
  const R = { cur: null, fromId: null, toId: null, seq: 0, me: null, watch: null, wantMe: false, follow: false,
    guiding: false, lastReroute: 0, busy: false, l2: null, me2: null, mk3: [], meMk: null, G: null };
  const ovFetch = () => {
    if (!window.__ovPromise) window.__ovPromise = fetch('data/3d-overrides.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({}));
    return window.__ovPromise;
  };
  async function ensureGraph() {
    if (!window.__geoPromise) {
      window.__geoPromise = fetch('data/university_buildings.geojson', { cache: 'no-cache' })
        .then(r => { if (!r.ok) throw new Error('geo ' + r.status); return r.json(); })
        .catch(e => { window.__geoPromise = null; throw e; });
    }
    const geo = await window.__geoPromise;
    if (R.G && R.G.src === geo) return R.G;
    const ov = await ovFetch();
    R.G = buildGraph(geo, ov);
    if (/[?&]debug/.test(location.search) || location.hostname === 'localhost') console.info('[routing graph]', R.G.stats);
    return R.G;
  }

  const fmtM = m => m >= 1000 ? num((m / 1000).toFixed(1).replace(/\.0$/, '')) + ' کیلومتر' : num(Math.max(5, Math.round(m / 5) * 5)) + ' متر';
  const minutes = m => Math.max(1, Math.round(m / SPEED));

  /* ================= styles ================= */
  (function css() {
    const st = document.createElement('style');
    st.textContent = `
#rbar .rt-steps{margin-top:6px}
#rbar .rt-steps summary{cursor:pointer;font-weight:700;font-size:12.5px}
#rbar .rt-steps ol{margin:6px 0 0;padding:0;list-style:none;max-height:26vh;overflow:auto;display:flex;flex-direction:column;gap:5px}
#rbar .rt-steps li{display:flex;gap:8px;align-items:center;font-size:12.5px;line-height:1.5}
#rbar .rt-steps li i{font-style:normal;width:22px;text-align:center;font-size:16px}
#rbar .rt-steps li small{margin-right:auto;color:#475569;white-space:nowrap}
#rbar .nv-main{display:flex;gap:12px;align-items:center}
#rbar .nv-main i{font-style:normal;font-size:30px;line-height:1;width:48px;height:48px;border-radius:14px;background:#1668ff;color:#fff;display:grid;place-items:center;flex:none}
#rbar .nv-main b{display:block;font-size:17px}
#rbar .nv-sub{display:flex;gap:8px;align-items:center;margin-top:8px;font-size:12.5px;flex-wrap:wrap}
#rbar .nv-sub span{flex:1}
#rbar .rt-note{color:#92400e;font-size:12px}
.go.alt{background:#2563eb !important;margin-top:8px}
.rt3-mk{width:28px;height:28px;border-radius:50%;border:3px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.4);color:#fff;font:800 13px/22px Vazirmatn,Tahoma,sans-serif;text-align:center}
.me3{width:20px;height:20px;border-radius:50%;background:#1668ff;border:3px solid #fff;box-shadow:0 0 0 6px rgba(22,104,255,.25),0 2px 8px rgba(0,0,0,.4)}
.me3.hd::before{content:"";position:absolute;left:50%;top:-12px;margin-left:-6px;border:6px solid transparent;border-bottom:10px solid #1668ff;border-top:0}`;
    document.head.appendChild(st);
  })();

  /* ================= drawing: 2D (Leaflet) ================= */
  const ll2 = pts => pts.map(p => [p[1], p[0]]);
  function clear2D() {
    if (R.l2 && typeof map !== 'undefined' && map) map.removeLayer(R.l2);
    R.l2 = null;
  }
  function draw2D() {
    clear2D();
    if (!R.cur || typeof map === 'undefined' || !map || !window.L) return;
    const c = R.cur;
    const layers = [
      L.polyline(ll2(c.pts), { color: '#fff', weight: 10, opacity: 0.95 }),
      L.polyline(ll2(c.pts), { color: '#1668ff', weight: 5, lineCap: 'round' }),
      L.polyline(ll2(c.leg0), { color: '#1668ff', weight: 3, dashArray: '2 8', lineCap: 'round' }),
      L.polyline(ll2(c.leg1), { color: '#1668ff', weight: 3, dashArray: '2 8', lineCap: 'round' }),
      L.circleMarker(ll2([c.leg0[0]])[0], { radius: 8, color: '#fff', weight: 3, fillColor: '#16a34a', fillOpacity: 1 }),
      L.circleMarker(ll2([c.leg1[1]])[0], { radius: 8, color: '#fff', weight: 3, fillColor: '#dc2626', fillOpacity: 1 })
    ];
    R.l2 = L.layerGroup(layers).addTo(map);
  }

  /* ================= drawing: 3D (MapLibre) ================= */
  const ROUTE_LAYERS = ['route-casing', 'route-line', 'route-dots', 'route-leg'];
  function routeFC() {
    const c = R.cur;
    return { type: 'FeatureCollection', features: c ? [
      { type: 'Feature', properties: { kind: 'main' }, geometry: { type: 'LineString', coordinates: c.pts } },
      { type: 'Feature', properties: { kind: 'leg' }, geometry: { type: 'LineString', coordinates: c.leg0 } },
      { type: 'Feature', properties: { kind: 'leg' }, geometry: { type: 'LineString', coordinates: c.leg1 } }
    ] : [] };
  }
  function clear3D() {
    R.mk3.forEach(m => m.remove());
    R.mk3 = [];
    if (typeof map3d !== 'undefined' && map3d && map3d.getSource && map3d.getSource('route3d')) map3d.getSource('route3d').setData({ type: 'FeatureCollection', features: [] });
  }
  function draw3D() {
    if (typeof map3d === 'undefined' || !map3d || !window.maplibregl) return;
    if (!map3d.isStyleLoaded()) { map3d.once('idle', draw3D); return; }
    if (!map3d.getSource('route3d')) {
      map3d.addSource('route3d', { type: 'geojson', data: routeFC() });
      const main = ['==', ['get', 'kind'], 'main'], leg = ['==', ['get', 'kind'], 'leg'];
      const w = (a, b) => ['interpolate', ['linear'], ['zoom'], 15, a, 19, b];
      map3d.addLayer({ id: 'route-casing', type: 'line', source: 'route3d', filter: main, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': w(7, 17) } });
      map3d.addLayer({ id: 'route-line', type: 'line', source: 'route3d', filter: main, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1668ff', 'line-width': w(4, 11) } });
      map3d.addLayer({ id: 'route-dots', type: 'line', source: 'route3d', filter: main, layout: { 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': w(1.4, 3.6), 'line-dasharray': [0.1, 2.4] } });
      map3d.addLayer({ id: 'route-leg', type: 'line', source: 'route3d', filter: leg, layout: { 'line-cap': 'round' }, paint: { 'line-color': '#1668ff', 'line-width': w(2.5, 6), 'line-dasharray': [1, 2] } });
    } else {
      map3d.getSource('route3d').setData(routeFC());
    }
    ROUTE_LAYERS.forEach(id => { if (map3d.getLayer(id)) map3d.moveLayer(id); });   // keep on top of the scene
    R.mk3.forEach(m => m.remove());
    R.mk3 = [];
    if (R.cur) {
      [[R.cur.leg0[0], 'A', '#16a34a'], [R.cur.leg1[1], 'B', '#dc2626']].forEach(([p, t, col]) => {
        const el = document.createElement('div');
        el.className = 'rt3-mk';
        el.style.background = col;
        el.textContent = t;
        R.mk3.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(p).addTo(map3d));
      });
    }
  }
  window.onScene3DBuilt = () => { if (R.cur) draw3D(); };

  function fitRoute() {
    const c = R.cur;
    if (!c) return;
    const mobile = typeof isMobile === 'function' && isMobile();
    if (typeof is3dMode !== 'undefined' && is3dMode && typeof map3d !== 'undefined' && map3d) {
      const b = new maplibregl.LngLatBounds();
      c.full.forEach(p => b.extend(p));
      map3d.fitBounds(b, { padding: { top: 120, bottom: mobile ? 300 : 150, left: 50, right: mobile ? 50 : 430 }, maxZoom: 19, duration: 800 });
    } else if (typeof map !== 'undefined' && map && window.L) {
      map.fitBounds(L.latLngBounds(ll2(c.full)), { paddingTopLeft: [40, mobile ? 115 : 95], paddingBottomRight: [40, mobile ? 260 : 150], maxZoom: 19 });
    }
  }

  /* ================= route bar (reuses #rbar) ================= */
  function placeOf(id) {
    if (id === 'me') return R.me ? { name: 'موقعیت من', ll: [R.me.lat, R.me.lng], id: 'me' } : null;
    return (typeof DATA !== 'undefined' && DATA[id]) ? { name: DATA[id].name, ll: DATA[id].ll, id } : null;
  }
  function gmapsUrl(c) {
    return 'https://www.google.com/maps/dir/?api=1&origin=' + c.leg0[0][1] + ',' + c.leg0[0][0] + '&destination=' + c.leg1[1][1] + ',' + c.leg1[1][0] + '&travelmode=walking';
  }

  function renderBar() {
    const bar = $('rbar'), c = R.cur;
    if (!bar || !c) return;
    bar.classList.add('show');
    const steps = c.steps.map(s => '<li><i>' + s.icon + '</i><span>' + escH(s.text) + '</span>' + (s.dist ? '<small>' + fmtM(s.dist) + '</small>' : '') + '</li>').join('');
    bar.innerHTML =
      '<div class="rt-title">' + escH(c.A.name) + ' ← ' + escH(c.B.name) + '</div>' +
      '<div>' + fmtM(c.total) + '، حدود ' + num(minutes(c.total)) + ' دقیقه پیاده' + '</div>' +
      (c.approx ? '<div class="rt-note">قسمتی از مسیر (خط‌چین) تا نزدیک‌ترین راه ثبت‌شده، تقریبی است.</div>' : '') +
      '<details class="rt-steps"><summary>مراحل مسیر (' + num(c.steps.length) + ')</summary><ol>' + steps + '</ol></details>' +
      '<div class="rb"><button type="button" id="rgo">🧭 شروع راهنمایی</button>' +
      (c.A.id === 'me' ? '' : '<button type="button" id="rsw">🔁 برعکس</button>') +
      '<a class="g" target="_blank" rel="noopener" href="' + gmapsUrl(c) + '">گوگل‌مپ</a>' +
      '<button type="button" id="rcl">بستن</button></div>';
    $('rgo').onclick = startGuide;
    if ($('rsw')) $('rsw').onclick = () => goRoute(c.B.id, c.A.id);
    $('rcl').onclick = clearRoute;
  }

  function showError(msg) {
    const bar = $('rbar');
    if (!bar) return;
    bar.classList.add('show');
    bar.innerHTML = '<div class="rt-title">' + escH(msg) + '</div><div class="rb"><button type="button" id="rcl">بستن</button></div>';
    $('rcl').onclick = clearRoute;
  }

  /* ================= routing entry points ================= */
  function getFix() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) { reject(new Error('نقشه نمی‌تواند موقعیت شما را پیدا کند.')); return; }
      navigator.geolocation.getCurrentPosition(p => { setMe(p); resolve(); },
        () => reject(new Error('دسترسی به موقعیت داده نشد. اجازه‌ی مکان‌یابی را در تنظیمات مرورگر فعال کنید.')),
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 });
    });
  }

  function clearDrawn() { clear2D(); clear3D(); }

  async function goRoute(fi, ti, opts) {
    opts = opts || {};
    const my = ++R.seq;
    const bar = $('rbar');
    clearDrawn();
    if (bar) { bar.classList.add('show'); bar.innerHTML = 'در حال پیدا کردن مسیر...'; }
    if (typeof setSheetOpen === 'function') setSheetOpen(false);
    try {
      if (fi === 'me' && !R.me) await getFix();
      const A = placeOf(fi), B = placeOf(ti);
      if (!A || !B) throw new Error('مبدا یا مقصد پیدا نشد.');
      const G = await ensureGraph();
      if (my !== R.seq) return;
      const res = findRoute(G, A.ll, B.ll);
      if (my !== R.seq) return;
      if (res.error) { R.cur = null; window.ROUTE_ENDS = []; showError(res.error); return; }
      R.cur = Object.assign(res, { A, B });
      R.fromId = fi; R.toId = ti;
      window.ROUTE_ENDS = [fi, ti].filter(x => typeof x === 'number');
      draw2D(); draw3D();
      if (!opts.noFit) fitRoute();
      if (R.guiding || opts.guide) { R.guiding = true; navUpdate(true); } else renderBar();
      if (window.updatePins3D) window.updatePins3D();
    } catch (e) {
      if (my !== R.seq) return;
      console.error(e);
      showError(e && e.message ? e.message : 'مسیریابی انجام نشد.');
    }
  }

  function clearRoute() {
    R.seq++;
    clearDrawn();
    R.cur = null; R.guiding = false;
    window.ROUTE_ENDS = [];
    const bar = $('rbar');
    if (bar) { bar.classList.remove('show'); bar.innerHTML = ''; }
    stopWatchIfIdle();
    if (window.updatePins3D) window.updatePins3D();
  }

  /* ================= live GPS ================= */
  function setMe(pos) {
    const c = pos.coords;
    R.me = { lng: c.longitude, lat: c.latitude, acc: c.accuracy || 20, heading: (typeof c.heading === 'number' && !isNaN(c.heading)) ? c.heading : null };
    drawMe();
  }

  function drawMe() {
    const m = R.me;
    if (!m) return;
    if (typeof map !== 'undefined' && map && window.L) {
      if (R.me2) map.removeLayer(R.me2);
      R.me2 = L.layerGroup([
        L.circle([m.lat, m.lng], { radius: m.acc, color: '#0ea5e9', weight: 1.5, fillOpacity: 0.16 }),
        L.circleMarker([m.lat, m.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#1668ff', fillOpacity: 1 })
      ]).addTo(map);
    }
    if (typeof map3d !== 'undefined' && map3d && window.maplibregl) {
      if (!R.meMk) {
        const el = document.createElement('div');
        el.className = 'me3';
        R.meMk = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([m.lng, m.lat]).addTo(map3d);
      }
      R.meMk.setLngLat([m.lng, m.lat]);
      R.meMk.getElement().classList.toggle('hd', m.heading !== null);
    }
  }

  function startWatch() {
    if (R.watch !== null) return;
    if (!navigator.geolocation) { if (typeof toast === 'function') toast('مرورگر شما موقعیت‌یابی را پشتیبانی نمی‌کند.'); return; }
    R.watch = navigator.geolocation.watchPosition(onFix, () => {
      if (typeof toast === 'function') toast('دسترسی به موقعیت داده نشد. اجازه‌ی مکان‌یابی را فعال کنید.');
      stopWatch();
    }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }
  function stopWatch() {
    if (R.watch !== null) navigator.geolocation.clearWatch(R.watch);
    R.watch = null; R.follow = false;
    if (R.me2 && typeof map !== 'undefined' && map) { map.removeLayer(R.me2); R.me2 = null; }
    if (R.meMk) { R.meMk.remove(); R.meMk = null; }
  }
  function stopWatchIfIdle() { if (!R.guiding && !R.wantMe) stopWatch(); }

  function onFix(pos) {
    const first = !R.me;
    setMe(pos);
    if (R.guiding && R.cur) navUpdate(false);
    else if (R.follow || first) { centerOnMe(first); }
  }

  function centerOnMe(first) {
    const m = R.me;
    if (!m) return;
    if (typeof is3dMode !== 'undefined' && is3dMode && typeof map3d !== 'undefined' && map3d) {
      map3d.easeTo({ center: [m.lng, m.lat], zoom: Math.max(map3d.getZoom(), 18), duration: first ? 900 : 500 });
    } else if (typeof map !== 'undefined' && map) {
      map.setView([m.lat, m.lng], Math.max(map.getZoom(), 18));
    }
  }

  // "my location" button: show the blue dot, keep following, tap again to re-center
  function onLocClick() {
    if (R.watch === null) {
      R.wantMe = true; R.follow = true;
      if (typeof toast === 'function') toast('در حال یافتن موقعیت شما...', 2200);
      startWatch();
    } else { R.follow = true; centerOnMe(false); }
  }
  document.addEventListener('click', e => {
    if (!e.target.closest || !e.target.closest('#loc')) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    onLocClick();
  }, true);

  /* ================= guidance ================= */
  function projectOnRoute(m) {
    const c = R.cur, P = c.full.map(toM), me = toM([m.lng, m.lat]);
    let best = null, acc = 0;
    for (let i = 1; i < P.length; i++) {
      const dx = P[i][0] - P[i - 1][0], dy = P[i][1] - P[i - 1][1], l2 = dx * dx + dy * dy, l = Math.sqrt(l2);
      let t = l2 ? ((me[0] - P[i - 1][0]) * dx + (me[1] - P[i - 1][1]) * dy) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(me[0] - (P[i - 1][0] + t * dx), me[1] - (P[i - 1][1] + t * dy));
      if (!best || d < best.d) best = { d, s: acc + t * l };
      acc += l;
    }
    return best;
  }

  function startGuide() {
    if (!R.cur) return;
    R.guiding = true; R.follow = true;
    startWatch();
    if (!R.me && typeof toast === 'function') toast('در حال یافتن موقعیت شما...', 2500);
    navUpdate(true);
    if (R.me) centerOnMe(true);
  }

  function endGuide() {
    R.guiding = false; R.follow = false;
    stopWatchIfIdle();
    if (R.cur) renderBar();
  }

  function navUpdate(force) {
    const c = R.cur, bar = $('rbar');
    if (!c || !bar) return;
    bar.classList.add('show');
    let main, sub;
    if (!R.me) {
      main = '<div class="nv-main"><i>📡</i><div><b>در حال یافتن موقعیت…</b><span>' + escH(c.B.name) + '</span></div></div>';
      sub = '';
    } else {
      const pr = projectOnRoute(R.me);
      const now = Date.now();
      if (pr.d > Math.max(40, R.me.acc * 1.3) && !force) {
        if (now - R.lastReroute > 8000 && !R.busy) {
          R.lastReroute = now; R.busy = true;
          if (typeof toast === 'function') toast('از مسیر خارج شدید؛ مسیر جدید پیدا می‌شود…', 2500);
          goRoute('me', R.toId, { guide: true, noFit: true }).then(() => { R.busy = false; }, () => { R.busy = false; });
        }
        return;
      }
      const remaining = Math.max(0, c.total - pr.s);
      if (remaining < 18 && !force) {
        if (typeof toast === 'function') toast('به مقصد رسیدید: ' + c.B.name, 4000);
        endGuide();
        return;
      }
      const next = c.steps.find(s => s.s > pr.s + 3) || c.steps[c.steps.length - 1];
      main = '<div class="nv-main"><i>' + next.icon + '</i><div><b>' + (next.s - pr.s > 8 ? 'پس از ' + fmtM(next.s - pr.s) : 'اکنون') + '</b><span>' + escH(next.text) + '</span></div></div>';
      sub = '<span>' + fmtM(remaining) + ' · حدود ' + num(minutes(remaining)) + ' دقیقه</span>';
      if (R.follow) centerOnMe(false);
    }
    bar.innerHTML = main + '<div class="nv-sub">' + sub + '<button type="button" id="nvc" aria-label="برگشت به موقعیت من">◎</button><button type="button" id="nve">پایان</button></div>';
    $('nvc').onclick = () => { R.follow = true; centerOnMe(false); };
    $('nve').onclick = endGuide;
  }

  /* ================= hooks into app.js ================= */
  window.goRoute = goRoute;
  window.clearRoute = clearRoute;

  // "route from my location" button inside the place card
  if (typeof renderDetail === 'function' && !renderDetail.__rt) {
    const base = renderDetail;
    const wrapped = function () {
      base();
      try {
        const d = $('detail');
        if (!d || d.hidden || typeof sel === 'undefined' || sel === null) return;
        const go = d.querySelector('a.go');
        if (!go || d.querySelector('#rme')) return;
        const b = document.createElement('button');
        b.id = 'rme'; b.type = 'button'; b.className = 'go alt';
        b.textContent = '🧭 مسیر پیاده از موقعیت من';
        b.onclick = () => goRoute('me', sel);
        go.after(b);
      } catch (e) { /* the card still works without the button */ }
    };
    wrapped.__rt = true;
    window.renderDetail = wrapped;
  }

  // for tests and the dev console
  window.RouteEngine = { buildGraph, findRoute, buildSteps, snap };
})();
