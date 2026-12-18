import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Photo } from '../types';
import { useLibrary } from '../state/library';
import { countryName } from '../lib/geo';
import { useI18n } from '../i18n';
import { usePhotoUrl, resolvePhotoUrl } from '../hooks/usePhotoUrl';
import { fmtDateTime } from './PhotoGrid';
import { confirmDialog, isConfirmOpen } from './ConfirmDialog';
import './viewer.css';

function toLocalInput(iso: string | null): string {
  const d = iso ? new Date(iso) : new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function PhotoViewer({ photos, startIndex, onClose }: {
  photos: Photo[]; startIndex: number; onClose: () => void;
}) {
  const { lib, setPhotoDate, deletePhoto } = useLibrary();
  const { t, locale } = useI18n();
  const [index, setIndex] = useState(startIndex);
  const [editing, setEditing] = useState<string | null>(null);
  const n = photos.length;
  const i = Math.min(index, n - 1);
  const photo = photos[i];

  const full = usePhotoUrl(photo?.file);
  const thumb = usePhotoUrl(photo?.thumb);
  const [fullFailed, setFullFailed] = useState<string | null>(null);

  useEffect(() => {
    if (n === 0) onClose();
  }, [n, onClose]);

  // preload neighbours
  useEffect(() => {
    for (const d of [-1, 1, 2]) {
      const nb = photos[i + d];
      if (!nb) continue;
      void resolvePhotoUrl(nb.file).then((u) => { new Image().src = u; }).catch(() => {});
    }
  }, [i, photos]);

  useEffect(() => { setEditing(null); }, [photo?.id]);

  const go = (d: number) => setIndex((x) => Math.max(0, Math.min(n - 1, Math.min(x, n - 1) + d)));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isConfirmOpen()) return;
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        if (typing) setEditing(null); else onClose();
        return;
      }
      if (typing) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  if (!photo) return null;
  const place = lib.places.find((p) => p.id === photo.placeId);
  const src = full && fullFailed !== photo.id ? full : thumb;

  const commitDate = () => {
    if (editing) {
      const d = new Date(editing);
      if (!isNaN(d.getTime())) setPhotoDate(photo.id, d.toISOString());
    }
    setEditing(null);
  };
  const remove = async () => {
    const ok = await confirmDialog({
      title: t('viewer.confirmTitle'),
      message: t('viewer.confirmMsg'),
      confirmText: t('viewer.delete'), danger: true,
    });
    if (!ok) return;
    deletePhoto(photo.id);
  };

  const badge = photo.dateSource === 'file' ? t('viewer.badgeFile') : photo.dateSource === 'manual' ? t('viewer.badgeManual') : null;

  return createPortal(
    <div className="viewer" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <button className="viewer-close" onClick={onClose} aria-label={t('viewer.close')}>✕</button>
      <div className="viewer-counter">{i + 1} / {n}</div>
      {i > 0 && <button className="viewer-nav prev" onClick={() => go(-1)} aria-label={t('viewer.prev')}>‹</button>}
      {i < n - 1 && <button className="viewer-nav next" onClick={() => go(1)} aria-label={t('viewer.next')}>›</button>}
      <div className="viewer-stage" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        {src && <img key={photo.id} className="viewer-img" src={src} alt={photo.originalName} draggable={false}
          onError={() => { if (src === full) setFullFailed(photo.id); }} />}
      </div>
      <div className="viewer-caption">
        <div className="viewer-info">
          {editing === null ? (
            <div className="viewer-date">
              {fmtDateTime(photo.takenAt, locale, t('panel.noDate'))}
              {badge && <span className="viewer-badge">{badge}</span>}
            </div>
          ) : (
            <div className="viewer-date">
              <input type="datetime-local" autoFocus value={editing} onChange={(e) => setEditing(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') commitDate(); }} />
              <button className="viewer-btn primary" onClick={commitDate}>{t('viewer.save')}</button>
              <button className="viewer-btn" onClick={() => setEditing(null)}>{t('viewer.cancel')}</button>
            </div>
          )}
          <div className="viewer-place">{place ? `${place.name}, ${countryName(place.country)}` : ''}</div>
        </div>
        <div className="viewer-actions">
          {editing === null && <button className="viewer-btn" onClick={() => setEditing(toLocalInput(photo.takenAt))}>{t('viewer.editDate')}</button>}
          <button className="viewer-btn danger" onClick={remove}>{t('viewer.delete')}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
