"use client";

import type { ReactNode, Ref } from "react";
import { useTranslations } from "next-intl";
import { displayRange, displayYear, formatNumber, gregorianRange, type CalendarLocale } from "@/lib/calendar";
import { FlagImage, NoFlagMark } from "@/components/flag-image";
import { covers, flagFor, noFlagsFor } from "@/lib/data/query";
import type { Flag, LanePeriod } from "@/lib/data/schema";
import { fold } from "@/lib/search";
import { governmentAt, headAt, othersAt, reignAt, sameTerm, termsIn, wholeOf, type LaneModel, type Reign } from "./model";

type Translate = ReturnType<typeof useTranslations>;

type Props = {
  ref?: Ref<HTMLDivElement>;
  id: string;
  model: LaneModel;
  period: LanePeriod;
  year: number;
  locale: CalendarLocale;
  /** State ids whose symbols are not displayed (content policy §7.6). */
  withheld: readonly string[];
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  /** Closes the card and returns focus to its band. */
  onClose: () => void;
};

/** Where the card sits against the year: a state before it, the state of it, or one after it. */
export type CardWhen = "past" | "now" | "later";

const GAP = 12;
const EDGE = 8;
/** A card narrows to keep clear of the year's line, but not below this. */
const NARROWEST = 480;
/** Below this much room for its lists beside its band, a card is laid over the visible plate instead. */
const LISTS_AT_LEAST = 160;

/**
 * Places an open card beside its band, inside the part of the plate that is on screen: never under
 * the time dock, never off the window. A card of another time keeps clear of the year's line: a past
 * state's card opens to the left of it, a later state's to the right, narrowing if it must, so the
 * comparison it is read against stays in view. A card taller than the room it has keeps its heading
 * and scrolls its lists.
 */
export function placeCard(
  card: HTMLElement,
  pill: HTMLElement,
  section: HTMLElement,
  cursor: number | null,
  when: CardWhen,
  pinned: boolean,
): { cramped: boolean } {
  const s = section.getBoundingClientRect();
  const p = pill.getBoundingClientRect();
  // Measuring the card at its natural size would reset its lists to the top: keep where they were.
  const listBox = card.querySelector<HTMLElement>("[data-card-lists]");
  const scrolled = listBox?.scrollTop ?? 0;
  card.style.width = "";
  card.style.maxHeight = "";
  const natural = card.offsetWidth;
  const min = Math.max(s.left, 0) + EDGE;
  const right = Math.min(s.right, document.documentElement.clientWidth) - EDGE;

  let width = natural;
  let left: number | null = null;
  if (cursor !== null) {
    const room = { before: cursor - GAP - min, after: right - cursor - GAP };
    const sides = when === "past" ? (["before", "after"] as const) : (["after", "before"] as const);
    const side = sides.find((side) => room[side] >= Math.min(natural, NARROWEST));
    if (side) {
      width = Math.min(natural, room[side]);
      left = side === "before" ? cursor - GAP - width : cursor + GAP;
    }
  }
  if (left === null) left = Math.min(Math.max(p.left, min), Math.max(right - natural, min));
  if (width < natural) card.style.width = `${width}px`;
  const height = card.offsetHeight;

  // The room on screen: the plate, above the time dock and inside the window.
  const plate = (section.closest(".plate") ?? section.parentElement ?? section).getBoundingClientRect();
  const dock = document.querySelector<HTMLElement>("[data-time-dock]")?.getBoundingClientRect().top ?? window.innerHeight;
  const lo = Math.max(plate.top, 0) + EDGE;
  const hi = Math.min(plate.bottom, dock, window.innerHeight) - EDGE;
  // The heading always shows; the lists scroll in what is left.
  const lists = listBox?.offsetHeight ?? 0;
  const fixed = height - lists;
  const usable = (room: number) => room - fixed >= Math.min(lists, LISTS_AT_LEAST);
  // Below the band, over the lanes beneath it, as on the printed plate; above it where only that fits;
  // otherwise on the side with more room, its lists scrolling; and where neither side leaves the lists
  // room to be read, a pressed card lies over the visible plate. A preview never covers its band, which
  // must stay there to be pressed. A band scrolled out of view keeps its card on screen.
  const below = { top: Math.max(p.bottom + GAP, lo), room: 0 };
  below.room = hi - below.top;
  const above = { bottom: Math.min(p.top - GAP, hi), room: 0 };
  above.room = above.bottom - lo;
  const larger = below.room >= above.room ? "below" : "above";
  const side: "below" | "above" | "over" =
    height <= below.room ? "below"
    : height <= above.room ? "above"
    : usable(Math.max(below.room, above.room)) || !pinned ? larger
    : "over";
  const room = side === "below" ? below.room : side === "above" ? above.room : hi - lo;
  const shown = Math.max(Math.min(height, room), 0);
  if (shown < height) card.style.maxHeight = `${shown}px`;
  if (listBox && listBox.scrollTop !== scrolled) listBox.scrollTop = scrolled;
  const top = side === "below" ? below.top : side === "above" ? above.bottom - shown : lo;
  // The nub points at the band only where the card sits against it.
  const touching = (side === "below" && below.top === p.bottom + GAP) || (side === "above" && above.bottom === p.top - GAP);

  card.style.left = `${left - s.left}px`;
  card.style.top = `${top - s.top}px`;
  card.dataset.side = touching ? side : "over";
  // The nub points at the part of the band the card covers, or at its nearest end.
  const from = Math.max(p.left, left);
  const to = Math.min(p.right, left + width);
  const at = from < to ? (from + to) / 2 : p.left + p.width / 2;
  card.style.setProperty("--nub", `${Math.min(Math.max(at - left, 18), width - 18)}px`);
  return { cramped: !usable(room) && shown < height };
}

