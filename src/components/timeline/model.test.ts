import { describe, expect, it } from "vitest";
import china from "../../../data/merged/china.json";
import france from "../../../data/merged/france.json";
import india from "../../../data/merged/india.json";
import germany from "../../../data/merged/germany.json";
import russia from "../../../data/merged/russia.json";
import turkey from "../../../data/merged/turkey.json";
import uk from "../../../data/merged/uk.json";
import { validateCountryFile } from "@/lib/data/validate";
import { getCountryFile } from "@/lib/data/load";
import { buildLaneModel, governmentAt, headAt, othersAt, overlaps, reignAt, sameTerm, termsIn } from "./model";

const model = (input: unknown) => {
  const result = validateCountryFile(input);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return buildLaneModel(result.data);
};
const find = (m: ReturnType<typeof model>, person: string) => m.reigns.filter((r) => r.person === person);

describe("buildLaneModel", () => {
  it("joins a reign that spans a change of state", () => {
    const m = model(uk);
    expect(find(m, "george-iii")).toEqual([expect.objectContaining({ start: 1760, end: 1820 })]);
    expect(find(m, "george-v")).toEqual([expect.objectContaining({ start: 1910, end: 1936 })]);
  });

  it("keeps a reign within one year, but gives the cursor to the successor", () => {
    const m = model(uk);
    expect(find(m, "edward-viii")).toEqual([expect.objectContaining({ start: 1936, end: 1936 })]);
    expect(reignAt(m, 1936)?.person).toBe("george-vi");
    expect(m.boundaries).not.toContain(1935);
    expect(overlaps(find(m, "edward-viii")[0], { start: 1925, end: 1941 })).toBe(true);
  });

  it("answers the PRD question for 1919", () => {
    expect(reignAt(model(uk), 1919)?.person).toBe("george-v");
    expect(reignAt(model(russia), 1919)?.person).toBe("vladimir-lenin");
    expect(reignAt(model(turkey), 1919)?.person).toBe("mehmed-vi");
    expect(reignAt(model(france), 1919)?.person).toBe("raymond-poincare");
    expect(reignAt(model(germany), 1919)?.person).toBe("friedrich-ebert");
    expect(reignAt(model(china), 1919)?.person).toBe("xu-shichang");
  });

  it("prefers de facto leaders where a state has them", () => {
    expect(reignAt(model(russia), 1950)?.title.en).toBe("Soviet leader");
    expect(reignAt(model(china), 1985)?.person).toBe("deng-xiaoping");
  });

  it("does not join the same person under a different title", () => {
    const m = model(france);
    expect(find(m, "napoleon-iii").map((r) => [r.title.en, r.start, r.end])).toEqual([
      ["President", 1848, 1852],
      ["Emperor", 1852, 1870],
    ]);
  });

  it("cuts a term to the years its state held the lane", () => {
    const m = model(turkey);
    expect(find(m, "mustafa-kemal-ataturk").map((r) => [r.start, r.end])).toEqual([
      [1922, 1923],
      [1923, 1938],
    ]);
    expect(reignAt(m, 1921)?.person).toBe("mehmed-vi");
  });

  it("has no ruler where the data names none", () => {
    expect(reignAt(model(france), 1793)).toBeNull();
    expect(reignAt(model(germany), 1947)).toBeNull();
  });
});

describe("governmentAt", () => {
  const name = (m: ReturnType<typeof model>, id?: string) => (id ? m.persons.get(id)?.name.en : undefined);

  it("answers who was head of government in 1919", () => {
    const fr = model(france);
    expect(name(fr, governmentAt(fr, 1919).current?.person)).toBe("Georges Clemenceau");
    const gb = model(uk);
    expect(name(gb, governmentAt(gb, 1919).current?.person)).toBe("David Lloyd George");
  });

  it("joins a term that spans a change of state", () => {
    const m = model(india);
    const nehru = m.governments.filter((g) => m.persons.get(g.person)?.name.en === "Jawaharlal Nehru");
    expect(nehru.map((g) => [g.start, g.end])).toEqual([[1947, 1964]]);
  });

  it("lists the others who held the office that year", () => {
    const m = model(france);
    const { others } = governmentAt(m, 1920);
    expect(others.length).toBeGreaterThan(0);
  });

  it("has no head of government before the office existed", () => {
    expect(governmentAt(model(germany), 1850).current).toBeNull();
  });
});

