import { useEffect, useMemo, useState } from 'react';
import { countryColor, photosForCountry, useLibrary } from '../state/library';
import { useUi } from '../state/ui';
import { countryName } from '../lib/geo';
import { useI18n } from '../i18n';
import PhotoGrid, { sortPhotos } from './PhotoGrid';
import PhotoViewer from './PhotoViewer';
import { isConfirmOpen } from './ConfirmDialog';
import './panel.css';

export default function CountryGallery() {
  const { galleryCountry, openCountryGallery } = useUi();
  if (!galleryCountry) return null;
  return <Gallery code={galleryCountry} onClose={() => openCountryGallery(null)} />;
}

function Gallery({ code, onClose }: { code: string; onClose: () => void }) {
  const { lib } = useLibrary();
  const { selectPlace, flyTo } = useUi();
  const { t } = useI18n();
  const [newestFirst, setNewestFirst] = useState(false);
  const [viewer, setViewer] = useState<number | null>(null);

  const places = useMemo(() => lib.places.filter((p) => p.country === code), [lib.places, code]);
  const asc = useMemo(() => sortPhotos(photosForCountry(lib, code)), [lib, code]);
  const photos = useMemo(() => (newestFirst ? [...asc].reverse() : asc), [asc, newestFirst]);
  const names = useMemo(() => new Map(places.map((p) => [p.id, p.name])), [places]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isConfirmOpen()) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <aside className="side-panel">
      <header className="panel-header">
        <div className="panel-title-row">
          <h2 className="panel-name static"><span className="dot" style={{ background: countryColor(lib, code) }} />{t('panel.galleryTitle', { country: countryName(code) })}</h2>
          <button className="panel-close" onClick={onClose} aria-label={t('panel.close')}>✕</button>
        </div>
        <div className="panel-stats">{t('panel.photos', { n: asc.length })} · {t('panel.places', { n: places.length })}</div>
        {places.length > 0 && (
          <div className="chips">
            {places.map((p) => (
              <button key={p.id} className="chip" onClick={() => { selectPlace(p.id); flyTo(p.lon, p.lat); }}>{p.name}</button>
            ))}
          </div>
        )}
        {asc.length > 1 && (
          <div className="panel-actions">
            <button className="btn" onClick={() => setNewestFirst((v) => !v)}>{newestFirst ? t('panel.sortNewest') : t('panel.sortOldest')}</button>
          </div>
        )}
      </header>
      <div className="panel-body">
        {asc.length === 0 ? (
          <div className="dropzone static">{t('panel.galleryEmpty')}</div>
        ) : (
          <PhotoGrid photos={photos} placeName={(p) => names.get(p.placeId)} onOpen={setViewer} />
        )}
      </div>
      {viewer !== null && <PhotoViewer photos={photos} startIndex={viewer} onClose={() => setViewer(null)} />}
    </aside>
  );
}
