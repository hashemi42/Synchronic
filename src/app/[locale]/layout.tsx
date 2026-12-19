import type { Metadata } from "next";
import { Libre_Caslon_Display, Libre_Caslon_Text, Libre_Franklin, Markazi_Text, Vazirmatn } from "next/font/google";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import { TopBar } from "@/components/top-bar";
import { directions, routing } from "@/i18n/routing";
import "./globals.css";

/*
 * Five families, kept lean (NF-1: 800 KB in all, LCP under 2.5 s). Only the faces the plate uses are
 * loaded, and only the Latin display and interface faces are preloaded: a browser fetches the
 * others when text needs them, so English pages never download the Persian faces and Persian pages
 * only fetch the Latin ones they show (the wordmark, "EN").
 */
const caslonDisplay = Libre_Caslon_Display({ variable: "--font-caslon-display", weight: "400", subsets: ["latin"], display: "swap" });
const caslonText = Libre_Caslon_Text({
  variable: "--font-caslon-text",
  weight: ["400", "700"],
  style: ["normal", "italic"],
  subsets: ["latin"],
  display: "swap",
  preload: false,
});
const franklin = Libre_Franklin({ variable: "--font-franklin", subsets: ["latin"], display: "swap" });
const markazi = Markazi_Text({ variable: "--font-markazi", subsets: ["arabic"], display: "swap", preload: false });
const vazirmatn = Vazirmatn({ variable: "--font-vazirmatn", subsets: ["arabic"], display: "swap", preload: false });

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return {
    // Absolute URLs for link previews (NF-6). SITE_URL wins; Vercel sets the other two.
    metadataBase: new URL(
      process.env.SITE_URL ??
        (process.env.VERCEL_PROJECT_PRODUCTION_URL
          ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
          : process.env.VERCEL_URL
            ? `https://${process.env.VERCEL_URL}`
            : "http://localhost:3000"),
    ),
    title: t("title"),
    description: t("description"),
    icons: {
      icon: [
        { url: "/icon.svg", type: "image/svg+xml" },
        { url: "/favicon.ico", sizes: "32x32" },
      ],
      apple: "/apple-touch-icon.png",
    },
  };
}

export default async function RootLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const t = await getTranslations("shell");

  return (
    <html
      lang={locale}
      dir={directions[locale]}
      className={`${caslonDisplay.variable} ${caslonText.variable} ${franklin.variable} ${markazi.variable} ${vazirmatn.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col font-sans text-ink">
        <a
          href={`#timeline-${locale}`}
          className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:rounded-[2px] focus:bg-ink focus:px-4 focus:py-2 focus:text-paper-2"
        >
          {t("skipToTimeline")}
        </a>
        <NextIntlClientProvider>
          <TopBar />
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
