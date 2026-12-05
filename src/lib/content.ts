import { getCollection, type CollectionEntry } from 'astro:content';
import { DEFAULT_LOCALE, LOCALES, type Locale } from '../i18n/locales';
import { hasUi } from '../i18n';

export type ObjectData = CollectionEntry<'objects'>['data'];
export type TextData = CollectionEntry<'text'>['data'];

export interface SpaceObject {
  id: string;
  data: ObjectData;
  /** locale -> text, only for the locales that exist */
  texts: Partial<Record<Locale, TextData>>;
}

export interface Content {
  objects: SpaceObject[];
  byId: Map<string, SpaceObject>;
}

/**
 * Loads every object with its texts and validates cross-references, so a broken link fails the build instead of
 * shipping: English text must exist, `parent`/`related` must be real objects, fact sources and mission notes must resolve.
 */
export async function loadAll(): Promise<Content> {
  const [objs, texts] = await Promise.all([getCollection('objects'), getCollection('text')]);
  const objects: SpaceObject[] = objs.map((o) => ({ id: o.id, data: o.data, texts: {} }));
  const byId = new Map(objects.map((o) => [o.id, o]));

  for (const t of texts) {
    const [id, lang] = t.id.split('/');
    const o = byId.get(id);
    if (!o) throw new Error(`content/text/${t.id}: no matching content/objects/${id}/data.yml`);
    if (!(LOCALES as readonly string[]).includes(lang)) throw new Error(`content/text/${t.id}: "${lang}" is not a locale`);
    o.texts[lang as Locale] = t.data;
  }

  for (const o of objects) {
    const where = `object "${o.id}"`;
    const en = o.texts[DEFAULT_LOCALE];
    if (!en) throw new Error(`${where}: missing English text (content/text/${o.id}/en.yml)`);
    for (const ref of [o.data.parent, ...o.data.related]) {
      if (ref && !byId.has(ref)) throw new Error(`${where}: unknown object "${ref}" in parent/related`);
    }
    const srcIds = new Set(o.data.sources.map((s) => s.id));
    for (const [k, f] of Object.entries(o.data.facts)) {
      if (f.src && !srcIds.has(f.src)) throw new Error(`${where}: fact ${k} cites unknown source "${f.src}"`);
    }
    for (const m of o.data.missions) {
      if (!en.missions[m.id]) throw new Error(`${where}: mission "${m.id}" has no note in the English text`);
    }
  }
  objects.sort((a, b) => a.id.localeCompare(b.id));
  return { objects, byId };
}

/** Text for a locale, falling back to English. `fallback` is true when the page is not (fully) in the requested language. */
export function pickText(o: SpaceObject, lang: Locale): { text: TextData; fallback: boolean } {
  const own = o.texts[lang];
  if (own) return { text: own, fallback: !hasUi(lang) };
  return { text: o.texts[DEFAULT_LOCALE]!, fallback: true };
}

/** Locales that have real (non-fallback) text for this object. Used for hreflang. */
export function availableLocales(o: SpaceObject): Locale[] {
  return LOCALES.filter((l) => !!o.texts[l] && hasUi(l));
}

export const CATEGORY_ORDER = ['star', 'planet', 'moon', 'manmade', 'unknown'] as const;
