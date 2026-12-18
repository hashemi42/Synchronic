"use client";

import { useLocale } from "next-intl";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { DEFAULTS, toSearch, useTimelineState } from "@/lib/url-state";

const labels = { en: "EN", fa: "فا" } as const;
const names = { en: "English", fa: "فارسی" } as const;

/** Switching language keeps the comparison: year, lanes and anchor travel in the query. */
export function LanguageSwitch({ legend }: { legend: string }) {
  const locale = useLocale();
  const state = useTimelineState();
  const href = state === DEFAULTS ? "/" : `/?${toSearch(state)}`;

  return (
    <ul aria-label={legend} className="flex items-stretch overflow-hidden rounded-[2px] border border-ink">
      {routing.locales.map((l) => (
        <li key={l}>
          <Link
            href={href}
            locale={l}
            lang={l}
            aria-current={l === locale ? "true" : undefined}
            // The Persian label is set a size up: Arabic script at 13 px reads smaller than Latin.
            className={`flex h-[2.125rem] min-w-9 items-center justify-center px-2.5 font-medium sm:min-w-10 ${l === "fa" ? "text-[0.9375rem]" : "text-[0.8125rem]"} ${
              l === locale ? "bg-ink text-paper-2" : "text-ink hover:bg-paper-3"
            }`}
          >
            {labels[l]}
            {/* The visible code stays part of the name (WCAG 2.5.3, label in name). */}
            <span className="sr-only">, {names[l]}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
