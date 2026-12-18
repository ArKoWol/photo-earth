import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { countryColor, photosForPlace, useLibrary } from '../state/library';
import { useUi } from '../state/ui';
import { countryName } from '../lib/geo';
import { useI18n } from '../i18n';
import PhotoGrid, { sortPhotos, statsLine } from './PhotoGrid';
import PhotoViewer from './PhotoViewer';
import { confirmDialog, isConfirmOpen } from './ConfirmDialog';
import './panel.css';

export function isImageFile(f: File): boolean {
  return f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name);
}

export default function PlacePanel() {
  const { selectedPlaceId, selectPlace } = useUi();
  const { lib } = useLibrary();
  const place = selectedPlaceId ? lib.places.find((p) => p.id === selectedPlaceId) : undefined;
  if (!place) return null;
  return <Panel key={place.id} placeId={place.id} onClose={() => selectPlace(null)} />;
}

function Panel({ placeId, onClose }: { placeId: string; onClose: () => void }) {
  const { lib, updatePlace, deletePlace, addPhotos } = useLibrary();
  const { selectPlace } = useUi();
  const { t, locale } = useI18n();
  const place = lib.places.find((p) => p.id === placeId)!;
  const [name, setName] = useState(place.name);
  const [newestFirst, setNewestFirst] = useState(false);
  const [viewer, setViewer] = useState<number | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => { setName(place.name); }, [place.name]);

  const asc = useMemo(() => sortPhotos(photosForPlace(lib, placeId)), [lib, placeId]);
  const photos = useMemo(() => (newestFirst ? [...asc].reverse() : asc), [asc, newestFirst]);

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

  const importing = useRef(false);
  // Pending files, each tagged with the place it was queued for so switching places mid-import can't misfile them.
  const queue = useRef<{ placeId: string; file: File }[]>([]);
  const importFiles = useCallback(async (list: File[]) => {
    const files = list.filter(isImageFile);
    if (!files.length) return;
    queue.current.push(...files.map((file) => ({ placeId, file })));
    if (importing.current) {
      // A loop is already draining the queue; just grow the progress total.
      setProgress((p) => (p ? { done: p.done, total: p.total + files.length } : p));
      return;
    }
    importing.current = true;
    setProgress({ done: 0, total: files.length });
    try {
      const CHUNK = 4;
      while (queue.current.length) {
        const pid = queue.current[0].placeId;
        const chunk: File[] = [];
        while (chunk.length < CHUNK && queue.current.length && queue.current[0].placeId === pid) {
          chunk.push(queue.current.shift()!.file);
        }
        try { await addPhotos(pid, chunk); } catch (e) { console.error('import failed', e); }
        setProgress((p) => (p ? { done: p.done + chunk.length, total: p.total } : p));
      }
    } finally {
      importing.current = false;
      setProgress(null);
    }
  }, [addPhotos, placeId]);

  const commitName = () => {
    const v = name.trim();
    if (v && v !== place.name) updatePlace(placeId, { name: v });
    else setName(place.name);
  };

  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const onDragEnter = (e: React.DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth.current++; setDragging(true); };
  const onDragOver = (e: React.DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; };
  const onDragLeave = (e: React.DragEvent) => {
    if (!hasFiles(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (!dragDepth.current) setDragging(false);
  };
  const onDrop = (e: React.DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    void importFiles(Array.from(e.dataTransfer.files));
  };

  const remove = async () => {
    const ok = await confirmDialog({
      title: t('panel.confirmPlaceTitle', { name: place.name }),
      message: asc.length ? t('panel.confirmPlaceMsg', { n: asc.length }) : t('panel.confirmPlaceMsgEmpty'),
      confirmText: t('confirm.delete'), danger: true,
    });
    if (!ok) return;
    deletePlace(placeId);
    selectPlace(null);
  };

  const color = countryColor(lib, place.country);

  return (
    <aside className="side-panel" onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <header className="panel-header">
        <div className="panel-title-row">
          <input className="panel-name" value={name} spellCheck={false} aria-label={t('panel.nameLabel')}
            onChange={(e) => setName(e.target.value)} onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              else if (e.key === 'Escape') { setName(place.name); (e.target as HTMLInputElement).blur(); }
            }} />
          <button className="panel-close" onClick={onClose} aria-label={t('panel.close')}>✕</button>
        </div>
        <div className="panel-country"><span className="dot" style={{ background: color }} />{countryName(place.country)}</div>
        <div className="panel-stats">{asc.length ? statsLine(asc, t, locale) : t('panel.noPhotos')}</div>
        <div className="panel-actions">
          <button className="btn primary" onClick={() => fileInput.current?.click()}>{t('panel.addPhotos')}</button>
          {asc.length > 1 && (
            <button className="btn" onClick={() => setNewestFirst((v) => !v)}>{newestFirst ? t('panel.sortNewest') : t('panel.sortOldest')}</button>
          )}
          <button className="btn danger" onClick={remove}>{t('panel.deletePlace')}</button>
        </div>
        <input ref={fileInput} type="file" multiple accept="image/*,.heic,.heif" hidden
          onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; void importFiles(f); }} />
        {progress && (
          <div className="panel-progress">
            <div>{t('panel.importing', { done: Math.min(progress.done + 1, progress.total), total: progress.total })}</div>
            <div className="bar"><i style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
          </div>
        )}
      </header>
      <div className="panel-body">
        {asc.length === 0 ? (
          <button className="dropzone" onClick={() => fileInput.current?.click()}>
            {t('panel.dropzone')}
          </button>
        ) : (
          <PhotoGrid photos={photos} onOpen={setViewer} />
        )}
      </div>
      {dragging && <div className="drop-overlay"><div>{t('panel.dropOverlay')}</div></div>}
      {viewer !== null && <PhotoViewer photos={photos} startIndex={viewer} onClose={() => setViewer(null)} />}
    </aside>
  );
}
