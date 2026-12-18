import { useSyncExternalStore } from 'react';

// Bridges the Rust-side notch-covering full screen to CSS:
//   --safe-top  : notch height in px while in full screen on a notched display, else 0px
//   .is-fullscreen on <html>
// No-op outside Tauri (plain browser dev server).

interface FullscreenState {
  fullscreen: boolean;
  safeTop: number;
}

const EVENT = 'photo-earth://fullscreen';

const inTauri = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

let current = false;
const listeners = new Set<() => void>();

function setCurrent(v: boolean): void {
  if (current === v) return;
  current = v;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** React hook: true while the notch-covering full screen is active (always false outside Tauri). */
export function useIsFullscreen(): boolean {
  return useSyncExternalStore(subscribe, () => current, () => false);
}

/** Leaves full screen. No-op outside Tauri. */
export async function exitFullscreen(): Promise<void> {
  if (!inTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('set_app_fullscreen', { enabled: false });
}

function apply(state: FullscreenState): void {
  const root = document.documentElement;
  root.style.setProperty('--safe-top', `${state.fullscreen ? state.safeTop : 0}px`);
  root.classList.toggle('is-fullscreen', state.fullscreen);
  setCurrent(state.fullscreen);
}

export function initFullscreen(): void {
  if (!inTauri()) return;

  apply({ fullscreen: false, safeTop: 0 });

  void (async () => {
    const [{ invoke }, { listen }] = await Promise.all([
      import('@tauri-apps/api/core'),
      import('@tauri-apps/api/event'),
    ]);
    let active = false;
    await listen<FullscreenState>(EVENT, (e) => {
      active = e.payload.fullscreen;
      apply(e.payload);
    });
    apply(await invoke<FullscreenState>('get_fullscreen_state'));

    // Esc leaves full screen (unless something else already handled it).
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !active) return;
      void invoke('set_app_fullscreen', { enabled: false });
    });
  })();
}
