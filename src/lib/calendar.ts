/**
 * Year formatting and calendar equivalents (TD-1, L-3, L-4).
 * A Gregorian year straddles two Solar Hijri and two Lunar Hijri years, so the
 * equivalents are ranges: 1919 CE · 1297–98 SH · 1337–38 AH.
 */
export type CalendarLocale = "en" | "fa";

const numberLocale = { en: "en-US", fa: "fa-IR" } as const;

/*
 * Intl formatters are expensive to build (tens of microseconds each) and a render formats hundreds
 * of years, so each one is built once and reused. Building them per call made every step of the
 * year slider create 300–600 formatters, which was most of a 50–70 ms long task on a mid-range phone.
 */
const numberFormats = new Map<string, Intl.NumberFormat>();
function numberFormat(locale: CalendarLocale, twoDigits = false): Intl.NumberFormat {
  const key = `${locale}|${twoDigits}`;
  let format = numberFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(numberLocale[locale], { useGrouping: false, ...(twoDigits ? { minimumIntegerDigits: 2 } : {}) });
    numberFormats.set(key, format);
  }
  return format;
}

const calendarFormats = new Map<string, Intl.DateTimeFormat>();

export function formatNumber(n: number, locale: CalendarLocale): string {
  return numberFormat(locale).format(n);
}

function yearIn(calendar: "persian" | "islamic-umalqura", date: Date): number {
  let format = calendarFormats.get(calendar);
  if (!format) {
    format = new Intl.DateTimeFormat(`en-US-u-ca-${calendar}-nu-latn`, { year: "numeric", timeZone: "UTC" });
    calendarFormats.set(calendar, format);
  }
  const parts = format.formatToParts(date);
  return Number(parts.find((p) => p.type === "year")?.value);
}

export type YearRange = { from: number; to: number };

/** Solar and Lunar Hijri years overlapping a Gregorian year. Null before the Hijra or for BCE years. */
export function hijriEquivalents(year: number): { sh: YearRange; ah: YearRange } | null {
  if (year < 623) return null;
  const first = new Date(Date.UTC(year, 0, 1));
  const last = new Date(Date.UTC(year, 11, 31));
  return {
    sh: { from: yearIn("persian", first), to: yearIn("persian", last) },
    ah: { from: yearIn("islamic-umalqura", first), to: yearIn("islamic-umalqura", last) },
  };
}

/** "1297–98" / "۱۲۹۷–۹۸"; a single year when both ends match. */
export function formatYearRange(range: YearRange, locale: CalendarLocale): string {
  const from = formatNumber(range.from, locale);
  if (range.from === range.to) return from;
  const sameCentury = Math.floor(range.from / 100) === Math.floor(range.to / 100);
  const to = sameCentury
    ? numberFormat(locale, true).format(range.to % 100)
    : formatNumber(range.to, locale);
  return `${from}–${to}`;
}

/** The bare year number; BCE years lose their sign (the caller adds the era label). */
export function formatYear(year: number, locale: CalendarLocale): string {
  return formatNumber(Math.abs(year), locale);
}

/**
 * The Persian UI leads with the Solar Hijri year (L-4). A Gregorian year straddles two of them, so
 * the headline is the one in force on 1 July, which is always `year − 621`. The two directions
 * therefore round-trip exactly, which the year field relies on.
 */
export const SOLAR_HIJRI_OFFSET = 621;

/** The Solar Hijri headline year, or null before the Hijra (and for BCE years). */
export function solarHijriYear(year: number): number | null {
  return year < 623 ? null : year - SOLAR_HIJRI_OFFSET;
}

export type Headline = { calendar: "ce" | "sh"; value: number };

/** What the year field shows: Solar Hijri in the Persian UI where it exists, Gregorian otherwise. */
export function headlineYear(year: number, locale: CalendarLocale): Headline {
  const sh = locale === "fa" ? solarHijriYear(year) : null;
  return sh === null ? { calendar: "ce", value: year } : { calendar: "sh", value: sh };
}

/*
 * One place decides how a year is written, so the dock, lanes, cards and axes agree (L-4).
 * English shows Gregorian. Persian shows Solar Hijri, with the Gregorian equivalent as secondary
 * text where there is room. Data, URLs and positions on the tracks stay Gregorian throughout.
 */

const ERA = { en: { bce: "BCE", ce: "CE" }, fa: { bce: "پ.م", ce: "م" } } as const;

