# Geodata generation

Outputs: `public/data/countries.geojson`, `public/data/cities.geojson` (contract in `docs/SPEC.md`).

1. Download raw sources into an empty dir (e.g. `/tmp/geo-src`):
   - https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson
   - https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places.geojson
   - https://download.geonames.org/export/dump/cities15000.zip (unzip -> `cities15000.txt`)
2. From the project root:
   ```
   node scripts/data/build-countries.mjs /tmp/geo-src public/data/countries.geojson /tmp/mapshaper-work
   node scripts/data/build-cities.mjs /tmp/geo-src public/data/countries.geojson public/data/cities.geojson
   ```
3. Post-process (offline, idempotent): `node scripts/data/postprocess-countries.mjs` — clamps Antarctica to lat >= -85 plus a cap polygon (MapLibre globe has no tiles beyond the Mercator limit) and writes `public/data/country-borders.geojson` (border lines without antimeridian/pole seams). Run it right after build-countries and before build-cities.

`build-countries.mjs` runs `npx -y mapshaper` (simplify 35%, keep-shapes, precision 0.0001); mapshaper is not a project dependency. `build-cities.mjs` is dependency-free; run it after countries (it needs the countries file for ISO2 mapping and point-in-polygon fallback).

Russian names: NE populated places by GEONAMESID, then nearest NE place within 25 km with matching name, then first all-Cyrillic GeoNames alternate name, else `name`.

Cities filter: only GeoNames codes PPL, PPLA..PPLA4, PPLC, PPLG, PPLS, PPLF, PPLL, PPLR. PPLA3/PPLA4 (and district-named or "<BigCity> <N> ..." entries) within 15 km of a bigger city are dropped. `cap`: 2 = PPLC, 1 = PPLA, 0 otherwise. Country Russian names are overridden in `NAME_RU_OVERRIDE` (build-countries.mjs).

`build-countries.mjs` also writes `country-labels.geojson` next to the countries file (one Point per country from Natural Earth LABEL_X/LABEL_Y; props code, name (= name_ru), min_zoom (MIN_LABEL), rank (LABELRANK)).
