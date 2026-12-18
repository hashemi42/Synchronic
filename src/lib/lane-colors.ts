/**
 * Lane inks (stage A, "Chart of Reigns"): eleven plate inks in three lightness tiers (deep, mid,
 * light), so neighbouring hues never share a tier. The same numbers are written per
 * `[data-country]` in globals.css, where the wash, mid and hatch tints are derived from them; a unit
 * test keeps the two in step and checks that text on every ink fill meets WCAG AA.
 *
 * Each lane also has a two-letter code (ISO 3166), a second cue beside colour for readers who
 * cannot tell two inks apart.
 */
export type LaneInk = { l: number; c: number; h: number };

export const LANE_INKS: Record<string, LaneInk> = {
  uk: { l: 0.38, c: 0.08, h: 252 },
  india: { l: 0.42, c: 0.11, h: 302 },
  japan: { l: 0.4, c: 0.1, h: 345 },
  germany: { l: 0.42, c: 0.06, h: 68 },
  iran: { l: 0.52, c: 0.085, h: 178 },
  russia: { l: 0.48, c: 0.135, h: 28 },
  italy: { l: 0.53, c: 0.1, h: 128 },
  // 0.55 in the mockup gave paper text 4.48:1; a step darker clears AA.
  us: { l: 0.535, c: 0.07, h: 218 },
  turkey: { l: 0.68, c: 0.11, h: 4 },
  france: { l: 0.7, c: 0.085, h: 276 },
  china: { l: 0.77, c: 0.125, h: 76 },
};

export const LANE_CODES: Record<string, string> = {
  uk: "GB",
  india: "IN",
  japan: "JP",
  germany: "DE",
  iran: "IR",
  russia: "RU",
  italy: "IT",
  us: "US",
  turkey: "TR",
  france: "FR",
  china: "CN",
};

/** Light inks carry ink-coloured text; the deep and mid tiers carry paper. */
export const isLightInk = (ink: LaneInk) => ink.l > 0.6;

/** oklch(L C h) → "#rrggbb", clipped to sRGB. */
export function oklchToHex(l: number, c: number, h: number): string {
  const rad = (h * Math.PI) / 180;
  const a = c * Math.cos(rad);
  const b = c * Math.sin(rad);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  return `#${linear
    .map((v) => {
      const srgb = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
      return Math.round(Math.min(Math.max(srgb, 0), 1) * 255).toString(16).padStart(2, "0");
    })
    .join("")}`;
}

/** The lane's ink as sRGB hex, for places CSS does not reach: the link preview image (NF-6). */
export const laneColor = (country: string) => {
  const ink = LANE_INKS[country];
  return ink ? oklchToHex(ink.l, ink.c, ink.h) : oklchToHex(0.45, 0.02, 60);
};
