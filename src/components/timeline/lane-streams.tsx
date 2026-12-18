"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { displayRange, exactRange, gregorianRange, type CalendarLocale } from "@/lib/calendar";
import { FlagImage } from "@/components/flag-image";
import { flagFor, noFlagsFor, termAt } from "@/lib/data/query";
import type { LanePeriod } from "@/lib/data/schema";
import type { Range } from "@/lib/time";
import { besideModel, createScale, type LaneModel } from "./model";
import { bandSummary } from "./state-card";
import { inWindow, isCurrent, rowsIn, streamEnd, streamSpan, type Stream, type StreamLayout } from "./streams";
import { streamFonts, textWidth, useFontsVersion } from "./text-fit";

/** One row of streams. A stream of the year is 17 px tall, any other 7 px; each is pressed in a 24 px band (WCAG 2.5.8). */
export const STREAM_ROW = 24;
/** The space between the state band and the first row of streams, which a joiner line crosses. */
export const STREAM_GAP = 4;

/** Inside a stream of the year: its padding, the space between its parts, and its flag in a mount. */
const PAD = 5;
const GAP = 5;
const FLAG = 19;
/** On a rival's hatching, words sit on a chip of wash this much wider than they are. */
const CHIP = 6;
/** A name printed outside its stream keeps this far from it, and from anything else in its row. */
const OUT = 6;
const CLEAR = 6;

type Parts = { flag: boolean; head: boolean };
type Label = { side: "after" | "before"; head: boolean; width: number };

type Props = {
  model: LaneModel;
  layout: StreamLayout;
  year: number;
  range: Range;
  locale: CalendarLocale;
  withheld: readonly string[];
  /** The track's width in pixels; null until measured (on the server and while hydrating). */
  trackWidth: number | null;
  /** The card that is open, by key, and the dialog's id. */
  openKey: string | null;
  cardId: string;
  onPreview: (key: string) => void;
  onLeave: () => void;
  onPress: (key: string) => void;
};

export const streamKey = (s: Stream) => `s${s.index}`;

/** What a stream is called: its consensus label where it has one (§7.3), else its state's name. */
export function streamName(model: LaneModel, period: LanePeriod, locale: CalendarLocale) {
  const state = period.state ? model.states.get(period.state) : undefined;
  return period.label?.[locale] ?? state?.name[locale] ?? "";
}

/** Who headed a beside state in the year: its head of state, or its leader where that is all it has. */
export function besideHead(model: LaneModel, period: LanePeriod, year: number, locale: CalendarLocale) {
  if (!period.state) return null;
  const term = termAt(model.file, period.state, year) ?? termAt(model.file, period.state, year, "leader");
  return term ? (model.persons.get(term.person)?.name[locale] ?? term.person) : null;
}

/**
 * The parallel states and rival governments of a lane, each a stream under the state band, one row
 * per state (stage A2). A stream of the year is printed at full height with its flag, name and head
 * of state, each shown whole or not at all; the others are thin. Rivals are hatched. A rival that
 * becomes the lane's main state is joined to the band where it does. Pressing or hovering a stream
 * opens its state's card, as a band does.
 */
