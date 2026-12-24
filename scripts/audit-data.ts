/**
 * Data review, automated (PRD §11, "records with a cited source: 100%").
 *
 *   1. Every head-of-state and head-of-government term is compared with Wikidata: P35 (head of state)
 *      and P6 (head of government) statements, with their P580/P582 qualifiers, on the country's state
 *      items. Head-of-government terms missing there are also looked up in P39 (position held) for the
 *      country's prime-minister offices, which is where Wikidata usually keeps them.
 *   2. Every Persian name (people, states, countries) is compared with the item's Persian label,
 *      aliases and Persian Wikipedia title.
 *   3. Every source URL is fetched: it must resolve, and a source cited for a person must mention them.
 *
 * Writes only the problems to artifacts/data-review/audit.csv, worst first, plus a summary in
 * artifacts/data-review/README.md. Fetched pages are cached in .cache/audit/ (delete it to refetch).
 *
 * A row is **open** until it is closed by a correction or by a recorded exception: a term checked
 * by hand or confirmed by its cited source, a holder left out by rule, a Persian name recorded in
 * the overrides. Only open rows go to audit.csv, and any open row fails the run.
 *
 * The run needs the network, so CI does not repeat it. It checks the stamp instead
 * (artifacts/data-review/audit.json): that the audit was run on exactly the data now committed,
 * and found no open row.
 *
 * Run: pnpm data:audit            (add --no-sources to skip the URL check; no stamp is written then)
 *      pnpm data:audit --check    (no network: verify the stamp)
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fold } from "../src/lib/search";
import { HEAD_OF_GOVERNMENT_FROM, OFFICES } from "./offices";

const UA = { "User-Agent": "SynchronicDataAudit/0.1 (open-source history timeline)" };
const root = process.cwd();
const cacheDir = path.join(root, ".cache/audit");
const outDir = path.join(root, "artifacts/data-review");
const checkSources = !process.argv.includes("--no-sources");
const checkOnly = process.argv.includes("--check");
const stampFile = path.join(outDir, "audit.json");

/** A fingerprint of everything the audit reads: the merged data and the recorded exceptions. */
async function dataHash(): Promise<string> {
  const hash = createHash("sha256");
  const dir = path.join(root, "data/merged");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort().map((f) => path.join(dir, f));
  for (const f of [...files, path.join(root, "data/policy/audit-exceptions.json"), path.join(root, "data/overrides/persian-names.json")]) {
    hash.update(path.relative(root, f)).update(await readFile(f));
  }
  return hash.digest("hex");
}
const NOW = new Date().getUTCFullYear();
const FIRST = 1789;

type Localized = { en: string; fa: string };
type Source = { title: string; url: string };
type Term = { person: string; state: string; office: string; title: Localized; start: number; end: number | null; sources: Source[] };
type Person = { id: string; name: Localized; wikidata?: string; sources: Source[] };
type State = { id: string; name: Localized; wikidata?: string; sources: Source[] };
type CountryFile = {
  country: { id: string; name: Localized; wikidata?: string };
  states: State[];
  persons: Person[];
  terms: Term[];
  lane: { sources: Source[] }[];
  flags: { sources: Source[] }[];
};

type Row = {
  severity: "high" | "medium" | "low";
  check: string;
  country: string;
  record: string;
  name: string;
  ours: string;
  wikidata: string;
  detail: string;
  link: string;
  verdict?: string;
  /** Why the row is closed; an open row has none. */
  closed?: string;
  /** The Wikidata item a Persian-name row is about. */
  qid?: string;
  /** For a term Wikidata lacks: what the cited sources must show to confirm it. */
  evidence?: { urls: string[]; names: string[]; start: number | null; end: number | null };
};

const rows: Row[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const years = (s: number | null, e: number | null) => `${s ?? "?"}–${e ?? "…"}`;
const qid = (uri: string) => uri.split("/").pop()!;
const yearOf = (iso?: string) => {
  const m = iso ? /^(-?)(\d+)-/.exec(iso) : null;
  return m ? (m[1] ? -1 : 1) * Number(m[2]) : null;
};

// ---------------------------------------------------------------- fetching, with a cache

async function cached(key: string, load: () => Promise<string>): Promise<string> {
  const file = path.join(cacheDir, createHash("sha1").update(key).digest("hex"));
  try {
    return await readFile(file, "utf8");
  } catch {
    const text = await load();
    await writeFile(file, text);
    return text;
  }
}

async function sparql(query: string): Promise<Record<string, { value: string; "xml:lang"?: string } | undefined>[]> {
  const text = await cached(`sparql:${query}`, async () => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch("https://query.wikidata.org/sparql", {
        method: "POST",
        headers: { ...UA, Accept: "application/sparql-results+json", "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ query }),
      });
      if (res.ok) return res.text();
      if (attempt >= 4 || (res.status !== 429 && res.status < 500)) throw new Error(`Wikidata ${res.status}: ${await res.text()}`);
      await sleep(3000 * (attempt + 1));
    }
  });
  return JSON.parse(text).results.bindings;
}

