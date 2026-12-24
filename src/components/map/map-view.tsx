"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { AddCountry } from "@/components/timeline/add-country";
import { eraContext, findAnchor, modelOf, useMaxLanes } from "@/components/timeline/comparison-state";
import { besideModel, reignAt } from "@/components/timeline/model";
import { TimeDock } from "@/components/timeline/time-dock";
import { seedCountryFiles, useCountryFiles } from "@/components/timeline/use-country-files";
import { displayRange, displayYear, type CalendarLocale } from "@/lib/calendar";
import { COMPARISON_WORDS, comparisonTitle, countryList, titleYear } from "@/lib/comparison";
import { covers } from "@/lib/data/query";
import type { CountryFile, Presets } from "@/lib/data/schema";
import type { CountrySummary } from "@/lib/data/summary";
import { eventsIn, type MapEvent } from "@/lib/map/events";
import type { BorderFeature } from "@/lib/map/topology";
import { RANGE, stepYear, type Step } from "@/lib/time";
import { setTimelineState, useTimelineState, type TimelineState } from "@/lib/url-state";
import { Events, MapPanel, Meanwhile, Politics, Sources, type Dataset, type Tab } from "./map-panel";
import { MapPlate, type FeatureInfo, type Pin } from "./map-plate";
import { useMapData, type MapUrls } from "./use-map-data";
import type { Box, Insets } from "./viewport";

/** What the panel is about: a country, followed through the years, or one state of a snapshot. */
type Selection = { country: string } | { feature: string } | null;

/** Room kept clear around the lanes' lands; the zoom buttons sit at the bottom. */
const INSETS: Insets = { left: 20, right: 20, top: 20, bottom: 60 };

