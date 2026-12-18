import { useEffect, useState } from 'react';
import { useLibrary } from './state/library';
import Globe from './components/Globe';
import Sidebar from './components/Sidebar';
import PlacePanel from './components/PlacePanel';
import CountryGallery from './components/CountryGallery';
import SettingsDialog from './components/SettingsDialog';

export default function App() {
  const { lib } = useLibrary();
  const theme = lib.settings.theme ?? 'dark';
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  return (
    <div className="app">
      <Globe />
      <Sidebar onOpenSettings={() => setSettingsOpen(true)} />
      <PlacePanel />
      <CountryGallery />
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