const chunks = <T>(list: T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

// ---------------------------------------------------------------- 1. terms against P35 / P6 (and P39)

type Statement = { person: string; start: number | null; end: number | null; via: string };

async function termStatements(stateQids: string[]): Promise<Statement[]> {
  const values = stateQids.map((q) => `wd:${q}`).join(" ");
  const bindings = await sparql(`
SELECT ?state ?prop ?person ?start ?end WHERE {
  VALUES ?state { ${values} }
  VALUES (?prop ?p ?ps ) { ("P35" p:P35 ps:P35) ("P6" p:P6 ps:P6) }
  ?state ?p ?st . ?st ?ps ?person ; wikibase:rank ?rank .
  FILTER(?rank != wikibase:DeprecatedRank)
  OPTIONAL { ?st pq:P580 ?start . }
  OPTIONAL { ?st pq:P582 ?end . }
}`);
  return bindings.map((b) => ({
    person: qid(b.person!.value),
    start: yearOf(b.start?.value),
    end: yearOf(b.end?.value),
    via: `${b.prop!.value} on ${qid(b.state!.value)}`,
  }));
}

async function positionStatements(offices: string[]): Promise<Statement[]> {
  const bindings = await sparql(`
SELECT ?office ?person ?start ?end WHERE {
  VALUES ?office { ${offices.map((q) => `wd:${q}`).join(" ")} }
  ?person p:P39 ?st . ?st ps:P39 ?office ; wikibase:rank ?rank .
  FILTER(?rank != wikibase:DeprecatedRank)
  OPTIONAL { ?st pq:P580 ?start . }
  OPTIONAL { ?st pq:P582 ?end . }
}`);
  // A1: an office counts only from the year it became the head of government (Turkey's presidency
  // from 2018), so a president's earlier term is not taken for a prime minister's.
  return bindings.flatMap((b) => {
    const office = qid(b.office!.value);
    const from = HEAD_OF_GOVERNMENT_FROM[office];
    const start = yearOf(b.start?.value);
    const end = yearOf(b.end?.value);
    if (from !== undefined && end !== null && end <= from) return [];
    return [{ person: qid(b.person!.value), start: from !== undefined && start !== null ? Math.max(start, from) : start, end, via: `P39 ${office}` }];
  });
}

/** A person's unbroken time in an office, after joining back-to-back pieces (cabinets, changes of state). */
type Span = { start: number | null; end: number | null; parts: string[]; sources?: string[]; titles?: string[] };

const endOf = (v: number | null) => v ?? NOW;

/** Joins spans that touch or overlap, so "2012–2014, 2014–2017, 2017–2020" compares as 2012–2020. */
function join(spans: Span[]): Span[] {
  const sorted = [...spans].sort((a, b) => (a.start ?? -Infinity) - (b.start ?? -Infinity));
  const out: Span[] = [];
  for (const s of sorted) {
    const last = out.at(-1);
    if (last && last.start !== null && s.start !== null && s.start <= endOf(last.end)) {
      if (last.end !== null && (s.end === null || s.end > last.end)) last.end = s.end;
      last.parts.push(...s.parts);
      last.sources = [...(last.sources ?? []), ...(s.sources ?? [])];
      last.titles = [...(last.titles ?? []), ...(s.titles ?? [])];
    } else out.push({ ...s, parts: [...s.parts], sources: [...(s.sources ?? [])], titles: [...(s.titles ?? [])] });
  }
  return out;
}

const overlap = (a: Span, b: Span) =>
  Math.min(endOf(a.end), endOf(b.end)) - Math.max(a.start ?? -Infinity, b.start ?? -Infinity);

type Verdict = { kind: "ok" } | { kind: "none" } | { kind: "lacksDate"; best: Span } | { kind: "differs"; best: Span; off: number };

/** Compares one of our spans with the Wikidata spans for the same person and office. */
function judge(span: Span, theirs: Span[]): Verdict {
  const best = theirs.filter((t) => overlap(span, t) >= 0).sort((a, b) => overlap(span, b) - overlap(span, a))[0];
  if (!best) return { kind: "none" };
  // Terms that began before the lane's first year may keep their true start.
  const startOk = best.start === null || best.start === span.start || (span.start! <= FIRST && best.start <= FIRST);
  const endOk = best.end === null ? true : span.end === null ? best.end >= NOW : best.end === span.end;
  if (!startOk || !endOk) {
    const off = Math.max(
      best.start === null ? 0 : Math.abs(best.start - span.start!),
      span.end !== null && best.end !== null ? Math.abs(best.end - span.end) : 0,
    );
    return { kind: "differs", best, off };
  }
  if (best.start === null || (best.end === null && span.end !== null)) return { kind: "lacksDate", best };
  return { kind: "ok" };
}

function compareTerms(file: CountryFile, statements: { P35: Statement[]; P6: Statement[]; P39: Statement[] }) {
  const persons = new Map(file.persons.map((p) => [p.id, p]));
  const stateQid = new Map(file.states.map((x) => [x.id, x.wikidata]));
  const country = file.country.id;
  const ours = new Set<string>();

  // Group our terms by person and office, across the country's states, and join them.
  const groups = new Map<string, { person: string; office: string; spans: Span[] }>();
  for (const t of file.terms) {
    const key = `${t.person}|${t.office}`;
    const g = groups.get(key) ?? { person: t.person, office: t.office, spans: [] };
    g.spans.push({ start: t.start, end: t.end, parts: [t.state], sources: t.sources.map((x) => x.url), titles: [t.title.en] });
    groups.set(key, g);
  }
  const wdSpans = (list: Statement[], q: string) =>
    join(list.filter((s) => s.person === q).map((s) => ({ start: s.start, end: s.end, parts: [s.via] })));

  for (const g of groups.values()) {
    const person = persons.get(g.person);
    const q = person?.wikidata;
    const name = person?.name.en ?? g.person;
    if (!q) {
      rows.push({ severity: "high", check: "term: person has no Wikidata id", country, record: g.office, name, ours: g.spans.map((s) => years(s.start, s.end)).join(", "), wikidata: "", detail: "", link: "" });
      continue;
    }
    const link = `https://www.wikidata.org/wiki/${q}`;
    const leader = g.office === "leader";
    const prop = g.office === "head-of-government" ? "P6" : "P35";
    // A leader (party chief, Supreme Leader) may also sit in Wikidata as head of state or government.
    if (leader) ours.add(`P35:${q}`).add(`P6:${q}`);
    else ours.add(`${prop}:${q}`);
    let theirs = leader ? wdSpans([...statements.P35, ...statements.P6], q) : wdSpans(statements[prop], q);
    let source = leader ? "P35/P6" : prop;
    if (theirs.length === 0 && g.office === "head-of-government") {
      theirs = wdSpans(statements.P39, q);
      source = "P6 or P39";
    }

    // R4: party leaders are modelled apart from the formal head of state, which Wikidata's P35 holds;
    // R8: other offices (Iran's presidents of 1980–1989) are neither P35 nor P6.
    if (leader || g.office === "other") continue;
    const report = (span: Span, against: Span[], what: string) => {
      const record = `${g.office} · ${[...new Set(span.parts)].join(", ")}`;
      const verdict = judge(span, against);
      const note = verified[`${q}:${g.office}:${span.start}-${span.end}`];
      if (note && verdict.kind !== "ok") {
        rows.push({ severity: "low", check: "term: checked by hand", country, record, name, ours: years(span.start, span.end), wikidata: verdict.kind === "none" ? "" : years(verdict.best.start, verdict.best.end), detail: note, link, verdict: "verified" });
        return;
      }
      if (verdict.kind === "none") {
        const others = against.map((t) => years(t.start, t.end)).join(", ");
        rows.push({
          severity: leader ? "low" : "medium",
          check: leader ? "term: leader not modelled in Wikidata P35/P6" : `term: not in Wikidata ${what}`,
          country, record, name, ours: years(span.start, span.end), wikidata: others,
          detail: others ? "Wikidata has other terms for this person, not this one." : "Check the source; Wikidata may be incomplete.",
          link,
          evidence: leader ? undefined : { urls: [...new Set(span.sources)], names: [person?.name.en ?? name], start: span.start, end: span.end },
        });
      } else if (verdict.kind === "differs") {
        rows.push({
          severity: leader ? "low" : verdict.off > 1 || (span.end === null && verdict.best.end !== null) ? "high" : "medium",
          check: leader ? "term: leader's years differ from a P35/P6 office" : "term: years differ",
          country, record, name, ours: years(span.start, span.end), wikidata: years(verdict.best.start, verdict.best.end),
          detail: `via ${[...new Set(verdict.best.parts)].join(", ")}`, link,
        });
      } else if (verdict.kind === "lacksDate") {
        rows.push({ severity: "low", check: "term: Wikidata lacks a date", country, record, name, ours: years(span.start, span.end), wikidata: years(verdict.best.start, verdict.best.end), detail: `via ${[...new Set(verdict.best.parts)].join(", ")}`, link, evidence: { urls: [...new Set(span.sources)], names: [person?.name.en ?? name], start: span.start, end: span.end } });
      }
    };

    for (const span of join(g.spans)) {
      const states = [...new Set(span.parts)];
      // R1: a term that runs across states of the lane (First Consul, then Emperor) is compared
      // state by state with each state's item when the joined term does not match.
      if (!leader && states.length > 1 && judge(span, theirs).kind === "differs") {
        for (const state of states) {
          const piece = join(g.spans.filter((x) => x.parts.includes(state)))[0];
          const item = stateQid.get(state);
          const own = item ? wdSpans(statements[prop].filter((x) => x.via.endsWith(` on ${item}`)), q) : [];
          report(piece, own, `${prop} for this state`);
        }
        continue;
      }
      // R1: pieces under different titles (Chairman, then President) are checked one by one when
      // Wikidata has nothing to compare them with, so each can be confirmed by its own source.
      const titles = [...new Set(span.titles)];
      if (titles.length > 1 && judge(span, theirs).kind === "none") {
        for (const title of titles) {
          const pieces = g.spans.filter((x) => x.titles?.includes(title) && overlap(x, span) >= 0);
          for (const piece of join(pieces)) report(piece, theirs, source);
        }
        continue;
      }
      report(span, theirs, source);
    }
  }

  // Statements in our years that the data does not have.
  for (const prop of ["P35", "P6"] as const) {
    const seen = new Set<string>();
    for (const s of statements[prop]) {
      if (ours.has(`${prop}:${s.person}`) || seen.has(s.person)) continue;
      if ((s.end ?? NOW) < FIRST || (s.start ?? FIRST) > NOW) continue;
      seen.add(s.person);
      missing.push({ country, prop, statement: s });
    }
  }
}

const missing: { country: string; prop: "P35" | "P6"; statement: Statement }[] = [];

/** Terms checked by hand against a source, keyed "QID:office:start-end" (data/policy/audit-exceptions.json). */
let verified: Record<string, string> = {};

// ---------------------------------------------------------------- 2. Persian names

type Labels = { en: string[]; fa: string[] };

async function labels(qids: string[]): Promise<Map<string, Labels>> {
  const out = new Map<string, Labels>();
  for (const batch of chunks(qids, 150)) {
    const bindings = await sparql(`
SELECT ?item ?name ?kind WHERE {
  VALUES ?item { ${batch.map((q) => `wd:${q}`).join(" ")} }
  { ?item rdfs:label ?name . FILTER(LANG(?name) IN ("fa", "en", "mul")) BIND("label" AS ?kind) }
  UNION
  { ?item skos:altLabel ?name . FILTER(LANG(?name) IN ("fa", "en", "mul")) BIND("alias" AS ?kind) }
  UNION
  { ?article schema:about ?item ; schema:isPartOf <https://fa.wikipedia.org/> ; schema:name ?name . BIND("label" AS ?kind) }
}`);
    // Labels before aliases, so the first English name is the one Wikidata shows.
    bindings.sort((a, b) => (a.kind!.value === b.kind!.value ? 0 : a.kind!.value === "label" ? -1 : 1));
    for (const b of bindings) {
      const entry = out.get(qid(b.item!.value)) ?? { en: [], fa: [] };
      const lang = b.name!["xml:lang"];
      // A Persian Wikipedia title such as "عباس میرزا (شاهزاده)" counts without its disambiguator.
      const value = b.name!.value.replace(/\s*\([^)]*\)\s*$/, "");
      if (lang === "fa") entry.fa.push(value);
      else if (lang === "en" || lang === "mul") entry.en.push(value);
      out.set(qid(b.item!.value), entry);
    }
    await sleep(500);
  }
  return out;
}

