import { expect, test, type Locator, type Page } from "@playwright/test";

// Next.js keeps the previous page in the DOM, hidden (React <Activity>), so
// every locator here looks at visible elements only.

/** Lane ids in the order they are on screen. */
const laneOrder = (page: Page) =>
  page.locator("[data-lane-id]:visible").evaluateAll((els) => els.map((el) => el.getAttribute("data-lane-id")));
const lane = (page: Page, id: string) => page.locator(`[data-lane-id="${id}"]:visible`);
/** Stage A2: the states beside a lane, one line each in its right column, and the button that opens their notes. */
const besideLines = (page: Page, id: string) => lane(page, id).locator("[data-beside]");
const besideHeading = (page: Page, id: string) => lane(page, id).locator("dl").last().getByRole("term").last();
const notesButton = (page: Page, id: string) => lane(page, id).getByRole("button", { name: /^(Notes on th(is|ese) states?|یادداشت دربارهٔ)/ });
const openNotes = async (page: Page, id: string) => {
  const button = notesButton(page, id);
  await button.click();
  const panel = page.locator(`[id="${await button.getAttribute("aria-controls")}"]`);
  await expect(panel).toBeVisible();
  return panel;
};

test.describe("shareable URL (SH-2)", () => {
  test("restores year, lanes and anchor, with the anchor lane first", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=uk,russia,iran&anchor=ahmad-shah-qajar");
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("1919");
    await expect.poll(() => laneOrder(page)).toEqual(["iran", "uk", "russia"]);
    await expect(page.getByText("Anchored to Ahmad Shah Qajar")).toBeVisible();
    await expect(lane(page, "uk")).toContainText("George V");
    await expect(lane(page, "uk")).toContainText("David Lloyd George");
    await expect(lane(page, "russia")).toContainText("Vladimir Lenin");
  });

  test("redirects / to /en with the default lanes", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/en$/);
    await expect.poll(() => laneOrder(page)).toEqual(["iran", "uk", "russia", "turkey"]);
  });
});

test.describe("time dock", () => {
  test("typing a year updates every lane and the URL", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=uk,germany");
    const field = page.getByRole("textbox", { name: "Year" });
    await field.fill("1941");
    await field.press("Enter");
    await expect(lane(page, "uk")).toContainText("George VI");
    await expect(lane(page, "germany")).toContainText("Adolf Hitler");
    await expect(page).toHaveURL(/year=1941/);
  });

  test("the slider moves by keyboard and announces all three calendars", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=iran");
    const slider = page.getByRole("slider", { name: "Selected year" });
    await slider.focus();
    await slider.press("ArrowRight");
    await expect(slider).toHaveAttribute("aria-valuenow", "1920");
    await slider.press("Shift+ArrowLeft");
    await expect(slider).toHaveAttribute("aria-valuenow", "1910");
    await expect(slider).toHaveAttribute("aria-valuetext", /1910 Common Era, 1288–89 Solar Hijri, 1327–28 Lunar Hijri/);
    await slider.press("End");
    await expect(slider).toHaveAttribute("aria-valuenow", "2026");
  });

  test("the reign step jumps to the next change of ruler", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=iran");
    await page.getByText("Reign", { exact: true }).click();
    await page.getByRole("button", { name: "Forward one step" }).click();
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("1925");
  });
});

test.describe("anchor (IN-4, TD-6)", () => {
  test("selecting a ruler anchors the comparison to their reign", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=iran,uk");
    await page.getByRole("button", { name: "George V, 1910–1936" }).click();
    await expect(page.getByText("Anchored to George V")).toBeVisible();
    await expect(page).toHaveURL(/anchor=george-v/);
    await expect.poll(() => laneOrder(page)).toEqual(["uk", "iran"]);

    await page.getByText("Whole reign").click();
    await expect(lane(page, "iran")).toContainText("Ahmad Shah Qajar");
    await expect(lane(page, "iran")).toContainText("Mohammad Ali Shah Qajar");

    await page.getByRole("button", { name: "Remove anchor" }).click();
    await expect(page).not.toHaveURL(/anchor=/);
  });
});

test.describe("small targets (WCAG 2.5.8)", () => {
  test("a reign too short to click can be anchored from the right column", async ({ page }) => {
    await page.goto("/en?year=1983&lanes=uk,russia");
    // Andropov's two years are a few pixels wide at full zoom, so not a button on the lane.
    await expect(lane(page, "russia").getByRole("button", { name: /^Yuri Andropov,/ })).toHaveCount(0);
    await lane(page, "russia").getByRole("button", { name: "Yuri Andropov", exact: true }).click();
    await expect(page.getByText("Anchored to Yuri Andropov")).toBeVisible();
    // Zoomed in, the same reign is wide enough to be a button again.
    await page.getByRole("button", { name: "Fit reign" }).click();
    await expect(lane(page, "russia").getByRole("button", { name: /^Yuri Andropov,/ })).toHaveCount(1);
  });
});

test.describe("add a country (AC-1 … AC-4)", () => {
  test("search, add with Enter, close with Escape", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=iran");
    const trigger = page.getByRole("button", { name: "Add country" });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Add a country" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("option", { name: /Turkey/ })).toContainText("Ottoman Empire · Sultan Mehmed VI");

    const search = dialog.getByRole("combobox");
    await search.fill("ژاپن");
    await search.press("Enter");
    await expect(dialog.getByText("2 of 10 lanes")).toBeVisible();
    await search.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();

    // Japan's data is fetched on demand.
    await expect(lane(page, "japan")).toContainText("Emperor Taishō");
    await expect(page).toHaveURL(/lanes=iran,japan/);
  });

  test("a preset replaces the lanes", async ({ page }) => {
    await page.goto("/en?year=1905&lanes=iran");
    await page.getByRole("button", { name: "Add country" }).click();
    await page.getByRole("button", { name: /Great powers, 1900s/ }).click();
    await expect.poll(() => laneOrder(page)).toEqual(["uk", "france", "germany", "russia", "italy", "japan", "us"]);
  });
});

test.describe("politics card (PO-1)", () => {
  test("a press opens it as a dialog; Escape and its close button return focus to the band", async ({ page }) => {
    await page.goto("/en?year=1920&lanes=france");
    const pill = lane(page, "france").getByRole("button", { name: /^Third Republic/ });
    // Focus alone opens nothing: the band says how many held each office, and that it opens a dialog.
    await pill.focus();
    await expect(pill).toHaveAttribute("aria-haspopup", "dialog");
    await expect(pill).toHaveAttribute("aria-expanded", "false");
    await expect(pill).toHaveAccessibleDescription(/^Heads of state: \d+ people; Heads of government: \d+ people/);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await pill.press("Enter");
    const card = page.getByRole("dialog", { name: "Third Republic" });
    await expect(card).toBeFocused();
    await expect(pill).toHaveAttribute("aria-expanded", "true");
    await expect(card).toContainText("Head of state in 1920");
    await expect(card).toContainText("Alexandre Millerand");
    await expect(card).toContainText("Head of government in 1920");
    await expect(card).toContainText("Parliamentary republic");
    await page.keyboard.press("Escape");
    await expect(card).toBeHidden();
    await expect(pill).toBeFocused();

    await pill.press("Enter");
    await card.getByRole("button", { name: "Close" }).click();
    await expect(card).toBeHidden();
    await expect(pill).toBeFocused();

    // Non-modal: Tab can leave it, and it closes behind.
    await pill.press("Enter");
    await expect(card).toBeFocused();
    for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
    await expect(card).toBeHidden();
  });

  test("a mouse hovering a band previews its card", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "no hover on a phone");
    await page.goto("/en?year=1920&lanes=france");
    const pill = lane(page, "france").getByRole("button", { name: /^Third Republic/ });
    await pill.hover();
    await expect(page.getByRole("dialog", { name: "Third Republic" })).toBeVisible();
    await page.mouse.move(5, 5);
    await expect(page.getByRole("dialog")).toBeHidden();
  });
});

