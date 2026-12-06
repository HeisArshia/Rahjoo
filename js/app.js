const emoji = it => {
  if (it.icon) return it.icon;
  for (const [r, e] of ICONS) if (r.test(it.name)) return e;
  return '📍';
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s)
  .toLowerCase()
  .replace(/ي/g, 'ی')
  .replace(/ك/g, 'ک')
  .replace(/[‌‏]/g, ' ')
  .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
  .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const fa = n => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
const isMobile = () => matchMedia('(max-width:760px)').matches;

let map = null, sel = null, activeCat = 'all', query = '';

// کدام مکان‌ها از اول روی نقشه دیده شوند؛ بقیه فقط با زوم زیاد (مثل گوگل‌مپ)، جست‌وجو یا انتخاب
const OVERVIEW_CATS = new Set(['edu', 'admin', 'parking']);
const DETAIL_ZOOM = 18;
let introDone = false, introDelay = 450;
const $ = id => document.getElementById(id);
const toast = (m, ms = 2800) => {
  const t = $('toast');
  t.textContent = m;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), ms);
};

/* ---------- انیمیشن پخش قلب روی دکمه انجمن کامپیوتر ---------- */
function burstHearts(sourceEl) {
  if (!sourceEl) return;
  const rect = sourceEl.getBoundingClientRect();
  const originX = rect.left + rect.width / 2;
  const originY = rect.top + rect.height / 2;

  sourceEl.classList.remove('pop');
  void sourceEl.offsetWidth;
  sourceEl.classList.add('pop');

  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;

  const symbols = ['❤️', '💖', '💗', '💓', '💕', '🩷'];
  const count = 22;

  for (let i = 0; i < count; i++) {
    const el = document.createElement('span');
    el.className = 'heart-particle';
    el.textContent = symbols[Math.floor(Math.random() * symbols.length)];

    const size = 13 + Math.random() * 13;
    el.style.fontSize = size + 'px';

    // پخش به صورت فواره‌ای به سمت پایین و اطراف (چون دکمه در بالای صفحه است)
    const angle = (Math.PI * 0.12) + Math.random() * (Math.PI * 0.76);
    const speed = 55 + Math.random() * 115;
    const dx = Math.cos(angle) * speed * (Math.random() < 0.35 ? -1 : 1);
    const dy = Math.sin(angle) * speed + (15 + Math.random() * 45);
    const rot = (Math.random() - 0.5) * 140;
    const duration = 680 + Math.random() * 380;

    document.body.appendChild(el);

    const anim = el.animate([
      {
        transform: `translate3d(${originX - size / 2}px, ${originY - size / 2}px, 0) scale(0.35) rotate(0deg)`,
        opacity: 1
      },
      {
        transform: `translate3d(${originX + dx * 0.55 - size / 2}px, ${originY + dy * 0.45 - size / 2}px, 0) scale(1.15) rotate(${rot * 0.5}deg)`,
        opacity: 1,
        offset: 0.45
      },
      {
        transform: `translate3d(${originX + dx - size / 2}px, ${originY + dy - size / 2}px, 0) scale(0.6) rotate(${rot}deg)`,
        opacity: 0
      }
    ], {
      duration,
      easing: 'cubic-bezier(0.16, 0.88, 0.32, 1)',
      fill: 'forwards'
    });

    anim.onfinish = () => el.remove();
  }
}

/* ---------- مدیریت پنل و جست‌وجو ---------- */
function setSheetOpen(open) {
  const p = $('panel'), l = $('launcher');
  if (!isMobile()) return;
  p.classList.toggle('open', open);
  l.classList.toggle('hide', open);
}

function visible(it) {
  if (activeCat !== 'all' && it.cat !== activeCat) return false;
  if (!query) return true;
  return norm(it.name + ' ' + CATS[it.cat].n + ' ' + it.desc.join(' ') + ' ' + (it.tags || []).join(' ')).includes(norm(query));
}

function renderChips() {
  const box = $('chips');
  box.innerHTML = '';
  const mk = (k, label, color, count) => {
    const b = document.createElement('button');
    b.className = 'chip';
    b.setAttribute('aria-pressed', activeCat === k);
    if (color) b.style.setProperty('--c', color);
    b.innerHTML = (color ? '<i></i>' : '') + esc(label) + ' ' + fa(count);
    b.onclick = () => { activeCat = k; apply(); };
    box.appendChild(b);
  };
  mk('all', 'همه', null, DATA.length);
  Object.keys(CATS).forEach(k => {
    const n = DATA.filter(d => d.cat === k).length;
    if (n) mk(k, CATS[k].n, CATS[k].c, n);
  });
}

function renderList() {
  const ul = $('list');
  ul.innerHTML = '';
  const vis = DATA.filter(visible);
  $('launcherCount').textContent = fa(vis.length) + ' مکان';
  if (!vis.length) {
    ul.innerHTML = '<li class="empty">مکانی در دانشگاه پیدا نشد.<br>عبارت دیگری را امتحان کنید یا دسته‌بندی را روی «همه» بگذارید.</li>';
    return;
  }
  const frag = document.createDocumentFragment();
  vis.forEach(it => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.className = 'row' + (sel === it.id ? ' on' : '');
    b.style.setProperty('--c', CATS[it.cat].c);
    b.innerHTML = `<span class="ic">${emoji(it)}</span><span><b>${esc(it.name)}</b><small>${esc(CATS[it.cat].n)}</small></span>`;
    b.onclick = () => select(it.id);
    li.appendChild(b);
    frag.appendChild(li);
  });
  ul.appendChild(frag);
}

