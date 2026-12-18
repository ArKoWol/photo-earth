import { useEffect } from 'react';
import { useLibrary } from './state/library';
import Globe from './components/Globe';
import Sidebar from './components/Sidebar';
import PlacePanel from './components/PlacePanel';
import CountryGallery from './components/CountryGallery';

export default function App() {
  const { lib } = useLibrary();
  const theme = lib.settings.theme ?? 'dark';
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  return (
    <div className="app">
      <Globe />
      <Sidebar />
      <PlacePanel />
      <CountryGallery />
    </div>
  );
}
