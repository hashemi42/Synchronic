/** What the chart's page and the map's page share: the query, the link preview and the data. Server only. */
import type { Metadata } from "next";
import type { Locale } from "@/i18n/routing";
import { getAllCountryFiles, getPresets, getWorldPeriods } from "@/lib/data/load";
import { summarize, type CountrySummary } from "@/lib/data/summary";
import { COMPARISON_WORDS, titleYear } from "@/lib/comparison";
import { describeComparison } from "@/lib/share";
import { RANGE } from "@/lib/time";
import { parseTimelineParams, previewQuery, type TimelineState } from "@/lib/url-params";

type Query = Record<string, string | string[] | undefined>;

export function stateOf(query: Query): TimelineState {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (typeof value === "string") params.set(key, value);
  return parseTimelineParams(params);
}

/**
 * NF-6: a shared comparison link previews as itself, "Iran, United Kingdom and Russia in 1919",
 * with an image of who ruled each. It is computed in memory, and it is ready before the HTML for
 * the bots that read link previews.
 */
export function comparisonMetadata(state: TimelineState, locale: Locale, view: "chart" | "map" = "chart"): Metadata {
  if (view === "map" && state.year < RANGE.from) {
    const words = COMPARISON_WORDS[locale];
    const title = words.inYear(words.world, titleYear(state.year, locale).text);
    return { title: `${title} — Synchronic`, openGraph: { title, siteName: "Synchronic", type: "website", locale: locale === "fa" ? "fa_IR" : "en_GB" }, twitter: { card: "summary", title } };
  }
  const share = describeComparison(state, locale);
  if (!share) return {};
  const image = `/${locale}/og?${previewQuery(state)}`;
  return {
    title: `${share.title} — Synchronic`,
    description: share.description,
    openGraph: {
      title: share.title,
      description: share.description,
      siteName: "Synchronic",
      type: "website",
      locale: locale === "fa" ? "fa_IR" : "en_GB",
      images: [{ url: image, width: 1200, height: 630, alt: share.title }],
    },
    twitter: { card: "summary_large_image", title: share.title, description: share.description, images: [image] },
  };
}

/** The data every comparison starts from. The files do not change while the server runs, so it is read once. */
let shared: {
  files: ReturnType<typeof getAllCountryFiles>;
  summaries: CountrySummary[];
  world: ReturnType<typeof getWorldPeriods>;
  presets: ReturnType<typeof getPresets>;
} | null = null;
export function sharedData() {
  if (!shared) {
    const files = getAllCountryFiles();
    shared = { files, summaries: files.map((file) => summarize(file, RANGE.to)), world: getWorldPeriods(), presets: getPresets() };
  }
  return shared;
}

