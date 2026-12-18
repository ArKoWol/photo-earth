import type maplibregl from 'maplibre-gl';
import { loadCities, type CityProps } from './geo';
import type { CountryCode } from '../types';

/** Shared module-level state between Globe and Sidebar (map instance, flag drag, highlight, toast). */

export interface PlaceTarget {
  lon: number;
  lat: number;
  name: string;
  country: CountryCode;
  cityId?: number;
}

export const CITY_TIERS = [
  { id: 0, min: 5_000_000, max: Infinity, zoom: 3.8 },
  { id: 1, min: 1_000_000, max: 5_000_000, zoom: 3.8 },
  { id: 2, min: 300_000, max: 1_000_000, zoom: 4.8 },
  { id: 3, min: 100_000, max: 300_000, zoom: 5.6 },
  { id: 4, min: 0, max: 100_000, zoom: 6.5 },
] as const;
export const CITY_CIRCLE_LAYERS = CITY_TIERS.flatMap((t) => [`cities-dot-${t.id}`, `cities-dot-cap-${t.id}`]);
export const CITY_LABEL_LAYERS = CITY_TIERS.flatMap((t) => [`cities-label-${t.id}`, `cities-label-cap-${t.id}`]);
export const RIGHT_PANEL = 420 + 24;
export const COUNTRIES_FILL = 'countries-fill';
export const HL_SOURCE = 'hl';
export const SNAP_RADIUS = 30;

export const FLAG_SVG = (color: string) =>
  `<svg viewBox="0 0 26 34" width="26" height="34" xmlns="http://www.w3.org/2000/svg">` +
  `<path d="M4 3 C9 0.5 12 5.5 17 3 C20 1.8 22 2.4 24 3 L24 16 C22 15.4 20 14.8 17 16 C12 18.5 9 13.5 4 16 Z" fill="${color}" stroke="rgba(0,0,0,.35)" stroke-width="1" stroke-linejoin="round"/>` +
  `<line x1="4" y1="2" x2="4" y2="33" stroke="#8b95a3" stroke-width="2" stroke-linecap="round"/>` +
  `<circle cx="4" cy="2" r="1.8" fill="#8b95a3"/></svg>`;

export const bus: {
  map: maplibregl.Map | null;
  onDrop: ((t: PlaceTarget) => void) | null;
  rightOpen: boolean;
} = { map: null, onDrop: null, rightOpen: false };

// ---------- toast ----------
export function toast(msg: string) {
  const el = document.createElement('div');
  el.className = 'pe-toast';
  el.textContent = msg;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  window.setTimeout(() => {
    el.classList.remove('show');
    window.setTimeout(() => el.remove(), 300);
  }, 2000);
}

// ---------- highlight ----------
let hlTimer: number | undefined;
export function setHighlight(lon: number, lat: number, ms?: number) {
  const src = bus.map?.getSource(HL_SOURCE) as maplibregl.GeoJSONSource | undefined;
  src?.setData({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [lon, lat] } }],
  });
  window.clearTimeout(hlTimer);
  if (ms) hlTimer = window.setTimeout(clearHighlight, ms);
}
export function clearHighlight() {
  window.clearTimeout(hlTimer);
  (bus.map?.getSource(HL_SOURCE) as maplibregl.GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: [] });
}

// ---------- camera ----------
function sidebarWidth(): number {
  return document.querySelector('.sidebar')?.getBoundingClientRect().width ?? 300;
}

export function fitBoundsPadded(b: [number, number, number, number]) {
  const map = bus.map;
  if (!map) return;
  const sb = sidebarWidth();
  // map.cameraForBounds throws with the globe projection + padding, so compute the camera by hand
  const rect = map.getContainer().getBoundingClientRect();
  const freeW = Math.max(120, rect.width - sb - 40 - (bus.rightOpen ? RIGHT_PANEL : 0) - 60);
  const freeH = Math.max(120, rect.height - 140);
  const lonSpan = Math.max(0.5, b[2] - b[0]);
  const latSpan = Math.max(0.5, b[3] - b[1]);
  const midLat = (b[1] + b[3]) / 2;
  const zx = Math.log2((360 * freeW) / (512 * lonSpan * Math.max(0.2, Math.cos((midLat * Math.PI) / 180))));
  const zy = Math.log2((360 * freeH) / (512 * latSpan));
  const zoom = Math.min(6, Math.max(1.5, Math.min(zx, zy) - 0.2));
  let lon = (b[0] + b[2]) / 2;
  if (lon > 180) lon -= 360;
  map.flyTo({
    center: [lon, midLat],
    zoom,
    padding: { top: 0, bottom: 0, left: sb, right: bus.rightOpen ? RIGHT_PANEL : 0 },
    duration: 1600,
    essential: true,
  });
}

