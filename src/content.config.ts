import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { FACTS } from './lib/facts';
import { PROSE_IDS } from './lib/sections';

/**
 * Two collections per object, split so numbers are written once and text once per language:
 *
 *   src/content/objects/<id>/data.yml     language-neutral: category, facts, missions, related, sources   (id = <id>)
 *   src/content/text/<id>/<locale>.yml    translatable text: name, summary, markdown sections           (id = <id>/<locale>)
 *
 * <id> equals the object id used by the 3D explorer (public/js/main.js OBJECTS).
 */

const idList = z.array(z.string().regex(/^[a-z0-9-]+$/)).default([]);

const objects = defineCollection({
  loader: glob({ pattern: '*/data.yml', base: './src/content/objects', generateId: ({ entry }) => entry.split('/')[0] }),
  schema: z.object({
    category: z.enum(['star', 'planet', 'moon', 'manmade', 'unknown']),
    parent: z.string().optional(),
    /** stub: placeholder; draft: written, not fact-checked; reviewed: checked against its sources */
    status: z.enum(['stub', 'draft', 'reviewed']),
    updated: z.coerce.date(),
    facts: z
      .record(z.string(), z.object({ v: z.number(), src: z.string().optional() }))
      .default({})
      .refine((f) => Object.keys(f).every((k) => k in FACTS), {
        message: `unknown fact key (allowed: ${Object.keys(FACTS).join(', ')})`,
      }),
    missions: z
      .array(
        z.object({
          id: z.string().regex(/^[a-z0-9-]+$/),
          /** proper name, not translated */
          name: z.string(),
          from: z.number().int(),
          to: z.number().int().optional(),
          type: z.enum(['flyby', 'orbiter', 'impactor', 'lander', 'rover', 'crewed', 'sample', 'station']),
          status: z.enum(['active', 'completed', 'lost', 'planned']),
          agency: z.string().optional(),
        }),
      )
      .default([]),
    related: idList,
    sources: z
      .array(z.object({ id: z.string(), title: z.string(), url: z.string().url(), license: z.string() }))
      .default([]),
  }),
});

const text = defineCollection({
  loader: glob({ pattern: '*/*.yml', base: './src/content/text', generateId: ({ entry }) => entry.replace(/\.ya?ml$/, '') }),
  schema: z.object({
    name: z.string(),
    /** short type line, e.g. "Terrestrial planet" */
    subtype: z.string().optional(),
    /** one or two sentences: hero text and meta description */
    summary: z.string(),
    /** markdown per prose section id (see src/lib/sections.ts) */
    sections: z
      .record(z.string(), z.string())
      .default({})
      .refine((s) => Object.keys(s).every((k) => PROSE_IDS.includes(k)), {
        message: `unknown section id (allowed: ${PROSE_IDS.join(', ')})`,
      }),
    /** one-line note per mission id (data.yml missions[].id) */
    missions: z.record(z.string(), z.string()).default({}),
  }),
});

export const collections = { objects, text };
