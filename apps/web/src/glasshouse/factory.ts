import type { EnvironmentId, ModelSelection, ProjectId, ThreadId } from "@t3tools/contracts";
import {
  type FactoryRole,
  factoryRoleOf,
  type FactorySetup,
  type TaskAgent,
  type TaskAgentRun,
} from "@t3tools/tasks-contracts/v1";

import { type Decision, type EnvironmentTasks, isChecking } from "./inbox";

type TaskListItem = EnvironmentTasks["tasks"][number];
type Worker = Pick<
  TaskAgent,
  "id" | "name" | "enabled" | "archivedAt" | "projectId" | "startStatuses" | "startTags"
>;
type Run = Pick<TaskAgentRun, "taskId" | "agentId" | "threadId" | "startedAt" | "completedAt">;

export interface JobCard {
  readonly task: TaskListItem;
  /** Who is on it, or who will be. Null when no worker takes it. */
  readonly worker: string | null;
  readonly role: FactoryRole | null;
  /** When the worker on it now started. */
  readonly startedAt: string | null;
  /** The chat of the worker on it now. */
  readonly threadId: ThreadId | null;
  /** The worker that will take it is busy with another job. */
  readonly behind: boolean;
}

export interface Board {
  readonly queued: ReadonlyArray<JobCard>;
  readonly building: ReadonlyArray<JobCard>;
  readonly checking: ReadonlyArray<JobCard>;
  readonly needsYou: ReadonlyArray<Decision>;
  /** Jobs a worker is on right now. */
  readonly working: number;
}

const status = (task: TaskListItem) => task.status.trim().toLowerCase();

const startsAt = (worker: Worker, task: TaskListItem) =>
  worker.startStatuses.some((entry) => entry.trim().toLowerCase() === status(task));

const takes = (worker: Worker, task: TaskListItem) =>
  worker.enabled &&
  worker.archivedAt === null &&
  (worker.projectId === null || worker.projectId === task.projectId) &&
  // A checking step belongs to the one who starts there, whatever tags the job has.
  (isChecking(task)
    ? factoryRoleOf(worker.id) !== "builder" && startsAt(worker, task)
    : worker.startTags.length > 0) &&
  worker.startTags.every((tag) => task.tags.includes(tag));

/** One project's open jobs by where they stand. What waits on the person is never in two places. */
export function boardOf(input: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly tasks: ReadonlyArray<TaskListItem>;
  readonly decisions: ReadonlyArray<Decision>;
  readonly workers: ReadonlyArray<Worker>;
  readonly runs: ReadonlyArray<Run>;
}): Board {
  const needsYou = input.decisions.filter((decision) =>
    decision.source === "task"
      ? decision.environmentId === input.environmentId &&
        decision.task.projectId === input.projectId
      : decision.thread.environmentId === input.environmentId &&
        decision.thread.projectId === input.projectId,
  );
  const waiting = new Set(
    needsYou.flatMap((decision) => (decision.source === "task" ? [decision.task.id] : [])),
  );
  const active = input.runs.filter((run) => run.completedAt === null);
  const cards = input.tasks
    .filter(
      (task) =>
        task.projectId === input.projectId && task.archivedAt === null && !waiting.has(task.id),
    )
    .map((task): JobCard => {
      const run = active.find((entry) => entry.taskId === task.id);
      const worker =
        input.workers.find((entry) =>
          run === undefined ? takes(entry, task) : entry.id === run.agentId,
        ) ?? null;
      return {
        task,
        worker: worker?.name ?? null,
        role: worker && factoryRoleOf(worker.id),
        startedAt: run?.startedAt ?? null,
        threadId: run?.threadId ?? null,
        behind: run === undefined && active.some((entry) => entry.agentId === worker?.id),
      };
    });
  const checking = cards.filter(({ task }) => isChecking(task));
  const building = cards.filter(
    (card) =>
      !checking.includes(card) && (card.startedAt !== null || status(card.task) === "in progress"),
  );
  return {
    queued: cards.filter((card) => !checking.includes(card) && !building.includes(card)),
    building,
    checking,
    needsYou,
    working: cards.filter((card) => card.startedAt !== null).length,
  };
}

type Look = Pick<TaskAgentRun, "agentId" | "startedAt" | "status">;

/** Who looked at a finished job since a worker last changed it, in words for the person. */
export function whoLooked(runs: ReadonlyArray<Look>): string {
  const newest = runs.toSorted((a, b) => b.startedAt.localeCompare(a.startedAt));
  const change = newest.findIndex((run) => factoryRoleOf(run.agentId) === "builder");
  const roles = newest
    .slice(0, change === -1 ? undefined : change)
    .filter((run) => run.status === "completed")
    .map((run) => factoryRoleOf(run.agentId));
  const checked = roles.includes("checker");
  if (roles.includes("tester"))
    return checked
      ? "A checker read it and a tester tried it before it came to you."
      : "A tester tried it before it came to you. Nobody else read it.";
  return checked
    ? "A checker read it before it came to you. Nobody tried it out."
    : "No second worker looked at this.";
}

/** Jobs that were finished since midnight and need nothing more, the newest first. */
export function doneToday(
  tasks: ReadonlyArray<TaskListItem>,
  unadded: ReadonlySet<TaskListItem["id"]>,
  now: number,
): ReadonlyArray<TaskListItem> {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  return tasks
    .filter((task) => !unadded.has(task.id) && Date.parse(task.triggerChangedAt) >= midnight)
    .toSorted((a, b) => b.triggerChangedAt.localeCompare(a.triggerChangedAt));
}

/** A checker on every job, and a tester on all but the small ones. New ideas start with it, and any
 * other project is offered it. */
export const suggestedSetup = (model: ModelSelection): FactorySetup => ({
  check: ["small", "everyday", "careful"],
  test: ["everyday", "careful"],
  models: { builder: null, checker: model, tester: model },
});
