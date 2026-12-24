/**
 * Events for the map's pins and its Events tab (MA-6; data phase proposal, section 4).
 *
 * Inclusion rule (D6), so that nobody's memory or taste picks them: a Wikidata item of the kinds
 * below, dated within the chart's range, with both an English and a Persian Wikipedia article, and in
 * at least `THRESHOLD` language editions. Overrides can drop an event, with a reason.
 *
 * Reads   data/raw/events.json          Wikidata's answer, cached (refresh with --fetch)
 *         data/overrides/events.json    the events left out or corrected, and why
 *         data/merged/*.json            which Wikidata items are our states
 * Writes  data/events.json
 *
 * Run: pnpm data:events [--fetch | --fetch-names | --fetch-dates]
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CountryFile, EventKind, HistoricalEvent, Localized } from "../src/lib/data/schema";
import { RANGE } from "../src/lib/time";

type Raw = {
  e: string; links: string; en?: string; fa?: string; wen: string; wfa: string;
  /** Best-ranked dates known to the year or better: P580, P585 and P582. */
  start: string[]; point: string[]; end: string[];
  coord?: string; placeCoord?: string; countries: string; parts: string; kinds: string[];
};
type Overrides = { drop: Record<string, string>; fix: Record<string, { why: string; kind?: EventKind; name?: Localized; date?: number; end?: number | null; place?: { lat: number; lon: number } | null }> };

/** Wikidata class → our kind, the most telling first: Gettysburg is both a battle and a military operation. */
const CLASSES: [string, string, EventKind][] = [
  ["revolution", "Q10931", "revolution"],
  ["coup", "Q45382", "coup"],
  ["treaty", "Q131569", "treaty"],
  ["conference", "Q625994", "treaty"],
  ["genocide", "Q41397", "massacre"],
  ["famine", "Q168247", "disaster"],
  ["epidemic", "Q44512", "disaster"],
  ["earthquake", "Q7944", "disaster"],
  ["battle", "Q178561", "battle"],
  ["siege", "Q188055", "battle"],
  ["assassination", "Q3882219", "assassination"],
  ["massacre", "Q3199915", "massacre"],
  ["rebellion", "Q124734", "uprising"],
  ["protest", "Q273120", "uprising"],
  ["war", "Q198", "war"],
  ["attack", "Q2223653", "attack"],
  ["operation", "Q645883", "battle"],
  ["disaster", "Q3839081", "disaster"],
];
const THRESHOLD = 45;
/** Items for today's countries, which events name more often than the states of their time. */
const TODAY: Record<string, string> = {
  Q794: "iran", Q145: "uk", Q159: "russia", Q43: "turkey", Q142: "france", Q183: "germany", Q148: "china", Q668: "india", Q17: "japan", Q30: "us", Q38: "italy", Q29: "spain", Q40: "austria", Q41: "greece",
  Q28513: "austria", Q131964: "austria", Q153136: "austria", Q27306: "germany", Q15180: "russia", Q174193: "uk", Q8680: "uk",
};

const root = process.cwd();
const rawPath = path.join(root, "data/raw/events.json");
const json = async <T>(file: string) => JSON.parse(await readFile(file, "utf8")) as T;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function sparql(query: string): Promise<Record<string, string>[]> {
  const res = await fetch("https://query.wikidata.org/sparql", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/sparql-results+json", "user-agent": "synchronic-data-pipeline/1.0" },
    body: new URLSearchParams({ query }),
  });
  if (!res.ok) throw new Error(`Wikidata: ${res.status}`);
  const { results } = (await res.json()) as { results: { bindings: Record<string, { value: string }>[] } };
  return results.bindings.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value.replaceAll("http://www.wikidata.org/entity/", "")])));
}

