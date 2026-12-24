import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { notFound } from "next/navigation";
import { preload } from "react-dom";
import { MapView } from "@/components/map/map-view";
import { routing } from "@/i18n/routing";
import { comparisonMetadata, sharedData, stateOf } from "@/lib/comparison-page";
import { nearestSnapshot } from "@/lib/map/topology";
import manifest from "@/generated/data-manifest.json";
import borders from "../../../../data/borders/index.json";
import withheld from "../../../../data/policy/withheld.json";
import oldRulers from "../../../../data/overrides/old-rulers.json";
import type { OldRulers } from "@/lib/data/old-rulers";

export async function generateMetadata({ params, searchParams }: PageProps<"/[locale]/map">): Promise<Metadata> {
  const { locale } = await params;
  return hasLocale(routing.locales, locale) ? comparisonMetadata(stateOf(await searchParams), locale, "map") : {};
}

/** Rendered for each request from its query, as the chart is, and for the same reasons. */
export const instant = false;

/** MA-1…MA-8: the same comparison, on the borders of its year. */
export default async function MapPage({ params, searchParams }: PageProps<"/[locale]/map">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const state = stateOf(await searchParams);
  const { files, summaries, presets } = sharedData();
  const mapUrls = { borders: manifest.borders as Record<string, string>, land: manifest.land, events: manifest.events };
  // The drawing comes after the page, so its two files are asked for with it.
  for (const url of [mapUrls.borders[nearestSnapshot(borders.years, state.year)], mapUrls.land]) preload(url, { as: "fetch", crossOrigin: "anonymous" });

  return (
    <main className="map-full">
      <MapView
        initialState={state}
        initialFiles={files.filter((file) => state.lanes.includes(file.country.id))}
        summaries={summaries}
        urls={manifest.countries}
        mapUrls={mapUrls}
        dataset={borders.dataset}
        locale={locale}
        withheld={withheld.states}
        presets={presets}
        oldRulers={oldRulers.countries as OldRulers}
      />
    </main>
  );
}