/** The lists a card of another time shows: each office and every holder of it within the period. */
export function cardLists(model: LaneModel, period: LanePeriod, t: Translate, locale: CalendarLocale) {
  const rulers = distinct(termsIn(model, "reigns", period));
  // R4: where a party leader rules, the card names the leaders and the formal heads of state apart.
  const ledByLeader = rulers.some((r) => r.office === "leader");
  const heads = ledByLeader ? distinct(termsIn(model, "heads", period)) : [];
  // R8: other offices, such as Iran's presidents of 1980–1989, under their own title.
  const others = distinct(termsIn(model, "others", period));
  const otherTitles = [...new Map(others.map((r) => [r.title.en, r.title])).values()];
  const governments = distinct(termsIn(model, "governments", period));
  // One term that is both offices (the President of the United States) is listed once.
  const combined =
    !ledByLeader && rulers.length > 0 && rulers.length === governments.length && rulers.every((r, i) => sameTerm(r, governments[i]));
  const lists = [
    { key: "rulers", title: t(ledByLeader ? "card.leaders" : combined ? "card.both" : "card.headsOfState"), terms: rulers },
    ...(heads.length > 0 ? [{ key: "heads", title: t("card.headsOfState"), terms: heads }] : []),
    ...otherTitles.map((title) => ({ key: title.en, title: title[locale], terms: others.filter((r) => r.title.en === title.en) })),
    ...(!combined && governments.length > 0 ? [{ key: "governments", title: t("card.headsOfGovernment"), terms: governments }] : []),
  ].filter((list) => list.terms.length > 0);
  return { lists, combined, governments };
}

/** "7 people", or "9 people · 10 terms" where someone held the office twice. */
export function countOf(terms: Reign[], t: Translate) {
  const people = new Set(terms.map((r) => r.person)).size;
  return people === terms.length ? t("card.people", { people }) : t("card.peopleTerms", { people, terms: terms.length });
}

/**
 * What a band says beside its name and years: how many held each office ("Heads of state: 7 people;
 * Heads of government: 9 people · 10 terms"). The card itself is read on demand.
 */
export function bandSummary(model: LaneModel, period: LanePeriod, t: Translate, locale: CalendarLocale): string | null {
  const { lists } = cardLists(model, period, t, locale);
  if (lists.length === 0) return null;
  return lists.map((list) => `${list.title}: ${countOf(list.terms, t)}`).join(locale === "fa" ? "؛ " : "; ");
}

/** Every flag a state flew within a period of the lane, oldest first. */
function flagsIn(model: LaneModel, period: LanePeriod): Flag[] {
  if (!period.state) return [];
  return model.file.flags
    .filter((f) => f.state === period.state && f.start < (period.end ?? Infinity) && period.start < (f.end ?? Infinity))
    .sort((a, b) => a.start - b.start);
}

