// Usage: node build-cities.mjs <src-dir> <countries.geojson> <out-file>
// src-dir must contain cities15000.txt (GeoNames) and ne_10m_populated_places.geojson.
import fs from 'node:fs';
import path from 'node:path';

const [src, countriesFile, out] = process.argv.slice(2);
if (!src || !countriesFile || !out) { console.error('usage: build-cities.mjs <src-dir> <countries.geojson> <out-file>'); process.exit(1); }

const countries = JSON.parse(fs.readFileSync(countriesFile, 'utf8'));
const iso2ToCode = new Map();
for (const f of countries.features) {
  const { iso2, code } = f.properties;
  if (iso2 && !iso2ToCode.has(iso2)) iso2ToCode.set(iso2, code);
}
const codes = new Set(countries.features.map((f) => f.properties.code));

// ---- point in polygon fallback
const polys = [];
for (const f of countries.features) {
  const parts = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const rings of parts) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const [x, y] of rings[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    polys.push({ code: f.properties.code, rings, bbox: [x0, y0, x1, y1] });
  }
}
function inRing(ring, x, y) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function countryAt(x, y) {
  for (const p of polys) {
    const b = p.bbox;
    if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
    if (inRing(p.rings[0], x, y) && !p.rings.slice(1).some((h) => inRing(h, x, y))) return p.code;
  }
  return null;
}

// ---- Natural Earth populated places (Russian names)
const ne = JSON.parse(fs.readFileSync(path.join(src, 'ne_10m_populated_places.geojson'), 'utf8'));
const neById = new Map();
const grid = new Map(); // 1-degree cells
const cell = (x, y) => `${Math.floor(x)},${Math.floor(y)}`;
const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
for (const f of ne.features) {
  const p = f.properties;
  if (!p.NAME_RU) continue;
  const [x, y] = f.geometry.coordinates;
  const e = { x, y, ru: p.NAME_RU, names: new Set([norm(p.NAME), norm(p.NAME_EN), norm(p.NAMEASCII), norm(p.NAMEALT)].filter(Boolean)) };
  if (p.GEONAMESID > 0) neById.set(String(p.GEONAMESID), e);
  const k = cell(x, y);
  if (!grid.has(k)) grid.set(k, []);
  grid.get(k).push(e);
}
function km(x1, y1, x2, y2) {
  const r = Math.PI / 180, dy = (y2 - y1) * r, dx = (x2 - x1) * r * Math.cos(((y1 + y2) / 2) * r);
  return Math.hypot(dx, dy) * 6371;
}
function nearNE(x, y, names) {
  let best = null, bd = 25;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    for (const e of grid.get(`${Math.floor(x) + i},${Math.floor(y) + j}`) ?? []) {
      const d = km(x, y, e.x, e.y);
      if (d < bd && names.some((n) => e.names.has(n))) { bd = d; best = e; }
    }
  }
  return best;
}

const cyr = /^[Ѐ-ӿ][Ѐ-ӿ .'\-–—]*$/;
const KEEP = new Set(['PPL','PPLA','PPLA2','PPLA3','PPLA4','PPLC','PPLG','PPLS','PPLF','PPLL','PPLR']);
const stats = { geonameid: 0, nearest: 0, alt: 0, fallback: 0, pip: 0, dropped: 0 };
const rows = [];
for (const line of fs.readFileSync(path.join(src, 'cities15000.txt'), 'utf8').split('\n')) {
  if (!line) continue;
  const c = line.split('\t');
  const [id, name, ascii, alts, lat, lon, , fcode, cc] = c;
  if (!KEEP.has(fcode)) { stats.badCode = (stats.badCode || 0) + 1; continue; }
  const pop = Number(c[14]) || 0;
  const x = Number(lon), y = Number(lat);
  let ru = null;
  const byId = neById.get(id);
  if (byId) { ru = byId.ru; stats.geonameid++; }
  else {
    const e = nearNE(x, y, [norm(name), norm(ascii)].filter(Boolean));
    if (e) { ru = e.ru; stats.nearest++; }
    else {
      const a = alts.split(',').find((s) => cyr.test(s));
      if (a) { ru = a; stats.alt++; }
    }
  }
  const isRu = !!ru;
  if (!ru) { ru = name; stats.fallback++; }
  let country = iso2ToCode.get(cc);
  if (!country) { country = countryAt(x, y); if (country) stats.pip++; }
  if (!country) { stats.dropped++; continue; }
  rows.push({ id: Number(id), name: ru, name_en: ascii || name, country, fcode, cap: fcode === 'PPLC' ? 2 : fcode === 'PPLA' ? 1 : 0, pop, x: Math.round(x * 1e4) / 1e4, y: Math.round(y * 1e4) / 1e4, isRu });
}
rows.sort((a, b) => b.pop - a.pop);
// extra heuristic: district-like names next to a bigger city within 15 km
const distRe = /Arrondissement|Circoscrizione|Bezirk|District/i;
for (let i = rows.length - 1; i >= 0; i--) {
  const r = rows[i];
  const big = (o, j) => j < i && o.pop > r.pop && km(r.x, r.y, o.x, o.y) < 15;
  // district-like: keyword in name, "<BigCity> <number> ...", or PPLA3/PPLA4 inside a bigger city (e.g. Minhang in Shanghai)
  const districty = distRe.test(r.name_en) || distRe.test(r.name) || r.fcode === 'PPLA3' || r.fcode === 'PPLA4' ||
    rows.some((o, j) => big(o, j) && r.name_en.startsWith(o.name_en + ' ') && /^\d/.test(r.name_en.slice(o.name_en.length + 1)));
  if (!districty) continue;
  if (rows.some(big)) { rows.splice(i, 1); stats.district = (stats.district || 0) + 1; }
}
for (const r of rows) delete r.fcode;
const fc = {
  type: 'FeatureCollection',
  features: rows.map((r) => ({
    type: 'Feature',
    properties: { id: r.id, name: r.name, name_en: r.name_en, country: r.country, cap: r.cap, pop: r.pop },
    geometry: { type: 'Point', coordinates: [r.x, r.y] },
  })),
};
fs.writeFileSync(out, JSON.stringify(fc));
const bad = rows.filter((r) => !codes.has(r.country)).length;
console.log('cities:', rows.length, 'stats:', stats, 'cyrillic names:', rows.filter((r) => cyr.test(r.name)).length, 'bad country refs:', bad);
