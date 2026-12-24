/**
 * Rulers of the states the map draws before the chart begins (RANGE.from), keyed by the border
 * feature's id. The chart knows nothing of them: they name who reigned when the map is turned back.
 */
import { covers } from "./query";
import type { Localized } from "./schema";

export type OldRuler = { name: Localized; title?: Localized; start: number; end: number };
export type OldDynasty = {
  feature: string;
  name: Localized;
  start: number;
  end: number;
  title: Localized;
  source: { title: string; url: string };
  rulers: OldRuler[];
};
export type OldRulers = Record<string, OldDynasty[]>;

/** The dynasty drawn as this feature in the year, and who reigned then, if anyone is on record. */
export function oldReign(rulers: OldRulers, country: string, feature: string, year: number) {
  const dynasty = rulers[country]?.find((d) => d.feature === feature && covers(d, year)) ?? null;
  if (!dynasty) return null;
  const ruler = dynasty.rulers.find((r) => covers(r, year)) ?? null;
  return { dynasty, ruler, title: ruler ? (ruler.title ?? dynasty.title) : null };
}

/** Who reigned over the country in the year, in any of its dynasties: for the Meanwhile list. */
export function oldReignOf(rulers: OldRulers, country: string, year: number) {
  for (const dynasty of rulers[country] ?? []) {
    if (!covers(dynasty, year)) continue;
    const ruler = dynasty.rulers.find((r) => covers(r, year));
    if (ruler) return { dynasty, ruler, title: ruler.title ?? dynasty.title };
  }
  return null;
}

/** What is wrong with the file: each list in order, inside its dynasty, with no two reigns at once. */
export function checkOldRulers(rulers: OldRulers): string[] {
  const issues: string[] = [];
  for (const [country, dynasties] of Object.entries(rulers))
    for (const d of dynasties) {
      const at = `${country}/${d.feature}`;
      if (!(d.start < d.end)) issues.push(`${at}: ends before it starts`);
      if (!d.name.en || !d.name.fa) issues.push(`${at}: needs a name in both languages`);
      if (!d.source.url.startsWith("https://")) issues.push(`${at}: needs a source`);
      d.rulers.forEach((r, i) => {
        if (!r.name.en || !r.name.fa) issues.push(`${at}[${i}]: needs a name in both languages`);
        if (!(r.start < r.end)) issues.push(`${at}[${i}] ${r.name.en}: ends before it starts`);
        if (r.start < d.start || r.end > d.end) issues.push(`${at}[${i}] ${r.name.en}: outside the dynasty`);
        const before = d.rulers[i - 1];
        if (before && r.start < before.end) issues.push(`${at}[${i}] ${r.name.en}: starts before ${before.name.en} ends`);
      });
    }
  return issues;
}
