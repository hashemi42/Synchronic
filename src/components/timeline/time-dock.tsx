"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslations } from "next-intl";
import { Segmented } from "@/components/segmented";
import { displayYear, formatNumber, formatYear, formatYearRange, headlineYear, hijriEquivalents, tickPositions, type CalendarLocale } from "@/lib/calendar";
import { clampYear, parseYearInCalendar, STEPS, type Range, type Step } from "@/lib/time";
import { ContextStrip, type EraContext } from "./context-strip";
import { DetailTrack } from "./detail-track";
import { createScale, type Reign } from "./model";

type Props = {
  year: number;
  range: Range;
  step: Step;
  locale: CalendarLocale;
  anchor: { term: Reign; name: string } | null;
  /** The zoomed window, drawn as a lens on the all-time track (TD-2). */
  view: Range | null;
  /** The anchor's country (or the first lane) and its dynasties, for the context strip (TD-2). */
  context: EraContext | null;
  onYear: (year: number) => void;
  /** Move by the current step: direction ±1, `times` steps. */
  onMove: (direction: 1 | -1, times?: number) => void;
  onStep: (step: Step) => void;
};

/**
 * The time dock, printed like a map's scale bar under the plate: the year large, its other
 * calendars beside it, the steps, and the all-time track. It floats over the foot of the page.
 */
export function TimeDock({ year, range, step, locale, anchor, view, context, onYear, onMove, onStep }: Props) {
  const t = useTranslations();
  const dock = useRef<HTMLElement>(null);
  // While the dock floats over the page, keyboard focus and in-page jumps scroll clear of it (WCAG 2.4.11).
  useEffect(() => {
    const el = dock.current;
    if (!el) return;
    const root = document.documentElement;
    const update = () => {
      const floating = getComputedStyle(el).position === "sticky";
      root.style.setProperty("--dock-inset", floating ? `${Math.ceil(el.getBoundingClientRect().height)}px` : "0px");
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    // Browsers only scroll focus into the viewport, not out from under a floating panel.
    const keepFocusClear = (e: FocusEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLElement) || el.contains(target) || getComputedStyle(el).position !== "sticky") return;
      if (target.closest("dialog")) return;
      const dockTop = el.getBoundingClientRect().top;
      const box = target.getBoundingClientRect();
      if (box.bottom > dockTop - 8 && box.top < el.getBoundingClientRect().bottom)
        window.scrollBy({ top: box.bottom - dockTop + 16, behavior: "instant" });
    };
    document.addEventListener("focusin", keepFocusClear);
    return () => {
      document.removeEventListener("focusin", keepFocusClear);
      observer.disconnect();
      root.style.removeProperty("--dock-inset");
    };
  }, []);
  const hijri = hijriEquivalents(year);
  const era = year < 0 ? "bce" : "ce";
  // L-4: the Persian UI leads with Solar Hijri; the Gregorian year moves to the secondary line.
  const headline = headlineYear(year, locale);
  const solar = headline.calendar === "sh";

  // TD-1 / A-7: the slider announces the year in every calendar.
  const gregorianText = `${formatYear(year, locale)} ${t(`calendar.${era}Long`)}`;
  const valueText = [
    solar && `${formatNumber(headline.value, locale)} ${t("calendar.shLong")}`,
    gregorianText,
    hijri && !solar && `${formatYearRange(hijri.sh, locale)} ${t("calendar.shLong")}`,
    hijri && `${formatYearRange(hijri.ah, locale)} ${t("calendar.ahLong")}`,
  ]
    .filter(Boolean)
    .join(locale === "fa" ? "، " : ", ");

  const yr = (y: number | null) => (y === null ? t("lane.present") : displayYear(y, locale));

  return (
    <section
      ref={dock}
      data-time-dock
      aria-label={t("dock.label")}
      className="sticky bottom-0 z-40 mt-4 border-t border-ink bg-paper [background-image:var(--grain)] pt-2.5 pb-3 before:pointer-events-none before:absolute before:inset-x-0 before:top-[2px] before:border-t-[0.75px] before:border-ink-3 sm:pt-3 sm:pb-3.5 lg:grid lg:grid-cols-[19.5rem_minmax(0,1fr)] lg:items-start lg:gap-x-7 [@media(max-height:32rem)]:static"
    >
      <div className="flex items-center gap-3.5">
        <YearField range={range} locale={locale} headline={headline} label={t(solar ? "dock.yearFieldSh" : "dock.yearField")} onYear={onYear} />
        {/* The year in its other calendars, the one shown large first. */}
        <div className="year text-[0.78125rem] leading-[1.45] whitespace-nowrap text-ink-2">
          <span className="block font-semibold text-ink">{t(solar ? "calendar.sh" : `calendar.${era}`)}</span>
          {hijri && (
            <>
              <span className="block">
                {solar ? `${formatYear(year, locale)} ${t("calendar.ce")}` : `${formatYearRange(hijri.sh, locale)} ${t("calendar.sh")}`}
              </span>
              <span className="block">
                {formatYearRange(hijri.ah, locale)} {t("calendar.ah")}
              </span>
            </>
          )}
        </div>

        {/* Time runs left → right in both languages, so back is always on the left. */}
        <span dir="ltr" className="ms-auto flex shrink-0 gap-1.5">
          <StepButton label={t("dock.previous")} direction={-1} onMove={onMove} disabled={year <= range.from} />
          <StepButton label={t("dock.next")} direction={1} onMove={onMove} disabled={year >= range.to} />
        </span>
      </div>

      <div className="mt-2 min-w-0 lg:mt-0">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <Segmented
            variant="tabs"
            legend={t("dock.step")}
            value={step}
            onChange={onStep}
            options={STEPS.map((s) => ({
              value: s,
              label: t(`dock.step${s[0].toUpperCase()}${s.slice(1)}` as "dock.stepYear"),
            }))}
          />
          {anchor && (
            <p className="text-[0.78125rem] text-ink-2 max-sm:hidden">
              <span>{t("dock.anchored", { name: anchor.name })}</span>{" "}
              <span className="year whitespace-nowrap">
                {yr(anchor.term.start)}–{yr(anchor.term.end)}
              </span>
            </p>
          )}
        </div>

        <YearSlider
          year={year}
          range={range}
          locale={locale}
          anchor={anchor?.term ?? null}
          view={view}
          context={context}
          label={t("dock.slider")}
          valueText={valueText}
          onYear={onYear}
          onMove={onMove}
        />
      </div>
    </section>
  );
}

