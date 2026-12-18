import type maplibregl from 'maplibre-gl';
import { loadCities, cityName, type CityProps } from './geo';
import { tr } from '../i18n';
import type { CountryCode } from '../types';

/** Shared module-level state between Globe and Sidebar (map instance, flag drag, highlight, toast). */

export interface PlaceTarget {
  lon: number;
  lat: number;
  name: string;
  country: CountryCode;
  cityId?: number;
}

/**
 * City visibility tiers (big -> small). Capitals (cap == 2) get their own top layer.
 * Each tier is a symbol layer (dot icon + name label placed together); layers listed later
 * in the style win collisions, so CITY_LAYERS (top -> bottom priority) is reversed when building.
 */
export const CITY_TIERS = [
  { id: 't0', min: 1_000_000, max: Infinity, zoom: 3.8 },
  { id: 't1', min: 300_000, max: 1_000_000, zoom: 5 },
  { id: 't2', min: 100_000, max: 300_000, zoom: 6.2 },
  { id: 't3', min: 50_000, max: 100_000, zoom: 7.2 },
  { id: 't4', min: 0, max: 50_000, zoom: 8.5 },
] as const;
export const CAPITAL_ZOOM = 3.8;
export const CITY_LAYERS = ['cities-cap', ...CITY_TIERS.map((t) => `cities-${t.id}`)];
export const CITY_ICON = 'city-dot';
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
  // only cities whose dot+label were actually placed (not collision-hidden) are returned by the query
  let best: { score: number; id: number } | null = null;
  const layers = CITY_LAYERS.filter((l) => map.getLayer(l));
  for (const f of layers.length ? map.queryRenderedFeatures(box, { layers }) : []) {
    const id = f.properties?.id as number;
    const city = cityIndex?.get(id);
    if (!city) continue;
    const p = map.project([city.lon, city.lat]);
    const d = Math.hypot(p.x - px, p.y - py);
    if (d > SNAP_RADIUS) continue;
    const score = d - 3 * Math.log10(Math.max(city.props.pop, 1));
    if (!best || score < best.score) best = { score, id };
  }
  const country = map.queryRenderedFeatures([px, py], { layers: [COUNTRIES_FILL] })[0];
  if (!country) return { target: null, overMap: true, noCountry: true };
  if (best) {
    const c = cityIndex!.get(best.id)!;
    return {
      overMap: true, noCountry: false,
      target: { lon: c.lon, lat: c.lat, name: cityName(c.props), country: c.props.country, cityId: best.id },
    };
  }
  const ll = map.unproject([px, py]);
  return {
    overMap: true, noCountry: false,
    target: { lon: ll.lng, lat: ll.lat, name: tr('globe.newPlace'), country: country.properties?.code as string },
  };
}

// ---------- flag drag ----------
const GHOST_W = 30, GHOST_H = 39;
// pole foot inside the ghost box (the point that sits on the cursor / lands on the map)
const FOOT_X = 4.6, FOOT_Y = 38;

const WAVE_A = 'M4 3 C9 0.5 12 5.5 17 3 C20 1.8 22 2.4 24 3 L24 16 C22 15.4 20 14.8 17 16 C12 18.5 9 13.5 4 16 Z';
const WAVE_B = 'M4 3 C9 5.5 12 0.5 17 3 C20 4.2 22 3.6 24 3 L24 16 C22 16.6 20 17.2 17 16 C12 13.5 9 18.5 4 16 Z';
/** Flag with a SMIL-animated cloth (works in WKWebView, unlike CSS `d` animation). */
function waveFlagSvg(color: string, animate: boolean) {
  return `<svg viewBox="0 0 26 34" width="${GHOST_W}" height="${GHOST_H}" xmlns="http://www.w3.org/2000/svg">` +
    `<path d="${WAVE_A}" fill="${color}" stroke="rgba(0,0,0,.35)" stroke-width="1" stroke-linejoin="round">` +
    (animate ? `<animate attributeName="d" dur=".7s" repeatCount="indefinite" values="${WAVE_A};${WAVE_B};${WAVE_A}" calcMode="spline" keySplines=".45 0 .55 1;.45 0 .55 1"/>` : '') +
    `</path><line x1="4" y1="2" x2="4" y2="33" stroke="#8b95a3" stroke-width="2" stroke-linecap="round"/>` +
    `<circle cx="4" cy="2" r="1.8" fill="#8b95a3"/></svg>`;
}
export const GHOST_COLOR = '#e5484d';

/** Remove a node after its animation, with a timeout fallback in case animationend never fires. */
function removeLater(ms: number, ...els: HTMLElement[]) {
  window.setTimeout(() => { for (const el of els) el.remove(); }, ms);
}

/** Plant animation (bounce + ripple) at a client point, then clean up. */
function plantAt(x: number, y: number) {
  const ring = document.createElement('div');
  ring.className = 'pe-ripple';
  ring.style.left = `${x}px`;
  ring.style.top = `${y}px`;
  const flag = document.createElement('div');
  flag.className = 'pe-planted';
  flag.style.transform = `translate(${x - FOOT_X}px, ${y - FOOT_Y}px)`;
  flag.innerHTML = `<div class="pe-planted-in">${waveFlagSvg(GHOST_COLOR, false)}</div>`;
  document.body.append(ring, flag);
  removeLater(650, ring, flag);
}

