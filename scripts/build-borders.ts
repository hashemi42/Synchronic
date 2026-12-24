/**
 * Border snapshots for the map (MA-2; data phase proposal, section 5).
 *
 * Reads   Cliopatria's GeoJSON (Seshat Global History Databank, CC BY 4.0), given as an argument: it is
 *         177 MB, so it is not kept in the repository
 *         data/overrides/borders.json    years, names, links to our states, corrections
 *         data/merged/*.json             the states the links point at
 * Writes  data/borders/<year>.json       one snapshot: projected TopoJSON, simplified
 *         data/borders/land.json         the land under every snapshot (today's coasts), as one path
 *         data/borders/index.json        the dataset, its version and licence, and the years
 *
 * Run: pnpm data:borders <cliopatria.geojson>
 */
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { geoArea } from "d3-geo";
import { feature, merge, neighbors } from "topojson-client";
import { topology } from "topojson-server";
import { filter, filterWeight, presimplify, simplify, sphericalTriangleArea } from "topojson-simplify";
import type { Feature, FeatureCollection, MultiPolygon, Polygon, Position } from "geojson";
import type { GeometryCollection, MultiPolygon as TopoMultiPolygon, Polygon as TopoPolygon, Topology } from "topojson-specification";
import { isBeside } from "../src/lib/data/kinds";
import { covers } from "../src/lib/data/query";
import type { CountryFile, Localized } from "../src/lib/data/schema";
import { LANE_HUES } from "../src/lib/lane-colors";
import type { BorderProperties } from "../src/lib/map/topology";
import { RANGE } from "../src/lib/time";
import { toPath } from "./map-projection";

/** The library's own types disagree on what a triangle is. */
const triangleArea = sphericalTriangleArea as unknown as (triangle: unknown) => number;

type Source = { Name: string; FromYear: number; ToYear: number; Type: string; Wikidata: string; MemberOf: string; Area: number };
type SourceFeature = Feature<Polygon | MultiPolygon, Source>;
type Links = { core: string[]; beside?: Record<string, string>; group?: string[]; dependency?: string[]; member?: string[]; memberUntil?: number };
type Correction = { years: number[]; from: string; within?: [number, number, number, number]; to?: string; rename?: Localized };
type Overrides = {
  years: number[];
  corrections: Correction[];
  neutral: Record<string, string>;
  links: Record<string, Links>;
  names: Record<string, Localized & { wikidata: string }>;
};

const DATASET = {
  name: "Cliopatria",
  version: "v0.2.2",
  url: "https://github.com/Seshat-Global-History-Databank/cliopatria",
  license: "CC BY 4.0",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  attribution: "Cliopatria, Seshat Global History Databank",
  changes: "Cut to the snapshot years, simplified, projected (Equal Earth, centred on 11° E) and linked to the chart's states; corrections are listed in data/overrides/borders.json.",
  sources: [{ title: "Cliopatria - A geospatial database of world-wide political entities from 3400BCE to 2024CE", url: "https://doi.org/10.1038/s41597-025-04516-9" }],
};

/** Smallest triangle a border keeps, in steradians: about 0.35 map units on a side at the map's scale. */
const DETAIL = 1.1e-6;
const root = process.cwd();
const out = path.join(root, "data/borders");
const json = async <T>(file: string) => JSON.parse(await readFile(file, "utf8")) as T;

/** d3 reads a ring's winding on the sphere; a ring that covers more than half of it is wound the wrong way. */
function rewind(polygon: Position[][]): Position[][] {
  return polygon.map((ring, i) => {
    const big = geoArea({ type: "Polygon", coordinates: [ring] }) > 2 * Math.PI;
    return (i === 0 ? big : !big) ? ring.toReversed() : ring;
  });
}
const polygonsOf = (g: Polygon | MultiPolygon) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);

/** A geometry on the plate: cut at the map's edge by the projection, back to rings. */
function project(polygons: Position[][][]): Position[][][] {
  return polygons.flatMap((polygon) => {
    const d = toPath({ type: "Polygon", coordinates: rewind(polygon) });
    if (!d) return [];
    const rings = d.split("Z").filter(Boolean).map((r) => {
      const points = r.slice(1).split("L").map((p) => p.split(",").map(Number));
      return [...points, points[0]];
    });
    const area = (r: Position[]) => r.reduce((s, p, i) => (i ? s + r[i - 1][0] * p[1] - p[0] * r[i - 1][1] : 0), 0) / 2;
    // One polygon cut in two at the edge gives two outer rings; holes wind the other way.
    const outer = rings.filter((r) => area(r) > 0);
    const holes = rings.filter((r) => area(r) < 0);
    return outer.map((r, i) => (i === 0 ? [r, ...holes] : [r]));
  });
}

