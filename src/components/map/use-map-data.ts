"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { MapEvent } from "@/lib/map/events";
import { decodeBorders, nearestSnapshot, type BorderMap, type BorderTopology } from "@/lib/map/topology";

export type MapUrls = { borders: Record<string, string>; land: string; events: string };

/** The map's files loaded in this tab, decoded once each. */
const cache = new Map<string, unknown>();
const pending = new Set<string>();
const failed = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

function load(url: string, decode: (body: unknown) => unknown = (body) => body) {
  if (cache.has(url) || pending.has(url) || failed.has(url)) return;
  pending.add(url);
  fetch(url)
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`${url}: ${res.status}`))))
    .then((body) => cache.set(url, decode(body)))
    .catch(() => failed.add(url))
    .finally(() => {
      pending.delete(url);
      version++;
      listeners.forEach((listener) => listener());
    });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const decode = (body: unknown) => decodeBorders(body as BorderTopology);

/**
 * The snapshot nearest to the year (MA-2). While it is on its way, the nearest one already loaded
 * stays on screen; its neighbours are fetched ahead, so moving the year seldom waits.
 */
export function useMapData(urls: MapUrls, year: number, today: boolean) {
  useSyncExternalStore(subscribe, () => version, () => 0);
  const years = useMemo(() => Object.keys(urls.borders).map(Number).sort((a, b) => a - b), [urls]);
  const wanted = nearestSnapshot(years, year);
  const latest = years[years.length - 1];

  useEffect(() => {
    load(urls.borders[wanted], decode);
    load(urls.land);
    load(urls.events);
    const timer = setTimeout(() => {
      const i = years.indexOf(wanted);
      for (const y of [years[i - 1], years[i + 1]]) if (y) load(urls.borders[y], decode);
    }, 600);
    return () => clearTimeout(timer);
  }, [urls, wanted, years]);
  useEffect(() => {
    if (today) load(urls.borders[latest], decode);
  }, [today, urls, latest]);

  const snapshot = (y: number) => (cache.get(urls.borders[y]) as BorderMap | undefined) ?? null;
  const ready = years.filter((y) => cache.has(urls.borders[y]));
  return {
    years,
    /** The snapshot the year asks for. */
    wanted,
    /** The one to draw: `wanted`, or the nearest already here. */
    map: snapshot(wanted) ?? (ready.length > 0 ? snapshot(nearestSnapshot(ready, year)) : null),
    today: today ? snapshot(latest) : null,
    land: (cache.get(urls.land) as { path: string } | undefined)?.path ?? null,
    events: (cache.get(urls.events) as MapEvent[] | undefined) ?? null,
    failed: failed.has(urls.borders[wanted]),
    retry: () => {
      failed.clear();
      load(urls.borders[wanted], decode);
      load(urls.land);
      load(urls.events);
    },
  };
}