test.describe("zoom (IN-10)", () => {
  test("fit the reign, then show all", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=iran&anchor=ahmad-shah-qajar");
    await page.getByRole("button", { name: "Fit reign" }).click();
    await expect(page).toHaveURL(/from=\d+&to=\d+/);
    await page.getByRole("button", { name: "Show all" }).click();
    await expect(page).not.toHaveURL(/from=/);
    await expect(page.getByRole("button", { name: "Zoom in" })).toBeFocused();
  });

  test("a year outside the window moves the window", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=iran&from=1910&to=1930");
    const field = page.getByRole("textbox", { name: "Year" });
    await field.fill("1980");
    await field.press("Enter");
    await expect(page).toHaveURL(/from=1970&to=1990/);
  });
});

test.describe("reorder lanes (IN-9)", () => {
  test("arrow keys move a lane and keep focus on its grip", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=iran,uk,russia");
    const grip = page.getByRole("button", { name: "Move Russia, lane 3 of 3" });
    await grip.focus();
    await grip.press("ArrowUp");
    await expect.poll(() => laneOrder(page)).toEqual(["iran", "russia", "uk"]);
    await expect(page.getByRole("button", { name: "Move Russia, lane 2 of 3" })).toBeFocused();
    await expect(page).toHaveURL(/lanes=iran,russia,uk/);
  });

  test("the anchored lane cannot be passed", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=uk,iran&anchor=george-v");
    await page.getByRole("button", { name: /^Move Iran/ }).press("ArrowUp");
    await expect.poll(() => laneOrder(page)).toEqual(["uk", "iran"]);
  });
});

test.describe("Persian (§8)", () => {
  test("right to left, Persian digits, and the comparison survives a language switch", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=iran,uk&anchor=ahmad-shah-qajar");
    await page.getByRole("link", { name: "فارسی" }).click();
    await expect(page).toHaveURL(/\/fa\?year=1919&lanes=iran,uk&anchor=ahmad-shah-qajar/);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "fa");
    await expect(page.getByRole("textbox", { name: "سال هجری خورشیدی" })).toHaveValue("۱۲۹۸");
    await expect(lane(page, "iran")).toContainText("احمدشاه قاجار");
  });

  test("labels point at the visible page, not the hidden previous one", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=iran");
    await page.getByRole("link", { name: "فارسی" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "fa");
    // The lane is named by its own Persian heading.
    await expect(page.getByRole("region", { name: /^ایران/ })).toBeVisible();
    const ids = await page.locator("[id]").evaluateAll((els) => els.map((el) => el.id));
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });
});

test.describe("Persian leads with Solar Hijri (L-4) @both", () => {
  const field = (page: Page) => page.getByRole("textbox", { name: "سال هجری خورشیدی" });

  test("shows the Solar Hijri year first and the Gregorian year beside it", async ({ page }) => {
    await page.goto("/fa?year=1919&lanes=iran");
    await expect(field(page)).toHaveValue("۱۲۹۸");
    const dock = page.getByRole("region", { name: "کنترل‌های زمان" });
    await expect(dock).toContainText("ه‍.ش");
    await expect(dock).toContainText("۱۹۱۹ م");
    await expect(dock).toContainText("ه‍.ق");
    // English keeps Gregorian first.
    await page.goto("/en?year=1919&lanes=iran");
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("1919");
  });

  test("a typed year is read as Solar Hijri unless marked, and the URL stays Gregorian", async ({ page }) => {
    await page.goto("/fa?year=1919&lanes=uk");
    await field(page).fill("۱۳۲۰");
    await field(page).press("Enter");
    await expect(page).toHaveURL(/year=1941/);
    await expect(field(page)).toHaveValue("۱۳۲۰");
    await field(page).fill("۱۹۲۰ م");
    await field(page).press("Enter");
    await expect(page).toHaveURL(/year=1920/);
    await expect(field(page)).toHaveValue("۱۲۹۹");
    await field(page).fill("۱۳۰۰ ه.ش");
    await field(page).press("Enter");
    await expect(page).toHaveURL(/year=1921/);
  });

  test("the slider announces Solar Hijri first and still steps by keyboard", async ({ page }) => {
    await page.goto("/fa?year=1919&lanes=iran");
    const slider = page.getByRole("slider", { name: "سال انتخاب‌شده" });
    await expect(slider).toHaveAttribute("aria-valuetext", /^۱۲۹۸ هجری خورشیدی، ?۱۹۱۹ میلادی/);
    await slider.focus();
    await slider.press("ArrowRight");
    await expect(slider).toHaveAttribute("aria-valuenow", "1920");
    await expect(field(page)).toHaveValue("۱۲۹۹");
  });
});

test.describe("Persian dates are Solar Hijri everywhere (L-4) @both", () => {
  test("lanes, cards and the axis lead with Solar Hijri; English is unchanged", async ({ page }) => {
    await page.goto("/fa?year=1919&lanes=iran");
    const iran = lane(page, "iran");
    // Ahmad Shah Qajar, 1909–1925: Solar Hijri first, Gregorian after it.
    await expect(iran).toContainText("۱۲۸۸–۱۳۰۴");
    await expect(iran).toContainText("۱۹۰۹–۱۹۲۵ م");
    // The pill and ruler names carry both for screen readers.
    // (A button's label, or hidden text where the segment is too narrow to be a button.)
    await expect(
      iran.locator('[aria-label*="۱۲۸۸–۱۳۰۴ (۱۹۰۹–۱۹۲۵ م)"], .sr-only:has-text("۱۲۸۸–۱۳۰۴ (۱۹۰۹–۱۹۲۵ م)")').first(),
    ).toBeAttached();
    // The axis counts in Solar Hijri; the zoom label too.
    await expect(page.getByText("۱۱۶۸–۱۴۰۵")).toBeVisible();
    expect(await page.locator(".year").allTextContents()).toContain("۱۳۰۰");

    await page.goto("/en?year=1919&lanes=iran");
    await expect(lane(page, "iran")).toContainText("1909–1925");
    await expect(lane(page, "iran")).not.toContainText("ه‍.ش");
    expect(await page.locator(".year").allTextContents()).toContain("1900");
  });

  test("the politics card and world row use the same format", async ({ page }) => {
    await page.goto("/fa?year=1941&lanes=germany&from=1925&to=1955");
    await expect(page.locator("[data-world-row]:visible")).toContainText("۱۳۱۸–۱۳۲۴"); // 1939–1945
    await lane(page, "germany").getByRole("button", { name: /^آلمان نازی/ }).click();
    const card = page.getByRole("dialog");
    await expect(card).toContainText("۱۳۱۲–۱۳۲۴ · ۱۹۳۳–۱۹۴۵ م");
  });
});

test.describe("alternative governments (IN-6) @both", () => {
  test("a rival government is listed by its head and name; its notes open and close again", async ({ page }) => {
    await page.goto("/en?year=1920&lanes=china");
    await expect(besideHeading(page, "china")).toHaveText("Also at this time");
    await expect(besideLines(page, "china")).toHaveCount(1);
    await expect(besideLines(page, "china")).toHaveText(/^Sun Yat-sen\s*·[\s,،]*Guangzhou government$/);
    const button = notesButton(page, "china");
    await expect(button).toHaveText("Notes on this state");
    await expect(button).toHaveAttribute("aria-expanded", "false");
    const panel = page.locator(`[id="${await button.getAttribute("aria-controls")}"]`);
    await expect(panel).toBeHidden();
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("1917–1926");
    await button.click();
    await expect(panel).toBeHidden();
  });

  test("works from the keyboard, and lists nothing when nothing competed", async ({ page }) => {
    await page.goto("/en?year=1920&lanes=china,uk");
    await expect(besideLines(page, "uk")).toHaveCount(0);
    await expect(notesButton(page, "uk")).toHaveCount(0);
    const button = notesButton(page, "china");
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Space");
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await page.goto("/en?year=1930&lanes=china");
    await expect(besideLines(page, "china")).toHaveCount(0);
    await expect(notesButton(page, "china")).toHaveCount(0);
  });

  test("reads right to left in Persian, with Persian digits", async ({ page }) => {
    await page.goto("/fa?year=1920&lanes=china");
    await expect(besideHeading(page, "china")).toHaveText("هم‌زمان");
    await expect(besideLines(page, "china")).toHaveText(/^سون یات سن\s*·[\s,،]*حکومت گوانگ‌ژو$/);
    await expect(notesButton(page, "china")).toHaveText("یادداشت دربارهٔ این دولت");
    const panel = await openNotes(page, "china");
    await expect(panel).toContainText(/[۰-۹]{4}–[۰-۹]{4}/);
    await expect(panel).not.toContainText(/[0-9]{4}–[0-9]{4}/);
  });
});

