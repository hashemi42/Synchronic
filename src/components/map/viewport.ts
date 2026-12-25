/** Pan and zoom of the map: a scale and an offset, in pixels per map unit. Pure, so it is unit tested. */
import { MAP_HEIGHT, MAP_WIDTH } from "@/lib/map/topology";

export type Viewport = { k: number; x: number; y: number };
export type Size = { width: number; height: number };
/** Room at each side that floating panels cover, physical left and right. */
export type Insets = { left: number; right: number; top: number; bottom: number };
export type Box = readonly [number, number, number, number];

export const WORLD: Box = [0, 0, MAP_WIDTH, MAP_HEIGHT];
export const MAX_SCALE = 26;

/** As far out as the map goes: the whole world. */
export const minScale = (size: Size) => Math.min(size.width / MAP_WIDTH, size.height / MAP_HEIGHT);

/**
 * Keeps the world on the plate. Sideways it may slide out from under the panel; up and down it may
 * leave only the title's height empty, and a world lower than the plate stands in its middle.
 */
export function clampView(v: Viewport, size: Size): Viewport {
  const k = Math.min(Math.max(v.k, minScale(size)), MAX_SCALE);
  const x = Math.min(Math.max(v.x, size.width / 2 - MAP_WIDTH * k), size.width / 2);
  const slack = Math.min(size.width / 10, 130);
  const spare = size.height - MAP_HEIGHT * k;
  const y = spare >= 0 ? spare / 2 : Math.min(Math.max(v.y, spare - slack), slack);
  return { k, x, y };
}

/**
 * The view that shows a box in the room the panels leave free. `fill`: the box fills that room both ways
 * and is cut at its longer sides, for a window too narrow for the whole world to be more than a strip.
 */
export function fitBox(box: Box, size: Size, insets: Insets, most = MAX_SCALE, fill = false): Viewport {
  const width = Math.max(size.width - insets.left - insets.right, 80);
  const height = Math.max(size.height - insets.top - insets.bottom, 80);
  const across = width / (box[2] - box[0]);
  const down = height / (box[3] - box[1]);
  const k = Math.min(fill ? Math.max(across, down) : Math.min(across, down), most);
  const clamped = Math.max(k, minScale(size));
  return clampView(
    {
      k: clamped,
      x: insets.left + width / 2 - ((box[0] + box[2]) / 2) * clamped,
      y: insets.top + height / 2 - ((box[1] + box[3]) / 2) * clamped,
    },
    size,
  );
}

/** Zooms by a factor with the point under the pointer kept in place. */
export function zoomAt(v: Viewport, factor: number, px: number, py: number, size: Size): Viewport {
  const k = Math.min(Math.max(v.k * factor, minScale(size)), MAX_SCALE);
  const f = k / v.k;
  return clampView({ k, x: px - (px - v.x) * f, y: py - (py - v.y) * f }, size);
}

export const unionBox = (boxes: Box[]): Box | null =>
  boxes.length === 0
    ? null
    : [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];

export type LabelInput = {
  id: string;
  /** Wordings from the fullest to the shortest: the first that fits its land is used. */
  texts: string[];
  /** Map units: x, y and the room across. */
  at: [number, number, number];
  size: number;
  /** A lane's name may run a little over its border, and its shortest wording always shows. */
  strong: boolean;
};
export type PlacedLabel = { id: string; text: string; x: number; y: number; size: number; strong: boolean };

/**
 * Which names to print: in order of importance, each where it fits its land and touches no other name
 * and nothing in `pins`. A lane's name steps up or down to find a free line.
 */
export function placeLabels(labels: LabelInput[], v: Viewport, size: Size, emWidth: number, pins: Box[] = []): PlacedLabel[] {
  const taken: Box[] = [...pins];
  const placed: PlacedLabel[] = [];
  for (const label of labels) {
    const x = label.at[0] * v.k + v.x;
    const y = label.at[1] * v.k + v.y;
    if (x < 0 || y < 0 || x > size.width || y > size.height) continue;
    const room = label.at[2] * v.k * (label.strong ? 1.7 : 1);
    const free = (box: Box) => !taken.some((t) => t[0] < box[2] && box[0] < t[2] && t[1] < box[3] && box[1] < t[3]);
    const steps = label.strong ? [0, 1.1, -1.1, 2.2, -2.2] : [0];
    placing: for (const [i, text] of label.texts.entries()) {
      const w = text.length * label.size * emWidth;
      const last = label.strong && i === label.texts.length - 1;
      if (w > room && !last) continue;
      for (const step of steps) {
        const line = y + step * label.size;
        const box: Box = [x - w / 2 - 3, line - label.size * 0.7, x + w / 2 + 3, line + label.size * 0.6];
        if (!free(box)) continue;
        taken.push(box);
        placed.push({ id: label.id, text, x, y: line, size: label.size, strong: label.strong });
        break placing;
      }
    }
  }
  return placed;
}

/** Pins that would cover each other are moved apart, a little at a time: the Paris treaties of 1919. */
export function spreadPins(points: [number, number][], distance: number): [number, number][] {
  const out = points.map((p) => [...p] as [number, number]);
  for (let round = 0; round < 24; round++)
    for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++) {
        const dx = out[j][0] - out[i][0];
        const dy = out[j][1] - out[i][1];
        const d = Math.hypot(dx, dy);
        if (d >= distance) continue;
        // Pins on one spot part along a direction of their own.
        const [ux, uy] = d > 0.01 ? [dx / d, dy / d] : [Math.cos(i * 2.4 + j), Math.sin(i * 2.4 + j)];
        const push = (distance - d) / 2;
        out[i] = [out[i][0] - ux * push, out[i][1] - uy * push];
        out[j] = [out[j][0] + ux * push, out[j][1] + uy * push];
      }
  return out;
}
