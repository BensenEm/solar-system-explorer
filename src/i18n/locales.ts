// Keep in sync with `i18n.locales` in astro.config.mjs.
export const LOCALES = ['en', 'de', 'es', 'fr', 'id', 'pt'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

/** Names in their own language (shown in the language switcher). */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  id: 'Bahasa Indonesia',
  pt: 'Português',
};

/** Open Graph locale codes. */
export const OG_LOCALE: Record<Locale, string> = {
  en: 'en_US',
  de: 'de_DE',
  es: 'es_ES',
  fr: 'fr_FR',
  id: 'id_ID',
  pt: 'pt_PT',
};

export const isLocale = (s: string): s is Locale => (LOCALES as readonly string[]).includes(s);