test.describe("spelling variants in search (L-6) @both", () => {
  const search = async (page: Page, trigger: string, query: string) => {
    await page.getByRole("button", { name: trigger }).click();
    const box = page.getByRole("dialog").getByRole("combobox");
    await box.fill(query);
    return page.getByRole("dialog").getByRole("option");
  };

  test("Ghajar and Qajar find Iran, Teheran finds it by its capital", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=uk");
    for (const q of ["Ghajar", "Qajar", "Teheran"]) {
      const options = await search(page, "Search countries", q);
      // Turin, Italy's first capital, sounds like Teheran to the matcher ("trn"); it ranks after Iran.
      await expect(options).toHaveCount(q === "Teheran" ? 2 : 1);
      await expect(options.first()).toContainText("Iran");
      await page.keyboard.press("Escape");
    }
  });

  test("a spelling that matches nothing says so instead of guessing", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=uk");
    const options = await search(page, "Search countries", "Xyzzy");
    await expect(options).toHaveCount(0);
  });

  test("Latin spellings also work from the Persian page", async ({ page }) => {
    await page.goto("/fa?year=1919&lanes=uk");
    const options = await search(page, "جست‌وجوی کشور", "Ghajar");
    await expect(options).toHaveCount(1);
    await expect(options.first()).toContainText("ایران");
    await page.keyboard.press("Enter");
    await expect.poll(() => laneOrder(page)).toContain("iran");
  });
});

test.describe("top bar (SH-1) @both", () => {
  test("the search trigger opens the Add-country dialog and focus comes back", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=uk");
    const trigger = page.getByRole("button", { name: "Search countries" });
    await trigger.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("combobox")).toBeFocused();
    await dialog.getByRole("combobox").fill("japan");
    await page.keyboard.press("Enter");
    await expect.poll(() => laneOrder(page)).toContain("japan");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("Ctrl+K and ⌘K open the same dialog", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "needs a hardware keyboard");
    await page.goto("/en?year=1919&lanes=uk");
    // Somewhere on the page that is not a control.
    await page.getByRole("heading", { level: 1 }).click();
    await page.keyboard.press("Control+K");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.keyboard.press("Meta+K");
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test("the view switch shows the map as coming soon and does nothing", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=uk");
    const view = page.getByRole("group", { name: "View" });
    await expect(view.getByText("Chart", { exact: true })).toHaveAttribute("aria-current", "page");
    const map = view.getByRole("button", { name: /^Map/ });
    await expect(map).toHaveAttribute("aria-disabled", "true");
    await expect(map).toHaveAccessibleDescription("Coming soon");
    await map.click({ force: true });
    await expect(page).toHaveURL(/\/en\?/);
    await expect(page.getByRole("dialog")).toBeHidden();
  });

  test("links to the repository in a new tab, safely", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=uk");
    const link = page.getByRole("link", { name: /Synchronic on GitHub/ });
    await expect(link).toHaveAttribute("href", /^https:\/\/github\.com\/[^/]+\/Synchronic$/);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener/);
  });

  test("in Persian everything is translated, reads right to left, and fits", async ({ page }) => {
    await page.goto("/fa?year=1919&lanes=uk");
    await expect(page.getByRole("button", { name: "جست‌وجوی کشور" })).toBeVisible();
    await expect(page.getByRole("group", { name: "نما" }).getByText("نمودار", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^نقشه/ })).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByRole("link", { name: /در گیت‌هاب/ })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
    await page.getByRole("button", { name: "جست‌وجوی کشور" }).click();
    await page.getByRole("dialog").getByRole("combobox").fill("ژاپن");
    await page.keyboard.press("Enter");
    await expect.poll(() => laneOrder(page)).toContain("japan");
  });

  test("the bar keeps every control reachable by keyboard, in a sensible order", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=uk");
    const order: string[] = [];
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Tab");
      order.push(await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent?.trim() ?? ""));
    }
    expect(order.join("|")).toMatch(/Synchronic[\s\S]*Map[\s\S]*Search countries[\s\S]*English[\s\S]*GitHub/);
  });
});

test.describe("party leader and formal head of state (R4) @both", () => {
  test("the Soviet card names the leader and the head of state apart", async ({ page }) => {
    await page.goto("/en?year=1970&lanes=russia");
    await lane(page, "russia").locator("ol").first().getByRole("button", { name: /^Soviet Union/ }).click();
    const card = page.getByRole("dialog");
    await expect(card).toContainText("Leader in 1970");
    await expect(card).toContainText("Leonid Brezhnev");
    await expect(card).toContainText("Head of state in 1970");
    await expect(card).toContainText("Nikolai Podgorny");
    await expect(card).toContainText("Chairman of the Presidium of the Supreme Soviet");
    // The ruler row is unchanged: the leader.
    await expect(lane(page, "russia")).toContainText("Leonid Brezhnev");
  });

  test("China in 1965, in Persian", async ({ page }) => {
    await page.goto("/fa?year=1965&lanes=china");
    await lane(page, "china").locator("ol").first().getByRole("button", { name: /^جمهوری خلق چین/ }).click();
    const card = page.getByRole("dialog");
    await expect(card).toContainText("مائو تسه‌تونگ");
    await expect(card).toContainText("لیو شائوچی");
  });

  test("a lane without a party leader keeps a single head-of-state row", async ({ page }) => {
    await page.goto("/en?year=1970&lanes=uk");
    await lane(page, "uk").locator("ol").first().getByRole("button", { name: /^United Kingdom\s*,/ }).click();
    const card = page.getByRole("dialog");
    await expect(card).toContainText("Head of state in 1970");
    await expect(card).not.toContainText("Leader in");
  });
});

