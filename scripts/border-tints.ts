/**
 * The map is an atlas of its own, not a view of the chart's lanes: every state is tinted, a hue its
 * neighbours do not have. A state of a country on the chart keeps its country's hue; the map draws it
 * stronger while the country is on a lane.
 */
import { neighbors } from "topojson-client";
import { LANE_HUES } from "../src/lib/lane-colors";
import type { BorderProperties } from "../src/lib/map/topology";

type Geometry = { arcs: unknown; properties: BorderProperties };

/** No blues for a state of no lane: on the blue sea a pale blue state would read as water. */
const HUES = Object.values(LANE_HUES).filter((h) => h < 190 || h > 270);
const apart = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

/**
 * Gives `hue` to each state of one snapshot that belongs to no country of the chart. `keys` names each
 * geometry across snapshots; `tints` holds the hue a state got in an earlier one, and it keeps it while
 * no neighbour has the same.
 */
export function tintStates(geometries: Geometry[], keys: string[], tints: Map<string, number>) {
  const beside = neighbors(geometries as never);
  const taken = geometries.map((g) => (g.properties.country ? LANE_HUES[g.properties.country] : undefined));
  geometries.forEach((g, i) => {
    if (taken[i] !== undefined) return;
    const near = beside[i].map((j) => taken[j]).filter((h) => h !== undefined);
    const room = (h: number) => Math.min(120, ...near.map((n) => apart(h, n)));
    const before = tints.get(keys[i]);
    const used = (h: number) => taken.filter((x) => x === h).length;
    const hue = before !== undefined && room(before) >= 20 ? before : HUES.toSorted((a, b) => Math.min(room(b), 40) - Math.min(room(a), 40) || used(a) - used(b))[0];
    taken[i] = hue;
    tints.set(keys[i], hue);
    g.properties.hue = hue;
  });
}
