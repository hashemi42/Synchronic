import { describe, expect, it } from "vitest";
import { getAllCountryFiles, getPresets } from "./data/load";
import { buildRulerIndex, buildSearchIndex, fold, searchCountries, searchRulers, sound } from "./search";
import { summarize } from "./data/summary";

const files = getAllCountryFiles();
const index = buildSearchIndex(files.map((f) => summarize(f, 2026)));
const find = (q: string) => searchCountries(index, q);

describe("searchCountries", () => {
  it("lists every country for an empty query", () => {
    expect(find("  ")).toHaveLength(files.length);
  });

  it("matches partial English and Persian names", () => {
    // Turin, Italy's capital until 1865, matches too, below the name.
    expect(find("tur")).toEqual(["turkey", "italy"]);
    expect(find("ترک")).toEqual(["turkey"]);
    expect(find("JAP")).toEqual(["japan"]);
  });

  it("matches aliases and historical states", () => {
    expect(find("persia")).toContain("iran");
    expect(find("ottoman")).toEqual(["turkey", "greece"]); // "Ottoman Greece" comes second
    expect(find("قاجار")).toEqual(["iran"]);
    expect(find("soviet")).toEqual(["russia"]);
  });

  it("finds Italy by its names, its states and their capitals", () => {
    for (const q of ["ital", "Italia", "ایتالیا", "Kingdom of Sardinia", "Papal States", "ایالات پاپی", "Tuscany", "Two Sicilies", "Rome", "رم", "Naples", "Milan"])
      expect(find(q), q).toContain("italy");
    expect(find("ital")).toEqual(["italy"]);
    expect(find("ایتالیا")).toEqual(["italy"]);
  });

  it("ranks a name match above a state match", () => {
    // "Indian Empire" is the Raj's official name; "India" the country comes first.
    expect(find("india")[0]).toBe("india");
  });

  it("ignores Arabic letter forms, half-spaces and diacritics", () => {
    expect(fold("تركيه")).toBe(fold("ترکیه"));
    expect(fold("شوگون‌سالاری")).toBe("شوگونسالاری");
    expect(fold("Türkiye")).toBe("turkiye");
    expect(find("turkiye")).toEqual(["turkey"]);
  });

  it("returns nothing for no match", () => {
    expect(find("atlantis")).toEqual([]);
  });
});

describe("transliteration variants (L-6)", () => {
  it("gives spellings of one name the same sound", () => {
    expect(new Set(["Qajar", "Ghajar", "Kajar", "Ghadjar"].map(sound)).size).toBe(1);
    expect(sound("Tehran")).toBe(sound("Teheran"));
    expect(sound("Isfahan")).toBe(sound("Esfahan"));
    expect(sound("Mohammad")).toBe(sound("Muhammad"));
    expect(sound("Qajar")).not.toBe(sound("Pahlavi"));
  });

  it("finds Iran by Qajar, Ghajar and Kajar", () => {
    for (const q of ["Qajar", "Ghajar", "Kajar", "ghadjar", "GHAJAR dynasty".split(" ")[0]]) expect(find(q), q).toEqual(["iran"]);
  });

  it("finds a country by the spelling of its capital", () => {
    // Turin sounds alike ("trn"), so Italy follows; Iran comes first.
    expect(find("Teheran")).toEqual(["iran", "italy"]);
    expect(find("Tehran")).toContain("iran");
    expect(find("Peking")).toEqual([]); // not a known variant of anything we hold; no false hit
    expect(find("Beijing")).toContain("china");
    expect(find("Tokyo")).toContain("japan");
    expect(find("Edo")).toContain("japan");
    expect(find("Shiraz")).toContain("iran");
    expect(find("Shiraaz")).toContain("iran");
    expect(find("Guangzhou")).toContain("china");
  });

  it("ranks real matches above sounds-alike ones and keeps short queries exact", () => {
    // "iran" matches Iran by name; Qajar-like sounds never outrank it.
    expect(find("iran")[0]).toBe("iran");
    expect(find("tur")).toEqual(["turkey", "italy"]);
    expect(find("zz")).toEqual([]);
  });

  it("does not guess for Persian script", () => {
    expect(find("قاجار")).toEqual(["iran"]);
  });
});

describe("presets", () => {
  it("only name countries that exist", () => {
    const ids = new Set(files.map((f) => f.country.id));
    const { presets, oftenCompared } = getPresets();
    expect(presets.length).toBeGreaterThan(0);
    for (const id of [...presets.flatMap((p) => p.countries), ...Object.keys(oftenCompared), ...Object.values(oftenCompared).flat()])
      expect(ids.has(id), id).toBe(true);
  });
});

describe("searchRulers (SH-3)", () => {
  const rulers = buildRulerIndex(files.map((f) => summarize(f, 2026)));
  const who = (q: string) => searchRulers(rulers, q).map((r) => `${r.country}:${r.person}`);

  it("finds a ruler in either language, by any word of the name", () => {
    expect(who("Francisco Fr")).toEqual(["spain:francisco-franco"]);
    expect(who("احمدشاه")).toEqual(["iran:ahmad-shah-qajar"]);
    expect(who("Metternich")).toEqual([]); // a minister, not a head of state
  });

  it("lists a ruler once per country, with every reign", () => {
    expect(searchRulers(rulers, "Franz Joseph I").filter((r) => r.country === "austria").map((r) => r.reigns)).toEqual([[{ start: 1848, end: 1867 }, { start: 1867, end: 1916 }]]);
    expect(who("Victoria")).toEqual(expect.arrayContaining(["uk:victoria", "india:victoria"]));
  });

  it("offers a likeness in sound only when nothing is spelled that way", () => {
    expect(who("Nasser al Din")).toEqual(["iran:naser-al-din-shah-qajar"]);
    expect(who("a")).toEqual([]);
    expect(who("Xyzzy")).toEqual([]);
  });
});