function renderDetail() {
  const d = $('detail');
  if (sel === null) {
    d.hidden = true;
    $('launcherText').textContent = 'جست‌وجو و مکان‌های دانشگاه...';
    return;
  }
  const it = DATA[sel], c = CATS[it.cat];
  $('launcherText').textContent = emoji(it) + ' ' + it.name;
  d.hidden = false;
  d.style.setProperty('--c', c.c);
  const lines = it.desc.length
    ? `<ul class="d-lines">${it.desc.map(l => `<li>${esc(l)}</li>`).join('')}</ul>`
    : '<p class="d-empty">برای این بخش از دانشگاه هنوز توضیحی ثبت نشده است.</p>';
  const photo = it.photo
    ? `<figure class="d-photo"><img src="${esc(it.photo)}" alt="${esc(it.name)}" decoding="async"></figure>`
    : '';
const roomsHtml = Array.isArray(it.rooms) && it.rooms.length
    ? `<div class="rt"><b>🚪 اتاق‌ها و کلاس‌های این ساختمان:</b><div class="brooms-wrap" id="brooms"></div></div>`
    : '';

  d.innerHTML = photo + `<div class="d-top"><div class="d-ico">${emoji(it)}</div><div><h2>${esc(it.name)}</h2><small>${esc(c.n)}</small></div><button class="d-x" id="dx" aria-label="بستن">×</button></div>${lines}
  <a class="go" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${it.ll[0]},${it.ll[1]}&travelmode=walking"><svg viewBox="0 0 24 24" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l18-8-8 18-2-8-8-2z"/></svg>مسیریابی با گوگل‌مپ</a>
  ${roomsHtml}
  <div class="rt"><b>🧭 از اینجا به کجا می‌خواهید بروید؟</b><div class="rch" id="rch"></div><select id="rsel" aria-label="انتخاب مقصد"><option value="">مقصد دیگر...</option></select></div>`;
  $('dx').onclick = () => select(null);
if ($('brooms') && Array.isArray(it.rooms)) {
    const groups = new Map();
    it.rooms.forEach(r => {
      const fl = (r.floor || 'سایر بخش‌ها').trim();
      if (!groups.has(fl)) groups.set(fl, []);
      groups.get(fl).push(r);
    });

    groups.forEach((floorRooms, floorName) => {
      const sec = document.createElement('div');
      sec.className = 'floor-group';

      const title = document.createElement('div');
      title.className = 'floor-title';
      title.textContent = floorName;
      sec.appendChild(title);

      const row = document.createElement('div');
      row.className = 'rch brooms';

      floorRooms.forEach(r => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip';
        const label = r.name && r.name !== r.code
          ? `${esc(r.code)} — ${esc(r.name)}`
          : esc(r.code || r.name);
        b.innerHTML = label;
        b.onclick = () => {
          const match = DATA.find(x =>
            x.indoor && (
              (r.slug && x.slug === r.slug) ||
              (r.code && x.slug && x.slug.endsWith('-' + r.code)) ||
              (r.code && x.name.includes(r.code))
            )
          );
          if (match) select(match.id);
          else toast(`${r.name || r.code} (${floorName})${r.note ? ' — ' + r.note : ''}`, 4500);
        };
        row.appendChild(b);
      });

      sec.appendChild(row);
      $('brooms').appendChild(sec);
    });
  }
  // پیشنهاد نزدیک‌ترین مقصدها + فهرست کامل
  const near = DATA
    .filter(x => x.id !== it.id && !x.poly && !/سرویس/.test(x.name))
    .map(x => [x, dist(it.ll, x.ll)])
    .sort((p, q) => p[1] - q[1])
    .slice(0, 4);
  near.forEach(([x, m]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.innerHTML = emoji(x) + ' ' + esc(x.name) + ' <small>' + fa(Math.round(m / 10) * 10) + ' م</small>';
    b.onclick = () => goRoute(it.id, x.id);
    $('rch').appendChild(b);
  });
  DATA.filter(x => x.id !== it.id)
    .sort((p, q) => p.name.localeCompare(q.name, 'fa'))
    .forEach(x => {
      const o = document.createElement('option');
      o.value = x.id;
      o.textContent = x.name;
      $('rsel').appendChild(o);
    });
  $('rsel').onchange = e => {
    const v = e.target.value;
    e.target.value = '';
    if (v !== '') goRoute(it.id, +v);
  };
  const img = d.querySelector('.d-photo img');
  if (img) {
    const fig = img.parentElement;
    const ok = () => fig.classList.add('ok');
    if (img.complete && img.naturalWidth) ok();
    else {
      img.onload = ok;
      img.onerror = () => fig.remove();
    }
  }
}

function onMap(it) {
  if (it.indoor) return false;
  if (!visible(it)) return false;
  if (it.id === sel) return true;
  if (activeCat !== 'all' || query) return true; // فیلتر یا جست‌وجو فعال است: همه‌ی نتیجه‌ها دیده شوند
  return OVERVIEW_CATS.has(it.cat) || (map && map.getZoom() >= DETAIL_ZOOM);
}

function syncPins() {
  if (!map) return;
  // در ورودِ اول پین‌ها از شمال به جنوب یکی‌یکی فرود می‌آیند
  const list = introDone ? DATA : [...DATA].sort((a, b) => b.ll[0] - a.ll[0]);
  list.forEach(it => {
    const on = onMap(it);
    if (on && !map.hasLayer(it._g)) it._g.addTo(map);
    if (!on && map.hasLayer(it._g)) map.removeLayer(it._g);
  });
}

function apply() {
  renderChips();
  renderList();
  syncPins();
  sync3DPins();
}

function setSelClass(id, on) {
  const it = DATA[id];
  if (!it || !it._m) return;
  const el = it._m.getElement && it._m.getElement();
  if (!el) return;
  el.classList.toggle('sel-z', on);
  const p = el.querySelector('.pin');
  if (p) p.classList.toggle('sel', on);
}

//---------- انتخاب یک مکان و نمایش جزئیات آن ----------

function select(id) {
  if (sel !== null) setSelClass(sel, false);
  sel = id;
  if (id !== null) {
    const it = DATA[id];
    if (!visible(it)) {
      activeCat = 'all';
      query = '';
      $('q').value = '';
    }
    apply();
    setSelClass(id, true);
    if (map) {
      if (it.poly) {
        map.fitBounds(L.latLngBounds(it.poly), {
          maxZoom: 18,
          paddingTopLeft: [30, 110],
          paddingBottomRight: [30, isMobile() ? window.innerHeight * 0.66 : 30]
        });
      } else {
        // با fitBounds و حاشیه، پین بالای پنل می‌نشیند و با چرخش نقشه هم درست می‌ماند
        map.fitBounds(L.latLngBounds([it.ll, it.ll]), {
          maxZoom: Math.max(map.getZoom(), 18.5),
          paddingTopLeft: [30, 110],
          paddingBottomRight: [isMobile() ? 30 : 410, isMobile() ? window.innerHeight * 0.66 : 30]
        });
      }
    }
    if (is3dMode && map3d && Array.isArray(it.ll) && it.ll.length >= 2) {
      map3d.easeTo({
        center: [it.ll[1], it.ll[0]],
        zoom: Math.max(map3d.getZoom(), 17.5)
      });
    }
    setSheetOpen(true);
    $('body').scrollTop = 0;
  } else {
    apply();
  }
  sync3DPins();
  renderDetail();
}

