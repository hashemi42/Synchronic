import { getTranslations } from "next-intl/server";
import { LanguageSwitch } from "@/components/language-switch";
import { GithubLink, SearchTrigger, ViewSwitch } from "@/components/top-bar-actions";
import { Link } from "@/i18n/navigation";

/** SH-1: wordmark, view switch, search, language switch and the GitHub link, over an engraved rule. */
export async function TopBar() {
  const t = await getTranslations("shell");

  return (
    <header className="border-b border-rule">
      <nav
        aria-label={t("primaryNav")}
        className="mx-auto flex min-h-16 max-w-[110rem] items-center justify-between gap-x-4 px-3.5 py-2 sm:min-h-[3.625rem] sm:px-6 lg:px-10"
      >
        <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-7">
          {/* The wordmark is Latin in both languages, so it keeps Caslon in Persian too. */}
          <Link href="/" lang="en" className="flex items-baseline gap-2 font-display text-[1.375rem] leading-none tracking-[-0.01em] text-ink sm:text-[1.5625rem]">
            Synchronic
            <span aria-hidden="true" className="inline-block size-[7px] -translate-y-0.5 rounded-full bg-vermilion" />
          </Link>
          <ViewSwitch />
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          <SearchTrigger />
          <LanguageSwitch legend={t("language")} />
          <GithubLink />
        </div>
      </nav>
    </header>
  );
}
