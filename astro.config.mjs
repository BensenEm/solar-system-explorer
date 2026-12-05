import { defineConfig } from 'astro/config';

// Locales are listed in src/i18n/locales.ts too (kept in sync by hand: the config must stay plain JS).
export default defineConfig({
  site: 'https://solarsystemexplorer.com',
  trailingSlash: 'always',
  build: { format: 'directory' },
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'de', 'es', 'fr', 'id', 'pt'],
    routing: { prefixDefaultLocale: false },
  },
});
