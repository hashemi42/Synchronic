"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { displayRange, gregorianRange, type CalendarLocale } from "@/lib/calendar";
import type { WorldPeriod } from "@/lib/data/schema";
import type { Range } from "@/lib/time";
import { createScale, type Reign } from "./model";

type Props = {
  periods: WorldPeriod[];
  year: number;
  range: Range;
  locale: CalendarLocale;
  anchor: Reign | null;
};

/** IN-8: major global periods above the lanes, on the same time scale. */
export function WorldRow({ periods, year, range, locale, anchor }: Props) {
  const t = useTranslations("world");
  const headingId = useId();
  const scale = createScale(range);
  const visible = periods.filter((p) => p.last >= range.from && p.start <= range.to);
  // `last` is the final year included; the lane scale works with half-open ranges.
  const span = (p: WorldPeriod) => ({ start: p.start, end: p.last + 1 });
  const active = visible.filter((p) => p.start <= year && year <= p.last);
  const years = (p: WorldPeriod) => {
    const r = { start: p.start, end: p.last };
    const g = gregorianRange(r, locale, "");
    return g ? `${displayRange(r, locale, "")} · ${g} ${t("ceShort")}` : displayRange(r, locale, "");
  };

  return (
    <section aria-labelledby={headingId} data-world-row className="plate-row">
      <div className="cell-m px-[1.125rem] pt-3 lg:pe-0 lg:pt-4 lg:pb-3">
        <h3 id={headingId} className="type-display text-[1.3125rem] leading-[1.05] fa:text-[1.4375rem]">
          {t("label")}
        </h3>
      </div>
      <div className="cell-t flex flex-col px-[1.125rem] lg:px-0">
        <div data-time-track dir="ltr" className="relative flex-1 pt-2.5 pb-3 lg:pt-4">
          {anchor && <div aria-hidden="true" style={scale.box(anchor)} className="anchor-band absolute inset-y-0" />}
          <ol aria-label={t("periods")} className="relative h-[1.375rem] overflow-x-clip">
            {visible.map((p) => {
              const name = p.name[locale];
              return (
                <li
                  key={p.id}
                  style={scale.box(span(p))}
                  title={`${name} · ${years(p)}`}
                  // Wars are printed solid; eras are engraved between two rules.
                  className={`@container absolute inset-y-0 flex items-center overflow-hidden px-1.5 text-[0.65625rem] font-medium tracking-[0.08em] uppercase fa:text-xs fa:font-semibold fa:tracking-normal fa:normal-case ${
                    p.kind === "war" ? "border-x border-paper-2 bg-ink text-paper-2" : "border-x border-ink bg-paper-2 text-ink shadow-[inset_0_-0.75px_0_var(--color-ink),inset_0_0.75px_0_var(--color-ink)]"
                  }`}
                >
                  <span dir="auto" className="truncate @[7rem]:hidden">
                    {p.short[locale]}
                  </span>
                  <span dir="auto" className="hidden truncate @[7rem]:inline">
                    {name}
                  </span>
                  <span className="sr-only">
                    , {t(p.kind)}, {years(p)}
                  </span>
                </li>
              );
            })}
          </ol>
          {year >= range.from && year <= range.to && (
            <div aria-hidden="true" style={{ insetInlineStart: scale.cursor(year) }} className="pointer-events-none absolute inset-y-0 z-10 w-[1.5px] -translate-x-1/2 bg-vermilion" />
          )}
        </div>
      </div>

      <p className="cell-k px-[1.125rem] pt-1 pb-3 text-[0.8125rem] leading-snug text-ink-2 md:self-center md:py-3">
        {active.length > 0 ? (
          active.map((p) => (
            <span key={p.id} className="block">
              <span className="font-semibold text-ink">{p.name[locale]}</span>{" "}
              <span className="year whitespace-nowrap text-ink-3">{years(p)}</span>
            </span>
          ))
        ) : (
          <span className="text-ink-3">{t("none")}</span>
        )}
      </p>
    </section>
  );
}