/* ---------- مسیریابی پیاده بین دو مکان ---------- */
const dist = (a, b) => {
  const R = 6371000, r = Math.PI / 180;
  const dA = (b[0] - a[0]) * r, dB = (b[1] - a[1]) * r;
  const h = Math.sin(dA / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dB / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
let routeL = null, routeSeq = 0;

function clearRoute() {
  routeSeq++;
  if (routeL && map) map.removeLayer(routeL);
  routeL = null;
  $('rbar').classList.remove('show');
}

async function goRoute(fi, ti) {
  if (!map) { toast('نقشه بارگذاری نشده است.'); return; }
  clearRoute();
  const my = routeSeq;
  const A = DATA[fi], B = DATA[ti];
  const bar = $('rbar');
  bar.innerHTML = 'در حال پیدا کردن مسیر...';
  bar.classList.add('show');
  setSheetOpen(false);

  const straight = dist(A.ll, B.ll);
  let pts = null, m = 0;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const url = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/' +
      A.ll[1] + ',' + A.ll[0] + ';' + B.ll[1] + ',' + B.ll[0] + '?overview=full&geometries=geojson';
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error('http ' + r.status);
    const rt = (await r.json()).routes[0];
    pts = rt.geometry.coordinates.map(x => [x[1], x[0]]);
    m = rt.distance;
  } catch (e) {
    pts = null;
  } finally {
    clearTimeout(timer);
  }
  if (my !== routeSeq) return; // کاربر در این فاصله مسیر دیگری خواسته یا بسته است

  // نقطه‌ها روی نزدیک‌ترین مسیر OSM قرار می‌گیرند؛ فاصله‌ی پین تا آن مسیر را هم حساب می‌کنیم
  let gapA = null, gapB = null;
  if (pts) {
    gapA = [A.ll, pts[0]];
    gapB = [pts[pts.length - 1], B.ll];
    m += dist(A.ll, pts[0]) + dist(B.ll, pts[pts.length - 1]);
    // مسیر خیلی دورتر از خط مستقیم یعنی احتمالاً داخل پردیس در OSM مسیری ثبت نشده است
    if (m > straight * 1.8 + 80) pts = null;
  }
  const approx = !pts;
  if (approx) {
    pts = [A.ll, B.ll];
    m = straight * 1.25;
    gapA = gapB = null;
  }

  const min = Math.max(1, Math.round(m / 75));
  const mm = Math.round(m / 5) * 5;
  const layers = [
    L.polyline(pts, { color: '#fff', weight: 10, opacity: .95 }),
    L.polyline(pts, { color: '#2563eb', weight: 5, lineCap: 'round', dashArray: approx ? '1 10' : null })
  ];
  [gapA, gapB].forEach(g => { if (g) layers.push(L.polyline(g, { color: '#2563eb', weight: 3, dashArray: '2 8', lineCap: 'round' })); });
  layers.push(
    L.circleMarker(A.ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#16a34a', fillOpacity: 1 }),
    L.circleMarker(B.ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#dc2626', fillOpacity: 1 })
  );
  routeL = L.layerGroup(layers).addTo(map);

  bar.innerHTML =
    '<div class="rt-title">' + esc(A.name) + ' ← ' + esc(B.name) + '</div>' +
    '<div>' + fa(mm) + ' متر، حدود ' + fa(min) + ' دقیقه پیاده' +
    (approx ? ' <small>(تقریبی؛ مسیر دقیق در دسترس نبود)</small>' : '') + '</div>' +
    '<div class="rb"><button type="button" id="rsw">🔁 برعکس</button>' +
    '<a class="g" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&origin=' +
    A.ll[0] + ',' + A.ll[1] + '&destination=' + B.ll[0] + ',' + B.ll[1] + '&travelmode=walking">گوگل‌مپ</a>' +
    '<button type="button" id="rcl">بستن</button></div>';
  $('rsw').onclick = () => goRoute(ti, fi);
  $('rcl').onclick = clearRoute;

  map.fitBounds(L.latLngBounds(pts), {
    paddingTopLeft: [40, isMobile() ? 115 : 95],
    paddingBottomRight: [40, isMobile() ? 230 : 140],
    maxZoom: 19
  });
}

/* ---------- محدود کردن نقشه به دانشگاه و خیابان‌های اطرافش ---------- */
// BOUNDS در bounds.js تعریف شده است. اگر آن فایل نباشد، نقشه بدون محدودیت کار می‌کند.
const HAS_BOUNDS = typeof BOUNDS !== 'undefined' && BOUNDS.length > 2;
const BOUNDS_MASK = true; // false = بیرون محدوده تیره نشود

function inCampus(ll) {
  if (!HAS_BOUNDS) return true;
  let c = false;
  for (let i = 0, j = BOUNDS.length - 1; i < BOUNDS.length; j = i++) {
    const [yi, xi] = BOUNDS[i], [yj, xj] = BOUNDS[j];
    if ((yi > ll[0]) !== (yj > ll[0]) && ll[1] < (xj - xi) * (ll[0] - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}



// The limit is what the default view (fitAll) shows, plus a small margin.
function computeLimit() {
  const coords = DATA.filter(d => Array.isArray(d.ll) && d.ll.length >= 2).map(d => d.ll);
  const data = L.latLngBounds(coords);
  const mob = isMobile();
  const z = Math.min(18, map.getBoundsZoom(data, false,
    L.point(50, (mob ? 115 : 95) + (mob ? 75 : 35))));
  const half = map.getSize().divideBy(2);
  const c = map.project(data.getCenter(), z);
  const view = L.latLngBounds(map.unproject(c.subtract(half), z), map.unproject(c.add(half), z));
  return view.extend(data.pad(0.1)).pad(0.08);
}

function applyBounds() {
  if (!map) return;
  const lim = computeLimit();
  map.setMaxBounds(lim);
  const sn = map.options.zoomSnap;
  map.options.zoomSnap = 0;                        // exact zoom, no rounding up
  map.setMinZoom(map.getBoundsZoom(lim, true));    // can't zoom out past the limit
  map.options.zoomSnap = sn;
}

function drawBoundsMask() {
  if (!HAS_BOUNDS) return;
  // own pane: not hidden by ".zooming .leaflet-overlay-pane", and it rotates with the map
  map.createPane('maskPane', map._rotatePane || undefined);
  const pane = map.getPane('maskPane');
  pane.style.zIndex = 350;
  pane.style.pointerEvents = 'none';
  if (BOUNDS_MASK) {
    const b = L.latLngBounds(BOUNDS), pad = 0.25;
    const outer = [
      [b.getSouth() - pad, b.getWest() - pad], [b.getSouth() - pad, b.getEast() + pad],
      [b.getNorth() + pad, b.getEast() + pad], [b.getNorth() + pad, b.getWest() - pad]
    ];
    L.polygon([outer, BOUNDS], { pane: 'maskPane', stroke: false, fillColor: '#072329', fillOpacity: .62, interactive: false }).addTo(map);
  }
  L.polygon(BOUNDS, { pane: 'maskPane', color: '#f59e0b', weight: 2, dashArray: '6 6', fill: false, interactive: false }).addTo(map);
}



/* ---------- چرخش نقشه (مثل گوگل‌مپ) ---------- */
const hasRotate = () => !!(window.L && L.Map && L.Map.prototype.setBearing);
// حالت آزمایشی: روی فایل محلی یا localhost یا با ?debug پیام‌های فنی نشان داده می‌شود
const DEV = location.protocol === 'file:' || location.hostname === 'localhost' || /[?&]debug/.test(location.search);

function updCompass() {
  const b = Math.round(map.getBearing());
  $('compass').firstElementChild.style.transform = 'rotate(' + b + 'deg)';
  $('compass').classList.toggle('on', b % 360 !== 0);
}

let bearingToken = 0;
// چرخش نرم به اندازه‌ی delta درجه (مثبت = ساعت‌گرد)
function animateBearing(delta, ms = 260) {
  const from = map.getBearing();
  const id = ++bearingToken;
  const set = v => map.setBearing(((v % 360) + 360) % 360);
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) { set(from + delta); updCompass(); return; }
  const t0 = performance.now();
  const step = now => {
    if (id !== bearingToken) return;
    const k = Math.min(1, (now - t0) / ms);
    set(from + delta * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step); else updCompass();
  };
  requestAnimationFrame(step);
}

function resetNorth() {
  const b = ((map.getBearing() + 180) % 360 + 360) % 360 - 180; // -180 تا 180
  if (b !== 0) animateBearing(-b);
}

// کامپیوتر: دکمه‌ی راست ماوس یا Ctrl + کشیدن (مثل گوگل‌مپ). Shift + کشیدن را خود افزونه انجام می‌دهد.
function setupMouseRotate() {
  const el = map.getContainer();
  el.addEventListener('contextmenu', e => e.preventDefault());
  let rot = null;
  el.addEventListener('mousedown', e => {
    if (!(e.button === 2 || (e.button === 0 && e.ctrlKey))) return;
    e.preventDefault();
    e.stopPropagation(); // نگذار Leaflet این کشیدن را جابه‌جایی نقشه حساب کند
    bearingToken++;
    rot = { x: e.clientX, b: map.getBearing() };
    el.classList.add('rotating');
  }, true);
  window.addEventListener('mousemove', e => {
    if (!rot) return;
    map.setBearing((((rot.b + (e.clientX - rot.x) * 0.4) % 360) + 360) % 360);
  });
  window.addEventListener('mouseup', () => {
    if (!rot) return;
    rot = null;
    el.classList.remove('rotating');
  });
}

function setupCompass() {
  $('rotbar').hidden = false;
  $('compass').onclick = resetNorth;
  $('rotL').onclick = () => animateBearing(-15);
  $('rotR').onclick = () => animateBearing(15);
  map.on('rotate', updCompass);
  setupMouseRotate();
  updCompass();
}

/* ---------- نقشه و لایه‌ها ---------- */
const BASE = {
  sat: {
    n: 'ماهواره',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    o: { maxNativeZoom: 18, maxZoom: 21, attribution: 'Imagery © Esri', updateWhenIdle: false, keepBuffer: 3 }
  },
  gsat: {
    n: 'ماهواره ۲',
    url: 'https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
    o: { subdomains: '0123', maxNativeZoom: 20, maxZoom: 21, attribution: 'Imagery © Google', updateWhenIdle: false, keepBuffer: 3 }
  }
};
const ORDER = ['sat', 'gsat'];
let curLayer = null, curKey = null;

function useBase(key, auto) {
  if (curLayer) map.removeLayer(curLayer);
  const b = BASE[key];
  curKey = key;
  const layer = curLayer = L.tileLayer(b.url, b.o).addTo(map);
  let ok = 0, bad = 0, moved = false;
  const next = () => {
    if (moved || layer !== curLayer || !auto) return;
    const nx = ORDER[ORDER.indexOf(key) + 1];
    if (nx) {
      moved = true;
      toast('تغییر سریع به «' + BASE[nx].n + '»...');
      useBase(nx, true);
    }
  };
  layer.on('tileload', () => { ok++; });
  layer.on('tileerror', () => { bad++; if (!ok && bad >= 2) next(); });
  if (auto) setTimeout(() => { if (!ok) next(); }, 3500);
  document.querySelectorAll('#seg button').forEach(x => x.setAttribute('aria-pressed', x.dataset.k === curKey));
}

function pinIcon(it) {
  return L.divIcon({
    className: '',
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    html: `<div class="pin" style="--c:${CATS[it.cat].c}"><span>${emoji(it)}</span><b class="lbl">${esc(it.name)}</b></div>`
  });
}

function updLabels() {
  const z = map.getZoom();
  map.getContainer().classList.toggle('zl', z >= (map.getSize().x > 700 ? 17 : 18));
}

function fitAll() {
  if (is3dMode && map3d) {
    map3d.easeTo({
      center: [57.077542, 30.242867],
      zoom: 16,
      pitch: 60,
      bearing: -20
    });
  }
  if (!map || !Array.isArray(DATA) || !DATA.length) return;
  const coords = DATA.filter(d => Array.isArray(d.ll) && d.ll.length >= 2).map(d => d.ll);
  if (!coords.length) return;
  const b = L.latLngBounds(coords);
  map.fitBounds(b, {
    paddingTopLeft: [25, isMobile() ? 115 : 95],
    paddingBottomRight: [25, isMobile() ? 75 : 35],
    maxZoom: 18,
    animate: true
  });
}


function openPlaceFromQuery() {
  const place = new URLSearchParams(location.search).get('place');
  if (!place) return;
  const found = DATA.find(d => d.slug === place || String(d.id) === place);
  if (found) select(found.id);
}

function bootMap() {
  const CAN_ROTATE = hasRotate();
 map = L.map('map', {
    zoomControl: false, zoomSnap: .5, maxZoom: 21, preferCanvas: true, maxBoundsViscosity: 1.0,
    rotate: CAN_ROTATE, bearing: 0, touchRotate: true, shiftKeyRotate: true, rotateControl: false
  });
    const mapEl = map.getContainer();
  map.on('zoomstart', () => mapEl.classList.add('zooming'));
  map.on('zoomend moveend', () => mapEl.classList.remove('zooming'));
  const polyRenderer = L.canvas({ padding: 0.5 });
  L.control.zoom({ position: 'bottomleft' }).addTo(map);
  fitAll();
  applyBounds();
  drawBoundsMask();

  const seg = $('seg');
  ORDER.forEach(k => {
    const b = document.createElement('button');
    b.className = 'seg-btn';
    b.dataset.k = k;
    b.textContent = BASE[k].n;
    b.onclick = () => useBase(k, false);
    seg.appendChild(b);
  });
  useBase('sat', true);

  DATA.forEach(it => {
    const parts = [];
    if (it.poly) {
      const c = CATS[it.cat].c;
      const pg = L.polygon(it.poly, { color: c, weight: 3, fillColor: c, fillOpacity: .28 });
      pg.on('click', () => select(it.id));
      parts.push(pg);
    }
    const m = L.marker(it.ll, { icon: pinIcon(it), keyboard: true, title: it.name, riseOnHover: true });
    m.on('click', () => select(it.id));
    it._m = m;
    parts.push(m);
    m.on('add', () => {
      const el = m.getElement && m.getElement();
      const p = el && el.querySelector('.pin');
      if (!p || introDone) return;
      p.classList.add('drop');
      p.style.setProperty('--d', introDelay + 'ms');
      introDelay += 45;
    });
    it._g = L.layerGroup(parts);
  });

  map.on('moveend zoomend rotate', () => { updLabels(); syncPins(); });
  updLabels();
  map.on('click', () => setSheetOpen(false));
  apply();
  openPlaceFromQuery();
  if (sel !== null) setSelClass(sel, true);
  if (CAN_ROTATE) setupCompass();
  setTimeout(() => { introDone = true; }, introDelay + 900);
  if (!CAN_ROTATE) console.warn('چرخش نقشه غیرفعال است: افزونه‌ی leaflet-rotate بارگذاری نشد. فایل lib/leaflet-rotate.js را بگذارید.');
  setTimeout(() => {
    if (!CAN_ROTATE && DEV) {
      toast('چرخش نقشه فعال نشد: افزونه‌ی leaflet-rotate بارگذاری نشد. فایل lib/leaflet-rotate.js را کنار index.html بگذارید.', 10000);
      return;
    }
    toast(
      'برای دیدن مکان‌های بیشتر نقشه را زوم کنید یا از جست‌وجو و دسته‌بندی‌ها استفاده کنید.' +
      (CAN_ROTATE ? ' برای چرخاندن: دو انگشت، یا در کامپیوتر دکمه‌ی راست ماوس / Ctrl + کشیدن.' : ''),
      CAN_ROTATE ? 7000 : 4800);
  }, introDelay + 1300);

const fitEl = $('fit');
if (fitEl) {
  fitEl.onclick = e => {
    e.preventDefault();
    e.stopPropagation();
    select(null);
    if (typeof clearRoute === 'function') clearRoute();
    setSheetOpen(false);
    fitAll();
  };
}

  let me = null;
  $('loc').onclick = () => {
    if (!navigator.geolocation) {
      toast('مرورگر شما موقعیت‌یابی را پشتیبانی نمی‌کند.');
      return;
    }
    toast('در حال یافتن موقعیت شما...', 2200);
    navigator.geolocation.getCurrentPosition(p => {
      const ll = [p.coords.latitude, p.coords.longitude];
      if (!inCampus(ll)) {
        toast('شما بیرون از محدوده‌ی نقشه‌ی دانشگاه هستید.');
        return;
      }
      if (me) map.removeLayer(me);
      me = L.layerGroup([
        L.circle(ll, { radius: p.coords.accuracy, color: '#0ea5e9', weight: 1.5, fillOpacity: .16 }),
        L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#0ea5e9', fillOpacity: 1 })
      ]).addTo(map);
      map.setView(ll, Math.max(map.getZoom(), 17.5));
      setSheetOpen(false);
    }, () => toast('دسترسی به موقعیت داده نشد. اجازه مکان‌یابی را در تنظیمات مرورگر فعال کنید.'), {
      enableHighAccuracy: true,
      timeout: 10000
    });
  };

  addEventListener('resize', () => {
    map.invalidateSize();
    applyBounds();
    updLabels();
  });
}

/* ---------- رویدادهای رابط کاربری ---------- */




const navToolsWrap = $('navToolsWrap');
const toggleNavToolsBtn = $('toggleNavToolsBtn');

if (navToolsWrap && toggleNavToolsBtn) {
  navToolsWrap.classList.add('collapsed');
  toggleNavToolsBtn.setAttribute('aria-expanded', 'false');
  const lbl = toggleNavToolsBtn.querySelector('.nt-label');
  let seen = false;
  try { seen = localStorage.getItem('navToolsSeen') === '1'; } catch (e) {}
  if (!seen) toggleNavToolsBtn.classList.add('hint');   // pulse until first tap

  toggleNavToolsBtn.onclick = e => {
    e.stopPropagation();
    const collapsed = navToolsWrap.classList.toggle('collapsed');
    toggleNavToolsBtn.setAttribute('aria-expanded', String(!collapsed));
    if (lbl) lbl.textContent = collapsed ? 'ابزارها و حالت ۳ بعدی' : 'بستن ابزارها';
    toggleNavToolsBtn.classList.remove('hint');
    try { localStorage.setItem('navToolsSeen', '1'); } catch (e) {}
  };
}



/* ---------- جمع کردن منو در دسکتاپ و کشیدن به پایین در موبایل ---------- */
const desktopToggleBtn = $('toggleDesktopPanelBtn');
if (desktopToggleBtn) {
  desktopToggleBtn.onclick = () => {
    const p = $('panel');
    const isCollapsed = p.classList.toggle('collapsed');
    document.body.classList.toggle('panel-collapsed', isCollapsed);
    desktopToggleBtn.setAttribute('aria-expanded', String(!isCollapsed));
    const lbl = desktopToggleBtn.querySelector('.dt-label');
    if (lbl) lbl.textContent = isCollapsed ? 'باز کردن منو' : 'بستن منو';
    setTimeout(() => map && map.invalidateSize(), 360);
  };
}

const sheetHeader = $('sheetHeader') || document.querySelector('.sheet-header');
if (sheetHeader) {
  let startY = 0;
  let currentDy = 0;
  let tracking = false;

  sheetHeader.addEventListener('touchstart', e => {
    if (!isMobile()) return;
    // اگر انگشت روی دکمه‌ی بستن یا فیلد ورودی لمس شد، درگ شروع نشود
    if (e.target.closest('#closeSheetBtn, input')) return;
    const p = $('panel');
    if (!p || !p.classList.contains('open')) return;

    startY = e.touches[0].clientY;
    currentDy = 0;
    tracking = true;
    p.classList.add('dragging');
  }, { passive: true });

  sheetHeader.addEventListener('touchmove', e => {
    if (!tracking || !isMobile()) return;
    const dy = e.touches[0].clientY - startY;
    currentDy = Math.max(0, dy);
    const p = $('panel');
    if (currentDy > 0) {
      e.preventDefault();
      p.style.transform = `translateY(${currentDy}px)`;
    }
  }, { passive: false });

  const endDrag = () => {
    if (!tracking || !isMobile()) return;
    tracking = false;
    const p = $('panel');
    p.classList.remove('dragging');
    p.style.transform = '';

    if (currentDy > 90) {
      setSheetOpen(false);
    }
    currentDy = 0;
  };

  sheetHeader.addEventListener('touchend', endDrag);
  sheetHeader.addEventListener('touchcancel', endDrag);
}

$('q').oninput = e => { query = e.target.value.trim(); apply(); };
$('openSheetBtn').onclick = () => { setSheetOpen(true); setTimeout(() => $('q').focus(), 200); };
$('closeSheetBtn').onclick = () => setSheetOpen(false);
$('grip').onclick = () => setSheetOpen(false);

$('csBadge').onclick = e => burstHearts(e.currentTarget);
$('csFooterBtn').onclick = e => burstHearts(e.currentTarget);

renderChips();
renderList();

/* ---------- بارگذاری Leaflet با سرورهای پشتیبان ---------- */
const CSS = [
  'lib/leaflet.css',
  'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'
];
const JS = [
  'lib/leaflet.js',
  'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
];

function loadCSS(i) {
  if (i >= CSS.length) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = CSS[i];
  l.onerror = () => { l.remove(); loadCSS(i + 1); };
  document.head.appendChild(l);
}

// افزونه‌ی چرخش باید قبل از ساخته شدن نقشه بارگذاری شود. اگر نشد، نقشه بدون چرخش ادامه می‌دهد.
const ROTATE_JS = [
  'lib/leaflet-rotate.js',
  'https://cdn.jsdelivr.net/npm/leaflet-rotate@0.2.8/dist/leaflet-rotate.js',
  'https://fastly.jsdelivr.net/npm/leaflet-rotate@0.2.8/dist/leaflet-rotate.js',
  'https://gcore.jsdelivr.net/npm/leaflet-rotate@0.2.8/dist/leaflet-rotate.js',
  'https://unpkg.com/leaflet-rotate@0.2.8/dist/leaflet-rotate.js'
];

function loadRotate(i) {
  if (hasRotate() || i >= ROTATE_JS.length) return bootMap();
  const s = document.createElement('script');
  // اگر سرور کند بود، منتظر نمی‌مانیم و بدون چرخش ادامه می‌دهیم (بارگذاری دوباره‌ی افزونه خطرناک است)
  const to = setTimeout(() => { s.onload = s.onerror = null; bootMap(); }, 8000);
  s.onload = () => { clearTimeout(to); loadRotate(i + 1); };
  s.onerror = () => { clearTimeout(to); s.remove(); loadRotate(i + 1); };
  s.src = ROTATE_JS[i];
  document.head.appendChild(s);
}

function loadJS(i) {
  if (window.L) return loadRotate(0);
  if (i >= JS.length) { $('fail').classList.add('show'); return; }
  const s = document.createElement('script');
  const to = setTimeout(() => { s.onload = s.onerror = null; s.remove(); loadJS(i + 1); }, 3500);
  s.onload = () => { clearTimeout(to); window.L ? loadRotate(0) : loadJS(i + 1); };
  s.onerror = () => { clearTimeout(to); s.remove(); loadJS(i + 1); };
  s.src = JS[i];
  document.head.appendChild(s);
}

loadCSS(0);
loadJS(0);
// ثبت Service Worker برای کارکرد آفلاین و کش کردن فایل‌ها و کاشی‌های نقشه در اینترنت ضعیف دانشگاه
// (فقط روی HTTPS یا localhost کار می‌کند و روی file:// اجرا نمی‌شود)
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  addEventListener('load', () => {
    // بعد از لود شدن کامل صفحه، sw.js را ثبت می‌کنیم تا مزاحم شروع سریع نقشه نشود
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}


// نمایش پیام وضعیت اتصال به اینترنت برای اطلاع‌رسانی در زمان قطع یا وصل شدن وای‌فای دانشگاه
function syncNetworkStatus(showOnlineMsg = false) {
  if (!navigator.onLine) {
    // پیام آفلاین را طولانی‌تر نگه می‌داریم تا کاربر بداند کاشی‌های جدید یا مسیریابی زنده ممکن است محدود باشند
    toast('در حالت آفلاین هستید؛ از اطلاعات و نقشه کش‌شده استفاده می‌شود.', 5000);
  } else if (showOnlineMsg) {
    // فقط وقتی اتصال از حالت قطع به وصل برگردد پیام اتصال مجدد می‌دهیم
    toast('اتصال اینترنت برقرار شد.', 2500);
  }
}



/* ---------- 3D MAP INTEGRATION (MapLibre) ---------- */
let map3d = null;
let is3dMode = false;

function style3DToggleBtn(btn, active) {
  if (!btn) return;
  btn.type = 'button';
  btn.style.cssText = `
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 8px 14px;
    border-radius: 999px;
    border: 1px solid ${active ? 'rgba(59, 130, 246, 0.65)' : 'rgba(148, 163, 184, 0.35)'};
    background: ${active ? 'linear-gradient(135deg, #2563eb, #1d4ed8)' : 'rgba(15, 23, 42, 0.82)'};
    color: #f8fafc;
    font-family: inherit;
    font-size: 13px;
    font-weight: 700;
    line-height: 1;
    cursor: pointer;
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    box-shadow: 0 6px 18px rgba(2, 6, 23, 0.28);
    transition: transform 0.16s ease, background 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
    white-space: nowrap;
  `;
}

const toggle3dBtn = document.getElementById('toggle3d');
style3DToggleBtn(toggle3dBtn, false);

if (toggle3dBtn) {
  toggle3dBtn.onmouseenter = () => {
    if (toggle3dBtn) toggle3dBtn.style.transform = 'translateY(-1px)';
  };
  toggle3dBtn.onmouseleave = () => {
    if (toggle3dBtn) toggle3dBtn.style.transform = 'translateY(0)';
  };

  toggle3dBtn.onclick = () => {
    is3dMode = !is3dMode;

    const map2dDiv = document.getElementById('map');
    const map3dDiv = document.getElementById('map3d');

    style3DToggleBtn(toggle3dBtn, is3dMode);

    if (is3dMode) {
      if (map2dDiv) map2dDiv.style.display = 'none';
      if (map3dDiv) map3dDiv.style.display = 'block';
      toggle3dBtn.innerHTML = '<span>🗺️ حالت ۲ بعدی</span>';

      if (!map3d) {
        init3DMap();
      } else {
        setTimeout(() => {
          map3d.resize();
          sync3DPins();
        }, 100);
      }
    } else {
      if (map3dDiv) map3dDiv.style.display = 'none';
      if (map2dDiv) map2dDiv.style.display = 'block';
      toggle3dBtn.innerHTML = '<span>🧊 حالت ۳ بعدی</span>';

      if (map) {
        setTimeout(() => map.invalidateSize(), 100);
      }
    }
  };
}




// ---------- 3D MAP MARKERS ---------- //
let markers3d = [];

function onMap3D(it) {
  if (!it || it.indoor || !Array.isArray(it.ll) || it.ll.length < 2) return false;
  if (!visible(it)) return false;
  if (it.id === sel) return true;
  if (activeCat !== 'all' || query) return true;
  const z = map3d ? map3d.getZoom() : 16;
  return OVERVIEW_CATS.has(it.cat) || z >= DETAIL_ZOOM;
}

function update3DMarkerStyle(item) {
  if (!item || !item._m3dEl) return;
  const z = map3d ? map3d.getZoom() : 16;
  const isSelected = sel === item.id;
  const showLabel = isSelected || activeCat !== 'all' || Boolean(query) || z >= DETAIL_ZOOM;
  const lbl = item._m3dEl.querySelector('.pin3d-lbl');
  if (lbl) lbl.style.display = showLabel ? 'inline' : 'none';
  item._m3dEl.style.transform = isSelected ? 'scale(1.15)' : 'scale(1)';
  item._m3dEl.style.zIndex = isSelected ? '20' : '1';
}

function sync3DPins() {
  if (!window.maplibregl || !map3d || typeof DATA === 'undefined' || !Array.isArray(DATA)) return;

  if (!markers3d.length) {
    DATA.forEach(it => {
      if (!it || it.indoor || !Array.isArray(it.ll) || it.ll.length < 2) return;
      const color = (CATS[it.cat] && CATS[it.cat].c) || '#2563eb';

      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'pin-3d';
      el.style.cssText = `
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 7px;
        border-radius: 999px;
        background: #ffffff;
        border: 2px solid ${color};
        box-shadow: 0 3px 10px rgba(0,0,0,0.25);
        font-family: inherit;
        font-size: 12px;
        font-weight: 700;
        color: #0f172a;
        white-space: nowrap;
        cursor: pointer;
        user-select: none;
      `;
      el.innerHTML = `<span>${esc(emoji(it))}</span><span class="pin3d-lbl">${esc(it.name)}</span>`;
      el.addEventListener('click', e => {
        e.stopPropagation();
        select(it.id);
      });

      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([it.ll[1], it.ll[0]]);

      it._m3d = marker;
      it._m3dEl = el;
      markers3d.push(marker);
    });
  }

  DATA.forEach(it => {
    if (!it._m3d) return;
    const shouldShow = onMap3D(it);
    const onMapNow = Boolean(it._m3d._map);
    if (shouldShow && !onMapNow) it._m3d.addTo(map3d);
    if (!shouldShow && onMapNow) it._m3d.remove();
    if (shouldShow) update3DMarkerStyle(it);
  });
}






// function init3DMap() {
//   if (!window.maplibregl) {
//     toast('کتابخانه‌ی MapLibre بارگذاری نشد.');
//     return;
//   }

//   map3d = new maplibregl.Map({
//     container: 'map3d',
//     style: {
//       version: 8,
//       sources: {
//         satellite: {
//           type: 'raster',
//           tiles: ['https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}'],
//           tileSize: 256
//         }
//       },
//       layers: [
//         { id: 'satellite-layer', type: 'raster', source: 'satellite' }
//       ]
//     },
//     center: [57.077542, 30.242867],
//     zoom: 16,
//     pitch: 60,
//     bearing: -20,
//     maxZoom: 19,
//     minZoom: 14,
//     interactive: true,
//     dragPan: true,
//     dragRotate: true,
//     scrollZoom: true,
//     touchZoomRotate: true
//   });

//   map3d.dragPan.enable();
//   map3d.on('moveend', sync3DPins);
//   map3d.on('zoomend', sync3DPins);

//   map3d.on('load', () => {
//     sync3DPins();

//     fetch('university_buildings.geojson')
//       .then(res => {
//         if (!res.ok) throw new Error('HTTP ' + res.status);
//         return res.json();
//       })
//       .then(data => {
//         const feats = Array.isArray(data.features) ? data.features : [];
//         const isPoly = f => f.geometry && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon');

//         const grounds = feats.filter(f => {
//           const p = f.properties || {};
//           return isPoly(f) && (p.amenity === 'university' || p.amenity === 'college' || p.landuse === 'education');
//         });

//         const greenPolys = feats.filter(f => {
//           const p = f.properties || {};
//           return isPoly(f) && (
//             ['park', 'garden', 'nature_reserve'].includes(p.leisure) ||
//             ['grass', 'forest', 'meadow', 'recreation_ground'].includes(p.landuse) ||
//             ['wood', 'scrub', 'grassland', 'tree_row'].includes(p.natural)
//           );
//         });

//         const treePoints = feats.filter(f => {
//           const p = f.properties || {};
//           return f.geometry && f.geometry.type === 'Point' && p.natural === 'tree';
//         });

//         const buildings = feats.filter(f => f.properties && f.properties.building);
//         const roads = feats.filter(f => f.properties && f.properties.highway);

//         if (grounds.length > 0) {
//           map3d.addSource('grounds', {
//             type: 'geojson',
//             data: { type: 'FeatureCollection', features: grounds }
//           });
//           map3d.addLayer({
//             id: 'grounds-layer',
//             type: 'fill',
//             source: 'grounds',
//             paint: {
//               'fill-color': '#93c5fd',
//               'fill-opacity': 0.22
//             }
//           });
//         }

//         if (greenPolys.length > 0) {
//           map3d.addSource('green-areas', {
//             type: 'geojson',
//             data: { type: 'FeatureCollection', features: greenPolys }
//           });
//           map3d.addLayer({
//             id: 'green-areas-layer',
//             type: 'fill',
//             source: 'green-areas',
//             paint: {
//               'fill-color': '#22c55e',
//               'fill-opacity': 0.45
//             }
//           });
//         }

//         if (roads.length > 0) {
//           map3d.addSource('roads', {
//             type: 'geojson',
//             data: { type: 'FeatureCollection', features: roads }
//           });
//           map3d.addLayer({
//             id: 'roads-layer',
//             type: 'line',
//             source: 'roads',
//             paint: {
//               'line-color': '#ffffff',
//               'line-width': 2,
//               'line-opacity': 0.8
//             }
//           });
//         }

//         if (treePoints.length > 0) {
//           map3d.addSource('trees', {
//             type: 'geojson',
//             data: { type: 'FeatureCollection', features: treePoints }
//           });
//           map3d.addLayer({
//             id: 'trees-layer',
//             type: 'circle',
//             source: 'trees',
//             paint: {
//               'circle-radius': 4,
//               'circle-color': '#15803d',
//               'circle-stroke-color': '#dcfce7',
//               'circle-stroke-width': 1,
//               'circle-opacity': 0.9
//             }
//           });
//         }

//         if (buildings.length > 0) {
//           map3d.addSource('buildings', {
//             type: 'geojson',
//             data: { type: 'FeatureCollection', features: buildings }
//           });
//           map3d.addLayer({
//             id: '3d-buildings',
//             type: 'fill-extrusion',
//             source: 'buildings',
//             paint: {
//               'fill-extrusion-color': '#e8b4b8',
//               'fill-extrusion-height': [
//                 'case',
//                 ['has', 'height'],
//                 ['to-number', ['get', 'height']],
//                 ['has', 'building:levels'],
//                 ['*', ['to-number', ['get', 'building:levels']], 3.5],
//                 12
//               ],
//               'fill-extrusion-opacity': 0.85,
//               'fill-extrusion-base': 0,
//               'fill-extrusion-vertical-gradient': true
//             }
//           });
//         }
//       })
//       .catch(err => console.error('Could not load GeoJSON:', err));
//   });

//   map3d.addControl(new maplibregl.NavigationControl(), 'top-right');
// }



// Fix 3D map size when window resizes






window.addEventListener('resize', () => {
  if (map3d) map3d.resize();
});






//style for the rendered GeoJSON features on the 3D map

function styleFeature(feature) {
  const p = feature.properties || {};

  if (p.amenity === 'university' || p.amenity === 'college' || p.landuse === 'education') {
    return { color: '#2b6cb0', weight: 2, fillColor: '#bee3f8', fillOpacity: 0.25 };
  }
  if (p.leisure === 'park' || p.leisure === 'garden' || p.landuse === 'grass' || p.landuse === 'meadow') {
    return { color: '#2f855a', weight: 1, fillColor: '#68d391', fillOpacity: 0.45 };
  }
  if (p.landuse === 'forest' || p.natural === 'wood' || p.natural === 'tree_row') {
    return { color: '#22543d', weight: 1, fillColor: '#2f855a', fillOpacity: 0.55 };
  }
  return { color: '#4a5568', weight: 1, fillOpacity: 0.3 };
}














/* ---------- Easter Eggs ---------- */
(() => {
  const g = id => document.getElementById(id);
  const QUOTES = [
    'این نقشه با ۳۰٪ قهوه، ۷۰٪ هوش‌مصنوعی و ۱۰۰٪ عشق ساخته شده ☕',
    'اقتصاددانا می‌گن مدرک دانشگاهی هزاران دلار به درآمد کل زندگیت اضافه می‌کنه... همون پولی که بعداً دقیقاً خرجش می‌کنی تا بچه‌ت رو بفرستی دانشگاه!💸🎓🤡',
    'سلف امروز چی داره؟ هیچ‌کس نمی‌دونه، چون هیشکی نمیره 🍽️',
    'while(alive){ eat(); sleep(); code(); } 🔁',
    'دانشجوهای سال آخر همیشه حس می‌کنن دانشگاه داره پول و امکاناتش رو خرج بچه‌های ورودی جدید می‌کنه و توی دوران اونا هیچی نبود.',
    'Ctrl+Z برای زندگی هم وجود داشت چی می‌شد؟ ',
    'دانشگاه کسی رو احمق نمی‌کنه، فقط احمق‌ها رو شکوفا می‌کنه!',
    'دانشگاه یعنی یه جایی که می‌تونی با یه آدم غریبه ساعت‌ها درباره‌ی یه موضوع عجیب و غریب بحث کنی و آخرش هم هیچ‌کدوم قانع نشین.',
    'تعریف استاد دانشگاه: کسی که تو خواب بقیه حرف می‌زنه.',
    'ساعت خواب، 8 ساعت کار، 8 ساعت تفریح. ولی دانشجوها 8 ساعت تفریح، 8 ساعت خوابن و 8 ساعت استرس دارن8 .',
    'هشتاد درصد دانشجوها وقتی می‌خوان یه پروژه‌ی گروهی انجام بدن، آخرش خودشون همه کارو انجام می‌دن و بقیه فقط اسمشون رو روی پروژه می‌زنن.',
    'هشتاد درصد امتحان پایان‌ترم بر اساس همون یه جلسه‌ایه که غایب بودی و همون یه کتابی که نخوندی.',
    'دوستم دانشجوی فلسفه‌ست. یعنی می‌تونه درباره‌ی بیکار بودن، افکار عمیق داشته باشه.',
    'هر سال کلی احمق از دانشگاه فارغ‌التحصیل می‌شن؛ اگه اونا تونستن، تو هم می‌تونی.'
  ];
  let qi = 0;

  /* --- popup open / close --- */
  function openEgg(src) {
    const m = g('csEggModal');
    if (!m) return;
    m.hidden = false;
    m.removeAttribute('hidden');
    m.style.display = 'flex';
    void m.offsetWidth;               // reflow so the transition runs
    m.classList.add('show');
    m.style.opacity = '1';
    if (src) { try { burstHearts(src); } catch (e) {} }
  }
  function closeEgg() {
    const m = g('csEggModal');
    if (!m) return;
    m.classList.remove('show');
    m.style.opacity = '0';
    const c = m.querySelector('.cs-egg-card');
    if (c) c.classList.remove('party-mode');
    setTimeout(() => {
      if (!m.classList.contains('show')) { m.style.display = 'none'; m.hidden = true; }
    }, 230);
  }

  /* --- triple click (delegated: works even if elements load later) --- */
  const hits = [];
  document.addEventListener('click', e => {
    const el = e.target.closest('#csBadge, #csFooterBtn');
    if (!el) return;
    const now = Date.now();
    hits.push(now);
    while (hits.length && now - hits[0] > 1500) hits.shift();
    if (hits.length >= 2) { hits.length = 0; openEgg(el); }
  }, true);

  /* --- popup buttons --- */
  document.addEventListener('click', e => {
    const t = e.target;
    if (t.closest('#csEggClose') || t.id === 'csEggModal') return closeEgg();

    if (t.closest('#csPhotoBox')) {
      const box = g('csPhotoBox');
      box.classList.remove('spin-fun'); void box.offsetWidth; box.classList.add('spin-fun');
      burstHearts(box);
    }
    if (t.closest('#csFunBtn')) {
      const card = document.querySelector('.cs-egg-card');
      card.classList.toggle('party-mode');
      g('csFunQuote').textContent = QUOTES[qi++ % QUOTES.length];
    }
  if (t.closest('#csConfettiBtn')) {
  const b = g('csConfettiBtn');
  burstHearts(b);
  rain(['🎉', '🎊', '✨', '🥳', '💙'], 40);
}
  });
  document.addEventListener('keydown', e => {
    const m = g('csEggModal');
    if (e.key === 'Escape' && m && m.classList.contains('show')) closeEgg();
  });
})();






/* ---------- Cap rain animation ---------- */
function rain(symbols, count = 28) {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  for (let i = 0; i < count; i++) {
    const el = document.createElement('span');
    el.className = 'heart-particle';
    el.textContent = symbols[Math.floor(Math.random() * symbols.length)];
    el.style.fontSize = 18 + Math.random() * 18 + 'px';
    document.body.appendChild(el);
    const x = Math.random() * innerWidth, drift = (Math.random() - 0.5) * 120;
    const a = el.animate([
      { transform: `translate3d(${x}px,-40px,0) rotate(0deg)`, opacity: 1 },
      { transform: `translate3d(${x + drift}px,${innerHeight + 40}px,0) rotate(${(Math.random() - 0.5) * 720}deg)`, opacity: 0.9 }
    ], { duration: 1600 + Math.random() * 1400, delay: Math.random() * 700, easing: 'ease-in', fill: 'forwards' });
    a.onfinish = () => el.remove();
  }
}

(() => {
  const mark = document.querySelector('.mark');
  if (!mark) return;
  let busy = false;
  mark.style.cursor = 'pointer';
  mark.addEventListener('click', () => {
    if (busy) return;               // prevents spamming while it's playing
    busy = true;
    rain(['🎓', '📜', '🎉', '📚']);
    setTimeout(() => busy = false, 3500);
  });
})();







/* ---------- Easter eggs: flying ghost, door pile-up, compass spin ---------- */
(() => {
  /* 1. triple-tap the empty map: a ghost / plane / UFO flies across */
  const FLYERS = ['✈️', '👻', '🛸', '🛩️'];

  function fly(y) {
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    const el = document.createElement('span');
    el.className = 'heart-particle';
    el.textContent = FLYERS[Math.floor(Math.random() * FLYERS.length)];
    el.style.fontSize = '34px';
    document.body.appendChild(el);

    const ltr = Math.random() < 0.5;
    const x0 = ltr ? -70 : innerWidth + 70;
    const x1 = ltr ? innerWidth + 70 : -70;
    const wob = 28;
    const a = el.animate([
      { transform: `translate3d(${x0}px,${y}px,0) rotate(-8deg)` },
      { transform: `translate3d(${x0 + (x1 - x0) * 0.25}px,${y - wob}px,0) rotate(8deg)`, offset: 0.25 },
      { transform: `translate3d(${x0 + (x1 - x0) * 0.5}px,${y + wob}px,0) rotate(-8deg)`, offset: 0.5 },
      { transform: `translate3d(${x0 + (x1 - x0) * 0.75}px,${y - wob}px,0) rotate(8deg)`, offset: 0.75 },
      { transform: `translate3d(${x1}px,${y}px,0) rotate(-8deg)` }
    ], { duration: 2600, easing: 'linear', fill: 'forwards' });
    a.onfinish = () => el.remove();
  }

  const taps = [];
  document.addEventListener('click', e => {
    const mapEl = e.target.closest('#map');
    // ignore pins, zoom buttons and other controls
    if (!mapEl || e.target.closest('.leaflet-marker-icon, .leaflet-control')) return;

    const now = Date.now();
    // forget taps that are too old or too far from the new one
    while (taps.length && (now - taps[0].t > 800 ||
      Math.hypot(e.clientX - taps[0].x, e.clientY - taps[0].y) > 50)) taps.shift();
    taps.push({ t: now, x: e.clientX, y: e.clientY });

    if (taps.length >= 3) {
      taps.length = 0;
      fly(e.clientY);
    }
  });

  /* 2. Tap the "ورودی اصلی" pin 4 times */
  let doorHits = 0, doorTimer;
  document.addEventListener('click', e => {
    const pin = e.target.closest('.leaflet-marker-icon');
    if (!pin) return;
    if (pin.title !== 'ورودی اصلی') { doorHits = 0; return; }
    doorHits++;
    clearTimeout(doorTimer);
    doorTimer = setTimeout(() => doorHits = 0, 3000);
    if (doorHits >= 4) {
      doorHits = 0;
      toast('بسه دیگه، باز شد! 🚪', 3200);
      rain(['🚪', '🔑', '✨'], 22);
    }
  }, true);

})();











// هنگام باز شدن صفحه، اگر کاربر از قبل آفلاین باشد فوراً اطلاع می‌دهیم
syncNetworkStatus(false);

// گوش دادن به تغییر وضعیت اینترنت در مرورگر
addEventListener('offline', () => syncNetworkStatus(false));
addEventListener('online', () => syncNetworkStatus(true));


