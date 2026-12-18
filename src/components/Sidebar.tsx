import { useEffect, useMemo, useState } from 'react';
import { countryColor, useLibrary, visitedCountries } from '../state/library';
import { useUi } from '../state/ui';
import { countryName, loadCities, loadCountries, type CitiesFC } from '../lib/geo';
import { usePlaceAt } from '../lib/placement';
import { fitBoundsPadded, setHighlight, startFlagDrag, FLAG_SVG } from '../lib/globe-bus';
import { countryBBox, plural } from '../lib/sidebar-geo';
import { DEFAULT_COLOR } from '../types';
import './sidebar.css';

interface Hit { id: number; name: string; country: string; lon: number; lat: number; pop: number }

function searchCities(fc: CitiesFC, q: string): Hit[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const exact: Hit[] = [], starts: Hit[] = [], contains: Hit[] = [];
  const cap = new Map<number, number>();
  for (const f of fc.features) {
    const p = f.properties;
    const a = p.name.toLowerCase(), b = (p.name_en ?? '').toLowerCase();
    if (!a.includes(s) && !b.includes(s)) continue;
    const c = (f.geometry as GeoJSON.Point).coordinates;
    const hit = { id: p.id, name: p.name, country: p.country, lon: c[0], lat: c[1], pop: p.pop };
    cap.set(p.id, p.cap ?? 0);
    if (a === s || b === s) exact.push(hit);
    else if (a.startsWith(s) || b.startsWith(s)) starts.push(hit);
    else if (contains.length < 8) contains.push(hit);
  }
  const rank = (x: Hit, y: Hit) => (cap.get(y.id)! - cap.get(x.id)!) || y.pop - x.pop;
  exact.sort(rank);
  starts.sort(rank);
  return [...exact, ...starts, ...contains].slice(0, 8);
}

export default function Sidebar() {
  const { lib, setCountryColor, setDefaultColor, setTheme } = useLibrary();
  const theme = lib.settings.theme ?? 'dark';
  const { selectPlace, flyTo, openCountryGallery } = useUi();
  const placeAt = usePlaceAt();
  const [, setNamesReady] = useState(false);
  const [cities, setCities] = useState<CitiesFC | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    void loadCountries().then(() => setNamesReady(true));
    void loadCities().then(setCities);
  }, []);

  const codes = useMemo(
    () => visitedCountries(lib).sort((a, b) => countryName(a).localeCompare(countryName(b), 'ru')),
    [lib.places], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const hits = useMemo(() => (cities ? searchCities(cities, query) : []), [cities, query]);

  const photoCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const ph of lib.photos) m.set(ph.placeId, (m.get(ph.placeId) ?? 0) + 1);
    return m;
  }, [lib.photos]);

  const pickHit = (h: Hit) => {
    flyTo(h.lon, h.lat, 7);
    setHighlight(h.lon, h.lat, 4000);
  };
  const createFromHit = (h: Hit) => {
    placeAt({ lon: h.lon, lat: h.lat, name: h.name, country: h.country, cityId: h.id });
    setQuery('');
  };
  const flyCountry = async (code: string) => {
    const b = await countryBBox(code);
    if (b) fitBoundsPadded(b);
  };

  const photos = lib.photos.length;
  const cityCount = new Set(lib.places.map((p) => (p.cityId !== undefined ? `c${p.cityId}` : p.id))).size;
  return (
    <aside className="sidebar">
      <header className="sb-head">
        <h1 className="sidebar-title">Photo Earth</h1>
        <p className="sb-sub">
          {plural(codes.length, ['страна', 'страны', 'стран'])} · {plural(cityCount, ['город', 'города', 'городов'])} · {plural(photos, ['фото', 'фото', 'фото'])}
        </p>
      </header>

      <div className="sb-scroll">
        <div className="sb-search">
          <input
            type="search"
            placeholder="Найти город"
            value={query}
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }}
          />
          {hits.length > 0 && (
            <ul className="sb-results">
              {hits.map((h) => (
                <li key={h.id} onClick={() => pickHit(h)}>
                  <div className="sb-res-text">
                    <span className="sb-res-name">{h.name}</span>
                    <span className="muted">{countryName(h.country)}</span>
                  </div>
                  <button
                    className="sb-mini"
                    title="Поставить метку"
                    onClick={(e) => { e.stopPropagation(); createFromHit(h); }}
                  >+ Поставить метку</button>
                </li>
              ))}
            </ul>
          )}
          {query.trim() && cities && hits.length === 0 && <div className="sb-none muted">Ничего не найдено</div>}
        </div>

        <div
          className="sb-flag"
          onPointerDown={(e) => { if (e.button === 0) startFlagDrag(e); }}
          role="button"
          aria-label="Перетащи флажок на город"
        >
          <span className="sb-flag-icon" dangerouslySetInnerHTML={{ __html: FLAG_SVG(lib.settings.defaultColor) }} />
          <span>
            <b>Перетащи флажок на город</b>
            <small className="muted">и отпусти на глобусе</small>
          </span>
        </div>

        <h2 className="sb-h">Мои страны</h2>
        {codes.length === 0 ? (
          <div className="sb-empty muted">
            Пока ни одной метки. Найди город в поиске или перетащи флажок на глобус — страна окрасится, а к городу можно добавить фото.
          </div>
        ) : (
          <ul className="sb-countries">
            {codes.map((code) => {
              const places = lib.places
                .filter((p) => p.country === code)
                .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
              const count = places.reduce((n, p) => n + (photoCount.get(p.id) ?? 0), 0);
              const color = countryColor(lib, code);
              const overridden = !!lib.countries[code]?.color;
              return (
                <li key={code} className="sb-country">
                  <div className="sb-crow">
                    <label className="sb-dot" style={{ background: color }} title="Цвет страны">
                      <input type="color" value={color} onChange={(e) => setCountryColor(code, e.target.value)} />
                    </label>
                    <button className="sb-cname" onClick={() => void flyCountry(code)}>{countryName(code)}</button>
                    {overridden && (
                      <button className="sb-reset" title="Вернуть цвет по умолчанию" onClick={() => setCountryColor(code, undefined)}>сбросить</button>
                    )}
                    <span className="sb-count muted">{count}</span>
                    <button className="sb-mini" onClick={() => openCountryGallery(code)} disabled={count === 0} title="Все фото страны">Все фото</button>
                  </div>
                  <ul className="sb-places">
                    {places.map((p) => (
                      <li key={p.id}>
                        <button className="sb-prow" onClick={() => { selectPlace(p.id); flyTo(p.lon, p.lat); }}>
                          <span className="sb-pname">{p.name}</span>
                          <span className="muted">{photoCount.get(p.id) ?? 0}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <footer className="sb-foot">
        <label className="sb-default">
          <span>Цвет по умолчанию</span>
          <span className="sb-default-ctl">
            {lib.settings.defaultColor !== DEFAULT_COLOR && (
              <button className="sb-reset" onClick={() => setDefaultColor(DEFAULT_COLOR)}>сбросить</button>
            )}
            <input type="color" value={lib.settings.defaultColor} onChange={(e) => setDefaultColor(e.target.value)} />
          </span>
        </label>
        <div className="sb-trow">
          <span>Тема</span>
          <span className="sb-theme">
            <button className={theme === 'dark' ? 'on' : ''} onClick={() => setTheme('dark')}>Тёмная</button>
            <button className={theme === 'light' ? 'on' : ''} onClick={() => setTheme('light')}>Светлая</button>
          </span>
        </div>
        <div className="sb-credit muted">Natural Earth · GeoNames</div>
      </footer>
    </aside>
  );
}