/** MA-1…MA-8: the comparison on a map of its year's borders. Year, lanes and anchor are the chart's own, from the URL. */
export function MapView({
  initialState,
  initialFiles,
  summaries,
  urls,
  mapUrls,
  dataset,
  graticule,
  outline,
  locale,
  withheld,
  presets,
}: {
  initialState: TimelineState;
  initialFiles: CountryFile[];
  summaries: CountrySummary[];
  urls: Record<string, string>;
  mapUrls: MapUrls;
  dataset: Dataset;
  graticule: string;
  outline: string;
  locale: CalendarLocale;
  withheld: readonly string[];
  presets: Presets;
}) {
  const t = useTranslations();
  const { year, lanes: laneIds, anchor: anchorId } = useTimelineState(initialState);
  const [step, setStep] = useState<Step>("year");
  const [tab, setTab] = useState<Tab>("politics");
  const [today, setToday] = useState(false);
  const [selection, setSelection] = useState<Selection>(null);
  const [activeEvent, setActiveEvent] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ key: string; box: Box } | null>(null);
  const maxLanes = useMaxLanes();

  seedCountryFiles(initialFiles);
  const countries = useMemo(() => new Map(summaries.map((c) => [c.id, c])), [summaries]);
  const lanesKey = laneIds.filter((id) => countries.has(id)).join();
  const lanes = useMemo(() => (lanesKey ? lanesKey.split(",") : []), [lanesKey]);
  const data = useMapData(mapUrls, year, today);

  const selected: BorderFeature | null = useMemo(() => {
    const features = data.map?.features ?? [];
    if (selection && "feature" in selection) return features.find((f) => f.id === selection.feature) ?? null;
    const country = selection?.country ?? lanes[0];
    return features.find((f) => f.country === country && f.role === "core") ?? null;
  }, [data.map, selection, lanes]);
  // A country keeps its panel in years when no state of its own was on the map (Austria in 1942).
  const panelCountry = selected?.country ?? (selection && "feature" in selection ? null : (selection?.country ?? lanes[0] ?? null));

  const wantedFiles = panelCountry && !lanes.includes(panelCountry) ? [...lanes, panelCountry] : lanes;
  const { files } = useCountryFiles(wantedFiles, urls);
  const filesKey = files.map((f) => f.country.id).join();
  // The files are cached for the life of the tab, so their ids stand for them.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const models = useMemo(() => new Map(files.map((f) => [f.country.id, modelOf(f)])), [filesKey]);
  const { anchor, anchorLane } = findAnchor(lanes.map((id) => models.get(id)).filter((m) => m !== undefined), anchorId);
  const first = anchorLane?.file.country.id ?? lanes[0];
  const order = first ? [first, ...lanes.filter((id) => id !== first)] : [];
  const lead = first ? models.get(first) : undefined;
  const anchorName = anchor && anchorLane ? (anchorLane.persons.get(anchor.person)?.name[locale] ?? anchor.person) : null;

  const present = t("lane.present");
  /** What a state of the snapshot is in the year itself: borders are the nearest snapshot's, names and rulers the year's. */
  const info = useCallback(
    (f: BorderFeature): FeatureInfo => {
      const summary = f.country ? countries.get(f.country) : undefined;
      const none: FeatureInfo = { name: f.name[locale], label: f.name[locale], lane: null, look: f.disputed ? "disputed" : "other", country: null, countryName: null, relation: null, ruler: null, years: null };
      if (!summary) return none;
      const live = f.role !== "beside" || !f.years || covers({ start: f.years[0], end: f.years[1] }, year);
      if (!live) return none;
      const lane = lanes.includes(summary.id) ? summary.id : null;
      const countryName = summary.name[locale];
      const reign = summary.reigns.find((r) => covers(r, year));
      // "Emperor Taishō", not "Emperor Emperor Taishō".
      const ruler = reign ? (reign.name[locale].startsWith(reign.title[locale]) ? reign.name[locale] : `${reign.name[locale]}, ${reign.title[locale]}`) : null;
      const overlord = !lane && f.role === "core" && f.of && lanes.includes(f.of) ? f.of : null;
      const look: FeatureInfo["look"] = overlord ? "dependency" : lane ? (f.role ?? "core") : "other";
      const base = { label: f.name[locale], lane: lane ?? overlord, look, country: summary.id, countryName };
      if (f.role === "core") {
        const period = summary.mainline.find((p) => covers(p, year));
        const overseer = f.of ? countries.get(f.of)?.name[locale] : undefined;
        const name = (period?.name ?? period?.note)?.[locale] ?? f.name[locale];
        return {
          ...base,
          name,
          // France's states go by their short names on its lane, and a period's own label describes rather than names.
          label: name === f.name[locale] && f.country !== "france" ? name : countryName,
          relation: overseer ? t("map.ruledFrom", { country: overseer }) : null,
          ruler: locale === "fa" ? (ruler?.replace(", ", "، ") ?? null) : ruler,
          years: period ? displayRange(period, locale, present) : null,
        };
      }
      if (f.role === "beside") {
        const model = models.get(summary.id);
        const holder = model && f.state ? reignAt(besideModel(model, f.state), year) : null;
        return {
          ...base,
          name: f.name[locale],
          relation: t("map.beside", { country: countryName }),
          ruler: holder ? (model!.persons.get(holder.person)?.name[locale] ?? null) : null,
          years: f.years ? displayRange({ start: f.years[0], end: f.years[1] }, locale, present) : null,
        };
      }
      return { ...base, name: f.name[locale], relation: t(f.role === "member" ? "map.member" : "map.dependency", { country: countryName }), ruler: null, years: null };
    },
    [countries, lanes, year, locale, models, t, present],
  );
  const shortName = useCallback((id: string) => countries.get(id)?.name[locale] ?? id, [countries, locale]);

  const events = useMemo(() => (data.events ? eventsIn(data.events, year) : null), [data.events, year]);
  const pins: Pin[] = useMemo(() => (events ?? []).flatMap((e, i) => (e.at ? [{ id: e.id, name: e.name[locale], at: e.at, number: i + 1 }] : [])), [events, locale]);
  const states = useMemo(
    () => (data.map?.features ?? []).map((f) => {
          const { name, label } = info(f);
          return { id: f.id, name: name === label ? name : `${label}: ${name}` };
        }).sort((a, b) => a.name.localeCompare(b.name, locale)),
    [data.map, info, locale],
  );

  const names = order.map((id) => countries.get(id)?.name[locale] ?? id);
  const documentTitle = names.length > 0 ? comparisonTitle(names, year, locale, anchor && anchorName ? { name: anchorName, start: anchor.start, end: anchor.end } : null) : null;
  useEffect(() => {
    document.title = `${documentTitle ?? t("meta.title")} — ${t("shell.viewMap")} — Synchronic`;
  }, [documentTitle, t]);

  const setYear = (next: number) => setTimelineState({ year: next });
  const move = (direction: 1 | -1, times = 1) => setYear(stepYear(year, direction, step, { boundaries: lead?.boundaries ?? [], range: RANGE, times }));
  const toggleLane = (id: string) => {
    if (lanes.includes(id)) setTimelineState({ lanes: lanes.filter((l) => l !== id), ...(anchorLane?.file.country.id === id ? { anchor: null } : {}) });
    else if (lanes.length < maxLanes) setTimelineState({ lanes: [...lanes, id] });
  };
  const select = (f: BorderFeature | null) => {
    if (!f) return;
    setSelection(f.country && f.role === "core" ? { country: f.country } : { feature: f.id });
    setTab("politics");
  };
  const selectCountry = (id: string) => {
    const f = data.map?.features.find((x) => x.country === id && x.role === "core");
    setSelection({ country: id });
    setTab("politics");
    if (f) setFocus({ key: `${id}-${data.map!.year}`, box: f.box });
  };
  const showEvent = (e: MapEvent) => {
    setActiveEvent(e.id);
    setTab("events");
    if (e.at) setFocus({ key: e.id, box: [e.at[0], e.at[1], e.at[0], e.at[1]] });
  };

  const message = order
    .map((id) => {
      const model = models.get(id);
      const reign = model && reignAt(model, year);
      return reign ? `${countries.get(id)!.name[locale]}: ${model.persons.get(reign.person)?.name[locale]}` : null;
    })
    .filter(Boolean)
    .join(". ");
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setAnnouncement(message), 400);
    return () => clearTimeout(timer);
  }, [message]);

  return (
    <>
      <section id={`timeline-${locale}`} aria-labelledby={`map-heading-${locale}`} className="scroll-mt-4">
        <h1 id={`map-heading-${locale}`} className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
          {names.length > 0 ? `${countryList(names, locale)} ${COMPARISON_WORDS[locale].in} ${titleYear(year, locale).primary}` : t("home.tagline")}
        </h1>
        <div className="mt-4 mb-3 flex flex-wrap items-center gap-x-5 gap-y-3">
          <AddCountry countries={countries} urls={urls} lanes={lanes} max={maxLanes} year={year} locale={locale} presets={presets} compareWith={order[0] ?? null} onToggle={toggleLane} onPreset={(ids) => setTimelineState({ lanes: ids, ...(anchorLane && !ids.includes(anchorLane.file.country.id) ? { anchor: null } : {}) })} onRuler={(country, person, next) => setTimelineState({ lanes: lanes.includes(country) ? lanes : [...lanes, country], anchor: person, year: next })} />
          {/* MA-2: which snapshot is drawn, and a way to another. */}
          <label className="flex items-center gap-2 text-sm text-ink-2">
            {t("map.borders")}
            <select value={data.wanted} onChange={(e) => setYear(Number(e.target.value))} className="year h-9 rounded-lg border border-edge bg-surface px-1.5 text-sm text-ink hover:border-ink">
              {data.years.map((y) => (
                <option key={y} value={y}>
                  {displayYear(y, locale)}
                </option>
              ))}
            </select>
          </label>
          {/* MA-7 */}
          <label className="flex min-h-6 cursor-pointer items-center gap-2 text-sm text-ink-2">
            <input type="checkbox" checked={today} onChange={(e) => setToday(e.target.checked)} className="size-4 accent-ink" />
            {t("map.today")}
          </label>
        </div>

        <div className="map-stage flex flex-col overflow-hidden rounded-float-lg bg-surface shadow-float lg:flex-row">
        <div className="map-frame min-w-0 lg:flex-1">
          <MapPlate
            map={data.map}
            land={data.land}
            today={data.today}
            graticule={graticule}
            outline={outline}
            lanes={lanes}
            selected={selected?.id ?? null}
            info={info}
            shortName={shortName}
            pins={pins}
            activePin={activeEvent}
            focus={focus}
            insets={INSETS}
            locale={locale}
            onSelect={select}
            onAdd={(id) => !lanes.includes(id) && toggleLane(id)}
            onPin={(id) => {
              setActiveEvent(id);
              setTab("events");
            }}
          >
            {data.failed ? (
              <p role="alert" className="absolute inset-x-0 top-1/2 mx-auto flex w-fit items-center gap-3 rounded-full border border-hairline bg-surface px-4 py-2 text-sm">
                {t("map.failed")}
                <button type="button" onClick={data.retry} className="h-8 rounded-full border border-edge px-3 font-medium hover:border-ink">
                  {t("lane.retry")}
                </button>
              </p>
            ) : (
              !data.map && <p className="absolute inset-x-0 top-1/2 text-center text-sm text-ink-2">{t("map.loading")}</p>
            )}
          </MapPlate>
        </div>

        <aside aria-label={t("map.panel")} className="map-panel flex flex-col border-t border-hairline lg:w-88 lg:border-s lg:border-t-0">
          <MapPanel tab={tab} onTab={setTab}>
            {tab === "politics" && (
              <Politics
                feature={selected}
                info={selected ? info(selected) : null}
                model={panelCountry ? (models.get(panelCountry) ?? null) : null}
                year={year}
                snapshot={data.map?.year ?? null}
                locale={locale}
                withheld={withheld}
                onLane={!!panelCountry && lanes.includes(panelCountry)}
                onAdd={toggleLane}
                canAdd={lanes.length < maxLanes}
                states={states}
                onState={(id) => {
                  const f = data.map!.features.find((x) => x.id === id)!;
                  select(f);
                  setFocus({ key: `${id}-${data.map!.year}`, box: f.box });
                }}
              />
            )}
            {tab === "meanwhile" && <Meanwhile models={order.map((id) => models.get(id)).filter((m) => m !== undefined)} year={year} locale={locale} withheld={withheld} onCountry={selectCountry} />}
            {tab === "events" && <Events events={events} year={year} locale={locale} active={activeEvent} names={new Map(summaries.map((s) => [s.id, s.name[locale]]))} onEvent={showEvent} />}
            {tab === "sources" && <Sources dataset={dataset} snapshot={data.map?.year ?? null} year={year} locale={locale} feature={selected} events={events ?? []} model={selected?.role === "core" && panelCountry ? (models.get(panelCountry) ?? null) : null} />}
          </MapPanel>
        </aside>
        </div>
      </section>

        <TimeDock
          view={null}
          context={lead ? eraContext(lead, locale) : null}
          year={year}
          range={RANGE}
          step={step}
          locale={locale}
          anchor={anchor && anchorName ? { term: anchor, name: anchorName } : null}
          onYear={setYear}
          onMove={move}
          onStep={setStep}
          onClearAnchor={() => setTimelineState({ anchor: null })}
        />
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </>
  );
}
