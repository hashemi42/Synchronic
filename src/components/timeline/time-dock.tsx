"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Segmented } from "@/components/segmented";
import { displayYear, eraMark, formatNumber, formatYear, formatYearRange, headlineYear, hijriEquivalents, tickPositions, type CalendarLocale } from "@/lib/calendar";
import { clampYear, ERAS, eraOf, MAP_RANGE, parseYearInCalendar, STEPS, type Era, type Range, type Step } from "@/lib/time";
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
  onClearAnchor: () => void;
};

/**
 * The map's dock: the year, a step either way, the eras, and a slider over the era of the year.
 * An era opens on the year last seen in it.
 */
export function MapDock({ year, locale, onYear, onMove }: Pick<Props, "year" | "locale" | "onYear" | "onMove">) {
  const t = useTranslations();
  const { headline, valueText } = useYearText(year, locale);
  const era = eraOf(year);
  const seen = useRef<Partial<Record<Era["id"], number>>>({});
  useEffect(() => {
    seen.current[era.id] = year;
  }, [era, year]);
  const mark = eraMark(year, locale);
  return (
    <section
      aria-label={t("dock.label")}
      className="absolute inset-x-3 bottom-3 z-20 mx-auto flex max-w-3xl flex-col rounded-float-lg bg-surface px-3 pt-2 shadow-float sm:bottom-5 sm:flex-row sm:items-center sm:gap-2 sm:py-1.5"
    >
      <span dir="ltr" className="flex shrink-0 items-center justify-between gap-1">
        <StepButton label={t("dock.previous")} direction={-1} onMove={onMove} disabled={year <= MAP_RANGE.from} plain />
        {/* The mark keeps its room, so that the dock does not shift from one era to the next. */}
        <span dir={locale === "fa" ? "rtl" : "ltr"} className="relative flex flex-col items-center">
          <YearField range={MAP_RANGE} locale={locale} headline={headline} label={t(headline.calendar === "sh" ? "dock.yearFieldSh" : "dock.yearField")} onYear={onYear} plain />
          <span className="year -mt-1.5 h-4 text-xs text-ink-2">{mark}</span>
        </span>
        <StepButton label={t("dock.next")} direction={1} onMove={onMove} disabled={year >= MAP_RANGE.to} plain />
      </span>
      <div className="min-w-0 flex-1">
        {/* Time runs left → right in both languages, and so do its eras (L-7). */}
        <div dir="ltr" role="group" aria-label={t("dock.era")} className="flex justify-between gap-1 px-1 sm:justify-start">
          {ERAS.map((e) => (
            <button
              key={e.id}
              type="button"
              aria-pressed={e.id === era.id}
              onClick={() => e.id !== era.id && onYear(seen.current[e.id] ?? e.start)}
              className="h-7 rounded-full px-2.5 text-xs whitespace-nowrap text-ink-2 hover:bg-fill aria-pressed:bg-fill aria-pressed:font-semibold aria-pressed:text-ink"
            >
              {t(`dock.eraName.${e.id}`)}
            </button>
          ))}
        </div>
        <YearSlider year={year} range={era} locale={locale} anchor={null} view={null} context={null} label={t("dock.slider")} valueText={valueText} onYear={onYear} onMove={onMove} plain />
      </div>
    </section>
  );
}

/** The year in every calendar: the figures to show, and what the slider announces. */
function useYearText(year: number, locale: CalendarLocale) {
  const t = useTranslations();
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
  return { headline, solar, hijri, era, valueText };
}

