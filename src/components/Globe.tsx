import { useEffect, useRef, useState } from 'react';
import maplibregl, { type StyleSpecification } from 'maplibre-gl';
import { countryColor, useLibrary } from '../state/library';
import { useUi } from '../state/ui';
import { getStore } from '../store';
import { usePlaceAt } from '../lib/placement';
import {
  bus, CITY_TIERS, CITY_LAYERS, CITY_ICON, CAPITAL_ZOOM, RIGHT_PANEL, COUNTRIES_FILL, FLAG_SVG, HL_SOURCE, clearHighlight,
} from '../lib/globe-bus';
import { useI18n } from '../i18n';
import { loadCountries, loadCities, placeDisplayName } from '../lib/geo';
import type { Lang, Library } from '../types';
import './globe.css';

type Theme = 'dark' | 'light';
/** The flag's pole stands at x=4 of the 26px-wide marker: shift the bottom-center anchor so the pole foot sits on the point. */
const MARKER_POLE_OFFSET: [number, number] = [13 - 4, 0];
const PAL = {
  light: {
    water: '#cfe0f1', land: '#ffffff', border: '#b3bdca', borderZ: '#98a4b4',
    clabel: '#58637a', chalo: 'rgba(255,255,255,0.85)',
    dot: '#4b5563', capdot: '#1f2937', dotHalo: '#ffffff',
    label: '#2b3544', caplabel: '#111827', halo: 'rgba(255,255,255,0.92)',
  },
  dark: {
    water: '#0f1b2a', land: '#222a35', border: '#3a4553', borderZ: '#556173',
    clabel: '#aeb8c6', chalo: 'rgba(14,20,28,0.8)',
    dot: '#c7cfdb', capdot: '#ffffff', dotHalo: '#0b1119',
    label: '#d3dae4', caplabel: '#f3f6fa', halo: 'rgba(11,17,25,0.8)',
  },
};
const currentTheme = (): Theme => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

/** Name expression: English when available, else the local (Russian) name. */
const nameExpr = (lang: Lang): any =>
  lang === 'ru'
    ? ['to-string', ['get', 'name']]
    : ['case', ['all', ['has', 'name_en'], ['!=', ['get', 'name_en'], '']], ['to-string', ['get', 'name_en']], ['to-string', ['get', 'name']]];

/** Soft round SDF dot so icon-color / icon-halo follow the theme. */
function makeDotImage(): { width: number; height: number; data: Uint8Array } {
  const size = 40, r = 10, radius = 8, cutoff = 0.25, c = size / 2;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c) - r; // signed distance (outside > 0)
      const a = Math.max(0, Math.min(255, Math.round(255 * (1 - (d / radius + cutoff)))));
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = a;
    }
  }
  return { width: size, height: size, data };
}

