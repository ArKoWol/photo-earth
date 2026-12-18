import { useEffect, useRef, useState } from 'react';
import { useImport } from '../state/import';
import { useLibrary } from '../state/library';
import { useI18n } from '../i18n';
import './import-card.css';

export default function ImportCard() {
  const { state } = useImport();
  const { lib } = useLibrary();
  const { t } = useI18n();
  const visible = state.phase !== 'idle';
  // Stay mounted briefly after hiding so the fade-out can play, keeping the last content.
  const [mounted, setMounted] = useState(visible);
  const last = useRef(state);
  if (visible) last.current = state;
  useEffect(() => {
    if (visible) { setMounted(true); return; }
    const id = window.setTimeout(() => setMounted(false), 350);
    return () => window.clearTimeout(id);
  }, [visible]);
  if (!mounted) return null;

  const s = last.current;
  const placeName = lib.places.find((p) => p.id === s.placeId)?.name;
  const preparing = s.phase === 'preparing';
  const done = s.phase === 'done';
  const pct = s.total ? Math.min(100, (s.done / s.total) * 100) : 0;
  return (
    <div className={`import-card${visible ? ' show' : ''}`} role="status" aria-live="polite">
      <div className="import-title">{t('import.title')}</div>
      {preparing ? (
        <div className="import-line">{t('import.preparing')}</div>
      ) : done ? (
        <div className="import-line">
          {t('import.done', { n: s.added })}{s.failed > 0 ? t('import.failed', { n: s.failed }) : ''}
        </div>
      ) : (
        <div className="import-line">
          <b>{t('import.progress', { done: Math.min(s.done + 1, s.total), total: s.total })}</b>
          {placeName ? <span className="import-place"> · {placeName}</span> : null}
        </div>
      )}
      <div className={`bar${preparing ? ' indeterminate' : ''}`}>
        <i style={preparing ? undefined : { width: `${done ? 100 : pct}%` }} />
      </div>
    </div>
  );
}
