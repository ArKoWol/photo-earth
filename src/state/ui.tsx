import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CountryCode } from '../types';

/**
 * Shared UI state between the globe/sidebar and the right-hand panels.
 * - selectedPlaceId: the place whose card (PlacePanel) is open.
 * - galleryCountry: country whose "all photos" gallery (CountryGallery) is open.
 * - flyTo: ask the globe to move the camera; the Globe component registers the handler.
 */
export interface UiApi {
  selectedPlaceId: string | null;
  selectPlace(id: string | null): void;
  galleryCountry: CountryCode | null;
  openCountryGallery(code: CountryCode | null): void;
  flyTo(lon: number, lat: number, zoom?: number): void;
  registerFlyTo(fn: ((lon: number, lat: number, zoom?: number) => void) | null): void;
}

const Ctx = createContext<UiApi | null>(null);

export function UiProvider({ children }: { children: ReactNode }) {
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [galleryCountry, setGalleryCountry] = useState<CountryCode | null>(null);
  const flyRef = useRef<((lon: number, lat: number, zoom?: number) => void) | null>(null);

  const selectPlace = useCallback((id: string | null) => {
    setSelectedPlaceId(id);
    if (id) setGalleryCountry(null);
  }, []);
  const openCountryGallery = useCallback((code: CountryCode | null) => {
    setGalleryCountry(code);
    if (code) setSelectedPlaceId(null);
  }, []);
  const flyTo = useCallback((lon: number, lat: number, zoom?: number) => flyRef.current?.(lon, lat, zoom), []);
  const registerFlyTo = useCallback((fn: UiApi['flyTo'] | null) => { flyRef.current = fn; }, []);

  const value = useMemo(
    () => ({ selectedPlaceId, selectPlace, galleryCountry, openCountryGallery, flyTo, registerFlyTo }),
    [selectedPlaceId, selectPlace, galleryCountry, openCountryGallery, flyTo, registerFlyTo],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useUi(): UiApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useUi outside UiProvider');
  return v;
}
