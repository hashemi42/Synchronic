import { describe, expect, it } from "vitest";
import { getCountryFile, getMergedFile } from "@/lib/data/load";
import { resolveRuledBy } from "@/lib/data/resolve";
import type { LanePeriod } from "@/lib/data/schema";
import { validateCountryFile } from "@/lib/data/validate";
import { besideModel, buildLaneModel, reignAt, termsIn } from "./model";
import { currentRows, inWindow, isCurrent, layoutStreams, rowsIn, streamEnd, streamSpan } from "./streams";

const lane = (id: string) => getCountryFile(id)!.lane;
const rowOf = (layout: ReturnType<typeof layoutStreams>, state: string) => [...new Set(layout.streams.filter((s) => s.period.state === state).map((s) => s.row))];
const FULL = { from: 1789, to: 2026 };

describe("layoutStreams", () => {
  it("gives each state beside the lane one row, and packs states that never met into the same row", () => {
    const italy = layoutStreams(lane("italy"));
    // Papal States, Tuscany, Napoleon's Kingdom of Italy, the Two Sicilies and the Social Republic.
    expect(new Set(italy.streams.map((s) => s.period.state)).size).toBe(5);
    for (const state of ["papal-states", "grand-duchy-of-tuscany", "napoleonic-kingdom-of-italy", "kingdom-of-the-two-sicilies", "italian-social-republic"]) {
      expect(rowOf(italy, state)).toHaveLength(1);
    }
    // The Papal States' three periods share one row, broken where the French held Rome.
    expect(italy.streams.filter((s) => s.period.state === "papal-states")).toHaveLength(3);
    // Tuscany ended in 1801 and the Kingdom of Italy began in 1805: one row. In 1816 three states stand at once.
    expect(rowOf(italy, "grand-duchy-of-tuscany")).not.toEqual(rowOf(italy, "papal-states"));
    expect(italy.rows).toBe(3);
    expect(new Set([rowOf(italy, "papal-states")[0], rowOf(italy, "grand-duchy-of-tuscany")[0], rowOf(italy, "kingdom-of-the-two-sicilies")[0]]).size).toBe(3);
  });

  it("never puts two streams that stand at the same time in one row", () => {
    for (const id of ["italy", "china", "france", "india", "germany", "turkey", "iran"]) {
      const { streams } = layoutStreams(lane(id));
      for (const a of streams)
        for (const b of streams) {
          if (a === b || a.row !== b.row || a.period.state === b.period.state) continue;
          expect(a.period.start < streamEnd(b.period) && b.period.start < streamEnd(a.period), `${id}: ${a.period.state} and ${b.period.state}`).toBe(false);
        }
    }
  });

  it("leaves lanes with no state beside them without streams", () => {
    for (const id of ["russia", "uk", "us", "japan"]) expect(layoutStreams(lane(id))).toEqual({ streams: [], rows: 0 });
  });

  it("joins a rival to the main state it becomes, and nothing else", () => {
    const turkey = layoutStreams(lane("turkey"));
    expect(turkey.streams).toHaveLength(1);
    expect(turkey.streams[0]).toMatchObject({ period: { state: "ankara-government", kind: "rival", start: 1920, end: 1922 } });
    expect(turkey.streams[0].joins).toMatchObject({ state: "ankara-government", kind: "state", start: 1922 });
    // East Germany ends in 1990 without becoming the Federal Republic: no joiner.
    const germany = layoutStreams(lane("germany"));
    expect(germany.streams).toEqual([expect.objectContaining({ period: expect.objectContaining({ state: "east-germany", start: 1949, end: 1990 }), joins: null })]);
    expect(layoutStreams(lane("italy")).streams.every((s) => s.joins === null)).toBe(true);
  });

  it("keeps a lane's ruled-by period in the main sequence, out of the streams (fixture)", () => {
    const src = [{ title: "Test", url: "https://example.org" }];
    const name = (en: string) => ({ en, fa: en });
    const result = validateCountryFile({
      country: { id: "testland", name: name("Testland"), wikidata: "Q1", sources: src },
      states: [
        { id: "kingdom-of-testland", name: name("Kingdom of Testland"), start: 1830, end: null, wikidata: "Q2", sources: src },
        { id: "free-testland", name: name("Free Testland"), start: 1820, end: 1830, wikidata: "Q4", sources: src },
      ],
      persons: [{ id: "rebel", name: name("A Rebel"), wikidata: "Q3", sources: src }],
      lane: [
        { country: "testland", state: null, ruler: { country: "turkey", state: "ottoman-empire" }, kind: "ruled-by", label: name("Ottoman Testland"), start: 1789, end: 1830, sources: src },
        { country: "testland", state: "free-testland", kind: "rival", start: 1820, end: 1830, sources: src },
        { country: "testland", state: "kingdom-of-testland", kind: "state", start: 1830, end: null, sources: src },
      ],
      terms: [{ person: "rebel", state: "free-testland", office: "head-of-state", title: name("Leader"), start: 1820, end: 1830, sources: src }],
    });
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    const file = resolveRuledBy(result.data, (id) => (id === "turkey" ? getMergedFile("turkey") : undefined));
    const layout = layoutStreams(file.lane);
    expect(layout.streams.map((s) => s.period.state)).toEqual(["free-testland"]);
    expect(layout.streams[0].joins).toBeNull();
    const model = buildLaneModel(file);
    // The band still draws the Ottoman years with the sultans' reigns; the rival keeps its own leader.
    expect(model.mainline.map((p) => p.kind)).toEqual(["ruled-by", "state"]);
    expect(model.persons.get(reignAt(model, 1825)!.person)?.name.en).toBe("Mahmud II");
    expect(reignAt(besideModel(model, "free-testland"), 1825)?.person).toBe("rebel");
  });
});

