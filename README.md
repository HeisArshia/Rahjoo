<div align="center">

<!-- Replace with your logo: put it at docs/logo.png (recommended 256x256) -->
<img src="icons/icon-512.png" alt="Azad Kerman Campus Map logo" width="120">

# Azad Kerman Campus Map | Rahjoo
### نقشه دانشگاه آزاد کرمان | رهجو

**An interactive 2D + 3D campus map with walking routes, offline support and QR-code room finding.**
Built in Persian (RTL) for students, guests and new arrivals of Islamic Azad University, Kerman Branch.
	
[![Live Demo](https://img.shields.io/badge/Live_Demo-open_the_map-f59e0b?style=for-the-badge)](https://heisarshia.github.io/Rahjoo/)
![PWA](https://img.shields.io/badge/PWA-offline_ready-0b353d?style=for-the-badge)
![No build step](https://img.shields.io/badge/build-none-10b981?style=for-the-badge)

![Leaflet](https://img.shields.io/badge/Leaflet-1.9.4-199900?logo=leaflet&logoColor=white)
![MapLibre](https://img.shields.io/badge/MapLibre_GL-3.6.2-396CB2)
![OpenStreetMap](https://img.shields.io/badge/data-OpenStreetMap-7EBC6F?logo=openstreetmap&logoColor=white)
![Language](https://img.shields.io/badge/UI-Persian_(RTL)-3b82f6)
![License](https://img.shields.io/badge/license-MIT-blue)

<!-- Add a screenshot or GIF here -->
<img src="docs/screen-mobile.png" alt="Campus map preview" width="85%">
<img src="docs/screen-wide.png" alt="Campus map preview" width="85%">
<!-- <img src="docs/hero.png" alt="Campus map preview" width="85%"> -->

</div>

---

## Why this exists

Finding a lecture hall, the self-service restaurant, or the right administrative office on a big campus is stressful, especially in the first weeks. This map answers "where is it and how do I get there?" in a few taps, on any phone, even with the weak Wi-Fi on campus.

## Features

| | |
|---|---|
| **2D satellite map** | Leaflet map with Esri / Google satellite tiles and automatic fallback if one provider is slow or blocked. |
| **3D "toy city" mode** | MapLibre GL scene generated from OpenStreetMap data: extruded buildings, roofs, shadows, trees, lawns, ponds, pitches, roads. |
| **Walking routes** | Pick two places and get a walking path, distance and time. Falls back to an approximate line when no path exists, plus a one-tap Google Maps hand-off. |
| **Smart Persian search** | Normalizes Arabic/Persian letters and digits (ي/ی, ك/ک, ۱۲۳ / ١٢٣) and searches names, descriptions, categories and hidden tags. |
| **7 categories** | Educational, administrative, welfare and food, sports, parking, services, religious. |
| **Rooms and QR codes** | Buildings list their floors and rooms. Every room has its own link (`?place=slug`) you can print as a QR sticker. |
| **Offline / PWA** | Service worker caches app code, photos, libraries and map tiles. Installable on a phone home screen. |
| **Map rotation** | Two-finger rotate on touch, right-mouse or Ctrl-drag on desktop, compass reset. |
| **Campus boundary** | The map is locked to the campus polygon, and the outside is dimmed. "My location" tells you if you are outside the campus. |
| **Built-in editor** | `editor.html` lets non-programmers add places, rooms, photos and pins, then exports a ready `data.js`. |
| **Mobile-first UI** | Glass-style bottom sheet with drag-to-close, desktop side panel that can be collapsed. |
| **A few hidden surprises** | Try tapping around. Some places have secrets. |

## Quick start

There is **no build step and no dependencies to install**. It is plain HTML, CSS and JavaScript.

```bash
git clone https://github.com/YOUR-USERNAME/YOUR-REPO.git
cd YOUR-REPO

# any static server works
python -m http.server 8080
# then open http://localhost:8080
```

Open with `?debug` (for example `http://localhost:8080/?debug`) to see technical toasts and the OSM id of each 3D building you click.

> The service worker only runs on HTTPS or `localhost`, not on `file://`.

### Deploy

Any static host works: **GitHub Pages**, Netlify, Cloudflare Pages, or a university server.

For GitHub Pages: *Settings → Pages → Deploy from branch → `main` / root*.

## Project structure

```
├── index.html                 App shell
├── app.js                     2D map, search, routing, panel, 3D pins, UI logic
├── style.css                  Glass-style, RTL, responsive design
├── data.js                    All places: names, categories, photos, descriptions, rooms, coordinates
├── bounds.js                  Campus boundary polygon (from KML)
├── map3d-style.js             3D "toy city" renderer (MapLibre)
├── 3d-overrides.json          Manual fixes for the 3D scene (height, colors, hide, extra trees)
├── university_buildings.geojson   OpenStreetMap export used to build the 3D scene
├── overpass-query.txt         Overpass Turbo query that produces the GeoJSON
├── editor.html                Visual editor for data.js + QR sticker printing + photo resizer
├── sw.js                      Service worker (offline, caching)
├── manifest.webmanifest       PWA manifest
├── lib/                       Local copies of Leaflet, leaflet-rotate, (MapLibre, Turf)
├── photos/                    Place photos
├── icons/                     PWA icons
└── UPDATE-GUIDE.md            Step-by-step guide to updating the 3D map
```

## Updating the map

### Add or edit a place (no coding)

1. Open `editor.html` in a browser.
2. Add or edit places and rooms, drag the pin, pick an icon.
3. Click **Download ready data.js** and replace `data.js` in the repo.
4. Put new photos in `photos/` (the editor includes a resizer that shrinks phone photos to about 800 px).

### Update buildings, trees and roads in 3D

1. Edit the map on [openstreetmap.org](https://www.openstreetmap.org).
2. Open [Overpass Turbo](https://overpass-turbo.eu), paste `overpass-query.txt`, run it.
3. Export as GeoJSON and replace `university_buildings.geojson`.
4. Use `3d-overrides.json` for anything OSM cannot hold (heights, colors, roof shapes, hidden buildings).

Full details and an OSM tag cheat sheet are in [UPDATE-GUIDE.md](UPDATE-GUIDE.md).

### Print QR stickers for rooms

In `editor.html`, click **Print QR labels**, set the base URL of your deployed site, choose which rooms to include, then print or save as PDF. A scan opens the map directly on that room.

## Data format

A place in `data.js`:

```js
{
  "id": 9,
  "name": "دانشکده علوم پایه",
  "cat": "edu",                       // edu | admin | life | sport | parking | service | faith
  "photo": "photos/olom.jpg",
  "desc": ["دارای ۲ طبقه", "هر طبقه ۱۲ کلاس"],
  "rooms": [{ "code": "136", "floor": "طبقه همکف", "name": "کلاس 136", "slug": "bld-9-136" }],
  "ll": [30.2441067, 57.0784286]      // [lat, lng]
}
```

Optional fields: `icon`, `tags`, `poly` (area outline), `slug`, `indoor`, `osm` (link to a 3D building).

## Tech stack

- [Leaflet](https://leafletjs.com) + [leaflet-rotate](https://github.com/Raruto/leaflet-rotate) for the 2D map
- [MapLibre GL JS](https://maplibre.org) for 3D, with optional [Turf.js](https://turfjs.org) for better roofs
- [OpenStreetMap](https://www.openstreetmap.org) data via Overpass Turbo
- [Vazirmatn](https://github.com/rastikerdar/vazirmatn) font
- Vanilla JS, no framework, no bundler

## Roadmap ideas

- [ ] English language toggle
- [ ] Indoor floor plans for the larger faculties
- [ ] Dark mode
- [ ] Live self-service menu and opening hours
- [ ] Accessibility routes (ramps, elevators)

## Contributing

Contributions are welcome, especially corrected coordinates, new photos, room data and translations.

1. Fork the repo and create a branch: `git checkout -b feature/my-change`
2. Make your change (data changes through `editor.html` are the easiest)
3. Open a pull request describing what changed and why

Found a wrong location or a missing place? Please [open an issue](../../issues).

## Credits

Designed and developed by the **Computer Science Association (انجمن علمی گروه کامپیوتر)**, Islamic Azad University, Kerman Branch, with love.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL).
Satellite imagery © Esri / Google, subject to their terms of use.

## License

Code is released under the [MIT License](LICENSE).
Place photos and university branding belong to their respective owners.

---

<div dir="rtl" align="right">

## درباره پروژه

**نقشه دانشگاه آزاد کرمان** یک نقشه تعاملی دو بعدی و سه بعدی است که پیدا کردن دانشکده‌ها، سلف، پارکینگ، کلاس‌ها و خدمات دانشگاه را ساده می‌کند.

- مسیریابی پیاده بین دو مکان
- جست‌وجوی فارسی هوشمند
- حالت سه بعدی ساخته‌شده از داده‌های OpenStreetMap
- کار کردن بدون اینترنت (PWA)
- لینک و QR اختصاصی برای هر کلاس
- ویرایشگر داخلی برای افزودن مکان‌ها بدون نیاز به برنامه‌نویسی

برای اجرا کافی است پوشه را با یک سرور ایستا باز کنید (`python -m http.server`). برای به‌روزرسانی مکان‌ها از فایل `editor.html` و برای به‌روزرسانی ساختمان‌های سه بعدی از راهنمای `UPDATE-GUIDE.md` استفاده کنید.

ساخته شده با ❤️ توسط انجمن علمی گروه کامپیوتر دانشگاه آزاد اسلامی واحد کرمان.

</div>
