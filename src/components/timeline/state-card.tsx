"use client";

import type { ReactNode, Ref } from "react";
import { useTranslations } from "next-intl";
import { displayRange, displayYear, formatNumber, gregorianRange, type CalendarLocale } from "@/lib/calendar";
import { FlagImage, NoFlagMark } from "@/components/flag-image";
import { covers, flagFor, noFlagsFor } from "@/lib/data/query";
import type { Flag, LanePeriod } from "@/lib/data/schema";
import { fold } from "@/lib/search";
import { governmentAt, headAt, othersAt, reignAt, sameTerm, termsIn, wholeOf, type LaneModel, type Reign } from "./model";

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
};

/** Where the card sits against the year: a state before it, the state of it, or one after it. */
export type CardWhen = "past" | "now" | "later";

const GAP = 12;
const EDGE = 8;
/** A card narrows to keep clear of the year's line, but not below this. */
const NARROWEST = 480;

/**
 * Places an open card under its band, inside the lane and the window. A card of another time keeps
 * clear of the year's line: a past state's card opens to the left of it, a later state's to the right,
 * narrowing if it must, so the comparison it is read against stays in view.
 */
export function placeCard(card: HTMLElement, pill: HTMLElement, section: HTMLElement, cursor: number | null, when: CardWhen) {
  const s = section.getBoundingClientRect();
  const p = pill.getBoundingClientRect();
  card.style.width = "";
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

  // Below the band, over the lanes beneath it, as on the printed plate. Above it only where the band
  // is low on the plate, the card would run under the time dock, and the plate has room for it
  // above the band, so it never covers the heading.
  const dock = document.querySelector<HTMLElement>("[data-time-dock]")?.getBoundingClientRect().top ?? window.innerHeight;
  const plate = section.parentElement?.getBoundingClientRect().top ?? s.top;
  const up = height > dock - p.bottom - GAP && p.top - plate - GAP >= height;
  const top = up ? p.top - s.top - GAP - height : p.bottom - s.top + GAP;

  card.style.left = `${left - s.left}px`;
  card.style.top = `${top}px`;
  card.dataset.side = up ? "above" : "below";
  // The nub points at the part of the band the card covers, or at its nearest end.
  const from = Math.max(p.left, left);
  const to = Math.min(p.right, left + width);
  const at = from < to ? (from + to) / 2 : p.left + p.width / 2;
  card.style.setProperty("--nub", `${Math.min(Math.max(at - left, 18), width - 18)}px`);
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

/** A list's columns: one for a few names, up to three for many (the Ottoman grand viziers). */
const columnsFor = (n: number) => (n <= 8 ? 1 : n <= 24 ? 2 : 3);

/**
 * PO-1: the politics card for one state in a lane, printed as a plate in a double rule. A state of
 * another time lists every holder of its offices; the state of the year says who held them then. It
 * holds no controls, so it is described to assistive technology through the band's aria-describedby.
 */
export function StateCard({ ref, id, model, period, year, locale, withheld, onPointerEnter, onPointerLeave }: Props) {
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
    : null;

  const atCursor = covers(period, year);
  const when: CardWhen = atCursor ? "now" : period.start > year ? "later" : "past";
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
  const frame = (wide: boolean, children: ReactNode) => (
    <div
      ref={ref}
      id={id}
      role="tooltip"
      data-country={model.file.country.id}
      data-card={when}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      className={`plate-card absolute top-0 left-0 z-50 border border-ink bg-paper-2 p-1 text-start text-sm text-ink shadow-float ${
        wide ? "w-[40.5rem]" : "w-[23rem]"
      } max-w-[calc(100%-1rem)]`}
    >
      <span aria-hidden="true" className="plate-card-nub" />
      <div dir={locale === "fa" ? "rtl" : "ltr"} className="border-[0.75px] border-ink-3 px-[1.125rem] pt-4 pb-3 max-sm:px-3.5">
        {children}
      </div>
    </div>
  );

  if (!atCursor) {
    // A state of another time: its years, its flags, and every holder of its offices.
    const own = state && !ruled ? { start: state.start, end: state.end } : wholeOf(period);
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
    const oneYear = lists.some((list) => list.terms.some((r) => wholeOf(r).start === wholeOf(r).end));
    const firstGovernment = !combined && governments[0] ? wholeOf(governments[0]).start : null;
    const flags = flagsIn(model, period);
    const hidden = !!state && withheld.includes(state.id);
    const noFlags = noFlagsFor(model.file, period, year);
    // A state with many flags (Sardinia, the United States) shows its first and last.
    const shown = flags.length > 4 ? [...flags.slice(0, 2), null, flags.at(-1)!] : flags;

    return frame(
      true,
      <>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 max-sm:grid-cols-1">
          <div className="min-w-0">
            <p className="type-display text-[1.875rem] leading-none text-balance fa:text-[2rem] fa:leading-[1.15]">{name}</p>
            {officialLine}
            <p className="mt-1.5 text-[0.78125rem] text-ink-2">
              {kind && <>{kind} · </>}
              {yearsOf(own)}
              <span>
                {" · "}
                {t(when === "past" ? "card.pastIn" : "card.laterIn", { year: yr(year) })}
              </span>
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
        </div>

        {lists.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-3 border-t-[0.75px] border-rule pt-2.5">
            {lists.map((list, i) => {
              const people = new Set(list.terms.map((r) => r.person)).size;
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
                    <span className="shrink-0 text-2xs text-ink-3">
                      {people === list.terms.length ? t("card.people", { people }) : t("card.peopleTerms", { people, terms: list.terms.length })}
                    </span>
                  </p>
                  <ol aria-labelledby={titleId} style={{ columns: `${cols} 10.5rem` }} className="leaders gap-x-3.5 text-xs leading-[1.55] fa:text-[0.8125rem]">
                    {list.terms.map((r) => {
                      const whole = wholeOf(r);
                      return (
                        <li key={`${r.person}-${whole.start}`}>
                          <span>
                            <span className="truncate">{nameOf(r.person)}</span>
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
          <p className="mt-3 border-t-[0.75px] border-rule pt-2.5 text-ink-2">{t("lane.noRuler")}</p>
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
          <p className="type-display text-2xl leading-[1.05] text-balance fa:text-[1.625rem] fa:leading-[1.2]">{name}</p>
          {officialLine}
          <p className="mt-1 text-[0.78125rem] text-ink-2">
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

      <dl className="mt-2.5 space-y-2 border-t-[0.75px] border-rule pt-2.5">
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
