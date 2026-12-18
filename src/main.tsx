import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import App from './App';
import { LibraryProvider } from './state/library';
import { UiProvider } from './state/ui';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LibraryProvider>
      <UiProvider>
        <App />
      </UiProvider>
    </LibraryProvider>
  </StrictMode>,
);