test.describe("other offices and de facto heads of state (R8, R2) @both", () => {
  test("Iran in 1985: Supreme Leader, Prime Minister and President on one card", async ({ page }) => {
    await page.goto("/en?year=1985&lanes=iran");
    await lane(page, "iran").locator("ol").first().getByRole("button", { name: /^Islamic Republic of Iran/ }).click();
    const card = page.getByRole("dialog");
    await expect(card).toContainText("Head of state in 1985");
    await expect(card).toContainText("Ruhollah Khomeini");
    await expect(card).toContainText("Mir-Hossein Mousavi");
    await expect(card).toContainText("President in 1985");
    await expect(card).toContainText("Ali Khamenei");
    // The ruler row is still the Supreme Leader.
    await expect(lane(page, "iran").getByRole("button", { name: /Ruhollah Khomeini/ }).first()).toBeVisible();
  });

  test("Iran in 1981 lists all three presidents of that year, in Persian", async ({ page }) => {
    await page.goto("/fa?year=1981&lanes=iran");
    await lane(page, "iran").locator("ol").first().getByRole("button", { name: /^جمهوری اسلامی ایران/ }).click();
    const card = page.getByRole("dialog");
    await expect(card).toContainText("رئیس‌جمهور در");
    await expect(card).toContainText("ابوالحسن بنی‌صدر");
    await expect(card).toContainText("محمدعلی رجایی");
    await expect(card).toContainText("سید علی خامنه‌ای");
  });

  test("China in 1977: the acting NPC chair as de facto head of state", async ({ page }) => {
    await page.goto("/en?year=1977&lanes=china");
    await lane(page, "china").locator("ol").first().getByRole("button", { name: /^People's Republic of China/ }).click();
    const card = page.getByRole("dialog");
    await expect(card).toContainText("Leader in 1977");
    await expect(card).toContainText("Head of state in 1977");
    await expect(card).toContainText("Soong Ching-ling");
    await expect(card).toContainText("de facto head of state");
  });

  test("the official name sits under the lane's state label", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=iran");
    await expect(lane(page, "iran")).toContainText("Sublime State of Iran");
    await page.goto("/fa?year=1835&lanes=france");
    // Two French states share the official name «پادشاهی فرانسه»; the labels stay distinct.
    await expect(lane(page, "france")).toContainText("پادشاهی ژوئیه");
    await expect(lane(page, "france")).toContainText("پادشاهی فرانسه");
  });
});

test.describe("data-phase records on screen (#11) @both", () => {
  const pill = (page: Page, id: string, name: RegExp) => lane(page, id).locator("ol").first().getByRole("button", { name });
  const right = (page: Page, id: string) => lane(page, id).locator("dl").last();

  test("the United States can be found, added and compared", async ({ page }) => {
    await page.goto("/en?year=1863&lanes=uk");
    await page.getByRole("button", { name: "Search countries" }).click();
    await page.getByRole("dialog").getByRole("combobox").fill("USA");
    await expect(page.getByRole("dialog").getByRole("option")).toContainText(["Abraham Lincoln"]);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await expect(lane(page, "us")).toContainText("Abraham Lincoln");
    await expect(lane(page, "us")).toContainText("United States of America");
  });

  test("one term that is both offices gets one row; two terms keep two", async ({ page }) => {
    await page.goto("/en?year=1942&lanes=us,turkey");
    await expect(right(page, "us").getByText("Franklin D. Roosevelt")).toHaveCount(1);
    await pill(page, "us", /^United States/).click();
    const card = page.getByRole("dialog");
    await expect(card).toContainText("Head of state and government in 1942");
    await expect(card).not.toContainText("Head of government in");
    // Erdoğan: head of state from 2014, head of government from 2018.
    await page.goto("/fa?year=2020&lanes=turkey");
    await pill(page, "turkey", /^ترکیه|^جمهوری ترکیه/).click();
    await expect(page.getByRole("dialog")).toContainText("رئیس کشور در");
    await expect(page.getByRole("dialog")).toContainText("رئیس دولت در");
  });

  test("years without a documented flag say so, on the lane, the pill and the card", async ({ page }) => {
    await page.goto("/en?year=1850&lanes=iran");
    await expect(right(page, "iran")).toContainText("No documented flag");
    const qajar = pill(page, "iran", /^Qajar Iran.*No documented flag/);
    await qajar.click();
    await expect(page.getByRole("dialog")).toContainText(/No documented flag · 1789–1907/);
    // Once a flag is documented, nothing is said.
    await page.goto("/en?year=1919&lanes=iran");
    await expect(right(page, "iran").locator("img")).toHaveCount(1);
    await expect(right(page, "iran")).not.toContainText("No documented flag");
    await page.goto("/fa?year=1850&lanes=japan");
    await expect(right(page, "japan")).toContainText("پرچم مستندی در دست نیست");
  });

  test("a note on a disputed term is shown with the term", async ({ page }) => {
    await page.goto("/en?year=1800&lanes=india");
    let panel = await openNotes(page, "india");
    await expect(panel).toContainText("Daulat Rao");
    await expect(panel).toContainText("The list of grand viziers is followed.");
    await page.goto("/fa?year=1800&lanes=india");
    panel = await openNotes(page, "india");
    await expect(panel).toContainText("فهرست وزیران اعظم دنبال شده است");
  });

  test("the Hundred Days show who ruled and the exact dates, in both calendars", async ({ page }) => {
    await page.goto("/en?year=1815&lanes=france");
    await expect(besideLines(page, "france")).toHaveText(/^Napoleon\s*·[\s,،]*Hundred Days$/);
    const en = await openNotes(page, "france");
    await expect(en).toContainText("Hundred Days");
    await expect(en).toContainText(/20 March\s–\s8 July 1815/);
    await page.goto("/fa?year=1815&lanes=france");
    const fa = await openNotes(page, "france");
    await expect(fa).toContainText("اسفند ۱۱۹۳");
    await expect(fa).toContainText("۱۸۱۵ م");
    await page.goto("/en?year=1816&lanes=france");
    await expect(besideLines(page, "france")).toHaveCount(0);
    await expect(notesButton(page, "france")).toHaveCount(0);
  });

  test("a parallel government leads with its consensus label, its own name beneath (§7.3)", async ({ page }) => {
    await page.goto("/en?year=1942&lanes=china");
    await openNotes(page, "china");
    const text = await right(page, "china").innerText();
    const label = text.indexOf("Japanese puppet government");
    expect(label).toBeGreaterThan(-1);
    expect(text.indexOf("Reorganized National Government")).toBeGreaterThan(label);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });
});

test.describe("parallel states and rival governments (D8) @both", () => {
  test("East Germany is a parallel state; Guangzhou keeps the rival wording", async ({ page }) => {
    await page.goto("/en?year=1970&lanes=germany");
    await expect(besideHeading(page, "germany")).toHaveText("1 parallel state");
    await expect(besideLines(page, "germany")).toHaveText(/^Walter Ulbricht\s*·[\s,،]*East Germany$/);
    const panel = await openNotes(page, "germany");
    await expect(panel).toContainText("Parallel state");
    await expect(panel).toContainText("1949–1990");
    await page.goto("/en?year=1920&lanes=china");
    await expect(besideHeading(page, "china")).toHaveText("Also at this time");
  });

  test("in Persian", async ({ page }) => {
    await page.goto("/fa?year=1970&lanes=germany");
    await expect(besideHeading(page, "germany")).toHaveText("۱ دولت هم‌زمان");
    await expect(besideLines(page, "germany")).toContainText("آلمان شرقی");
  });
});

test.describe("Italy (stage 0) @both", () => {
  const right = (page: Page) => lane(page, "italy").locator("dl").last();
  const pill = (page: Page, id: string, name: RegExp) => lane(page, id).locator("ol").first().getByRole("button", { name });

  test("Italy can be found, added and compared, and France suggests it", async ({ page }) => {
    await page.goto("/en?year=1861&lanes=france");
    await page.getByRole("button", { name: "Add country" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Often compared with France")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Italy", exact: true })).toBeVisible();
    await dialog.getByRole("combobox").fill("Italia");
    await expect(dialog.getByRole("option")).toContainText(["Victor Emmanuel II"]);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await expect(lane(page, "italy")).toContainText("Victor Emmanuel II");
    await expect(lane(page, "italy")).toContainText("Kingdom of Italy");
    await expect(page).toHaveURL(/lanes=france,italy/);
  });

  test("1816: three parallel states, one line each, without overflow", async ({ page }) => {
    await page.goto("/en?year=1816&lanes=italy,france");
    await expect(right(page)).toContainText("Kingdom of Sardinia");
    await expect(besideHeading(page, "italy")).toHaveText("3 parallel states");
    await expect(besideLines(page, "italy")).toHaveText([
      /^Pius VII\s*·[\s,،]*Papal States$/,
      /^Ferdinand III of Tuscany\s*·[\s,،]*Grand Duchy of Tuscany$/,
      /^Ferdinand I of the Two Sicilies\s*·[\s,،]*Kingdom of the Two Sicilies$/,
    ]);
    // A line holds the head and the state, nothing more; the notes stay closed until asked for.
    await expect(notesButton(page, "italy")).toHaveAttribute("aria-expanded", "false");
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    // Tuscany was abolished in 1801 and the Napoleonic kingdom ended in 1814.
    await page.goto("/en?year=1806&lanes=italy");
    await expect(besideLines(page, "italy")).toHaveText([/Papal States$/, /^Napoleon\s*·[\s,،]*Napoleonic Kingdom of Italy$/]);
    await expect(right(page)).not.toContainText("Tuscany");
  });

  test("1800 and 1861 list the states of each year", async ({ page }) => {
    await page.goto("/en?year=1800&lanes=italy");
    await expect(besideLines(page, "italy")).toHaveText([/Papal States$/, /Grand Duchy of Tuscany$/]);
    await page.goto("/en?year=1861&lanes=italy");
    await expect(besideHeading(page, "italy")).toHaveText("1 parallel state");
    await expect(besideLines(page, "italy")).toHaveText([/^Pius IX\s*·[\s,،]*Papal States$/]);
    await page.goto("/fa?year=1861&lanes=italy");
    await expect(besideLines(page, "italy")).toHaveText([/^پیوس نهم\s*·[\s,،]*ایالات پاپی$/]);
  });

  test("1816 in Persian, right to left", async ({ page }) => {
    await page.goto("/fa?year=1816&lanes=italy");
    await expect(besideHeading(page, "italy")).toHaveText("۳ دولت هم‌زمان");
    await expect(besideLines(page, "italy")).toHaveText([/ایالات پاپی$/, /دوک‌نشین بزرگ توسکانی$/, /پادشاهی دو سیسیل$/]);
    await expect(notesButton(page, "italy")).toHaveText("یادداشت دربارهٔ این دولت‌ها");
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  });

  test("1944: the Italian Social Republic is a rival, led by its label", async ({ page }) => {
    await page.goto("/en?year=1944&lanes=italy");
    await expect(besideHeading(page, "italy")).toHaveText("Also at this time");
    await expect(besideLines(page, "italy")).toHaveText(/^Benito Mussolini\s*·[\s,،]*German puppet state$/);
    await openNotes(page, "italy");
    const text = await right(page).innerText();
    expect(text).toContain("Benito Mussolini");
    expect(text.indexOf("Italian Social Republic")).toBeGreaterThan(text.indexOf("German puppet state"));
  });

  test("a past state's card lists every holder, those of the year it lost the lane too", async ({ page }) => {
    const card = async (url: string, id: string, state: RegExp) => {
      await page.goto(url);
      await pill(page, id, state).click();
      return page.getByRole("dialog");
    };
    /** The holders of one office on the card, in order, and its first and last. */
    const holders = async (card: Locator, office: string, count: number, first: string, last: string) => {
      const items = card.getByRole("list", { name: office, exact: true }).getByRole("listitem");
      await expect(items).toHaveCount(count);
      await expect(items.first()).toContainText(first);
      await expect(items.last()).toContainText(last);
      return items;
    };

    // Umberto II reigned from May to June 1946: listed, and marked as a term within one year.
    let italy = await card("/en?year=1950&lanes=italy", "italy", /^Kingdom of Italy/);
    const kings = await holders(italy, "Heads of state", 4, "Victor Emmanuel II", "Umberto II");
    await expect(kings.last()).toContainText("1946");
    await expect(italy).toContainText("4 people");
    await expect(italy).toContainText("began and ended within one year.");

    const soviet = await card("/en?year=1995&lanes=russia", "russia", /^Soviet Union/);
    await holders(soviet, "Heads of government", 12, "Vladimir Lenin", "Valentin Pavlov");
    await expect(soviet.getByRole("list", { name: "Leaders", exact: true })).toBeVisible();

    // Ivan Goremykin was Chairman twice: nine people, ten terms.
    const empire = await card("/en?year=1950&lanes=russia", "russia", /^Russian Empire/);
    await holders(empire, "Heads of government", 10, "Sergei Witte", "Alexander Kerensky");
    await holders(empire, "Heads of state", 7, "Catherine II", "Nicholas II");
    await expect(empire).toContainText("9 people · 10 terms");
    await expect(empire).toContainText("7 people");
    await expect(empire).toContainText("Heads of government on record from 1905.");
    await expect(empire).toContainText("a past state in 1950");

    // Zoomed, so that Nazi Germany's pill is wide enough to press on a phone.
    const nazi = await card("/en?year=1950&lanes=germany&from=1925&to=1955", "germany", /^Nazi Germany/);
    await holders(nazi, "Heads of state", 3, "Paul von Hindenburg", "Karl Dönitz");

    italy = await card("/fa?year=1950&lanes=italy", "italy", /^پادشاهی ایتالیا/);
    await holders(italy, "رؤسای کشور", 4, "ویکتور امانوئل دوم", "اومبرتوی دوم");
    await expect(italy).toContainText("۴ نفر");
    await expect(italy).toContainText("در یک سال آغاز شد و پایان یافت.");
    // By year nothing changes: 1946 is the Republic's.
    await page.goto("/en?year=1946&lanes=italy");
    await expect(right(page)).toContainText("Enrico De Nicola");
    await expect(lane(page, "italy")).not.toContainText("Umberto II");
  });
});

