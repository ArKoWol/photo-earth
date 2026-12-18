import { loadCountries } from './geo';
import type { CountryCode } from '../types';

export type BBox = [number, number, number, number];
const cache = new Map<CountryCode, BBox>();

function collect(coords: unknown, out: number[][]) {
  if (typeof (coords as number[])[0] === 'number') { out.push(coords as number[]); return; }
  for (const c of coords as unknown[]) collect(c, out);
}

/** Bounding box [w,s,e,n]; handles antimeridian-crossing countries (e may exceed 180). */
export async function countryBBox(code: CountryCode): Promise<BBox | null> {
  const hit = cache.get(code);
  if (hit) return hit;
  const fc = await loadCountries();
  const f = fc.features.find((x) => x.properties.code === code);
  if (!f || !('coordinates' in f.geometry)) return null;
  // use the largest polygon (mainland), so overseas territories don't zoom the camera out to the whole globe
  const polys: unknown[] = f.geometry.type === 'MultiPolygon' ? (f.geometry.coordinates as unknown[]) : [f.geometry.coordinates];
  let pts: number[][] = [];
  let bestArea = -1;
  for (const poly of polys) {
    const pp: number[][] = [];
    collect(poly, pp);
    const lons = pp.map((c) => c[0]), lats = pp.map((c) => c[1]);
    const area = (Math.max(...lons) - Math.min(...lons)) * (Math.max(...lats) - Math.min(...lats));
    if (area > bestArea) { bestArea = area; pts = pp; }
  }
  const box = (shift: boolean): BBox => {
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const [lo, la] of pts) {
      const lon = shift && lo < 0 ? lo + 360 : lo;
      if (lon < w) w = lon; if (lon > e) e = lon;
      if (la < s) s = la; if (la > n) n = la;
    }
    return [w, s, e, n];
  };
  const a = box(false), b = box(true);
  const r = b[2] - b[0] < a[2] - a[0] ? b : a;
  cache.set(code, r);
  return r;
}

export function plural(n: number, forms: [string, string, string]): string {
  const m10 = n % 10, m100 = n % 100;
  const f = m10 === 1 && m100 !== 11 ? forms[0] : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? forms[1] : forms[2];
  return `${n} ${f}`;
}
