"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { displayRange, exactRange, gregorianRange, type CalendarLocale } from "@/lib/calendar";
import { FlagImage, NoFlagMark } from "@/components/flag-image";
import { covers, flagFor, noFlagsFor, periodsAt, termAt } from "@/lib/data/query";
import type { Localized } from "@/lib/data/schema";
import { LANE_CODES } from "@/lib/lane-colors";
import { fold } from "@/lib/search";
import type { Range } from "@/lib/time";
import { besideModel, createScale, governmentAt, overlaps, reignAt, rulersDuring, sameTerm, wholeOf, type LaneModel, type Reign } from "./model";
import { besideHead, LaneStreams, streamKey, streamName, StreamSwatch } from "./lane-streams";
import { bandSummary, placeCard, StateCard } from "./state-card";
import { isCurrent, layoutStreams } from "./streams";
import { useElementWidth } from "./use-element-width";

/** Where a pressed card scrolls its band to: this far below the top of the window. */
const TOP_GAP = 24;

type Props = {
  model: LaneModel;
  year: number;
  range: Range;
  locale: CalendarLocale;
  /** The anchored reign; it may belong to another lane. */
  anchor: Reign | null;
  /** "reign" lists every ruler during the anchor's reign instead of the single year (IN-4). */
  mode: "year" | "reign";
  withheld: readonly string[];
  onAnchor: (person: string | null) => void;
  onRemove: () => void;
  /** The reorder grip (IN-9). */
  handle?: ReactNode;
  /** While a lane is dragged: whether this lane is the one, and where it would land. */
  dragging?: boolean;
  dropEdge?: "before" | "after" | null;
};

