export type CountryCode = string; // ADM0_A3

export interface Library {
  version: 1;
  settings: { defaultColor: string; theme?: 'dark' | 'light' };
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

export const DEFAULT_COLOR = '#7FB3D5';

export function emptyLibrary(): Library {
  return { version: 1, settings: { defaultColor: DEFAULT_COLOR }, countries: {}, places: [], photos: [] };
}
