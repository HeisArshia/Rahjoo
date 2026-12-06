# Updating the 3D campus map

The 3D map is built entirely from data files. You never edit `map3d-style.js` to add a building.

| File | What it is | Who edits it |
|---|---|---|
| `university_buildings.geojson` | Buildings, trees, green areas, roads, water, pitches | Exported from OpenStreetMap |
| `3d-overrides.json` | Manual fixes OSM can't hold (height, color, hide, extra trees) | You |
| `data.js` | Info panel entries (names, descriptions, photos) | You / editor.html |

## One-time setup

1. Copy `map3d-style.js` and `3d-overrides.json` next to `index.html`.
2. Replace `sw.js` with the new one (it fetches map data fresh, so you no longer need to bump the cache version after each update).
3. In `index.html`, load the new scripts right after `app.js`, in this order. Turf.js in the `<head>` is optional but gives better roofs:
   ```html
   <script src="https://cdnjs.cloudflare.com/ajax/libs/Turf.js/6.5.0/turf.min.js"></script>
   ...
   <script src="app.js"></script>
   <script src="map3d-style.js"></script>
   <script src="routing.js"></script>
   ```
4. Delete the old `init3DMap()` from `app.js` (the new file overrides it anyway).
5. Recommended for Iran: download `maplibre-gl.js`, `maplibre-gl.css` and `turf.min.js` into `lib/` and point `index.html` at them. `sw.js` already caches them if they exist.

## Routine update (about 5 minutes)

1. Edit the map on openstreetmap.org (see the tag cheat sheet below).
2. Open https://overpass-turbo.eu, paste `overpass-query.txt`, press **Run**.
3. **Export → GeoJSON → download**. Rename the file to `university_buildings.geojson`.
4. Replace the old file next to `index.html` and upload.
5. Open the map. Users see the new version on their next visit (or immediately if they are online).

Testing locally: open the page with `?debug` (or on localhost), switch to 3D, and press F12. The console prints a summary such as `{buildings: 31, trees: 640, ...}`. After changing a file, run `reload3DScene()` in the console to rebuild without refreshing.

## OSM tag cheat sheet

| You want | Draw this in OSM | Tags |
|---|---|---|
| New building | Area | `building=yes`, `height=12` or `building:levels=3`, `name=...` |
| Pitched / dome / flat roof | on the building | `roof:shape=gabled`, `dome` or `flat` |
| Colors | on the building | `building:colour=#f5efe0`, `roof:colour=#c0572b` |
| Tall tower on a wide base | Draw each piece | `building:part=yes`, `height=`, `min_height=` (outline with parts is skipped automatically) |
| Lawn / park | Area | `landuse=grass` or `leisure=park` (trees are scattered automatically) |
| One exact tree | Node | `natural=tree` (optional `height=`, `diameter_crown=`) |
| Row of trees | Line | `natural=tree_row` |
| Pond | Area | `natural=water` |
| Sports pitch | Area | `leisure=pitch`, `sport=tennis` / `soccer` / `basketball` |
| Running track | Area or line | `leisure=track` |
| Parking lot | Area | `amenity=parking` |
| Road / path | Line | `highway=service` / `footway` / ... |
| Fence / hedge | Line | `barrier=fence` / `hedge` / `wall` |

Always use the `name` tag on important buildings. The map uses it to link the building to its panel entry.

## Manual fixes without touching OSM: `3d-overrides.json`

```json
{
  "config": { "maxWallHeight": 18, "treeSpacing": 7, "shadowOpacity": 0.3 },
  "hide": ["way/123456"],
  "buildings": {
    "way/120408530": {
      "height": 12.5,
      "wallColor": "#f5efe0",
      "roofColor": "#c0572b",
      "roofShape": "dome",
      "minHeight": 0
    }
  },
  "extraTrees": [[30.2431, 57.0788]],
  "extraGreen": [[[30.2400, 57.0780], [30.2402, 57.0784], [30.2398, 57.0785]]]
}
```

- The building id (`way/…`) is shown in the toast when you click a building with `?debug` on, or on openstreetmap.org in the URL.
- `height` in an override ignores `maxWallHeight`. Heights that come from OSM are capped (many existing `height=30` values look like placeholders).
- Coordinates are `[lat, lng]`, the same as in `data.js`.
- Other `config` keys: `sunBearing`, `shadowRatio`, `treeRowSpacing`, `maxTrees`, `roofSteps`, `pal` (color palette).