test.describe("link previews (NF-6)", () => {
  const meta = (html: string, property: string) =>
    new RegExp(`<meta (?:property|name)="${property}" content="([^"]*)"`).exec(html)?.[1]?.replaceAll("&amp;", "&");

  test("a shared comparison describes itself to link-preview bots", async ({ request }) => {
    const res = await request.get("/en?year=1919&lanes=iran,uk,russia&anchor=ahmad-shah-qajar", {
      headers: { "User-Agent": "facebookexternalhit/1.1" },
    });
    const html = await res.text();
    expect(meta(html, "og:title")).toBe("Iran, United Kingdom, and Russia during the reign of Ahmad Shah Qajar (1909–1925)");
    expect(meta(html, "og:description")).toContain("George V (King)");
    expect(meta(html, "twitter:card")).toBe("summary_large_image");
    const image = new URL(meta(html, "og:image")!);
    expect(image.pathname + image.search).toBe("/en/og?year=1919&lanes=iran,uk,russia&anchor=ahmad-shah-qajar");

    const png = await request.get(image.pathname + image.search);
    expect(png.status()).toBe(200);
    expect(png.headers()["content-type"]).toBe("image/png");
    expect((await png.body()).length).toBeGreaterThan(10_000);
  });

  test("in Persian the title leads with the Solar Hijri year", async ({ request }) => {
    const html = await (await request.get("/fa?year=1919&lanes=iran,uk", { headers: { "User-Agent": "Twitterbot/1.0" } })).text();
    expect(meta(html, "og:title")).toBe("ایران و بریتانیا در ۱۲۹۸ (۱۹۱۹ م)");
    expect(meta(html, "og:locale")).toBe("fa_IR");
    expect((await request.get("/fa/og?year=1919&lanes=iran,uk")).status()).toBe(200);
  });

  test("the page itself is unchanged, and unknown lanes get no preview image", async ({ page, request }) => {
    await page.goto("/en?year=1919&lanes=iran");
    await expect(page).toHaveTitle(/Iran in 1919/);
    await expect(lane(page, "iran")).toContainText("Ahmad Shah Qajar");
    expect((await request.get("/en/og?year=1919&lanes=atlantis")).status()).toBe(404);
  });
});

test.describe("Chart of Reigns (A1) @both", () => {
  test("the heading names the comparison, and the reign it is anchored to", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=iran,russia,uk,turkey&anchor=ahmad-shah-qajar");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Iran, Russia, United Kingdom, and Turkey in 1919");
    await expect(page.locator("main")).toContainText("During the reign of Ahmad Shah Qajar");
    await expect(page).toHaveTitle("Iran, Russia, United Kingdom, and Turkey during the reign of Ahmad Shah Qajar (1909–1925) — Synchronic");
    await page.getByRole("button", { name: "Remove anchor" }).click();
    await expect(page).toHaveTitle("Iran, Russia, United Kingdom, and Turkey in 1919 — Synchronic");
    // Without an anchor, a first visit gets the short way in.
    await expect(page.locator("main")).toContainText("Who ruled where, at the same moment.");
    await page.goto("/fa?year=1816&lanes=italy,france");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("ایتالیا و فرانسه در ۱۱۹۵");
  });

  test("a card counts people and terms in Persian digits", async ({ page }) => {
    await page.goto("/fa?year=1919&lanes=russia");
    await lane(page, "russia").locator("ol").first().getByRole("button", { name: /^امپراتوری روسیه/ }).click();
    const card = page.getByRole("dialog");
    await expect(card).toContainText("۹ نفر، ۱۰ دوره");
    await expect(card).toContainText("۷ نفر");
    await expect(card.getByRole("list", { name: "رؤسای دولت", exact: true }).getByRole("listitem")).toHaveCount(10);
  });

  test("a past state's card keeps clear of the year's line", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "a phone has no room beside the line");
    await page.goto("/en?year=1919&lanes=iran,russia,uk,turkey&anchor=ahmad-shah-qajar");
    await lane(page, "russia").locator("ol").first().getByRole("button", { name: /^Russian Empire/ }).click();
    const card = (await page.getByRole("dialog").boundingBox())!;
    const line = (await lane(page, "russia").locator("[data-cursor]").boundingBox())!;
    expect(card.x + card.width).toBeLessThan(line.x);
  });
});

