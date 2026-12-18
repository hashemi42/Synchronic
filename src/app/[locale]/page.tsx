import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { notFound } from "next/navigation";
import { Timeline } from "@/components/timeline/timeline";
import { routing } from "@/i18n/routing";
import { getAllCountryFiles, getPresets, getWorldPeriods } from "@/lib/data/load";
import { summarize, type CountrySummary } from "@/lib/data/summary";
import { describeComparison } from "@/lib/share";
import { RANGE } from "@/lib/time";
import { parseTimelineParams, previewQuery } from "@/lib/url-params";
import manifest from "@/generated/data-manifest.json";
import withheld from "../../../data/policy/withheld.json";

type Query = Awaited<PageProps<"/[locale]">["searchParams"]>;

const toParams = (query: Query) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (typeof value === "string") params.set(key, value);
  return params;
};

/**
 * NF-6: a shared comparison link previews as itself, "Iran, United Kingdom and Russia in 1919",
 * with an image of who ruled each. It is computed in memory, and it is ready before the HTML for
 * the bots that read link previews.
 */
export async function generateMetadata({ params, searchParams }: PageProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const state = parseTimelineParams(toParams(await searchParams));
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
function sharedData() {
  if (!shared) {
    const files = getAllCountryFiles();
    shared = { files, summaries: files.map((file) => summarize(file, RANGE.to)), world: getWorldPeriods(), presets: getPresets() };
  }
  return shared;
}

/**
 * The first paint of a shared link is the comparison it names: heading, lanes, year and anchor. So
 * the page is rendered for each request, on the server, from the query, and sent whole.
 *
 * Why it blocks rather than streaming the comparison into a static shell: a comparison in a
 * Suspense boundary arrives after the shell, hidden, and a script moves it into place, so a reader
 * without JavaScript (and a crawler) would see the fallback. It costs nothing here: the metadata
 * already waits for the same query (`htmlLimitedBots` in next.config.ts makes it blocking for every
 * reader, and Next.js then skips the prerendered shell), and the comparison is computed in memory.
 * `instant = false` says so to Cache Components: this segment blocks on the URL by design.
 */
export const instant = false;

export default async function Home({ params, searchParams }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const state = parseTimelineParams(toParams(await searchParams));
  const { files, summaries, world, presets } = sharedData();
  // NF-2: every page carries a summary of each country and the full data of the lanes it shows
  // only; the rest is fetched when a lane is added.
  const initialFiles = files.filter((file) => state.lanes.includes(file.country.id));

  return (
    // The heading, the plate and the time dock come from the timeline: the heading names the
    // comparison on screen ("Iran, Russia, United Kingdom, and Turkey in 1919").
    <main className="mx-auto w-full max-w-[110rem] flex-1 px-2.5 sm:px-6 lg:px-10">
      <Timeline
        initialState={state}
        initialFiles={initialFiles}
        summaries={summaries}
        world={world}
        urls={manifest.countries}
        locale={locale}
        withheld={withheld.states}
        presets={presets}
      />
    </main>
  );
}
