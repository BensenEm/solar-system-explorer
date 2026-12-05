import { DEFAULT_LOCALE, type Locale } from './locales';
import en from './ui.en.json';

/**
 * UI strings: src/i18n/ui.<locale>.json, flat key -> string. Missing locale files or keys fall back to English.
 * `{name}` placeholders are filled from `vars`.
 */
type Dict = Record<string, string>;
const files = import.meta.glob<Dict>('./ui.*.json', { eager: true, import: 'default' });
const dicts: Partial<Record<Locale, Dict>> = {};
for (const [path, dict] of Object.entries(files)) {
  const m = /ui\.([a-z]+)\.json$/.exec(path);
  if (m) dicts[m[1] as Locale] = dict;
}

/** True when this locale has its own UI dictionary (otherwise the page is English fallback). */
export const hasUi = (lang: Locale) => lang === DEFAULT_LOCALE || !!dicts[lang];

export function useT(lang: Locale) {
  const d = dicts[lang] ?? {};
  return (key: string, vars: Record<string, string | number> = {}): string => {
    const raw = d[key] ?? (en as Dict)[key];
    if (raw === undefined) throw new Error(`Missing UI string: ${key}`);
    return raw.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`));
  };
}

export type T = ReturnType<typeof useT>;
