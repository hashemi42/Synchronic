"use client";

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { formatNumber, type CalendarLocale } from "@/lib/calendar";
import { LANE_CODES, LANE_HUES } from "@/lib/lane-colors";
import type { BorderFeature, BorderMap } from "@/lib/map/topology";
import { RANGE } from "@/lib/time";
import { clampView, fitBox, OLD_WORLD, placeLabels, spreadPins, unionBox, WORLD, zoomAt, type Box, type Insets, type LabelInput, type Size, type Viewport } from "./viewport";

export type FeatureInfo = {
  name: string;
  /** The name printed on the land: the country's, where the state's says little without its lane ("Third Republic"). */
  label: string;
  /** The lane it is drawn as part of, when that lane is on the chart. */
  lane: string | null;
  /** How it is drawn: a country's own state counts as land overseas on the lane that ruled it. */
  look: "core" | "beside" | "dependency" | "member" | "disputed" | "other";
  /** The country of the chart it belongs to, on a lane or not. */
  country: string | null;
  countryName: string | null;
  relation: string | null;
  ruler: string | null;
  years: string | null;
  /** Before the chart begins: who reigned, from the curated list of old rulers. */
  reign?: { name: string; title: string; years: string } | null;
};
export type Pin = { id: string; name: string; at: [number, number]; number: number };

/** `narrow`: only on a phone, where the panel would cover the state just tapped. */
export type Focus = { key: string; box: Box; narrow?: boolean };

type Props = {
  map: BorderMap | null;
  land: string | null;
  today: BorderMap | null;
  lanes: string[];
  selected: string | null;
  info: (feature: BorderFeature) => FeatureInfo;
  /** Shorter names of a lane, for when its state's name does not fit: "United Kingdom". */
  shortName: (country: string) => string;
  pins: Pin[];
  activePin: string | null;
  /** Bring this place into view when it changes. */
  focus: Focus | null;
  /** The panel is open: on a wide window it covers the end side. */
  panel: boolean;
  locale: CalendarLocale;
  onSelect: (feature: BorderFeature | null) => void;
  onAdd: (country: string) => void;
  onPin: (id: string) => void;
  children?: ReactNode;
};

/** "Kingdom of England" → "England", "امپراتوری عثمانی" → "عثمانی": where the whole name has no room. */
const plainName = (name: string) =>
  /Holy|مقدس/.test(name) ? name : name.replace(/^(Kingdom|Duchy|Grand Duchy|Principality|Grand Principality|County|Sultanate|Khanate|Emirate|Tsardom) of |( Kingdom| Dynasty| Sultanate| Khanate)$/g, "").replace(/^(امپراتوری|شاهنشاهی|پادشاهی|دودمان) (?!نخست|دوم|روم )/, "");

const PAN = 60;

/** Room kept clear around the lanes' lands for the top bar and the dock, which float over the map. */
const NARROW: Insets = { left: 16, right: 16, top: 76, bottom: 164 };
const WIDE: Insets = { left: 48, right: 48, top: 84, bottom: 132 };
const PANEL = 376;

