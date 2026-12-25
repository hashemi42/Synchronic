import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getAllCountryFiles } from "@/lib/data/load";
import { covers } from "@/lib/data/query";
import { EventsFile } from "@/lib/data/schema";
import { eventsIn, type MapEvent } from "./events";
import { decodeBorders, MAP_HEIGHT, MAP_WIDTH, nearestSnapshot, type BorderTopology } from "./topology";
import { MAP_RANGE, RANGE } from "@/lib/time";

const root = path.resolve(import.meta.dirname, "../../..");
const read = (file: string) => JSON.parse(readFileSync(path.join(root, file), "utf8"));
const files = new Map(getAllCountryFiles().map((f) => [f.country.id, f]));
const { years, dataset } = read("data/borders/index.json") as { years: number[]; dataset: Record<string, unknown> };
const snapshots = years.map((year) => decodeBorders(read(`data/borders/${year}.json`) as BorderTopology));

describe("border snapshots", () => {
  it("has a file for every year of the index, and no other", () => {
    const onDisk = readdirSync(path.join(root, "data/borders")).filter((f) => /^-?\d+\.json$/.test(f)).map((f) => parseInt(f)).sort((a, b) => a - b);
    expect(onDisk).toEqual(years);
    expect(snapshots.map((s) => s.year)).toEqual(years);
  });

  it("credits the dataset and its licence", () => {
    expect(dataset).toMatchObject({ license: "CC BY 4.0", licenseUrl: expect.stringContaining("creativecommons.org"), url: expect.stringMatching(/^https:/) });
  });

  it("names every state in both languages, and draws it on the plate", () => {
    for (const s of snapshots)
      for (const f of s.features) {
        expect(f.name.en, `${s.year} ${f.id}`).toBeTruthy();
        expect(f.name.fa, `${s.year} ${f.id}`).toMatch(/[؀-ۿ]/);
        expect(f.path, `${s.year} ${f.id}`).toMatch(/^M/);
        expect(f.label[0]).toBeGreaterThan(0);
        expect(f.label[0]).toBeLessThan(MAP_WIDTH);
        expect(f.label[1]).toBeGreaterThan(-5);
        expect(f.label[1]).toBeLessThan(MAP_HEIGHT + 5);
      }
  });

  it("links only to countries and states of the chart, one lane's own state at most", () => {
    for (const s of snapshots) {
      const core = s.features.filter((f) => f.role === "core").map((f) => f.country);
      expect(new Set(core).size, String(s.year)).toBe(core.length);
      for (const f of s.features) {
        if (f.country) expect(files.has(f.country), `${s.year} ${f.id}`).toBe(true);
        if (f.state) {
          const file = files.get(f.country!)!;
          expect(file.states.some((x) => x.id === f.state), `${s.year} ${f.id} → ${f.state}`).toBe(true);
          expect(file.lane.some((p) => p.state === f.state && covers(p, s.year)), `${s.year}: ${f.state} is not on the lane that year`).toBe(true);
        }
        if (f.disputed) expect(f.country, `${s.year} ${f.id} is disputed and must not be a lane's`).toBeNull();
      }
    }
  });
});

describe("snapshots", () => {
  it("reach the map's first year, and tint every state that is not a country of the chart, in every year", () => {
    expect(years[0]).toBe(MAP_RANGE.from);
    expect(years.some((y) => y >= RANGE.from)).toBe(true);
    for (const s of snapshots) for (const f of s.features) expect(f.hue !== undefined, `${s.year} ${f.id}`).toBe(!f.country);
  });
});

describe("nearestSnapshot", () => {
  it("takes the nearest year, and the later of two as near", () => {
    expect(nearestSnapshot([1900, 1914, 1920], 1913)).toBe(1914);
    expect(nearestSnapshot([1900, 1914, 1920], 1917)).toBe(1920);
    expect(nearestSnapshot([1900, 1914, 1920], 2026)).toBe(1920);
    expect(nearestSnapshot([1900, 1914, 1920], 1789)).toBe(1900);
  });
});

describe("events", () => {
  const { events } = EventsFile.parse(read("data/events.json"));

  it("are sourced, unique, within the timeline, and touch known countries", () => {
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
    for (const e of events) {
      expect(e.sources.length, e.id).toBeGreaterThan(0);
      expect(e.name.fa, e.id).toMatch(/[؀-ۿ]/);
      expect((e.end ?? e.date) >= 1789 && e.date <= 2026, e.id).toBe(true);
      expect((e.end ?? e.date) >= e.date, e.id).toBe(true);
      for (const c of e.countries) expect(files.has(c), `${e.id}: ${c}`).toBe(true);
    }
  });

  it("lists a year's events with the pinned ones first, then by how widely they are covered", () => {
    const event = (id: string, date: number, end: number | undefined, tier: 1 | 2 | 3, at: [number, number] | null) => ({ id, date, end, tier, at }) as unknown as MapEvent;
    const all = [event("war", 1914, 1918, 1, null), event("minor", 1916, undefined, 3, [1, 1]), event("major", 1916, undefined, 1, [2, 2]), event("later", 1917, undefined, 1, [3, 3])];
    expect(eventsIn(all, 1916).map((e) => e.id)).toEqual(["major", "minor", "war"]);
    expect(eventsIn(all, 1920)).toEqual([]);
  });
});
