import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const out = (name: string) => path.join(__dirname, `${name}.png`);
const phase = process.env.CAPTURE === "before" ? "before" : "after";
const lane = (page: Page, id: string) => page.locator(`[data-lane-id="${id}"]:visible`);
const pill = (page: Page, id: string, name: RegExp) => lane(page, id).locator("ol").first().getByRole("button", { name });
async function openBeside(page: Page, id: string) {
  const badge = lane(page, id).locator("button[aria-controls]");
  await badge.click();
  await expect(page.locator(`[id="${await badge.getAttribute("aria-controls")}"]`)).toBeVisible();
}

/** The whole page in one viewport, so the time dock rests at its place instead of floating mid-page. */
async function shootPage(page: Page, name: string) {
  for (let i = 0; i < 2; i++) {
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: page.viewportSize()!.width, height });
  }
  await page.screenshot({ path: out(name), animations: "disabled" });
}

/** Focuses a state's pill, so its politics card opens, and shoots the lane with the card. */
async function card(page: Page, url: string, id: string, state: RegExp, name: string) {
  await page.setViewportSize({ width: 1440, height: 1400 });
  await page.goto(url);
  await pill(page, id, state).focus();
  const tooltip = page.getByRole("tooltip");
  await expect(tooltip).toBeVisible();
  const box = (await lane(page, id).boundingBox())!;
  const tip = (await tooltip.boundingBox())!;
  await page.screenshot({ path: out(name), clip: { x: box.x, y: box.y, width: box.width, height: Math.max(box.height, tip.y + tip.height - box.y) + 16 }, animations: "disabled" });
}

test.describe("past-state cards", () => {
  test("Soviet Union, en", async ({ page }) => {
    await card(page, "/en?year=1995&lanes=russia", "russia", /^Soviet Union/, `card-soviet-union-en-${phase}`);
  });
  test("Kingdom of Italy, en", async ({ page }) => {
    await card(page, "/en?year=1950&lanes=italy", "italy", /^Kingdom of Italy/, `card-kingdom-of-italy-en-${phase}`);
  });
  test("Kingdom of Italy, fa", async ({ page }) => {
    await card(page, "/fa?year=1950&lanes=italy", "italy", /^پادشاهی ایتالیا/, `card-kingdom-of-italy-fa-${phase}`);
  });
});

test.describe("Italy", () => {
  test.skip(phase === "before", "cards only");

  for (const locale of ["en", "fa"] as const) {
    test(`with France, Germany and the UK, ${locale}`, async ({ page }) => {
      await page.goto(`/${locale}?year=1861&lanes=italy,france,germany,uk`);
      await expect(lane(page, "italy")).toBeVisible();
      await shootPage(page, `desktop-${locale}-italy-france-germany-uk-1861`);
    });

    test(`1816, parallel states open, ${locale}`, async ({ page }) => {
      await page.goto(`/${locale}?year=1816&lanes=italy,france`);
      await openBeside(page, "italy");
      await shootPage(page, `desktop-${locale}-italy-1816-parallel-open`);
    });
  }

  test("phone, fa, 1816 with the parallel states open", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const page = await context.newPage();
    await page.goto("/fa?year=1816&lanes=italy,france");
    await openBeside(page, "italy");
    await lane(page, "italy").screenshot({ path: out("phone-fa-italy-1816-lane"), animations: "disabled" });
    await shootPage(page, "phone-fa-italy-1816-parallel-open");
    await context.close();
  });
});
