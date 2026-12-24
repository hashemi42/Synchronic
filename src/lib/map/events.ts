import type { HistoricalEvent } from "@/lib/data/schema";

/** An event as the map loads it: its place projected onto the plate. */
export type MapEvent = Omit<HistoricalEvent, "place"> & { at: [number, number] | null };

/**
 * The events of a year, the most widely covered first, pinned ones before those with no single
 * place. Their order is the number on the pin and in the list (MA-6).
 */
export const eventsIn = (events: readonly MapEvent[], year: number): MapEvent[] =>
  events
    .filter((e) => e.date <= year && year <= (e.end ?? e.date))
    .sort((a, b) => Number(!a.at) - Number(!b.at) || a.tier - b.tier || Number(b.date === year) - Number(a.date === year) || a.date - b.date);
