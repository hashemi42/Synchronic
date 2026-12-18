import { useId } from "react";
import { useTranslations } from "next-intl";

/**
 * The key at the foot of the plate (stage A2): what the bands, streams and reigns mean, drawn in the
 * first lane's ink as the plate prints them. Stage A3 adds the world wars' wash.
 */
export function PlateKey({ country }: { country: string }) {
  const t = useTranslations("key");
  const headingId = useId();
  const items = [
    { key: "now", swatch: <span className="h-3.5 w-[30px] border-y border-lane bg-lane" /> },
    { key: "other", swatch: <span className="h-3.5 w-[30px] border-y border-lane bg-lane-wash" /> },
    { key: "parallel", swatch: <span className="h-[9px] w-[30px] rounded-r-[4.5px] bg-lane" /> },
    { key: "rival", swatch: <span className="stream-rival h-[9px] w-[30px] rounded-r-[4.5px]" /> },
    {
      key: "reigns",
      // The rulers' row: neighbouring reigns in two greys, the year's in vermilion.
      swatch: (
        <span className="flex h-[9px] w-[42px]">
          <span className="w-[13px] bg-paper-3" />
          <span className="w-[10px] bg-rule-2" />
          <span className="w-[9px] bg-vermilion" />
          <span className="w-[10px] bg-paper-3" />
        </span>
      ),
    },
  ] as const;

  return (
    <section aria-labelledby={headingId} data-plate-key data-country={country} className="plate-row">
      <div className="cell-m px-[1.125rem] pt-3 lg:pe-0 lg:pt-3.5 lg:pb-3.5">
        <h3 id={headingId} className="type-display text-[1.3125rem] leading-[1.05] fa:text-[1.4375rem]">
          <span aria-hidden="true">{t("title")}</span>
          <span className="sr-only">{t("label")}</span>
        </h3>
      </div>
      <ul className="cell-key flex flex-wrap items-center gap-x-7 gap-y-2 px-[1.125rem] pt-2 pb-3.5 text-xs text-ink-2 lg:pt-4 fa:text-[0.8125rem]">
        {items.map((item) => (
          <li key={item.key} className="flex items-center gap-2">
            <span aria-hidden="true" dir="ltr" className="flex shrink-0">
              {item.swatch}
            </span>
            {t(item.key)}
          </li>
        ))}
      </ul>
    </section>
  );
}
