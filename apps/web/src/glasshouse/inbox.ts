import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts";
import { JOB_TAG_PREFIX, type TaskPageResult } from "@t3tools/tasks-contracts/v1";

import { displayTitle, needsYou, planWaits, threadKey, timeOf, waitsWithoutCard } from "./model";

type TaskListItem = TaskPageResult["tasks"][number];

/** One thing only the person can settle, from a chat or from a worker's task. */
export type Decision = DecisionFacts &
  (
    | { readonly source: "chat"; readonly thread: EnvironmentThreadShell }
    | {
        readonly source: "task";
        readonly environmentId: EnvironmentId;
        readonly task: TaskListItem;
      }
  );

interface DecisionFacts {
  readonly key: string;
  readonly title: string;
  readonly projectTitle: string | null;
  readonly kind: DecisionKind;
  readonly since: number;
  /** Queued tasks that start only after this one moves. */
  readonly jobsWaiting: number;
  /** Changes when there is something new to settle, so a removed row comes back for it. */
  readonly marker: string;
}

/** `plan`: a plan that nobody builds yet. `ok`: allow a step. `question`: an answer. `only-you`: a sign-in and the like. `stuck` and `stopped`: a worker
 * that asked for help, and one whose run failed. `check`: finished work. */
export type DecisionKind = "plan" | "ok" | "question" | "only-you" | "stuck" | "stopped" | "check";

export type DecisionGroup = "first" | "check" | "later";

export interface EnvironmentTasks {
  readonly environmentId: EnvironmentId;
  readonly tasks: ReadonlyArray<TaskListItem>;
  /** Done jobs whose work the project does not have yet. */
  readonly unadded: ReadonlySet<TaskListItem["id"]>;
}

const status = (task: Pick<TaskListItem, "status">) => task.status.trim().toLowerCase();
const TASK_KINDS: Readonly<Record<string, DecisionKind>> = {
  "needs you": "question",
  blocked: "stuck",
  failed: "stopped",
  "to verify": "check",
  // Installs from before the current statuses.
  "needs review": "check",
};
/** Another worker looks at the job before the person does. */
export const isChecking = (task: Pick<TaskListItem, "status">) =>
  ["in review", "testing"].includes(status(task));

/** A worker that was just handed a job has this long to start on it. */
const HANDOVER = 60_000;

/**
 * A job still marked as worked on after its worker was cut off, such as when the app closed.
 * Nothing starts it again by itself.
 */
export function isAbandoned(
  task: Pick<TaskListItem, "status" | "latestRunStatus" | "updatedAt">,
  now: number,
): boolean {
  const run = task.latestRunStatus;
  const checking = isChecking(task);
  return (
    (checking || status(task) === "in progress") &&
    typeof run === "string" &&
    run !== "running" &&
    // Between two steps the last worker is done and the next one may wait for its turn.
    !(checking && run === "completed") &&
    !run.startsWith("finalizing:") &&
    now - timeOf(task.updatedAt) > HANDOVER
  );
}

const WAITING_STATUSES = new Set(["queued", "backlog"]);
const ACTIVE_STATUSES = new Set(["to do", "in progress"]);

/**
 * Queued tasks held up by a task: they share its worker's tag, and nothing else with that tag is
 * running or about to. A worker takes one task at a time, so its queue waits with it.
 */
export function jobsWaitingOn(task: TaskListItem, all: ReadonlyArray<TaskListItem>): number {
  const tags = task.tags.filter(
    (tag) =>
      !tag.startsWith(JOB_TAG_PREFIX) &&
      !all.some(
        (other) =>
          other.id !== task.id && ACTIVE_STATUSES.has(status(other)) && other.tags.includes(tag),
      ),
  );
  if (tags.length === 0) return 0;
  return all.filter(
    (other) =>
      other.id !== task.id &&
      WAITING_STATUSES.has(status(other)) &&
      other.tags.some((tag) => tags.includes(tag)),
  ).length;
}

export function groupOf(
  decision: Pick<Decision, "kind" | "jobsWaiting"> & { readonly live: boolean },
): DecisionGroup {
  if (decision.kind === "check") return "check";
  return decision.live || decision.jobsWaiting > 0 ? "first" : "later";
}

/** Whether something stands still until this is settled. A question left by an ended chat does not hold anything up. */
export function isHoldingUp(decision: Decision): boolean {
  if (decision.source === "task") return decision.kind !== "check";
  if (decision.kind !== "question") return true;
  const run = decision.thread.latestRun?.status;
  return (
    run === undefined ||
    !["completed", "failed", "cancelled", "interrupted", "rolled_back"].includes(run)
  );
}

export function decisionGroup(decision: Decision): DecisionGroup {
  return groupOf({ ...decision, live: isHoldingUp(decision) });
}

const GROUP_ORDER: Readonly<Record<DecisionGroup, number>> = { first: 0, check: 1, later: 2 };

