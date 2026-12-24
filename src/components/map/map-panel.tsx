"use client";

import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { FlagImage, NoFlagMark } from "@/components/flag-image";
import { besideModel, governmentAt, headAt, othersAt, reignAt, sameTerm, wholeOf, type LaneModel, type Reign } from "@/components/timeline/model";
import { displayRange, displayYear, formatNumber, type CalendarLocale } from "@/lib/calendar";
import { covers, flagFor } from "@/lib/data/query";
import { oldReignOf, type OldRulers } from "@/lib/data/old-rulers";
import type { MapEvent } from "@/lib/map/events";
import type { BorderFeature } from "@/lib/map/topology";
import { RANGE } from "@/lib/time";
import type { FeatureInfo } from "./map-plate";

export const TABS = ["politics", "meanwhile", "events", "sources"] as const;
export type Tab = (typeof TABS)[number];
export type Dataset = { name: string; version: string; url: string; license: string; licenseUrl: string; attribution: string; changes: string; sources: { title: string; url: string }[] };

/** MA-5: the side panel, four tabs. */
export function MapPanel({ tab, onTab, onClose, children }: { tab: Tab; onTab: (tab: Tab) => void; onClose: () => void; children: ReactNode }) {
  const t = useTranslations("map");
  const close = useTranslations("add")("close");
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[e.key];
    const next = e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : step ? (TABS.indexOf(tab) + step + TABS.length) % TABS.length : -1;
    if (next < 0) return;
    e.preventDefault();
    onTab(TABS[next]);
    list.current?.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center border-b border-hairline pe-2">
      <div ref={list} role="tablist" aria-label={t("panel")} onKeyDown={onKeyDown} className="flex flex-1 gap-x-4 px-4 pt-1.5">
        {TABS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`${id}-${name}`}
            aria-selected={name === tab}
            aria-controls={`${id}-panel`}
            tabIndex={name === tab ? 0 : -1}
            onClick={() => onTab(name)}
            className="h-9 px-px text-[0.8125rem] text-ink-3 hover:text-ink aria-selected:font-semibold aria-selected:text-ink aria-selected:shadow-[inset_0_-2px_0_var(--color-ink)]"
          >
            {t(`tab.${name}`)}
          </button>
        ))}
      </div>
        <button type="button" onClick={onClose} aria-label={close} title={close} className="flex size-8 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-fill hover:text-ink">
          <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-${tab}`}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-3 pb-4 text-sm focus-visible:-outline-offset-2"
      >
        {children}
      </div>
    </div>
  );
}

/** Who held power in the selected state in the selected year. */
export function Politics({
  feature,
  info,
  model: lane,
  year,
  snapshot,
  locale,
  withheld,
  onLane,
  onAdd,
  canAdd,
  states,
  onState,
}: {
  feature: BorderFeature | null;
  info: FeatureInfo | null;
  model: LaneModel | null;
  year: number;
  snapshot: number | null;
  locale: CalendarLocale;
  withheld: readonly string[];
  onLane: boolean;
  onAdd: (country: string) => void;
  canAdd: boolean;
  states: { id: string; name: string }[];
  onState: (id: string) => void;
}) {
  const t = useTranslations();
  const present = t("lane.present");
  const yr = displayYear(year, locale);
  const beside = feature?.role === "beside" && !!info?.relation && !!feature.state;
  const model = lane && beside ? besideModel(lane, feature.state!) : lane;
  const period = model && (feature?.role === "core" || beside) ? (model.mainline.find((p) => covers(p, year)) ?? null) : null;
  const state = period?.state ? (model!.states.get(period.state) ?? null) : null;
  const flag = period && model ? flagFor(model.file, period, year) : null;
  const hidden = !!state && (withheld.includes(state.id) || !!flag?.withheld);
  const name = (r: Reign) => model!.persons.get(r.person)?.name[locale] ?? r.person;
  const official = state?.officialName?.[locale];

  const current = model && period ? reignAt(model, year) : null;
  const ledByLeader = current?.office === "leader";
  const government = model && period ? governmentAt(model, year) : null;
  const both = !ledByLeader && sameTerm(current, government?.current ?? null);
  const holders: [string, Reign | null][] = period
    ? [
        [t(ledByLeader ? "card.leaderIn" : both ? "card.bothIn" : "card.headOfStateIn", { year: yr }), current],
        ...(ledByLeader ? ([[t("card.headOfStateIn", { year: yr }), headAt(model!, year)]] as [string, Reign | null][]) : []),
        ...(government?.current && !both ? ([[t("card.headOfGovernmentIn", { year: yr }), government.current]] as [string, Reign | null][]) : []),
        ...othersAt(model!, year).map((r): [string, Reign] => [t("card.otherIn", { title: r.title[locale], year: yr }), r]),
      ]
    : [];

  return (
    <div data-country={info?.country ?? undefined}>
      {feature && info ? (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-semibold text-xl leading-tight text-balance">{info.name}</h2>
              {official && official !== info.name && <p className="mt-1 text-[0.8125rem] leading-snug text-ink-2">{official}</p>}
              <p className="mt-1 text-[0.78125rem] text-ink-2">
                {[info.countryName !== info.name ? info.countryName : null, info.relation].filter(Boolean).join(" · ")}
                {info.years && <span className="year"> · {info.years}</span>}
              </p>
            </div>
            {flag ? (
              <FlagImage flag={flag} withheld={hidden} alt={hidden ? t("card.flagWithheld") : t("card.flagOf", { state: info.name })} width={96} className="mt-1 h-[34px] w-[51px]" />
            ) : (
              period?.state && <NoFlagMark className="mt-1 h-[34px] w-[51px]" />
            )}
          </div>
          {state && (state.capital || state.system) && (
            <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[0.8125rem]">
              {state.capital && (
                <>
                  <dt className="text-ink-3">{t("card.capital")}</dt>
                  <dd>{state.capital[locale]}</dd>
                </>
              )}
              {state.system && (
                <>
                  <dt className="text-ink-3">{t("card.system")}</dt>
                  <dd>{state.system[locale]}</dd>
                </>
              )}
            </dl>
          )}
          {holders.length > 0 ? (
            <dl className="mt-3 space-y-2.5 border-t border-hairline pt-3">
              {holders.map(([label, r], i) => (
                <div key={`${label}-${i}`}>
                  <dt className="text-[0.8125rem] text-ink-2">{label}</dt>
                  <dd>
                    {r ? (
                      <>
                        <span className="block font-medium text-base leading-tight">{name(r)}</span>
                        <span className="block text-xs text-ink-2">
                          {r.title[locale]} · <span className="year">{displayRange(wholeOf(r), locale, present)}</span>
                        </span>
                      </>
                    ) : (
                      t("lane.noRuler")
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          ) : info.reign ? (
            <dl className="mt-3 border-t border-hairline pt-3">
              <dt className="text-[0.8125rem] text-ink-2">{t("map.rulerIn", { year: displayYear(year, locale) })}</dt>
              <dd>
                <span className="block font-medium text-base leading-tight">{info.reign.name}</span>
                <span className="block text-xs text-ink-2">
                  {info.reign.title} · <span className="year">{info.reign.years}</span>
                </span>
              </dd>
            </dl>
          ) : (
            info.ruler && <p className="mt-3 border-t border-hairline pt-3">{info.ruler}</p>
          )}
          {period?.note && <p className="mt-3 text-[0.8125rem] leading-snug text-ink-2">{period.note[locale]}</p>}
          {year < RANGE.from && snapshot !== null ? (
            <p className="mt-3 text-[0.8125rem] leading-relaxed text-ink-2">
              {t("map.oldState", { year: displayYear(snapshot, locale) })} {!info.reign && t("map.noRulers", { year: displayYear(RANGE.from, locale) })}
            </p>
          ) : (
            !info.country && snapshot !== null && (
              <p className="mt-3 text-[0.8125rem] leading-relaxed text-ink-2">{t(feature.disputed ? "map.disputed" : "map.noLane", { year: displayYear(snapshot, locale) })}</p>
            )
          )}
          {info.country && !onLane && (
            <button
              type="button"
              disabled={!canAdd}
              onClick={() => onAdd(info.country!)}
              className="mt-4 h-9 rounded-full bg-ink px-3.5 text-[0.8125rem] font-semibold text-white hover:bg-ink-2 disabled:bg-fill disabled:text-ink-3"
            >
              {t(canAdd ? "map.addLane" : "add.limit", { country: info.countryName ?? "" })}
            </button>
          )}
          {flag && !hidden && (
            <p className="mt-3 text-2xs leading-snug text-ink-3">
              {t("card.imageCredit", { attribution: flag.attribution, license: flag.license })}
              {flag.certainty !== "documented" && <> · {t(`card.${flag.certainty}`)}</>}
            </p>
          )}
        </>
      ) : (
        <p className="leading-relaxed text-ink-2">{t("map.pick")}</p>
      )}
      {/* A-8: what the drawing shows, as text and by keyboard. */}
      {states.length > 0 && snapshot !== null && (
        <details className="mt-4 border-t border-hairline pt-2.5">
          <summary className="cursor-pointer text-[0.8125rem] font-medium">{t("map.allStates", { count: states.length, year: displayYear(snapshot, locale) })}</summary>
          <ul className="mt-2 columns-2 gap-x-4 text-xs">
            {states.map((s) => (
              <li key={s.id} className="break-inside-avoid">
                <button type="button" onClick={() => onState(s.id)} aria-pressed={s.id === feature?.id} className="min-h-6 py-0.5 text-start underline decoration-edge underline-offset-2 hover:decoration-ink aria-pressed:font-semibold">
                  {s.name}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Who ruled in the other lanes at that moment. */
export function Meanwhile({ models, year, locale, withheld, onCountry }: { models: LaneModel[]; year: number; locale: CalendarLocale; withheld: readonly string[]; onCountry: (id: string) => void }) {
  const t = useTranslations();
  if (models.length === 0) return <p className="text-ink-2">{t("lane.empty")}</p>;
  return (
    <ul className="divide-y divide-hairline">
      {models.map((model) => {
        const id = model.file.country.id;
        const country = model.file.country.name[locale];
        const period = model.mainline.find((p) => covers(p, year)) ?? null;
        const state = period?.state ? model.states.get(period.state) : undefined;
        const reign = reignAt(model, year);
        const flag = period ? flagFor(model.file, period, year) : null;
        return (
          <li key={id} data-country={id} className="flex items-start gap-3 py-2.5 first:pt-0">
            <span aria-hidden="true" className="mt-1 h-9 w-1 shrink-0 rounded-full bg-lane-1" />
            <div className="min-w-0 flex-1">
              <button type="button" onClick={() => onCountry(id)} className="text-start text-xs text-ink-2 underline decoration-edge underline-offset-2 hover:decoration-ink">
                {country}
              </button>
              <p className="font-medium text-base leading-snug">{reign ? (model.persons.get(reign.person)?.name[locale] ?? reign.person) : t("lane.noRuler")}</p>
              <p className="text-xs text-ink-2">
                {[reign?.title[locale], period?.label?.[locale] ?? state?.name[locale] ?? period?.note?.[locale]].filter(Boolean).join(" · ")}
                {reign && <span className="year"> · {displayRange(wholeOf(reign), locale, t("lane.present"))}</span>}
              </p>
            </div>
            {flag && <FlagImage flag={flag} withheld={!!period?.state && withheld.includes(period.state)} alt="" width={64} className="mt-1 h-[23px] w-[34px]" />}
          </li>
        );
      })}
    </ul>
  );
}

/** MA-6: the year's events, numbered as on the map. */
export function Events({ events, year, locale, active, names, onEvent }: { events: MapEvent[] | null; year: number; locale: CalendarLocale; active: string | null; names: Map<string, string>; onEvent: (e: MapEvent) => void }) {
  const t = useTranslations("map");
  if (!events) return <p className="text-ink-2">{t("loading")}</p>;
  if (events.length === 0) return <p className="leading-relaxed text-ink-2">{year < RANGE.from ? t("noOldEvents", { year: displayYear(RANGE.from, locale) }) : t("noEvents", { year: displayYear(year, locale) })}</p>;
  return (
    <ol className="-mx-2 space-y-0.5">
      {events.map((e, i) => {
        const meta = [t(`kind.${e.kind}`), ...e.countries.map((c) => names.get(c)).filter(Boolean)].join(" · ");
        const body = (
          <>
            {e.at ? (
              <span className={`mt-px flex size-[1.375rem] shrink-0 items-center justify-center rounded-full text-[0.6875rem] text-white ${active === e.id ? "bg-anchor" : "bg-ink"}`}>{formatNumber(i + 1, locale)}</span>
            ) : (
              <span aria-hidden="true" className="mt-px flex size-[1.375rem] shrink-0 items-center justify-center text-ink-3">
                —
              </span>
            )}
            <span className="min-w-0">
              <span className="block font-medium text-sm leading-tight">{e.name[locale]}</span>
              <span className="block text-xs text-ink-2">
                {meta}
                {e.end && <span className="year whitespace-nowrap"> · {displayRange({ start: e.date, end: e.end }, locale, "")}</span>}
              </span>
            </span>
          </>
        );
        return (
          <li key={e.id}>
            {e.at ? (
              <button type="button" aria-pressed={active === e.id} onClick={() => onEvent(e)} className="flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-start hover:bg-fill aria-pressed:bg-fill">
                {body}
              </button>
            ) : (
              <div className="flex items-start gap-2.5 rounded-lg px-2 py-1.5">{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="inline-block py-1 underline decoration-edge underline-offset-2 hover:decoration-ink">
    {children}
  </a>
);

/** Where the borders, the state and the events come from; the licence asks for the first (CC BY 4.0). */
export function Sources({ today, onToday, dataset, snapshot, year, locale, feature, events, model }: { today: boolean; onToday: (on: boolean) => void; dataset: Dataset; snapshot: number | null; year: number; locale: CalendarLocale; feature: BorderFeature | null; events: MapEvent[]; model: LaneModel | null }) {
  const t = useTranslations("map");
  const period = model?.mainline.find((p) => covers(p, year));
  const state = period?.state ? model!.states.get(period.state) : undefined;
  const heading = "mb-1 text-sm text-ink-2";
  return (
    <div className="space-y-4 text-[0.8125rem] leading-relaxed">
      <section>
        <h2 className={heading}>{snapshot === null ? t("borders") : t("bordersOf", { year: displayYear(snapshot, locale) })}</h2>
        <p>
          <bdi>
            <Out href={dataset.url}>{dataset.attribution}</Out> {dataset.version}
          </bdi>
          {" · "}
          <Out href={dataset.licenseUrl}>
            <bdi>{dataset.license}</bdi>
          </Out>
        </p>
        <p className="mt-1 text-ink-2">
          {t("changes")} {snapshot !== null && snapshot < RANGE.from && t("approximate")}
        </p>
        {/* MA-7 */}
        <label className="mt-1.5 flex min-h-6 cursor-pointer items-center gap-2 font-medium">
          <input type="checkbox" checked={today} onChange={(e) => onToday(e.target.checked)} className="size-4 accent-ink" />
          {t("today")}
        </label>
        {dataset.sources.map((s) => (
          <p key={s.url} dir="ltr" lang="en" className="mt-1 text-start text-xs">
            <Out href={s.url}>{s.title}</Out>
          </p>
        ))}
      </section>
      {feature?.wikidata && (
        <section>
          <h2 className={heading}>{state?.name[locale] ?? feature.name[locale]}</h2>
          <ul dir="ltr" lang="en" className="text-xs">
            {(state?.sources ?? []).map((s) => (
              <li key={s.url}>
                <Out href={s.url}>{s.title}</Out>
              </li>
            ))}
            <li>
              <Out href={`https://www.wikidata.org/wiki/${state?.wikidata ?? feature.wikidata}`}>Wikidata {state?.wikidata ?? feature.wikidata}</Out>
            </li>
          </ul>
        </section>
      )}
      {events.length > 0 && (
        <section>
          <h2 className={heading}>{t("eventsOf", { year: displayYear(year, locale) })}</h2>
          <p className="text-ink-2">{t("eventRule")}</p>
          <ul dir="ltr" lang="en" className="mt-1 text-xs">
            {events.flatMap((e) =>
              e.sources.map((s) => (
                <li key={`${e.id}-${s.url}`}>
                  <Out href={s.url}>{s.title}</Out>
                </li>
              )),
            )}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Meanwhile before the chart begins: who reigned in each country on the list, where the curated list knows. */
export function OldMeanwhile({ lanes, rulers, year, locale, onCountry }: { lanes: { id: string; name: string }[]; rulers: OldRulers; year: number; locale: CalendarLocale; onCountry: (id: string) => void }) {
  const t = useTranslations();
  if (lanes.length === 0) return <p className="text-ink-2">{t("lane.empty")}</p>;
  const rows = lanes.map((lane) => ({ ...lane, reign: oldReignOf(rulers, lane.id, year) }));
  return (
    <>
      <ul className="divide-y divide-hairline">
        {rows.map(({ id, name, reign }) => (
          <li key={id} data-country={id} className="flex items-start gap-3 py-2.5 first:pt-0">
            <span aria-hidden="true" className="mt-1 h-9 w-1 shrink-0 rounded-full bg-lane-1" />
            <div className="min-w-0 flex-1">
              <button type="button" onClick={() => onCountry(id)} className="text-start text-xs text-ink-2 underline decoration-edge underline-offset-2 hover:decoration-ink">
                {name}
              </button>
              <p className="font-medium text-base leading-snug">{reign ? reign.ruler.name[locale] : t("map.noOldRuler")}</p>
              {reign && (
                <p className="text-xs text-ink-2">
                  {reign.title[locale]} · {reign.dynasty.name[locale]} · <span className="year">{displayRange(reign.ruler, locale, t("lane.present"))}</span>
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
      {rows.some((r) => !r.reign) && <p className="mt-3 text-[0.8125rem] leading-relaxed text-ink-2">{t("map.noRulers", { year: displayYear(RANGE.from, locale) })}</p>}
    </>
  );
}
