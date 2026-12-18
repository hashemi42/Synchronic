import fs from "node:fs";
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

/** Waits for the web fonts, so a shot never catches the fallback face. */
async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
}

/** The whole page in one viewport, so the time dock rests at its place instead of floating mid-page. */
async function shootPage(page: Page, name: string) {
  for (let i = 0; i < 2; i++) {
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: page.viewportSize()!.width, height });
  }
  await settle(page);
  await page.screenshot({ path: out(name), animations: "disabled" });
}

const SCENE_1 = "/en?year=1919&lanes=iran,russia,uk,turkey&anchor=ahmad-shah-qajar";
const SCENE_2 = "/fa?year=1816&lanes=italy,france";

test.describe("scene 1: English, 1919, anchored to Ahmad Shah Qajar", () => {
  test("Russian Empire card open, 1440 × 900 and full page", async ({ page }) => {
    await page.goto(SCENE_1);
    await expect(lane(page, "turkey")).toBeVisible();
    await settle(page);
    await pill(page, "russia", /^Russian Empire/).focus();
    await expect(page.getByRole("tooltip")).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(page);
    await page.screenshot({ path: out(`scene-1-en-1919-${phase}`), animations: "disabled" });
    await shootPage(page, `scene-1-en-1919-full-${phase}`);
  });
});

test.describe("scene 2: Persian, 1816 (۱۱۹۵), Italy and France", () => {
  test("parallel states open, 1440 × 900 and full page", async ({ page }) => {
    await page.goto(SCENE_2);
    await expect(lane(page, "france")).toBeVisible();
    await openBeside(page, "italy");
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(page);
    await page.screenshot({ path: out(`scene-2-fa-1816-${phase}`), animations: "disabled" });
    await shootPage(page, `scene-2-fa-1816-full-${phase}`);
  });

  test("phone, 375 px, full page", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const page = await context.newPage();
    await page.goto(`http://localhost:${process.env.PORT ?? 3278}${SCENE_2}`);
    await expect(lane(page, "france")).toBeVisible();
    await openBeside(page, "italy");
    await shootPage(page, `scene-2-fa-1816-phone-${phase}`);
    await context.close();
  });
});

test.describe("mockup against the app", () => {
  test.skip(phase === "before", "after only");

  test("scene 1, mockup above and app below", async ({ page }) => {
    // Runs after the scene 1 shot in the same worker or another; wait for the file.
    const app = out(`scene-1-en-1919-${phase}`);
    await expect.poll(() => fs.existsSync(app), { timeout: 60_000 }).toBe(true);
    const img = (file: string) => `data:image/png;base64,${fs.readFileSync(file).toString("base64")}`;
    await page.setViewportSize({ width: 1440, height: 1860 });
    await page.setContent(`<!doctype html><html><body style="margin:0;background:#2a1f18;font:600 14px/1 system-ui;color:#f7f2e8">
      <div style="padding:8px 12px">Mockup · a-1.png</div><img style="display:block" src="${img(out("scene-1-mockup"))}">
      <div style="padding:8px 12px">App · stage A1</div><img style="display:block" src="${img(app)}">
    </body></html>`);
    await page.screenshot({ path: out("scene-1-mockup-vs-app"), fullPage: true });
  });
});
