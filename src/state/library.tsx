import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { autoCountryColor, randomCountryColor, emptyLibrary, type Lang, type CountryCode, type Library, type Photo, type Place } from '../types';
import { getStore } from '../store';
import { importPhotos, compressLibrary, storageInfo, type CompressResult, type StorageInfo } from '../lib/photos';

export interface LibraryApi {
  lib: Library;
  loaded: boolean;
  addPlace(p: Omit<Place, 'id' | 'createdAt'> & Partial<Pick<Place, 'id' | 'createdAt'>>): Place;
  updatePlace(id: string, patch: Partial<Omit<Place, 'id'>>): void;
  deletePlace(id: string): void;
  addPhotos(placeId: string, files: File[]): Promise<Photo[]>;
  updatePhoto(id: string, patch: Partial<Omit<Photo, 'id'>>): void;
  /** Like updatePhoto, but resolves only after the library is saved to disk. */
  commitPhoto(id: string, patch: Partial<Omit<Photo, 'id'>>): Promise<void>;
  /** Re-encode stored photos to ≤3072px JPEG copies (see lib/photos.ts). */
  compressPhotos(onProgress: (done: number, total: number) => void): Promise<CompressResult>;
  storageInfo(): Promise<StorageInfo>;
  /** Set manual date (ISO) → dateSource 'manual'. */
  setPhotoDate(id: string, takenAtIso: string | null): void;
  deletePhoto(id: string): void;
  setCountryColor(code: CountryCode, color: string | undefined): void;
  setDefaultColor(color: string): void;
  setTheme(theme: 'dark' | 'light'): void;
  setLang(lang: Lang): void;
}

const Ctx = createContext<LibraryApi | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const store = useMemo(() => getStore(), []);
  const [lib, setLib] = useState<Library>(emptyLibrary);
  const [loaded, setLoaded] = useState(false);
  const libRef = useRef(lib);
  libRef.current = lib;
  const dirty = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    store.load().then((l) => {
      if (cancelled) return;
      libRef.current = l;
      setLib(l);
      setLoaded(true);
    }).catch((e) => {
      console.error('load failed', e);
      setLoaded(true);
    });
    return () => { cancelled = true; };
  }, [store]);

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    if (!dirty.current) return Promise.resolve();
    dirty.current = false;
    return store.save(libRef.current).catch((e) => console.error('save failed', e));
  }, [store]);

  useEffect(() => {
    const onHide = () => { void flush(); };
    window.addEventListener('beforeunload', onHide);
    return () => window.removeEventListener('beforeunload', onHide);
  }, [flush]);

  /** Apply a change synchronously to libRef (so sequential actions compose) and schedule a save. */
  const mutate = useCallback((fn: (l: Library) => Library) => {
    const next = fn(libRef.current);
    libRef.current = next;
    setLib(next);
    dirty.current = true;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { void flush(); }, 300);
  }, [flush]);

  const api = useMemo<LibraryApi>(() => ({
    lib,
    loaded,
    addPlace(p) {
      const place: Place = { ...p, id: p.id ?? crypto.randomUUID(), createdAt: p.createdAt ?? new Date().toISOString() };
      mutate((l) => {
        let countries = l.countries;
        if (!countries[place.country]?.auto) {
          const used = visitedCountries(l).map((c) => countryColor(l, c));
          countries = { ...countries, [place.country]: { ...countries[place.country], auto: randomCountryColor(used) } };
        }
        return { ...l, countries, places: [...l.places, place] };
      });
      return place;
    },
    updatePlace(id, patch) {
      mutate((l) => ({ ...l, places: l.places.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
    },
    deletePlace(id) {
      const doomed = libRef.current.photos.filter((ph) => ph.placeId === id);
      mutate((l) => ({
        ...l,
        places: l.places.filter((p) => p.id !== id),
        photos: l.photos.filter((ph) => ph.placeId !== id),
      }));
      for (const ph of doomed) void store.deletePhoto(ph);
    },
    async addPhotos(placeId, files) {
      const photos = await importPhotos(store, placeId, files);
      if (photos.length) mutate((l) => ({ ...l, photos: [...l.photos, ...photos] }));
      return photos;
    },
    updatePhoto(id, patch) {
      mutate((l) => ({ ...l, photos: l.photos.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
    },
    async commitPhoto(id, patch) {
      mutate((l) => ({ ...l, photos: l.photos.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
      await flush();
    },
    compressPhotos(onProgress) {
      return compressLibrary(store, libRef.current, onProgress, async (id, patch) => {
        mutate((l) => ({ ...l, photos: l.photos.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
        await flush();
      });
    },
    storageInfo() {
      return storageInfo(store, libRef.current);
    },
    setPhotoDate(id, takenAtIso) {
      mutate((l) => ({
        ...l,
        photos: l.photos.map((p) => (p.id === id ? { ...p, takenAt: takenAtIso, dateSource: 'manual' } : p)),
      }));
    },
    deletePhoto(id) {
      const ph = libRef.current.photos.find((p) => p.id === id);
      mutate((l) => ({ ...l, photos: l.photos.filter((p) => p.id !== id) }));
      if (ph) void store.deletePhoto(ph);
    },
    setCountryColor(code, color) {
      mutate((l) => {
        const countries = { ...l.countries };
        if (color) countries[code] = { ...countries[code], color };
        else if (countries[code]?.auto) countries[code] = { auto: countries[code].auto };
        else delete countries[code];
        return { ...l, countries };
      });
    },
    setLang(lang) {
      mutate((l) => ({ ...l, settings: { ...l.settings, lang } }));
    },
    setTheme(theme) {
      mutate((l) => ({ ...l, settings: { ...l.settings, theme } }));
    },
    setDefaultColor(color) {
      mutate((l) => ({ ...l, settings: { ...l.settings, defaultColor: color } }));
    },
  }), [lib, loaded, mutate, flush, store]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useLibrary(): LibraryApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useLibrary must be used within LibraryProvider');
  return v;
}

// ---- selectors ----

export function visitedCountries(lib: Library): CountryCode[] {
  return [...new Set(lib.places.map((p) => p.country))];
}

function photoTime(p: Photo): number {
  return p.takenAt ? Date.parse(p.takenAt) : Date.parse(p.addedAt);
}

function byDate(a: Photo, b: Photo): number {
  return photoTime(a) - photoTime(b);
}

export function photosForPlace(lib: Library, placeId: string): Photo[] {
  return lib.photos.filter((p) => p.placeId === placeId).sort(byDate);
}

export function photosForCountry(lib: Library, code: CountryCode): Photo[] {
  const ids = new Set(lib.places.filter((p) => p.country === code).map((p) => p.id));
  return lib.photos.filter((p) => ids.has(p.placeId)).sort(byDate);
}

export function countryColor(lib: Library, code: CountryCode): string {
  const stored = lib.countries[code];
  if (stored?.color) return stored.color;
  if (stored?.auto) return stored.auto;
  const i = visitedCountries(lib).indexOf(code);
  return autoCountryColor(i < 0 ? visitedCountries(lib).length : i);
}
