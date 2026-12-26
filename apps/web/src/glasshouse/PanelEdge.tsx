import { type CSSProperties, type KeyboardEvent, useSyncExternalStore } from "react";

import { useResizeDrag } from "../hooks/useResizeDrag";
import { cn } from "../lib/utils";

const WIDTH = "--panel-width";
const STEP = 16;
const STORAGE_KEY = "project-x.panels.v1";

type Widths = Readonly<Record<string, number>>;
let current: Widths | null = null;
const listeners = new Set<() => void>();

function read(): Widths {
  if (current) return current;
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
    current = parsed && typeof parsed === "object" ? (parsed as Widths) : {};
  } catch {
    current = {};
  }
  return current;
}

function write(name: string, width: number | null) {
  const { [name]: _old, ...rest } = read();
  current = width === null ? rest : { ...rest, [name]: width };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Without storage it still holds until the app closes.
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export interface PanelWidth {
  /** For the panel, whose width class reads `--panel-width` with its usual width as fallback. */
  readonly style: CSSProperties | undefined;
  readonly set: (width: number | null) => void;
}

/** The width the person gave a panel, kept on this device. */
export function usePanelWidth(name: string): PanelWidth {
  const width = useSyncExternalStore(subscribe, read, read)[name];
  return {
    style:
      typeof width === "number" && Number.isFinite(width)
        ? ({ [WIDTH]: `${width}px` } as CSSProperties)
        : undefined,
    set: (next) => write(name, next),
  };
}

/**
 * The draggable edge between a panel and the content that takes the rest of the row. It is their
 * sibling, so neither one's scrolling moves it. A double click brings back the usual width.
 */
export function PanelEdge(props: {
  readonly panel: PanelWidth;
  /** Which neighbor is the panel. */
  readonly of: "previous" | "next";
  readonly label?: string;
  /** The least the panel and the rest keep, in pixels. */
  readonly min: number;
  readonly rest: number;
  readonly className?: string;
}) {
  const { panel, min } = props;
  const measure = (edge: HTMLElement) => {
    const [host, rest] =
      props.of === "previous"
        ? [edge.previousElementSibling, edge.nextElementSibling]
        : [edge.nextElementSibling, edge.previousElementSibling];
    if (!(host instanceof HTMLElement) || !(rest instanceof HTMLElement)) return null;
    const width = host.offsetWidth;
    // Past the content's least width, a panel further on gives way when its styles let it shrink.
    const further = [...(edge.parentElement?.children ?? [])].reduce((room, other) => {
      if (other === host || other === rest || !(other instanceof HTMLElement)) return room;
      const { flexShrink, minWidth } = getComputedStyle(other);
      const least = Number.parseFloat(minWidth);
      return flexShrink === "0" || Number.isNaN(least)
        ? room
        : room + Math.max(0, other.offsetWidth - least);
    }, 0);
    const max = Math.max(min, width + rest.offsetWidth - props.rest + further);
    const rightToLeft = getComputedStyle(edge).direction === "rtl";
    return {
      host,
      width,
      max,
      edge: (props.of === "previous") === rightToLeft ? ("left" as const) : ("right" as const),
    };
  };
  const drag = useResizeDrag<HTMLDivElement>((event) => {
    const found = measure(event.currentTarget);
    if (found === null) return null;
    const { host, width, max, edge } = found;
    const before = host.style.getPropertyValue(WIDTH);
    return {
      width,
      edge,
      bounds: { min, max },
      resize(next) {
        host.style.setProperty(WIDTH, `${next}px`);
        return next;
      },
      finish(next, moved) {
        if (moved) panel.set(Math.round(next));
        else if (before) host.style.setProperty(WIDTH, before);
        else host.style.removeProperty(WIDTH);
      },
    };
  });
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const found = measure(event.currentTarget);
    if (found === null) return;
    event.preventDefault();
    const wider = (event.key === "ArrowRight") === (found.edge === "right");
    panel.set(Math.max(min, Math.min(found.max, found.width + (wider ? STEP : -STEP))));
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={props.label ?? "Resize the list"}
      tabIndex={0}
      className={cn("group relative z-20 w-0 shrink-0 self-stretch outline-none", props.className)}
      onKeyDown={onKeyDown}
      onDoubleClick={() => panel.set(null)}
      ref={drag.ref}
      onPointerDown={drag.onPointerDown}
      onPointerMove={drag.onPointerMove}
      onPointerUp={drag.onPointerUp}
      onPointerCancel={drag.onPointerCancel}
      onLostPointerCapture={drag.onLostPointerCapture}
    >
      <span className="absolute inset-y-0 -left-1.5 w-3 cursor-col-resize touch-none" />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 -left-px w-0.5 bg-transparent transition-colors duration-150 group-hover:bg-foreground/25 group-focus-visible:bg-primary/60 group-active:bg-primary/60"
      />
    </div>
  );
}
