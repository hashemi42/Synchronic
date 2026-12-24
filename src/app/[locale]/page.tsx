import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Timeline } from "@/components/timeline/timeline";
import { routing } from "@/i18n/routing";
import { comparisonMetadata, sharedData, stateOf } from "@/lib/comparison-page";
import manifest from "@/generated/data-manifest.json";
import withheld from "../../../data/policy/withheld.json";

export async function generateMetadata({ params, searchParams }: PageProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  return hasLocale(routing.locales, locale) ? comparisonMetadata(stateOf(await searchParams), locale) : {};
}

/** Rendered for each request from its query, so a shared link's first paint is the comparison it names. */
export const instant = false;

export default async function Home({ params, searchParams }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const state = stateOf(await searchParams);
  const t = await getTranslations("home");
  // NF-2: every page carries a summary of each country and the full data of the lanes it shows
  // only; the rest is fetched when a lane is added.
  const { files, summaries, world, presets } = sharedData();

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-10 pb-8">
      <h1 className="text-3xl font-semibold tracking-tight text-balance">{t("tagline")}</h1>
      <p className="mt-3 max-w-2xl text-ink-2">{t("intro")}</p>

      <section id={`timeline-${locale}`} aria-labelledby={`timeline-heading-${locale}`} className="mt-8 scroll-mt-4">
        <h2 id={`timeline-heading-${locale}`} className="sr-only">
          {t("timeline")}
        </h2>
        <Timeline
          initialState={state}
          initialFiles={files.filter((file) => state.lanes.includes(file.country.id))}
          summaries={summaries}
          world={world}
          urls={manifest.countries}
          locale={locale}
          withheld={withheld.states}
          presets={presets}
        />
      </section>
    </main>
  );
}
