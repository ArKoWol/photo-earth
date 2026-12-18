// Bridges the Rust-side notch-covering full screen to CSS:
//   --safe-top  : notch height in px while in full screen on a notched display, else 0px
//   .is-fullscreen on <html>
// No-op outside Tauri (plain browser dev server).

interface FullscreenState {
  fullscreen: boolean;
  safeTop: number;
}

const EVENT = 'photo-earth://fullscreen';

function apply(state: FullscreenState): void {
  const root = document.documentElement;
  root.style.setProperty('--safe-top', `${state.fullscreen ? state.safeTop : 0}px`);
  root.classList.toggle('is-fullscreen', state.fullscreen);
}

export function initFullscreen(): void {
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return;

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
