import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { Lang } from '../types';
import { useLibrary } from '../state/library';
import { globe } from './globe';
import { panel } from './panel';

/**
 * Tiny i18n.
 *
 * Dictionaries live in per-area files (globe.ts = map/sidebar/search/settings entry point,
 * panel.ts = place card/galleries/viewer/confirm/settings dialog). Each exports
 * `{ en: {...}, ru: {...} }` with the SAME keys in both languages. Keys are namespaced
 * by convention ("sidebar.title", "panel.addPhotos") so the two files never collide.
 *
 * An entry is either a string with {var} placeholders, or a plural object keyed by
 * Intl.PluralRules categories ({ one, few, many, other }) — pass the count as `n`:
 *   t('sidebar.countries', { n: 3 })  // "3 countries" / "3 страны"
 */
export type Plural = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
export type Entry = string | Plural;
export type Dict = Record<string, Entry>;

const dicts: Record<Lang, Dict> = {
  en: { ...globe.en, ...panel.en },
  ru: { ...globe.ru, ...panel.ru },
};

const LOCALES: Record<Lang, string> = { en: 'en-US', ru: 'ru-RU' };

let currentLang: Lang = 'en';
/** Current language for non-React code (toasts, map helpers). */
export function getLang(): Lang {
  return currentLang;
}

export type Vars = Record<string, string | number>;

export function translate(lang: Lang, key: string, vars?: Vars): string {
  const entry = dicts[lang][key] ?? dicts.en[key];
  if (entry === undefined) {
    if (import.meta.env.DEV) console.warn(`[i18n] missing key "${key}"`);
    return key;
  }
  let s: string;
  if (typeof entry === 'string') s = entry;
  else {
    const n = Number(vars?.n ?? 0);
    const cat = new Intl.PluralRules(LOCALES[lang]).select(n);
    s = entry[cat] ?? entry.other;
  }
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Non-React translate using the current language. */
export function tr(key: string, vars?: Vars): string {
  return translate(currentLang, key, vars);
}

export interface I18n {
  lang: Lang;
  /** BCP-47 locale for Intl.DateTimeFormat / NumberFormat. */
  locale: string;
  t(key: string, vars?: Vars): string;
}

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const { lib } = useLibrary();
  const lang: Lang = lib.settings.lang ?? 'en';
  currentLang = lang;
  const value = useMemo<I18n>(
    () => ({ lang, locale: LOCALES[lang], t: (key, vars) => translate(lang, key, vars) }),
    [lang],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n outside I18nProvider');
  return v;
}