/** What holds up the most comes first, then what has waited longest. */
export function compareDecisions(a: Decision, b: Decision): number {
  return (
    GROUP_ORDER[decisionGroup(a)] - GROUP_ORDER[decisionGroup(b)] ||
    b.jobsWaiting - a.jobsWaiting ||
    a.since - b.since ||
    a.key.localeCompare(b.key)
  );
}

export function decisionsOf(input: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly tasks: ReadonlyArray<EnvironmentTasks>;
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly now: number;
}): ReadonlyArray<Decision> {
  const projectTitles = new Map(
    input.projects.map((project) => [`${project.environmentId}:${project.id}`, project.title]),
  );
  const chats = input.threads.flatMap((thread): ReadonlyArray<Decision> => {
    const onlyYou = thread.archivedAt === null && waitsWithoutCard(thread);
    const asks = needsYou(thread) || onlyYou;
    if (!asks && !planWaits(thread)) return [];
    const since = thread.pendingUserInputAt ?? thread.updatedAt;
    return [
      {
        source: "chat",
        thread,
        key: `chat:${threadKey(thread)}`,
        title: displayTitle(thread.title),
        projectTitle: projectTitles.get(`${thread.environmentId}:${thread.projectId}`) ?? null,
        kind: !asks
          ? "plan"
          : onlyYou
            ? "only-you"
            : thread.hasPendingApprovals
              ? "ok"
              : "question",
        since: timeOf(since),
        jobsWaiting: 0,
        // The same plan stays removed. The next turn brings a new one.
        marker: asks ? since : `plan:${thread.latestRun?.runId ?? since}`,
      },
    ];
  });
  const tasks = input.tasks.flatMap(({ environmentId, tasks: all, unadded }) =>
    all.flatMap((task): ReadonlyArray<Decision> => {
      const kind = unadded.has(task.id)
        ? "check"
        : isAbandoned(task, input.now)
          ? "stopped"
          : TASK_KINDS[status(task)];
      if (kind === undefined || task.archivedAt !== null || task.audience === "person") return [];
      return [
        {
          source: "task",
          environmentId,
          task,
          key: `task:${environmentId}:${task.id}`,
          title: task.title,
          projectTitle: projectTitles.get(`${environmentId}:${task.projectId}`) ?? null,
          kind,
          since: timeOf(task.triggerChangedAt),
          jobsWaiting: kind === "check" ? 0 : jobsWaitingOn(task, all),
          marker: task.triggerChangedAt,
        },
      ];
    }),
  );
  return [...chats, ...tasks].toSorted(compareDecisions);
}

/** The short reason shown under a row, and again as "Why it's here". */
export function whyHere(decision: Decision): { readonly short: string; readonly long: string } {
  const jobs = decision.jobsWaiting;
  if (jobs > 0)
    return {
      short: jobs === 1 ? "1 job waiting" : `${jobs} jobs waiting`,
      long:
        jobs === 1
          ? "1 job can't start until you answer."
          : `${jobs} jobs can't start until you answer.`,
    };
  switch (decision.kind) {
    case "check":
      return { short: "Finished", long: "The workers are done. You have the last look." };
    case "stuck":
      return { short: "Stuck", long: "The worker can't go on without help." };
    case "stopped":
      return { short: "Stopped early", long: "The worker quit before it finished." };
    case "only-you":
      return {
        short: "Only you can do this",
        long: "It needs something like a sign-in or a password.",
      };
    case "plan":
      return { short: "Plan to read", long: "The agent builds nothing until you say so." };
    case "ok":
      return { short: "Needs your OK", long: "The agent stopped to ask before it does this." };
    case "question":
      return isHoldingUp(decision)
        ? { short: "Waiting for you", long: "The agent stopped until you answer." }
        : {
            short: "Nothing is stuck",
            long: "The agent asked this and stopped. Your answer starts it again.",
          };
  }
}

const CRASH_NOTE = /^Run failed: (.*) \(run task-agent-run-[\w-]+\)$/;
/** The server's advice after the reason, which names screens and settings Home stands in for. */
const CRASH_ADVICE = / (?:Open|Review) the run (?:to see|,|and).*$/;

/**
 * What a worker wrote, its question on top, apart from the notes the server adds when a run
 * fails. `crash` is the reason of the last one.
 */
export function readOutput(output: string | null | undefined): {
  readonly text: string;
  readonly crash: string | null;
} {
  let crash: string | null = null;
  const text = (output ?? "")
    .split(/\n{2,}/)
    .filter((paragraph) => {
      const note = CRASH_NOTE.exec(paragraph.trim());
      if (note) crash = note[1]!.replace(CRASH_ADVICE, "").trim();
      return note === null;
    })
    .join("\n\n")
    .trim();
  return { text, crash };
}

const RECOMMENDED = /\s*\((?:recommended|suggested)\)\s*$/i;

/** The agent's own suggestion, when it marked one. Nothing is suggested on its behalf. */
export function readOption(label: string): { readonly label: string; readonly suggested: boolean } {
  return RECOMMENDED.test(label)
    ? { label: label.replace(RECOMMENDED, ""), suggested: true }
    : { label, suggested: false };
}
