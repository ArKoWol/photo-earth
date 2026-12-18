import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLibrary } from '../state/library';
import { useI18n } from '../i18n';
import type { Lang } from '../types';
import { confirmDialog } from './ConfirmDialog';
import { needsCompression, type CompressResult, type StorageInfo } from '../lib/photos';
import './panel.css';
import './confirm.css';
import './settings.css';

export interface SettingsDialogProps {
  open: boolean;
  onClose(): void;
}

function formatSize(bytes: number, t: (k: string) => string): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} ${t('settings.gb')}`;
  return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} ${t('settings.mb')}`;
}

export default function SettingsDialog({ open, onClose }: SettingsDialogProps) {
  const { lib, setLang, setTheme, setCountryColor, compressPhotos, storageInfo } = useLibrary();
  const { t, lang } = useI18n();
  const theme = lib.settings.theme ?? 'dark';
  const closeRef = useRef<HTMLButtonElement>(null);
  const overrides = Object.keys(lib.countries).filter((c) => lib.countries[c]?.color);

  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<CompressResult | null>(null);
  const todo = lib.photos.filter(needsCompression).length;

  const refreshInfo = useCallback(() => { storageInfo().then(setInfo).catch(() => setInfo(null)); }, [storageInfo]);
  useEffect(() => { if (open) { setResult(null); refreshInfo(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const runCompress = async () => {
    const ok = await confirmDialog({ title: t('settings.compressTitle'), message: t('settings.compressMsg'), confirmText: t('settings.compressRun'), danger: true });
    if (!ok) return;
    setResult(null);
    setProgress({ done: 0, total: todo });
    try {
      setResult(await compressPhotos((done, total) => setProgress({ done, total })));
    } finally {
      setProgress(null);
      refreshInfo();
    }
  };

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); onClose(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;
  const langs: [Lang, string][] = [['en', 'English'], ['ru', 'Русский']];
  const themes: ['dark' | 'light', string][] = [['dark', t('settings.dark')], ['light', t('settings.light')]];

  return createPortal(
    <div className="settings-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="settings-card" role="dialog" aria-modal="true" aria-label={t('settings.title')}>
        <div className="settings-head">
          <h2>{t('settings.title')}</h2>
          <button ref={closeRef} className="panel-close" onClick={onClose} aria-label={t('settings.close')}>✕</button>
        </div>
        <div className="settings-row">
          <div className="settings-label">{t('settings.language')}</div>
          <div className="segmented" role="radiogroup">
            {langs.map(([v, label]) => (
              <button key={v} role="radio" aria-checked={lang === v} onClick={() => setLang(v)}>{label}</button>
            ))}
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-label">{t('settings.theme')}</div>
          <div className="segmented" role="radiogroup">
            {themes.map(([v, label]) => (
              <button key={v} role="radio" aria-checked={theme === v} onClick={() => setTheme(v)}>{label}</button>
            ))}
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-label">{t('settings.colors')}</div>
          <div className="settings-colors">
            <span>{t('settings.colorsAuto')}</span>
            {overrides.length > 0 && (
              <button className="btn" onClick={() => overrides.forEach((c) => setCountryColor(c, undefined))}>{t('settings.colorsReset')}</button>
            )}
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-label">{t('settings.storage')}</div>
          <div className="settings-colors">
            <span>{info ? t('settings.storageInfo', { n: info.count, size: formatSize(info.bytes, t) }) : '…'}</span>
            {(todo > 0 || progress) && (
              <button className="btn" disabled={!!progress} onClick={runCompress}>
                {progress ? t('settings.compressProgress', { done: progress.done, total: progress.total }) : t('settings.compress')}
              </button>
            )}
          </div>
          {result && (
            <div className="settings-note">
              {(result.processed > 0
                ? t('settings.compressDone', { n: result.processed, before: formatSize(result.bytesBefore, t), after: formatSize(result.bytesAfter, t) })
                : t('settings.compressNothing')) + (result.failed ? t('settings.compressFailed', { n: result.failed }) : '')}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