// ---------- drag flag ----------
let cityIndex: Map<number, { lon: number; lat: number; props: CityProps }> | null = null;
void loadCities().then((fc) => {
  cityIndex = new Map();
  for (const f of fc.features) {
    const c = (f.geometry as GeoJSON.Point).coordinates;
    cityIndex.set(f.properties.id, { lon: c[0], lat: c[1], props: f.properties });
  }
});

function findTarget(clientX: number, clientY: number): { target: PlaceTarget | null; overMap: boolean; noCountry: boolean } {
  const map = bus.map;
  if (!map) return { target: null, overMap: false, noCountry: false };
  const el = document.elementFromPoint(clientX, clientY);
  const container = map.getContainer();
  if (!el || !container.contains(el)) return { target: null, overMap: false, noCountry: false };
  const rect = container.getBoundingClientRect();
  const px = clientX - rect.left;
  const py = clientY - rect.top;
  const box: [[number, number], [number, number]] = [[px - SNAP_RADIUS, py - SNAP_RADIUS], [px + SNAP_RADIUS, py + SNAP_RADIUS]];
  const pick = (layers: string[], radius: number, bonus: boolean): number | null => {
    let best: { score: number; id: number } | null = null;
    for (const f of map.queryRenderedFeatures(box, { layers })) {
      const id = f.properties?.id as number;
      const city = cityIndex?.get(id);
      if (!city) continue;
      const p = map.project([city.lon, city.lat]);
      const d = Math.hypot(p.x - px, p.y - py);
      if (d > radius) continue;
      const score = d - (bonus ? 3 * Math.log10(Math.max(city.props.pop, 1)) : 0);
      if (!best || score < best.score) best = { score, id };
    }
    return best ? best.id : null;
  };
  const bestId = pick(CITY_LABEL_LAYERS, SNAP_RADIUS, true) ?? pick(CITY_CIRCLE_LAYERS, 12, false);
  const best = bestId === null ? null : { id: bestId };
  const country = map.queryRenderedFeatures([px, py], { layers: [COUNTRIES_FILL] })[0];
  if (!country) return { target: null, overMap: true, noCountry: true };
  const ll = map.unproject([px, py]);
  return {
    overMap: true, noCountry: false,
    target: { lon: ll.lng, lat: ll.lat, name: 'Новая метка', country: country.properties?.code as string },
  };
}

let dragging = false;

export function startFlagDrag(e: { clientX: number; clientY: number; preventDefault(): void }) {
  if (dragging) return;
  dragging = true;
  e.preventDefault();
  const ghost = document.createElement('div');
  ghost.className = 'pe-ghost';
  ghost.innerHTML = `<div class="pe-ghost-label"></div>${FLAG_SVG('#e5484d')}`;
  const label = ghost.querySelector<HTMLElement>('.pe-ghost-label')!;
  document.body.appendChild(ghost);
  document.body.classList.add('pe-dragging');

  let x = e.clientX, y = e.clientY, raf = 0;
  let last: ReturnType<typeof findTarget> | null = null;

  const update = () => {
    raf = 0;
    ghost.style.transform = `translate(${x - 4}px, ${y - 33}px)`;
    last = findTarget(x, y);
    const t = last.target;
    if (t && t.cityId !== undefined) {
      setHighlight(t.lon, t.lat);
      label.textContent = t.name;
      label.classList.add('show');
    } else {
      clearHighlight();
      label.classList.remove('show');
    }
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };
  update();

  const finish = (drop: boolean) => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey);
    if (raf) cancelAnimationFrame(raf);
    ghost.remove();
    document.body.classList.remove('pe-dragging');
    clearHighlight();
    dragging = false;
    if (!drop) return;
    const r = findTarget(x, y);
    if (!r.overMap) return;
    if (!r.target) { toast('Тут нет страны'); return; }
    bus.onDrop?.(r.target);
  };
  const onMove = (ev: PointerEvent) => { x = ev.clientX; y = ev.clientY; schedule(); };
  const onUp = (ev: PointerEvent) => { x = ev.clientX; y = ev.clientY; finish(true); };
  const onCancel = () => finish(false);
  const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') finish(false); };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKey);
}