export function LaneStreams({ model, layout, year, range, locale, withheld, trackWidth, openKey, cardId, onPreview, onLeave, onPress }: Props) {
  const t = useTranslations("lane");
  const tAll = useTranslations();
  const fontsVersion = useFontsVersion();
  const { file } = model;
  // What a stream's button says after its name and years, as a band's does: how many held each office.
  const summaries = useMemo(
    () =>
      new Map(
        layout.streams.map((s) => [s.index, s.period.state ? bandSummary(besideModel(model, s.period.state), s.period, tAll, locale) : null]),
      ),
    [layout, model, tAll, locale],
  );
  const rows = rowsIn(layout, range);
  if (rows.length === 0) return null;

  const scale = createScale(range);
  const shown = layout.streams.filter((s) => inWindow(s.period, range));
  const present = t("present");
  const sep = locale === "fa" ? "، " : ", ";
  const yearsOf = (p: LanePeriod) => {
    // A government of a few months has its dates, not one bare year (the Hundred Days).
    const exact = p.start === p.end ? exactRange(p.exactStart, p.exactEnd, locale) : null;
    if (exact) return exact.secondary ? `${exact.primary} (${exact.secondary} ${t("ceShort")})` : exact.primary;
    const g = gregorianRange(p, locale, present);
    return g ? `${displayRange(p, locale, present)} (${g} ${t("ceShort")})` : displayRange(p, locale, present);
  };
  const rowOf = (s: Stream) => rows.indexOf(s.row);
  const xOf = (y: number) => (trackWidth === null ? 0 : (scale.pct(y) / 100) * trackWidth);
  const left = (s: Stream) => xOf(Math.max(s.period.start, range.from));
  const right = (s: Stream) => xOf(Math.min(streamEnd(s.period), range.to + 1));

  // Fit or drop, once the faces are loaded and the track is measured. A stream of the year holds its
  // name, then its flag, then its head, as far as each fits whole. A stream too short for its name
  // prints it outside, after it or else before it, where its row is free; so does a rival of another
  // year, so that the Hundred Days and Free France are named. Joiners and other names are kept clear of.
  const fonts = fontsVersion > 0 && trackWidth !== null ? streamFonts(locale) : null;
  const parts = new Map<number, Parts>();
  const labels = new Map<number, Label>();
  if (fonts && trackWidth !== null) {
    const taken = new Map<number, [number, number][]>(rows.map((r) => [r, []]));
    for (const s of shown) taken.get(s.row)!.push([left(s), right(s)]);
    for (const s of shown) {
      if (!s.joins || s.period.end === null || s.period.end > range.to + 1) continue;
      const x = xOf(s.period.end);
      for (const r of rows.slice(0, rowOf(s))) taken.get(r)!.push([x - 1, x + 1]);
    }
    const free = ([from, to]: [number, number], row: number) =>
      from >= 0 && to <= trackWidth && taken.get(row)!.every(([a, b]) => to + CLEAR <= a || from >= b + CLEAR);
    // The year's streams choose first, then the rivals of other years.
    const order = [
      ...shown.filter((s) => isCurrent(s.period, year)),
      ...shown.filter((s) => !isCurrent(s.period, year) && s.period.kind === "rival"),
    ];
    for (const s of order) {
      const now = isCurrent(s.period, year);
      const chip = now && s.period.kind === "rival" ? CHIP : 0;
      const name = textWidth(streamName(model, s.period, locale), fonts.name);
      const head = now ? besideHead(model, s.period, year, locale) : null;
      const headWidth = head ? textWidth(`· ${head}`, fonts.head) : 0;
      const room = right(s) - left(s) - 2 * PAD - 1;
      if (now && name + chip <= room) {
        const flag = !!flagFor(file, s.period, year) && name + chip + GAP + FLAG <= room;
        const withHead = !!head && name + chip + GAP + headWidth + chip + (flag ? GAP + FLAG : 0) <= room;
        parts.set(s.index, { flag, head: withHead });
        continue;
      }
      for (const withHead of head ? [true, false] : [false]) {
        const width = name + (withHead ? textWidth(" ", fonts.name) + headWidth : 0);
        const after: [number, number] = [right(s) + OUT, right(s) + OUT + width];
        const before: [number, number] = [left(s) - OUT - width, left(s) - OUT];
        const side = free(after, s.row) ? "after" : free(before, s.row) ? "before" : null;
        if (!side) continue;
        labels.set(s.index, { side, head: withHead, width });
        taken.get(s.row)!.push(side === "after" ? after : before);
        break;
      }
    }
  }

  return (
    <ol
      aria-label={t("streams", { country: file.country.name[locale] })}
      data-streams
      style={{ height: rows.length * STREAM_ROW, marginTop: STREAM_GAP }}
      className="relative overflow-x-clip"
    >
      {shown.map((s) => {
        const { period } = s;
        const key = streamKey(s);
        const now = isCurrent(period, year);
        const rival = period.kind === "rival";
        const name = streamName(model, period, locale);
        const head = now ? besideHead(model, period, year, locale) : null;
        const kind = rival ? t("rival") : t("parallel", { count: 1 });
        const flag = now ? flagFor(file, period, year) : null;
        const noFlag = now && !flag && noFlagsFor(file, period, year).length > 0;
        const fit = parts.get(s.index);
        const label = labels.get(s.index);
        // WCAG 2.5.8: a stream too short to press, with no name beside it, is drawn but is not a button.
        const pressable = trackWidth === null || right(s) - left(s) >= 24 || !!label;
        const cut = streamEnd(period) > range.to + 1;
        const joins = !!s.joins && period.end !== null && period.end >= range.from && period.end <= range.to + 1;
        const summary = summaries.get(s.index);
        // What a screen reader hears starts with the words printed on the stream (WCAG 2.5.3).
        const spoken = [`${name}${head ? ` · ${head}` : ""}`, kind, yearsOf(period), ...(noFlag ? [t("noFlag")] : [])].join(sep);
        const chip = rival ? "stream-chip" : "";
        const bar = (
          <span
            data-stream-bar
            className={`stream-bar absolute inset-x-0 top-1/2 -translate-y-1/2 ${now ? "stream-now" : "stream-thin"} ${rival ? "stream-rival" : ""} ${cut ? "" : "stream-end"}`}
          >
            {now && (fit || fonts === null) && (
              // Each part is printed whole or not at all. Before the faces are measured (on the server,
              // or without JavaScript) the name alone is shown, and a name too long wraps out of sight.
              <span className={`flex h-full items-center gap-x-[5px] overflow-hidden px-[5px] ${fonts === null ? "flex-wrap content-start" : ""}`}>
                {fonts === null && <span aria-hidden="true" className="h-full w-0" />}
                {fit?.flag && flag && (
                  <FlagImage
                    flag={flag}
                    withheld={!!period.state && withheld.includes(period.state)}
                    alt=""
                    width={48}
                    onInk={!rival}
                    className="order-first h-[13px] w-[19px]"
                  />
                )}
                <span dir="auto" className={`stream-name order-2 whitespace-nowrap ${chip}`}>
                  {name}
                </span>
                {fit?.head && head && (
                  <span dir="auto" className={`stream-name stream-head whitespace-nowrap ${chip} ${locale === "fa" ? "order-1" : "order-3"}`}>
                    · {head}
                  </span>
                )}
              </span>
            )}
            {label && (
              <span
                dir="auto"
                data-stream-label
                style={{ width: Math.ceil(label.width) + 1 }}
                className={`stream-name absolute top-1/2 -translate-y-1/2 whitespace-nowrap ${now ? "stream-out" : "stream-out-quiet"} ${
                  label.side === "after" ? "left-[calc(100%+6px)]" : "right-[calc(100%+6px)]"
                }`}
              >
                {name}
                {label.head && head && <span className="stream-head"> · {head}</span>}
              </span>
            )}
          </span>
        );
        return (
          <li
            key={`${period.state}-${period.start}`}
            data-stream={period.state}
            data-stream-kind={period.kind}
            data-stream-now={now || undefined}
            style={{ ...scale.box(streamSpan(period)), top: rowOf(s) * STREAM_ROW }}
            className="absolute h-6"
          >
            {joins && (
              // The rival becomes the lane's main state here: a line from the stream up to the band.
              <span
                aria-hidden="true"
                data-joiner
                style={{ height: STREAM_GAP + rowOf(s) * STREAM_ROW + STREAM_ROW / 2 }}
                className="pointer-events-none absolute right-0 bottom-1/2 w-[1.5px] translate-x-1/2 bg-lane"
              />
            )}
            {pressable ? (
              <>
                <button
                  type="button"
                  data-pill={key}
                  aria-haspopup="dialog"
                  aria-expanded={openKey === key}
                  aria-controls={openKey === key ? cardId : undefined}
                  aria-label={spoken}
                  aria-describedby={summary ? `${cardId}-${key}` : undefined}
                  onPointerEnter={(e) => e.pointerType === "mouse" && onPreview(key)}
                  onPointerLeave={(e) => e.pointerType === "mouse" && onLeave()}
                  onClick={() => onPress(key)}
                  className="stream-button absolute inset-0 cursor-default"
                >
                  {bar}
                </button>
                {summary && (
                  <span id={`${cardId}-${key}`} hidden>
                    {summary}
                  </span>
                )}
              </>
            ) : (
              <div title={`${name} · ${yearsOf(period)}`} className="absolute inset-0">
                {bar}
                <span className="sr-only">{spoken}</span>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** A stream's swatch where no flag is on record: plain for a parallel state, hatched for a rival. */
export function StreamSwatch({ rival, className = "" }: { rival: boolean; className?: string }) {
  return <span aria-hidden="true" className={`stream-swatch ${rival ? "stream-rival" : ""} ${className}`} />;
}