test.describe("streams (A2) @both", () => {
  const streams = (page: Page, id: string) => lane(page, id).locator("[data-streams] > li");
  const stream = (page: Page, id: string, state: string) => lane(page, id).locator(`[data-streams] > li[data-stream="${state}"]`);
  /** Each stream's state, its row (its top) and the height of its bar. */
  const geometry = (page: Page, id: string) =>
    streams(page, id).evaluateAll((els) =>
      els.map((el) => ({
        state: el.getAttribute("data-stream"),
        now: el.hasAttribute("data-stream-now"),
        top: (el as HTMLElement).offsetTop,
        bar: el.querySelector("[data-stream-bar]")!.getBoundingClientRect().height,
        hatched: getComputedStyle(el.querySelector("[data-stream-bar]")!).backgroundImage.includes("repeating-linear-gradient"),
      })),
    );

  test("Italy: one row per state beside the lane, the year's at full height", async ({ page }) => {
    await page.goto("/en?year=1816&lanes=italy");
    // The Papal States three times, Tuscany twice, Napoleon's kingdom, the Two Sicilies, the Social Republic.
    await expect(streams(page, "italy")).toHaveCount(8);
    const at1816 = await geometry(page, "italy");
    const rowOf = (state: string) => [...new Set(at1816.filter((s) => s.state === state).map((s) => s.top))];
    for (const state of ["papal-states", "grand-duchy-of-tuscany", "kingdom-of-the-two-sicilies"]) expect(rowOf(state)).toHaveLength(1);
    expect(new Set(at1816.map((s) => s.top)).size).toBe(3);
    expect(at1816.filter((s) => s.now).map((s) => s.state).sort()).toEqual(["grand-duchy-of-tuscany", "kingdom-of-the-two-sicilies", "papal-states"]);
    for (const s of at1816) expect(Math.round(s.bar)).toBe(s.now ? 17 : 7);
    // The rival is hatched; parallel states are not.
    expect(at1816.filter((s) => s.hatched).map((s) => s.state)).toEqual(["italian-social-republic"]);
    await expect(stream(page, "italy", "italian-social-republic")).toHaveAttribute("data-stream-kind", "rival");
    // A stream of the year names its state, in the lane's ink.
    const papal = stream(page, "italy", "papal-states").and(lane(page, "italy").locator("[data-stream-now]"));
    await expect(papal).toContainText("Papal States");
    const ink = await lane(page, "italy").evaluate((el) => getComputedStyle(el).getPropertyValue("--lane-ink"));
    expect(ink).toMatch(/oklch/);
    const fill = await papal.locator("[data-stream-bar]").evaluate((el) => getComputedStyle(el).backgroundColor);
    const band = await lane(page, "italy").locator("ol").first().getByRole("button", { name: /^Kingdom of Sardinia/ }).evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(fill).toBe(band);
    // Moving the year never moves a stream to another row.
    await page.goto("/en?year=1806&lanes=italy");
    const at1806 = await geometry(page, "italy");
    expect(at1806.map((s) => s.top)).toEqual(at1816.map((s) => s.top));
    expect(at1806.filter((s) => s.now).map((s) => s.state).sort()).toEqual(["napoleonic-kingdom-of-italy", "papal-states"]);
    await page.goto("/en?year=1944&lanes=italy");
    expect((await geometry(page, "italy")).filter((s) => s.now).map((s) => s.state)).toEqual(["italian-social-republic"]);
    // Zoomed past the last of them, the rows go.
    await page.goto("/en?year=1900&lanes=italy&from=1880&to=1930");
    await expect(lane(page, "italy").locator("[data-streams]")).toHaveCount(0);
  });

  test("East Germany stands beside the Federal Republic, 1949 to 1990", async ({ page }) => {
    await page.goto("/en?year=1970&lanes=germany");
    await expect(streams(page, "germany")).toHaveCount(1);
    const east = stream(page, "germany", "east-germany");
    await expect(east).toHaveAttribute("data-stream-kind", "parallel");
    await expect(east).toHaveAttribute("data-stream-now", "true");
    await expect(east).toContainText("East Germany");
    await expect(east.getByRole("button")).toHaveAccessibleName(/^East Germany · Walter Ulbricht, Parallel state, 1949–1990/);
    await page.goto("/en?year=1949&lanes=germany");
    await expect(stream(page, "germany", "east-germany")).toHaveAttribute("data-stream-now", "true");
    await expect(besideLines(page, "germany")).toHaveCount(1);
    // Ranges are half-open: in 1990 Germany is one state again.
    await page.goto("/en?year=1990&lanes=germany");
    await expect(stream(page, "germany", "east-germany")).not.toHaveAttribute("data-stream-now");
    await expect(besideLines(page, "germany")).toHaveCount(0);
    await page.goto("/fa?year=1989&lanes=germany");
    await expect(stream(page, "germany", "east-germany")).toContainText("آلمان شرقی");
    await expect(besideLines(page, "germany")).toHaveText(/آلمان شرقی$/);
  });

  test("the Ankara Government is joined to the band where it takes the lane", async ({ page }) => {
    await page.goto("/en?year=1921&lanes=turkey");
    const ankara = stream(page, "turkey", "ankara-government");
    await expect(ankara).toHaveAttribute("data-stream-kind", "rival");
    await expect(ankara).toContainText("Ankara Government");
    const joiner = lane(page, "turkey").locator("[data-joiner]");
    await expect(joiner).toHaveCount(1);
    const line = (await joiner.boundingBox())!;
    const bar = (await ankara.locator("[data-stream-bar]").boundingBox())!;
    const band = (await lane(page, "turkey").locator("ol").first().boundingBox())!;
    // From the foot of the band to the middle of the stream, at the stream's end (1922).
    expect(Math.abs(line.y - (band.y + band.height))).toBeLessThan(1.5);
    expect(Math.abs(line.y + line.height - (bar.y + bar.height / 2))).toBeLessThan(1.5);
    expect(Math.abs(line.x + line.width / 2 - (bar.x + bar.width))).toBeLessThan(1.5);
    // Lanes whose states beside them never take the lane have no joiner.
    await page.goto("/en?year=1816&lanes=italy,germany");
    await expect(page.locator("[data-joiner]:visible")).toHaveCount(0);
  });

  test("a stream opens its own state's card, as a band does", async ({ page }) => {
    // Zoomed, so that a past stream is wide enough to press on a phone.
    await page.goto("/en?year=1816&lanes=italy,france&from=1789&to=1860");
    const papal = lane(page, "italy").getByRole("button", { name: /^Papal States · Pius VII, Parallel state/ });
    await papal.click();
    const card = page.getByRole("dialog", { name: "Papal States" });
    await expect(card).toBeVisible();
    await expect(card).toContainText("Parallel state");
    await expect(card).toContainText("Head of state in 1816");
    await expect(card).toContainText("Pius VII");
    await expect(card).not.toContainText("Victor Emmanuel I");
    await expect(papal).toHaveAttribute("aria-expanded", "true");
    await expect(card).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(card).toBeHidden();
    await expect(papal).toBeFocused();
    // A past stream lists its own holders.
    await lane(page, "italy").getByRole("button", { name: /^Grand Duchy of Tuscany, Parallel state, 1789–1801/ }).click();
    const tuscany = page.getByRole("dialog", { name: "Grand Duchy of Tuscany" });
    await expect(tuscany).toContainText("a past state in 1816");
    await expect(tuscany).toContainText("Ferdinand III of Tuscany");
    await page.keyboard.press("Escape");
    // A government of a few months is of its year: no "past" or "later".
    await page.goto("/en?year=1815&lanes=france&from=1800&to=1830");
    await lane(page, "france").getByRole("button", { name: /^Hundred Days · Napoleon, Also at this time/ }).click();
    const hundredDays = page.getByRole("dialog", { name: "Hundred Days" });
    await expect(hundredDays).toContainText("Also at this time");
    await expect(hundredDays).toContainText("Napoleon");
    await expect(hundredDays).not.toContainText(/a (past|later) state/);
    await page.goto("/fa?year=1816&lanes=italy&from=1789&to=1860");
    await lane(page, "italy").getByRole("button", { name: /^ایالات پاپی · پیوس هفتم، دولت هم‌زمان/ }).click();
    await expect(page.getByRole("dialog", { name: "ایالات پاپی" })).toContainText("پیوس هفتم");
  });

  test("a mouse hovering a stream previews its card", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "no hover on a phone");
    await page.goto("/en?year=1970&lanes=germany");
    await stream(page, "germany", "east-germany").getByRole("button").hover();
    await expect(page.getByRole("dialog", { name: "East Germany" })).toBeVisible();
  });

  test("scene 2 at 1440 by 900: both lanes whole, Italy's row no taller than it needs", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "a desktop window");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/fa?year=1816&lanes=italy,france");
    await page.evaluate(() => window.scrollTo(0, 0));
    const dock = (await page.locator("[data-time-dock]:visible").boundingBox())!;
    const france = (await lane(page, "france").boundingBox())!;
    expect(france.y + france.height).toBeLessThanOrEqual(dock.y);
    const italy = (await lane(page, "italy").boundingBox())!;
    expect(italy.height).toBeLessThanOrEqual(250);
    await expect(page.locator("[data-plate-key]:visible")).toContainText("راهنما");
  });
});

