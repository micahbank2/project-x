import { useSyncExternalStore } from "react";

import type { Decision } from "./inbox";

/**
 * Rows the person removed or put off, kept on this device. Each holds for the question it was
 * set on: when the marker moves, the row comes back.
 */
interface PutAside {
  readonly marker: string;
  /** When it comes back, in milliseconds. Absent: only with something new. */
  readonly until?: number;
  readonly reason?: string;
}
type PutAsideMap = Readonly<Record<string, PutAside>>;

const STORAGE_KEY = "project-x.home.put-aside.v1";
const KEEP = 300;
let current: PutAsideMap | null = null;
const listeners = new Set<() => void>();

function read(): PutAsideMap {
  if (current) return current;
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
    current = parsed && typeof parsed === "object" ? (parsed as PutAsideMap) : {};
  } catch {
    current = {};
  }
  return current;
}

function write(next: PutAsideMap) {
  current = Object.fromEntries(Object.entries(next).slice(-KEEP));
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

export const usePutAside = () => useSyncExternalStore(subscribe, read, read);

export function isPutAside(map: PutAsideMap, decision: Decision, now: number): boolean {
  const entry = map[decision.key];
  if (entry === undefined || entry.marker !== decision.marker) return false;
  return entry.until === undefined || entry.until > now;
}

/** 8 in the morning, tomorrow. */
export function tomorrowMorning(now = new Date()): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 8).getTime();
}

export function putAside(decision: Decision, entry: Omit<PutAside, "marker">) {
  const { [decision.key]: _old, ...rest } = read();
  write({ ...rest, [decision.key]: { ...entry, marker: decision.marker } });
}

export function bringBack(key: string) {
  const { [key]: _removed, ...rest } = read();
  write(rest);
}