/**
 * The era a year has to be written with: always before the Common Era, and in the centuries where a
 * bare number would be misread. In Persian those are the years before the Hijra, which are Gregorian.
 */
export function eraMark(year: number, locale: CalendarLocale): string | null {
  if (year < 0) return ERA[locale].bce;
  return year < (locale === "fa" ? 623 : 1000) ? ERA[locale].ce : null;
}

/** A year in the UI's primary calendar: "1919", "۱۲۹۸", "500 BCE". */
export function displayYear(year: number, locale: CalendarLocale): string {
  const sh = locale === "fa" ? solarHijriYear(year) : null;
  if (sh !== null) return formatNumber(sh, locale);
  const era = eraMark(year, locale);
  return era ? `${formatYear(year, locale)} ${era}` : formatYear(year, locale);
}

export type YearSpan = { start: number; end: number | null };

/** "1919–1925", "1919", or "۱۲۹۸–۱۳۰۴"; `present` stands for an open end. */
export function displayRange(span: YearSpan, locale: CalendarLocale, present: string): string {
  const y = (v: number | null) => (v === null ? present : displayYear(v, locale));
  if (span.start === span.end) return y(span.start);
  // "522–486 BCE", not "522 BCE–486 BCE": one era mark when both ends share it.
  const era = span.end === null ? null : eraMark(span.start, locale);
  if (era && era === eraMark(span.end!, locale) && solarHijriYear(span.start) === null && solarHijriYear(span.end!) === null)
    return `${formatYear(span.start, locale)}–${formatYear(span.end!, locale)} ${era}`;
  return `${y(span.start)}–${y(span.end)}`;
}

/** The Gregorian equivalent shown beside a Solar Hijri range, or null when it would repeat the primary. */
export function gregorianRange(span: YearSpan, locale: CalendarLocale, present: string): string | null {
  if (locale !== "fa" || span.start < 623) return null;
  const y = (v: number | null) => (v === null ? present : formatYear(v, locale));
  return span.start === span.end ? y(span.start) : `${y(span.start)}–${y(span.end)}`;
}

/**
 * Tick marks for an axis. Each sits at a Gregorian position; in the Persian UI the value is the
 * Solar Hijri year that position stands for, so the labels land on round Solar Hijri numbers.
 */
export function tickPositions(view: { from: number; to: number }, step: number, locale: CalendarLocale) {
  const offset = locale === "fa" && view.from >= 623 ? SOLAR_HIJRI_OFFSET : 0;
  const ticks: { pos: number; value: number }[] = [];
  for (let v = Math.ceil((view.from - offset) / step) * step; v + offset <= view.to + 1; v += step)
    ticks.push({ pos: v + offset, value: v });
  return ticks;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dateFormats = new Map<string, Intl.DateTimeFormat>();
function dateFormat(tag: string): Intl.DateTimeFormat {
  let format = dateFormats.get(tag);
  if (!format) {
    format = new Intl.DateTimeFormat(tag, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    dateFormats.set(tag, format);
  }
  return format;
}

/**
 * Exact dates for something shorter than a year, where the year alone says too little:
 * "20 March – 8 July 1815". Persian gives the Solar Hijri dates first and the Gregorian ones as
 * secondary. Null unless both ends are known to the day.
 */
export function exactRange(
  start: string | undefined,
  end: string | undefined,
  locale: CalendarLocale,
): { primary: string; secondary: string | null } | null {
  if (!start || !end || !DAY.test(start) || !DAY.test(end)) return null;
  const [from, to] = [new Date(`${start}T00:00:00Z`), new Date(`${end}T00:00:00Z`)];
  const range = (tag: string) => sameSpaces(dateFormat(tag).formatRange(from, to));
  if (locale === "en") return { primary: range("en-GB"), secondary: null };
  return { primary: range("fa-IR-u-ca-persian"), secondary: range("fa-IR-u-ca-gregory") };
}

/**
 * ICU versions disagree on the spaces around a range's dash: Node 25 (ICU 77) writes thin spaces,
 * "20 March\u2009–\u20098 July 1815", where browsers write ordinary ones. The page is rendered on the
 * server and again in the browser, so both must print the same text or React discards the server's.
 */
const sameSpaces = (text: string) => text.replace(/[\u2009\u202F\u00A0]/g, " ");
