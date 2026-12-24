/**
 * Emits the site's data (PRD §6.3, step 5; NF-2, NF-3):
 *   public/data/countries/<id>.<hash>.json   one validated country file each,
 *                                            named by content so it can be cached forever
 *   public/data/map/<file>.<hash>.json       border snapshots, the land under them, and the events
 *                                            with their pins projected onto the map
 *   src/generated/data-manifest.json         id → URL, read by the pages at build time
 *
 * Runs before `dev`, `build`, `typecheck` and `test`. Fails on invalid data.
 *
 * Run: pnpm data:build
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { resolveRuledBy } from "../src/lib/data/resolve";
import { EventsFile, type CountryFile } from "../src/lib/data/schema";
import { checkAcrossFiles, validateCountryFile } from "../src/lib/data/validate";
import type { MapEvent } from "../src/lib/map/events";
import { projection } from "./map-projection";

const root = process.cwd();
const source = path.join(root, "data/merged");
const out = path.join(root, "public/data/countries");
const manifestPath = path.join(root, "src/generated/data-manifest.json");

/** The map's files, each named by its content: a page loads the snapshot of its year only (NF-2). */
async function writeMapData(countries: Set<string>) {
  const borders = path.join(root, "data/borders");
  const dir = path.join(root, "public/data/map");
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const emit = async (name: string, body: string) => {
    const hash = createHash("sha256").update(body).digest("hex").slice(0, 10);
    await writeFile(path.join(dir, `${name}.${hash}.json`), body);
    return `/data/map/${name}.${hash}.json`;
  };
  const { years } = JSON.parse(await readFile(path.join(borders, "index.json"), "utf8")) as { years: number[] };
  const snapshots: Record<string, string> = {};
  for (const year of years) snapshots[year] = await emit(String(year), (await readFile(path.join(borders, `${year}.json`), "utf8")).trim());
  const land = await emit("land", (await readFile(path.join(borders, "land.json"), "utf8")).trim());
  const { events } = EventsFile.parse(JSON.parse(await readFile(path.join(root, "data/events.json"), "utf8")));
  const unknown = events.flatMap((e) => e.countries.filter((c) => !countries.has(c)).map((c) => `${e.id}: unknown country "${c}"`));
  if (unknown.length > 0) throw new Error(unknown.join("\n"));
  const pinned = events.map(({ place, ...e }): MapEvent => {
    const at = place && projection([place.lon, place.lat]);
    return { ...e, at: at ? [Math.round(at[0] * 100) / 100, Math.round(at[1] * 100) / 100] : null };
  });
  return { borders: snapshots, land, events: await emit("events", JSON.stringify(pinned)) };
}

async function main() {
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await mkdir(path.dirname(manifestPath), { recursive: true });

  const valid: CountryFile[] = [];
  for (const name of (await readdir(source)).filter((f) => f.endsWith(".json")).sort()) {
    const result = validateCountryFile(JSON.parse(await readFile(path.join(source, name), "utf8")));
    if (!result.ok) {
      console.error(`✗ ${name}\n${result.issues.map((i) => `    ${i.path}: ${i.message}`).join("\n")}`);
      process.exit(1);
    }
    valid.push(result.data);
  }
  const issues = checkAcrossFiles(valid);
  if (issues.length > 0) {
    console.error(issues.map((i) => `✗ ${i.path}: ${i.message}`).join("\n"));
    process.exit(1);
  }

  const countries: Record<string, string> = {};
  let bytes = 0;
  for (const file of valid) {
    // The browser loads one country at a time, so a ruled-by period carries its ruler's records.
    const body = JSON.stringify(resolveRuledBy(file, (country) => valid.find((f) => f.country.id === country)));
    const hash = createHash("sha256").update(body).digest("hex").slice(0, 10);
    const id = file.country.id;
    await writeFile(path.join(out, `${id}.${hash}.json`), body);
    countries[id] = `/data/countries/${id}.${hash}.json`;
    bytes += body.length;
  }

  const map = await writeMapData(new Set(Object.keys(countries)));
  await writeFile(manifestPath, JSON.stringify({ countries, ...map }, null, 2) + "\n");
  console.log(`${Object.keys(countries).length} countries → public/data/countries (${Math.round(bytes / 1024)} KB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
