"use client";

import { useRef } from "react";
import { displayYear, formatNumber, tickPositions, type CalendarLocale } from "@/lib/calendar";
import { ticksFor, type Range } from "@/lib/time";
import { createScale } from "./model";
import { useElementWidth } from "./use-element-width";

/**
 * The years along the top of the plate, denser as the window narrows, with the selected year
 * printed in vermilion where the cursor starts. Its line runs on through every row below.
 */
export function TimeAxis({ view, year, locale }: { view: Range; year: number; locale: CalendarLocale }) {
  const scale = createScale(view);
  const { step, labelEvery } = ticksFor(view);
  const ticks = tickPositions(view, step, locale);
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref);
  const inView = year >= view.from && year <= view.to;
  // A label too close to the year's tag would sit under it.
  const clear = (pos: number) => !inView || width === null || Math.abs(((scale.pct(pos) - scale.pct(year + 0.5)) / 100) * width) > 30;

  return (
    <div className="plate-row" aria-hidden="true">
      <div className="cell-t px-[1.125rem] lg:px-0">
        <div ref={ref} dir="ltr" className="relative h-[1.875rem]">
          {ticks.map(({ pos, value }) => {
            const labelled = value % labelEvery === 0;
            return (
              <div key={pos} style={{ insetInlineStart: `${scale.pct(pos)}%` }} className="absolute bottom-0">
                <div className={`w-[0.75px] ${labelled ? "h-[9px] bg-ink" : "h-[5px] bg-ink-2"}`} />
                {labelled && clear(pos) && (
                  <span className="year absolute bottom-[9px] -translate-x-1/2 pb-0.5 text-xs whitespace-nowrap text-ink-2 fa:text-[0.8125rem]">
                    {formatNumber(Math.abs(value), locale)}
                  </span>
                )}
              </div>
            );
          })}
        {inView && (
          <div style={{ insetInlineStart: scale.cursor(year) }} className="pointer-events-none absolute inset-y-0 z-10 w-0">
            <div className="absolute top-[5px] bottom-0 left-[-0.75px] w-[1.5px] bg-vermilion" />
            <span className="year absolute top-[5px] left-0 -translate-x-1/2 bg-vermilion px-1.5 pb-px text-[0.8125rem] leading-[1.15rem] whitespace-nowrap text-paper-2">
              {displayYear(year, locale)}
            </span>
          </div>
        )}
        </div>
      </div>
    </div>
  );
}
