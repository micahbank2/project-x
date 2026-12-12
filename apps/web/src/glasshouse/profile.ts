import { useSyncExternalStore } from "react";

/** The name Home greets you by. Saved on this device only; empty means no name. */
const NAME_KEY = "glasshouse.displayName.v1";
const NAME_EVENT = "glasshouse:display-name";

function readName(): string {
  try {
    return window.localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

function subscribeName(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === NAME_KEY) onChange();
  };
  window.addEventListener(NAME_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(NAME_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function useDisplayName(): string {
  return useSyncExternalStore(subscribeName, readName, () => "");
}

export function setDisplayName(name: string): void {
  const trimmed = name.trim();
  try {
    if (trimmed) window.localStorage.setItem(NAME_KEY, trimmed);
    else window.localStorage.removeItem(NAME_KEY);
  } catch {
    // Storage can be unavailable; the greeting then shows no name.
  }
  window.dispatchEvent(new Event(NAME_EVENT));
}
