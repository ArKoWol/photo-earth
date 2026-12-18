import { useEffect, useMemo, useRef, useState } from 'react';
import { countryColor, useLibrary, visitedCountries } from '../state/library';
import { useUi } from '../state/ui';
import { cityName, countryName, loadCities, loadCountries, placeDisplayName, type CitiesFC } from '../lib/geo';
import { usePlaceAt } from '../lib/placement';
import { fitBoundsPadded, startFlagDrag, FLAG_SVG, GHOST_COLOR } from '../lib/globe-bus';
import { countryBBox } from '../lib/sidebar-geo';
import { exitFullscreen, useIsFullscreen } from '../lib/fullscreen';
import { useI18n } from '../i18n';
import './sidebar.css';

interface Hit { id: number; name: string; name_en: string; country: string; lon: number; lat: number; pop: number }

/** Matches both the local and the English name regardless of UI language. */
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
    const hit = { id: p.id, name: p.name, name_en: p.name_en, country: p.country, lon: c[0], lat: c[1], pop: p.pop };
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

const ExitFullscreenIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M14 10l7-7M14 10V4.5M14 10h5.5" />
    <path d="M10 14l-7 7M10 14v5.5M10 14H4.5" />
  </svg>
);

const GearIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="3.1" />
    <path d="M19.4 14.6a1.6 1.6 0 0 0 .3 1.8l.1.1a1.9 1.9 0 1 1-2.7 2.7l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a1.9 1.9 0 1 1-3.8 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a1.9 1.9 0 1 1-2.7-2.7l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a1.9 1.9 0 1 1 0-3.8h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a1.9 1.9 0 1 1 2.7-2.7l.1.1a1.6 1.6 0 0 0 1.8.3h0a1.6 1.6 0 0 0 1-1.5V3a1.9 1.9 0 1 1 3.8 0v.1a1.6 1.6 0 0 0 1 1.5h0a1.6 1.6 0 0 0 1.8-.3l.1-.1a1.9 1.9 0 1 1 2.7 2.7l-.1.1a1.6 1.6 0 0 0-.3 1.8v0a1.6 1.6 0 0 0 1.5 1H21a1.9 1.9 0 1 1 0 3.8h-.1a1.6 1.6 0 0 0-1.5 1z" />
  </svg>
);

