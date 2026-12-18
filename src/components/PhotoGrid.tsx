import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { Photo } from '../types';
import { usePhotoUrl } from '../hooks/usePhotoUrl';
import { useI18n, type I18n } from '../i18n';
import './panel.css';

const clean = (s: string) => s.replace(/\s*г\.(\s+в)?/, (m) => (m.includes('в') ? ',' : ''));
const fmts = new Map<string, Intl.DateTimeFormat>();
function fmt(locale: string, kind: string, o: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const k = locale + kind;
  let f = fmts.get(k);
  if (!f) { f = new Intl.DateTimeFormat(locale, o); fmts.set(k, f); }
  return f;
}

export function fmtDateTime(iso: string | null, locale: string, noDate = ''): string {
  return iso ? clean(fmt(locale, 'dt', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))) : noDate;
}
export function fmtShort(iso: string, locale: string): string {
  return clean(fmt(locale, 's', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso)));
}

/** takenAt asc (null last), then addedAt. */
export function sortPhotos(photos: Photo[]): Photo[] {
  return [...photos].sort((a, b) => {
    if (a.takenAt && b.takenAt) {
      const d = Date.parse(a.takenAt) - Date.parse(b.takenAt);
      if (d) return d;
    } else if (a.takenAt) return -1;
    else if (b.takenAt) return 1;
    return Date.parse(a.addedAt) - Date.parse(b.addedAt);
  });
}

export function statsLine(photos: Photo[], t: I18n['t'], locale: string): string {
  const count = t('panel.photos', { n: photos.length });
  const sorted = sortPhotos(photos).filter((p) => p.takenAt);
  if (!sorted.length) return count;
  return t('panel.range', {
    count,
    from: fmtShort(sorted[0].takenAt as string, locale),
    to: fmtShort(sorted[sorted.length - 1].takenAt as string, locale),
  });
}

function monthKey(p: Photo): string {
  if (!p.takenAt) return 'none';
  const d = new Date(p.takenAt);
  return `${d.getFullYear()}-${d.getMonth()}`;
}
function monthLabel(p: Photo, locale: string, noDate: string): string {
  return p.takenAt ? clean(fmt(locale, 'm', { month: 'long', year: 'numeric' }).format(new Date(p.takenAt))) : noDate;
}

const Tile = memo(function Tile({ photo, index, chip, onOpen, title }: {
  title: string; photo: Photo; index: number; chip?: string; onOpen: (i: number) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) { setVisible(true); io.disconnect(); }
    }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const url = usePhotoUrl(photo.thumb, visible);
  return (
    <button ref={ref} className="photo-tile" title={title} onClick={() => onOpen(index)}>
      {url && <img src={url} loading="lazy" decoding="async" alt={photo.originalName} draggable={false} />}
      {chip && <span className="photo-tile-chip">{chip}</span>}
    </button>
  );
});

export default function PhotoGrid({ photos, placeName, onOpen }: {
  photos: Photo[];
  placeName?: (p: Photo) => string | undefined;
  onOpen: (index: number) => void;
}) {
  const { locale, t } = useI18n();
  const groups = useMemo(() => {
    const out: { key: string; label: string; items: { photo: Photo; index: number }[] }[] = [];
    photos.forEach((photo, index) => {
      const key = monthKey(photo);
      let g = out[out.length - 1];
      if (!g || g.key !== key) { g = { key, label: monthLabel(photo, locale, t('panel.noDate')), items: [] }; out.push(g); }
      g.items.push({ photo, index });
    });
    return out;
  }, [photos, locale, t]);
  return (
    <div className="photo-groups">
      {groups.map((g) => (
        <section key={g.key + g.items[0].photo.id} className="photo-group">
          <h3 className="photo-group-title">{g.label}<span>{g.items.length}</span></h3>
          <div className="photo-grid">
            {g.items.map(({ photo, index }) => (
              <Tile key={photo.id} title={fmtDateTime(photo.takenAt, locale, t('panel.noDate'))} photo={photo} index={index} chip={placeName?.(photo)} onOpen={onOpen} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
