"use client";

import { useSyncExternalStore } from "react";

/**
 * Text widths for labels that are printed whole or not at all (a stream's name, flag and head).
 * Measured on a canvas in the page's own faces; the server and the first render after hydration
 * measure nothing (version 0), and every web font that finishes loading measures again.
 */
let context: CanvasRenderingContext2D | null = null;
const widths = new Map<string, number>();
let version = 0;
let started = false;
const listeners = new Set<() => void>();

function changed() {
  widths.clear();
  version++;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!started) {
    started = true;
    document.fonts.ready.then(changed);
    document.fonts.addEventListener("loadingdone", changed);
  }
  return () => listeners.delete(listener);
}

/** 0 until the page's fonts are ready to measure (always 0 on the server), then a number that grows. */
export const useFontsVersion = () =>
  useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );

/** The CSS font of an element, as a canvas reads it: style, weight, size and family. */
export function fontOf(el: Element | null): string | null {
  if (!el) return null;
  const s = getComputedStyle(el);
  return `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
}

/** The width of `text` set in `font`, in CSS pixels. */
export function textWidth(text: string, font: string): number {
  const key = `${font}\u0000${text}`;
  let width = widths.get(key);
  if (width === undefined) {
    context ??= document.createElement("canvas").getContext("2d");
    if (!context) return 0;
    context.font = font;
    width = context.measureText(text).width;
    widths.set(key, width);
  }
  return width;
}

/**
 * The faces of a stream's name and head, as canvas fonts. The sizes are those of `.stream-name` and
 * `.stream-head` in globals.css: Caslon italic and upright in English, Markazi Text in Persian.
 */
export function streamFonts(locale: "en" | "fa"): { name: string; head: string } {
  const root = getComputedStyle(document.documentElement);
  if (locale === "fa") {
    const markazi = `${root.getPropertyValue("--font-markazi")}, serif`;
    return { name: `normal 500 13.5px ${markazi}`, head: `normal 400 13.5px ${markazi}` };
  }
  const caslon = `${root.getPropertyValue("--font-caslon-text")}, Georgia, serif`;
  return { name: `italic 400 11.5px ${caslon}`, head: `normal 400 11.5px ${caslon}` };
}
