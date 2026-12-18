import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { Photo } from '../types';
import { usePhotoUrl } from '../hooks/usePhotoUrl';
import './panel.css';

const ruDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
const ruDateTime = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const ruShort = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
const ruMonth = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' });

const clean = (s: string) => s.replace(/\s*г\.(?=,|$)/, '');

export function fmtDateTime(iso: string | null): string {
  return iso ? clean(ruDateTime.format(new Date(iso))) : 'Без даты';
}
export function fmtDate(iso: string | null): string {
  return iso ? clean(ruDate.format(new Date(iso))) : 'Без даты';
}
export function fmtShort(iso: string): string {
  return clean(ruShort.format(new Date(iso)));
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

export function statsLine(photos: Photo[]): string {
  const n = photos.length;
  const word = n % 10 === 1 && n % 100 !== 11 ? 'фото' : 'фото';
  const dated = photos.filter((p) => p.takenAt).map((p) => p.takenAt as string);
  if (!dated.length) return `${n} ${word}`;
  const sorted = sortPhotos(photos).filter((p) => p.takenAt);
  const from = sorted[0].takenAt as string;
  const to = sorted[sorted.length - 1].takenAt as string;
  return `${n} ${word} · с ${fmtShort(from)} по ${fmtShort(to)}`;
}

function monthKey(p: Photo): string {
  if (!p.takenAt) return 'none';
  const d = new Date(p.takenAt);
  return `${d.getFullYear()}-${d.getMonth()}`;
}
function monthLabel(p: Photo): string {
  return p.takenAt ? clean(ruMonth.format(new Date(p.takenAt))) : 'Без даты';
}

const Tile = memo(function Tile({ photo, index, chip, onOpen }: {
  photo: Photo; index: number; chip?: string; onOpen: (i: number) => void;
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
    <button ref={ref} className="photo-tile" title={fmtDateTime(photo.takenAt)} onClick={() => onOpen(index)}>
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
  const groups = useMemo(() => {
    const out: { key: string; label: string; items: { photo: Photo; index: number }[] }[] = [];
    photos.forEach((photo, index) => {
      const key = monthKey(photo);
      let g = out[out.length - 1];
      if (!g || g.key !== key) { g = { key, label: monthLabel(photo), items: [] }; out.push(g); }
      g.items.push({ photo, index });
    });
    return out;
  }, [photos]);
  return (
    <div className="photo-groups">
      {groups.map((g) => (
        <section key={g.key + g.items[0].photo.id} className="photo-group">
          <h3 className="photo-group-title">{g.label}<span>{g.items.length}</span></h3>
          <div className="photo-grid">
            {g.items.map(({ photo, index }) => (
              <Tile key={photo.id} photo={photo} index={index} chip={placeName?.(photo)} onOpen={onOpen} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