const ringArea = (r: Position[]) => Math.abs(r.reduce((s, p, i) => (i ? s + r[i - 1][0] * p[1] - p[0] * r[i - 1][1] : 0), 0) / 2);

/** Where a name fits best: the widest run of land that stays wide a little above and below it. */
function labelSpot(polygon: Position[][]): [number, number, number] {
  const ys = polygon[0].map((p) => p[1]);
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const runs = (y: number): [number, number][] => {
    const xs: number[] = [];
    for (const ring of polygon)
      for (let i = 1; i < ring.length; i++) {
        const [a, b] = [ring[i - 1], ring[i]];
        if (a[1] > y !== b[1] > y) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    xs.sort((a, b) => a - b);
    return Array.from({ length: Math.floor(xs.length / 2) }, (_, i) => [xs[2 * i], xs[2 * i + 1]]);
  };
  let best: [number, number, number] = [(polygon[0][0][0] + polygon[0][1][0]) / 2, (y0 + y1) / 2, 0];
  for (let i = 1; i < 32; i++) {
    const y = y0 + ((y1 - y0) * i) / 32;
    // Half a line of text above and below, for a name set across the run.
    const h = Math.min((y1 - y0) / 8, 6);
    for (const [a, b] of runs(y))
      for (const [c, d] of runs(y - h))
        for (const [e, f] of runs(y + h)) {
          const left = Math.max(a, c, e);
          const right = Math.min(b, d, f);
          // Between spots nearly as wide, the one nearer the middle.
          const middle = 1 - Math.abs((y - y0) / (y1 - y0) - 0.5) * 0.4;
          if ((right - left) * middle > best[2]) best = [(left + right) / 2, y, (right - left) * middle];
        }
  }
  return best.map((n) => Math.round(n * 10) / 10) as [number, number, number];
}

async function main() {
  const input = process.argv[2];
  if (!input) throw new Error("Usage: pnpm data:borders <cliopatria.geojson>");
  const overrides = await json<Overrides>(path.join(root, "data/overrides/borders.json"));
  const files = new Map<string, CountryFile>();
  for (const name of (await readdir(path.join(root, "data/merged"))).filter((f) => f.endsWith(".json"))) {
    const file = await json<CountryFile>(path.join(root, "data/merged", name));
    files.set(file.country.id, file);
  }
  const { features } = await json<FeatureCollection<Polygon | MultiPolygon, Source>>(input);
  const keyOf = (p: Source) => (overrides.names[`${p.Name}#${p.Wikidata}`] ? `${p.Name}#${p.Wikidata}` : p.Name);

  /** Which country and state of ours a polity is, in a year. */
  const link = (key: string, p: Source, year: number): Pick<BorderProperties, "country" | "state" | "role" | "of" | "years"> => {
    const none = { country: null, state: null };
    if (key in overrides.neutral) return none;
    const groups = p.MemberOf.split(";");
    let dependencyOf: string | undefined;
    for (const [country, l] of Object.entries(overrides.links)) {
      if (l.dependency?.includes(key) || l.group?.some((g) => groups.includes(g))) dependencyOf ??= country;
    }
    for (const [country, l] of Object.entries(overrides.links)) {
      const file = files.get(country);
      const name = p.Name in (l.beside ?? {}) ? p.Name : key;
      const beside = l.beside?.[name];
      if (beside) {
        const lives = file?.lane.find((q) => q.state === beside && isBeside(q.kind) && covers(q, year));
        if (file && !file.states.some((s) => s.id === beside)) throw new Error(`${name}: unknown state "${beside}" of ${country}`);
        return lives ? { country, state: beside, role: "beside", years: [lives.start, lives.end] } : none;
      }
      if (l.core.includes(key) || (l.core.includes(p.Name) && !(key in (l.beside ?? {})))) {
        const period = file?.lane.find((q) => !isBeside(q.kind) && covers(q, year));
        return { country, state: period?.state ?? null, role: "core", ...(dependencyOf && dependencyOf !== country ? { of: dependencyOf } : {}) };
      }
      if (l.member?.includes(p.Name) && year <= (l.memberUntil ?? Infinity)) return { country, state: null, role: "member" };
    }
    // Before 1600 what the dataset puts under a crown is its fiefs at home, not land overseas.
    return dependencyOf ? { country: dependencyOf, state: null, role: year < 1600 ? "member" : "dependency" } : none;
  };

  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const summary: string[] = [];
  /** The tint a state got in an earlier snapshot: it keeps it while no neighbour has the same. */
  const tints = new Map<string, number>();

  for (const year of overrides.years) {
    const now = (features as SourceFeature[]).filter(({ properties: p }) => p.Type === "POLITY" && !p.Name.startsWith("(") && p.FromYear <= year && year <= p.ToYear);
    const byKey = new Map<string, { source: Source; polygons: Position[][][] }>();
    for (const f of now) {
      const key = keyOf(f.properties);
      const held = byKey.get(key);
      if (held) held.polygons.push(...polygonsOf(f.geometry));
      else byKey.set(key, { source: f.properties, polygons: [...polygonsOf(f.geometry)] });
    }
    const renamed = new Map<string, Localized>();
    for (const c of overrides.corrections.filter((x) => x.years.includes(year))) {
      const from = byKey.get(c.from);
      if (!from) throw new Error(`${year}: correction names "${c.from}", which is not on the map`);
      if (c.rename) renamed.set(c.from, c.rename);
      if (!c.to) continue;
      const inside = (polygon: Position[][]) => !c.within || polygon[0].every(([x, y]) => x >= c.within![0] && x <= c.within![2] && y >= c.within![1] && y <= c.within![3]);
      const moved = from.polygons.filter(inside);
      if (moved.length === 0) throw new Error(`${year}: nothing of "${c.from}" is where the correction says`);
      from.polygons = from.polygons.filter((p) => !inside(p));
      if (from.polygons.length === 0) byKey.delete(c.from);
      const to = byKey.get(c.to) ?? { source: { ...from.source, Name: c.to.split("#")[0], Wikidata: overrides.names[c.to].wikidata, MemberOf: "" }, polygons: [] };
      to.polygons.push(...moved);
      byKey.set(c.to, to);
    }

    // Simplified on the sphere as one topology, so that neighbours keep one border between them.
    const world: Record<string, Feature<MultiPolygon>> = {};
    for (const [key, { polygons }] of byKey) world[key] = { type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: polygons } };
    const weighted = presimplify(topology(world, 1e5) as never, triangleArea);
    const simple = filter(simplify(weighted, DETAIL), filterWeight(weighted, DETAIL * 1.5, triangleArea)) as unknown as Topology;

    const plate: Record<string, Feature<MultiPolygon>> = {};
    const areas = new Map<string, number>();
    for (const key of byKey.keys()) {
      const f = feature(simple, simple.objects[key] as TopoMultiPolygon) as Feature<MultiPolygon | Polygon | null>;
      if (!f.geometry) continue;
      const projected = project(polygonsOf(f.geometry as MultiPolygon)).filter((p) => ringArea(p[0]) > 0.02);
      if (projected.length === 0) continue;
      projected.sort((a, b) => ringArea(b[0]) - ringArea(a[0]));
      areas.set(key, projected.reduce((s, p) => s + ringArea(p[0]), 0));
      plate[key] = { type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: projected } };
    }
    const ranked = [...areas].sort((a, b) => b[1] - a[1]).map(([key]) => key);
    const topo = topology(plate, 2e4) as Topology<Record<string, TopoMultiPolygon | TopoPolygon>>;
    const geometries = ranked.map((key, rank) => {
      const { source } = byKey.get(key)!;
      const name = overrides.names[key];
      if (!name) throw new Error(`${year}: no name for "${key}" in data/overrides/borders.json`);
      const linked = link(key, source, year);
      const state = linked.state ? files.get(linked.country!)?.states.find((s) => s.id === linked.state) : undefined;
      const main = plate[key].geometry.coordinates[0];
      const xs = main[0].map((p) => p[0]);
      const ys = main[0].map((p) => p[1]);
      const properties: BorderProperties = {
        name: state?.name ?? renamed.get(key) ?? { en: name.en, fa: name.fa },
        ...linked,
        ...(key in overrides.neutral ? { disputed: true as const } : {}),
        wikidata: name.wikidata,
        label: labelSpot(main),
        rank,
        box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((n) => Math.round(n * 10) / 10) as BorderProperties["box"],
      };
      const g = topo.objects[key];
      return { type: g.type, id: `${key.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`, arcs: g.arcs, properties };
    });
    // A house and its realm, or two shogunates, can share an old snapshot: the larger is the country's.
    const held = new Set<string>();
    for (const { properties: p } of year < RANGE.from ? geometries : []) {
      if (p.role !== "core") continue;
      if (held.has(p.country!)) Object.assign(p, { country: null, state: null, role: undefined });
      else held.add(p.country!);
    }
    // Before the chart begins, most land belongs to no lane and much of it to no state on record, so
    // every state is tinted: a hue its neighbours do not have.
    if (year < RANGE.from) {
      const beside = neighbors(geometries as never);
      // No blues for a state of no lane: on the blue sea a pale blue state would read as water.
      const hues = Object.values(LANE_HUES).filter((h) => h < 190 || h > 270);
      const taken = geometries.map((g) => (g.properties.country ? LANE_HUES[g.properties.country] : undefined));
      const apart = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
      geometries.forEach((g, i) => {
        if (taken[i] !== undefined) return;
        const near = beside[i].map((j) => taken[j]).filter((h) => h !== undefined);
        const room = (h: number) => Math.min(120, ...near.map((n) => apart(h, n)));
        const before = tints.get(ranked[i]);
        const used = (h: number) => taken.filter((x) => x === h).length;
        const hue = before !== undefined && room(before) >= 20 ? before : hues.toSorted((a, b) => Math.min(room(b), 40) - Math.min(room(a), 40) || used(a) - used(b))[0];
        taken[i] = hue;
        tints.set(ranked[i], hue);
        g.properties.hue = hue;
      });
    }
    const ids = geometries.map((g) => g.id);
    const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
    if (twice.length) throw new Error(`${year}: feature id used twice: ${twice}`);
    const body = JSON.stringify({ type: "Topology", year, transform: topo.transform, arcs: topo.arcs, objects: { states: { type: "GeometryCollection", geometries } } });
    await writeFile(path.join(out, `${year}.json`), body + "\n");
    summary.push(`${year}: ${geometries.length} features, ${Math.round(body.length / 1024)} KB, linked ${geometries.filter((g) => g.properties.role === "core").map((g) => g.properties.country).sort().join(" ")}`);

    if (year === overrides.years.at(-1)) {
      const all = { type: "GeometryCollection", geometries: Object.values(topo.objects) } as GeometryCollection;
      const land = merge(topo as never, all.geometries as never) as MultiPolygon;
      const round = (n: number) => Math.round(n * 10) / 10;
      const d = land.coordinates.filter((p) => ringArea(p[0]) > 0.05).map((p) => p.filter((r) => ringArea(r) > 0.3).map((r) => `M${r.map((q) => `${round(q[0])},${round(q[1])}`).join("L")}Z`).join("")).join("");
      await writeFile(path.join(out, "land.json"), JSON.stringify({ path: d }) + "\n");
      summary.push(`land: ${Math.round(d.length / 1024)} KB`);
    }
  }
  const graticule = [-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150, 180].map((lon) => toPath({ type: "LineString", coordinates: Array.from({ length: 29 }, (_, i) => [lon, -58 + i * 5]) }));
  const parallels = [-30, 0, 30, 60].map((lat) => toPath({ type: "MultiLineString", coordinates: [Array.from({ length: 73 }, (_, i) => [-168.9 + i * 4.99, lat])] }));
  const outline = toPath({ type: "Sphere" });
  const trim = (d: string | null) => (d ?? "").replace(/-?\d+\.\d+/g, (n) => String(Math.round(Number(n) * 10) / 10));
  await writeFile(path.join(out, "index.json"), JSON.stringify({ dataset: DATASET, years: overrides.years, graticule: trim([...graticule, ...parallels].join("")), outline: trim(outline) }, null, 2) + "\n");
  console.log(summary.join("\n"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
