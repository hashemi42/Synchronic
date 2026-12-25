import { describe, expect, it } from "vitest";
import { MAP_HEIGHT, MAP_WIDTH } from "@/lib/map/topology";
import { clampView, fitBox, MAX_SCALE, minScale, placeLabels, spreadPins, zoomAt, type Box } from "./viewport";

const size = { width: 1200, height: 700 };
const insets = { left: 20, right: 400, top: 100, bottom: 40 };

describe("map viewport", () => {
  it("fits a box into the room the panel leaves", () => {
    const box: Box = [480, 120, 560, 180];
    const v = fitBox(box, size, insets);
    expect(box[0] * v.k + v.x).toBeGreaterThanOrEqual(insets.left - 0.01);
    expect(box[2] * v.k + v.x).toBeLessThanOrEqual(size.width - insets.right + 0.01);
    expect(box[1] * v.k + v.y).toBeGreaterThanOrEqual(insets.top - 0.01);
    expect(box[3] * v.k + v.y).toBeLessThanOrEqual(size.height - insets.bottom + 0.01);
  });

  it("fills a narrow window with a wide box, cut at its sides, centred", () => {
    const phone = { width: 400, height: 860 };
    const room = { left: 16, right: 16, top: 76, bottom: 164 };
    const box: Box = [100, 50, 900, 400];
    const v = fitBox(box, phone, room, MAX_SCALE, true);
    expect(v.k).toBeCloseTo((phone.height - room.top - room.bottom) / (box[3] - box[1]));
    expect(box[0] * v.k + v.x).toBeLessThan(room.left);
    expect(box[2] * v.k + v.x).toBeGreaterThan(phone.width - room.right);
    expect(((box[0] + box[2]) / 2) * v.k + v.x).toBeCloseTo(room.left + (phone.width - room.left - room.right) / 2);
    expect(fitBox(box, phone, room).k).toBeLessThan(v.k);
  });

  it("zooms around the pointer, within its limits", () => {
    const v = { k: 4, x: -1500, y: -400 };
    const at = (w: typeof v) => [(600 - w.x) / w.k, (300 - w.y) / w.k];
    const z = zoomAt(v, 2, 600, 300, size);
    expect(z.k).toBe(8);
    expect(at(z)[0]).toBeCloseTo(at(v)[0]);
    expect(at(z)[1]).toBeCloseTo(at(v)[1]);
    expect(zoomAt(v, 1000, 600, 300, size).k).toBe(MAX_SCALE);
    expect(zoomAt(v, 0.0001, 600, 300, size).k).toBe(minScale(size));
  });

  it("never loses the world off the plate", () => {
    const v = clampView({ k: 3, x: 99999, y: -99999 }, size);
    expect(v.x).toBeLessThanOrEqual(size.width / 2);
    expect(v.y + MAP_HEIGHT * 3).toBeGreaterThan(size.height / 2);
    const far = clampView({ k: 3, x: -99999, y: 0 }, size);
    expect(far.x + MAP_WIDTH * 3).toBeGreaterThanOrEqual(size.width / 2);
  });

  it("prints a shorter name where the full one does not fit, and drops one that would overlap", () => {
    const v = { k: 1, x: 0, y: 0 };
    const label = (id: string, texts: string[], x: number, room: number, strong = false) => ({ id, texts, at: [x, 100, room] as [number, number, number], size: 10, strong });
    const placed = placeLabels([label("uk", ["United Kingdom of Great Britain", "GB"], 100, 20, true), label("near", ["Near"], 104, 90), label("far", ["Far"], 300, 90)], v, size, 0.5);
    expect(placed.map((p) => [p.id, p.text])).toEqual([["uk", "GB"], ["far", "Far"]]);
  });

  it("moves a lane's name off a pin", () => {
    const at: [number, number, number] = [100, 100, 80];
    const [placed] = placeLabels([{ id: "it", texts: ["Italy"], at, size: 10, strong: true }], { k: 1, x: 0, y: 0 }, size, 0.5, [[90, 98, 110, 118]]);
    expect(placed.y).toBeLessThan(100);
  });

  it("parts pins on one spot", () => {
    const spots = spreadPins([[50, 50], [50, 50], [51, 50]], 20);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(Math.hypot(spots[i][0] - spots[j][0], spots[i][1] - spots[j][1])).toBeGreaterThan(18);
  });
});