/** Dates with their precision: "the 2020s" is stored as 2020, and must not be read as that year. */
async function fetchDates(rows: Raw[]) {
  const props = { start: "P580", point: "P585", end: "P582" } as const;
  const byId = new Map(rows.map((r) => [r.e, r]));
  for (const r of rows) Object.assign(r, { start: [], point: [], end: [] });
  for (const [key, p] of Object.entries(props) as ["start" | "point" | "end", string][]) {
    const found = await sparql(`SELECT DISTINCT ?e ?d WHERE { VALUES ?e { ${rows.map((r) => `wd:${r.e}`).join(" ")} } ?e p:${p} ?s . ?s a wikibase:BestRank ; psv:${p} ?v . ?v wikibase:timeValue ?d ; wikibase:timePrecision ?n . FILTER(?n >= 9) }`);
    for (const { e, d } of found) byId.get(e)![key].push(d.slice(0, 10));
  }
  for (const r of rows) for (const key of ["start", "point", "end"] as const) r[key].sort();
}

async function fetchAll() {
  const all: Record<string, Raw> = {};
  for (const [kind, q] of CLASSES) {
    const query = `SELECT ?e ?links ?en ?fa ?wfa ?wen (SAMPLE(?c) AS ?coord) (SAMPLE(?pc) AS ?placeCoord) (GROUP_CONCAT(DISTINCT ?co;separator=" ") AS ?countries) (GROUP_CONCAT(DISTINCT ?pa;separator=" ") AS ?parts) WHERE {
  ?e wdt:P31/wdt:P279* wd:${q}; wikibase:sitelinks ?links. FILTER(?links >= 38)
  ?a schema:about ?e; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?wen.
  ?b schema:about ?e; schema:isPartOf <https://fa.wikipedia.org/>; schema:name ?wfa.
  { ?e wdt:P585 ?d } UNION { ?e wdt:P580 ?d } FILTER(YEAR(?d) >= ${RANGE.from})
  OPTIONAL { ?e wdt:P625 ?c } OPTIONAL { ?e wdt:P276/wdt:P625 ?pc }
  OPTIONAL { ?e wdt:P17 ?co } OPTIONAL { ?e wdt:P710 ?pa }
  OPTIONAL { ?e rdfs:label ?en FILTER(LANG(?en)="en") } OPTIONAL { ?e rdfs:label ?fa FILTER(LANG(?fa)="fa") }
} GROUP BY ?e ?links ?en ?fa ?wfa ?wen`;
    for (const row of await sparql(query)) (all[row.e] ??= { ...(row as unknown as Raw), kinds: [] }).kinds.push(kind);
    await wait(1200);
  }
  await fetchDates(Object.values(all));
  await fetchNames(Object.values(all));
  await writeFile(rawPath, JSON.stringify(Object.values(all).sort((a, b) => a.e.localeCompare(b.e)), null, 1) + "\n");
}

/**
 * Persian names from Wikidata's own API: the query service drops the zero-width non-joiner, and
 * "ارمنی‌ها" arrives as one joined word. A name is taken only where it differs by nothing else.
 */
async function fetchNames(rows: Raw[]) {
  const bare = (s: string) => s.replaceAll("\u200c", "");
  type Entity = { labels?: { fa?: { value: string } }; sitelinks?: { fawiki?: { title: string } } };
  for (let i = 0; i < rows.length; i += 50) {
    const batch = rows.slice(i, i + 50);
    const query = new URLSearchParams({ action: "wbgetentities", ids: batch.map((r) => r.e).join("|"), props: "labels|sitelinks", languages: "fa", sitefilter: "fawiki", format: "json" });
    const ask = () => fetch(`https://www.wikidata.org/w/api.php?${query}`, { headers: { "user-agent": "synchronic-data-pipeline/1.0" } });
    let res = await ask();
    // Too many requests: wait as long as the server asks, and try again a few times.
    for (let tries = 0; res.status === 429 && tries < 4; tries++) {
      await wait(1000 * (Number(res.headers.get("retry-after")) || 10));
      res = await ask();
    }
    if (!res.ok) throw new Error(`Wikidata: ${res.status}`);
    const { entities } = (await res.json()) as { entities: Record<string, Entity> };
    for (const r of batch) {
      const label = entities[r.e]?.labels?.fa?.value;
      const title = entities[r.e]?.sitelinks?.fawiki?.title;
      if (label && r.fa && bare(label) === bare(r.fa)) r.fa = label;
      if (title && bare(title) === bare(r.wfa)) r.wfa = title;
    }
    await wait(1500);
  }
}

