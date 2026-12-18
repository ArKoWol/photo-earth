import type { FeatureCollection, Geometry } from 'geojson';
import type { CountryCode } from '../types';

export interface CountryProps { code: CountryCode; iso2: string | null; name_ru: string; name_en: string }
export interface CityProps { id: number; name: string; name_en: string; country: CountryCode; pop: number; cap: number }

export type CountriesFC = FeatureCollection<Geometry, CountryProps>;
export type CitiesFC = FeatureCollection<Geometry, CityProps>;

let countriesP: Promise<CountriesFC> | null = null;
let citiesP: Promise<CitiesFC> | null = null;
const names = new Map<CountryCode, string>();

/** Cached fetch of public/data/countries.geojson. Also fills the country-name index. */
export function loadCountries(): Promise<CountriesFC> {
  countriesP ??= fetch('/data/countries.geojson').then((r) => r.json() as Promise<CountriesFC>).then((fc) => {
    for (const f of fc.features) names.set(f.properties.code, f.properties.name_ru || f.properties.name_en);
    return fc;
  });
  return countriesP;
}

/** Cached fetch of public/data/cities.geojson (sorted by population desc). */
export function loadCities(): Promise<CitiesFC> {
  citiesP ??= fetch('/data/cities.geojson').then((r) => r.json() as Promise<CitiesFC>);
  return citiesP;
}

/** Russian country name (sync; returns the code until loadCountries() has resolved). */
export function countryName(code: CountryCode): string {
  return names.get(code) ?? code;
}
