import { describe, expect, it } from "vitest";
import file from "../../../data/overrides/old-rulers.json";
import borders from "../../../data/overrides/borders.json";
import { checkOldRulers, oldReign, oldReignOf, type OldRulers } from "./old-rulers";

const rulers = file.countries as OldRulers;

describe("old rulers", () => {
  it("are in order, inside their dynasty and never two at once", () => {
    expect(checkOldRulers(rulers)).toEqual([]);
  });

  it("name the dynasty of a feature the map draws for the country", () => {
    const links = borders.links as Record<string, { core: string[]; beside?: Record<string, string> }>;
    for (const [country, dynasties] of Object.entries(rulers)) {
      const names = [...links[country].core, ...Object.keys(links[country].beside ?? {})].map((n) => n.toLowerCase().replaceAll(" ", "-"));
      for (const d of dynasties) expect(names, d.feature).toContain(d.feature);
    }
  });

  it("find who reigned in a year, BCE included", () => {
    expect(oldReign(rulers, "iran", "achaemenid-empire", -500)?.ruler?.name.en).toBe("Darius the Great");
    expect(oldReign(rulers, "iran", "sasanian-empire", 540)?.ruler?.name.fa).toBe("خسرو انوشیروان");
    expect(oldReign(rulers, "iran", "parthian-empire", 1)?.ruler?.name.en).toBe("Phraates V");
    expect(oldReign(rulers, "iran", "achaemenid-empire", -300)).toBeNull();
    expect(oldReignOf(rulers, "iran", 1600)?.ruler.name.en).toBe("Abbas the Great");
    expect(oldReignOf(rulers, "iran", 1000)).toBeNull();
    expect(oldReign(rulers, "china", "han-dynasty", -100)?.ruler?.name.en).toBe("Emperor Wu");
    expect(oldReign(rulers, "china", "tang-dynasty", 700)?.title?.en).toBe("Empress of Zhou");
    expect(oldReignOf(rulers, "china", 1750)?.ruler.name.fa).toBe("امپراتور چیان‌لونگ");
    expect(oldReign(rulers, "japan", "asuka-japan", 600)?.title?.en).toBe("Empress of Japan");
    expect(oldReign(rulers, "japan", "heian-japan", 1000)?.ruler?.name.en).toBe("Emperor Ichijō");
    expect(oldReign(rulers, "japan", "warring-states-japan", 1580)?.ruler?.name.en).toBe("Oda Nobunaga");
    expect(oldReignOf(rulers, "japan", 1700)?.ruler.name.fa).toBe("توکوگاوا تسونا‌یوشی");
  });
});
