import type { FeatureCollection, Geometry } from 'geojson';
import type { CountryCode, Lang } from '../types';
import { getLang, translate } from '../i18n';

export interface CountryProps { code: CountryCode; iso2: string | null; name_ru: string; name_en: string }
export interface CityProps { id: number; name: string; name_en: string; country: CountryCode; pop: number; cap: number }

export type CountriesFC = FeatureCollection<Geometry, CountryProps>;
export type CitiesFC = FeatureCollection<Geometry, CityProps>;

let countriesP: Promise<CountriesFC> | null = null;
let citiesP: Promise<CitiesFC> | null = null;
const cityById = new Map<number, CityProps>();
const names = new Map<CountryCode, { ru: string; en: string }>();

/** Cached fetch of public/data/countries.geojson. Also fills the country-name index. */
export function loadCountries(): Promise<CountriesFC> {
  countriesP ??= fetch('/data/countries.geojson').then((r) => r.json() as Promise<CountriesFC>).then((fc) => {
    for (const f of fc.features) names.set(f.properties.code, { ru: f.properties.name_ru || f.properties.name_en, en: f.properties.name_en || f.properties.name_ru });
    return fc;
  });
  return countriesP;
}

/** Cached fetch of public/data/cities.geojson (sorted by population desc). */
export function loadCities(): Promise<CitiesFC> {
  citiesP ??= fetch('/data/cities.geojson').then((r) => r.json() as Promise<CitiesFC>).then((fc) => {
    for (const f of fc.features) cityById.set(f.properties.id, f.properties);
    return fc;
  });
  return citiesP;
}

/** Country name in the given (default: current) language; returns the code until loadCountries() has resolved. */
export function countryName(code: CountryCode, lang: Lang = getLang()): string {
  return names.get(code)?.[lang] ?? code;
}

/** City name in the given (default: current) language. */
export function cityName(p: { name: string; name_en?: string }, lang: Lang = getLang()): string {
  return lang === 'en' && p.name_en ? p.name_en : p.name;
}

/**
 * Name to show for a place: places created from a city follow the UI language
 * (unless the user renamed them); others show their stored name. Sync; falls back to place.name until loadCities() resolved.
 */
export function placeDisplayName(p: { name: string; cityId?: number }, lang: Lang = getLang()): string {
  const c = p.cityId !== undefined ? cityById.get(p.cityId) : undefined;
  if (c && (p.name === c.name || p.name === c.name_en)) return cityName(c, lang);
  if (p.cityId === undefined && (p.name === 'New pin' || p.name === 'Новая метка')) return translate(lang, 'globe.newPlace');
  return p.name;
}
