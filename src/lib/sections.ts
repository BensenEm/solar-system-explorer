/**
 * The page "categories" (sections), in display order. Labels are UI strings `section.<id>`.
 *
 * A section appears on an object page only when that object has content for it. There is deliberately NO mapping of
 * sections to object types (star / planet / moon / manmade / unknown) here: it is decided separately, per type, and is
 * enforced (if at all) by the validator rather than by this list.
 *
 * kind:
 *   prose    markdown from the locale text file: text.sections[id]
 *   stats    key facts from data.yml, grouped by `FACTS[key].group === id`
 *   compare  derived: facts flagged `vsEarth` as a ratio to Earth's value (hidden on Earth itself)
 *   missions data.missions[] with notes from text.missions[missionId]
 *   related  data.related[] as cards (parent, moons, neighbours)
 *   sources  data.sources[], always last
 */
export const SECTIONS = [
  { id: 'overview', kind: 'prose' },
  { id: 'numbers', kind: 'stats' },
  { id: 'compare', kind: 'compare' },
  { id: 'orbit', kind: 'stats' },
  { id: 'surface', kind: 'prose' },
  { id: 'atmosphere', kind: 'prose' },
  { id: 'neighbours', kind: 'related' },
  { id: 'exploration', kind: 'missions' },
  { id: 'history', kind: 'prose' },
  { id: 'mysteries', kind: 'prose' },
  { id: 'sources', kind: 'sources' },
] as const;

export type SectionId = (typeof SECTIONS)[number]['id'];
export const SECTION_IDS = SECTIONS.map((s) => s.id) as SectionId[];

/** Section ids whose body is markdown in the text files. */
export const PROSE_IDS = SECTIONS.filter((s) => s.kind === 'prose').map((s) => s.id) as string[];