function comparePersian(country: string, record: string, ours: Localized, q: string | undefined, known: Map<string, Labels>) {
  if (!q) return;
  const fa = known.get(q)?.fa ?? [];
  const link = `https://www.wikidata.org/wiki/${q}`;
  if (fa.length === 0) {
    rows.push({ severity: "medium", check: "Persian name: no Persian label on Wikidata", country, record, name: ours.en, ours: ours.fa, wikidata: "", detail: "Transliterated by hand; needs a Persian reader.", link, qid: q });
    return;
  }
  const mine = fold(ours.fa).replace(/\s/g, "");
  if (fa.some((f) => fold(f).replace(/\s/g, "") === mine)) return;
  rows.push({ severity: "medium", check: "Persian name: differs from Wikidata", country, record, name: ours.en, ours: ours.fa, wikidata: [...new Set(fa)].slice(0, 3).join(" | "), detail: "", link, qid: q });
}

/**
 * The Persian-name review sheet: every name that differs from Wikidata or has no Persian label,
 * with a proposal under the naming rule (docs/data-rules.md, "Persian names"):
 *
 * - **States** use their official Persian name: the file's `officialName.fa`, else the Persian
 *   Wikipedia title, else the Wikidata label, else ours.
 * - **People** use the short common name: ours, the Wikidata label or the Persian Wikipedia
 *   title, each without a disambiguator in brackets or a leading honorific, and the shortest of
 *   them that keeps a regnal number when the English name has one.
 *
 * Nothing is applied; the sheet is for review.
 */
