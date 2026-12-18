import { useCallback, useEffect, useRef, useState } from 'react';
import { exitFullscreen, useIsFullscreen } from '../lib/fullscreen';
import { useI18n } from '../i18n';
import './window-controls.css';

const inTauri = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const BAR_H = 28;
const HIDE_DELAY = 400;

async function closeWindow(): Promise<void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().close();
}

async function minimizeWindow(): Promise<void> {
  await exitFullscreen();
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  // Give macOS a moment to leave full screen before minimizing.
  await new Promise((r) => setTimeout(r, 300));
  await getCurrentWindow().minimize();
}

/** Title-bar strip with traffic lights, revealed at the top edge while in the custom full screen. */
export default function WindowControls() {
  const fullscreen = useIsFullscreen();
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const clearTimer = () => { if (timer.current !== undefined) { window.clearTimeout(timer.current); timer.current = undefined; } };
  const reveal = useCallback(() => { clearTimer(); setShown(true); }, []);
  const scheduleHide = useCallback(() => {
    clearTimer();
    timer.current = window.setTimeout(() => setShown(false), HIDE_DELAY);
  }, []);

  useEffect(() => {
    if (!fullscreen) { clearTimer(); setShown(false); return; }
    const onMove = (e: MouseEvent) => {
      const safe = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-top')) || 0;
      const hot = Math.max(safe, 8);
      if (e.clientY <= hot) reveal();
      else if (e.clientY > safe + BAR_H + 12) scheduleHide();
    };
    window.addEventListener('mousemove', onMove);
    return () => { window.removeEventListener('mousemove', onMove); clearTimer(); };
  }, [fullscreen, reveal, scheduleHide]);

  if (!inTauri() || !fullscreen) return null;

  return (
    <>
      <div className="wc-hot" onMouseEnter={reveal} />
      <div
        className={`wc-bar${shown ? ' is-shown' : ''}`}
        onMouseEnter={reveal}
        onMouseLeave={scheduleHide}
      >
        <div className="wc-lights">
          <button type="button" className="wc-light wc-close" aria-label={t('wc.close')} title={t('wc.close')} tabIndex={shown ? 0 : -1} onClick={() => { void closeWindow(); }}>
            <svg viewBox="0 0 12 12" aria-hidden><path d="M3.6 3.6l4.8 4.8M8.4 3.6L3.6 8.4" /></svg>
          </button>
          <button type="button" className="wc-light wc-min" aria-label={t('wc.minimize')} title={t('wc.minimize')} tabIndex={shown ? 0 : -1} onClick={() => { void minimizeWindow(); }}>
            <svg viewBox="0 0 12 12" aria-hidden><path d="M3 6h6" /></svg>
          </button>
          <button type="button" className="wc-light wc-max" aria-label={t('wc.exitFullscreen')} title={t('wc.exitFullscreen')} tabIndex={shown ? 0 : -1} onClick={() => { void exitFullscreen(); }}>
            <svg viewBox="0 0 12 12" aria-hidden className="wc-glyph-fill"><path d="M5.6 5.6V2.5L2.5 5.6Z" /><path d="M6.4 6.4V9.5L9.5 6.4Z" /></svg>
          </button>
        </div>
        <div className="wc-title">Photo Earth</div>
      </div>
    </>
  );
}
