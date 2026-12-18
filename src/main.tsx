import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import App from './App';
import { LibraryProvider } from './state/library';
import { UiProvider } from './state/ui';
import { I18nProvider } from './i18n';
import { initFullscreen } from './lib/fullscreen';

initFullscreen();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LibraryProvider>
      <I18nProvider>
        <UiProvider>
          <App />
        </UiProvider>
      </I18nProvider>
    </LibraryProvider>
  </StrictMode>,
);
