import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import {
  resolveThreadListStatus,
  waitsOnlyOnUserAction,
} from "@t3tools/client-runtime/state/thread-status";
import { useRouter } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";

/** Run statuses after which no agent is left to receive an answer or an approval. */
const ENDED_RUN_STATUSES: ReadonlySet<string> = new Set([
  "cancelled",
  "interrupted",
  "failed",
  "completed",
  "rolled_back",
]);

/** A thread that waits on an approval or an answer from the user.
 *  A question stays open after its run ends, as a bot's often does, and the answer starts the
 *  agent again. An approval does not: the thread shell does not say which run asked, so an
 *  approval left open after the latest run ended (for example, the server shut down) is dead. */
export function needsYou(thread: EnvironmentThreadShell): boolean {
  if (thread.archivedAt !== null) return false;
  if (thread.hasPendingUserInput) return true;
  if (!thread.hasPendingApprovals) return false;
  const runStatus = thread.latestRun?.status;
  return runStatus === undefined || !ENDED_RUN_STATUSES.has(runStatus);
}

/** Waits for something only the user can finish, such as a sign-in, that has no question to answer. */
export function waitsWithoutCard(thread: EnvironmentThreadShell): boolean {
  return thread.source.pendingRuntimeRequest?.userOnly === true || waitsOnlyOnUserAction(thread);
}

/** A thread whose agent is working right now. */
export function isMoving(thread: EnvironmentThreadShell): boolean {
  if (thread.archivedAt !== null || needsYou(thread)) return false;
  const status = resolveThreadListStatus(thread);
  return status === "working" || status === "preparing";
}

/** Hides tag markup in titles that start with "<", such as "<command-name>/compact</command-name>".
 *  Display only: the stored title is unchanged. */
export function displayTitle(title: string): string {
  if (!title.trimStart().startsWith("<")) return title;
  const cleaned = title
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > 0 ? cleaned : "Untitled thread";
}

export function threadKey(thread: Pick<EnvironmentThreadShell, "environmentId" | "id">): string {
  return `${thread.environmentId}:${thread.id}`;
}

export function projectKey(project: Pick<EnvironmentProject, "environmentId" | "id">): string {
  return `${project.environmentId}:${project.id}`;
}

export function projectKeyOfThread(
  thread: Pick<EnvironmentThreadShell, "environmentId" | "projectId">,
): string {
  return `${thread.environmentId}:${thread.projectId}`;
}

export function timeOf(iso: string | null | undefined): number {
  return iso ? Date.parse(iso) || 0 : 0;
}

/* Hidden cards. The check on a card hides that request on this device only. A thread's
   updatedAt moves when its request changes, so a new request shows its card again. */

const HIDDEN_STORAGE_KEY = "glasshouse.hiddenRequests.v1";
type HiddenMap = Readonly<Record<string, string>>;
let hiddenCache: HiddenMap | null = null;
const hiddenListeners = new Set<() => void>();

function readHidden(): HiddenMap {
  if (hiddenCache) return hiddenCache;
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(HIDDEN_STORAGE_KEY) ?? "{}");
    hiddenCache = parsed && typeof parsed === "object" ? (parsed as HiddenMap) : {};
  } catch {
    hiddenCache = {};
  }
  return hiddenCache;
}

function writeHidden(next: HiddenMap) {
  hiddenCache = next;
  try {
    window.localStorage.setItem(HIDDEN_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage can be full or blocked; the in-memory copy still hides the card this session.
  }
  for (const listener of hiddenListeners) listener();
}

function subscribeHidden(listener: () => void) {
  hiddenListeners.add(listener);
  return () => hiddenListeners.delete(listener);
}

function requestMarker(thread: EnvironmentThreadShell): string {
  return thread.pendingUserInputAt ?? thread.updatedAt;
}

export function useHiddenRequests(): HiddenMap {
  return useSyncExternalStore(subscribeHidden, readHidden, readHidden);
}

export function isHidden(hidden: HiddenMap, thread: EnvironmentThreadShell): boolean {
  return hidden[threadKey(thread)] === requestMarker(thread);
}

export function hideRequest(thread: EnvironmentThreadShell) {
  writeHidden({ ...readHidden(), [threadKey(thread)]: requestMarker(thread) });
}

export function unhideRequest(thread: EnvironmentThreadShell) {
  const { [threadKey(thread)]: _removed, ...rest } = readHidden();
  writeHidden(rest);
}

/* Glasshouse pages use the web feature slot, not the core route table, so they move through the router history. */

const SPACES_PATH = "/spaces";
let pendingSpaceFocus: string | null = null;

export function takePendingSpaceFocus(): string | null {
  const key = pendingSpaceFocus;
  pendingSpaceFocus = null;
  return key;
}

export function useGlasshouseNavigation() {
  const router = useRouter();
  return {
    openSpaces: (focusProjectKey?: string) => {
      pendingSpaceFocus = focusProjectKey ?? null;
      if (router.state.location.pathname === SPACES_PATH) {
        window.dispatchEvent(new Event("glasshouse:space-focus"));
        return;
      }
      router.history.push(SPACES_PATH);
    },
  };
}