function StepButton({
  label,
  direction,
  disabled,
  onMove,
}: {
  label: string;
  direction: 1 | -1;
  disabled: boolean;
  onMove: Props["onMove"];
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      // aria-disabled keeps focus on the button when the range end is reached.
      aria-disabled={disabled}
      onClick={() => !disabled && onMove(direction)}
      className="flex size-10 items-center justify-center rounded-full border border-ink text-ink hover:bg-paper-3 aria-disabled:cursor-not-allowed aria-disabled:border-edge aria-disabled:text-edge aria-disabled:hover:bg-transparent sm:size-9"
    >
      <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
        <path
          d={direction === 1 ? "M6 3l5 5-5 5" : "M10 3L5 8l5 5"}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

function YearField({
  range,
  locale,
  headline,
  label,
  onYear,
}: {
  range: Range;
  locale: CalendarLocale;
  headline: ReturnType<typeof headlineYear>;
  label: string;
  onYear: (year: number) => void;
}) {
  // While editing, the field holds a draft; otherwise it mirrors the year.
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const parsed = parseYearInCalendar(draft, headline.calendar);
    if (parsed !== null) onYear(clampYear(parsed, range));
    setDraft(null);
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      aria-label={label}
      value={draft ?? formatNumber(Math.abs(headline.value), locale)}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setDraft(null);
      }}
      // The year printed large; it reads as type, and a rule under it shows it can be typed into.
      className="type-display h-[3.25rem] w-[4.1ch] box-content border-b border-dotted border-transparent bg-transparent px-0.5 text-[2.625rem] leading-none tracking-[-0.01em] [font-variant-numeric:oldstyle-nums_tabular-nums] hover:border-edge focus:border-ink focus:outline-offset-4 sm:text-[3.125rem] fa:w-[3.2ch] fa:font-fa fa:text-[2.5rem] fa:font-semibold fa:tracking-normal fa:[font-variant-numeric:proportional-nums] fa:sm:text-5xl"
    />
  );
}

