import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** The map view, MA-1…MA-8. */
const map = (page: Page) => page.locator("[data-map]:visible");
const state = (page: Page, id: string) => map(page).locator(`[data-feature="${id}"]`);
const panel = (page: Page) => page.getByRole("tabpanel");

async function open(page: Page, url: string) {
  await page.goto(url);
  await expect(map(page).locator("[data-feature]").first()).toBeAttached();
}

/** The panel is closed until a state is chosen; the keyboard has a button for it. */
async function openPanel(page: Page) {
  await page.getByRole("button", { name: "About the map" }).or(page.getByRole("button", { name: "دربارهٔ نقشه" })).focus();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toBeVisible();
}

async function axe(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`);
}

/** A point of a state's own land on the screen, nearest the middle of its largest piece, with nothing drawn over it. */
async function spotOf(page: Page, id: string) {
  const spot = await state(page, id).evaluate((el: SVGPathElement) => {
    // A state's pieces are drawn largest first: the German Empire's is Germany, not its colonies.
    const piece = el.cloneNode() as SVGPathElement;
    piece.setAttribute("d", el.getAttribute("d")!.split(/(?=M)/)[0]);
    el.after(piece);
    const box = piece.getBBox();
    piece.remove();
    const screen = el.getScreenCTM()!;
    for (let r = 0; r <= Math.max(box.width, box.height) / 2; r += 0.25) {
      for (let a = 0; a < 32; a++) {
        const point = new DOMPoint(box.x + box.width / 2 + r * Math.cos((a * Math.PI) / 16), box.y + box.height / 2 + r * Math.sin((a * Math.PI) / 16));
        if (!el.isPointInFill(point)) continue;
        const { x, y } = point.matrixTransform(screen);
        if (document.elementFromPoint(x, y) === el) return { x, y };
      }
    }
    return null;
  });
  expect(spot, `no land of ${id} is in sight`).not.toBeNull();
  return spot!;
}

/** Clicks a state on its own land: the map's names make way for one another, so a state may have none in sight. */
async function clickState(page: Page, id: string, options: { modifiers?: "Shift"[] } = {}) {
  const { x, y } = await spotOf(page, id);
  await page.mouse.move(x, y);
  if (options.modifiers) await page.keyboard.down("Shift");
  await page.mouse.click(x, y);
  if (options.modifiers) await page.keyboard.up("Shift");
}

test.describe("map @both", () => {
  test("fills the window with nothing over it but the bar and the dock, until a state is chosen", async ({ page }) => {
    await open(page, "/en/map?year=1914&lanes=germany,france");
    const window_ = page.viewportSize()!;
    expect(await map(page).boundingBox()).toEqual({ x: 0, y: 0, ...window_ });
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBe(0);
    await expect(panel(page)).toHaveCount(0);
    await expect(map(page).locator("[data-pin]")).toHaveCount(0);
    await clickState(page, "german-empire");
    await expect(panel(page)).toContainText("Wilhelm II");
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
  });

  test("is an atlas of its own: every state is tinted, and a lane only draws its country's stronger", async ({ page }) => {
    await open(page, "/en/map?year=1914&lanes=germany");
    await expect(state(page, "german-empire")).toHaveAttribute("data-country", "germany");
    await expect(state(page, "german-empire")).not.toHaveAttribute("data-tint");
    for (const id of ["french-third-republic", "brazilian-republic", "portuguese-republic"]) {
      await expect(state(page, id)).toHaveAttribute("data-tint", "true");
      await expect(state(page, id)).not.toHaveAttribute("data-country");
    }
  });

  test("goes back to 500 BCE by era, by step and by typing, and the chart stays in its own years", async ({ page }) => {
    await open(page, "/en/map?year=1919&lanes=iran,uk");
    const field = page.getByRole("textbox", { name: "Year", exact: true });
    const era = (name: string) => page.getByRole("button", { name, exact: true });
    await era("Ancient").click();
    await expect(map(page)).toHaveAttribute("data-snapshot", "-500");
    await expect(era("Ancient")).toHaveAttribute("aria-pressed", "true");
    await expect(state(page, "achaemenid-empire")).toHaveAttribute("data-country", "iran");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("The world in 500 BCE");
    await expect(page).toHaveURL(/year=-500/);
    // Between two snapshots nothing changes, so a step goes from one to the next.
    await page.getByRole("button", { name: "Forward one step" }).click();
    await expect(map(page)).toHaveAttribute("data-snapshot", "-400");
    // The field shows BCE, so a bare number is BCE too.
    await field.fill("323");
    await field.press("Enter");
    await expect(map(page)).toHaveAttribute("data-snapshot", "-323");
    await field.fill("117 CE");
    await field.press("Enter");
    await expect(state(page, "roman-empire")).toHaveAttribute("data-tint", "true");
    // By keyboard: on a phone the name has no room at this scale.
    await openPanel(page);
    await expect(panel(page)).toContainText("Vologases III");
    expect(await axe(page)).toEqual([]);
    // An era opens on the year last seen in it.
    await era("Modern").click();
    await expect(map(page)).toHaveAttribute("data-snapshot", "1920");
    await era("Ancient").click();
    await expect(field).toHaveValue("117");
    await page.getByRole("list", { name: "View" }).getByRole("link", { name: "Infographic" }).click();
    await expect(page.getByRole("slider", { name: "Selected year" })).toHaveAttribute("aria-valuenow", "1789");
  });

  test("names who reigned over an old state, in the panel and in Meanwhile", async ({ page }) => {
    await open(page, "/en/map?year=-500&lanes=iran,uk");
    await openPanel(page);
    await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Achaemenid Empire");
    await expect(panel(page)).toContainText("Ruler in 500 BCE");
    await expect(panel(page)).toContainText("Darius the Great");
    await expect(panel(page)).toContainText("King of Kings · 522–486 BCE");
    await expect(panel(page)).not.toContainText("on record");
    await page.getByRole("tab", { name: "Meanwhile" }).click();
    await expect(panel(page).locator('[data-country="iran"]')).toContainText("Darius the Great");
    await expect(panel(page).locator('[data-country="uk"]')).toContainText("No ruler on record for this year");
    await expect(panel(page)).toContainText("For most countries, rulers are on record from 1789 on.");
    await open(page, "/fa/map?year=540&lanes=iran");
    await openPanel(page);
    await expect(panel(page)).toContainText("خسرو انوشیروان");
    await expect(panel(page)).toContainText("فرمانروا در ۵۴۰ م");
    await open(page, "/en/map?year=1700&lanes=china");
    await openPanel(page);
    await expect(panel(page)).toContainText("Kangxi Emperor");
    await expect(panel(page)).toContainText("Emperor of Qing · 1661–1722");
    await open(page, "/en/map?year=1700&lanes=japan");
    await openPanel(page);
    await expect(panel(page)).toContainText("Tokugawa Tsunayoshi");
    await expect(panel(page)).toContainText("Shōgun · 1680–1709");
  });

  test("a link to an old year opens on it, in Persian too, without a mismatch", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await open(page, "/fa/map?year=-500");
    await expect(page).toHaveTitle(/^جهان در ۵۰۰ پ\.م/);
    await expect(map(page)).toHaveAttribute("data-snapshot", "-500");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
    await openPanel(page);
    expect(await axe(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("the view switch keeps the comparison both ways, and so does the language", async ({ page }) => {
    await page.goto("/en?year=1914&lanes=uk,germany");
    await page.getByRole("list", { name: "View" }).getByRole("link", { name: "Map" }).click();
    await expect(page).toHaveURL(/\/en\/map\?.*year=1914/);
    await expect(page).toHaveURL(/lanes=uk(,|%2C)germany/);
    await expect(state(page, "german-empire")).toHaveAttribute("data-role", "core");
    await expect(page.getByRole("list", { name: "View" }).getByRole("link", { name: "Map" })).toHaveAttribute("aria-current", "page");
    await page.getByRole("link", { name: /فارسی/ }).click();
    await expect(page).toHaveURL(/\/fa\/map\?.*year=1914/);
    await page.getByRole("list", { name: "نما" }).getByRole("link", { name: "اینفوگرافیک" }).click();
    await expect(page).toHaveURL(/\/fa\?.*year=1914/);
    await expect(page.locator("[data-lane-id]:visible")).toHaveCount(2);
  });

  test("the bar is white over the chart and floats over the map, also after moving between them", async ({ page }) => {
    const bar = page.getByRole("banner");
    const onChart = async () => {
      await expect(page.getByRole("heading", { level: 1, name: "World history, side by side" })).toBeVisible();
      await expect(bar).toHaveCSS("background-color", "rgb(255, 255, 255)");
      const heading = (await page.getByRole("heading", { level: 1, name: "World history, side by side" }).boundingBox())!;
      const box = (await bar.boundingBox())!;
      expect(heading.y).toBeGreaterThanOrEqual(box.y + box.height);
    };
    const view = page.getByRole("list", { name: "View" });
    await open(page, "/en/map?year=1914&lanes=uk,germany");
    await expect(bar).toHaveCSS("position", "absolute");
    await view.getByRole("link", { name: "Infographic" }).click();
    await onChart();
    await view.getByRole("link", { name: "Map" }).click();
    await expect(bar).toHaveCSS("position", "absolute");
    expect((await map(page).boundingBox())!.y).toBe(0);
    await page.goBack();
    await onChart();
  });

  test("draws the snapshot nearest to the year, and says which", async ({ page }) => {
    await open(page, "/en/map?year=1919&lanes=iran,uk");
    await expect(map(page)).toHaveAttribute("data-snapshot", "1920");
    await openPanel(page);
    await page.getByRole("tab", { name: "Sources" }).click();
    await expect(panel(page)).toContainText("Borders of 1920");
    await page.getByRole("textbox", { name: "Year", exact: true }).fill("1871");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/year=1871/);
    await expect(map(page)).toHaveAttribute("data-snapshot", "1871");
  });

  test("names the year's ruler, not the snapshot's", async ({ page }) => {
    // The snapshot is 1942; Truman followed Roosevelt in 1945.
    await open(page, "/en/map?year=1945&lanes=us");
    await expect(map(page)).toHaveAttribute("data-snapshot", "1942");
    await openPanel(page);
    await expect(panel(page)).toContainText("Harry S. Truman");
  });

  test("the tabs move by arrow key and show the other lanes and the sources", async ({ page }) => {
    await open(page, "/en/map?year=1914&lanes=uk,germany");
    await openPanel(page);
    await page.getByRole("tab", { name: "Politics" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Meanwhile" })).toBeFocused();
    await expect(panel(page)).toContainText("George V");
    await expect(panel(page)).toContainText("Wilhelm II");
    await page.keyboard.press("End");
    await expect(panel(page)).toContainText("Cliopatria");
    await expect(panel(page).getByRole("link", { name: "CC BY 4.0" })).toHaveAttribute("href", /creativecommons\.org/);
  });

  test("events have the same numbers in the list and on the map", async ({ page }) => {
    await open(page, "/en/map?year=1919&lanes=uk,germany");
    await openPanel(page);
    await page.getByRole("tab", { name: "Events" }).click();
    const first = panel(page).getByRole("listitem").first().getByRole("button");
    await expect(first).toContainText("1");
    await first.click();
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await expect(map(page).locator(".map-pin-on text")).toHaveText("1");
  });

  test("every state is in the list, and choosing one opens it", async ({ page }) => {
    await open(page, "/en/map?year=1914&lanes=uk");
    await openPanel(page);
    await panel(page).getByText(/^All \d+ states/).click();
    const count = await map(page).locator("[data-feature]").count();
    await expect(panel(page).getByRole("listitem")).toHaveCount(count);
    await panel(page).getByRole("button", { name: "Austria-Hungary" }).click();
    await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Austria-Hungary");
    await panel(page).getByRole("button", { name: "Add Austria as a lane" }).click();
    await expect(page).toHaveURL(/austria/);
    await expect(state(page, "austria-hungary")).toHaveAttribute("data-role", "core");
  });

  test("land a lane ruled overseas is hatched, and disputed land is nobody's", async ({ page }) => {
    await open(page, "/en/map?year=1914&lanes=uk");
    await expect(state(page, "british-raj")).toHaveAttribute("data-role", "dependency");
    await open(page, "/en/map?year=2024&lanes=russia,iran");
    await expect(map(page).locator('[data-role="disputed"]')).toHaveCount(1);
    await expect(map(page).locator('[data-role="disputed"]')).not.toHaveAttribute("data-country", /./);
  });

  test("today's borders are drawn on request", async ({ page }) => {
    await open(page, "/en/map?year=1914&lanes=turkey");
    await openPanel(page);
    await page.getByRole("tab", { name: "Sources" }).click();
    await page.getByLabel("Today's borders").check();
    await expect(map(page).locator(".map-today path")).toHaveCount(1);
  });

  test("a year with no state of its own keeps the panel on the country", async ({ page }) => {
    await open(page, "/en/map?year=1942&lanes=austria");
    await openPanel(page);
    await expect(panel(page)).not.toBeEmpty();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Austria in 1942");
  });

  for (const locale of ["en", "fa"] as const)
    test(`${locale}: fits the window, hydrates cleanly and passes axe in every tab`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      await open(page, `/${locale}/map?year=1919&lanes=iran,uk,russia,turkey`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
      expect(await axe(page)).toEqual([]);
      await openPanel(page);
      for (const tab of await page.getByRole("tab").all()) {
        await tab.click();
        expect(await axe(page)).toEqual([]);
      }
      expect(errors).toEqual([]);
    });
});

test.describe("map with a mouse and keyboard", () => {
  test("hover names the state and its ruler; click opens it; Shift + click adds its lane", async ({ page }) => {
    await open(page, "/en/map?year=1914&lanes=germany");
    const france = await spotOf(page, "french-third-republic");
    await page.mouse.move(france.x, france.y);
    await expect(page.locator("[data-map-tooltip]")).toContainText("Raymond Poincaré");
    await clickState(page, "french-third-republic");
    await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Third Republic");
    const matrix = () => map(page).locator("svg[data-map-surface] > g").first().getAttribute("transform");
    const before = await matrix();
    await clickState(page, "french-third-republic", { modifiers: ["Shift"] });
    await expect(page).toHaveURL(/germany(,|%2C)france/);
    await expect(state(page, "french-third-republic")).toHaveAttribute("data-country", "france");
    // The lanes do not move the map.
    expect(await matrix()).toBe(before);
  });

  test("a drag pans and selects nothing; the keyboard pans and zooms", async ({ page }) => {
    await open(page, "/en/map?year=1914&lanes=germany");
    const matrix = () => map(page).locator("svg[data-map-surface] > g").first().getAttribute("transform");
    const before = await matrix();
    const box = (await map(page).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 80, box.y + box.height / 2 - 40, { steps: 5 });
    await page.mouse.up();
    const panned = await matrix();
    expect(panned).not.toBe(before);
    await expect(panel(page)).toHaveCount(0);
    await map(page).focus();
    await page.keyboard.press("ArrowRight");
    expect(await matrix()).not.toBe(panned);
    await page.keyboard.press("0");
    await expect.poll(matrix).toBe(before);
  });
});
