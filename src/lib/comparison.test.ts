import { afterEach, describe, expect, it, vi } from "vitest";
import { countryList } from "./comparison";

describe("the list of countries in a heading", () => {
  afterEach(() => vi.restoreAllMocks());

  it("joins Persian names itself, one name included, and English ones with Intl", () => {
    const format = vi.spyOn(Intl.ListFormat.prototype, "format");
    expect(countryList(["فرانسه"], "fa")).toBe("فرانسه");
    expect(countryList(["ایران", "بریتانیا", "روسیه"], "fa")).toBe("ایران، بریتانیا و روسیه");
    // Safari's English list formatter wraps a right-to-left name in bidi isolates, which would make
    // the browser's heading differ from the server's.
    expect(format).not.toHaveBeenCalled();
    expect(countryList(["Iran", "United Kingdom", "Russia"], "en")).toBe("Iran, United Kingdom, and Russia");
    expect(countryList(["France"], "en")).toBe("France");
  });
});
