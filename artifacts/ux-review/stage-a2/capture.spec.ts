import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const out = (name: string) => path.join(__dirname, `${name}.png`);
const phase = process.env.CAPTURE === "before" ? "before" : "after";
const PORT = process.env.PORT ?? 3279;
const lane = (page: Page, id: string) => page.locator(`[data-lane-id="${id}"]:visible`);
const pill = (page: Page, id: string, name: RegExp) => lane(page, id).locator("ol").first().getByRole("button", { name });

/** Stage A1 kept a lane's parallel states behind a "+N" button; A2 lists them on the plate. */
async function openBeside(page: Page, id: string) {
  if (phase === "after") return;
  const badge = lane(page, id).locator("button[aria-controls]").first();
  await badge.click();
  await expect(page.locator(`[id="${await badge.getAttribute("aria-controls")}"]`)).toBeVisible();
}

/** Waits for the web fonts and the flags, so a shot never catches the fallback face or an empty mount. */
async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  // Lazy flags below the fold never start loading, so each gets a moment and no more.
  await page.evaluate(() =>
    Promise.all(
      [...document.images].map((img) =>
        img.complete ? null : Promise.race([img.decode().catch(() => null), new Promise((done) => setTimeout(done, 1500))]),
      ),
    ),
  );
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
  test("Russian Empire card open at 1440 × 900; the whole page without it", async ({ page }) => {
    await page.goto(SCENE_1);
    await expect(lane(page, "turkey")).toBeVisible();
    await settle(page);
    await pill(page, "russia", /^Russian Empire/).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(page);
    await page.screenshot({ path: out(`scene-1-en-1919-${phase}`), animations: "disabled" });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await shootPage(page, `scene-1-en-1919-full-${phase}`);
  });

  test("1921: the Ankara Government beside the Ottoman Empire, joined to the band it becomes", async ({ page }) => {
    await page.goto("/en?year=1921&lanes=iran,russia,uk,turkey&anchor=ahmad-shah-qajar");
    await expect(lane(page, "turkey")).toBeVisible();
    await openBeside(page, "turkey");
    await shootPage(page, `scene-1-en-1921-ankara-${phase}`);
  });
});

test.describe("scene 2: Persian, 1816 (۱۱۹۵), Italy and France", () => {
  test("1440 × 900 and the whole page", async ({ page }) => {
    await page.goto(SCENE_2);
    await expect(lane(page, "france")).toBeVisible();
    await openBeside(page, "italy");
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(page);
    await page.screenshot({ path: out(`scene-2-fa-1816-${phase}`), animations: "disabled" });
    await shootPage(page, `scene-2-fa-1816-full-${phase}`);
  });

  test("phone, 375 px, the whole page", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const page = await context.newPage();
    await page.goto(`http://localhost:${PORT}${SCENE_2}`);
    await expect(lane(page, "france")).toBeVisible();
    await openBeside(page, "italy");
    await shootPage(page, `scene-2-fa-1816-phone-${phase}`);
    await context.close();
  });
});

test.describe("mockup against the app", () => {
  test.skip(phase === "before", "after only");

  const img = (file: string) => `data:image/png;base64,${fs.readFileSync(file).toString("base64")}`;
  const label = (text: string) => `<div style="padding:8px 12px">${text}</div>`;
  const page0 = (body: string) =>
    `<!doctype html><html><body style="margin:0;background:#2a1f18;font:600 14px/1 system-ui;color:#f7f2e8">${body}</body></html>`;

  test("scene 2, mockup above and app below", async ({ page }) => {
    // Runs after the scene 2 shot in the same worker or another; wait for the file.
    const app = out(`scene-2-fa-1816-${phase}`);
    await expect.poll(() => fs.existsSync(app), { timeout: 90_000 }).toBe(true);
    await page.setViewportSize({ width: 1440, height: 1860 });
    await page.setContent(
      page0(`${label("Mockup · a-2.png")}<img style="display:block" src="${img(out("scene-2-mockup"))}">
        ${label("App · stage A2")}<img style="display:block" src="${img(app)}">`),
    );
    await page.screenshot({ path: out("scene-2-mockup-vs-app"), fullPage: true });
  });

  test("scene 2 on a phone, mockup beside the app", async ({ page }) => {
    const app = out(`scene-2-fa-1816-phone-${phase}`);
    await expect.poll(() => fs.existsSync(app), { timeout: 90_000 }).toBe(true);
    await page.setViewportSize({ width: 1540, height: 900 });
    const cell = (title: string, file: string) =>
      `<div style="width:750px">${label(title)}<img style="display:block;width:750px" src="${img(file)}"></div>`;
    await page.setContent(
      page0(`<div style="display:flex;gap:20px;align-items:flex-start;padding:0 10px 10px">
        ${cell("Mockup · a-2-phone.png", out("scene-2-phone-mockup"))}${cell("App · stage A2", app)}</div>`),
    );
    await page.screenshot({ path: out("scene-2-phone-mockup-vs-app"), fullPage: true });
  });
});