function YearSlider({
  year,
  range,
  locale,
  anchor,
  view,
  context,
  label,
  valueText,
  onYear,
  onMove,
}: {
  year: number;
  range: Range;
  locale: CalendarLocale;
  anchor: Reign | null;
  view: Range | null;
  context: EraContext | null;
  label: string;
  valueText: string;
  onYear: (year: number) => void;
  onMove: Props["onMove"];
}) {
  const track = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLDivElement>(null);
  const scale = createScale(range);

  const yearAt = (clientX: number) => {
    const rect = track.current!.getBoundingClientRect();
    const ratio = (clientX - rect.left) / rect.width;
    return clampYear(Math.floor(range.from + ratio * scale.span), range);
  };

  const decades = tickPositions({ from: range.from, to: range.to - 1 }, 10, locale);
  const firstDecade = Math.ceil(range.from / 10) * 10;

  return (
    // The track is physical left → right in both languages (L-7).
    <div dir="ltr" className="mt-1.5">
      {context && context.eras.length > 0 && (
        <ContextStrip context={context} range={range} year={year} locale={locale} onJump={onYear} />
      )}
      <div
        ref={track}
        className="relative h-11 cursor-pointer touch-pan-y select-none"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          onYear(yearAt(e.clientX));
          handle.current?.focus({ preventScroll: true });
          e.preventDefault();
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) onYear(yearAt(e.clientX));
        }}
      >
        {anchor && <div style={scale.box(anchor)} className="anchor-band absolute top-1 h-[1.125rem]" />}
        {/* The rail: a scale bar of alternating decades. */}
        <div className="absolute inset-x-0 top-[0.5625rem] h-[7px] overflow-hidden border-[0.75px] border-ink bg-paper-2">
          <div
            style={{ insetInlineStart: `${scale.pct(firstDecade)}%`, "--cell": `${(10 / (range.to + 1 - firstDecade)) * 100}%` } as CSSProperties}
            className="absolute inset-y-0 right-0 bg-[repeating-linear-gradient(90deg,var(--color-ink)_0_var(--cell),transparent_var(--cell)_calc(var(--cell)*2))]"
          />
        </div>
        {view && (
          <div
            style={scale.box({ start: view.from, end: view.to + 1 })}
            className="pointer-events-none absolute top-0.5 h-[1.375rem] border-[1.5px] border-ink"
          />
        )}
        {decades.map(({ pos, value }) =>
          value % 50 === 0 ? (
            <span
              key={pos}
              style={{ insetInlineStart: `${scale.pct(pos)}%` }}
              className="year absolute top-[1.375rem] -translate-x-1/2 text-[0.71875rem] text-ink-3 fa:text-xs"
            >
              {formatNumber(Math.abs(value), locale)}
            </span>
          ) : null,
        )}
        <div
          ref={handle}
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-orientation="horizontal"
          aria-valuemin={range.from}
          aria-valuemax={range.to}
          aria-valuenow={year}
          aria-valuetext={valueText}
          style={{ insetInlineStart: scale.cursor(year) }}
          onKeyDown={(e) => {
            // TD-5: arrows move one step, Shift+arrow ten; Home/End jump to the range ends.
            const times = e.shiftKey ? 10 : 1;
            if (e.key === "ArrowRight" || e.key === "ArrowUp") onMove(1, times);
            else if (e.key === "ArrowLeft" || e.key === "ArrowDown") onMove(-1, times);
            else if (e.key === "PageUp") onMove(1, 10);
            else if (e.key === "PageDown") onMove(-1, 10);
            else if (e.key === "Home") onYear(range.from);
            else if (e.key === "End") onYear(range.to);
            else return;
            e.preventDefault();
          }}
          // A vermilion pointer: a 24 px target around a 2 px line and its head.
          className="group absolute top-0 h-7 w-6 -translate-x-1/2 focus-visible:outline-offset-1"
        >
          <span aria-hidden="true" className="absolute top-[3px] left-1/2 h-6 w-0.5 -translate-x-1/2 bg-vermilion" />
          <span
            aria-hidden="true"
            className="absolute top-0 left-1/2 -translate-x-1/2 border-x-[6px] border-t-[7px] border-x-transparent border-t-vermilion"
          />
        </div>
      </div>
      {view && <DetailTrack view={view} range={range} year={year} locale={locale} anchor={anchor} onYear={onYear} />}
    </div>
  );
}