test.describe("key (A2) @both", () => {
  test("names every mark on the plate, in both languages", async ({ page }) => {
    await page.goto("/en?year=1816&lanes=italy,france");
    const key = page.locator("[data-plate-key]:visible");
    await expect(key.getByRole("heading")).toHaveAccessibleName("Key to the chart");
    await expect(key.getByRole("listitem")).toHaveText([
      "State in the year shown",
      "Its other states",
      "Parallel state",
      "Also at this time",
      "Reigns; the year's ruler in vermilion",
    ]);
    // Drawn in the first lane's ink.
    await expect(key).toHaveAttribute("data-country", "italy");
    // The hatched swatch says what the column's heading says; the word "rival" is never shown.
    await expect(page.locator("main")).not.toContainText(/rival/i);
    await page.goto("/fa?year=1816&lanes=france,italy");
    await expect(page.locator("[data-plate-key]:visible").getByRole("listitem")).toHaveText([
      "دولت در سال نمایش‌داده‌شده",
      "دولت‌های دیگر همان سرزمین",
      "دولت هم‌زمان",
      "هم‌زمان",
      "فرمانروایان؛ فرمانروای این سال شنگرفی",
    ]);
    await expect(page.locator("[data-plate-key]:visible")).toHaveAttribute("data-country", "france");
    await expect(page.locator("main")).not.toContainText("رقیب");
    await page.goto("/en?year=1816&lanes=italy");
    await lane(page, "italy").getByRole("button", { name: "Remove Italy" }).click();
    await expect(page.locator("[data-plate-key]:visible")).toHaveCount(0);
  });
});

test.describe("first paint without JavaScript (A2) @both", () => {
  test.use({ javaScriptEnabled: false });

  test("a shared link paints its own comparison: heading, lanes, year and anchor", async ({ page }) => {
    await page.goto("/en?year=1816&lanes=italy,france");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Italy and France in 1816");
    await expect.poll(() => laneOrder(page)).toEqual(["italy", "france"]);
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("1816");
    await expect(lane(page, "italy")).toContainText("Victor Emmanuel I");
    await expect(lane(page, "france")).toContainText("Louis XVIII");
    // The streams and the column are there too, the year's names printed where they fit.
    await expect(lane(page, "italy").locator("[data-streams] > li[data-stream-now]")).toHaveCount(3);
    await expect(besideLines(page, "italy")).toHaveCount(3);
    await page.goto("/fa?year=1919&lanes=uk,russia,iran&anchor=ahmad-shah-qajar");
    await expect.poll(() => laneOrder(page)).toEqual(["iran", "uk", "russia"]);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("ایران، بریتانیا و روسیه در ۱۲۹۸");
    await expect(page.locator("main")).toContainText("احمدشاه قاجار");
    await expect(page.locator("[data-lane-id] .anchor-band:visible").first()).toBeAttached();
  });
});

test.describe("server and browser agree (A2) @both", () => {
  // The page is rendered on the server for its URL, then hydrated: any text that differs makes React
  // throw the server's HTML away (error #418). Exact dates and one-lane Persian headings once did.
  for (const url of [
    "/en?lanes=france&year=1815",
    "/fa?lanes=france&year=1815",
    "/en?lanes=italy,france&year=1815",
    "/fa?lanes=italy&year=1944",
    "/fa?lanes=russia,uk&year=1991&anchor=mikhail-gorbachev",
  ]) {
    test(`${url} hydrates without an error`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(url);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      expect(errors).toEqual([]);
    });
  }
});

test.describe("long politics cards @both", () => {
  const cases = [
    {
      url: "/en?year=1930&lanes=iran,russia,uk,turkey",
      lane: "turkey",
      state: "Ottoman Empire",
      summary: "Heads of state: 9 people; Heads of government: 62 people · 92 terms",
      region: "Office holders",
      list: "Heads of government",
      count: 92,
    },
    {
      url: "/fa?year=1930&lanes=iran,russia,uk,turkey",
      lane: "turkey",
      state: "امپراتوری عثمانی",
      summary: "رؤسای کشور: ۹ نفر؛ رؤسای دولت: ۶۲ نفر، ۹۲ دوره",
      region: "دارندگان مناصب",
      list: "رؤسای دولت",
      count: 92,
    },
    { url: "/en?year=1950&lanes=iran,uk", lane: "uk", state: "United Kingdom of Great Britain and Ireland", region: "Office holders", list: "Heads of government" },
    { url: "/fa?year=1950&lanes=iran,uk", lane: "uk", state: "پادشاهی متحد بریتانیای کبیر و ایرلند", region: "دارندگان مناصب", list: "رؤسای دولت" },
  ];

  for (const c of cases) {
    test(`${c.state}: on screen, above the dock, every holder reachable`, async ({ page, isMobile }) => {
      await page.goto(c.url);
      const band = lane(page, c.lane).locator("ol").first().getByRole("button", { name: new RegExp(`^${c.state}`) });
      // The band's description is short: how many held each office, not the whole card.
      if (c.summary) await expect(band).toHaveAccessibleDescription(c.summary);
      const description = await band.evaluate((b) => document.getElementById(b.getAttribute("aria-describedby") ?? "")?.textContent ?? "");
      expect(description.length).toBeLessThan(120);

      await band.press("Enter");
      const card = page.getByRole("dialog", { name: c.state });
      await expect(card).toBeFocused();

      // Inside the window and the plate, and never under the time dock.
      const box = (await card.boundingBox())!;
      const dock = (await page.locator("[data-time-dock]:visible").boundingBox())!;
      const plate = (await page.locator(".plate:visible").boundingBox())!;
      const view = page.viewportSize()!;
      expect(box.y).toBeGreaterThanOrEqual(Math.max(plate.y, 0) - 1);
      expect(box.y + box.height).toBeLessThanOrEqual(Math.min(dock.y, view.height, plate.y + plate.height) + 1);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(view.width);

      // The lists scroll in a focusable, labelled region: by keyboard,
      const region = card.getByRole("region", { name: c.region });
      await expect(region).toHaveAttribute("tabindex", "0");
      expect(await region.evaluate((r) => r.scrollHeight > r.clientHeight)).toBe(true);
      await region.focus();
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      await page.keyboard.press("End");
      // At the end, within a pixel or two of fractional layout.
      await expect.poll(() => region.evaluate((r) => r.scrollTop + r.clientHeight >= r.scrollHeight - 2)).toBe(true);
      // every holder can be brought into view,
      const items = card.getByRole("list", { name: c.list, exact: true }).getByRole("listitem");
      if (c.count) await expect(items).toHaveCount(c.count);
      for (const item of [items.first(), items.last()]) {
        await item.scrollIntoViewIfNeeded();
        await expect(item).toBeInViewport();
      }
      // and by mouse wheel.
      if (!isMobile) {
        await region.evaluate((r) => (r.scrollTop = 0));
        await region.hover();
        await page.mouse.wheel(0, 300);
        await expect.poll(() => region.evaluate((r) => r.scrollTop)).toBeGreaterThan(0);
      }

      await page.keyboard.press("Escape");
      await expect(card).toBeHidden();
      await expect(band).toBeFocused();
    });
  }
});