const HONORIFIC = /^(ملکه|امپراتور|امپراتریس|پادشاه|شاهزاده|سر|مارشال)\s+/;
const ORDINAL = /\b([IVX]+|\d+(st|nd|rd|th))\b/;
const ORDINAL_FA = /(یکم|اول|دوم|سوم|چهارم|پنجم|ششم|هفتم|هشتم|نهم|دهم|یازدهم|دوازدهم|سیزدهم|چهاردهم|پانزدهم|شانزدهم)/;

/** Shortens by dropping parts (brackets, honorifics, extra words), never by preferring another spelling. */
function shortName(candidates: (string | undefined)[], english: string): string | null {
  const clean = (c: string) => c.replace(/\s*\([^)]*\)\s*/g, " ").replace(HONORIFIC, "").replace(/\s+/g, " ").trim();
  const [ours, ...others] = candidates.map((c) => (c ? clean(c) : undefined));
  if (!ours) return null;
  const words = (c: string) => c.split(/[\s-]+/).length;
  const needsOrdinal = ORDINAL.test(english);
  const fewer = others.filter(
    (c): c is string => !!c && words(c) < words(ours) && c.length < ours.length && (!needsOrdinal || ORDINAL_FA.test(c)),
  );
  return fewer.sort((a, b) => words(a) - words(b))[0] ?? ours;
}