const point = (wkt: string | undefined) => {
  const m = wkt?.match(/Point\((\S+) (\S+)\)/);
  return m ? { lat: Math.round(Number(m[2]) * 100) / 100, lon: Math.round(Number(m[1]) * 100) / 100 } : null;
};
const yearOf = (iso: string) => Number(iso.slice(0, 4));
const persian = (s: string) => s.replaceAll("ي", "ی").replaceAll("ك", "ک").replace(/\s*\([^)]*\)$/, "");

async function main() {
  if (process.argv.includes("--fetch")) await fetchAll();
  if (process.argv.includes("--fetch-names")) {
    const rows = await json<Raw[]>(rawPath);
    await fetchNames(rows);
    await writeFile(rawPath, JSON.stringify(rows, null, 1) + "\n");
  }
  if (process.argv.includes("--fetch-dates")) {
    const rows = await json<Raw[]>(rawPath);
    await fetchDates(rows);
    await writeFile(rawPath, JSON.stringify(rows, null, 1) + "\n");
  }
  const raw = await json<Raw[]>(rawPath);
  const overrides = await json<Overrides>(path.join(root, "data/overrides/events.json"));
  const byItem = new Map(Object.entries(TODAY));
  for (const name of (await readdir(path.join(root, "data/merged"))).filter((f) => f.endsWith(".json"))) {
    const file = await json<CountryFile>(path.join(root, "data/merged", name));
    for (const state of file.states) if (state.wikidata && !byItem.has(state.wikidata)) byItem.set(state.wikidata, file.country.id);
  }

  const events: HistoricalEvent[] = [];
  for (const r of raw) {
    if (r.e in overrides.drop || Number(r.links) < THRESHOLD) continue;
    const fix = overrides.fix[r.e];
    const kind = fix?.kind ?? CLASSES.find(([k]) => r.kinds.includes(k))![2];
    const first = r.start[0] ?? r.point[0];
    if (!first && fix?.date === undefined) {
      console.log(`no year on record: ${r.wen}`);
      continue;
    }
    const date = fix?.date ?? yearOf(first);
    if (date < RANGE.from || date > RANGE.to) continue;
    // Several points in time are the days of one event; the last one ends it.
    const last = r.end.at(-1) ?? (r.start.length ? undefined : r.point.at(-1));
    const end = fix?.end !== undefined ? fix.end : last ? yearOf(last) : null;
    const en = r.en ?? r.wen;
    // A war's own point can be a continent's middle: it is pinned only where the item itself has one.
    const place = fix?.place !== undefined ? fix.place : (point(r.coord) ?? (kind === "war" ? null : point(r.placeCoord)));
    events.push({
      id: r.wen.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
      name: fix?.name ?? { en: (en[0].toUpperCase() + en.slice(1)).replace(/\s*\((?:\d{4}|\d{4}–\d{4})\)$/, ""), fa: persian(r.fa ?? r.wfa) },
      kind,
      date,
      // A treaty is the year it was signed, not the years it held.
      ...(end !== null && end > date && (kind !== "treaty" || r.kinds.includes("conference")) ? { end } : {}),
      countries: [...new Set(`${r.countries} ${r.parts}`.split(" ").map((q) => byItem.get(q)).filter((c): c is string => !!c))].sort(),
      place,
      tier: Number(r.links) >= 90 ? 1 : Number(r.links) >= 60 ? 2 : 3,
      wikidata: r.e,
      sources: [{ title: `${r.wen} (Wikipedia)`, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(r.wen.replaceAll(" ", "_"))}` }],
    });
  }
  events.sort((a, b) => a.date - b.date || a.tier - b.tier || a.id.localeCompare(b.id));
  await writeFile(path.join(root, "data/events.json"), JSON.stringify({ events }, null, 1) + "\n");
  const count = (key: (e: HistoricalEvent) => string[]) => events.flatMap(key).reduce<Record<string, number>>((n, k) => ({ ...n, [k]: (n[k] ?? 0) + 1 }), {});
  console.log(events.length, "events,", events.filter((e) => e.place).length, "with a place", count((e) => [e.kind]), count((e) => (e.countries.length ? e.countries : ["none"])));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
