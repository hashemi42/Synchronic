/**
 * What a shared link says about itself (NF-6): the title, description and preview image of a
 * comparison URL such as /en?year=1919&lanes=iran,uk,russia. Server only.
 */
import { buildLaneModel, reignAt, wholeOf } from "@/components/timeline/model";
import { displayYear, type CalendarLocale } from "./calendar";
import { COMPARISON_WORDS, comparisonTitle, titleYear } from "./comparison";
import { getAllCountryFiles } from "./data/load";
import { periodsAt } from "./data/query";
import { laneColor } from "./lane-colors";
import { clampYear } from "./time";
import type { TimelineState } from "./url-params";

export type ShareLane = { id: string; country: string; color: string; state: string; ruler: string | null; title: string | null };

export type Share = {
  /** "Iran, United Kingdom and Russia in 1919" */
  title: string;
  /** One line per lane: "Iran: Qajar Iran, Ahmad Shah Qajar (Shah)". */
  description: string;
  /** "1919"; in Persian the Solar Hijri year, "۱۲۹۸". */
  year: string;
  /** The Gregorian year beside it in Persian, "۱۹۱۹ م"; null in English. */
  yearSecondary: string | null;
  /** "+2 more" when lanes are left out of the image. */
  moreText: string | null;
  lanes: ShareLane[];
  /** Lanes not shown in the image. */
  more: number;
  anchor: string | null;
};

export const MAX_IMAGE_LANES = 4;

export function describeComparison(state: TimelineState, locale: CalendarLocale): Share | null {
  const words = COMPARISON_WORDS[locale];
  // A link can carry a year of the map from before the chart begins.
  state = { ...state, year: clampYear(state.year) };
  const files = new Map(getAllCountryFiles().map((f) => [f.country.id, f]));
  const models = state.lanes.filter((id) => files.has(id)).map((id) => buildLaneModel(files.get(id)!));
  if (models.length === 0) return null;

  // The anchor's lane leads, as on the page (IN-9).
  const anchored = state.anchor
    ? models.find((m) => m.reigns.some((r) => r.person === state.anchor && r.start !== r.end))
    : undefined;
  const ordered = anchored ? [anchored, ...models.filter((m) => m !== anchored)] : models;

  const lanes: ShareLane[] = ordered.map((m) => {
    const { main } = periodsAt(m.file, state.year);
    const st = main?.state ? m.states.get(main.state) : undefined;
    const reign = reignAt(m, state.year);
    return {
      id: m.file.country.id,
      country: m.file.country.name[locale],
      color: laneColor(m.file.country.id),
      state: main?.label?.[locale] ?? st?.name[locale] ?? main?.note?.[locale] ?? "",
      ruler: reign ? (m.persons.get(reign.person)?.name[locale] ?? reign.person) : null,
      title: reign ? reign.title[locale] : null,
    };
  });

  const names = lanes.map((l) => l.country);
  let anchor: string | null = null;
  let reign: { start: number; end: number | null } | null = null;
  if (anchored && state.anchor) {
    const found = anchored.reigns.find((r) => r.person === state.anchor && r.start !== r.end)!;
    anchor = anchored.persons.get(found.person)?.name[locale] ?? found.person;
    reign = wholeOf(found);
  }
  const title = comparisonTitle(names, state.year, locale, anchor && reign ? { name: anchor, ...reign } : null);
  const year = titleYear(state.year, locale);

  const description = lanes
    .map((l) => `${l.country}: ${[l.state, l.ruler ? `${l.ruler}${l.title ? ` (${l.title})` : ""}` : words.noRuler].filter(Boolean).join(locale === "fa" ? "، " : ", ")}`)
    .join(locale === "fa" ? " · " : " · ");

  return {
    title,
    description,
    year: displayYear(state.year, locale),
    yearSecondary: year.secondary,
    moreText: lanes.length > MAX_IMAGE_LANES ? words.more(lanes.length - MAX_IMAGE_LANES) : null,
    lanes: lanes.slice(0, MAX_IMAGE_LANES),
    more: Math.max(lanes.length - MAX_IMAGE_LANES, 0),
    anchor,
  };
}
