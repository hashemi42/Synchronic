"use client";

/** What the chart and the map both work out from the comparison in the URL. */
import { useSyncExternalStore } from "react";
import type { CalendarLocale } from "@/lib/calendar";
import type { CountryFile } from "@/lib/data/schema";
import type { EraContext } from "./context-strip";
import { buildLaneModel, wholeOf, type LaneModel, type Reign } from "./model";

/** Lane models are built once per loaded file. */
const modelCache = new WeakMap<CountryFile, LaneModel>();
export const modelOf = (file: CountryFile) => {
  let model = modelCache.get(file);
  if (!model) modelCache.set(file, (model = buildLaneModel(file)));
  return model;
};

/** IN-9: at most ten lanes on desktop, four on a phone. */
const PHONE = "(max-width: 639px)";
const subscribePhone = (listener: () => void) => {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};
export const useMaxLanes = () =>
  useSyncExternalStore(subscribePhone, () => (window.matchMedia(PHONE).matches ? 4 : 10), () => 10);

/** The anchored reign, with its whole years also where this lane shows only part of it, and its lane. */
export function findAnchor(models: LaneModel[], person: string | null): { anchor: Reign | null; anchorLane: LaneModel | null } {
  if (person)
    for (const model of models) {
      const found = model.reigns.find((r) => r.person === person && r.start !== r.end);
      if (found) return { anchor: { ...found, ...wholeOf(found) }, anchorLane: model };
    }
  return { anchor: null, anchorLane: null };
}

/** TD-2: a lane's dynasties and states, for the strip over the all-time track. */
export const eraContext = (model: LaneModel, locale: CalendarLocale): EraContext => ({
  id: model.file.country.id,
  country: model.file.country.name[locale],
  eras: model.mainline.map((p) => {
    const s = p.state ? model.states.get(p.state) : undefined;
    return {
      key: `${p.state ?? p.kind}-${p.start}`,
      name: p.label?.[locale] ?? s?.name[locale] ?? p.note?.[locale] ?? "",
      start: p.start,
      end: p.end,
      hatched: p.kind === "no-state",
    };
  }),
});
