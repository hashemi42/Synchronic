"use client";

import { useRef } from "react";
import { useTranslations } from "next-intl";
import { displayRange, type CalendarLocale } from "@/lib/calendar";
import type { Range } from "@/lib/time";
import { createScale } from "./model";
import { useElementWidth } from "./use-element-width";

export type Era = { key: string; name: string; start: number; end: number | null; hatched: boolean };

export type EraContext = { id: string; country: string; eras: Era[] };

type Props = {
  context: EraContext;
  range: Range;
  year: number;
  locale: CalendarLocale;
  /** Jumps to the first year of an era. */
  onJump: (year: number) => void;
};

/**
 * TD-2: the context strip. It sits on the all-time track and shows the dynasties and states of the
 * anchor's country (or the first lane), so a big jump is one press. Like the lanes, an era narrower
 * than 24 px is drawn but is not a button (WCAG 2.5.8); the lanes and the slider reach it instead.
 */
export function ContextStrip({ context, range, year, locale, onJump }: Props) {
  const t = useTranslations("dock");
  const present = useTranslations("lane")("present");
  const scale = createScale(range);
  const ref = useRef<HTMLOListElement>(null);
  const width = useElementWidth(ref);
  const wideEnough = (e: Era) => width === null || (parseFloat(scale.box(e).width) / 100) * width >= 24;
  const from = (e: Era) => Math.max(e.start, range.from);

  return (
    <ol
      ref={ref}
      data-country={context.id}
      data-era-strip
      aria-label={t("eras", { country: context.country })}
      // Short screens keep the dock compact: the lanes and the slider still do everything the strip does.
      className="relative mb-0.5 h-6 overflow-x-clip [@media(max-height:44rem)]:hidden"
    >
      {context.eras.map((era, i) => {
        const current = year >= era.start && (era.end === null || year < era.end);
        const label = `${era.name}${locale === "fa" ? "،" : ","} ${displayRange(era, locale, present)}`;
        // The dynasties of one country in its ink, as on its lane: the one of the year solid.
        const tone = era.hatched
          ? "hatched border-y border-ink-3 text-ink-2"
          : current
            ? "border-y border-lane bg-lane text-lane-on font-semibold"
            : `border-y border-lane bg-lane-wash text-ink ${i % 2 ? "hatch-lane" : ""}`;
        return (
          <li key={era.key} style={scale.box(era)} className="absolute inset-y-0 px-px">
            {wideEnough(era) ? (
              <button
                type="button"
                aria-current={current ? "true" : undefined}
                aria-label={t("jumpTo", { era: label })}
                title={label}
                onClick={() => onJump(from(era))}
                className={`type-name flex size-full items-center overflow-hidden px-[5px] text-xs leading-none focus-visible:z-10 fa:text-[0.8125rem] ${tone}`}
              >
                <span dir="auto" className="truncate">
                  {era.name}
                </span>
              </button>
            ) : (
              <div title={label} className={`size-full ${tone}`}>
                <span className="sr-only">{label}</span>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