async function persianSheet(files: CountryFile[]) {
  const noOfficialName = (JSON.parse(await readFile(path.join(root, "data/policy/audit-exceptions.json"), "utf8")) as { noOfficialName: Record<string, string> }).noOfficialName;
  const wanted = rows.filter((r) => r.check.startsWith("Persian name") && r.qid);
  const info = new Map<string, { label?: string; title?: string; url?: string }>();
  for (const batch of chunks([...new Set(wanted.map((r) => r.qid!))], 150)) {
    const bindings = await sparql(`
SELECT ?item ?label ?title ?article WHERE {
  VALUES ?item { ${batch.map((q) => `wd:${q}`).join(" ")} }
  OPTIONAL { ?item rdfs:label ?label . FILTER(LANG(?label) = "fa") }
  OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://fa.wikipedia.org/> ; schema:name ?title . }
}`);
    for (const b of bindings)
      info.set(qid(b.item!.value), { label: b.label?.value, title: b.title?.value, url: b.article?.value });
  }
  const states = new Map(files.flatMap((f) => f.states.map((x) => [x.id, x] as const)));
  const header = ["kind", "type", "country", "record", "english", "ours", "wikidata_label", "fawiki_title", "proposed", "change", "basis", "link", "verdict", "fix"];
  const lines = [header.join(",")];
  let changes = 0;
  for (const r of wanted.sort((a, b) => a.check.localeCompare(b.check) || a.country.localeCompare(b.country) || a.name.localeCompare(b.name))) {
    const i = info.get(r.qid!) ?? {};
    const title = i.title?.replace(/\s*\([^)]*\)\s*$/, "");
    const isState = r.record.startsWith("state ");
    const state = isState ? states.get(r.record.slice(6)) : undefined;
    let proposed: string;
    let basis: string;
    if (isState) {
      const official = (state as { officialName?: Localized } | undefined)?.officialName?.fa;
      // An article title is not an official name ("هند" for the Republic of India), so without a
      // recorded official name the state keeps ours and the row asks for one.
      proposed = official ?? r.ours;
      const none = noOfficialName[r.record.slice(6)];
      basis = official ? "state: official name in our file" : none ? `state: confirmed to have no official name. ${none}` : "state: no official Persian name recorded; please supply one";
    } else if (r.record === "country") {
      proposed = r.ours;
      basis = "country: modern common name, unchanged";
    } else {
      proposed = shortName([r.ours, i.label, title], r.name) ?? r.ours;
      basis = proposed === r.ours ? "person: ours is already the short common name" : "person: short common name";
    }
    const change = fold(proposed).replace(/\s/g, "") !== fold(r.ours).replace(/\s/g, "");
    if (change) changes++;
    lines.push(
      [r.check.includes("differs") ? "differs" : "no Persian label", isState ? "state" : r.record === "country" ? "country" : "person", r.country, r.record, r.name, r.ours, i.label ?? "", i.title ?? "", proposed, change ? "yes" : "no", basis, i.url ?? r.link, "", ""]
        .map(csv)
        .join(","),
    );
  }
  await writeFile(path.join(outDir, "persian-names.csv"), "\uFEFF" + lines.join("\n") + "\n");
  return { rows: wanted.length, changes };
}

// ---------------------------------------------------------------- 3. source URLs

const text = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&");

async function fetchPage(url: string): Promise<{ status: number; body: string; error?: string }> {
  const load = async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(url, { headers: UA, redirect: "follow", signal: AbortSignal.timeout(20000) });
        // Wikimedia rate-limits bursts: wait as asked and try again, rather than report a dead link.
        if ((res.status === 429 || res.status >= 500) && attempt < 6) {
          const wait = Number(res.headers.get("retry-after")) || 5 * (attempt + 1);
          await sleep(wait * 1000);
          continue;
        }
        const body = res.ok ? fold(text(await res.text())) : "";
        await sleep(400); // only pages really fetched; the cached ones cost nothing
        return JSON.stringify({ status: res.status, body });
      } catch (err) {
        if (attempt < 2) continue;
        return JSON.stringify({ status: 0, body: "", error: String(err) });
      }
    }
  };
  const raw = await cached(`url:${url}`, load);
  const page = JSON.parse(raw) as { status: number; body: string; error?: string };
  return page;
}

function mentions(page: string, names: string[]): boolean {
  for (const name of names) {
    const n = fold(name);
    if (n.length >= 3 && page.includes(n)) return true;
    // "Mehmed VI Vahideddin" is cited on a page that says "Mehmed VI": first and last word both present.
    // Hyphens split too: "Asef al-Dowleh" is cited on a page that says "Asef od-Dowleh".
    const words = n.split(/[ -]/).filter((w) => w.length >= 3);
    if (words.length >= 2 && page.includes(words[0]) && page.includes(words.at(-1)!)) return true;
  }
  return false;
}

async function checkUrls(files: CountryFile[], known: Map<string, Labels>) {
  type Use = { country: string; record: string; people: Set<string> };
  const uses = new Map<string, Use>();
  const note = (url: string, country: string, record: string, person?: string) => {
    const use = uses.get(url) ?? { country, record, people: new Set<string>() };
    if (person) use.people.add(person);
    uses.set(url, use);
  };
  const names = new Map<string, string[]>();
  const spelled = (JSON.parse(await readFile(path.join(root, "data/policy/audit-exceptions.json"), "utf8")) as { sourceNames?: Record<string, string> }).sourceNames ?? {};
  for (const file of files) {
    const c = file.country.id;
    for (const p of file.persons) {
      names.set(p.id, [p.name.en, ...(p.wikidata ? [...(known.get(p.wikidata)?.en ?? []), ...(spelled[p.wikidata] ? [spelled[p.wikidata]] : [])] : [])]);
      for (const s of p.sources) note(s.url, c, `person ${p.id}`, p.id);
    }
    for (const t of file.terms) for (const s of t.sources) note(s.url, c, `term ${t.person}`, t.person);
    for (const s of file.states) for (const src of s.sources) note(src.url, c, `state ${s.id}`);
    for (const l of file.lane) for (const src of l.sources) note(src.url, c, "lane");
    for (const f of file.flags) for (const src of f.sources) note(src.url, c, "flag");
  }

  const urls = [...uses.keys()];
  let done = 0;
  const queue = [...urls];
  const worker = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      const page = await fetchPage(url);
      const use = uses.get(url)!;
      if (page.status < 200 || page.status >= 400) {
        rows.push({ severity: "high", check: "source: does not resolve", country: use.country, record: use.record, name: "", ours: url, wikidata: "", detail: page.error ?? `HTTP ${page.status}`, link: url });
      } else {
        for (const person of use.people) {
          if (!mentions(page.body, names.get(person) ?? [person])) {
            rows.push({ severity: "high", check: "source: does not mention the person", country: use.country, record: use.record, name: names.get(person)?.[0] ?? person, ours: url, wikidata: "", detail: "", link: url });
          }
        }
      }
      if (++done % 50 === 0) console.log(`  sources: ${done}/${urls.length}`);
    }
  };
  await Promise.all(Array.from({ length: 2 }, worker));
  return urls.length;
}

