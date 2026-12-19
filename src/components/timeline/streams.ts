import { isBeside } from "@/lib/data/kinds";
import { covers } from "@/lib/data/query";
import type { LanePeriod } from "@/lib/data/schema";
import type { Range } from "@/lib/time";

/**
 * Parallel states and rival governments as streams under a lane's state band (stage A2): each
 * stands beside the main sequence for its years, one row per state, as on a printed chart of reigns.
 */
export type Stream = {
  period: LanePeriod;
  /** Its place among the lane's streams, oldest first; the key of its card. */
  index: number;
  /** Its row under the band. Every period of one state shares a row. */
  row: number;
  /**
   * The main period its state becomes as the stream ends: the Ankara Government, a rival from 1920,
   * holds the lane from 1922. A joiner line links the two.
   */
  joins: LanePeriod | null;
};

export type StreamLayout = { streams: Stream[]; rows: number };

const INF = Number.POSITIVE_INFINITY;

/** A period that began and ended within one year (the Hundred Days, 1815) takes up that year. */
export const streamEnd = (p: { start: number; end: number | null }) => (p.end === null ? INF : p.end === p.start ? p.start + 1 : p.end);

/** The years a stream is drawn over, half-open like every range: a one-year period is one year wide. */
export const streamSpan = (p: { start: number; end: number | null }) => ({ start: p.start, end: p.end === p.start ? p.start + 1 : p.end });

const meet = (a: LanePeriod, b: LanePeriod) => a.start < streamEnd(b) && b.start < streamEnd(a);

/**
 * Lays out a lane's streams: oldest first, each state in the highest row where none of its periods
 * meets a period already there. A row may hold several states that never stood at the same time
 * (Tuscany and Napoleon's Kingdom of Italy), so Italy's five states need three rows, not five. The
 * layout covers the whole lane, so moving the year or the window never moves a stream to another row.
 */
export function layoutStreams(lane: LanePeriod[]): StreamLayout {
  const beside = lane.filter((p) => isBeside(p.kind)).toSorted((a, b) => a.start - b.start);
  const mainline = lane.filter((p) => !isBeside(p.kind));
  const keyOf = (p: LanePeriod) => p.state ?? `${p.kind}-${p.start}`;
  const rows: LanePeriod[][] = [];
  const rowOf = new Map<string, number>();
  for (const period of beside) {
    const key = keyOf(period);
    if (rowOf.has(key)) continue;
    const mine = beside.filter((p) => keyOf(p) === key);
    let row = rows.findIndex((taken) => mine.every((p) => taken.every((q) => !meet(p, q))));
    if (row === -1) row = rows.push([]) - 1;
    rows[row].push(...mine);
    rowOf.set(key, row);
  }
  return {
    rows: rows.length,
    streams: beside.map((period, index) => ({
      period,
      index,
      row: rowOf.get(keyOf(period))!,
      joins: period.end === null ? null : (mainline.find((p) => p.state === period.state && p.start === period.end) ?? null),
    })),
  };
}

/** Whether a stream is the year's: it covers the year, or began and ended within it (the Hundred Days in 1815). */
export const isCurrent = (p: { start: number; end: number | null }, year: number) => covers(p, year) || (p.start === p.end && p.start === year);

/** Whether a stream reaches into the window at all. */
export const inWindow = (p: { start: number; end: number | null }, range: Range) => p.start <= range.to && streamEnd(p) > range.from;

/** The rows with a stream in the window, top to bottom; a row with none there is left out. */
export const rowsIn = (layout: StreamLayout, range: Range) =>
  [...new Set(layout.streams.filter((s) => inWindow(s.period, range)).map((s) => s.row))].sort((a, b) => a - b);

/** The rows that hold a stream of the year, so they print it at full height with its flag, name and head. */
export const currentRows = (layout: StreamLayout, year: number) =>
  [...new Set(layout.streams.filter((s) => isCurrent(s.period, year)).map((s) => s.row))].sort((a, b) => a - b);
