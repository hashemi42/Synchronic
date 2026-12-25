/**
 * Tints the border snapshots again, as the border build does, without its 177 MB source: for a change
 * to how states are tinted (scripts/border-tints.ts).
 *
 * Reads and writes data/borders/<year>.json, in the order of data/borders/index.json.
 *
 * Run: pnpm data:tint
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BorderProperties } from "../src/lib/map/topology";
import { tintStates } from "./border-tints";

type Snapshot = { objects: { states: { geometries: { id: string; arcs: unknown; properties: BorderProperties }[] } } };

const dir = path.join(process.cwd(), "data/borders");

async function main() {
  const { years } = JSON.parse(await readFile(path.join(dir, "index.json"), "utf8")) as { years: number[] };
  const tints = new Map<string, number>();
  for (const year of years) {
    const file = path.join(dir, `${year}.json`);
    const snapshot = JSON.parse(await readFile(file, "utf8")) as Snapshot;
    const geometries = snapshot.objects.states.geometries;
    for (const g of geometries) delete g.properties.hue;
    tintStates(geometries, geometries.map((g) => g.id), tints);
    await writeFile(file, JSON.stringify(snapshot) + "\n");
  }
  console.log(`${years.length} snapshots tinted`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