export function MapPlate(props: Props) {
  const { map, land, today, lanes, selected, info, shortName, pins, activePin, focus, panel, locale, onSelect, onAdd, onPin, children } = props;
  const t = useTranslations("map");
  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  // Null until the reader moves the map: it then follows the lanes, and any change of the window.
  const [moved, setMoved] = useState<Viewport | null>(null);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const insets = size.width < 640 ? NARROW : WIDE;
  const uid = useId().replaceAll(":", "");
  const hintId = `${uid}-hint`;

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The lanes' lands, as they were when the lanes were chosen: moving the year does not move the map.
  const lanesKey = lanes.join();
  const [home, setHome] = useState<{ key: string; box: Box } | null>(null);
  if (map && home?.key !== lanesKey) {
    const boxes: Box[] = map.features.filter((f) => f.role === "core" && f.country && lanes.includes(f.country)).map((f) => f.box);
    if (map.year < RANGE.from && boxes.length < lanes.length) boxes.push(OLD_WORLD);
    setHome({ key: lanesKey, box: unionBox(boxes) ?? WORLD });
    if (home) setMoved(null);
  }
  const fitLanes = useMemo(() => fitBox(home?.box ?? WORLD, size, insets, 9), [home, size, insets]);
  const view = moved ? clampView(moved, size) : fitLanes;

  // The latest view, for listeners and for moves in steps.
  const latest = useRef({ view, size });
  useEffect(() => {
    latest.current = { view, size };
  });
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const glide = useCallback((to: Viewport) => {
    cancelAnimationFrame(frame.current);
    const from = latest.current.view;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setMoved(to);
      return;
    }
    const began = performance.now();
    const step = (now: number) => {
      const p = Math.min((now - began) / 380, 1);
      const e = 1 - (1 - p) ** 3;
      // The scale grows by a steady ratio; the offsets follow it, so the ground does not swing.
      const k = from.k * (to.k / from.k) ** e;
      const s = to.k === from.k ? e : (k - from.k) / (to.k - from.k);
      setMoved({ k, x: from.x + (to.x - from.x) * s, y: from.y + (to.y - from.y) * s });
      if (p < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, []);

  const focusKey = focus?.key ?? null;
  const focusOn = useRef(focus);
  const room = useRef(insets);
  useEffect(() => {
    focusOn.current = focus;
    // On a phone the panel is a sheet over the lower 45% of the map, above the dock.
    room.current = !panel ? insets : size.width < 640 ? { ...insets, bottom: size.height * 0.45 + 172 } : locale === "fa" ? { ...insets, left: PANEL } : { ...insets, right: PANEL };
  });
  useEffect(() => {
    if (!focusKey || !focusOn.current) return;
    const { size: s, view: v } = latest.current;
    const { box, narrow } = focusOn.current;
    if (narrow && s.width >= 640) return;
    const insets = room.current;
    const target = fitBox(box, s, insets, Math.max(v.k, 5));
    // Already in plain sight: the map stays where the reader put it.
    const [x0, y0, x1, y1] = [box[0] * v.k + v.x, box[1] * v.k + v.y, box[2] * v.k + v.x, box[3] * v.k + v.y];
    if (x0 >= insets.left && x1 <= s.width - insets.right && y0 >= insets.top && y1 <= s.height - insets.bottom && (x1 - x0 > 24 || y1 - y0 > 24 || box[0] === box[2])) return;
    glide(target);
  }, [focusKey, glide]);

  const zoomBy = (factor: number) =>
    glide(zoomAt(view, factor, insets.left + (size.width - insets.left - insets.right) / 2, size.height / 2, size));

  // MA-8: drag to pan, pinch or scroll to zoom: the map fills the window, so there is no page to scroll. Listeners are native, so they may refuse the page's own zoom.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const surface = el.querySelector<SVGSVGElement>("[data-map-surface]")!;
    const at = (e: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top] as const;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cancelAnimationFrame(frame.current);
      const [x, y] = at(e);
      setMoved(zoomAt(latest.current.view, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : e.ctrlKey ? 0.006 : 0.0018)), x, y, latest.current.size));
    };
    const pointers = new Map<number, readonly [number, number]>();
    let start: { view: Viewport; points: (readonly [number, number])[] } | null = null;
    let far = false;
    const restart = () => (start = pointers.size > 0 ? { view: latest.current.view, points: [...pointers.values()] } : null);
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      cancelAnimationFrame(frame.current);
      if (pointers.size === 0) far = false;
      pointers.set(e.pointerId, at(e));
      restart();
    };
    const onMove = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId) || !start) return;
      pointers.set(e.pointerId, at(e));
      const points = [...pointers.values()];
      const middle = (p: (readonly [number, number])[]) => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
      const [ax, ay] = middle(start.points);
      const [bx, by] = middle(points);
      if (!far && points.length === 1 && Math.hypot(bx - ax, by - ay) < 5) return;
      if (!far) {
        far = true;
        setDragging(true);
        setHover(null);
        // Captured only once it is a drag, so that a click still lands on the state under it.
        for (const id of pointers.keys()) surface.setPointerCapture(id);
      }
      let next: Viewport = { ...start.view, x: start.view.x + bx - ax, y: start.view.y + by - ay };
      if (points.length === 2 && start.points.length === 2) {
        const spread = (p: (readonly [number, number])[]) => Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]);
        next = zoomAt(next, spread(points) / Math.max(spread(start.points), 1), bx, by, latest.current.size);
      }
      setMoved(clampView(next, latest.current.size));
    };
    const onUp = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      restart();
      if (pointers.size === 0) setDragging(false);
    };
    // The click that ends a drag selects nothing.
    const onClick = (e: MouseEvent) => {
      if (far) e.stopPropagation();
      far = false;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    surface.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    surface.addEventListener("click", onClick, true);
    return () => {
      el.removeEventListener("wheel", onWheel);
      surface.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      surface.removeEventListener("click", onClick, true);
    };
  }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const pan = { ArrowLeft: [PAN, 0], ArrowRight: [-PAN, 0], ArrowUp: [0, PAN], ArrowDown: [0, -PAN] }[e.key];
    if (pan) setMoved(clampView({ ...view, x: view.x + pan[0], y: view.y + pan[1] }, size));
    else if (e.key === "+" || e.key === "=") zoomBy(1.6);
    else if (e.key === "-" || e.key === "_") zoomBy(1 / 1.6);
    else if (e.key === "0") glide(fitLanes);
    else return;
    e.preventDefault();
  };

  const byId = useMemo(() => new Map(map?.features.map((f) => [f.id, f])), [map]);
  const infos = useMemo(() => new Map(map?.features.map((f) => [f.id, info(f)])), [map, info]);
  const featureAt = (target: EventTarget) => byId.get((target as Element).closest?.("[data-feature]")?.getAttribute("data-feature") ?? "") ?? null;
  const hovered = hover ? byId.get(hover.id) : undefined;
  const hoveredInfo = hovered ? infos.get(hovered.id) : undefined;

  const spots = useMemo(() => spreadPins(pins.map((p) => [p.at[0] * view.k + view.x, p.at[1] * view.k + view.y]), 23), [pins, view]);
  const labels = useMemo(() => {
    if (!map || size.width === 0) return [];
    const inputs = map.features.map((f): LabelInput & { order: number } => {
      const i = infos.get(f.id)!;
      const main = i.look === "core";
      // An old state never goes by the name of today's country: the Ottomans are not "Turkey".
      const texts = map.year < RANGE.from ? [...new Set([i.label, plainName(i.label)])] : main ? [...new Set([i.label, shortName(i.lane!), LANE_CODES[i.lane!] ?? shortName(i.lane!)])] : [i.label];
      return {
        id: f.id,
        texts,
        at: f.label,
        size: main ? 13.5 : 11,
        strong: main,
        order: (f.id === selected ? -2000 : main ? -1000 : i.lane ? -500 : 0) + f.rank,
      };
    });
    return placeLabels(inputs.sort((a, b) => a.order - b.order), view, size, locale === "fa" ? 0.5 : 0.56, spots.map(([x, y]) => [x - 11, y - 11, x + 11, y + 11]));
  }, [map, infos, shortName, selected, view, size, locale, spots]);

  const active = pins.findIndex((p) => p.id === activePin);
  const drawn = selected ? byId.get(selected) : undefined;

  return (
    <div
      ref={root}
      role="group"
      tabIndex={0}
      aria-label={t("label")}
      aria-describedby={hintId}
      onKeyDown={(e) => e.target === e.currentTarget && onKeyDown(e)}
      data-map
      data-snapshot={map?.year}
      className="map-sea relative h-full w-full overflow-hidden focus-visible:-outline-offset-4"
    >
      <p id={hintId} hidden>
        {t("hint")}
      </p>
      {/* The drawing is for the eye and the pointer; the panel lists the same states and events as text (A-8). */}
      <svg
        data-map-surface
        aria-hidden="true"
        width="100%"
        height="100%"
        className={`absolute inset-0 touch-none select-none ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
        onPointerMove={(e) => {
          if (dragging || e.pointerType === "touch") return;
          const f = featureAt(e.target);
          const r = e.currentTarget.getBoundingClientRect();
          setHover(f ? { id: f.id, x: e.clientX - r.left, y: e.clientY - r.top } : null);
        }}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => {
          const pin = (e.target as Element).closest("[data-pin]")?.getAttribute("data-pin");
          if (pin) return onPin(pin);
          const f = featureAt(e.target);
          // A finger has no hover, and on a phone the panel is further down: the tap answers on the map.
          if (f && (e.nativeEvent as unknown as globalThis.PointerEvent).pointerType === "touch") {
            const r = e.currentTarget.getBoundingClientRect();
            setHover({ id: f.id, x: e.clientX - r.left, y: e.clientY - r.top });
          }
          const country = f && infos.get(f.id)?.country;
          if (e.shiftKey && country) onAdd(country);
          else onSelect(f);
        }}
        onDoubleClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          glide(zoomAt(view, 2, e.clientX - r.left, e.clientY - r.top, size));
        }}
      >
        <defs>
          {[...lanes, "none"].map((id) => (
            <pattern key={id} id={`${uid}-hatch-${id}`} data-country={id} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform={`scale(${1 / view.k}) rotate(45)`}>
              <rect width="5" height="5" className={id === "none" ? "map-hatch-none" : "map-hatch-ground"} />
              <path d="M0 0V5" strokeWidth="2.2" className={id === "none" ? "stroke-ink-3" : "map-hatch-line"} />
            </pattern>
          ))}
        </defs>
        {size.width > 0 && (
          <g transform={`matrix(${view.k} 0 0 ${view.k} ${view.x} ${view.y})`}>
            {land && <path d={land} className="map-land" />}
            {map && <States map={map} infos={infos} hatch={`${uid}-hatch`} />}
            {today && (
              <g className="map-today">
                {today.features
                  .filter((f) => f.role === "core" && f.country && lanes.includes(f.country))
                  .map((f) => (
                    <path key={f.id} d={f.path} data-country={f.country} />
                  ))}
              </g>
            )}
            {hovered && hovered !== drawn && <path d={hovered.path} className="map-hover" />}
            {drawn && <path d={drawn.path} data-country={infos.get(drawn.id)?.lane ?? undefined} className="map-selected" />}
          </g>
        )}
        <g className="pointer-events-none">
          {labels.map((l) => (
            <text key={l.id} x={l.x} y={l.y} fontSize={l.size} dy="0.32em" textAnchor="middle" className={l.strong ? "map-name map-name-lane" : "map-name"}>
              {l.text}
            </text>
          ))}
        </g>
        {pins.map((pin, i) => (
          <g key={pin.id} data-pin={pin.id} transform={`translate(${spots[i][0]} ${spots[i][1]})`} className={`map-pin cursor-pointer ${pin.id === activePin ? "map-pin-on" : ""}`}>
            <title>{pin.name}</title>
            <circle r="14" fill="transparent" />
            <circle r="10" className="map-pin-disc" />
            <text dy="0.35em" textAnchor="middle">
              {formatNumber(pin.number, locale)}
            </text>
          </g>
        ))}
      </svg>

      {hover && hoveredInfo && !dragging && hovered !== drawn && (
        <div
          aria-hidden="true"
          data-map-tooltip
          data-country={hoveredInfo.country ?? undefined}
          style={{ left: Math.min(hover.x + 14, Math.max(size.width - 264, 0)), top: hover.y > size.height - 130 ? hover.y - 14 : hover.y + 18 }}
          className={`pointer-events-none absolute z-20 max-w-64 rounded-lg border border-hairline bg-surface px-3 py-2 text-xs text-ink-2 shadow-float ${hover.y > size.height - 130 ? "-translate-y-full" : ""}`}
        >
          <p dir="auto" className="font-semibold text-[1.0625rem] leading-tight text-ink">{hoveredInfo.name}</p>
          {hoveredInfo.relation ? <p>{hoveredInfo.relation}</p> : hoveredInfo.countryName && !hoveredInfo.name.includes(hoveredInfo.countryName) && <p>{hoveredInfo.countryName}</p>}
          {hoveredInfo.ruler && <p className="mt-0.5 font-medium text-ink">{hoveredInfo.ruler}</p>}
          {hoveredInfo.years && <p className="year">{hoveredInfo.years}</p>}
          {hoveredInfo.country && !hoveredInfo.lane && !lanes.includes(hoveredInfo.country) && <p className="mt-1 text-2xs text-ink-3">{t("shiftClick")}</p>}
        </div>
      )}

      {active >= 0 && !dragging && (
        <p
          aria-hidden="true"
          style={{ left: spots[active][0], top: spots[active][1] + 15 }}
          className="font-semibold pointer-events-none absolute z-10 max-w-48 -translate-x-1/2 rounded-lg border border-hairline bg-surface px-2 py-1 shadow-float text-center text-sm leading-tight"
        >
          {pins[active].name}
        </p>
      )}

      <div role="group" aria-label={t("controls")} className={`absolute start-3 bottom-40 z-10 flex flex-col rounded-full bg-surface p-0.5 shadow-float sm:start-5 sm:bottom-5 ${panel ? "max-sm:hidden" : ""}`}>
        <Tool label={t("zoomIn")} onClick={() => zoomBy(1.6)} d="M8 3v10M3 8h10" />
        <Tool label={t("zoomOut")} onClick={() => zoomBy(1 / 1.6)} d="M3 8h10" />
      </div>
      {children}
    </div>
  );
}

function Tool({ label, d, onClick }: { label: string; d: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="flex size-10 items-center justify-center rounded-full text-ink-2 hover:bg-fill hover:text-ink focus-visible:z-10 sm:size-9">
      <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
        <path d={d} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/** The states, redrawn only when the snapshot, the lanes or the year's names change: never while the map moves. */
const States = memo(function States({ map, infos, hatch }: { map: BorderMap; infos: Map<string, FeatureInfo>; hatch: string }) {
  return (
    <g>
      {map.features.map((f) => {
        const { lane: drawnAs, look } = infos.get(f.id)!;
        const lane = drawnAs ?? undefined;
        const hue = f.hue ?? (map.year < RANGE.from && f.country ? LANE_HUES[f.country] : undefined);
        const tinted = !lane && hue !== undefined;
        const hatched = look === "dependency" || look === "disputed";
        return (
          <path
            key={f.id}
            d={f.path}
            fillRule="evenodd"
            data-feature={f.id}
            data-country={lane}
            data-role={look}
            data-tint={tinted || undefined}
            style={hatched ? { fill: `url(#${hatch}-${lane ?? "none"})` } : tinted ? ({ "--hue": hue } as CSSProperties) : undefined}
            className="map-state"
          />
        );
      })}
    </g>
  );
});
