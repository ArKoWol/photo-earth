import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import App from './App';
import { LibraryProvider } from './state/library';
import { ImportProvider } from './state/import';
import { UiProvider } from './state/ui';
import { I18nProvider } from './i18n';
import { initFullscreen } from './lib/fullscreen';
import { initDebugLog } from './lib/debuglog';

initDebugLog();
initFullscreen();

// The layout is a fixed full-window shell: never let a text-selection drag or focus() scroll it sideways.
document.addEventListener(
  'scroll',
  (e) => {
    const t = e.target;
    const el = t === document ? document.scrollingElement : t;
    if (!(el instanceof HTMLElement)) return;
    if (el === document.documentElement || el === document.body || el.id === 'root' || el.classList.contains('app') || el.classList.contains('globe') || el.classList.contains('maplibregl-map')) {
      if (el.scrollTop || el.scrollLeft) { el.scrollTop = 0; el.scrollLeft = 0; }
    }
  },
  true,
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LibraryProvider>
      <I18nProvider>
        <UiProvider>
          <ImportProvider>
            <App />
          </ImportProvider>
        </UiProvider>
      </I18nProvider>
    </LibraryProvider>
  </StrictMode>,
);