// ---------------------------------------------------------------- 4. terms Wikidata lacks, confirmed by their sources

/**
 * A term Wikidata does not have is `source-confirmed` when a cited page states it as a range:
 * "1873–1874", "26 November 1873 – 22 May 1874", "from 1912 to 1916", or "1990 – present" for an
 * open term, with no other year in between; or as a row of a list (see `rowStates`). A term within one year needs that year within
 * 400 characters of the person's name. Merely containing both years somewhere is too weak (a
 * birth or death date can supply one), so that looser result is only noted in `detail`.
 */
const WINDOW = 400;
const confirmed = { strict: 0, loose: 0, total: 0 };
const GAP = "(?:(?!\\d{4}).){0,40}?";

function statesRange(page: string, start: number, end: number | null): boolean {
  const pattern =
    end === null
      ? `(?:${start}${GAP}(?:–|-|—)\\s*(?:present|incumbent)|since ${start})`
      : `${start}${GAP}(?:–|-|—|\\bto\\b|\\buntil\\b)${GAP}${end}`;
  return new RegExp(pattern).test(page);
}

/**
 * A list article states a term as a table row: the name, then the start date and the end date in
 * the next cells, with no dash between them. That counts when the full name is followed, within
 * 250 characters, by the start year and then the end year with no other year between. Lifespans
 * in brackets after the name, "(1754–1838)", are skipped.
 */
function rowStates(page: string, names: string[], start: number, end: number): boolean {
  const range = new RegExp(`${start}${GAP}${end}`);
  for (const key of new Set(names.map(fold).filter((k) => k.length >= 6)))
    for (let at = page.indexOf(key); at !== -1; at = page.indexOf(key, at + 1)) {
      const row = page.slice(at + key.length, at + key.length + 250).replace(/\([^)]{0,30}\)/g, " ");
      const first = row.search(/\d{4}/);
      if (first !== -1 && row.slice(first).search(range) === 0) return true;
    }
  return false;
}

function yearNearName(page: string, names: string[], year: string): boolean {
  const keys = names.flatMap((n) => {
    const words = fold(n).split(" ").filter((w) => w.length >= 3);
    return [fold(n), words.at(-1) ?? ""].filter((k) => k.length >= 3);
  });
  for (const key of new Set(keys))
    for (let at = page.indexOf(key); at !== -1; at = page.indexOf(key, at + 1))
      if (page.slice(Math.max(0, at - WINDOW), at + key.length + WINDOW).includes(year)) return true;
  return false;
}

function confirmFromSources(known: Map<string, Labels>, files: CountryFile[]) {
  const qidOf = new Map(files.flatMap((f) => f.persons.map((p) => [p.name.en, p.wikidata] as const)));
  for (const row of rows) {
    if (!row.evidence) continue;
    confirmed.total++;
    const { urls, names, start, end } = row.evidence;
    const q = qidOf.get(names[0]);
    const allNames = [...names, ...(q ? (known.get(q)?.en ?? []) : [])];
    // An open term has no end year to find.
    const wanted = [start, end].filter((y): y is number => y !== null).map(String);
    let strict: string | null = null;
    let loose: string | null = null;
    for (const url of urls) {
      const file = path.join(cacheDir, createHash("sha1").update(`url:${url}`).digest("hex"));
      let body = "";
      try {
        body = (JSON.parse(readFileSync(file, "utf8")) as { body: string }).body;
      } catch {
        continue;
      }
      if (!loose && wanted.every((y) => body.includes(y))) loose = url;
      const ok =
        start !== null &&
        (start === end ? yearNearName(body, allNames, String(start)) : statesRange(body, start, end) || (end !== null && rowStates(body, allNames, start, end)));
      if (!strict && ok) strict = url;
    }
    if (strict) {
      row.verdict = "source-confirmed";
      row.severity = "low";
      row.detail = `${row.check === "term: Wikidata lacks a date" ? `${row.detail}. ` : ""}${start === end ? "The year appears next to the name" : "The term's years appear as a range"} in ${strict}.`;
      confirmed.strict++;
    } else if (loose) {
      row.detail += ` Both years appear in ${loose}, but not as a range: check by hand.`;
      confirmed.loose++;
    }
  }
}

// ---------------------------------------------------------------- main

const csv = (v: string) => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

