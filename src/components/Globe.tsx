import { useEffect, useRef, useState } from 'react';
import maplibregl, { type StyleSpecification } from 'maplibre-gl';
import { countryColor, useLibrary } from '../state/library';
import { useUi } from '../state/ui';
import { getStore } from '../store';
import { loadCountries } from '../lib/geo';
import { usePlaceAt } from '../lib/placement';
import {
  bus, CITY_TIERS, RIGHT_PANEL, COUNTRIES_FILL, FLAG_SVG, HL_SOURCE, clearHighlight,
} from '../lib/globe-bus';
import type { Library } from '../types';
import './globe.css';

type Theme = 'dark' | 'light';
const PAL = {
  light: { sphere: '#ffffff', border: '#a9b3c1', borderZ: '#a9b3c1', clabel: '#9aa4b2', chalo: 'rgba(255,255,255,0.8)', dot: '#4b5563', capdot: '#1f2937', stroke: '#ffffff', label: '#374151', caplabel: '#1f2937', halo: '#ffffff', fillOpacity: 1 },
  dark: { sphere: '#1a2029', border: '#46505e', borderZ: '#566173', clabel: '#a7b1bf', chalo: 'rgba(26,32,41,0.8)', dot: '#c3cad4', capdot: '#e6eaf0', stroke: '#1a2029', label: '#d5dbe3', caplabel: '#eef1f5', halo: '#1a2029', fillOpacity: 0.9 },
};
const currentTheme = (): Theme => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

