import { DEFAULT_LOCALE, type Locale } from '../i18n/locales';

/** Route (without locale prefix), e.g. '' (home), 'objects', 'earth'. Always ends with a slash in the result. */
export function localePath(lang: Locale, route = ''): string {
  const prefix = lang === DEFAULT_LOCALE ? '' : `/${lang}`;
  const r = route.replace(/^\/+|\/+$/g, '');
  return `${prefix}/${r}${r ? '/' : ''}`;
}

/** Absolute URL for canonical/hreflang tags. */
export function absoluteUrl(site: URL | string | undefined, pathname: string): string {
  return new URL(pathname, site ?? 'https://solarsystemexplorer.com').href;
}
