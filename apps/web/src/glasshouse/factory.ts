import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import type { TaskAgent, TaskAgentRun } from "@t3tools/tasks-contracts/v1";

import type { Decision, EnvironmentTasks } from "./inbox";

type TaskListItem = EnvironmentTasks["tasks"][number];
type Worker = Pick<
  TaskAgent,
  "id" | "name" | "enabled" | "archivedAt" | "projectId" | "startStatuses" | "startTags"
>;
type Run = Pick<TaskAgentRun, "taskId" | "agentId" | "startedAt" | "completedAt">;

export interface JobCard {
  readonly task: TaskListItem;
  /** Who is on it, or who will be. Null when no worker takes it. */
  readonly worker: string | null;
  /** When the worker on it now started. */
  readonly startedAt: string | null;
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

const takes = (worker: Worker, task: TaskListItem) =>
  worker.enabled &&
  worker.archivedAt === null &&
  (worker.projectId === null || worker.projectId === task.projectId) &&
  worker.startTags.length > 0 &&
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
        startedAt: run?.startedAt ?? null,
        behind: run === undefined && active.some((entry) => entry.agentId === worker?.id),
      };
    });
  const checking = cards.filter(({ task }) => status(task) === "in review");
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
