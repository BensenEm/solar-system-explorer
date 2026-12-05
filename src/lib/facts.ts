import type { Locale } from '../i18n/locales';

/**
 * Registry of the numeric facts an object can carry (data.yml `facts`). Numbers are language-neutral: they are stored once
 * in SI-ish units and formatted per locale here. Labels are UI strings `fact.<key>`.
 *
 * group   which stats section shows it ('numbers' | 'orbit')
 * unit    unit symbol (symbols are not translated)
 * fmt     'num' plain, 'sci' mantissa x 10^n, 'temp' Kelvin shown as degrees C with the K value
 * vsEarth also shown in "Compared to Earth" as a ratio to Earth's value
 */
export type FactDef = { group: 'numbers' | 'orbit'; unit: string; fmt: 'num' | 'sci' | 'temp'; vsEarth?: boolean };

export const FACTS: Record<string, FactDef> = {
  radiusKm: { group: 'numbers', unit: 'km', fmt: 'num', vsEarth: true },
  massKg: { group: 'numbers', unit: 'kg', fmt: 'sci', vsEarth: true },
  gravityMs2: { group: 'numbers', unit: 'm/s²', fmt: 'num', vsEarth: true },
  densityGcm3: { group: 'numbers', unit: 'g/cm³', fmt: 'num', vsEarth: true },
  escapeKms: { group: 'numbers', unit: 'km/s', fmt: 'num', vsEarth: true },
  meanTempK: { group: 'numbers', unit: 'K', fmt: 'temp' },
  rotationPeriodH: { group: 'numbers', unit: 'h', fmt: 'num' },
  axialTiltDeg: { group: 'numbers', unit: '°', fmt: 'num' },
  lengthM: { group: 'numbers', unit: 'm', fmt: 'num' },
  orbitSemiMajorKm: { group: 'orbit', unit: 'km', fmt: 'num' },
  altitudeKm: { group: 'orbit', unit: 'km', fmt: 'num' },
  perihelionAu: { group: 'orbit', unit: 'AU', fmt: 'num' },
  orbitPeriodDays: { group: 'orbit', unit: 'd', fmt: 'num' },
  orbitPeriodMin: { group: 'orbit', unit: 'min', fmt: 'num' },
  orbitSpeedKms: { group: 'orbit', unit: 'km/s', fmt: 'num' },
  eccentricity: { group: 'orbit', unit: '', fmt: 'num' },
  inclinationDeg: { group: 'orbit', unit: '°', fmt: 'num' },
};

const nf = (lang: Locale, v: number, digits = 4) =>
  new Intl.NumberFormat(lang, { maximumSignificantDigits: digits }).format(v);

/** Formatted value (HTML, may contain <sup>) with its unit. */
export function formatFact(lang: Locale, key: string, v: number): string {
  const def = FACTS[key];
  if (def.fmt === 'sci') {
    const exp = Math.floor(Math.log10(Math.abs(v)));
    const mant = v / 10 ** exp;
    return `${nf(lang, mant, 4)} × 10<sup>${exp}</sup>&nbsp;${def.unit}`;
  }
  if (def.fmt === 'temp') {
    const c = v - 273.15;
    return `${nf(lang, c, 3)}&nbsp;°C (${nf(lang, v, 3)}&nbsp;K)`;
  }
  return def.unit ? `${nf(lang, v)}&nbsp;${def.unit}` : nf(lang, v);
}

/** Ratio to the Earth value, e.g. "0.166×" (the surrounding wording is a UI string). */
export function formatRatio(lang: Locale, ratio: number): string {
  const digits = ratio >= 100 ? 3 : 2;
  return nf(lang, ratio, digits);
}
