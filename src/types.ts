export type CountryCode = string; // ADM0_A3
export type Lang = 'en' | 'ru';

export interface Library {
  version: 1;
  settings: {
    /** @deprecated colors are automatic now (see autoCountryColor); kept so old libraries load */
    defaultColor?: string;
    theme?: 'dark' | 'light';
    /** UI + map label language; default 'en' */
    lang?: Lang;
  };
  /** color = user's own pick; auto = random color assigned when the country got its first pin */
  countries: Record<CountryCode, { color?: string; auto?: string }>;
  places: Place[];
  photos: Photo[];
}

export interface Place {
  id: string;
  name: string;
  country: CountryCode;
  lon: number;
  lat: number;
  cityId?: number;
  createdAt: string;
}

export interface Photo {
  id: string;
  placeId: string;
  file: string;
  thumb: string;
  takenAt: string | null;
  dateSource: 'exif' | 'file' | 'manual';
  originalName: string;
  width: number;
  height: number;
  addedAt: string;
  /** Stored as a viewing copy (≤3072 px JPEG, or the original kept because it was smaller). */
  compact?: boolean;
}

/**
 * Automatic country colors, ordered so that consecutive entries have clearly different hues
 * (countries get them in the order you first visited them, so neighbours on a trip differ).
 */
export const COUNTRY_PALETTE = [
  '#5B9BE6', // blue
  '#F2994A', // orange
  '#6FCF97', // green
  '#BB86FC', // purple
  '#F2C94C', // yellow
  '#EB5757', // red
  '#56CCF2', // sky
  '#F48FB1', // pink
  '#A3D977', // lime
  '#9B8CF2', // indigo
  '#4DD0C1', // teal
  '#E0A96D', // sand
];

/** Random palette color, preferring ones not already used by other countries. */
export function randomCountryColor(used: Iterable<string>): string {
  const taken = new Set([...used].map((c) => c.toLowerCase()));
  const free = COUNTRY_PALETTE.filter((c) => !taken.has(c.toLowerCase()));
  const pool = free.length ? free : COUNTRY_PALETTE;
  return pool[Math.floor(Math.random() * pool.length)];
}

/** Fallback color for the n-th visited country (0-based visit order) when none is stored. */
export function autoCountryColor(visitIndex: number): string {
  const n = COUNTRY_PALETTE.length;
  return COUNTRY_PALETTE[((visitIndex % n) + n) % n];
}

export function emptyLibrary(): Library {
  return { version: 1, settings: {}, countries: {}, places: [], photos: [] };
}