describe("formal heads of state and other offices (R4, R8)", () => {
  const modelOf = (id: string) => buildLaneModel(getCountryFile(id)!);

  it("keeps the party leader on the ruler row and the formal head of state apart", () => {
    const ussr = modelOf("russia");
    expect(reignAt(ussr, 1970)?.person).toBe("leonid-brezhnev");
    expect(headAt(ussr, 1970)?.person).toBe("nikolai-podgorny");
    const china = modelOf("china");
    expect(headAt(china, 1977)?.person).toBe("soong-ching-ling");
    expect(headAt(china, 1980)?.person).toBe("ye-jianying");
  });

  it("lists other offices by year, without touching the ruler row", () => {
    const iran = modelOf("iran");
    expect(othersAt(iran, 1985).map((r) => r.person)).toEqual(["ali-khamenei"]);
    expect(othersAt(iran, 1981).map((r) => r.person)).toEqual(["abolhassan-banisadr", "mohammad-ali-rajai", "ali-khamenei"]);
    expect(othersAt(iran, 1991)).toEqual([]);
    expect(reignAt(iran, 1985)?.person).toBe("ruhollah-khomeini");
  });
});

describe("one term, two offices (#11)", () => {
  const at = (id: string, year: number) => {
    const m = buildLaneModel(getCountryFile(id)!);
    return sameTerm(reignAt(m, year), governmentAt(m, year).current);
  };

  it("joins only the same person, title and years", () => {
    for (const year of [1790, 1863, 1942, 2020]) expect(at("us", year), String(year)).toBe(true);
    expect(at("uk", 1942)).toBe(false);
    expect(at("turkey", 2020)).toBe(false); // President from 2014, head of government from 2018
  });

  it("carries a term's note to its segment", () => {
    const file = structuredClone(getCountryFile("us")!);
    file.terms.find((t) => t.office === "head-of-state")!.note = { en: "a note", fa: "یادداشت" };
    expect(buildLaneModel(file).reigns[0].notes).toEqual([{ en: "a note", fa: "یادداشت" }]);
  });
});

