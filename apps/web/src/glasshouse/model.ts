import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { waitsOnlyOnUserAction } from "@t3tools/client-runtime/state/thread-status";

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

/** An agent that may only plan ended its turn. It builds nothing until the person answers. */
export function planWaits(thread: EnvironmentThreadShell): boolean {
  return (
    thread.archivedAt === null &&
    thread.settledAt === null &&
    thread.interactionMode === "plan" &&
    thread.latestRun?.status === "completed"
  );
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

export function timeOf(iso: string | null | undefined): number {
  return iso ? Date.parse(iso) || 0 : 0;
}
