/**
 * How a comparison names itself, in one place: the page's heading, the browser tab's title and a
 * shared link's preview (NF-6) all read "Iran, United Kingdom, and Russia in 1919". Pure, so the
 * server and the browser share it.
 */
import { displayRange, displayYear, formatYear, solarHijriYear, type CalendarLocale } from "./calendar";

export type ComparisonWords = {
  /** The word between the countries and the year: "in", "در". */
  in: string;
  inYear: (countries: string, year: string) => string;
  duringReign: (countries: string, name: string, years: string) => string;
  noRuler: string;
  present: string;
  ce: string;
  more: (n: number) => string;
  /** The map before the chart's first year, when no lane has a ruler on record. */
  world: string;
};

export const COMPARISON_WORDS: Record<CalendarLocale, ComparisonWords> = {
  en: {
    in: "in",
    inYear: (c, y) => `${c} in ${y}`,
    duringReign: (c, n, y) => `${c} during the reign of ${n} (${y})`,
    noRuler: "no single head of state",
    present: "today",
    ce: "CE",
    more: (n) => `+${n} more`,
    world: "The world",
  },
  fa: {
    in: "در",
    inYear: (c, y) => `${c} در ${y}`,
    duringReign: (c, n, y) => `${c} در دوران ${n} (${y})`,
    noRuler: "بدون فرمانروای واحد",
    present: "اکنون",
    ce: "م",
    more: (n) => `+${n.toLocaleString("fa-IR")} کشور دیگر`,
    world: "جهان",
  },
};

const englishList = new Intl.ListFormat("en", { type: "conjunction" });

/**
 * "Iran, United Kingdom, and Russia"; Persian lists take no comma before "و": "ایران، بریتانیا و روسیه".
 * Persian never goes through the English formatter, not even for one name: Safari's wraps a
 * right-to-left name in bidi isolates, so its heading would differ from the server's.
 */
export function countryList(names: string[], locale: CalendarLocale): string {
  if (locale !== "fa") return englishList.format(names);
  return names.length > 1 ? `${names.slice(0, -1).join("، ")} و ${names.at(-1)}` : (names[0] ?? "");
}

/** The year a title writes: "1919"; in Persian the Solar Hijri year with the Gregorian one after it. */
export function titleYear(year: number, locale: CalendarLocale): { primary: string; secondary: string | null; text: string } {
  const sh = locale === "fa" ? solarHijriYear(year) : null;
  const primary = displayYear(year, locale);
  const secondary = sh !== null ? `${formatYear(year, locale)} ${COMPARISON_WORDS[locale].ce}` : null;
  return { primary, secondary, text: secondary ? `${primary} (${secondary})` : primary };
}

/** "Iran and United Kingdom in 1919", or "… during the reign of Ahmad Shah Qajar (1909–1925)". */
export function comparisonTitle(
  names: string[],
  year: number,
  locale: CalendarLocale,
  anchor?: { name: string; start: number; end: number | null } | null,
): string {
  const words = COMPARISON_WORDS[locale];
  const list = countryList(names, locale);
  if (anchor) return words.duringReign(list, anchor.name, displayRange(anchor, locale, words.present));
  return words.inYear(list, titleYear(year, locale).text);
}