describe("streams in a year and a window", () => {
  const italy = layoutStreams(lane("italy"));
  const at = (state: string) => italy.streams.filter((s) => s.period.state === state);

  it("prints the year's streams at full height: Italy in 1816 has three", () => {
    expect(currentRows(italy, 1816)).toHaveLength(3);
    expect(italy.streams.filter((s) => isCurrent(s.period, 1816)).map((s) => s.period.state).sort()).toEqual([
      "grand-duchy-of-tuscany",
      "kingdom-of-the-two-sicilies",
      "papal-states",
    ]);
    expect(italy.streams.filter((s) => isCurrent(s.period, 1806)).map((s) => s.period.state).sort()).toEqual(["napoleonic-kingdom-of-italy", "papal-states"]);
    // In 1861 the kingdom is proclaimed; the Papal States alone stand beside it.
    expect(italy.streams.filter((s) => isCurrent(s.period, 1861)).map((s) => s.period.state)).toEqual(["papal-states"]);
    expect(currentRows(italy, 1880)).toEqual([]);
    expect(italy.streams.filter((s) => isCurrent(s.period, 1944)).map((s) => s.period.state)).toEqual(["italian-social-republic"]);
    // A range is half-open: the Two Sicilies ended in 1861, Tuscany in 1860.
    expect(isCurrent(at("kingdom-of-the-two-sicilies")[0].period, 1860)).toBe(true);
    expect(isCurrent(at("grand-duchy-of-tuscany")[1].period, 1860)).toBe(false);
  });

  it("counts a government of one year as that year's (the Hundred Days, 1815)", () => {
    const france = layoutStreams(lane("france"));
    const hundredDays = france.streams.find((s) => s.period.start === 1815)!;
    expect(hundredDays.period).toMatchObject({ kind: "rival", end: 1815 });
    expect(isCurrent(hundredDays.period, 1815)).toBe(true);
    expect(isCurrent(hundredDays.period, 1816)).toBe(false);
    expect(streamSpan(hundredDays.period)).toEqual({ start: 1815, end: 1816 });
    // Free France is another state: its own row, though the two never met.
    expect(france.rows).toBe(1);
    expect(currentRows(france, 1815)).toEqual([0]);
  });

  it("shows only the rows with a stream in the window, in their order", () => {
    expect(rowsIn(italy, FULL)).toEqual([0, 1, 2]);
    // The Social Republic shares the Papal States' row; in the 1940s nothing else stands.
    expect(rowsIn(italy, { from: 1930, to: 1960 })).toEqual([at("italian-social-republic")[0].row]);
    expect(rowsIn(italy, { from: 1880, to: 1930 })).toEqual([]);
    expect(inWindow(at("papal-states")[2].period, { from: 1870, to: 1900 })).toBe(false);
    expect(inWindow(at("papal-states")[2].period, { from: 1869, to: 1900 })).toBe(true);
  });
});

describe("besideModel", () => {
  const italy = buildLaneModel(getCountryFile("italy")!);

  it("names a beside state's own holders, not the lane's", () => {
    const papal = besideModel(italy, "papal-states");
    expect(papal.mainline.every((p: LanePeriod) => p.state === "papal-states" && p.kind === "parallel")).toBe(true);
    expect(italy.persons.get(reignAt(papal, 1816)!.person)?.name.en).toBe("Pius VII");
    expect(reignAt(italy, 1816)?.person).not.toBe(reignAt(papal, 1816)?.person);
    // Every pope of the period, and nobody from Sardinia.
    const popes = termsIn(papal, "reigns", papal.mainline[2]).map((r) => r.person);
    expect(popes.length).toBeGreaterThanOrEqual(5);
    expect(popes.every((p) => !reignAt(italy, 1816) || p !== reignAt(italy, 1816)!.person)).toBe(true);
    expect(besideModel(italy, "papal-states")).toBe(papal);
  });

  it("keeps a term that began before the lane's data does", () => {
    const papal = besideModel(italy, "papal-states");
    // Pius VI was pope from 1775.
    expect(reignAt(papal, 1790)?.start).toBeLessThan(1789);
  });

  it("holds the ruler of a government of one year", () => {
    const france = buildLaneModel(getCountryFile("france")!);
    const empire = besideModel(france, "first-french-empire");
    const hundredDays = empire.mainline.find((p) => p.start === 1815)!;
    expect(termsIn(empire, "reigns", hundredDays).map((r) => r.person)).toContain("napoleon");
  });
});