function buildStyle(): StyleSpecification {
  const C = PAL[currentTheme()];
  const layers: any[] = [
    { id: 'bg', type: 'background', paint: { 'background-color': C.sphere } },
    { id: COUNTRIES_FILL, type: 'fill', source: 'countries', paint: { 'fill-color': C.sphere, 'fill-opacity': 1 } },
    {
      id: 'countries-border', type: 'line', source: 'countries',
      layout: { 'line-join': 'round' },
      paint: { 'line-color': C.border, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.6, 5, 1.0, 8, 1.4] },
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
        'text-field': ['get', 'name'],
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
  const tierFilter =(t: (typeof CITY_TIERS)[number], cap: boolean) => [
    'all',
    ['>=', ['get', 'pop'], t.min],
    ['<', ['get', 'pop'], t.max === Infinity ? 1e12 : t.max],
    cap ? ['==', ['get', 'cap'], 2] : ['!=', ['get', 'cap'], 2],
  ];
  const minz = (t: (typeof CITY_TIERS)[number], cap: boolean) => (cap ? CITY_TIERS[0].zoom : t.zoom);
  const fade = ['interpolate', ['linear'], ['zoom'], 3.8, 0, 4.3, 1];
  for (const cap of [true, false]) {
    for (const t of CITY_TIERS) {
      layers.push({
        id: cap ? `cities-dot-cap-${t.id}` : `cities-dot-${t.id}`, type: 'circle', source: 'cities', minzoom: minz(t, cap),
        filter: tierFilter(t, cap),
        paint: {
          'circle-color': cap ? C.capdot : C.dot,
          'circle-opacity': fade, 'circle-stroke-opacity': fade,
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 2.5, cap ? 2.5 : 2, 6, cap ? 3.5 : 3, 9, 4.5],
          'circle-stroke-color': C.stroke, 'circle-stroke-width': 1,
        },
      });
    }
  }
  // top layers win collisions: smallest tiers at the bottom, capitals last (top)
  for (const cap of [false, true]) {
    for (const t of [...CITY_TIERS].reverse()) {
      layers.push({
        id: cap ? `cities-label-cap-${t.id}` : `cities-label-${t.id}`, type: 'symbol', source: 'cities', minzoom: minz(t, cap),
        filter: tierFilter(t, cap),
        layout: {
          'text-field': ['get', 'name'],
          'text-font': [cap ? 'Noto Sans Medium' : 'Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 2.5, 10, 8, 13],
          'text-anchor': 'left',
          'text-offset': [0.6, 0],
          'text-optional': true,
          'text-padding': 3,
          'symbol-sort-key': ['*', -1, ['get', 'pop']],
        },
        paint: { 'text-color': cap ? C.caplabel : C.label, 'text-halo-color': C.halo, 'text-halo-width': 1.4, 'text-opacity': fade, 'text-halo-color-transition': { duration: 0 } },
      });
    }
  }
  layers.push(
    {
      id: 'hl-ring', type: 'circle', source: HL_SOURCE,
      paint: {
        'circle-radius': 13, 'circle-color': 'rgba(59,130,196,0.18)',
        'circle-stroke-color': '#3b82c4', 'circle-stroke-width': 2.5, 'circle-pitch-alignment': 'map',
      },
    },
  );
  return {
    version: 8,
    projection: { type: 'globe' },
    glyphs: '/glyphs/{fontstack}/{range}.pbf',
    sources: {
      countries: { type: 'geojson', data: '/data/countries.geojson', promoteId: 'code' },
      cities: { type: 'geojson', data: '/data/cities.geojson' },
      'country-labels': { type: 'geojson', data: '/data/country-labels.geojson' },
      [HL_SOURCE]: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    layers,
  } as StyleSpecification;
}

function desiredPadding(right: boolean) {
  const sb = document.querySelector('.sidebar')?.getBoundingClientRect().width ?? 300;
  return { left: sb, top: 0, bottom: 0, right: right ? RIGHT_PANEL : 0 };
}

function fillExpression(lib: Library, theme: Theme): any {
  const seen = new Set<string>();
  const out: any[] = ['match', ['get', 'code']];
  for (const p of lib.places) {
    if (seen.has(p.country)) continue;
    seen.add(p.country);
    out.push(p.country, countryColor(lib, p.country));
  }
  if (!seen.size) return PAL[theme].sphere;
  out.push(PAL[theme].sphere);
  return out;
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
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const { lib } = useLibrary();
  const { selectedPlaceId, galleryCountry, selectPlace, registerFlyTo } = useUi();
  const placeAt = usePlaceAt();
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
      style: buildStyle(),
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
    mapRef.current = map;
    bus.map = map;
    if (import.meta.env.DEV) (window as unknown as { __map: unknown }).__map = map;
    bus.onDrop = (t) => placeAtRef.current(t);
    map.on('load', () => setLoaded(true));
    // after any camera move, settle padding to match the current UI state
    map.on('moveend', () => {
      const want = desiredPadding(bus.rightOpen);
      const cur = map.getPadding();
      if (cur.left !== want.left || cur.right !== want.right) map.easeTo({ padding: want, duration: 500 });
    });
    map.on('error', (e) => console.warn('map error', e.error?.message ?? e));
    registerFlyTo((lon, lat, zoom) => {
      // calls without an explicit zoom are "open this place" flights: the card opens alongside
      map.flyTo({
        padding: desiredPadding(zoom === undefined || bus.rightOpen),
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
      bus.map = null;
      bus.onDrop = null;
      mapRef.current = null;
      setReady(false);
      setLoaded(false);
      map.remove();
    };
  }, [registerFlyTo]);

  // keep map padding in sync with the sidebar width and the right panel
  const rightOpen = !!(selectedPlaceId || galleryCountry);
  const rightOpenRef = useRef(rightOpen);
  useEffect(() => {
    bus.rightOpen = rightOpen;
    const map = mapRef.current;
    if (!map || !ready) return;
    const first = rightOpenRef.current === rightOpen;
    rightOpenRef.current = rightOpen;
    const sbEl = document.querySelector('.sidebar');
    const pad = () => desiredPadding(rightOpen);
    if (first) map.setPadding(pad());
    else if (!map.isMoving()) map.easeTo({ padding: pad(), duration: 600 });
  }, [ready, rightOpen]);

  // react to sidebar width changes (never interrupts a camera move)
  useEffect(() => {
    const sbEl = document.querySelector('.sidebar');
    const map = mapRef.current;
    if (!sbEl || !map || !ready) return;
    const ro = new ResizeObserver(() => {
      if (map.isMoving()) return;
      const want = desiredPadding(bus.rightOpen);
      if (map.getPadding().left !== want.left) map.setPadding(want);
    });
    ro.observe(sbEl);
    return () => ro.disconnect();
  }, [ready]);

  // country fills
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    map.setPaintProperty(COUNTRIES_FILL, 'fill-color', fillExpression(lib, theme));
  }, [loaded, theme, lib.places, lib.countries, lib.settings.defaultColor]);

  // theme-dependent paint (live, no style rebuild)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    const C = PAL[theme];
    map.setPaintProperty('bg', 'background-color', C.sphere);
    map.setPaintProperty(COUNTRIES_FILL, 'fill-opacity', C.fillOpacity);
    map.setPaintProperty('countries-border', 'line-color', ['interpolate', ['linear'], ['zoom'], 3, C.border, 6, C.borderZ]);
    for (const l of map.getStyle().layers) {
      const id = l.id;
      if (id.startsWith('country-labels')) { map.setPaintProperty(id, 'text-color', C.clabel); map.setPaintProperty(id, 'text-halo-color', C.chalo); }
      else if (id.startsWith('cities-dot')) { map.setPaintProperty(id, 'circle-color', id.includes('cap') ? C.capdot : C.dot); map.setPaintProperty(id, 'circle-stroke-color', C.stroke); }
      else if (id.startsWith('cities-label')) { map.setPaintProperty(id, 'text-color', id.includes('cap') ? C.caplabel : C.label); map.setPaintProperty(id, 'text-halo-color', C.halo); }
    }
  }, [loaded, theme]); // eslint-disable-line react-hooks/exhaustive-deps

  // warm country names (so names render in Sidebar etc.)
  useEffect(() => { void loadCountries(); }, []);

  // markers sync
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const store = getStore();
    const live = new Set<string>();
    for (const place of lib.places) {
      live.add(place.id);
      const color = countryColor(lib, place.country);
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
            m?.flyTo({ padding: desiredPadding(true), center: [pl.lon, pl.lat], zoom: Math.max(m.getZoom(), 6), essential: true, duration: 1600 });
          }
        });
        const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([place.lon, place.lat]).addTo(map);
        rec = { marker, el, thumbKey: null, color: '', name: '' };
        markers.current.set(place.id, rec);
      }
      rec.marker.setLngLat([place.lon, place.lat]);
      if (rec.color !== color) {
        rec.color = color;
        rec.el.querySelector('.pe-marker-flag')!.innerHTML = FLAG_SVG(color);
      }
      if (rec.name !== place.name) {
        rec.name = place.name;
        rec.el.querySelector('.pe-marker-pill')!.textContent = place.name;
      }
      if (rec.thumbKey !== thumbKey) {
        rec.thumbKey = thumbKey;
        const thumbEl = rec.el.querySelector<HTMLElement>('.pe-marker-thumb')!;
        if (!thumbKey) {
          thumbEl.style.display = 'none';
          thumbEl.style.backgroundImage = '';
        } else {
          const r = rec;
          store.photoUrl(thumbKey).then((url) => {
            if (r.thumbKey !== thumbKey) return;
            thumbEl.style.backgroundImage = `url("${url}")`;
            thumbEl.style.display = 'block';
          }).catch(() => { /* ignore */ });
        }
      }
    }
    for (const [id, rec] of markers.current) {
      if (!live.has(id)) { rec.marker.remove(); markers.current.delete(id); }
    }
  }, [ready, lib.places, lib.photos, lib.countries, lib.settings.defaultColor]); // eslint-disable-line react-hooks/exhaustive-deps

  // selected highlight
  useEffect(() => {
    for (const [id, rec] of markers.current) {
      rec.el.classList.toggle('selected', id === selectedPlaceId);
      rec.marker.getElement().style.zIndex = id === selectedPlaceId ? '5' : '';
    }
  }, [selectedPlaceId, lib.places, ready]);

  return <div ref={containerRef} className="globe" />;
}
