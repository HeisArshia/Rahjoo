/* ============================================================
   map3d-style.js  v3  -  stylized "toy city" 3D map
   Replaces init3DMap() / sync3DPins() from app.js. Load AFTER app.js.

   The scene is built ENTIRELY from two files, so updating the map
   never needs code changes:
     1. university_buildings.geojson   (export from OSM / Overpass)
     2. 3d-overrides.json              (optional manual fixes)

   New in v3
     - roofs colored by the category of the place inside (data.js)
     - window rows on the walls (real geometry, zoom >= windowMinZoom)
     - dark hatched ground outside the campus
     - asphalt roads: light edge + dashed center line
     - roundabout gardens
     - rows of trees along the main roads
     - low wall with iron bars around the campus (gaps at roads and gates)
     - gold glow around the selected building
     - category-colored pins + name tags that hide when they overlap
   Turf.js is OPTIONAL (better roof ridges when present).
   Dev console:  reload3DScene()  re-reads both files without a page reload.
   ============================================================ */
(() => {
  'use strict';

  /* ---------- settings (can also be changed from 3d-overrides.json -> "config") ---------- */
  const CFG = {
    center: [57.077542, 30.242867],   // [lng, lat]
    sunBearing: 220,                  // direction the light comes FROM (220 = south-west)
    shadowRatio: 0.7,                 // shadow length = height * ratio
    shadowOpacity: 0.22,
    maxWallHeight: 18,                // caps untagged/placeholder heights (explicit overrides ignore it)
    defaultWallHeight: 9,
    levelHeight: 3.5,
    treeSpacing: 9,                   // meters between scattered trees
    treeRowSpacing: 6,                // meters between trees on a natural=tree_row
    maxTrees: 3500,
    roofSteps: 4,
    windows: true,                    // window rows on walls
    windowSpacing: 5,                 // meters between window centers
    windowMinZoom: 17,                // windows appear from this zoom
    maxWindows: 14000,
    fence: true,                      // wall + iron bars around the campus
    avenue: true,                     // trees along main roads
    avenueSpacing: 18,
    avenueRange: 150,                 // main roads farther than this from the campus get no trees
    hatch: true,                      // dark hatched area outside the campus
    labelZoom: 16.7,                  // name tags appear from this zoom
    sky: ['#9fd0f0', '#eaf5fc'],
    pal: {
      desert: '#dccfae',
      campus: '#d3d6c9',
      outside: '#4a5560',
      grass: '#8fc45e',
      plaza: '#f0e8d2',
      parking: '#6f747b',
      water: '#7cc6e6',
      pitch: '#c9b27a',
      track: '#b5533c',
      roadCasing: '#efe9d6',
      road: '#4f535a',
      roadDash: '#f3eedc',
      aisle: '#7a7f87',
      path: '#f6f1e1',
      garden: '#7fb866',
      pond: '#7cc6d6',
      walls: ['#f7f2e8', '#efe7d4', '#f3ece0'],
      roofs: ['#e07b39', '#d96a2b', '#e88c4c'],
      mosqueRoof: '#2fa39a',
      winLit: '#9fc4da',
      winDark: '#4f7289',
      fenceWall: '#cbbf9f',
      fenceIron: '#3f4756',
      gatePost: '#c2185b',
      trunk: '#7b4f2e',
      leaves: ['#4aa83a', '#5bb544', '#3f9a37', '#6cbf4a']
    },
    sportColors: { tennis: '#c8683c', soccer: '#76bf55', football: '#76bf55', futsal: '#6fb3a8', basketball: '#d9a441', volleyball: '#d9c27a' }
  };

  const DEV = location.protocol === 'file:' || location.hostname === 'localhost' || /[?&]debug/.test(location.search);

  /* ---------- geometry helpers (meters <-> degrees) ---------- */
  const LAT0 = CFG.center[1], LNG0 = CFG.center[0];
  const KLAT = 111320;
  const KLNG = 111320 * Math.cos(LAT0 * Math.PI / 180);
  const toM = c => [(c[0] - LNG0) * KLNG, (c[1] - LAT0) * KLAT];
  const fromM = p => [LNG0 + p[0] / KLNG, LAT0 + p[1] / KLAT];

  const polysOf = g => !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  const linesOf = g => !g ? [] : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
  const isPoly = f => f.geometry && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon');
  const isLine = f => f.geometry && (f.geometry.type === 'LineString' || f.geometry.type === 'MultiLineString');
  const isPoint = f => f.geometry && f.geometry.type === 'Point';

  function signedArea(r) {
    let a = 0;
    const [ox, oy] = r[0];
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const xi = (r[i][0] - ox) * KLNG, yi = (r[i][1] - oy) * KLAT;
      const xj = (r[j][0] - ox) * KLNG, yj = (r[j][1] - oy) * KLAT;
      a += xj * yi - xi * yj;
    }
    return a / 2;
  }
  const ringArea = r => Math.abs(signedArea(r));
  function ringPerimeter(r) {
    let p = 0;
    for (let i = 1; i < r.length; i++) p += Math.hypot((r[i][0] - r[i - 1][0]) * KLNG, (r[i][1] - r[i - 1][1]) * KLAT);
    return p;
  }
  const ringBBox = r => {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    r.forEach(([x, y]) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; });
    return { x0, y0, x1, y1 };
  };
  const ringCenter = r => {
    let x = 0, y = 0;
    const n = r.length - 1 || 1;
    for (let i = 0; i < n; i++) { x += r[i][0]; y += r[i][1]; }
    return [x / n, y / n];
  };
  function inRing(x, y, r) {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  const inPoly = (x, y, poly) => inRing(x, y, poly[0]) && !poly.slice(1).some(h => inRing(x, y, h));

  function nearestOnSeg(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return { t, d: Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy)) };
  }

  function disc(lng, lat, r, n = 8) {
    const ring = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      ring.push([lng + Math.cos(a) * r / KLNG, lat + Math.sin(a) * r / KLAT]);
    }
    ring.push(ring[0]);
    return [ring];
  }

  // axis-aligned small square (meters) around a lng/lat point
  function squareAt(lng, lat, half) {
    const dx = half / KLNG, dy = half / KLAT;
    return [[[lng - dx, lat - dy], [lng + dx, lat - dy], [lng + dx, lat + dy], [lng - dx, lat + dy], [lng - dx, lat - dy]]];
  }

  // rectangle along a segment (meters), width w, from distance s0 to s1 along p0->p1
  function stripAlong(p0, ux, uy, s0, s1, w) {
    const nx = -uy * w / 2, ny = ux * w / 2;
    const a = [p0[0] + ux * s0, p0[1] + uy * s0], b = [p0[0] + ux * s1, p0[1] + uy * s1];
    const ring = [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]].map(fromM);
    ring.push(ring[0]);
    return [ring];
  }

  function hull(pts) {
    pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [];
    for (const p of pts) {
      while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
      lo.push(p);
    }
    const up = [];
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop();
      up.push(p);
    }
    up.pop(); lo.pop();
    const h = lo.concat(up);
    h.push(h[0]);
    return h;
  }

  // sun / shadow direction (recomputed per build, because config can change)
  let SE = 0, SN = 0, SUNX = 0, SUNY = 0;
  const setSun = () => {
    const b = ((CFG.sunBearing + 180) % 360) * Math.PI / 180;
    SE = Math.sin(b); SN = Math.cos(b);
    const s = CFG.sunBearing * Math.PI / 180;
    SUNX = Math.sin(s); SUNY = Math.cos(s);
  };
  function shadowOf(ring, h) {
    const len = h * CFG.shadowRatio;
    const dx = SE * len / KLNG, dy = SN * len / KLAT;
    const pts = [];
    ring.forEach(p => { pts.push(p, [p[0] + dx, p[1] + dy]); });
    return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [hull(pts)] } };
  }

  const mulberry32 = a => () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };

  /* ---------- colors ---------- */
  const HEX6 = /^#[0-9a-f]{6}$/i;
  const okColor = c => (typeof c === 'string' && c && window.CSS && CSS.supports && CSS.supports('color', c)) ? c : null;
  const hex2rgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const rgb2hex = c => '#' + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  // mix color a toward color b by k (0..1). Non-hex colors (css names) are returned unchanged.
  const mixHex = (a, b, k) => {
    if (!HEX6.test(a) || !HEX6.test(b)) return a;
    const A = hex2rgb(a), B = hex2rgb(b);
    return rgb2hex(A.map((v, i) => v + (B[i] - v) * k));
  };
  const lum = h => { if (!HEX6.test(h)) return 0.5; const [r, g, b] = hex2rgb(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };

  // shrink a footprint inward by d meters (for roof tiers)
  function insetPoly(outer, d, r) {
    if (window.turf && turf.buffer) {
      try {
        const b = turf.buffer({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [outer] } }, -d, { units: 'meters' });
        if (b && b.geometry && b.geometry.coordinates && b.geometry.coordinates.length) return b.geometry;
        return null;
      } catch (e) { return null; }
    }
    const k = 1 - d / r;
    if (k <= 0.05) return null;
    const [cx, cy] = ringCenter(outer);
    return { type: 'Polygon', coordinates: [outer.map(p => [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k])] };
  }

  /* ---------- road classes ---------- */
  const ROAD_W = { major: 9, minor: 6, aisle: 3.5, path: 2.2, track: 7 };
  function roadClass(p) {
    if (p.leisure === 'track') return 'track';
    const h = p.highway;
    if (!h) return null;
    if (['trunk', 'trunk_link', 'primary', 'secondary', 'tertiary', 'tertiary_link'].includes(h)) return 'major';
    if (h === 'service') return p.service === 'parking_aisle' ? 'aisle' : 'minor';
    if (['residential', 'unclassified', 'living_street'].includes(h)) return 'minor';
    if (['footway', 'pedestrian', 'steps', 'path', 'cycleway'].includes(h)) return 'path';
    return null; // construction, crossings...
  }
  // pixel width that equals "m" real meters at every zoom
  const lw = m => ['interpolate', ['exponential', 2], ['zoom'], 12, m * 0.0019, 21, m * 15.5];
  const lwProp = ['interpolate', ['exponential', 2], ['zoom'], 12, ['*', ['get', 'w'], 0.0019], 21, ['*', ['get', 'w'], 15.5]];

  const fc = features => ({ type: 'FeatureCollection', features });

  /* ---------- link buildings <-> data.js entries ---------- */
  const osmIds = it => [].concat(it.osm || []).map(String);
  const isGateName = n => /^ورودی/.test(n || '');
  const CAT_RANK = { edu: 0, admin: 1, life: 2, sport: 3, faith: 4, service: 6 };

  let BLD_ENTRY = new Map();   // building osm id -> data.js entry id
  let ENTRY_BLD = new Map();   // data.js entry id -> [building osm ids]
  let TOP = new Map();         // data.js entry id -> roof top height (m), used to lift the pins

  function entryForBuilding(osm, name) {
    if (typeof DATA === 'undefined') return null;
    const id = BLD_ENTRY.get(osm);
    if (id !== undefined) return DATA[id];
    return DATA.find(d => !d.indoor && osm && osmIds(d).includes(osm)) ||
           (name ? DATA.find(d => !d.indoor && d.name === name) : null) || null;
  }

  /* ---------- scene bookkeeping ---------- */
  let LAYERS = [], SOURCES = [];
  let hlKey = '';

  function clearScene() {
    LAYERS.forEach(id => { if (map3d.getLayer(id)) map3d.removeLayer(id); });
    SOURCES.forEach(id => { if (map3d.getSource(id)) map3d.removeSource(id); });
    LAYERS = []; SOURCES = []; hlKey = '';
    BLD_ENTRY = new Map(); ENTRY_BLD = new Map(); TOP = new Map();
  }

  /* ---------- roofs ---------- */
  function roofTiers(outer, A, Pm, top, color, shape, riseOv, props) {
    const slab = 0.45, out = [];
    const mk = (geom, base, height, col) => out.push({ type: 'Feature', properties: { ...props, base, height, color: col }, geometry: geom });
    mk({ type: 'Polygon', coordinates: [outer] }, top, top + slab, mixHex(color, '#000000', 0.12));
    if (shape === 'flat') return { tiers: out, rise: 0, slab };

    const r = Math.max(0.8, 1.2 * A / Pm);              // rough half-width of the building
    const dome = shape === 'dome';
    const N = dome ? 6 : (A < 60 ? 2 : CFG.roofSteps);
    const maxInset = r * (dome ? 0.95 : 0.85);
    const rise = riseOv > 0 ? riseOv : dome ? Math.min(8, Math.max(1.2, r * 0.9)) : Math.min(4.5, Math.max(0.9, r * 0.55));
    let used = 0;
    for (let i = 1; i <= N; i++) {
      const t = dome ? 1 - Math.sqrt(1 - Math.pow((i - 0.5) / N, 2)) : i / N;
      const g = insetPoly(outer, maxInset * t, r);
      if (!g) break;
      mk(g, top + slab + rise * (i - 1) / N, top + slab + rise * i / N, mixHex(color, '#ffffff', 0.04 * i));
      used = i;
    }
    return { tiers: out, rise: rise * used / N, slab };
  }

  /* ---------- window rows: thin slabs standing 3-20 cm off the wall ---------- */
  function windowsFor(outer, base, top, count) {
    const out = [];
    const ccw = signedArea(outer) > 0;
    const floors = Math.max(1, Math.min(6, Math.round((top - base) / CFG.levelHeight)));
    const fh = (top - base) / floors;
    for (let i = 1; i < outer.length; i++) {
      const a = outer[i - 1], b = outer[i];
      const ex = (b[0] - a[0]) * KLNG, ey = (b[1] - a[1]) * KLAT, l = Math.hypot(ex, ey);
      if (l < 4) continue;
      const nx = ccw ? ey / l : -ey / l, ny = ccw ? -ex / l : ex / l;   // outward normal
      const lit = nx * SUNX + ny * SUNY;
      const color = lit > 0.3 ? CFG.pal.winLit : CFG.pal.winDark;
      const n = Math.max(1, Math.floor(l / CFG.windowSpacing));
      for (let m = 0; m < n; m++) {
        const u0 = (m + 0.22) / n, u1 = (m + 0.78) / n;
        if ((u1 - u0) * l < 1.1) continue;
        const p0x = ex * u0, p0y = ey * u0, p1x = ex * u1, p1y = ey * u1;
        const t0 = 0.03, t1 = 0.2;
        const ring = [
          [p0x + nx * t0, p0y + ny * t0], [p1x + nx * t0, p1y + ny * t0],
          [p1x + nx * t1, p1y + ny * t1], [p0x + nx * t1, p0y + ny * t1]
        ].map(q => [a[0] + q[0] / KLNG, a[1] + q[1] / KLAT]);
        ring.push(ring[0]);
        for (let f = 0; f < floors; f++) {
          if (count.n >= CFG.maxWindows) return out;
          count.n++;
          out.push({
            type: 'Feature',
            properties: { base: base + fh * (f + 0.3), height: base + fh * (f + 0.76), color },
            geometry: { type: 'Polygon', coordinates: [ring] }
          });
        }
      }
    }
    return out;
  }

  /* ---------- wall + iron bars around the campus ---------- */
  function buildFence(ring, roadFeats, gates) {
    const P = CFG.pal, out = [];
    const pts = ring.map(toM);
    const n = pts.length - 1;
    if (n < 3) return out;
    const len = [], dir = [];
    for (let i = 0; i < n; i++) {
      const dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dy);
      len.push(l); dir.push(l ? [dx / l, dy / l] : [1, 0]);
    }
    const gaps = Array.from({ length: n }, () => []);   // [from, to, isGate]

    // every road / path that crosses the boundary opens a gap
    roadFeats.forEach(rf => {
      const half = Math.max(2.2, ROAD_W[rf.properties.cls] / 2 + 1.4);
      linesOf(rf.geometry).forEach(c => {
        for (let k = 1; k < c.length; k++) {
          const q0 = toM(c[k - 1]), q1 = toM(c[k]);
          const sx = q1[0] - q0[0], sy = q1[1] - q0[1];
          for (let i = 0; i < n; i++) {
            const p0 = pts[i];
            const rx = pts[i + 1][0] - p0[0], ry = pts[i + 1][1] - p0[1];
            const den = rx * sy - ry * sx;
            if (Math.abs(den) < 1e-9) continue;
            const qx = q0[0] - p0[0], qy = q0[1] - p0[1];
            const t = (qx * sy - qy * sx) / den, u = (qx * ry - qy * rx) / den;
            if (t < 0 || t > 1 || u < 0 || u > 1) continue;
            gaps[i].push([t * len[i] - half, t * len[i] + half, 0]);
          }
        }
      });
    });

    // gate entries from data.js ("ورودی ...") open a gap too, with pink posts
    const posts = [];
    gates.forEach(g => {
      const [gx, gy] = toM([g.ll[1], g.ll[0]]);
      let best = null;
      for (let i = 0; i < n; i++) {
        const r = nearestOnSeg(gx, gy, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
        if (!best || r.d < best.d) best = { ...r, i };
      }
      if (best && best.d < 70) {
        const s = best.t * len[best.i];
        gaps[best.i].push([s - 4.2, s + 4.2, 1]);
        [-4.2, 4.2].forEach(o => {
          const q = [pts[best.i][0] + dir[best.i][0] * (s + o), pts[best.i][1] + dir[best.i][1] * (s + o)];
          posts.push(fromM(q));
        });
      }
    });

    for (let i = 0; i < n; i++) {
      const g = gaps[i].sort((a, b) => a[0] - b[0]);
      const open = [];
      let cur = 0;
      g.forEach(([a, b]) => {
        if (a > cur) open.push([cur, Math.min(a, len[i])]);
        cur = Math.max(cur, b);
      });
      if (cur < len[i]) open.push([cur, len[i]]);
      open.forEach(([s0, s1]) => {
        if (s1 - s0 < 0.3) return;
        const a = s0 <= 0 ? -0.25 : s0, b = s1 >= len[i] ? len[i] + 0.25 : s1;
        const [ux, uy] = dir[i], p0 = pts[i];
        out.push({ type: 'Feature', properties: { base: 0, height: 1.5, color: P.fenceWall }, geometry: { type: 'Polygon', coordinates: stripAlong(p0, ux, uy, a, b, 0.5) } });
        out.push({ type: 'Feature', properties: { base: 3.0, height: 3.25, color: P.fenceIron }, geometry: { type: 'Polygon', coordinates: stripAlong(p0, ux, uy, a, b, 0.2) } });
        for (let s = a + 0.4; s < b - 0.2; s += 2.0) {
          const q = fromM([p0[0] + ux * s, p0[1] + uy * s]);
          out.push({ type: 'Feature', properties: { base: 1.5, height: 3.1, color: P.fenceIron }, geometry: { type: 'Polygon', coordinates: squareAt(q[0], q[1], 0.11) } });
        }
      });
    }
    posts.forEach(q => out.push({ type: 'Feature', properties: { base: 0, height: 3.4, color: P.gatePost }, geometry: { type: 'Polygon', coordinates: squareAt(q[0], q[1], 0.28) } }));
    return out;
  }

  // 16x16 diagonal hatch (raw RGBA) for the area outside the campus
  function hatchImage() {
    const S = 16, data = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        if ((x + y) % S < 2) {
          const i = (y * S + x) * 4;
          data[i] = 52; data[i + 1] = 64; data[i + 2] = 76; data[i + 3] = 150;
        }
      }
    }
    return { width: S, height: S, data };
  }

  /* ---------- build everything ---------- */
  function buildScene(data, ov) {
    const P = CFG.pal;
    setSun();
    const feats = Array.isArray(data.features) ? data.features : [];
    const pr = f => f.properties || {};
    const idOf = f => String(f.id || pr(f)['@id'] || '');
    const nameOf = f => pr(f).name || pr(f)['name:en'] || '';

    const GREEN_LEISURE = ['park', 'garden', 'nature_reserve'];
    const GREEN_LANDUSE = ['grass', 'forest', 'meadow', 'recreation_ground'];
    const GREEN_NATURAL = ['wood', 'scrub', 'grassland'];
    const BLDG_AMENITY = ['college', 'library', 'place_of_worship', 'restaurant'];
    const BARRIERS = { fence: 0.5, wall: 0.8, retaining_wall: 0.8, city_wall: 0.8, hedge: 1.2 };
    const WATERWAYS = ['stream', 'canal', 'river', 'drain', 'ditch'];

    const ground = [], green = [], plaza = [], water = [], bldgs = [], pitches = [], parking = [];
    const roads = [], barriers = [], treePts = [], treeRows = [], rounds = [];

    feats.forEach(f => {
      const p = pr(f);
      if (isPoly(f)) {
        if (p.amenity === 'university') { ground.push(f); return; }
        if ((p.building && p.building !== 'no') || p['building:part'] || BLDG_AMENITY.includes(p.amenity)) { bldgs.push(f); return; }
        if (p.amenity === 'parking') { parking.push({ type: 'Feature', properties: {}, geometry: f.geometry }); return; }
        if (p.leisure === 'pitch' || p.leisure === 'track') {
          const sport = String(p.sport || '').split(';')[0];
          const color = p.leisure === 'track' ? P.track : (CFG.sportColors[sport] || P.pitch);
          pitches.push({ type: 'Feature', properties: { color }, geometry: f.geometry });
          return;
        }
        if (p.highway === 'pedestrian') { plaza.push(f); return; }
        if (p.natural === 'water' || p.landuse === 'basin' || p.landuse === 'reservoir' || p.waterway === 'riverbank') { water.push(f); return; }
        if (GREEN_LEISURE.includes(p.leisure) || GREEN_LANDUSE.includes(p.landuse) || GREEN_NATURAL.includes(p.natural)) green.push(f);
      } else if (isLine(f)) {
        const cls = roadClass(p);
        if (cls) {
          roads.push({ type: 'Feature', properties: { cls, hw: p.highway || '', surf: p.surface || '', trunk: (p.highway === 'trunk' || p.highway === 'trunk_link') ? 1 : 0 }, geometry: f.geometry });
          if (p.junction === 'roundabout') rounds.push(f);
          return;
        }
        if (p.natural === 'tree_row') { treeRows.push(f); return; }
        if (p.barrier && BARRIERS[p.barrier]) {
          const c = p.barrier === 'hedge' ? 'hedge' : p.barrier === 'fence' ? 'fence' : 'wall';
          barriers.push({ type: 'Feature', properties: { cls: c, w: BARRIERS[p.barrier] }, geometry: f.geometry });
        } else if (WATERWAYS.includes(p.waterway)) {
          barriers.push({ type: 'Feature', properties: { cls: 'water', w: 3 }, geometry: f.geometry });
        }
      } else if (isPoint(f) && p.natural === 'tree') {
        treePts.push(f);
      }
    });

    // extra green areas / parking from the overrides + data.js
    (ov.extraGreen || []).forEach(ring => {
      if (!Array.isArray(ring) || ring.length < 3) return;
      const r = ring.map(([la, ln]) => [ln, la]);
      green.push({ type: 'Feature', properties: { leisure: 'park' }, geometry: { type: 'Polygon', coordinates: [r.concat([r[0]])] } });
    });
    const hasData = typeof DATA !== 'undefined' && Array.isArray(DATA);
    if (hasData) {
      DATA.forEach(it => {
        if (it.cat === 'parking' && Array.isArray(it.poly) && it.poly.length > 2) {
          parking.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [it.poly.map(([la, ln]) => [ln, la])] } });
        }
      });
    }

    // the campus boundary (the university relation)
    let campusRing = null;
    for (const f of ground) { const pp = polysOf(f.geometry); if (pp.length && pp[0][0] && pp[0][0].length > 3) { campusRing = pp[0][0]; break; } }

    /* ----- which data.js entry lives in which building ----- */
    const cand = hasData ? DATA.filter(d => !d.indoor && Array.isArray(d.ll) && !d.poly && d.cat !== 'parking' && d.cat !== 'transport' && !isGateName(d.name)) : [];
    const linkEntry = (id, name, poly) => {
      let best = null, bs = 0, br = 99;
      for (const d of cand) {
        let s = 0;
        if (osmIds(d).includes(id)) s = 3;
        else if (name && d.name === name) s = 2;
        else if (inPoly(d.ll[1], d.ll[0], poly)) s = 1;
        if (!s) continue;
        const r = CAT_RANK[d.cat] !== undefined ? CAT_RANK[d.cat] : 5;
        if (s > bs || (s === bs && r < br)) { best = d; bs = s; br = r; }
      }
      return best;
    };

    /* ----- buildings ----- */
    const ovB = ov.buildings || {};
    const hide = new Set((ov.hide || []).map(String));
    const walls = [], roofs = [], wins = [], foots = [], shadows = [], blockers = [];
    const winCount = { n: 0 };

    // outlines that are fully covered by building:part polygons are skipped (parts are drawn instead)
    const partCenters = bldgs.filter(f => pr(f)['building:part']).flatMap(f => polysOf(f.geometry).map(pp => ringCenter(pp[0])));
    const hasParts = f => !pr(f)['building:part'] && partCenters.length &&
      polysOf(f.geometry).some(poly => partCenters.some(c => inPoly(c[0], c[1], poly)));

    let bi = 0, skipped = 0;
    bldgs.forEach(f => {
      const p = pr(f), id = idOf(f), o = ovB[id] || {};
      if (hide.has(id) || o.hide) { skipped++; return; }
      if (hasParts(f)) { skipped++; return; }
      const isPart = !!p['building:part'];

      polysOf(f.geometry).forEach(poly => {
        const outer = poly[0];
        if (!outer || outer.length < 4) return;
        const A = ringArea(outer);
        if (A < 4) return;
        const Pm = ringPerimeter(outer) || 1;

        // height: override > OSM height > levels > default
        let top = o.height != null ? +o.height : parseFloat(p.height);
        const explicit = o.height != null;
        if (!(top > 0)) {
          const lv = o.levels != null ? +o.levels : parseFloat(p['building:levels']);
          top = lv > 0 ? lv * CFG.levelHeight : CFG.defaultWallHeight;
        }
        if (!explicit) {
          top = Math.min(top, CFG.maxWallHeight);
          if (A < 120 && top >= 15 && !isPart) top = 5;       // tiny building with a placeholder height
        }
        let base = o.minHeight != null ? +o.minHeight : parseFloat(p.min_height);
        if (!(base > 0)) base = (parseFloat(p['building:min_level']) || 0) * CFG.levelHeight;
        if (!(base >= 0) || base >= top - 0.5) base = 0;

        // link to the place inside (category color for roofs, click + glow)
        const entry = linkEntry(id, nameOf(f), poly);
        if (entry) {
          BLD_ENTRY.set(id, entry.id);
          const arr = ENTRY_BLD.get(entry.id) || [];
          if (!arr.includes(id)) arr.push(id);
          ENTRY_BLD.set(entry.id, arr);
        }
        const catColor = entry && typeof CATS !== 'undefined' && CATS[entry.cat] ? CATS[entry.cat].c : null;

        const idx = bi++;
        const isMosque = p.building === 'mosque';
        const baseWall = P.walls[idx % P.walls.length];
        const wallColor = okColor(o.wallColor) || okColor(p['building:colour']) || (catColor ? mixHex(baseWall, catColor, 0.1) : baseWall);
        const roofColor = okColor(o.roofColor) || okColor(p['roof:colour']) ||
          (catColor ? mixHex(catColor, '#ffffff', 0.1) : (isMosque ? P.mosqueRoof : P.roofs[idx % P.roofs.length]));
        const shape = String(o.roofShape || p['roof:shape'] || (isPart ? 'flat' : (isMosque ? 'dome' : 'pitched'))).toLowerCase();
        const flat = ['flat', 'skillion'].includes(shape) ? 'flat' : shape === 'dome' ? 'dome' : 'pitched';
        const props = { osm: id, bname: nameOf(f) };

        walls.push({ type: 'Feature', properties: { ...props, base, height: top, color: wallColor }, geometry: { type: 'Polygon', coordinates: poly } });
        const roof = roofTiers(outer, A, Pm, top, roofColor, flat, parseFloat(p['roof:height']), props);
        roof.tiers.forEach(t => roofs.push(t));
        if (CFG.windows && A >= 20) windowsFor(outer, base, top, winCount).forEach(w => wins.push(w));
        foots.push({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: poly } });

        const topH = top + roof.slab + roof.rise;
        if (base < 0.5) shadows.push(shadowOf(outer, top + roof.slab + roof.rise * 0.6));
        blockers.push({ ...ringBBox(outer), poly, top: topH });
      });
    });

    // roof height under every pin (so pins sit on the roofs)
    if (hasData) {
      DATA.forEach(d => {
        if (!Array.isArray(d.ll) || d.ll.length < 2) return;
        let h = 0;
        for (const b of blockers) {
          if (d.ll[1] < b.x0 || d.ll[1] > b.x1 || d.ll[0] < b.y0 || d.ll[0] > b.y1) continue;
          if (inPoly(d.ll[1], d.ll[0], b.poly) && b.top > h) h = b.top;
        }
        TOP.set(d.id, h);
      });
    }

    /* ----- road segments in meters (so scattered trees keep off the paths) ----- */
    const segs = [];
    roads.forEach(rf => {
      const c = ROAD_W[rf.properties.cls] / 2 + 1.2;
      linesOf(rf.geometry).forEach(ln => {
        for (let i = 1; i < ln.length; i++) {
          const x1 = (ln[i - 1][0] - LNG0) * KLNG, y1 = (ln[i - 1][1] - LAT0) * KLAT;
          const x2 = (ln[i][0] - LNG0) * KLNG, y2 = (ln[i][1] - LAT0) * KLAT;
          segs.push({ x1, y1, x2, y2, c, x0: Math.min(x1, x2) - c, x3: Math.max(x1, x2) + c, y0: Math.min(y1, y2) - c, y3: Math.max(y1, y2) + c });
        }
      });
    });
    const distSeg = (px, py, s) => nearestOnSeg(px, py, s.x1, s.y1, s.x2, s.y2).d;
    const blocked = (lng, lat) => {
      for (const b of blockers) {
        if (lng < b.x0 || lng > b.x1 || lat < b.y0 || lat > b.y1) continue;
        if (inPoly(lng, lat, b.poly)) return true;
      }
      const mx = (lng - LNG0) * KLNG, my = (lat - LAT0) * KLAT;
      for (const s of segs) {
        if (mx < s.x0 || mx > s.x3 || my < s.y0 || my > s.y3) continue;
        if (distSeg(mx, my, s) < s.c) return true;
      }
      return false;
    };

    /* ----- roundabout gardens ----- */
    const gardens = [], gardenTrees = [];
    rounds.forEach(f => {
      const c = linesOf(f.geometry)[0];
      if (!c || c.length < 6) return;
      const [cx, cy] = ringCenter(c.length > 1 && c[0][0] === c[c.length - 1][0] ? c : c.concat([c[0]]));
      let r = 0;
      c.forEach(q => { r += Math.hypot((q[0] - cx) * KLNG, (q[1] - cy) * KLAT); });
      r /= c.length;
      const rg = r - 3.0;
      if (rg < 2) return;
      gardens.push({ type: 'Feature', properties: { color: P.garden, rim: 1 }, geometry: { type: 'Polygon', coordinates: disc(cx, cy, rg, 32) } });
      if (rg >= 12) {
        gardens.push({ type: 'Feature', properties: { color: P.pond, rim: 0 }, geometry: { type: 'Polygon', coordinates: disc(cx, cy, rg * 0.38, 28) } });
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * 2 * Math.PI + 0.4;
          gardenTrees.push([cx + Math.cos(a) * rg * 0.72 / KLNG, cy + Math.sin(a) * rg * 0.72 / KLAT, 2.6]);
        }
      } else {
        gardenTrees.push([cx, cy, Math.min(3.4, rg * 0.55)]);
      }
    });

    /* ----- trees: tagged first, then rows, then avenues, then scattered ----- */
    const rng = mulberry32(7);
    const treeParts = [];
    const taken = new Set();
    let treeCount = 0, tagged = 0, avenueCount = 0;

    const plant = (lng, lat, opt = {}) => {
      const key = Math.round(lng * KLNG / 3) + ':' + Math.round(lat * KLAT / 3);
      if (taken.has(key)) return false;
      if (!opt.force && treeCount >= CFG.maxTrees) return false;
      taken.add(key);
      treeCount++;

      const rr = opt.r || (2 + rng() * 1.3);
      const trunkH = 1.7;
      const th = opt.h ? Math.max(2.5, opt.h - trunkH) : (4 + rng() * 2.5);
      const leaf = P.leaves[(rng() * P.leaves.length) | 0];
      const lowTop = trunkH + th * 0.55;
      const add = (poly, base, height, color) =>
        treeParts.push({ type: 'Feature', properties: { base, height, color }, geometry: { type: 'Polygon', coordinates: poly } });

      add(disc(lng, lat, 0.3, 6), 0, trunkH, P.trunk);
      add(disc(lng, lat, rr, 9), trunkH - 0.1, lowTop, leaf);
      add(disc(lng, lat, rr * 0.62, 9), lowTop, trunkH + th, leaf);

      const dx = SE * th * CFG.shadowRatio / KLNG, dy = SN * th * CFG.shadowRatio / KLAT;
      const pts = [];
      disc(lng, lat, rr, 8)[0].forEach(q => { pts.push(q, [q[0] + dx, q[1] + dy]); });
      shadows.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [hull(pts)] } });
      return true;
    };

    treePts.forEach(f => {
      const p = pr(f), [lng, lat] = f.geometry.coordinates;
      const h = parseFloat(p.height), cr = parseFloat(p.diameter_crown);
      plant(lng, lat, { force: true, h: h > 0 ? h : 0, r: cr > 0 ? cr / 2 : 0 });
      tagged++;
    });
    (ov.extraTrees || []).forEach(t => { if (Array.isArray(t) && t.length >= 2) plant(t[1], t[0], { force: true }); });
    gardenTrees.forEach(([lng, lat, r]) => plant(lng, lat, { force: true, h: 7, r }));

    treeRows.forEach(f => linesOf(f.geometry).forEach(c => {
      let next = 0, acc = 0;
      for (let i = 1; i < c.length; i++) {
        const [x1, y1] = c[i - 1], [x2, y2] = c[i];
        const L = Math.hypot((x2 - x1) * KLNG, (y2 - y1) * KLAT);
        while (next <= acc + L) {
          const t = L ? (next - acc) / L : 0;
          plant(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, { force: true });
          next += CFG.treeRowSpacing;
        }
        acc += L;
      }
    }));

    // rows of trees along the main roads (both sides)
    if (CFG.avenue) {
      const ringM = campusRing ? campusRing.map(toM) : null;
      const parkPolys = parking.flatMap(f => polysOf(f.geometry));   // no street trees inside parking lots
      const distToCampus = (x, y) => {
        let d = 1e9;
        for (let i = 1; i < ringM.length; i++) d = Math.min(d, nearestOnSeg(x, y, ringM[i - 1][0], ringM[i - 1][1], ringM[i][0], ringM[i][1]).d);
        return d;
      };
      roads.forEach(rf => {
        const pp = rf.properties;
        const isMain = pp.cls === 'major' && !pp.trunk;
        const isInner = pp.cls === 'minor' && pp.hw === 'service';
        if (!isMain && !isInner) return;
        const off = ROAD_W[pp.cls] / 2 + 3.2;
        const bothSides = isMain || pp.surf === 'asphalt';   // narrow unpaved lanes get one row only
        linesOf(rf.geometry).forEach(c => {
          let next = 3, acc = 0;
          for (let i = 1; i < c.length; i++) {
            const A = toM(c[i - 1]), B = toM(c[i]);
            const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
            if (L < 0.5) continue;
            const tx = (B[0] - A[0]) / L, ty = (B[1] - A[1]) / L;
            while (next <= acc + L) {
              const s = next - acc;
              const px = A[0] + tx * s, py = A[1] + ty * s;
              for (const side of bothSides ? [-1, 1] : [-1]) {
                const q = [px - ty * off * side, py + tx * off * side];
                const ll = fromM(q);
                if (ringM) {
                  const inside = inRing(ll[0], ll[1], campusRing);
                  if (isInner && !inside) continue;
                  if (isMain && !inside && distToCampus(q[0], q[1]) > CFG.avenueRange) continue;
                } else if (isInner) continue;
                if (parkPolys.some(pp => inPoly(ll[0], ll[1], pp))) continue;
                if (blocked(ll[0], ll[1])) continue;
                if (plant(ll[0], ll[1])) avenueCount++;
              }
              next += CFG.avenueSpacing;
            }
            acc += L;
          }
        });
      });
    }

    green.forEach(f => polysOf(f.geometry).forEach(poly => {
      const outer = poly[0];
      const A = ringArea(outer);
      if (A < 25) return;
      if (A < 160) {                       // small flower bed: one tree in the middle
        const [cx, cy] = ringCenter(outer);
        if (inPoly(cx, cy, poly) && !blocked(cx, cy)) plant(cx, cy);
        return;
      }
      const bb = ringBBox(outer);
      const sx = CFG.treeSpacing / KLNG, sy = CFG.treeSpacing / KLAT;
      for (let y = bb.y0; y <= bb.y1; y += sy) {
        for (let x = bb.x0; x <= bb.x1; x += sx) {
          const px = x + (rng() - 0.5) * sx * 0.7, py = y + (rng() - 0.5) * sy * 0.7;
          if (inPoly(px, py, poly) && !blocked(px, py)) plant(px, py);
        }
      }
    }));

    /* ----- fence + outside mask ----- */
    let fence = [], outside = [];
    if (campusRing) {
      if (CFG.fence) {
        const gates = hasData ? DATA.filter(d => isGateName(d.name) && Array.isArray(d.ll)) : [];
        fence = buildFence(campusRing, roads, gates);
      }
      const big = 0.15;
      const rect = [[LNG0 - big, LAT0 - big], [LNG0 + big, LAT0 - big], [LNG0 + big, LAT0 + big], [LNG0 - big, LAT0 + big], [LNG0 - big, LAT0 - big]];
      outside = [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [rect, campusRing] } }];
    }

    /* ----- sources ----- */
    const src = (id, features) => { map3d.addSource(id, { type: 'geojson', data: fc(features) }); SOURCES.push(id); };
    src('s-ground', ground);
    src('s-green', green);
    src('s-water', water);
    src('s-plaza', plaza);
    src('s-parking', parking);
    src('s-pitch', pitches);
    src('s-outside', outside);
    src('s-roads', roads);
    src('s-garden', gardens);
    src('s-barriers', barriers);
    src('s-shadows', shadows);
    src('s-foot', foots);
    src('s-fence', fence);
    src('s-walls', walls);
    src('s-windows', wins);
    src('s-roofs', roofs);
    src('s-trees', treeParts);

    /* ----- layers (order = drawing order) ----- */
    const add = layer => { map3d.addLayer(layer); LAYERS.push(layer.id); };
    const fill = (id, s, color) => add({ id, type: 'fill', source: s, paint: { 'fill-color': color, 'fill-antialias': true } });
    const road = (id, cls, color, m) => add({
      id, type: 'line', source: 's-roads', filter: ['==', ['get', 'cls'], cls],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': color, 'line-width': lw(m) }
    });
    const extr = (id, s, extra) => add({
      id, type: 'fill-extrusion', source: s, ...(extra || {}),
      paint: {
        'fill-extrusion-color': ['get', 'color'],
        'fill-extrusion-base': ['get', 'base'],
        'fill-extrusion-height': ['get', 'height'],
        'fill-extrusion-opacity': 1,
        'fill-extrusion-vertical-gradient': true
      }
    });

    fill('l-ground', 's-ground', P.campus);
    fill('l-green', 's-green', P.grass);
    fill('l-water', 's-water', P.water);
    fill('l-plaza', 's-plaza', P.plaza);
    fill('l-parking', 's-parking', P.parking);
    fill('l-pitch', 's-pitch', ['get', 'color']);
    add({ id: 'l-pitch-line', type: 'line', source: 's-pitch', paint: { 'line-color': '#ffffff', 'line-opacity': 0.8, 'line-width': lw(0.35) } });

    // dark + hatched ground outside the campus (roads, buildings and trees stay normal)
    if (outside.length) {
      add({ id: 'l-outside', type: 'fill', source: 's-outside', paint: { 'fill-color': P.outside, 'fill-opacity': 0.2 } });
      if (CFG.hatch) {
        if (!map3d.hasImage('hatch')) map3d.addImage('hatch', hatchImage(), { pixelRatio: 2 });
        add({ id: 'l-outside-hatch', type: 'fill', source: 's-outside', paint: { 'fill-pattern': 'hatch', 'fill-opacity': 0.6 } });
      }
    }

    // asphalt: light edge first, dark asphalt on top, dashed center line last
    road('c-major', 'major', P.roadCasing, ROAD_W.major + 1.6);
    road('c-minor', 'minor', P.roadCasing, ROAD_W.minor + 1.4);
    road('r-major', 'major', P.road, ROAD_W.major);
    road('r-minor', 'minor', P.road, ROAD_W.minor);
    road('r-aisle', 'aisle', P.aisle, ROAD_W.aisle);
    road('r-track', 'track', P.track, ROAD_W.track);
    road('r-path', 'path', P.path, ROAD_W.path);
    add({
      id: 'd-center', type: 'line', source: 's-roads', minzoom: 16.3,
      filter: ['match', ['get', 'cls'], ['major', 'minor'], true, false],
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': P.roadDash, 'line-width': lw(0.28), 'line-dasharray': [8, 8], 'line-opacity': 0.9 }
    });

    add({ id: 'l-garden', type: 'fill', source: 's-garden', paint: { 'fill-color': ['get', 'color'], 'fill-antialias': true } });
    add({ id: 'l-garden-rim', type: 'line', source: 's-garden', filter: ['==', ['get', 'rim'], 1], paint: { 'line-color': '#f1ead8', 'line-width': lw(0.9) } });

    add({
      id: 'l-barriers', type: 'line', source: 's-barriers',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['match', ['get', 'cls'], 'hedge', '#5aa046', 'fence', '#9aa0a8', 'wall', '#b9b4a6', 'water', P.water, '#9aa0a8'],
        'line-width': lwProp
      }
    });

    add({ id: 'l-shadows', type: 'fill', source: 's-shadows', paint: { 'fill-color': '#1a2330', 'fill-opacity': CFG.shadowOpacity, 'fill-antialias': true } });

    // gold glow around the selected building (filter is set by applyHighlight)
    const none = ['==', ['get', 'osm'], '__none__'];
    add({ id: 'hl-glow', type: 'line', source: 's-foot', filter: none, layout: { 'line-join': 'round' },
      paint: { 'line-color': '#ffc933', 'line-width': lw(7), 'line-blur': lw(5), 'line-opacity': 0.55 } });
    add({ id: 'hl-ring', type: 'line', source: 's-foot', filter: none, layout: { 'line-join': 'round' },
      paint: { 'line-color': '#f59e0b', 'line-width': lw(1.1), 'line-opacity': 0.95 } });

    extr('x-trees', 's-trees');
    extr('x-fence', 's-fence', { minzoom: 15 });
    extr('x-walls', 's-walls');
    if (CFG.windows) extr('x-windows', 's-windows', { minzoom: CFG.windowMinZoom });
    extr('x-roofs', 's-roofs');

    applyHighlight();
    updatePins();
    if (typeof window.onScene3DBuilt === 'function') { try { window.onScene3DBuilt(); } catch (e) { console.error(e); } }

    const summary = {
      buildings: bi, skipped, linkedBuildings: BLD_ENTRY.size, roofPieces: roofs.length, windows: winCount.n,
      trees: treeCount, taggedTrees: tagged, avenueTrees: avenueCount, gardens: gardens.length,
      fencePieces: fence.length, green: green.length, water: water.length, pitches: pitches.length,
      parking: parking.length, roads: roads.length, barriers: barriers.length
    };
    if (DEV) console.info('[3D scene]', summary);
    return summary;
  }

  /* ---------- highlight the selected building ---------- */
  let pulseTimer = null;
  function pulse(on) {
    const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches;
    if (on && !pulseTimer && !reduced) {
      pulseTimer = setInterval(() => {
        if (!map3d || !map3d.getLayer('hl-glow')) return;
        map3d.setPaintProperty('hl-glow', 'line-opacity', 0.42 + 0.24 * Math.sin(Date.now() / 260));
      }, 90);
    } else if (!on && pulseTimer) { clearInterval(pulseTimer); pulseTimer = null; }
  }

  function applyHighlight() {
    if (!map3d || !map3d.getLayer || !map3d.getLayer('x-walls')) return;
    const it = (typeof sel !== 'undefined' && sel !== null && typeof DATA !== 'undefined') ? DATA[sel] : null;
    const ids = it ? (ENTRY_BLD.get(it.id) || []) : [];
    const key = ids.join('|');
    if (key === hlKey) return;
    hlKey = key;
    const cond = ids.length ? ['match', ['get', 'osm'], ids, true, false] : null;
    const col = hl => cond ? ['case', cond, hl, ['get', 'color']] : ['get', 'color'];
    map3d.setPaintProperty('x-walls', 'fill-extrusion-color', col('#ffd166'));
    map3d.setPaintProperty('x-roofs', 'fill-extrusion-color', col('#ffb300'));
    const f = cond || ['==', ['get', 'osm'], '__none__'];
    map3d.setFilter('hl-glow', f);
    map3d.setFilter('hl-ring', f);
    pulse(!!cond);
  }

  /* ---------- pins with category colors + name tags that avoid overlapping ---------- */
  const PIN = new Map();   // entry id -> { m, wrap, inner, w, on }
  let pinCss = false;
  function injectPinCss() {
    if (pinCss) return;
    pinCss = true;
    const css = `
.p3w{width:30px;height:30px;cursor:pointer}
.p3w::after{content:"";position:absolute;left:50%;top:100%;width:2px;height:10px;margin-left:-1px;background:rgba(255,255,255,.9);border-radius:2px}
.p3{position:relative;width:30px;height:30px;padding:0;border-radius:50%;background:var(--c,#3b82f6);border:2.5px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.35);display:grid;place-items:center;font-size:15px;line-height:1;cursor:pointer;transition:transform .15s ease}
.p3.sel{transform:scale(1.2);box-shadow:0 0 0 4px rgba(255,201,51,.75),0 4px 14px rgba(0,0,0,.4)}
.p3-lbl{display:none;position:absolute;top:calc(100% + 4px);left:50%;transform:translateX(-50%);white-space:nowrap;direction:rtl;background:var(--c,#3b82f6);color:var(--tc,#fff);font:700 12px/1.2 Vazirmatn,IRANSans,Tahoma,sans-serif;padding:3px 8px;border-radius:8px;border:1.5px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.3);pointer-events:none}
.p3.lbl .p3-lbl{display:block}
.p3.sel .p3-lbl{background:#102a56;color:#fff;font-size:13px}`;
    const st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);
  }

  const labelCtx = (() => { try { return document.createElement('canvas').getContext('2d'); } catch (e) { return null; } })();
  const labelWidth = text => {
    if (labelCtx) { labelCtx.font = '700 12px Vazirmatn, Tahoma, sans-serif'; return labelCtx.measureText(text).width + 22; }
    return text.length * 7 + 22;
  };

  function makePin(it) {
    const cat = typeof CATS !== 'undefined' && CATS[it.cat] ? CATS[it.cat].c : '#3b82f6';
    const wrap = document.createElement('div');
    wrap.className = 'p3w';
    const inner = document.createElement('button');
    inner.type = 'button';
    inner.className = 'p3';
    inner.style.setProperty('--c', cat);
    inner.style.setProperty('--tc', lum(cat) > 0.62 ? '#0c1a33' : '#ffffff');
    const ic = document.createElement('span');
    ic.textContent = (typeof emoji === 'function') ? emoji(it) : '📍';
    const lbl = document.createElement('span');
    lbl.className = 'p3-lbl';
    lbl.textContent = it.name;
    inner.appendChild(ic);
    inner.appendChild(lbl);
    wrap.appendChild(inner);
    wrap.addEventListener('click', e => { e.stopPropagation(); select(it.id); });
    const m = new maplibregl.Marker({ element: wrap, anchor: 'center' }).setLngLat([it.ll[1], it.ll[0]]);
    return { m, wrap, inner, w: labelWidth(it.name), on: false };
  }

  function shouldShow(it) {
    if (typeof visible === 'function' && !visible(it)) return false;
    if (it.id === sel) return true;
    if (activeCat !== 'all' || query) return true;
    return OVERVIEW_CATS.has(it.cat) || map3d.getZoom() >= DETAIL_ZOOM;
  }

  function sync3DPins() {
    if (!window.maplibregl || !map3d || typeof DATA === 'undefined' || !Array.isArray(DATA)) return;
    injectPinCss();
    DATA.forEach(it => {
      if (!it || it.indoor || !Array.isArray(it.ll) || it.ll.length < 2) return;
      const show = shouldShow(it);
      let r = PIN.get(it.id);
      if (show) {
        if (!r) { r = makePin(it); PIN.set(it.id, r); }
        if (!r.on) { r.m.addTo(map3d); r.on = true; }
      } else if (r && r.on) { r.m.remove(); r.on = false; }
    });
    applyHighlight();
    updatePins();
  }

  let pinRaf = 0;
  const schedulePins = () => { if (!pinRaf) pinRaf = requestAnimationFrame(() => { pinRaf = 0; updatePins(); }); };

  // lift pins onto the roofs, then hide the name tags that would overlap
  function updatePins() {
    if (!map3d || !PIN.size) return;
    const z = map3d.getZoom(), sinP = Math.sin(map3d.getPitch() * Math.PI / 180);
    const ends = window.ROUTE_ENDS || [];
    const items = [];
    PIN.forEach((r, id) => {
      if (!r.on) return;
      const it = DATA[id];
      const p = map3d.project([it.ll[1], it.ll[0]]);
      const mpp = 40075016.686 * Math.cos(it.ll[0] * Math.PI / 180) / (512 * Math.pow(2, z));
      const offY = -((TOP.get(id) || 0) * sinP / mpp + 25);
      r.m.setOffset([0, offY]);
      items.push({ r, it, x: p.x, y: p.y + offY });
    });
    const rank = it => it.id === sel ? 0 : ends.includes(it.id) ? 1 : isGateName(it.name) ? 2 :
      ({ edu: 3, admin: 3, faith: 4, life: 4, sport: 4 }[it.cat] !== undefined ? { edu: 3, admin: 3, faith: 4, life: 4, sport: 4 }[it.cat] : 6);
    items.sort((a, b) => rank(a.it) - rank(b.it) || b.y - a.y);
    const badges = items.map(o => [o.x - 17, o.y - 17, o.x + 17, o.y + 17]);
    const taken = [];
    const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
    const labelsOn = z >= CFG.labelZoom || activeCat !== 'all' || !!query;
    items.forEach((o, i) => {
      const forced = o.it.id === sel || ends.includes(o.it.id);
      let show = false;
      if (labelsOn || forced) {
        const w = o.r.w, rect = [o.x - w / 2, o.y + 18, o.x + w / 2, o.y + 18 + 24];
        const clash = taken.some(t => hit(rect, t)) || badges.some((b, j) => j !== i && hit(rect, b));
        if (!clash || forced) { show = true; taken.push(rect); }
      }
      o.r.inner.classList.toggle('lbl', show);
      o.r.inner.classList.toggle('sel', o.it.id === sel);
      o.r.wrap.style.zIndex = o.it.id === sel ? '30' : forced ? '20' : String(10 - Math.min(9, rank(o.it)));
    });
  }

  // keep the old name working for app.js
  window.sync3DPins = sync3DPins;
  window.updatePins3D = updatePins;

  /* ---------- clicks on buildings ---------- */
  function wireClicks() {
    ['x-walls', 'x-roofs', 'x-windows'].forEach(layer => {
      if (!map3d.getLayer(layer)) return;
      map3d.on('click', layer, e => {
        const f = e.features && e.features[0];
        if (!f) return;
        const osm = f.properties.osm, name = f.properties.bname;
        const entry = entryForBuilding(osm, name);
        if (entry) { select(entry.id); return; }
        toast((name || 'برای این ساختمان هنوز اطلاعاتی ثبت نشده است.') + (DEV ? '  [' + osm + ']' : ''), 3200);
      });
      map3d.on('mouseenter', layer, () => { map3d.getCanvas().style.cursor = 'pointer'; });
      map3d.on('mouseleave', layer, () => { map3d.getCanvas().style.cursor = ''; });
    });
  }

  /* ---------- loading (shared with routing.js through window.__geoPromise) ---------- */
  async function getJSON(url) {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(url + ' -> HTTP ' + r.status);
    return r.json();
  }
  function fetchGeo(force) {
    if (force || !window.__geoPromise) {
      window.__geoPromise = getJSON('data/university_buildings.geojson').catch(e => { window.__geoPromise = null; throw e; });
    }
    return window.__geoPromise;
  }
  function fetchOv(force) {
    if (force || !window.__ovPromise) {
      window.__ovPromise = getJSON('data/3d-overrides.json').catch(() => ({}));
    }
    return window.__ovPromise;
  }

  let wired = false;
  async function loadScene(force) {
    const [data, ov] = await Promise.all([fetchGeo(force), fetchOv(force)]);
    const cfg = (ov && ov.config) || {};
    Object.keys(cfg).forEach(k => {
      if (k === 'pal' && typeof cfg.pal === 'object') Object.assign(CFG.pal, cfg.pal);
      else if (k !== 'center') CFG[k] = cfg[k];
    });
    clearScene();
    const summary = buildScene(data, ov || {});
    if (!wired) { wireClicks(); wired = true; }
    return summary;
  }

  /* ---------- the replacement init3DMap ---------- */
  function init3DMap() {
    if (!window.maplibregl) {
      toast('کتابخانه‌ی MapLibre بارگذاری نشد.');
      return;
    }

    const box = document.getElementById('map3d');
    box.style.background = 'linear-gradient(180deg,' + CFG.sky[0] + ',' + CFG.sky[1] + ' 55%)';

    const opts = {
      container: 'map3d',
      style: {
        version: 8,
        light: { anchor: 'map', position: [1.5, CFG.sunBearing, 48], color: '#fff3dc', intensity: 0.42 },
        sources: {},
        layers: [{ id: 'bg', type: 'background', paint: { 'background-color': CFG.pal.desert } }]
      },
      center: CFG.center,
      zoom: 16.3,
      pitch: 58,
      bearing: -20,
      minZoom: 14,
      maxZoom: 20.5,
      maxPitch: 75,
      antialias: true
    };

    if (typeof BOUNDS !== 'undefined' && BOUNDS.length > 2) {
      const lats = BOUNDS.map(b => b[0]), lngs = BOUNDS.map(b => b[1]), pad = 0.006;
      opts.maxBounds = [[Math.min(...lngs) - pad, Math.min(...lats) - pad], [Math.max(...lngs) + pad, Math.max(...lats) + pad]];
    }

    map3d = new maplibregl.Map(opts);
    map3d.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map3d.dragPan.enable();
    map3d.on('moveend', sync3DPins);
    map3d.on('zoomend', sync3DPins);
    map3d.on('move', schedulePins);
    map3d.on('resize', schedulePins);

    map3d.on('load', async () => {
      sync3DPins();
      try {
        await loadScene(false);
      } catch (err) {
        console.error('Could not build 3D scene:', err);
        toast('داده‌ی ساختمان‌ها بارگذاری نشد.');
      }
    });
  }

  window.init3DMap = init3DMap;
  // dev helper: re-read university_buildings.geojson + 3d-overrides.json without reloading the page
  window.reload3DScene = () => (map3d && map3d.isStyleLoaded()) ? loadScene(true) : null;
})();