function buildStyle(lang: Lang): StyleSpecification {
  const C = PAL[currentTheme()];
  const layers: any[] = [
    { id: 'bg', type: 'background', paint: { 'background-color': C.water } },
    { id: COUNTRIES_FILL, type: 'fill', source: 'countries', paint: { 'fill-color': C.land, 'fill-opacity': 1 } },
    {
      id: 'countries-border', type: 'line', source: 'borders',
      layout: { 'line-join': 'round' },
      paint: {
        'line-color': ['interpolate', ['linear'], ['zoom'], 3, C.border, 6, C.borderZ],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.6, 5, 1.0, 8, 1.4],
      },
    },
    {
      id: 'countries-visited-border', type: 'line', source: 'borders', filter: ['in', ['get', 'code'], ['literal', []]],
      layout: { 'line-join': 'round' },
      paint: {
        'line-color': C.border, 'line-opacity': 0.8,
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.9, 5, 1.6, 8, 2.2],
      },
    },
  ];
  // one label per country (country-labels.geojson), revealed by bucketed min_zoom.
  // Placed below the city layers: MapLibre places symbols from the top layer down, so cities win collisions.
  const LB = [1.7, 2.5, 3];
  LB.forEach((low, i) => {
    layers.push({
      id: `country-labels-${i}`, type: 'symbol', source: 'country-labels', minzoom: low, maxzoom: 4.2,
      filter: ['all', ['>=', ['get', 'min_zoom'], low], ['<', ['get', 'min_zoom'], LB[i + 1] ?? 4]],
      layout: {
        'text-field': nameExpr(lang),
        'text-font': ['Noto Sans Medium'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 2, 10, 5, 15],
        'text-letter-spacing': 0.08,
        'text-max-width': 7,
        'text-allow-overlap': false,
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: {
        'text-color': C.clabel, 'text-halo-color': C.chalo, 'text-halo-width': 1,
        'text-opacity': ['interpolate', ['linear'], ['zoom'], low, 0, low + 0.5, 1, 3.6, 1, 4.2, 0],
      },
    });
  });
  // Cities: one symbol layer per tier, dot icon + name placed together or not at all.
  // Later layers are placed first (win collisions): smallest tier at the bottom, capitals on top.
  const cityLayer = (id: string, filter: any, zoom: number, cap: boolean) => ({
    id, type: 'symbol', source: 'cities', minzoom: zoom, filter,
    layout: {
      'icon-image': CITY_ICON,
      'icon-size': ['interpolate', ['linear'], ['zoom'], 3.8, cap ? 0.5 : 0.4, 9, cap ? 0.62 : 0.52],
      'icon-allow-overlap': false, 'icon-optional': false, 'icon-padding': 2,
      'text-field': nameExpr(lang),
      'text-font': [cap ? 'Noto Sans Medium' : 'Noto Sans Regular'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 3.8, 10.5, 9, 13],
      'text-anchor': 'left',
      'text-offset': [0.75, 0],
      'text-max-width': 9,
      'text-allow-overlap': false, 'text-optional': false, 'text-padding': 4,
      'symbol-sort-key': ['*', -1, ['get', 'pop']],
    },
    paint: {
      'icon-color': cap ? C.capdot : C.dot, 'icon-halo-color': C.dotHalo, 'icon-halo-width': 1.2,
      'icon-opacity': ['interpolate', ['linear'], ['zoom'], zoom, 0, zoom + 0.4, 1],
      'text-color': cap ? C.caplabel : C.label, 'text-halo-color': C.halo, 'text-halo-width': 1.2,
      'text-opacity': ['interpolate', ['linear'], ['zoom'], zoom, 0, zoom + 0.4, 1],
    },
  });
  const isCap = ['==', ['get', 'cap'], 2];
  for (const t of [...CITY_TIERS].reverse()) {
    layers.push(cityLayer(`cities-${t.id}`, ['all', ['!', isCap], ['>=', ['get', 'pop'], t.min], ['<', ['get', 'pop'], t.max === Infinity ? 1e12 : t.max]], t.zoom, false));
  }
  layers.push(cityLayer('cities-cap', isCap, CAPITAL_ZOOM, true));
  layers.push({
    id: 'hl-ring', type: 'circle', source: HL_SOURCE,
    paint: {
      'circle-radius': 13, 'circle-color': 'rgba(59,130,196,0.18)',
      'circle-stroke-color': '#3b82c4', 'circle-stroke-width': 2.5, 'circle-pitch-alignment': 'map',
    },
  });
  return {
    version: 8,
    projection: { type: 'globe' },
    glyphs: '/glyphs/{fontstack}/{range}.pbf',
    sources: {
      countries: { type: 'geojson', data: '/data/countries.geojson', promoteId: 'code' },
      borders: { type: 'geojson', data: '/data/country-borders.geojson' },
      cities: { type: 'geojson', data: '/data/cities.geojson' },
      'country-labels': { type: 'geojson', data: '/data/country-labels.geojson' },
      [HL_SOURCE]: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    layers,
  } as StyleSpecification;
}

/** Constant camera padding: only the sidebar. The place card / gallery never changes it (it uses flight `offset` instead). */
function sidebarPadding() {
  const sb = document.querySelector('.sidebar')?.getBoundingClientRect().width ?? 300;
  return { left: sb, top: 0, bottom: 0, right: 0 };
}
/** Offset that centers a flight target in the area left of the right panel. */
const CARD_OFFSET: [number, number] = [-RIGHT_PANEL / 2, 0];

const hex = (h: string): [number, number, number] => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
/** Mix `color` over `base` with alpha `a` (opaque result, so water never shows through the land). */
function mix(color: string, base: string, a: number): string {
  const c = hex(color), b = hex(base);
  return '#' + c.map((v, i) => Math.round(v * a + b[i] * (1 - a)).toString(16).padStart(2, '0')).join('');
}

/** Visited fills: muted toward land at label zooms (dark theme) so labels stay readable; full-ish at globe zoom. */
function fillExpression(lib: Library, theme: Theme): any {
  const land = PAL[theme].land;
  const codes: string[] = [];
  for (const p of lib.places) if (!codes.includes(p.country)) codes.push(p.country);
  if (!codes.length) return land;
  const [aFar, aNear] = theme === 'dark' ? [0.85, 0.38] : [0.9, 0.85];
  const build = (a: number) => {
    const out: any[] = ['match', ['get', 'code']];
    for (const c of codes) out.push(c, mix(countryColor(lib, c), land, a));
    out.push(land);
    return out;
  };
  return ['interpolate', ['linear'], ['zoom'], 3, build(aFar), 5, build(aNear)];
}

function visitedBorder(lib: Library): { codes: string[]; color: any } {
  const codes: string[] = [];
  for (const p of lib.places) if (!codes.includes(p.country)) codes.push(p.country);
  // a `match` with zero cases is an invalid expression (setPaintProperty would reject it and keep the stale colors)
  if (!codes.length) return { codes, color: 'rgba(0,0,0,0)' };
  const color: any[] = ['match', ['get', 'code']];
  for (const c of codes) color.push(c, countryColor(lib, c));
  color.push('rgba(0,0,0,0)');
  return { codes, color };
}

interface MarkerRec {
  marker: maplibregl.Marker;
  el: HTMLElement;
  thumbKey: string | null;
  color: string;
  name: string;
}

export default function Globe() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markers = useRef(new Map<string, MarkerRec>());
  const pendingPadding = useRef(false);
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  /** the map instance whose style has finished loading (guards effects against stale state, e.g. after HMR) */
  const loadedMap = useRef<maplibregl.Map | null>(null);
  const { lib } = useLibrary();
  const { selectedPlaceId, galleryCountry, selectPlace, registerFlyTo } = useUi();
  const placeAt = usePlaceAt();
  const { lang } = useI18n();
  const langRef = useRef(lang);
  langRef.current = lang;
  const theme: Theme = lib.settings.theme ?? 'dark';

  const libRef = useRef(lib);
  libRef.current = lib;
  const uiRef = useRef({ selectPlace });
  uiRef.current = { selectPlace };
  const placeAtRef = useRef(placeAt);
  placeAtRef.current = placeAt;

  // map lifecycle
  useEffect(() => {
    const container = containerRef.current!;
    const sb = document.querySelector('.sidebar')?.getBoundingClientRect().width ?? 300;
    const map = new maplibregl.Map({
      container,
      style: buildStyle(langRef.current),
      center: [15, 48],
      zoom: 1.8,
      minZoom: 1,
      maxZoom: 14,
      attributionControl: false,
      dragRotate: true,
      pitchWithRotate: true,
      renderWorldCopies: false,
      canvasContextAttributes: { antialias: true },
    });
    map.setPadding({ left: sb, top: 0, right: 0, bottom: 0 });
    // safety net: a throwing render task must not leave the TaskQueue stuck in "already running" forever
    const q = (map as unknown as { _renderTaskQueue?: { run: (t?: number) => void; _currentlyRunning: unknown; _cleared: boolean } })._renderTaskQueue;
    if (q) {
      const run = q.run.bind(q);
      q.run = (t?: number) => {
        try { run(t); } catch (err) {
          q._currentlyRunning = false;
          q._cleared = false;
          console.warn('map render task failed', err);
          try { map.stop(); } catch { /* ignore */ }
          map.triggerRepaint();
        }
      };
    }
    mapRef.current = map;
    bus.map = map;
    if (import.meta.env.DEV) (window as unknown as { __map: unknown }).__map = map;
    bus.onDrop = (t) => placeAtRef.current(t);
    // SDF dot for city symbols (added lazily so it exists before the first symbol placement)
    map.on('styleimagemissing', (e) => {
      if (e.id === CITY_ICON && !map.hasImage(CITY_ICON)) map.addImage(CITY_ICON, makeDotImage(), { pixelRatio: 2, sdf: true });
    });
    // atmosphere halo: a CSS radial glow kept aligned with the globe disc (MapLibre's own sky ignores camera padding)
    const halo = document.createElement('div');
    halo.className = 'globe-halo';
    container.prepend(halo);
    // Globe limb = points 89.5° (great-circle) away from the view center in 4 directions; they are always on
    // the visible side, unlike antipodal/polar points, which project to bogus spots when zoomed in or at the equator.
    const DEG = Math.PI / 180;
    const LIMB = 89.5 * DEG;
    const limbPoint = (lat: number, lng: number, bearing: number): [number, number] => {
      const φ1 = lat * DEG, λ1 = lng * DEG, θ = bearing * DEG;
      const φ2 = Math.asin(Math.sin(φ1) * Math.cos(LIMB) + Math.cos(φ1) * Math.sin(LIMB) * Math.cos(θ));
      const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(LIMB) * Math.cos(φ1), Math.cos(LIMB) - Math.sin(φ1) * Math.sin(φ2));
      return [((λ2 / DEG + 540) % 360) - 180, Math.max(-90, Math.min(90, φ2 / DEG))];
    };
    const syncHalo = () => {
      try {
        const z = map.getZoom();
        if (z > 4.5) { halo.style.display = 'none'; return; }
        const c = map.getCenter();
        const [n, e, s, w] = [0, 90, 180, 270].map((b) => map.project(limbPoint(c.lat, c.lng, b)));
        const r = (Math.hypot(n.x - s.x, n.y - s.y) + Math.hypot(e.x - w.x, e.y - w.y)) / 4;
        const cx = (n.x + s.x) / 2, cy = (n.y + s.y) / 2;
        if (!Number.isFinite(r) || r < 20 || r > 1500) { halo.style.display = 'none'; return; }
        const size = r * 3;
        halo.style.display = 'block';
        halo.style.width = halo.style.height = `${size}px`;
        halo.style.transform = `translate(${cx - size / 2}px, ${cy - size / 2}px)`;
        halo.style.opacity = String(Math.min(1, Math.max(0, 4.5 - z)));
      } catch {
        halo.style.display = 'none';
      }
    };
    map.on('render', syncHalo); // syncHalo has its own try/catch
    map.on('load', () => { loadedMap.current = map; setLoaded(true); });
    // a sidebar resize that arrived mid-move is applied (instantly, no animation) once the camera stops
    map.on('moveend', () => {
      if (!pendingPadding.current) return;
      pendingPadding.current = false;
      try { map.setPadding(sidebarPadding()); } catch (err) { console.warn('setPadding', err); }
    });
    map.on('error', (e) => console.warn('map error', e.error?.message ?? e));
    registerFlyTo((lon, lat, zoom) => {
      // calls without an explicit zoom are "open this place" flights: the card opens alongside
      map.flyTo({
        offset: zoom === undefined || bus.rightOpen ? CARD_OFFSET : [0, 0],
        center: [lon, lat],
        zoom: zoom ?? Math.max(map.getZoom(), 6),
        essential: true,
        duration: 1600,
      });
    });
    setReady(true);
    return () => {
      registerFlyTo(null);
      for (const m of markers.current.values()) m.marker.remove();
      markers.current.clear();
      clearHighlight();
      halo.remove();
      bus.map = null;
      bus.onDrop = null;
      mapRef.current = null;
      setReady(false);
      loadedMap.current = null;
      setLoaded(false);
      map.remove();
    };
  }, [registerFlyTo]);

  // keep the right-panel flag for flights (the panel never moves the camera by itself)
  const rightOpen = !!(selectedPlaceId || galleryCountry);
  useEffect(() => { bus.rightOpen = rightOpen; }, [rightOpen]);

  // react to sidebar width changes (setPadding only, deferred while the camera is moving)
  useEffect(() => {
    const sbEl = document.querySelector('.sidebar');
    const map = mapRef.current;
    if (!sbEl || !map || !ready) return;
    const ro = new ResizeObserver(() => {
      if (map.isMoving()) { pendingPadding.current = true; return; }
      const want = sidebarPadding();
      if (map.getPadding().left !== want.left) map.setPadding(want);
    });
    ro.observe(sbEl);
    return () => ro.disconnect();
  }, [ready]);

  // country fills
  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadedMap.current !== map) return;
    const vb = visitedBorder(lib);
    // each step isolated so one failure can never leave the others stale
    const attempt = (fn: () => void) => { try { fn(); } catch (err) { console.warn('country paint', err); } };
    attempt(() => map.setPaintProperty(COUNTRIES_FILL, 'fill-color', fillExpression(lib, theme)));
    attempt(() => map.setFilter('countries-visited-border', ['in', ['get', 'code'], ['literal', vb.codes]]));
    attempt(() => map.setPaintProperty('countries-visited-border', 'line-color', vb.color));
  }, [loaded, theme, lib.places, lib.countries]);

  // theme-dependent paint (live, no style rebuild)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadedMap.current !== map) return;
    const C = PAL[theme];
    map.setPaintProperty('bg', 'background-color', C.water);
    map.setPaintProperty(COUNTRIES_FILL, 'fill-opacity', 1);
    map.setPaintProperty('countries-border', 'line-color', ['interpolate', ['linear'], ['zoom'], 3, C.border, 6, C.borderZ]);
    for (const l of map.getStyle().layers) {
      const id = l.id;
      if (id.startsWith('country-labels')) { map.setPaintProperty(id, 'text-color', C.clabel); map.setPaintProperty(id, 'text-halo-color', C.chalo); }
      else if (CITY_LAYERS.includes(id)) {
        const cap = id === 'cities-cap';
        map.setPaintProperty(id, 'icon-color', cap ? C.capdot : C.dot);
        map.setPaintProperty(id, 'icon-halo-color', C.dotHalo);
        map.setPaintProperty(id, 'text-color', cap ? C.caplabel : C.label);
        map.setPaintProperty(id, 'text-halo-color', C.halo);
      }
    }
  }, [loaded, theme]);

  // map label language (live, no map re-creation)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadedMap.current !== map) return;
    for (const l of map.getStyle().layers) {
      if (l.id.startsWith('country-labels') || CITY_LAYERS.includes(l.id)) map.setLayoutProperty(l.id, 'text-field', nameExpr(lang));
    }
  }, [loaded, lang]);

  // warm country/city names (so names render in Sidebar, markers etc.)
  const [namesReady, setNamesReady] = useState(false);
  useEffect(() => { void Promise.all([loadCountries(), loadCities()]).then(() => setNamesReady(true)); }, []);

  // markers sync
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const store = getStore();
    const live = new Set<string>();
    for (const place of lib.places) {
      live.add(place.id);
      try {
      const color = countryColor(lib, place.country);
      const shown = placeDisplayName(place, lang);
      const first = lib.photos
        .filter((p) => p.placeId === place.id)
        .sort((a, b) => Date.parse(a.takenAt ?? a.addedAt) - Date.parse(b.takenAt ?? b.addedAt))[0];
      const thumbKey = first?.thumb ?? null;
      let rec = markers.current.get(place.id);
      if (!rec) {
        const el = document.createElement('div');
        el.className = 'pe-marker';
        el.innerHTML = `<div class="pe-marker-inner"><div class="pe-marker-flag"></div><div class="pe-marker-thumb"></div><div class="pe-marker-pill"></div></div>`;
        const id = place.id;
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const pl = libRef.current.places.find((p) => p.id === id);
          uiRef.current.selectPlace(id);
          if (pl) {
            const m = mapRef.current;
            m?.flyTo({ offset: CARD_OFFSET, center: [pl.lon, pl.lat], zoom: Math.max(m.getZoom(), 6), essential: true, duration: 1600 });
          }
        });
        const marker = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: MARKER_POLE_OFFSET, opacityWhenCovered: 0 }).setLngLat([place.lon, place.lat]).addTo(map);
        rec = { marker, el, thumbKey: null, color: '', name: '' };
        markers.current.set(place.id, rec);
      }
      rec.marker.setLngLat([place.lon, place.lat]);
      if (rec.color !== color) {
        rec.color = color;
        rec.el.querySelector('.pe-marker-flag')!.innerHTML = FLAG_SVG(color);
        rec.el.style.setProperty('--pin-color', color);
      }
      if (rec.name !== shown) {
        rec.name = shown;
        rec.el.querySelector('.pe-marker-pill')!.textContent = shown;
      }
      if (rec.thumbKey !== thumbKey) {
        rec.thumbKey = thumbKey;
        const thumbEl = rec.el.querySelector<HTMLElement>('.pe-marker-thumb')!;
        // A pin without photos is a flag; once it has photos it becomes a round preview of the first one.
        const r = rec;
        const setPhotoMode = (on: boolean) => {
          r.el.classList.toggle('has-photo', on);
          r.marker.setOffset(on ? [0, 0] : MARKER_POLE_OFFSET);
        };
        if (!thumbKey) {
          thumbEl.style.backgroundImage = '';
          setPhotoMode(false);
        } else {
          store.photoUrl(thumbKey).then((url) => {
            if (r.thumbKey !== thumbKey) return;
            thumbEl.style.backgroundImage = `url("${url}")`;
            setPhotoMode(true);
          }).catch(() => { /* ignore */ });
        }
      }
      } catch (err) { console.warn('marker sync', err); }
    }
    for (const [id, rec] of markers.current) {
      if (!live.has(id)) { rec.marker.remove(); markers.current.delete(id); }
    }
  }, [ready, lib.places, lib.photos, lib.countries, lang, namesReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // selected highlight
  useEffect(() => {
    for (const [id, rec] of markers.current) {
      rec.el.classList.toggle('selected', id === selectedPlaceId);
      rec.marker.getElement().style.zIndex = id === selectedPlaceId ? '5' : '';
    }
  }, [selectedPlaceId, lib.places, ready]);

  return <div ref={containerRef} className="globe" />;
}
