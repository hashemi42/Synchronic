"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { AddCountry } from "@/components/timeline/add-country";
import { findAnchor, modelOf, useMaxLanes } from "@/components/timeline/comparison-state";
import { besideModel, reignAt } from "@/components/timeline/model";
import { MapDock } from "@/components/timeline/time-dock";
import { seedCountryFiles, useCountryFiles } from "@/components/timeline/use-country-files";
import { displayRange, type CalendarLocale } from "@/lib/calendar";
import { COMPARISON_WORDS, comparisonTitle, countryList, titleYear } from "@/lib/comparison";
import { covers } from "@/lib/data/query";
import { oldReign, type OldRulers } from "@/lib/data/old-rulers";
import type { CountryFile, Presets } from "@/lib/data/schema";
import type { CountrySummary } from "@/lib/data/summary";
import { eventsIn, type MapEvent } from "@/lib/map/events";
import type { BorderFeature } from "@/lib/map/topology";
import { MAP_RANGE, RANGE, stepYear } from "@/lib/time";
import { setTimelineState, useTimelineState, type TimelineState } from "@/lib/url-state";
import { Events, MapPanel, Meanwhile, OldMeanwhile, Politics, Sources, type Dataset, type Tab } from "./map-panel";
import { MapPlate, type FeatureInfo, type Focus, type Pin } from "./map-plate";
import { useMapData, type MapUrls } from "./use-map-data";

/** What the panel is about: a country, followed through the years, or one state of a snapshot. */
type Selection = { country: string } | { feature: string } | null;

const NO_PINS: Pin[] = [];

