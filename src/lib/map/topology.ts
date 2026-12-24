/**
 * Border snapshots in the browser (MA-2). A snapshot is a TopoJSON topology whose coordinates are
 * already projected to the plate (`MAP_WIDTH` × `MAP_HEIGHT` units), so drawing one needs no map
 * library: arcs are decoded once and joined into SVG path data.
 */
import type { Localized } from "@/lib/data/schema";

export const MAP_WIDTH = 1000;
export const MAP_HEIGHT = 440;

/**
 * How a feature belongs to a country of the chart:
 * - `core`: the state that holds the country's lane;
 * - `beside`: a parallel state or rival government of the lane;
 * - `dependency`: land a state of the lane ruled overseas (British colonies);
 * - `member`: a state within the confederation that holds the lane (Bavaria in the German Confederation).
 */
export type Role = "core" | "beside" | "dependency" | "member";

export type BorderProperties = {
  name: Localized;
  country: string | null;
  state: string | null;
  role?: Role;
  /** A second country the land answered to: British India is India's lane and the United Kingdom's dependency. */
  of?: string;
  /** The years a parallel state or rival government stood beside the lane; outside them it is not drawn as the lane's. */
  years?: [number, number | null];
  /** Occupied land whose annexation is not recognized: never drawn as the occupier's. */
  disputed?: true;
  wikidata?: string;
  /** Before the chart's first year: the hue it is tinted with, different from its neighbours'. A lane's state has its lane's instead. */
  hue?: number;
  /** Where its name goes: x, y and the room for it, in map units. */
  label: [number, number, number];
  /** Rank by area, 0 first: which names win when there is not room for all. */
  rank: number;
  /** x0, y0, x1, y1 of its main land, for zooming to it. */
  box: [number, number, number, number];
};

type Geometry = { type: "Polygon" | "MultiPolygon"; id: string; arcs: number[][] | number[][][]; properties: BorderProperties };
export type BorderTopology = {
  type: "Topology";
  year: number;
  transform: { scale: [number, number]; translate: [number, number] };
  arcs: [number, number][][];
  objects: { states: { type: "GeometryCollection"; geometries: Geometry[] } };
};

export type BorderFeature = BorderProperties & { id: string; path: string };
export type BorderMap = { year: number; features: BorderFeature[] };

const round = (n: number) => Math.round(n * 100) / 100;

export function decodeBorders(topology: BorderTopology): BorderMap {
  const { scale, translate } = topology.transform;
  const arcs = topology.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => [round((x += dx) * scale[0] + translate[0]), round((y += dy) * scale[1] + translate[1])] as const);
  });
  const ring = (indexes: number[]) => {
    let d = "";
    indexes.forEach((index, i) => {
      const arc = index < 0 ? arcs[~index].toReversed() : arcs[index];
      // Arcs share their end points: every arc but the first starts where the last one stopped.
      for (let j = i === 0 ? 0 : 1; j < arc.length; j++) d += `${d ? "L" : "M"}${arc[j][0]},${arc[j][1]}`;
    });
    return `${d}Z`;
  };
  return {
    year: topology.year,
    features: topology.objects.states.geometries.map((g) => ({
      ...g.properties,
      id: g.id,
      path: (g.type === "Polygon" ? [g.arcs as number[][]] : (g.arcs as number[][][])).map((polygon) => polygon.map(ring).join("")).join(""),
    })),
  };
}

/** MA-2: the snapshot nearest to a year; between two equally near, the later one. */
export const nearestSnapshot = (years: readonly number[], year: number): number =>
  years.reduce((best, y) => (Math.abs(y - year) <= Math.abs(best - year) ? y : best), years[0]);