export default function Sidebar({ onOpenSettings }: { onOpenSettings(): void }) {
  const { lib, setCountryColor } = useLibrary();
  const { lang, t } = useI18n();
  const { selectPlace, flyTo, openCountryGallery } = useUi();
  const placeAt = usePlaceAt();
  const [namesVer, setNamesVer] = useState(0);
  const [cities, setCities] = useState<CitiesFC | null>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const fullscreen = useIsFullscreen();
  const flagRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void loadCountries().then(() => setNamesVer((v) => v + 1));
    void loadCities().then((fc) => { setCities(fc); setNamesVer((v) => v + 1); });
  }, []);

  const codes = useMemo(
    () => visitedCountries(lib).sort((a, b) => countryName(a, lang).localeCompare(countryName(b, lang), lang)),
    [lib.places, lang, namesVer], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const hits = useMemo(() => (cities ? searchCities(cities, query) : []), [cities, query]);
  useEffect(() => { setActive(0); }, [hits]);

  const photoCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const ph of lib.photos) m.set(ph.placeId, (m.get(ph.placeId) ?? 0) + 1);
    return m;
  }, [lib.photos]);

  /** Click / Enter on a result: create the place (or open the existing one), select it and fly there. */
  const pickHit = (h: Hit) => {
    placeAt({ lon: h.lon, lat: h.lat, name: cityName(h, lang), country: h.country, cityId: h.id });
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
        <div className="sb-head-row">
          <h1 className="sidebar-title">Photo Earth</h1>
          <div className="sb-head-btns">
          {fullscreen && (
            <button
              type="button"
              className="sb-flagbtn sb-exitfs"
              title={t('sidebar.exitFullscreen')}
              aria-label={t('sidebar.exitFullscreen')}
              onClick={() => { void exitFullscreen(); }}
            >
              <ExitFullscreenIcon />
            </button>
          )}
          <div
            ref={flagRef}
            className="sb-flagbtn"
            title={t('sidebar.flagTip')}
            aria-label={t('sidebar.flagTip')}
            role="button"
            onPointerDown={(e) => { if (e.button === 0) startFlagDrag(e, flagRef.current); }}
          >
            <span className="sb-flagbtn-icon" dangerouslySetInnerHTML={{ __html: FLAG_SVG(GHOST_COLOR) }} />
          </div>
          </div>
        </div>
        <p className="sb-sub">
          {t('sidebar.countries', { n: codes.length })} · {t('sidebar.cities', { n: cityCount })} · {t('sidebar.photos', { n: photos })}
        </p>
      </header>

      <div className="sb-scroll">
        <div className="sb-search">
          <input
            type="search"
            placeholder={t('sidebar.search')}
            value={query}
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { setQuery(''); }
              else if (e.key === 'ArrowDown' && hits.length) { e.preventDefault(); setActive((i) => (i + 1) % hits.length); }
              else if (e.key === 'ArrowUp' && hits.length) { e.preventDefault(); setActive((i) => (i - 1 + hits.length) % hits.length); }
              else if (e.key === 'Enter' && hits[active]) { e.preventDefault(); pickHit(hits[active]); }
            }}
          />
          {hits.length > 0 && (
            <ul className="sb-results" role="listbox">
              {hits.map((h, i) => (
                <li
                  key={h.id}
                  role="option"
                  aria-selected={i === active}
                  className={i === active ? 'active' : ''}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pickHit(h)}
                >
                  <span className="sb-res-name">{cityName(h, lang)}</span>
                  <span className="sb-res-country muted">{countryName(h.country, lang)}</span>
                </li>
              ))}
            </ul>
          )}
          {query.trim() && cities && hits.length === 0 && <div className="sb-none muted">{t('sidebar.searchNone')}</div>}
        </div>

        <h2 className="sb-h">{t('sidebar.myCountries')}</h2>
        {codes.length === 0 ? (
          <div className="sb-empty muted">{t('sidebar.empty')}</div>
        ) : (
          <ul className="sb-countries">
            {codes.map((code) => {
              const places = lib.places
                .filter((p) => p.country === code)
                .map((p) => ({ p, label: placeDisplayName(p, lang) }))
                .sort((a, b) => a.label.localeCompare(b.label, lang));
              const count = places.reduce((n, { p }) => n + (photoCount.get(p.id) ?? 0), 0);
              const color = countryColor(lib, code);
              const overridden = !!lib.countries[code]?.color;
              return (
                <li key={code} className="sb-country">
                  <div className="sb-crow">
                    <label className="sb-dot" style={{ background: color }} title={t('sidebar.countryColor')}>
                      <input type="color" value={color} onChange={(e) => setCountryColor(code, e.target.value)} />
                    </label>
                    <button className="sb-cname" onClick={() => void flyCountry(code)}>{countryName(code, lang)}</button>
                    {overridden && (
                      <button className="sb-reset" title={t('sidebar.resetColor')} onClick={() => setCountryColor(code, undefined)}>{t('sidebar.reset')}</button>
                    )}
                    <span className="sb-count muted">{count}</span>
                    <button className="sb-mini" onClick={() => openCountryGallery(code)} disabled={count === 0} title={t('sidebar.allPhotosTip')}>{t('sidebar.allPhotos')}</button>
                  </div>
                  <ul className="sb-places">
                    {places.map(({ p, label }) => (
                      <li key={p.id}>
                        <button className="sb-prow" onClick={() => { selectPlace(p.id); flyTo(p.lon, p.lat); }}>
                          <span className="sb-pname">{label}</span>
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
        <button className="sb-gear" onClick={onOpenSettings} title={t('sidebar.settings')} aria-label={t('sidebar.settings')}>
          <GearIcon />
        </button>
        <div className="sb-credit muted">Natural Earth · GeoNames</div>
      </footer>
    </aside>
  );
}