/** MA-1…MA-8: the comparison on a map of its year's borders. Year, lanes and anchor are the chart's own, from the URL. */
export function MapView({
  initialState,
  initialFiles,
  summaries,
  urls,
  mapUrls,
  dataset,
  locale,
  withheld,
  presets,
  oldRulers,
}: {
  initialState: TimelineState;
  initialFiles: CountryFile[];
  summaries: CountrySummary[];
  urls: Record<string, string>;
  mapUrls: MapUrls;
  dataset: Dataset;
  locale: CalendarLocale;
  withheld: readonly string[];
  presets: Presets;
  oldRulers: OldRulers;
}) {
  const t = useTranslations();
  const { year, lanes: laneIds, anchor: anchorId } = useTimelineState(initialState);
  const [tab, setTab] = useState<Tab>("politics");
  // The map opens bare; choosing a state opens the panel.
  const [open, setOpen] = useState(false);
  const [today, setToday] = useState(false);
  const [selection, setSelection] = useState<Selection>(null);
  const [activeEvent, setActiveEvent] = useState<string | null>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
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
      // Before the chart begins, the curated list says who reigned over the state drawn.
      const old = year < RANGE.from && (f.role === "core" || f.role === "beside") ? oldReign(oldRulers, summary.id, f.id, year) : null;
      if (old) {
        const name = old.dynasty.name[locale];
        const reign = old.ruler ? { name: old.ruler.name[locale], title: old.title![locale], years: displayRange(old.ruler, locale, present) } : null;
        const ruler = reign ? (locale === "fa" ? `${reign.name}، ${reign.title}` : `${reign.name}, ${reign.title}`) : null;
        return { ...base, name, label: f.name[locale], relation: f.role === "beside" ? t("map.beside", { country: countryName }) : null, ruler, years: displayRange(old.dynasty, locale, present), reign };
      }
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
      return { ...base, name: f.name[locale], relation: t(f.role !== "member" ? "map.dependency" : year < RANGE.from ? "map.realm" : "map.member", { country: countryName }), ruler: null, years: null };
    },
    [countries, lanes, year, locale, models, t, present, oldRulers],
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
  const words = COMPARISON_WORDS[locale];
  const documentTitle = year < RANGE.from ? words.inYear(words.world, titleYear(year, locale).text) : names.length > 0 ? comparisonTitle(names, year, locale, anchor && anchorName ? { name: anchorName, start: anchor.start, end: anchor.end } : null) : null;
  useEffect(() => {
    document.title = `${documentTitle ?? t("meta.title")} — ${t("shell.viewMap")} — Synchronic`;
  }, [documentTitle, t]);

  const setYear = (next: number) => setTimelineState({ year: next });
  // Before the chart begins nothing changes between two snapshots, so a step goes to the next one.
  const old = year < RANGE.from;
  const move = (direction: 1 | -1, times = 1) => {
    const bySnapshot = old || (year === RANGE.from && direction === -1);
    setYear(stepYear(year, direction, bySnapshot ? "reign" : "year", { boundaries: data.years.filter((y) => y <= RANGE.from), range: MAP_RANGE, times }));
  };
  const toggleLane = (id: string) => {
    if (lanes.includes(id)) setTimelineState({ lanes: lanes.filter((l) => l !== id), ...(anchorLane?.file.country.id === id ? { anchor: null } : {}) });
    else if (lanes.length < maxLanes) setTimelineState({ lanes: [...lanes, id] });
  };
  const section = useRef<HTMLElement>(null);
  const close = () => {
    // Focus inside the panel would be lost with it.
    if (section.current?.querySelector("aside")?.contains(document.activeElement)) section.current.querySelector<HTMLElement>("[data-map]")?.focus();
    setOpen(false);
  };
  const select = (f: BorderFeature | null) => {
    // The sea: put the panel away.
    if (!f) return close();
    setOpen(true);
    setSelection(f.country && f.role === "core" ? { country: f.country } : { feature: f.id });
    setTab("politics");
    setFocus({ key: `tap-${f.id}-${data.map!.year}`, box: f.box, narrow: true });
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
      <section
        ref={section}
        id={`timeline-${locale}`}
        aria-labelledby={`map-heading-${locale}`}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open && !e.defaultPrevented && !(e.target as Element).closest("dialog")) close();
        }}
        className="absolute inset-0"
      >
        <h1 id={`map-heading-${locale}`} className="sr-only">
          {old ? documentTitle : names.length > 0 ? `${countryList(names, locale)} ${words.in} ${titleYear(year, locale).primary}` : t("home.tagline")}
        </h1>
        <AddCountry
          trigger={false}
          countries={countries}
          urls={urls}
          lanes={lanes}
          max={maxLanes}
          year={year}
          locale={locale}
          presets={presets}
          compareWith={order[0] ?? null}
          onToggle={toggleLane}
          onPreset={(ids) => setTimelineState({ lanes: ids, ...(anchorLane && !ids.includes(anchorLane.file.country.id) ? { anchor: null } : {}) })}
          onRuler={(country, person, next) => setTimelineState({ lanes: lanes.includes(country) ? lanes : [...lanes, country], anchor: person, year: next })}
        />
          <MapPlate
            map={data.map}
            land={data.land}
            today={data.today}
            lanes={lanes}
            selected={open ? (selected?.id ?? null) : null}
            info={info}
            shortName={shortName}
            pins={open && tab === "events" ? pins : NO_PINS}
            activePin={activeEvent}
            focus={focus}
            panel={open}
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

        {/* A click on a state opens the panel; a keyboard has this button, seen only while it has the focus. */}
        {!open && (
          <button type="button" onClick={() => setOpen(true)} className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-20 focus:z-30 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:text-white">
            {t("map.panel")}
          </button>
        )}
        {open && <aside aria-label={t("map.panel")} className="absolute inset-x-3 bottom-40 z-10 flex max-h-[45%] flex-col overflow-hidden rounded-float-lg bg-surface shadow-float sm:start-auto sm:end-5 sm:top-20 sm:bottom-auto sm:max-h-[calc(100%-13.5rem)] sm:w-84">
          <MapPanel tab={tab} onTab={setTab} onClose={close}>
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
            {tab === "meanwhile" && old && <OldMeanwhile lanes={order.map((id) => ({ id, name: shortName(id) }))} rulers={oldRulers} year={year} locale={locale} onCountry={selectCountry} />}
            {tab === "meanwhile" && !old && <Meanwhile models={order.map((id) => models.get(id)).filter((m) => m !== undefined)} year={year} locale={locale} withheld={withheld} onCountry={selectCountry} />}
            {tab === "events" && <Events events={events} year={year} locale={locale} active={activeEvent} names={new Map(summaries.map((s) => [s.id, s.name[locale]]))} onEvent={showEvent} />}
            {tab === "sources" && <Sources today={today} onToday={setToday} dataset={dataset} snapshot={data.map?.year ?? null} year={year} locale={locale} feature={selected} events={events ?? []} model={selected?.role === "core" && panelCountry ? (models.get(panelCountry) ?? null) : null} />}
          </MapPanel>
        </aside>}

        <MapDock year={year} locale={locale} onYear={setYear} onMove={move} />
      </section>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </>
  );
}