export function Lane({
  model,
  year,
  range,
  locale,
  anchor,
  mode,
  withheld,
  onAnchor,
  onRemove,
  handle,
  dragging = false,
  dropEdge = null,
}: Props) {
  const t = useTranslations("lane");
  const tAll = useTranslations();
  const cardId = useId();
  const notesId = useId();
  // IN-6, stage A2: the states beside the lane are listed one line each; their notes open below.
  const [showNotes, setShowNotes] = useState(false);

  // PO-1: the politics card. A press on a band or a stream (click, tap, Enter or Space) opens it as a
  // dialog and moves focus into it; Escape or its close button closes it and returns focus to what
  // opened it. A mouse hovering a band previews it, and the preview stays while the pointer is over
  // the card. Bands are keyed by their index on the lane, streams by "s" and theirs.
  const [card, setCard] = useState<{ key: string; pinned: boolean } | null>(null);
  const openCard = card?.key ?? null;
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusCard = useRef(false);
  const sectionRef = useRef<HTMLElement>(null);
  const laneRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const bandOf = (key: string) => sectionRef.current?.querySelector<HTMLElement>(`[data-pill="${key}"]`) ?? null;
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const preview = (key: string) => {
    cancelClose();
    setCard((c) => (c?.pinned ? c : { key, pinned: false }));
  };
  const hideSoon = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => setCard((c) => (c?.pinned ? c : null)), 150);
  };
  const press = (key: string) => {
    cancelClose();
    const closing = card?.key === key && card.pinned;
    focusCard.current = !closing;
    setCard(closing ? null : { key, pinned: true });
  };
  const close = () => {
    cancelClose();
    if (openCard !== null) bandOf(openCard)?.focus();
    setCard(null);
  };
  useEffect(() => {
    if (openCard === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Focus goes back to the band if it was in the card or on the band.
      const active = document.activeElement;
      const band = sectionRef.current?.querySelector<HTMLElement>(`[data-pill="${openCard}"]`);
      const within = !!active && (!!cardRef.current?.contains(active) || active === band);
      cancelClose();
      if (within) band?.focus();
      setCard(null);
    };
    const onPress = (e: PointerEvent) => {
      if (!sectionRef.current?.contains(e.target as Node)) setCard(null);
    };
    // Non-modal: Tab may leave the card, and the card then closes.
    const onFocus = (e: FocusEvent) => {
      const band = sectionRef.current?.querySelector<HTMLElement>(`[data-pill="${openCard}"]`);
      if (!cardRef.current?.contains(e.target as Node) && e.target !== band) setCard(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
      document.removeEventListener("focusin", onFocus);
    };
  }, [openCard]);
  useEffect(() => cancelClose, []);

  const { file, states, persons, mainline, reigns } = model;
  const scale = createScale(range);
  // Stage A2: the lane's parallel states and rival governments, one row each under the band.
  const streams = useMemo(() => layoutStreams(file.lane), [file]);
  // The card that is open: a band's, of the lane's own state, or a stream's, of a state beside it.
  const opened = (() => {
    if (openCard === null) return null;
    const stream = openCard.startsWith("s") ? streams.streams.find((s) => streamKey(s) === openCard) : undefined;
    if (stream) {
      const period = stream.period;
      return { period, model: period.state ? besideModel(model, period.state) : model, now: isCurrent(period, year) };
    }
    const period = openCard.startsWith("s") ? undefined : mainline[Number(openCard)];
    return period ? { period, model, now: covers(period, year) } : null;
  })();
  // What each band says beside its name and years: how many held each office. It does not change
  // with the year, so it is worked out once per lane.
  const summaries = useMemo(() => mainline.map((period) => bandSummary(model, period, tAll, locale)), [model, mainline, tAll, locale]);

  // The card opens beside its band and stays on screen: inside the visible plate, above the time
  // dock, clear of the year's line where it can be. It is placed again as the page scrolls.
  useLayoutEffect(() => {
    if (openCard === null) return;
    let frame = 0;
    const place = () => {
      const section = sectionRef.current;
      const el = cardRef.current;
      const pill = section?.querySelector<HTMLElement>(`[data-pill="${openCard}"]`);
      const track = laneRef.current;
      if (!section || !el || !pill || !track) return;
      const box = track.getBoundingClientRect();
      const cursor = year >= range.from && year <= range.to ? box.left + (scale.pct(year + 0.5) / 100) * box.width : null;
      if (!opened) return;
      const { period, now } = opened;
      const when = now ? "now" : period.start > year ? "later" : "past";
      return placeCard(el, pill, section, cursor, when, !!card?.pinned);
    };
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    const fit = place();
    if (focusCard.current) {
      focusCard.current = false;
      // A pressed card with too little of the plate on screen (a phone, under the heading) first
      // brings its band to the top of the window, so its lists have room to be read.
      const pill = sectionRef.current?.querySelector<HTMLElement>(`[data-pill="${openCard}"]`);
      if (fit?.cramped && pill) {
        window.scrollBy({ top: pill.getBoundingClientRect().top - TOP_GAP, behavior: "instant" });
        place();
      }
      cardRef.current?.focus({ preventScroll: true });
    }
    window.addEventListener("resize", soon);
    window.addEventListener("scroll", soon, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", soon);
      window.removeEventListener("scroll", soon);
    };
  });

  // WCAG 2.5.8: a segment narrower than 24 px is drawn, but is not a button.
  // Zooming in makes it wide enough; the right column anchors the ruler at the cursor.
  const trackWidth = useElementWidth(laneRef);
  const wideEnough = (r: { start: number; end: number | null }) => {
    if (trackWidth === null) return true;
    const box = scale.box(r);
    return (parseFloat(box.width) / 100) * trackWidth >= 24;
  };
  // L-4: Solar Hijri first in Persian; the Gregorian years follow where there is room and in text for screen readers.
  type Years = Parameters<typeof wholeOf>[0];
  const years = (r: Years) => displayRange(wholeOf(r), locale, t("present"));
  const secondary = (r: Years) => gregorianRange(wholeOf(r), locale, t("present"));
  const yearsFull = (r: Years) => {
    const g = secondary(r);
    return g ? `${years(r)} (${g} ${t("ceShort")})` : years(r);
  };
  const nameOf = (person: string) => persons.get(person)?.name[locale] ?? person;

  const { main, beside } = periodsAt(file, year);
  const state = main?.state ? states.get(main.state) : undefined;
  const reign = reignAt(model, year);
  // A term that is both offices (the President of the United States) is named once.
  const holder = governmentAt(model, year).current;
  const government = sameTerm(reign, holder) ? null : holder;
  const flag = main ? flagFor(file, main, year) : null;
  const noFlag = !flag && !!main && noFlagsFor(file, main, year).length > 0;
  // Content policy §7.3: the consensus label leads, where a period has one.
  const stateLabel = main?.label?.[locale] ?? state?.name[locale] ?? main?.note?.[locale];
  // Land governed by a state of another lane: its ruler stands where the official name would.
  const ruledBy = main?.kind === "ruled-by" && state ? t("ruledBy", { state: state.name[locale] }) : null;
  const officialName = (() => {
    if (ruledBy) return ruledBy;
    const official = main?.officialName?.[locale] ?? state?.officialName?.[locale];
    return official && fold(official) !== fold(stateLabel ?? "") ? official : null;
  })();
  // The list is headed "3 parallel states" only when that is all it holds.
  const besideLabel = beside.every((p) => p.kind === "parallel") ? t("parallelCount", { count: beside.length }) : t("rival");
  const country = file.country.name[locale];
  const code = LANE_CODES[file.country.id];
  const sep = locale === "fa" ? "،" : ",";
  // The Gregorian years follow the Solar Hijri ones, joined so that a line never breaks after the dot.
  const renderYears = (r: Years, className = "") => {
    const g = secondary(r);
    return (
      <span className={className}>
        <span className="year whitespace-nowrap">{years(r)}</span>
        {g && (
          <span className="year whitespace-nowrap text-ink-3">
            {" "}
            ·&nbsp;{g} {t("ceShort")}
          </span>
        )}
      </span>
    );
  };
  const renderNotes = (notes: (Localized | undefined)[] = []) =>
    notes.map((note) => note && (
      <span key={note.en} className="mt-0.5 block text-xs leading-snug text-ink-3">
        {note[locale]}
      </span>
    ));
  const isAnchor = (r: Reign) => anchor?.person === r.person && anchor.start === wholeOf(r).start;
  const headingId = useId();
  const duringReign = anchor && mode === "reign" ? rulersDuring(model, anchor) : null;
  // The cursor and the anchor's column run the full height of the row.
  const inView = year >= range.from && year <= range.to;

  return (
    <section
      ref={sectionRef}
      aria-labelledby={headingId}
      data-country={file.country.id}
      data-lane-id={file.country.id}
      className={`plate-row relative transition-opacity ${dragging ? "opacity-40" : ""} ${
        dropEdge === "before"
          ? "shadow-[inset_0_3px_0_var(--color-ink)]"
          : dropEdge === "after"
            ? "shadow-[inset_0_-3px_0_var(--color-ink)]"
            : ""
      }`}
    >
      {/* The margin: the country, the land it names, its ink and its code. */}
      <div className="cell-m flex items-start gap-3 px-[1.125rem] pt-3 lg:flex-col lg:gap-0 lg:pe-0 lg:pb-3">
        <h3 id={headingId} className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 lg:block lg:flex-none">
          <span className="type-display text-[1.3125rem] leading-[1.05] fa:text-[1.4375rem]">{country}</span>
          <span className="sr-only"> · </span>
          <span className="text-xs leading-[1.3] text-ink-3 lg:mt-1 lg:block">{t("landOfToday", { country })}</span>
        </h3>
        <div className="flex shrink-0 items-center gap-1.5 lg:mt-2.5 lg:w-full">
          {/* Colour and a two-letter code, so two inks that look alike can still be told apart. */}
          <span aria-hidden="true" className="h-[9px] w-[22px] border-[0.75px] border-ink bg-lane" />
          {code && (
            <span aria-hidden="true" dir="ltr" className="border-[0.75px] border-ink-3 px-[3px] text-[0.625rem] leading-[0.8125rem] font-semibold tracking-[0.06em] text-ink-2">
              {code}
            </span>
          )}
          <span className="flex items-center lg:ms-auto">
            {handle}
            <button
              type="button"
              onClick={onRemove}
              aria-label={t("remove", { country })}
              title={t("remove", { country })}
              className="flex size-6 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-paper-3 hover:text-ink"
            >
              <svg viewBox="0 0 16 16" className="size-3" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </span>
        </div>
      </div>

      <div className="cell-t flex flex-col px-[1.125rem] lg:px-0">
        <div ref={laneRef} data-time-track dir="ltr" className="relative flex-1 pt-2.5 pb-3 lg:pt-[0.8125rem]">
          {/* IN-4: the anchor's reign as a hatched column through every row. */}
          {anchor && <div aria-hidden="true" style={scale.box(anchor)} className="anchor-band absolute inset-y-0" />}

          {/* The state band: each state a wash between two rules, the state of the year in full ink. */}
          <ol aria-label={t("states", { country })} className="relative h-[1.625rem] overflow-x-clip">
            {mainline.map((period, i) => {
              const s = period.state ? states.get(period.state) : undefined;
              const name = period.label?.[locale] ?? s?.name[locale] ?? period.note?.[locale] ?? "";
              const flag = flagFor(file, period, year);
              const noFlag = !flag && noFlagsFor(file, period, year).length > 0;
              const now = covers(period, year);
              const tone =
                period.kind === "no-state"
                  ? "hatched border-y border-ink-3 text-ink-2"
                  : now
                    ? "border-y border-lane bg-lane text-lane-on type-serif font-bold tracking-[0.01em] fa:font-bold"
                    : // Neighbouring states alternate plain and hatched washes.
                      `border-y border-lane bg-lane-wash text-ink type-name ${i % 2 ? "hatch-lane" : ""}`;
              return (
                <li key={`${period.state}-${period.start}`} style={scale.box(period)} className="absolute inset-y-0 px-px">
                  {!wideEnough(period) ? (
                    <div title={`${name} · ${yearsFull(period)}`} className={`size-full overflow-hidden ${tone}`}>
                      <span className="sr-only">
                        {name}, {yearsFull(period)}
                      </span>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        data-pill={i}
                        aria-haspopup="dialog"
                        aria-expanded={openCard === `${i}`}
                        aria-controls={openCard === `${i}` ? cardId : undefined}
                        aria-describedby={summaries[i] ? `${cardId}-band-${i}` : undefined}
                        onPointerEnter={(e) => e.pointerType === "mouse" && preview(`${i}`)}
                        onPointerLeave={(e) => e.pointerType === "mouse" && hideSoon()}
                        onClick={() => press(`${i}`)}
                        className={`@container flex size-full cursor-default items-center gap-1.5 overflow-hidden px-[7px] text-[0.8125rem] leading-none focus-visible:z-10 focus-visible:outline-vermilion aria-expanded:z-10 aria-expanded:outline-[1.5px] aria-expanded:outline-offset-2 aria-expanded:outline-vermilion fa:text-[0.9375rem] ${tone}`}
                      >
                        {/* IN-2: the historical flag, in its mount, once the band is wide enough to hold it. */}
                        {flag && (
                          <FlagImage
                            flag={flag}
                            withheld={!!s && withheld.includes(s.id)}
                            alt=""
                            width={48}
                            onInk={now}
                            className="hidden h-[15.75px] w-[21.75px] @[6rem]:block"
                          />
                        )}
                        {noFlag && <NoFlagMark className="hidden h-[15px] w-[21px] @[6rem]:block" />}
                        <span dir="auto" className="truncate pb-px">
                          {name}
                        </span>
                        <span className="sr-only">
                          , {yearsFull(period)}
                          {noFlag && `, ${t("noFlag")}`}
                        </span>
                      </button>
                      {/* The band's description is short; the card itself is read when it is opened. */}
                      {summaries[i] && (
                        <span id={`${cardId}-band-${i}`} hidden>
                          {summaries[i]}
                        </span>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ol>

          {/* Stage A2: parallel states and rival governments, each a stream in its own row under the band. */}
          <LaneStreams
            model={model}
            layout={streams}
            year={year}
            range={range}
            locale={locale}
            withheld={withheld}
            trackWidth={trackWidth}
            openKey={openCard}
            cardId={cardId}
            onPreview={preview}
            onLeave={hideSoon}
            onPress={press}
          />

          {/* The rulers: the year's in vermilion, the anchored one framed with a dashed rule. */}
          <ol aria-label={t("rulers", { country })} className="relative mt-1.5 h-6 overflow-x-clip">
            {reigns
              .filter((r) => r.start !== r.end)
              .map((r, i) => {
                const name = nameOf(r.person);
                const current = covers(r, year);
                const anchored = isAnchor(r);
                const inReign = anchor ? overlaps(r, anchor) : false;
                const tone = current
                  ? "bg-vermilion text-paper-2 type-serif font-bold"
                  : inReign
                    ? "bg-paper-2 text-ink type-serif font-semibold shadow-[inset_0_0_0_0.75px_var(--color-ink-3)]"
                    : `${i % 2 ? "bg-rule-2" : "bg-paper-3"} text-ink-2 type-name hover:bg-rule`;
                return (
                  <li key={`${r.person}-${r.start}`} style={scale.box(r)} className="absolute inset-y-0 px-[0.5px]">
                    {!wideEnough(r) ? (
                      <div
                        title={`${name} · ${r.title[locale]} · ${yearsFull(r)}`}
                        className={`size-full ${tone} ${anchored ? "outline-[1.5px] -outline-offset-[1.5px] outline-ink outline-dashed" : ""}`}
                      >
                        <span className="sr-only">
                          {name}, {yearsFull(r)}
                        </span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-pressed={anchored}
                        aria-current={current ? "true" : undefined}
                        aria-label={t("anchorTo", { name, years: yearsFull(r) })}
                        title={`${name} · ${r.title[locale]} · ${yearsFull(r)}`}
                        onClick={() => onAnchor(anchored ? null : r.person)}
                        className={`flex size-full cursor-pointer items-center overflow-hidden px-1 text-xs leading-none focus-visible:z-10 fa:text-[0.8125rem] ${tone} ${
                          anchored ? "outline-[1.5px] -outline-offset-[1.5px] outline-ink outline-dashed" : ""
                        }`}
                      >
                        <span dir="auto" className="truncate pb-px">
                          {name}
                        </span>
                      </button>
                    )}
                  </li>
                );
              })}
          </ol>

          {/* IN-3: the cursor marks the selected year, in vermilion, through the whole row. */}
          {inView && (
            <div
              aria-hidden="true"
              data-cursor
              style={{ insetInlineStart: scale.cursor(year) }}
              className="pointer-events-none absolute inset-y-0 z-10 w-[1.5px] -translate-x-1/2 bg-vermilion"
            />
          )}
        </div>
      </div>

      {opened && (
        <StateCard
          ref={cardRef}
          id={cardId}
          model={opened.model}
          period={opened.period}
          year={year}
          locale={locale}
          withheld={withheld}
          onPointerEnter={cancelClose}
          onPointerLeave={hideSoon}
          onClose={close}
        />
      )}

      {/* IN-5: the key column, who held power in the year. */}
      <div className="cell-k px-[1.125rem] pt-2.5 pb-3.5 text-[0.8125rem] leading-[1.4] max-md:mt-0.5 max-md:border-t max-md:border-rule-2 md:pt-3">
        {duringReign ? (
          <ol className="space-y-1.5">
            {duringReign.length === 0 && <li className="text-ink-2">{t("noRuler")}</li>}
            {duringReign.map((r) => (
              <li key={`${r.person}-${r.start}`}>
                <span className="type-display block text-[1.0625rem] leading-tight fa:text-lg">{nameOf(r.person)}</span>
                {renderYears(r, "text-xs text-ink-2")}
                {renderNotes(r.notes)}
              </li>
            ))}
          </ol>
        ) : (
          <dl>
            <dt className="sr-only">{t("headOfState")}</dt>
            <dd>
              {reign && (
                <span className="block text-ink-2">
                  <span className="type-name fa:text-[0.8125rem] fa:font-fa">{reign.title[locale]}</span>
                  <span aria-hidden="true"> · </span>
                  <span className="sr-only">{sep} </span>
                  {renderYears(reign)}
                </span>
              )}
              {reign ? (
                <button
                  type="button"
                  aria-pressed={isAnchor(reign)}
                  title={t("anchorHint")}
                  onClick={() => onAnchor(isAnchor(reign) ? null : reign.person)}
                  className="type-display -mx-1 mt-px block min-h-6 rounded-[2px] px-1 text-start text-xl leading-[1.15] text-ink decoration-1 underline-offset-[3px] hover:underline aria-pressed:outline-[1.5px] aria-pressed:outline-ink aria-pressed:outline-dashed fa:text-[1.4375rem] fa:leading-[1.25]"
                >
                  {nameOf(reign.person)}
                </button>
              ) : (
                <span className="type-display block text-lg">{t("noRuler")}</span>
              )}
              {reign && renderNotes(reign.notes)}
              {government && (
                <span className="mt-0.5 block text-ink-2">
                  <span className="sr-only">{t("headOfGovernment")}: </span>
                  {government.title[locale]} <span className="font-semibold text-ink">{nameOf(government.person)}</span>
                  {renderNotes(government.notes)}
                </span>
              )}
              {(state || main?.note) && (
                <span className="mt-1.5 flex items-start gap-2 text-ink">
                  {flag ? (
                    <FlagImage flag={flag} withheld={!!state && withheld.includes(state.id)} alt="" width={48} className="mt-0.5 h-[17.25px] w-[24.75px]" />
                  ) : noFlag ? (
                    <NoFlagMark className="mt-0.5 h-[17px] w-[25px]" />
                  ) : (
                    <span aria-hidden="true" className="mt-1.5 h-[9px] w-[22px] shrink-0 border-[0.75px] border-ink bg-lane" />
                  )}
                  <span className="min-w-0 text-pretty">
                    {stateLabel}
                    {/* The label stays the common name; the official name, where it differs, follows it. */}
                    {officialName && (
                      <>
                        {" "}
                        <span dir="auto" className="type-name text-xs text-ink-3 fa:text-[0.8125rem]">
                          ·&nbsp;{officialName}
                        </span>
                      </>
                    )}
                  </span>
                </span>
              )}
              {/* PRD §7.7: uncertainty is visible. */}
              {noFlag && <span className="mt-0.5 block ps-[2.0625rem] text-xs text-ink-3">{t("noFlag")}</span>}
            </dd>
            {beside.length > 0 && (
              <div className="mt-2.5 border-t border-rule pt-2">
                <dt className="type-name text-[0.8125rem] text-ink fa:font-fa fa:text-[0.8125rem] fa:font-semibold">{besideLabel}</dt>
                <dd>
                  {/* One line each, as on the chart: its flag, who headed it, and its name. */}
                  <ul className="mt-1 space-y-1">
                    {beside.map((rival) => {
                      const rivalFlag = flagFor(file, rival, year);
                      const rivalNoFlag = !rivalFlag && noFlagsFor(file, rival, year).length > 0;
                      const head = besideHead(model, rival, year, locale);
                      return (
                        <li key={`${rival.state}-${rival.start}`} data-beside={rival.state} className="flex items-start gap-2 text-ink-2">
                          {rivalFlag ? (
                            <FlagImage
                              flag={rivalFlag}
                              withheld={!!rival.state && withheld.includes(rival.state)}
                              alt=""
                              width={48}
                              className="mt-[3px] h-[13px] w-[19px]"
                            />
                          ) : rivalNoFlag ? (
                            <NoFlagMark className="mt-[3px] h-[13px] w-[19px]" />
                          ) : (
                            <StreamSwatch rival={rival.kind === "rival"} className="mt-[5px] h-[9px] w-[19px]" />
                          )}
                          <span className="min-w-0 text-pretty">
                            {head && (
                              <>
                                <span className="font-semibold text-ink">{head}</span>
                                <span aria-hidden="true"> · </span>
                                <span className="sr-only">{sep} </span>
                              </>
                            )}
                            <span dir="auto">{streamName(model, rival, locale)}</span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  <button
                    type="button"
                    aria-expanded={showNotes}
                    aria-controls={notesId}
                    onClick={() => setShowNotes((v) => !v)}
                    className="-mx-1 mt-1 flex min-h-6 items-center gap-1 rounded-[2px] px-1 text-xs text-ink-3 hover:bg-paper-3 hover:text-ink"
                  >
                    <svg viewBox="0 0 16 16" aria-hidden="true" className={`size-3 transition-transform duration-200 ${showNotes ? "rotate-45" : ""}`}>
                      <path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                    {t("besideNotes", { count: beside.length })}
                  </button>
                  <ul id={notesId} hidden={!showNotes} className="mt-1 space-y-2 border-t border-rule-2 pt-1.5">
                    {beside.map((rival) => {
                      const rivalState = rival.state ? states.get(rival.state) : undefined;
                      const head = rivalState ? termAt(file, rivalState.id, year) : null;
                      const premier = rivalState ? termAt(file, rivalState.id, year, "head-of-government") : null;
                      const rivalNoFlag = !flagFor(file, rival, year) && noFlagsFor(file, rival, year).length > 0;
                      // A government of a few months has its dates, not one bare year (the Hundred Days).
                      const exact = rival.start === rival.end ? exactRange(rival.exactStart, rival.exactEnd, locale) : null;
                      // Content policy §7.3: the consensus label leads, the name it used sits beneath.
                      const label = streamName(model, rival, locale);
                      const beneath = rival.label
                        ? (rival.officialName?.[locale] ?? rivalState?.name[locale])
                        : (rival.officialName?.[locale] ?? rivalState?.officialName?.[locale]);
                      return (
                        <li key={`${rival.state}-${rival.start}`} className="text-[0.78125rem] leading-snug text-ink-2">
                          <p>
                            <span className="text-ink">{label}</span>
                            <span aria-hidden="true"> · </span>
                            <span className="sr-only">{sep} </span>
                            {rival.kind === "parallel" ? t("parallel", { count: 1 }) : t("rival")}
                          </p>
                          <p>
                            {exact ? (
                              <>
                                <span className="year">{exact.primary}</span>
                                {exact.secondary && (
                                  <span className="year text-ink-3">
                                    {" "}
                                    ·&nbsp;{exact.secondary} {t("ceShort")}
                                  </span>
                                )}
                              </>
                            ) : (
                              renderYears(rival)
                            )}
                          </p>
                          {head && renderNotes([head.note])}
                          {premier && !(head && premier.person === head.person) && (
                            <p className="text-xs">
                              {premier.title[locale]} <span className="font-semibold text-ink">{nameOf(premier.person)}</span>
                              {renderNotes([premier.note])}
                            </p>
                          )}
                          {beneath && fold(beneath) !== fold(label) && (
                            <p className="type-name text-xs text-ink-3" dir="auto">
                              {beneath}
                            </p>
                          )}
                          {rivalNoFlag && <p className="text-xs text-ink-3">{t("noFlag")}</p>}
                          {rival.note && <p className="mt-0.5 text-xs text-ink-3">{rival.note[locale]}</p>}
                        </li>
                      );
                    })}
                  </ul>
                </dd>
              </div>
            )}
          </dl>
        )}
      </div>
    </section>
  );
}