let dragging = false;
let activeCleanup: (() => void) | null = null;

export function startFlagDrag(
  e: { clientX: number; clientY: number; preventDefault(): void },
  origin?: HTMLElement | null,
) {
  // a stuck/previous drag is torn down instead of blocking (or stacking with) the new one
  if (dragging) activeCleanup?.();
  dragging = true;
  e.preventDefault();
  const ghost = document.createElement('div');
  ghost.className = 'pe-ghost';
  ghost.innerHTML = `<div class="pe-ghost-label"></div><div class="pe-ghost-flag">${waveFlagSvg(GHOST_COLOR, true)}</div>`;
  const label = ghost.querySelector<HTMLElement>('.pe-ghost-label')!;
  const inner = ghost.querySelector<HTMLElement>('.pe-ghost-flag')!;
  document.body.appendChild(ghost);
  document.body.classList.add('pe-dragging');
  origin?.classList.add('lifted');

  let x = e.clientX, y = e.clientY, raf = 0, done = false;
  // the ghost's pole follows the cursor, or "magnetically" stands on the highlighted city dot
  let snap: { x: number; y: number } | null = null;
  const place = () => {
    const px = snap ? snap.x : x, py = snap ? snap.y : y;
    ghost.classList.toggle('snapped', !!snap);
    ghost.style.transform = `translate(${px - FOOT_X}px, ${py - FOOT_Y}px)`;
  };
  place();

  const update = () => {
    raf = 0;
    if (done) return;
    try {
      const t = findTarget(x, y).target;
      snap = null;
      if (t && t.cityId !== undefined && bus.map) {
        const r = bus.map.getContainer().getBoundingClientRect();
        const p = bus.map.project([t.lon, t.lat]);
        snap = { x: r.left + p.x, y: r.top + p.y };
      }
      place();
      if (t && t.cityId !== undefined) {
        setHighlight(t.lon, t.lat);
        label.textContent = t.name;
        label.classList.add('show');
      } else {
        clearHighlight();
        label.classList.remove('show');
      }
    } catch (err) { console.warn('flag drag update', err); }
  };
  const schedule = () => { if (!raf && !done) raf = requestAnimationFrame(update); };
  update();

  const flyBack = () => {
    // return into the origin circle
    const r = origin?.getBoundingClientRect();
    if (!r) { ghost.remove(); origin?.classList.remove('lifted'); return; }
    label.classList.remove('show');
    ghost.classList.add('returning');
    ghost.style.transform = `translate(${r.left + r.width / 2 - FOOT_X}px, ${r.top + r.height / 2 + 4}px)`;
    inner.classList.add('away');
    window.setTimeout(() => { ghost.remove(); origin?.classList.remove('lifted'); }, 300);
  };

  /** Idempotent teardown of everything the drag installed (listeners, body class, highlight, state). */
  const teardown = () => {
    if (done) return;
    done = true;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('lostpointercapture', onCancel);
    window.removeEventListener('blur', onCancel);
    window.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onHidden);
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    document.body.classList.remove('pe-dragging');
    try { clearHighlight(); } catch { /* map may be gone */ }
    dragging = false;
    if (activeCleanup === abort) activeCleanup = null;
  };
  /** Hard abort: no animation, no drop. */
  const abort = () => {
    teardown();
    ghost.remove();
    origin?.classList.remove('lifted');
  };
  activeCleanup = abort;

  const finish = (drop: boolean) => {
    if (done) return;
    let target: PlaceTarget | null = null;
    try {
      teardown();
      const r = drop ? findTarget(x, y) : null;
      if (!r || !r.overMap) { flyBack(); return; }
      if (!r.target) { toast(tr('globe.noCountry')); flyBack(); return; }
      target = r.target;
      // plant at the snapped city (or the drop point)
      let px = x, py = y;
      const map = bus.map;
      if (map && target.cityId !== undefined) {
        const rect = map.getContainer().getBoundingClientRect();
        const p = map.project([target.lon, target.lat]);
        px = rect.left + p.x; py = rect.top + p.y;
      }
      ghost.remove();
      origin?.classList.remove('lifted');
      plantAt(px, py);
    } catch (err) {
      console.error('flag drag finish', err);
      ghost.remove();
      origin?.classList.remove('lifted');
    } finally {
      // safety net: whatever happened above, nothing of the drag may stay behind except a pending flyBack
      document.body.classList.remove('pe-dragging');
      dragging = false;
    }
    if (target) {
      try { bus.onDrop?.(target); } catch (err) { console.error('flag drop', err); }
    }
  };
  const onMove = (ev: PointerEvent) => { x = ev.clientX; y = ev.clientY; schedule(); };
  const onUp = (ev: PointerEvent) => { x = ev.clientX; y = ev.clientY; finish(true); };
  const onCancel = () => finish(false);
  const onHidden = () => { if (document.hidden) finish(false); };
  const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') finish(false); };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('lostpointercapture', onCancel);
  window.addEventListener('blur', onCancel);
  window.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', onHidden);
}