/** The same term written once, though the lane may draw it in several segments. */
const distinct = (terms: Reign[]) => terms.filter((r, i, all) => all.findIndex((o) => sameTerm(o, r)) === i);

/** A list's columns: one for a few names, up to three for many (the Ottoman grand viziers), fewer where the card is narrow. */
const columnsFor = (n: number) => (n <= 8 ? 1 : n <= 24 ? 2 : 3);

/**
 * PO-1: the politics card for one state in a lane, printed as a plate in a double rule. A state of
 * another time lists every holder of its offices; the state of the year says who held them then.
 * It is a non-modal dialog, named by the state: a press on the band opens it and moves focus to it,
 * Escape or its close button returns focus to the band. Its lists scroll in a labelled region.
 */
export function StateCard({ ref, id, model, period, year, locale, withheld, onPointerEnter, onPointerLeave, onClose }: Props) {
  const t = useTranslations();
  const state = period.state ? model.states.get(period.state) : undefined;
  const present = t("lane.present");
  // L-4: Solar Hijri first in Persian, with the Gregorian years after it.
  const yr = (y: number | null) => (y === null ? present : displayYear(y, locale));
  const yearsOf = (r: { start: number; end: number | null }, className = "") => {
    const g = gregorianRange(r, locale, present);
    return (
      <span className={className}>
        <span className="year whitespace-nowrap">{displayRange(r, locale, present)}</span>
        {g && (
          <span className="year whitespace-nowrap text-ink-3">
            {" "}
            ·&nbsp;{g} {t("lane.ceShort")}
          </span>
        )}
      </span>
    );
  };
  const nameOf = (person: string) => model.persons.get(person)?.name[locale] ?? person;

  // Content policy §7.3: the consensus label leads, the official name sits beneath.
  const name = period.label?.[locale] ?? state?.name[locale] ?? t("card.noState");
  // Land governed by a state of another lane (Ottoman Greece): the state's own official name,
  // capital, system and flag are the ruler's, not this land's, so the card names the ruler instead.
  const ruled = period.kind === "ruled-by";
  const official = period.officialName?.[locale] ?? (ruled ? undefined : state?.officialName?.[locale]);
  const kind =
    period.kind === "occupation" ? t("card.occupation")
    : period.kind === "no-state" ? t("card.noState")
    : ruled && state ? t("lane.ruledBy", { state: state.name[locale] })
    // Stage A2: a stream's card says what stood beside the lane.
    : period.kind === "rival" ? t("lane.rival")
    : period.kind === "parallel" ? t("lane.parallel", { count: 1 })
    : null;

  const atCursor = covers(period, year);
  // A government of a few months in the year (the Hundred Days in 1815) is of the year, though no
  // whole year is within it: its card lists its holders, without calling it past or later.
  const within = period.start === period.end && period.start === year;
  const when: CardWhen = atCursor || within ? "now" : period.start > year ? "later" : "past";
  const facts = !ruled && (state?.capital || state?.system) && (
    <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-px text-[0.78125rem] leading-snug">
      {state?.capital && (
        <>
          <dt className="text-ink-3">{t("card.capital")}</dt>
          <dd>{state.capital[locale]}</dd>
        </>
      )}
      {state?.system && (
        <>
          <dt className="text-ink-3">{t("card.system")}</dt>
          <dd>{state.system[locale]}</dd>
        </>
      )}
    </dl>
  );
  const officialLine = official && fold(official) !== fold(name) && (
    <p dir="auto" className="type-name mt-1 text-[0.8125rem] leading-snug text-ink-2 fa:text-sm">
      {official}
    </p>
  );
  const credits = (flags: Flag[], hidden: boolean) => {
    const lines = [
      ...new Set(
        flags.filter((f) => !hidden && !f.withheld).map((f) => t("card.imageCredit", { attribution: f.attribution, license: f.license })),
      ),
    ];
    return lines.length > 0 && <p className="mt-1 text-2xs leading-snug text-ink-3">{lines.join(locale === "fa" ? "؛ " : "; ")}</p>;
  };
  const nameId = `${id}-name`;
  const subId = `${id}-sub`;
  const close = (
    <button
      type="button"
      onClick={onClose}
      aria-label={t("card.close")}
      title={t("card.close")}
      className="-me-2 -mt-2 flex size-6 shrink-0 items-center justify-center rounded-full border border-edge text-ink-2 hover:border-ink hover:text-ink"
    >
      <svg viewBox="0 0 16 16" className="size-3" aria-hidden="true">
        <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </button>
  );
  // The heading stays; what is below the rule scrolls when the card is taller than the room it has.
  const frame = (wide: boolean, head: ReactNode, body: ReactNode) => (
    <div
      ref={ref}
      id={id}
      role="dialog"
      aria-labelledby={nameId}
      aria-describedby={subId}
      tabIndex={-1}
      data-country={model.file.country.id}
      data-card={when}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      className={`plate-card absolute top-0 left-0 z-50 flex flex-col border border-ink bg-paper-2 p-1 text-start text-sm text-ink shadow-float ${
        wide ? "w-[40.5rem]" : "w-[23rem]"
      } max-w-[calc(100%-1rem)]`}
    >
      <span aria-hidden="true" className="plate-card-nub" />
      <div dir={locale === "fa" ? "rtl" : "ltr"} className="flex min-h-0 flex-1 flex-col overflow-hidden border-[0.75px] border-ink-3">
        <div className="flex shrink-0 items-start gap-3 px-[1.125rem] pt-4 max-sm:px-3.5">
          <div className="min-w-0 flex-1">{head}</div>
          {close}
        </div>
        <div
          role="region"
          aria-label={t("card.holders")}
          tabIndex={0}
          data-card-lists
          className="card-scroll mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain border-t-[0.75px] border-rule px-[1.125rem] pt-2.5 pb-3 focus-visible:-outline-offset-2 max-sm:px-3.5"
        >
          {body}
        </div>
      </div>
    </div>
  );

  if (!atCursor) {
    // A state of another time: its years, its flags, and every holder of its offices.
    const own = state && !ruled ? { start: state.start, end: state.end } : wholeOf(period);
    const { lists, combined, governments } = cardLists(model, period, t, locale);
    const oneYear = lists.some((list) => list.terms.some((r) => wholeOf(r).start === wholeOf(r).end));
    const firstGovernment = !combined && governments[0] ? wholeOf(governments[0]).start : null;
    const flags = flagsIn(model, period);
    const hidden = !!state && withheld.includes(state.id);
    const noFlags = noFlagsFor(model.file, period, year);
    // A state with many flags (Sardinia, the United States) shows its first and last.
    const shown = flags.length > 4 ? [...flags.slice(0, 2), null, flags.at(-1)!] : flags;

    return frame(
      true,
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 max-sm:grid-cols-1">
        <div className="min-w-0">
          <h3 id={nameId} className="type-display text-[1.875rem] leading-none text-balance fa:text-[2rem] fa:leading-[1.15]">
            {name}
          </h3>
          {officialLine}
          <p id={subId} className="mt-1.5 text-[0.78125rem] text-ink-2">
            {kind && <>{kind} · </>}
            {yearsOf(own)}
            {!within && (
              <span>
                {" · "}
                {t(when === "past" ? "card.pastIn" : "card.laterIn", { year: yr(year) })}
              </span>
            )}
          </p>
          {facts}
        </div>
        {(flags.length > 0 || noFlags.length > 0) && (
          <div className="flex flex-wrap items-start gap-2 max-sm:order-first">
            {shown.map((f, i) =>
              f === null ? (
                <span key="more" className="year self-center pb-4 text-xs text-ink-3">
                  +{formatNumber(flags.length - 3, locale)}
                </span>
              ) : (
                <figure key={`${f.start}-${i}`} className="m-0 text-center">
                  <FlagImage
                    flag={f}
                    withheld={hidden || f.withheld}
                    alt={hidden || f.withheld ? t("card.flagWithheld") : t("card.flagOf", { state: ruled && state ? state.name[locale] : name })}
                    width={96}
                    className="h-[27.5px] w-[41.5px]"
                  />
                  <figcaption className="year mt-[3px] text-[0.65625rem] whitespace-nowrap text-ink-3">
                    {displayRange(f, locale, present)}
                    {/* PO-3: anything short of a documented flag says so. */}
                    {f.certainty !== "documented" && (
                      <span className="block font-sans text-[0.625rem] leading-tight">{t(`card.${f.certainty}`)}</span>
                    )}
                  </figcaption>
                </figure>
              ),
            )}
            {/* PRD §7.7: years with no documented flag say so, never a blank. */}
            {noFlags.map((n) => (
              <figure key={n.start} className="m-0 max-w-24 text-center">
                <NoFlagMark className="mx-auto h-[27px] w-[41px]" />
                <figcaption className="mt-[3px] text-[0.65625rem] leading-tight text-ink-3">
                  {t("lane.noFlag")} <span className="year whitespace-nowrap">{displayRange(n, locale, present)}</span>
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </div>,
      <>
        {lists.length > 0 ? (
          <div className="flex flex-wrap gap-x-5 gap-y-3">
            {lists.map((list, i) => {
              const titleId = `${id}-list-${i}`;
              const cols = columnsFor(list.terms.length);
              return (
                <div key={list.key} style={{ flex: `${cols} 1 ${cols * 11}rem` }} className="min-w-0">
                  <p className="mb-1 flex items-baseline justify-between gap-3">
                    <span id={titleId} className="type-name text-sm fa:text-[0.9375rem]">
                      {list.title}
                    </span>
                    {/* Read as "Heads of government, 9 people · 10 terms". */}
                    <span className="sr-only">{locale === "fa" ? "، " : ", "}</span>
                    <span className="shrink-0 text-2xs text-ink-3">{countOf(list.terms, t)}</span>
                  </p>
                  <ol aria-labelledby={titleId} style={{ columns: `${cols} 12rem` }} className="leaders gap-x-3.5 text-xs leading-[1.55] fa:text-[0.8125rem]">
                    {list.terms.map((r) => {
                      const whole = wholeOf(r);
                      return (
                        <li key={`${r.person}-${whole.start}`}>
                          {/* Names wrap rather than truncate: every name on the card can be read whole. */}
                          <span>
                            <span>{nameOf(r.person)}</span>
                          </span>
                          <span className="year whitespace-nowrap text-ink-2">
                            {displayRange(whole, locale, present)}
                            {whole.start === whole.end && (
                              <span aria-hidden="true" className="ms-[3px] font-bold text-vermilion">
                                •
                              </span>
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-ink-2">{t("lane.noRuler")}</p>
        )}

        {period.note && period.kind !== "no-state" && <p className="mt-2.5 text-[0.8125rem] leading-snug text-ink-2">{period.note[locale]}</p>}

        {(oneYear || (firstGovernment !== null && firstGovernment > period.start) || flags.length > 0) && (
          <div className="mt-2.5 border-t-[0.75px] border-rule-2 pt-1.5 text-[0.71875rem] leading-snug text-ink-3">
            {oneYear && (
              <span>
                <span aria-hidden="true" className="font-bold text-vermilion">
                  •
                </span>{" "}
                {t("card.oneYear")}{" "}
              </span>
            )}
            {firstGovernment !== null && firstGovernment > period.start && <span>{t("card.onRecordFrom", { year: yr(firstGovernment) })}</span>}
            {credits(flags, hidden)}
          </div>
        )}
      </>,
    );
  }

  // The state of the year: who held each office then.
  const current = reignAt(model, year);
  // R4: where a party leader rules, the card names the leader and the formal head of state apart.
  const ledByLeader = current?.office === "leader";
  const head = ledByLeader ? headAt(model, year) : null;
  // R8: other offices, such as Iran's presidents of 1980–1989, under their own title.
  const otherOffices = othersAt(model, year);
  const otherTitles = [...new Map(otherOffices.map((r) => [r.title.en, r.title])).values()];
  const government = governmentAt(model, year);
  const list = (people: Reign[]) => [...new Set(people.map((p) => nameOf(p.person)))].join(locale === "fa" ? "، " : ", ");
  const flag = flagFor(model.file, period, year);
  const hidden = !!state && (withheld.includes(state.id) || !!flag?.withheld);
  const noFlags = noFlagsFor(model.file, period, year);
  // One term that is both offices (the President of the United States) gets one row, not two.
  const combined = !ledByLeader && sameTerm(current, government.current);
  const also = government.others.length > 0 && (
    <span className="mt-0.5 block text-xs text-ink-3">{t("card.alsoInYear", { year: yr(year), names: list(government.others) })}</span>
  );
  const holder = (r: Reign) => (
    <>
      <span className="type-display block text-[1.0625rem] leading-tight fa:text-lg">{nameOf(r.person)}</span>
      <span className="block text-xs text-ink-2">
        {r.title[locale]} · {yearsOf(wholeOf(r))}
      </span>
      <Notes of={r} locale={locale} />
    </>
  );

  return frame(
    false,
    <>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h3 id={nameId} className="type-display text-2xl leading-[1.05] text-balance fa:text-[1.625rem] fa:leading-[1.2]">
            {name}
          </h3>
          {officialLine}
          <p id={subId} className="mt-1 text-[0.78125rem] text-ink-2">
            {kind && <>{kind} · </>}
            {yearsOf(wholeOf(period))}
          </p>
        </div>
        {!flag && noFlags.length > 0 && <NoFlagMark className="h-[27px] w-[41px]" />}
        {flag && (
          <FlagImage
            flag={flag}
            withheld={hidden}
            alt={hidden ? t("card.flagWithheld") : t("card.flagOf", { state: ruled && state ? state.name[locale] : name })}
            width={96}
            className="h-[27.5px] w-[41.5px]"
          />
        )}
      </div>
      {facts}
    </>,
    <>
      <dl className="space-y-2">
        <Row label={t(ledByLeader ? "card.leaderIn" : combined ? "card.bothIn" : "card.headOfStateIn", { year: yr(year) })}>
          {current ? holder(current) : t("lane.noRuler")}
          {combined && also}
        </Row>
        {ledByLeader && <Row label={t("card.headOfStateIn", { year: yr(year) })}>{head ? holder(head) : t("card.noHeadOfState")}</Row>}
        {otherTitles.map((title) => (
          <Row key={title.en} label={t("card.otherIn", { title: title[locale], year: yr(year) })}>
            {otherOffices
              .filter((r) => r.title.en === title.en)
              .map((r) => (
                <span key={`${r.person}-${r.start}`} className="block">
                  <span className="type-display text-[1.0625rem] fa:text-lg">{nameOf(r.person)}</span> {yearsOf(wholeOf(r), "text-xs text-ink-2")}
                  <Notes of={r} locale={locale} />
                </span>
              ))}
          </Row>
        ))}
        {/* PO-1: head of government, where the office existed. */}
        {!combined && (government.current || government.others.length > 0) && (
          <Row label={t("card.headOfGovernmentIn", { year: yr(year) })}>
            {government.current ? holder(government.current) : t("card.noGovernment")}
            {also}
          </Row>
        )}
      </dl>

      {period.note && period.kind !== "no-state" && <p className="mt-2.5 text-[0.8125rem] leading-snug text-ink-2">{period.note[locale]}</p>}

      {(flag || noFlags.length > 0) && (
        <div className="mt-2.5 border-t-[0.75px] border-rule-2 pt-1.5 text-[0.71875rem] leading-snug text-ink-3">
          {flag && !hidden && (
            <span className="block">
              {flag.name ? <>{flag.name[locale]} · </> : <>{t("card.flag")} · </>}
              <span className="year">{displayRange(flag, locale, present)}</span>
              {/* PO-3: anything short of a documented flag says so. */}
              {flag.certainty !== "documented" && <> · {t(`card.${flag.certainty}`)}</>}
            </span>
          )}
          {hidden && <span className="block">{t("card.flagWithheld")}</span>}
          {/* PRD §7.7: years with no documented flag say so, never a blank. */}
          {noFlags.map((n) => (
            <span key={n.start} className="block">
              {t("lane.noFlag")} · <span className="year">{displayRange(n, locale, present)}</span>
              {n.note && <span className="block">{n.note[locale]}</span>}
            </span>
          ))}
          {flag && credits([flag], hidden)}
        </div>
      )}
    </>,
  );
}

/** Where sources disagree about a term, what each says (PRD §7.4). */
function Notes({ of, locale }: { of: Reign; locale: CalendarLocale }) {
  return of.notes?.map((note) => (
    <span key={note.en} className="mt-0.5 block text-xs text-ink-3">
      {note[locale]}
    </span>
  ));
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="type-name text-[0.8125rem] text-ink-2 fa:text-sm">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