## Clicking a building opens its panel

Clicking a 3D building opens its entry in the info panel, and selecting any entry highlights its building in yellow.

Linking happens in two ways:

1. **Automatic by name.** If the OSM `name` equals the `name` in `data.js`, they are linked (this already works for the engineering faculty, science faculty, mosque and the shrine).
2. **Explicit by id.** Add an `osm` field to the entry in `data.js`. It can also be a list for a building with several parts:
   ```js
   {"id":14,"name":"کتابخانه", ... , "osm":"way/480819593"},
   {"id":15,"name":"ادبیات", ... , "osm":["way/480819593","way/685446598"]}
   ```

If you use `editor.html`, add one line to its `build()` function so it doesn't drop the field when exporting `data.js`, right after the `if(it.slug)o.slug=it.slug;` line:

```js
if(it.osm)o.osm=it.osm;
```

## Troubleshooting

| Problem | Fix |
|---|---|
| New building doesn't appear | It needs `building=*` (or a campus `amenity`). Check it is inside the box in `overpass-query.txt`. |
| Building looks too tall or too short | Add `height=` in OSM, or an override. |
| No trees on a new lawn | The lawn needs `landuse=grass` / `leisure=park` and an area over 25 m². Lower `treeSpacing` for more. |
| Old map still shows | Hard refresh once. After that `sw.js` fetches fresh files automatically. |
| 3D is blank | Check the console. Usually MapLibre failed to load (blocked CDN), so host it in `lib/`. |
| Roofs look like pyramids | Turf.js didn't load. Add it in `lib/` or the CDN tag above. |

## Look, labels and walking routes (v3)

### What the 3D scene draws now
- **Roofs** take the color of the category of the place inside the building (`data.js`). A building with no place inside keeps the orange palette. An explicit `roof:colour` tag or an override always wins.
- **Windows** are thin slabs on the walls, one row per floor, visible from zoom 17. Turn off with `"windows": false`.
- **Outside the campus** the ground is darker with a diagonal hatch. Turn off with `"hatch": false`.
- **Roads** have a light edge, dark asphalt and a dashed center line (from zoom 16.3).
- **Roundabouts** (`junction=roundabout`) get a garden, with a pond when they are large.
- **Street trees** line the main roads near the campus and the internal roads (not inside parking lots). Tune with `avenue`, `avenueSpacing`, `avenueRange`.
- **Campus wall** with iron bars follows the university boundary. It opens wherever a road or path crosses it, and at every `data.js` entry whose name starts with `ورودی` (pink gate posts). Turn off with `"fence": false`.
- **Selected building** gets a gold roof and a pulsing gold glow on the ground.
- **Pins** use the category color and sit on the roofs. Name tags use the category color and hide when they would overlap. Priority: selected place, route ends, entrances, then education/admin, then the rest.

### Walking routes (`routing.js`)
- The route graph is built from the same `university_buildings.geojson`: footway, path, pedestrian, steps, service, residential, unclassified, tertiary and track. Expressways and secondary roads are not walkable.
- Pieces of path whose ends are less than 3 m apart are joined automatically.
- A place snaps to the nearest path; the straight piece up to it is drawn dashed. If that piece is longer than 70 m the route bar says the route is approximate.
- **If a route takes a big detour**, a path is probably missing or not connected in OSM. Fix it in OSM (draw the footway and make sure it shares a node with the path it joins), or temporarily in `3d-overrides.json`:
  ```json
  "routing": {
    "block": ["way/123456"],
    "extra": [[[30.2411, 57.0790], [30.2413, 57.0794]]]
  }
  ```
  `block` removes a way from routing, `extra` adds a footway ([lat, lng] points).
- **Live GPS:** the "my location" button shows a blue dot and follows you. In a place card, "مسیر پیاده از موقعیت من" routes from where you stand. "شروع راهنمایی" shows the next turn, the distance and the time left, re-routes automatically if you leave the route by more than about 40 m, and stops when you arrive.
- GPS needs HTTPS (or localhost) in the browser.