export function TimeDock({ year, range, step, locale, anchor, view, context, onYear, onMove, onStep, onClearAnchor }: Props) {
  const t = useTranslations();
  const dock = useRef<HTMLElement>(null);
  // While the dock floats over the page, keyboard focus and in-page jumps scroll clear of it (WCAG 2.4.11).
  useEffect(() => {
    const el = dock.current;
    if (!el) return;
    const root = document.documentElement;
    // The fade above the dock counts as covered: content under it is only half there.
    const fade = () => parseFloat(getComputedStyle(el, "::before").height) || 0;
    const update = () => {
      const floating = getComputedStyle(el).position === "sticky";
      root.style.setProperty("--dock-inset", floating ? `${Math.ceil(el.getBoundingClientRect().height + fade())}px` : "0px");
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    // Browsers only scroll focus into the viewport, not out from under a floating panel.
    const keepFocusClear = (e: FocusEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLElement) || el.contains(target) || getComputedStyle(el).position !== "sticky") return;
      if (target.closest("dialog")) return;
      const dockTop = el.getBoundingClientRect().top - fade();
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
  const { headline, solar, hijri, era, valueText } = useYearText(year, locale);
  const yr = (y: number | null) => (y === null ? t("lane.present") : displayYear(y, locale));

  return (
    // A bar along the bottom of the window, edge to edge; the lanes scroll under its fade (globals.css).
    <section
      ref={dock}
      aria-label={t("dock.label")}
      className="dock-scrim sticky bottom-0 z-20 mt-auto [@media(max-height:32rem)]:static"
    >
      <div className="mx-auto max-w-6xl px-4 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="flex items-center gap-x-4 max-sm:w-full max-sm:justify-between">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="flex items-baseline gap-2">
                <YearField
                  range={range}
                  locale={locale}
                  headline={headline}
                  label={t(solar ? "dock.yearFieldSh" : "dock.yearField")}
                  onYear={onYear}
                />
                <span className="year text-lg font-semibold">{t(solar ? "calendar.sh" : `calendar.${era}`)}</span>
              </span>
              {hijri && (
                <span className="year flex gap-x-3 text-sm text-ink-3">
                  <span>
                    {solar ? `${formatYear(year, locale)} ${t("calendar.ce")}` : `${formatYearRange(hijri.sh, locale)} ${t("calendar.sh")}`}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {formatYearRange(hijri.ah, locale)} {t("calendar.ah")}
                  </span>
                </span>
              )}
            </div>

            {/* Time runs left → right in both languages, so back is always on the left. */}
            <span dir="ltr" className="flex shrink-0 gap-1">
              <StepButton label={t("dock.previous")} direction={-1} onMove={onMove} disabled={year <= range.from} />
              <StepButton label={t("dock.next")} direction={1} onMove={onMove} disabled={year >= range.to} />
            </span>
          </div>

          {anchor && (
            <span className="flex h-8 items-center gap-1 rounded-full border border-anchor bg-anchor-soft ps-3 pe-1 text-sm">
              <span className="size-2 shrink-0 rounded-full bg-anchor" aria-hidden="true" />
              <span className="font-medium">{t("dock.anchored", { name: anchor.name })}</span>
              <span className="year text-ink-2">
                · {yr(anchor.term.start)}–{yr(anchor.term.end)}
              </span>
              <button
                type="button"
                onClick={onClearAnchor}
                aria-label={t("dock.removeAnchor")}
                title={t("dock.removeAnchor")}
                className="flex size-6 items-center justify-center rounded-full text-ink-2 hover:bg-surface hover:text-ink"
              >
                <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
                  <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                </svg>
              </button>
            </span>
          )}

          <div className="ms-auto flex flex-wrap items-center gap-2">
            <Segmented
              legend={t("dock.step")}
              value={step}
              onChange={onStep}
              options={STEPS.map((s) => ({
                value: s,
                label: t(`dock.step${s[0].toUpperCase()}${s.slice(1)}` as "dock.stepYear"),
              }))}
            />
          </div>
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
  plain,
}: {
  label: string;
  direction: 1 | -1;
  disabled: boolean;
  onMove: Props["onMove"];
  plain?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      // aria-disabled keeps focus on the button when the range end is reached.
      aria-disabled={disabled}
      onClick={() => !disabled && onMove(direction)}
      className={`flex size-10 items-center justify-center rounded-full text-ink ${plain ? "" : "border border-edge"} hover:bg-fill aria-disabled:cursor-not-allowed aria-disabled:text-edge aria-disabled:hover:bg-transparent`}
    >
      <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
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
  plain,
}: {
  range: Range;
  locale: CalendarLocale;
  headline: ReturnType<typeof headlineYear>;
  label: string;
  onYear: (year: number) => void;
  plain?: boolean;
}) {
  // While editing, the field holds a draft; otherwise it mirrors the year.
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const parsed = parseYearInCalendar(draft, headline.value < 0 ? "bce" : headline.calendar);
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
      className={`year h-10 box-content rounded-lg bg-surface text-center text-2xl font-semibold ${plain ? "w-[6ch] hover:bg-fill" : "w-[5.5ch] border border-edge px-2"}`}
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
  plain,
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
  plain?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLDivElement>(null);
  const scale = createScale(range);

  const yearAt = (clientX: number) => {
    const rect = track.current!.getBoundingClientRect();
    const ratio = (clientX - rect.left) / rect.width;
    return clampYear(Math.floor(range.from + ratio * scale.span), range);
  };

  // A mark every ten years and a number every fifty; five and four times as far apart on the long eras of the map.
  const [every, numbered] = scale.span > 500 ? [50, 200] : [10, 50];
  const ticks = tickPositions({ from: range.from, to: range.to - 1 }, every, locale);

  return (
    // The track is physical left → right in both languages (L-7).
    <div dir="ltr" className={plain ? "px-3" : "mt-3 px-3"}>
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
        <div className="absolute inset-x-0 top-3 h-1 rounded-full bg-hairline" />
        {anchor && (
          <div
            style={scale.box(anchor)}
            className="absolute top-1.5 h-4 rounded-sm border-x-2 border-anchor bg-anchor-soft"
          />
        )}
        {view && (
          <div
            style={scale.box({ start: view.from, end: view.to + 1 })}
            className="pointer-events-none absolute top-0.5 h-6 rounded-md border-2 border-ink"
          />
        )}
        {ticks.map(({ pos, value }) => (
          <div key={pos} style={{ insetInlineStart: `${scale.pct(pos)}%` }} className="absolute top-2">
            <div className={`w-px bg-edge ${value % numbered === 0 ? "h-3" : "h-2"}`} />
            {value % numbered === 0 && (
              <span dir="auto" className="year absolute top-4 -translate-x-1/2 text-2xs whitespace-nowrap text-ink-3">{value < 0 ? displayYear(value, locale) : formatNumber(value || 1, locale)}</span>
            )}
          </div>
        ))}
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
          className="absolute top-0.5 size-6 -translate-x-1/2 rounded-full border-2 border-surface bg-ink shadow-float"
        />
      </div>
      {view && <DetailTrack view={view} range={range} year={year} locale={locale} anchor={anchor} onYear={onYear} />}
    </div>
  );
}
