import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * axe checks against WCAG 2.2 A and AA (PRD §9, goal 5) in each state a
 * reader reaches: the default view, an anchored comparison, the Add-country
 * dialog and the politics card (a long one too), in English and Persian, on desktop and phone.
 */
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Opens the notes on the states beside a lane (stage A2), and waits until they show. */
async function openNotes(page: Page, id: string) {
  const button = page.locator(`[data-lane-id="${id}"]:visible`).getByRole("button", { name: /^(Notes on th|یادداشت دربارهٔ)/ });
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(`[id="${await button.getAttribute("aria-controls")}"]`)).toBeVisible();
}

async function audit(page: Page) {
  // The time dock floats over whatever is behind it until the end of the page, where it rests below
  // the lanes. axe counts a button under the floating dock as obscured, and which ones those are depends
  // on layout, so audit at rest; that the dock never covers focus is tested in flows.spec.ts.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  // Report each violation with the elements it found, so a failure says what to fix.
  const summary = violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.slice(0, 5).map((n) => `${n.target.join(" ")} — ${n.failureSummary?.split("\n")[1]?.trim() ?? ""}`),
  }));
  expect(summary).toEqual([]);
}

for (const locale of ["en", "fa"] as const) {
  test.describe(`${locale} @both`, () => {
    test("default view", async ({ page }) => {
      await page.goto(`/${locale}`);
      await expect(page.locator("[data-lane-id]:visible")).toHaveCount(4);
      await audit(page);
    });

    test("anchored and zoomed comparison, whole reign", async ({ page }) => {
      await page.goto(`/${locale}?year=1919&lanes=iran,uk,russia,germany&anchor=ahmad-shah-qajar&from=1905&to=1930`);
      await expect(page.locator("[data-lane-id]:visible")).toHaveCount(4);
      await page.locator("label:visible").filter({ has: page.locator('input[value="reign"]') }).first().click();
      await audit(page);
    });

    test("Add-country dialog", async ({ page }) => {
      await page.goto(`/${locale}?year=1919&lanes=iran`);
      await page.locator("main button[aria-haspopup=dialog]:not([data-pill]):visible").click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await audit(page);
    });

    test("Add-country dialog opened from the top bar", async ({ page }) => {
      await page.goto(`/${locale}?year=1919&lanes=iran`);
      await page.locator("header button[aria-haspopup=dialog]:visible").click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await audit(page);
    });

    test("alternative governments, their notes opened", async ({ page }) => {
      await page.goto(`/${locale}?year=1920&lanes=china`);
      await openNotes(page, "china");
      await audit(page);
    });

    test("streams, and a stream's card", async ({ page }) => {
      // Rivals hatched, parallel states, a joiner and names printed beside short streams.
      await page.goto(`/${locale}?year=1921&lanes=turkey,china,germany,italy`);
      await expect(page.locator("[data-streams]:visible")).toHaveCount(4);
      await audit(page);
      await page.goto(`/${locale}?year=1816&lanes=italy,france&from=1789&to=1860`);
      await page
        .locator('[data-lane-id="italy"]:visible [data-streams]')
        .getByRole("button", { name: locale === "en" ? /^Papal States/ : /^ایالات پاپی/ })
        .first()
        .click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await audit(page);
    });

    test("zoomed, with the era strip and detail track", async ({ page }) => {
      await page.goto(`/${locale}?year=1919&lanes=iran,uk&from=1900&to=1950`);
      await expect(page.locator("[data-era-strip]:visible")).toBeVisible();
      await expect(page.locator("[data-detail-track]:visible")).toBeVisible();
      await audit(page);
    });

    test("no documented flag, term notes and exact dates", async ({ page }) => {
      await page.goto(`/${locale}?year=1800&lanes=india,us`);
      await openNotes(page, "india");
      await audit(page);
      await page.goto(`/${locale}?year=1815&lanes=france,iran`);
      await openNotes(page, "france");
      await audit(page);
      // The card of a state without a documented flag.
      await page.goto(`/${locale}?year=1850&lanes=iran,us`);
      await page.locator('[data-lane-id="iran"]:visible ol').first().getByRole("button").first().click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await audit(page);
    });

    test("Italy: three parallel states, a rival and a past state's card", async ({ page }) => {
      const open = async (year: number) => {
        await page.goto(`/${locale}?year=${year}&lanes=italy,france`);
        await openNotes(page, "italy");
      };
      await open(1816);
      await audit(page);
      await open(1944);
      await audit(page);
      await page.goto(`/${locale}?year=1950&lanes=italy`);
      await page
        .locator('[data-lane-id="italy"]:visible ol')
        .first()
        .getByRole("button", { name: locale === "en" ? /^Kingdom of Italy/ : /^پادشاهی ایتالیا/ })
        .click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await audit(page);
    });

    test("a long politics card, its lists scrolling", async ({ page }) => {
      await page.goto(`/${locale}?year=1930&lanes=iran,russia,uk,turkey`);
      await page
        .locator('[data-lane-id="turkey"]:visible ol')
        .first()
        .getByRole("button", { name: locale === "en" ? /^Ottoman Empire/ : /^امپراتوری عثمانی/ })
        .click();
      const lists = page.getByRole("dialog").locator("[data-card-lists]");
      await expect(lists).toBeVisible();
      expect(await lists.evaluate((r) => r.scrollHeight > r.clientHeight)).toBe(true);
      await audit(page);
    });

    test("politics card", async ({ page }) => {
      await page.goto(`/${locale}?year=1941&lanes=germany,france&from=1925&to=1955`);
      // Nazi Germany: its flag is withheld, so this also checks the placeholder (PO-4).
      await page
        .locator('[data-lane-id="germany"]:visible ol')
        .first()
        .getByRole("button", { name: locale === "en" ? /^Nazi Germany/ : /^آلمان نازی/ })
        .click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await audit(page);
    });
  });
}