async function check() {
  let stamp: { data: string; open: number; checked: string };
  try {
    stamp = JSON.parse(await readFile(stampFile, "utf8"));
  } catch {
    console.error("✗ No audit stamp. Run `pnpm data:audit` and commit artifacts/data-review/.");
    process.exit(1);
  }
  const now = await dataHash();
  if (stamp.data !== now) {
    console.error("✗ The data changed since the audit ran. Run `pnpm data:audit` and commit artifacts/data-review/.");
    process.exit(1);
  }
  if (stamp.open > 0) {
    console.error(`✗ ${stamp.open} open audit row(s): see artifacts/data-review/audit.csv. Close each by a correction or a recorded exception.`);
    process.exit(1);
  }
  console.log(`Audit of ${stamp.checked}: no open rows, and the data has not changed since.`);
}

async function main() {
  if (checkOnly) return check();
  await mkdir(cacheDir, { recursive: true });
  await mkdir(outDir, { recursive: true });
  const dir = path.join(root, "data/merged");
  const files: CountryFile[] = [];
  for (const name of (await readdir(dir)).filter((f) => f.endsWith(".json")).sort())
    files.push(JSON.parse(await readFile(path.join(dir, name), "utf8")));

  verified = (JSON.parse(await readFile(path.join(root, "data/policy/audit-exceptions.json"), "utf8")) as { verified: Record<string, string> }).verified;
  console.log("Terms against Wikidata P35/P6 …");
  let terms = 0;
  for (const file of files) {
    const items = [...new Set([file.country.wikidata, ...file.states.map((s) => s.wikidata)].filter((q): q is string => !!q))];
    const both = await termStatements(items);
    const P39 = OFFICES[file.country.id] ? await positionStatements(OFFICES[file.country.id]) : [];
    compareTerms(file, {
      P35: both.filter((s) => s.via.startsWith("P35")),
      P6: both.filter((s) => s.via.startsWith("P6")),
      P39,
    });
    terms += file.terms.length;
    await sleep(500);
  }

  console.log("Persian names against Wikidata labels …");
  const qids = [
    ...new Set(
      files.flatMap((f) => [f.country.wikidata, ...f.states.map((s) => s.wikidata), ...f.persons.map((p) => p.wikidata)]),
    ),
  ].filter((q): q is string => !!q);
  const known = await labels([...qids, ...new Set(missing.map((m) => m.statement.person))]);
  const exceptions = (JSON.parse(await readFile(path.join(root, "data/policy/audit-exceptions.json"), "utf8")) as { missing: Record<string, string> }).missing;
  // Holders left out by rule are recorded in each country's curated file, with the office and the reason.
  const curatedNames = new Map<string, string>();
  for (const name of (await readdir(path.join(root, "data/overrides/countries"))).filter((f) => f.endsWith(".json"))) {
    const c = JSON.parse(await readFile(path.join(root, "data/overrides/countries", name), "utf8")) as {
      exclude: { wikidata: string; reason: string }[];
      persons: { wikidata: string; name?: { fa?: string }; note?: string }[];
    };
    for (const x of c.exclude) exceptions[x.wikidata] ??= x.reason;
    for (const p of c.persons) if (p.name?.fa) curatedNames.set(p.wikidata, p.note ?? "kept in the curated file");
  }
  const recordedNames = JSON.parse(await readFile(path.join(root, "data/policy/audit-exceptions.json"), "utf8")) as { persianNames?: Record<string, string> };
  const manualNames = (JSON.parse(await readFile(path.join(root, "data/overrides/persian-names.json"), "utf8")) as { names: Record<string, string> }).names;
  const addedNames = new Set((JSON.parse(await readFile(path.join(root, "data/overrides/heads-of-government.json"), "utf8")) as { terms: { person: string }[] }).terms.map((t) => t.person));
  let excepted = 0;
  for (const { country, prop, statement: s } of missing) {
    if (exceptions[s.person]) {
      excepted++;
      continue;
    }
    rows.push({
      severity: "medium",
      check: `missing from data: Wikidata ${prop} holder`,
      country, record: prop === "P35" ? "head-of-state" : "head-of-government",
      name: known.get(s.person)?.en[0] ?? s.person, ours: "", wikidata: years(s.start, s.end),
      detail: `via ${s.via}. Acting holders and offices we model differently also show here.`, link: `https://www.wikidata.org/wiki/${s.person}`,
    });
  }
  let names = 0;
  for (const file of files) {
    const c = file.country.id;
    comparePersian(c, "country", file.country.name, file.country.wikidata, known);
    for (const s of file.states) comparePersian(c, `state ${s.id}`, s.name, s.wikidata, known);
    for (const p of file.persons) comparePersian(c, `person ${p.id}`, p.name, p.wikidata, known);
    names += 1 + file.states.length + file.persons.length;
  }

  let urls = 0;
  if (checkSources) {
    console.log("Source URLs …");
    urls = await checkUrls(files, known);
  }

  if (checkSources) confirmFromSources(known, files);

  // Which rows are closed, and by what.
  for (const r of rows) {
    if (r.verdict === "verified") r.closed = "checked by hand (data/policy/audit-exceptions.json)";
    else if (r.verdict === "source-confirmed") r.closed = "confirmed by its cited source";
    else if (r.check.startsWith("Persian name") && r.qid) {
      const q = r.qid;
      if (recordedNames.persianNames?.[q]) r.closed = `recorded: ${recordedNames.persianNames[q]}`;
      else if (curatedNames.has(q)) r.closed = `kept by the curated file: ${curatedNames.get(q)}`;
      else if (manualNames[q]) r.closed = "recorded in data/overrides/persian-names.json";
      else if (addedNames.has(q)) r.closed = "recorded in data/overrides/heads-of-government.json";
    }
  }
  const closedRows = rows.filter((r) => r.closed);
  const all = rows.length;
  rows.splice(0, rows.length, ...rows.filter((r) => !r.closed));

  const order = { high: 0, medium: 1, low: 2 };
  rows.sort((a, b) => order[a.severity] - order[b.severity] || a.check.localeCompare(b.check) || a.country.localeCompare(b.country) || a.name.localeCompare(b.name));
  const header = ["severity", "check", "country", "record", "name", "ours", "wikidata", "detail", "link", "verdict", "fix"];
  const lines = [header.join(","), ...rows.map((r) => [r.severity, r.check, r.country, r.record, r.name, r.ours, r.wikidata, r.detail, r.link, r.verdict ?? "", ""].map(csv).join(","))];
  await writeFile(path.join(outDir, "audit.csv"), "﻿" + lines.join("\n") + "\n");
  closedRows.sort((a, b) => a.check.localeCompare(b.check) || a.country.localeCompare(b.country) || a.name.localeCompare(b.name));
  const closedLines = [["check", "country", "record", "name", "ours", "wikidata", "closed by", "link"].join(","), ...closedRows.map((r) => [r.check, r.country, r.record, r.name, r.ours, r.wikidata, r.closed!, r.link].map(csv).join(","))];
  await writeFile(path.join(outDir, "audit-closed.csv"), "﻿" + closedLines.join("\n") + "\n");
  const persian = await persianSheet(files);

  const counts = new Map<string, number>();
  for (const r of rows) counts.set(`${r.severity}|${r.check}`, (counts.get(`${r.severity}|${r.check}`) ?? 0) + 1);
  const summary = [
    "# Data review",
    "",
    `Generated by \`pnpm data:audit\` on ${new Date().toISOString().slice(0, 10)}.`,
    "",
    `**${rows.length} open row${rows.length === 1 ? "" : "s"}.** The audit raised ${all} rows; ${closedRows.length} are closed by a recorded exception and listed, with what closed each, in [audit-closed.csv](audit-closed.csv). CI fails while any row is open, or if the data changed after this run.`,
    "",
    `Checked ${terms} terms against Wikidata P35/P6 (and P39 for heads of government), ${names} Persian names against Wikidata labels${checkSources ? `, and ${urls} source URLs` : ""}.`,
    "",
    "A row closes only by a correction or a recorded exception: a term checked by hand or confirmed by its cited source, a holder left out by rule, a Persian name recorded in the overrides. Open rows are in [audit.csv](audit.csv).",
    "",
    "| Closed by | Rows |",
    "| --- | ---: |",
    ...[...Map.groupBy(closedRows, (r) => r.closed!.split(":")[0])].map(([k, v]) => `| ${k} | ${v.length} |`),
    "",
    "| Severity | Open check | Rows |",
    "| --- | --- | ---: |",
    ...[...counts].map(([k, n]) => {
      const [s, c] = k.split("|");
      return `| ${s} | ${c} | ${n} |`;
    }),
    "",
    ...(checkSources
      ? [
          `Source URLs: ${rows.filter((r) => r.check === "source: does not resolve").length} of ${urls} do not resolve; ${rows.filter((r) => r.check === "source: does not mention the person").length} cited for a person do not mention them.`,
          "",
          `Terms Wikidata lacks: ${confirmed.strict} of ${confirmed.total} are \`source-confirmed\` (a cited page states the years as a range, or a single-year term's year next to the name) and moved to *low*. ${confirmed.loose} more have both years somewhere on the page but not as a range; ${confirmed.total - confirmed.strict - confirmed.loose} have neither. Those ${confirmed.total - confirmed.strict} are left for a person to check.`,
          "",
        ]
      : []),
    `Persian names that differ from Wikidata or have no Persian label are also in [persian-names.csv](persian-names.csv) (${persian.rows} rows), with a proposal under the naming rule (states: official name; people: short common name). ${persian.changes} of them would change.`,
    "",
    `${excepted} Wikidata holders the data leaves out on purpose are not listed; each has its rule in [data/policy/audit-exceptions.json](../../data/policy/audit-exceptions.json).`,
    "",
    "**Severity.** *high*: a source that fails, or years more than one apart. *medium*: a one-year difference, a record Wikidata lacks or has and we do not, a Persian name that differs or has no Wikidata label. *low*: Wikidata lacks a date, or models the office differently.",
    "",
    "Wikidata is a cross-check, not the truth: where it disagrees, the cited source decides.",
    "",
  ].join("\n");
  await writeFile(path.join(outDir, "README.md"), summary);
  if (checkSources) await writeFile(stampFile, JSON.stringify({ data: await dataHash(), open: rows.length, closed: closedRows.length, checked: new Date().toISOString().slice(0, 10) }, null, 2) + "\n");
  else console.log("Sources were not checked, so no stamp was written.");
  console.log(`\n${closedRows.length} row(s) closed by a recorded exception → audit-closed.csv`);
  console.log(`\n${rows.length} open row(s) → ${path.relative(root, path.join(outDir, "audit.csv"))}`);
  for (const [k, n] of counts) console.log(`  ${n.toString().padStart(4)}  ${k.replace("|", "  ")}`);
  if (rows.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
