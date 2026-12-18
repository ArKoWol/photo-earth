import { useEffect, useRef, useState } from 'react';
import { exitFullscreen, useIsFullscreen } from '../lib/fullscreen';
import { useI18n } from '../i18n';
import './window-controls.css';

const inTauri = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const BAR_H = 28;
const FALLBACK_MS = 1500;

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
  // Menu bar reveal fraction (0 hidden .. 1 fully shown) and its height, driven by macOS.
  const [bar, setBar] = useState({ f: 0, h: 24 });
  const [fallback, setFallback] = useState(false);
  const gotEvent = useRef(false);

  useEffect(() => {
    if (!fullscreen || !inTauri()) { setBar((b) => (b.f === 0 ? b : { ...b, f: 0 })); setFallback(false); return; }
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    let timer: number | undefined;
    void import('@tauri-apps/api/event').then(({ listen }) =>
      listen<{ fraction: number; height: number }>('photo-earth://menubar', (e) => {
        gotEvent.current = true;
        if (timer !== undefined) { window.clearTimeout(timer); timer = undefined; }
        setFallback(false);
        setBar({ f: e.payload.fraction, h: e.payload.height });
      }),
    ).then((u) => { if (cancelled) u(); else unlisten = u; }).catch(() => {});

    // Safety net: the mouse touched the top edge but macOS never reported a menu bar reveal.
    const onMove = (e: MouseEvent) => {
      if (gotEvent.current) return;
      if (e.clientY <= 2) {
        if (timer === undefined) timer = window.setTimeout(() => { timer = undefined; if (!gotEvent.current) setFallback(true); }, FALLBACK_MS);
      } else {
        if (timer !== undefined) { window.clearTimeout(timer); timer = undefined; }
        if (e.clientY > 60) setFallback(false);
      }
    };
    window.addEventListener('mousemove', onMove);
    return () => {
      cancelled = true;
      unlisten?.();
      if (timer !== undefined) window.clearTimeout(timer);
      window.removeEventListener('mousemove', onMove);
    };
  }, [fullscreen]);

  if (!inTauri() || !fullscreen) return null;

  const tracking = !fallback;
  const shown = tracking ? bar.f > 0 : true;
  const style = tracking ? { transform: `translateY(${(bar.h + BAR_H) * bar.f - BAR_H}px)` } : undefined;
  const cls = `wc-bar ${tracking ? 'is-tracking' : 'is-fallback'}${shown ? ' is-shown' : ''}`;

  return (
    <>
      <div className={cls} style={style}>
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