describe("one-year terms in the year their state lost the lane (stage 0)", () => {
  const src = [{ title: "Test", url: "https://example.org" }];
  const name = (en: string) => ({ en, fa: en });
  const term = (person: string, state: string, office: string, start: number, end: number | null, extra: object = {}) => ({
    person, state, office, title: name(office === "head-of-government" ? "Prime Minister" : "King"), start, end, sources: src, ...extra,
  });
  /** A kingdom until 1950, then a republic; its last king and two prime ministers served only in 1950. */
  const raw = () => ({
    country: { id: "testland", name: name("Testland"), wikidata: "Q1", sources: src },
    states: ["kingdom", "republic"].map((id, i) => ({ id, name: name(id), start: 1900, end: null, wikidata: `Q${i + 2}`, sources: src })),
    persons: ["first-king", "last-king", "pm-a", "pm-b", "president"].map((id) => ({ id, name: name(id), sources: src })),
    lane: [
      { country: "testland", state: "kingdom", kind: "state", start: 1900, end: 1950, sources: src } as Record<string, unknown>,
      { country: "testland", state: "republic", kind: "state", start: 1950, end: null, sources: src } as Record<string, unknown>,
    ],
    terms: [
      term("first-king", "kingdom", "head-of-state", 1900, 1950),
      term("last-king", "kingdom", "head-of-state", 1950, 1950),
      // Out of date order on purpose: the card lists them by their exact dates.
      term("pm-b", "kingdom", "head-of-government", 1950, 1950, { exactStart: "1950-07-01" }),
      term("pm-a", "kingdom", "head-of-government", 1950, 1950, { exactStart: "1950-02-01" }),
      term("president", "republic", "head-of-state", 1950, null),
    ],
  });
  const people = (list: { person: string }[]) => list.map((r) => r.person);

  it("leaves them off every row, so the year shows the next state as before", () => {
    const m = model(raw());
    expect(people(m.reigns)).toEqual(["first-king", "president"]);
    expect(m.governments).toEqual([]);
    expect(reignAt(m, 1950)?.person).toBe("president");
    expect(governmentAt(m, 1950)).toEqual({ current: null, others: [] });
    expect(m.boundaries).toEqual([1900, 1950]);
  });

  it("counts and names them on the card of the state they served, in date order", () => {
    const m = model(raw());
    const [kingdom, republic] = m.mainline;
    expect(people(termsIn(m, "reigns", kingdom))).toEqual(["first-king", "last-king"]);
    expect(people(termsIn(m, "heads", kingdom))).toEqual(["first-king", "last-king"]);
    expect(people(termsIn(m, "governments", kingdom))).toEqual(["pm-a", "pm-b"]);
    expect(people(termsIn(m, "reigns", republic))).toEqual(["president"]);
    expect(termsIn(m, "governments", republic)).toEqual([]);
  });

  it("keeps a term where the same state goes on holding the lane that year", () => {
    const f = raw();
    f.lane[1].state = "kingdom";
    f.terms = f.terms.filter((t) => t.person !== "president");
    const m = model(f);
    expect(people(m.reigns)).toEqual(["first-king", "last-king"]);
    expect(m.closing.reigns.size).toBe(0);
    expect(people(termsIn(m, "reigns", m.mainline[0]))).toEqual(["first-king"]);
    expect(people(termsIn(m, "reigns", m.mainline[1]))).toEqual(["last-king"]);
  });

  it("leaves out a term that began after the period ended, where both dates are known", () => {
    const f = raw();
    f.lane[0].exactEnd = "1950-03-15";
    const m = model(f);
    expect(people(termsIn(m, "governments", m.mainline[0]))).toEqual(["pm-a"]);
  });

  it("counts Pavlov, Lvov, Kerensky, Dönitz and Umberto II on their states' cards", () => {
    const of = (id: string, state: string, row: "reigns" | "governments") => {
      const m = buildLaneModel(getCountryFile(id));
      const list = termsIn(m, row, m.mainline.find((p) => p.state === state)!);
      return { count: list.length, first: list[0].person, last: people(list.slice(-2)) };
    };
    expect(of("russia", "soviet-union", "governments")).toEqual({ count: 12, first: "vladimir-lenin", last: ["nikolai-ryzhkov", "valentin-pavlov"] });
    expect(of("russia", "russian-empire", "governments")).toEqual({ count: 10, first: "sergei-witte", last: ["georgy-lvov", "alexander-kerensky"] });
    expect(of("germany", "nazi-germany", "reigns")).toEqual({ count: 3, first: "paul-von-hindenburg", last: ["adolf-hitler", "karl-donitz"] });
    expect(of("italy", "kingdom-of-italy", "reigns")).toEqual({ count: 4, first: "victor-emmanuel-ii", last: ["victor-emmanuel-iii", "umberto-ii"] });
    // By year nothing changes: 1946 is the Republic's, 1991 the Russian Federation's.
    const italy = buildLaneModel(getCountryFile("italy"));
    expect(reignAt(italy, 1946)?.person).toBe("enrico-de-nicola");
    expect(people(italy.reigns)).not.toContain("umberto-ii");
    expect(people(buildLaneModel(getCountryFile("russia")).governments)).not.toContain("valentin-pavlov");
  });
});