test.describe("self-hosted assets @both", () => {
  test("a page makes no request to another site, and every flag loads", async ({ page }) => {
    const foreign: string[] = [];
    const failed: string[] = [];
    page.on("request", (r) => {
      if (!r.url().startsWith("http://localhost")) foreign.push(r.url());
    });
    page.on("response", (r) => {
      if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`);
    });
    await page.goto("/en?year=1919&lanes=iran,uk,russia,turkey,china,japan");
    await page.getByRole("button", { name: /^Nazi Germany|^Qajar Iran/ }).first().click();
    await page.waitForLoadState("networkidle");
    // Lazy flags load as they scroll in; bring them all in view.
    await page.evaluate(async () => {
      for (const img of document.querySelectorAll<HTMLImageElement>("img[loading=lazy]")) img.loading = "eager";
    });
    await page.waitForLoadState("networkidle");
    const flags = page.locator("img[src^='/flags/']");
    expect(await flags.count()).toBeGreaterThan(5);
    const broken = await flags.evaluateAll((imgs) => (imgs as HTMLImageElement[]).filter((i) => i.complete && i.naturalWidth === 0).length);
    expect(broken).toBe(0);
    expect(foreign).toEqual([]);
    expect(failed).toEqual([]);
  });

  test("the politics card shows its flag from our own origin", async ({ page }) => {
    await page.goto("/fa?year=1919&lanes=iran");
    await lane(page, "iran").getByRole("button", { name: /^ایران قاجاری/ }).click();
    const flag = page.getByRole("dialog").locator("img");
    // The card's flag is a 42 px mount: the 96 px file covers it on a 2× screen.
    await expect(flag).toHaveAttribute("src", /^\/flags\/.+-96\.png$/);
    await expect.poll(() => flag.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  });

  test("the favicon is served and linked", async ({ page, request }) => {
    await page.goto("/en?year=1919&lanes=iran");
    await expect(page.locator('link[rel="icon"][href="/icon.svg"]')).toHaveCount(1);
    expect((await request.get("/favicon.ico")).status()).toBe(200);
    expect((await request.get("/icon.svg")).status()).toBe(200);
    expect((await request.get("/apple-touch-icon.png")).status()).toBe(200);
  });
});

test.describe("era strip and detail track (TD-2) @both", () => {
  const strip = (page: Page) => page.locator("[data-era-strip]:visible");
  const slider = (page: Page, name: string) => page.getByRole("slider", { name });

  test("the strip shows the first lane's dynasties; pressing one jumps to its start", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=iran,uk");
    await expect(strip(page)).toHaveAttribute("aria-label", /Iran/);
    await expect(strip(page).getByRole("button", { name: /^Jump to Qajar Iran/ })).toHaveAttribute("aria-current", "true");
    await strip(page).getByRole("button", { name: /^Jump to Pahlavi Iran, 1925/ }).click();
    await expect(page).toHaveURL(/year=1925/);
    await expect(slider(page, "Selected year")).toHaveAttribute("aria-valuenow", "1925");
    await expect(strip(page).getByRole("button", { name: /^Jump to Pahlavi Iran/ })).toHaveAttribute("aria-current", "true");
  });

  test("it follows the anchor's country, and works from the keyboard", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=uk");
    await expect(strip(page)).toHaveAttribute("aria-label", /United Kingdom/);
    await page.goto("/en?year=1919&lanes=uk,iran&anchor=ahmad-shah-qajar");
    await expect(strip(page)).toHaveAttribute("aria-label", /Iran/);
    const era = strip(page).getByRole("button", { name: /^Jump to Islamic Republic of Iran/ });
    await era.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/year=1979/);
  });

  test("eras too narrow to press are drawn but are not buttons", async ({ page }) => {
    // At 500 px the five-year Russian SFSR (1917–22) is about 9 px wide, however fonts or scrollbars render.
    await page.setViewportSize({ width: 500, height: 900 });
    await page.goto("/en?year=1919&lanes=russia");
    await expect(strip(page).locator("li")).toHaveCount(4);
    await expect(strip(page).getByRole("button")).toHaveCount(3);
    await expect(strip(page).getByRole("button", { name: /Russian SFSR/ })).toHaveCount(0);
  });

  test("the detail track appears only while zoomed, counts the window, and scrubs", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=iran");
    await expect(page.locator("[data-detail-track]:visible")).toHaveCount(0);
    await page.goto("/en?year=1919&lanes=iran&from=1900&to=1950");
    const track = page.locator("[data-detail-track]:visible");
    await expect(track).toHaveAttribute("aria-hidden", "true");
    await expect(track.getByText("1920", { exact: true })).toBeVisible();
    const box = (await track.boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height / 2);
    await expect(page).toHaveURL(/year=19(24|25|26)/);
    await expect(slider(page, "Selected year")).toHaveAttribute("aria-valuenow", /19(24|25|26)/);
  });

  test("in Persian: Solar Hijri on the era labels and the detail track, names in Persian", async ({ page }) => {
    await page.goto("/fa?year=1919&lanes=iran&from=1900&to=1950");
    await expect(strip(page)).toHaveAttribute("aria-label", /ایران/);
    await expect(strip(page).getByRole("button", { name: /^پرش به ایران پهلوی، ۱۳۰۴–/ })).toBeVisible();
    await expect(page.locator("[data-detail-track]:visible").getByText("۱۳۰۰", { exact: true })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });
});

test.describe("floating time dock on phones @phone", () => {
  test("an era can be tapped on a tall phone and is left out of a short one", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/en?year=1919&lanes=iran");
    await page.locator("[data-era-strip]:visible").getByRole("button", { name: /^Jump to Pahlavi Iran/ }).tap();
    await expect(page).toHaveURL(/year=1925/);
    await page.setViewportSize({ width: 375, height: 600 });
    await expect(page.locator("[data-era-strip]:visible")).toHaveCount(0);
  });

  const dockOf = (page: Page) => page.getByRole("region", { name: /Time controls/ });

  for (const height of [568, 667, 812]) {
    test(`the last lane stays above the dock at the end of the page (${height} px tall)`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height });
      await page.goto("/en?year=1919&lanes=iran,uk,russia,turkey");
      await expect(lane(page, "turkey")).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const laneBox = (await lane(page, "turkey").boundingBox())!;
      const dockBox = (await dockOf(page).boundingBox())!;
      expect(laneBox.y + laneBox.height).toBeLessThanOrEqual(dockBox.y);
      // The dock is compact: under 35% of even a short screen.
      expect(dockBox.height / height).toBeLessThan(0.35);
    });
  }

  test("keyboard focus is never left under the dock", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/fa?year=1919&lanes=iran,uk,russia,turkey");
    await expect(page.getByRole("region", { name: /کنترل‌های زمان/ })).toBeVisible();
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    for (let i = 0; i < 70; i++) {
      await page.keyboard.press("Tab");
      const covered = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        const dock = document.querySelector("section[class*=sticky]");
        if (!a || !dock || dock.contains(a) || a === document.body) return false;
        const r = a.getBoundingClientRect();
        const d = dock.getBoundingClientRect();
        return r.height > 2 && r.bottom > d.top + 1 && r.top < d.bottom;
      });
      expect(covered, `Tab ${i + 1}`).toBe(false);
    }
  });

  test("on a short landscape screen the dock stops floating", async ({ page }) => {
    await page.setViewportSize({ width: 667, height: 375 });
    await page.goto("/en?year=1919&lanes=iran,uk");
    await expect(dockOf(page)).toHaveCSS("position", "static");
  });
});

test.describe("phone @phone", () => {
  test("the top bar's search is a 40 px touch target that opens with a tap", async ({ page }) => {
    await page.goto("/en?year=1919&lanes=uk");
    const trigger = page.getByRole("button", { name: "Search countries" });
    expect((await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    await trigger.tap();
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test("the notes on the states beside a lane open with a tap", async ({ page }) => {
    await page.goto("/en?year=1920&lanes=china");
    const button = notesButton(page, "china");
    await button.tap();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator(`[id="${await button.getAttribute("aria-controls")}"]`)).toContainText("1917–1926");
    const box = await button.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(24);
  });

  test("no sideways scrolling and at most four lanes", async ({ page }) => {
    await page.goto("/en?year=1919");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
    await page.getByRole("button", { name: "Add country" }).click();
    await expect(page.getByRole("dialog").getByText("4 of 4 lanes")).toBeVisible();
  });
});
