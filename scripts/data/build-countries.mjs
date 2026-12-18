// Usage: node build-countries.mjs <src-dir> <out-file> [work-dir]
// src-dir must contain ne_10m_admin_0_countries.geojson. Requires network for `npx mapshaper`.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const [src, out, work = path.join(path.dirname(path.resolve(src ?? '.')), 'mapshaper-work')] = process.argv.slice(2);
if (!src || !out) { console.error('usage: build-countries.mjs <src-dir> <out-file> [work-dir]'); process.exit(1); }

// Short/common Russian names overriding long-official or outdated Natural Earth NAME_RU.
const NAME_RU_OVERRIDE = {
  CHN: 'Китай', KOR: 'Южная Корея', PRK: 'Северная Корея', COG: 'Конго', COD: 'ДР Конго',
  BLR: 'Беларусь', ARE: 'ОАЭ', KOS: 'Косово', KGZ: 'Кыргызстан', HTI: 'Гаити', MDA: 'Молдова',
  CYN: 'Северный Кипр', CNM: 'Буферная зона ООН на Кипре', KAS: 'Ледник Сиачен',
  WSB: 'Акротири (британская база)', ESB: 'Декелия (британская база)', PGA: 'Остров Уэйк',
  BRI: 'Остров Бразилера', USG: 'Гуантанамо (военная база США)', BHS: 'Багамы', PCN: 'Питкэрн',
  CYM: 'Острова Кайман', IMN: 'Остров Мэн', SYC: 'Сейшелы', DOM: 'Доминикана',
  VIR: 'Виргинские острова (США)', VGB: 'Виргинские острова (Великобритания)',
  ATF: 'Французские Южные территории', NFK: 'Остров Норфолк', HMD: 'Херд и Макдональд',
  IOA: 'Кокосовые острова и остров Рождества', CSI: 'Острова Кораллового моря',
  ATC: 'Ашмор и Картье', SER: 'Серранилья', UMI: 'Малые отдалённые острова США',
  SWZ: 'Эсватини', MMR: 'Мьянма', MKD: 'Северная Македония', TLS: 'Восточный Тимор',
  CZE: 'Чехия', GBR: 'Великобритания', USA: 'США', ZAF: 'ЮАР', CIV: 'Кот-д’Ивуар',
  LAO: 'Лаос', VNM: 'Вьетнам', IRN: 'Иран', SYR: 'Сирия', THA: 'Таиланд', TWN: 'Тайвань',
};
// Short/common English names overriding long-official or odd Natural Earth NAME_EN.
const NAME_EN_OVERRIDE = {
  ARE: 'United Arab Emirates', BHS: 'Bahamas', BOL: 'Bolivia', BRN: 'Brunei', CHN: 'China',
  CIV: 'Côte d’Ivoire', CNM: 'UN Buffer Zone in Cyprus', COD: 'DR Congo', COG: 'Congo',
  CYN: 'Northern Cyprus', CZE: 'Czechia', ESB: 'Dhekelia', FSM: 'Micronesia', GBR: 'United Kingdom',
  GMB: 'Gambia', IOA: 'Cocos and Christmas Islands', IRN: 'Iran', KOR: 'South Korea', LAO: 'Laos',
  MDA: 'Moldova', MKD: 'North Macedonia', MMR: 'Myanmar', PRK: 'North Korea', RUS: 'Russia',
  SWZ: 'Eswatini', SYR: 'Syria', TWN: 'Taiwan', TZA: 'Tanzania', UMI: 'U.S. Minor Outlying Islands',
  USA: 'United States', USG: 'Guantanamo Bay', VEN: 'Venezuela', VIR: 'U.S. Virgin Islands',
  VNM: 'Vietnam', WSB: 'Akrotiri',
};
// Enclaves/bases Natural Earth draws as separate units inside a country: fold them into the host so a
// visited country is filled without "holes" (e.g. Baikonur inside Kazakhstan).
const MERGE_INTO = { KAB: 'KAZ', BRI: 'BRA', USG: 'CUB', ESB: 'CYP', WSB: 'CYP', CNM: 'CYP' };

fs.mkdirSync(work, { recursive: true });

const raw = JSON.parse(fs.readFileSync(path.join(src, 'ne_10m_admin_0_countries.geojson'), 'utf8'));
const byCode = new Map();
const labels = new Map();
const pendingMerge = new Map();
for (const f of raw.features) {
  const p = f.properties;
  const host = MERGE_INTO[p.ADM0_A3];
  if (host) {
    const geoms = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    (pendingMerge.get(host) ?? pendingMerge.set(host, []).get(host)).push(...geoms);
    continue;
  }
  const code = p.ADM0_A3;
  const props = {
    code,
    iso2: !p.ISO_A2_EH || p.ISO_A2_EH === '-99' ? null : p.ISO_A2_EH,
    name_ru: NAME_RU_OVERRIDE[code] || p.NAME_RU || p.NAME_EN,
    name_en: NAME_EN_OVERRIDE[code] || p.NAME_EN,
  };
  if (!labels.has(code) && Number.isFinite(p.LABEL_X) && Number.isFinite(p.LABEL_Y)) {
    labels.set(code, {
      type: 'Feature',
      properties: { code, name: NAME_RU_OVERRIDE[code] || p.NAME_RU || p.NAME_EN, name_en: NAME_EN_OVERRIDE[code] || p.NAME_EN, min_zoom: Number(p.MIN_LABEL), rank: Number(p.LABELRANK) },
      geometry: { type: 'Point', coordinates: [Math.round(p.LABEL_X * 1000) / 1000, Math.round(p.LABEL_Y * 1000) / 1000] },
    });
  }
  const geoms = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const prev = byCode.get(code);
  if (prev) prev.geoms.push(...geoms); // dedupe by merging parts
  else byCode.set(code, { props, geoms });
}
for (const [host, geoms] of pendingMerge) byCode.get(host)?.geoms.push(...geoms);
const slim = {
  type: 'FeatureCollection',
  features: [...byCode.values()].map(({ props, geoms }) => ({
    type: 'Feature', properties: props,
    geometry: { type: 'MultiPolygon', coordinates: geoms },
  })),
};
const inFile = path.join(work, 'countries-slim.geojson');
fs.writeFileSync(inFile, JSON.stringify(slim));
execFileSync('npx', ['-y', 'mapshaper', inFile, '-simplify', '35%', 'keep-shapes',
  '-dissolve', 'code', 'copy-fields=iso2,name_ru,name_en',
  '-o', path.resolve(out), 'format=geojson', 'precision=0.0001'], { stdio: 'inherit', cwd: work });
console.log('countries written:', out);

const labelsOut = path.join(path.dirname(path.resolve(out)), 'country-labels.geojson');
fs.writeFileSync(labelsOut, JSON.stringify({ type: 'FeatureCollection', features: [...labels.values()] }));
console.log('labels written:', labelsOut, labels.size);
