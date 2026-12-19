import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isLightInk, LANE_CODES, LANE_INKS, laneColor, oklchToHex } from "./lane-colors";
import { describeComparison } from "./share";
import { parseTimelineParams, previewQuery } from "./url-params";

const state = (q: string) => parseTimelineParams(new URLSearchParams(q));

describe("link previews (NF-6)", () => {
  it("names the countries and the year", () => {
    const share = describeComparison(state("year=1919&lanes=iran,uk,russia"), "en")!;
    expect(share.title).toBe("Iran, United Kingdom, and Russia in 1919");
    expect(share.description).toContain("Iran: Qajar Iran, Ahmad Shah Qajar (Shah)");
    expect(share.lanes.map((l) => l.id)).toEqual(["iran", "uk", "russia"]);
    expect(share.year).toBe("1919");
    expect(share.yearSecondary).toBeNull();
  });

  it("leads with the anchor's lane and names the reign", () => {
    const share = describeComparison(state("year=1919&lanes=uk,iran&anchor=ahmad-shah-qajar"), "en")!;
    expect(share.lanes[0].id).toBe("iran");
    expect(share.title).toBe("Iran and United Kingdom during the reign of Ahmad Shah Qajar (1909–1925)");
  });

  it("writes Persian with Solar Hijri first", () => {
    const share = describeComparison(state("year=1919&lanes=iran,uk"), "fa")!;
    expect(share.title).toBe("ایران و بریتانیا در ۱۲۹۸ (۱۹۱۹ م)");
    expect(share.year).toBe("۱۲۹۸");
    expect(share.yearSecondary).toBe("۱۹۱۹ م");
  });

  it("shows at most four lanes in the image and counts the rest", () => {
    const share = describeComparison(state("year=1941&lanes=germany,uk,russia,japan,france,china"), "en")!;
    expect(share.lanes).toHaveLength(4);
    expect(share.more).toBe(2);
    expect(share.moreText).toBe("+2 more");
  });

  it("has nothing to say about unknown lanes", () => {
    expect(describeComparison(state("year=1919&lanes=atlantis"), "en")).toBeNull();
  });

  it("keeps only year, lanes and anchor in the image URL", () => {
    expect(previewQuery(state("year=1919&lanes=iran,uk&anchor=ahmad-shah-qajar&from=1900&to=1950"))).toBe(
      "year=1919&lanes=iran,uk&anchor=ahmad-shah-qajar",
    );
  });
});

describe("lane colours", () => {
  const css = readFileSync(path.join(process.cwd(), "src/app/[locale]/globals.css"), "utf8");
  const token = (name: string) => {
    const m = css.match(new RegExp(`--color-${name}: oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`))!;
    return oklchToHex(Number(m[1]), Number(m[2]), Number(m[3]));
  };
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const lines = [
    ...css.matchAll(/\[data-country="([a-z-]+)"\] \{ --lane-l: ([\d.]+); --lane-c: ([\d.]+); --lane-h: (\d+);( --lane-on: var\(--color-ink\);)? \}/g),
  ];

  it("match the inks in globals.css, with ink text on the light tier only", () => {
    const inks = Object.fromEntries(lines.map((m) => [m[1], { l: Number(m[2]), c: Number(m[3]), h: Number(m[4]) }]));
    expect(inks).toEqual(LANE_INKS);
    for (const m of lines) expect(!!m[5], m[1]).toBe(isLightInk(LANE_INKS[m[1]]));
  });

  it("give every country an ink and a code of its own", () => {
    const countries = readdirSync(path.join(process.cwd(), "data/merged")).map((f) => f.replace(/\.json$/, ""));
    expect(Object.keys(LANE_INKS).sort()).toEqual(countries.sort());
    expect(Object.keys(LANE_CODES).sort()).toEqual(countries.sort());
    expect(new Set(Object.values(LANE_CODES)).size).toBe(countries.length);
  });

  it("keep text on an ink fill and on its wash at WCAG AA", () => {
    const paper = token("paper-2");
    const ink = token("ink");
    for (const [country, l] of Object.entries(LANE_INKS)) {
      const fill = oklchToHex(l.l, l.c, l.h);
      expect(contrast(fill, isLightInk(l) ? ink : paper), country).toBeGreaterThanOrEqual(4.5);
      // The wash, as globals.css derives it: L 0.915, chroma at most 0.04.
      expect(contrast(oklchToHex(0.915, Math.min(l.c * 0.38, 0.04), l.h), ink), country).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("convert oklch to sRGB", () => {
    expect(oklchToHex(1, 0, 0)).toBe("#ffffff");
    expect(oklchToHex(0, 0, 0)).toBe("#000000");
    expect(laneColor("iran")).toMatch(/^#[0-9a-f]{6}$/);
  });
});
