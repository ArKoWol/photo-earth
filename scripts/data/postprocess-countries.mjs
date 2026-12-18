// Usage: node scripts/data/postprocess-countries.mjs [countries.geojson]   (default public/data/countries.geojson)
// Offline, idempotent post-processing of the built countries file:
//  1. Antarctica: MapLibre's globe has tile geometry only up to the Web-Mercator limit (+-85.0511) and stretches the
//     edge row over the pole cap, so the artificial pole/antimeridian edges of Natural Earth's ATA drew a circle and
//     the coastline south of -85 made an ocean wedge. Clamp ATA vertices to lat >= -85 and add a cap polygon (-85..-90).
//  2. Writes country-borders.geojson next to it: MultiLineString per country with antimeridian seams, pole edges and
//     the cap dropped, used by the border line layers.
import fs from 'node:fs';
import path from 'node:path';

const file = path.resolve(process.argv[2] ?? 'public/data/countries.geojson');
const outBorders = path.join(path.dirname(file), 'country-borders.geojson');
const LIM = -85;
const fc = JSON.parse(fs.readFileSync(file, 'utf8'));

const isCap = (poly) => poly.length === 1 && poly[0].every(([, lat]) => lat <= LIM);

const ata = fc.features.find((f) => f.properties.code === 'ATA');
if (ata) {
  const polys = ata.geometry.coordinates.filter((p) => !isCap(p));
  ata.geometry.coordinates = polys.map((poly) => poly.map((ring) => {
    const out = [];
    for (const [lon, lat] of ring) {
      const pt = [lon, Math.max(lat, LIM)];
      const last = out[out.length - 1];
      if (!last || last[0] !== pt[0] || last[1] !== pt[1]) out.push(pt);
    }
    return out;
  }));
  // exterior counter-clockwise (RFC 7946)
  ata.geometry.coordinates.push([[[-180, LIM], [-180, -90], [180, -90], [180, LIM], [-180, LIM]]]);
}

// feature order/format: keep one feature per line like the original
const head = '{"type":"FeatureCollection", "features": [\n';
fs.writeFileSync(file, head + fc.features.map((f) => JSON.stringify(f)).join(',\n') + '\n]}\n');

const seam = (a, b) => Math.abs(a[0]) >= 179.9999 && Math.abs(b[0]) >= 179.9999 && Math.sign(a[0]) === Math.sign(b[0]);
const pole = (a, b) => a[1] <= -84.999 && b[1] <= -84.999;
const features = [];
for (const f of fc.features) {
  const lines = [];
  for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) {
    if (isCap(poly)) continue;
    for (const ring of poly) {
      let cur = [];
      for (let i = 0; i < ring.length - 1; i++) {
        const a = ring[i], b = ring[i + 1];
        if (seam(a, b) || pole(a, b)) { if (cur.length > 1) lines.push(cur); cur = []; continue; }
        if (!cur.length) cur.push(a);
        cur.push(b);
      }
      if (cur.length > 1) lines.push(cur);
    }
  }
  if (lines.length) features.push({ type: 'Feature', properties: { code: f.properties.code }, geometry: { type: 'MultiLineString', coordinates: lines } });
}
fs.writeFileSync(outBorders, '{"type":"FeatureCollection","features":[\n' + features.map((f) => JSON.stringify(f)).join(',\n') + '\n]}\n');
console.log('countries', fs.statSync(file).size, 'borders', fs.statSync(outBorders).size);
