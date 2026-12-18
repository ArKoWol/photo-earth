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
  countries: Record<CountryCode, { color?: string }>;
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

/** Automatic color for the n-th visited country (0-based visit order). */
export function autoCountryColor(visitIndex: number): string {
  const n = COUNTRY_PALETTE.length;
  return COUNTRY_PALETTE[((visitIndex % n) + n) % n];
}

export function emptyLibrary(): Library {
  return { version: 1, settings: {}, countries: {}, places: [], photos: [] };
}
