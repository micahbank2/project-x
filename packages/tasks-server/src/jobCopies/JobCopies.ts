import {
  type AppRunTarget,
  type JobCopyAddResult,
  type JobCopyFile,
  type JobCopyState,
  type ProjectChange,
  type ProjectChangeUndoResult,
  type Task,
  TaskError,
  TaskId,
} from "@t3tools/tasks-contracts/v1";
import type { ProjectId, VcsError } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";

import {
  GitWorkflowService,
  ProjectStoreV2,
  VcsProcess,
} from "../../../../apps/server/src/extensionApi.ts";
import { makeJobCopyGit, type RunGit } from "./jobCopyGit.ts";

export interface JobCopy {
  readonly path: string;
  readonly branch: string;
  /** The project's own folder, which the worker must leave alone. */
  readonly projectRoot: string;
}

export interface AppAt {
  readonly folder: string;
  /** Changes when the job's work does. Null for the project itself. */
  readonly work: string | null;
}

type JobTask = Pick<Task, "id" | "projectId" | "title">;

export interface JobCopiesShape {
  /** The job's own copy, made when it has none. Null when the project cannot have copies. */
  readonly prepare: (task: JobTask) => Effect.Effect<JobCopy | null, TaskError>;
  /** Keeps the copy's work when a run ends. */
  readonly save: (task: JobTask) => Effect.Effect<void>;
  /** `idle`: no worker is on the job, so its copy may be brought up to date with the project. */
  readonly look: (task: JobTask, idle: boolean) => Effect.Effect<JobCopyState, TaskError>;
  readonly add: (task: JobTask) => Effect.Effect<JobCopyAddResult, TaskError>;
  readonly waiting: Effect.Effect<ReadonlyArray<TaskId>>;
  /** Where the app's files are now. Null when the project keeps no saved versions. */
  readonly appAt: (target: AppRunTarget) => Effect.Effect<AppAt | null, TaskError>;
  /** Puts the app in a folder of its own, to start it there. */
  readonly stage: (target: AppRunTarget, folder: string) => Effect.Effect<void, TaskError>;
  /** What went into a project, newest first. Null when it keeps no saved versions. */
  readonly changes: (
    id: ProjectId,
  ) => Effect.Effect<ReadonlyArray<ProjectChange> | null, TaskError>;
  readonly changeFiles: (
    id: ProjectId,
    change: string,
  ) => Effect.Effect<ReadonlyArray<JobCopyFile>, TaskError>;
  /** Takes a change out, or puts it back, and leaves everything else as it is. */
  readonly undoChange: (
    id: ProjectId,
    change: string,
    undo: boolean,
  ) => Effect.Effect<ProjectChangeUndoResult, TaskError>;
}

const GONE = "That change isn't in this project any more.";
const NONE = { type: "none", files: [], clashes: [], newer: null, page: null } as const;

/** Every job works in a copy of its project. Without this service jobs share the project's folder. */
export class JobCopies extends Context.Reference<JobCopiesShape>("project-x/JobCopies", {
  defaultValue: () => ({
    prepare: () => Effect.succeed(null),
    save: () => Effect.void,
    look: () => Effect.succeed(NONE),
    add: () => Effect.succeed({ ...NONE, added: false, committed: false, change: null }),
    waiting: Effect.succeed([]),
    appAt: () => Effect.succeed(null),
    stage: () => Effect.void,
    changes: () => Effect.succeed(null),
    changeFiles: () => Effect.succeed([]),
    undoChange: () => Effect.fail(new TaskError({ message: GONE })),
  }),
}) {}

const GIT_TIMEOUT_MS = 5 * 60_000;
const GIT_OUTPUT_LIMIT = 20_000_000;

const make = Effect.gen(function* () {
  const projects = yield* ProjectStoreV2;
  const workflow = yield* GitWorkflowService;
  const vcs = yield* VcsProcess;

  const run: RunGit<VcsError> = (cwd, args, options) =>
    vcs.run({
      operation: "JobCopies.git",
      command: "git",
      args,
      cwd,
      ...(options?.env === undefined ? {} : { env: options.env }),
      ...(options?.allowFailure ? { allowNonZeroExit: true } : {}),
      timeoutMs: GIT_TIMEOUT_MS,
      maxOutputBytes: GIT_OUTPUT_LIMIT,
    });
  const git = yield* makeJobCopyGit(run);

  // Two jobs added at once would each compare with a project the other is changing.
  const locks = new Map<string, Semaphore.Semaphore>();
  const oneAtATime = <A, E, R>(root: string, effect: Effect.Effect<A, E, R>) => {
    let lock = locks.get(root);
    if (lock === undefined) {
      lock = Semaphore.makeUnsafe(1);
      locks.set(root, lock);
    }
    return lock.withPermits(1)(effect);
  };

  const rootOf = Effect.fn("JobCopies.rootOf")(function* (task: Pick<JobTask, "projectId">) {
    const project = yield* projects.getShell(task.projectId);
    if (Option.isNone(project)) return null;
    const root = project.value.workspaceRoot;
    return (yield* git.projectHead(root)) === null ? null : root;
  });

  /** Runs in the task's project, or gives `otherwise` when that project has no copies. */
  const inProject = <A, E>(
    task: Pick<JobTask, "projectId"> & { readonly id?: TaskId },
    otherwise: A,
    failed: string,
    work: (root: string) => Effect.Effect<A, E>,
  ) =>
    rootOf(task).pipe(
      Effect.flatMap((root) =>
        root === null ? Effect.succeed(otherwise) : oneAtATime(root, work(root)),
      ),
      Effect.catchCause((cause) =>
        Effect.logWarning(failed, { taskId: task.id, cause: Cause.pretty(cause) }).pipe(
          Effect.andThen(Effect.fail(new TaskError({ message: failed }))),
        ),
      ),
    );

  const prepare = (task: JobTask) =>
    inProject(
      task,
      null,
      "Couldn't make a separate copy of the project for this job",
      Effect.fn("JobCopies.prepare")(function* (root) {
        const branch = git.branchOf(task.id);
        const known = yield* git.copyPath(root, task.id);
        if (known !== null) return { path: known, branch, projectRoot: root };
        const start = yield* git.startingPoint(root, task.id);
        // A removed folder can leave its registration, which would keep the branch taken.
        yield* run(root, ["worktree", "prune"]);
        yield* run(root, ["branch", "--force", "--no-track", branch, start]);
        const { worktree } = yield* workflow.createWorktree({
          cwd: root,
          refName: branch,
          path: null,
        });
        yield* git.markCopy(worktree.path, task.id);
        yield* git.copyPrivateSettings(root, worktree.path);
        return { path: worktree.path, branch, projectRoot: root };
      }),
    );

  return {
    prepare,
    save: (task) =>
      inProject(task, undefined, "Couldn't save a job's copy", (root) =>
        git.save(root, task.id).pipe(Effect.asVoid),
      ).pipe(Effect.ignore),
    look: (task, idle) =>
      inProject(task, NONE, "Couldn't read this job's copy of the project. Try again.", (root) =>
        git.look(root, task.id, idle),
      ),
    add: (task) =>
      inProject(
        task,
        { ...NONE, added: false, committed: false, change: null },
        "Nothing was added, and your project is as it was. Try again.",
        (root) => git.add(root, task.id, task.title),
      ),
    changes: (projectId) =>
      inProject({ projectId }, null, "Your changes didn't load. Try again.", (root) =>
        Effect.map(git.changes(root), (changes) =>
          changes.map((change): ProjectChange => ({
            ...change,
            taskId: change.taskId === null ? null : TaskId.make(change.taskId),
          })),
        ),
      ),
    changeFiles: (projectId, change) =>
      inProject({ projectId }, [], "Couldn't read what this changed. Try again.", (root) =>
        git.changeFiles(root, change),
      ),
    undoChange: (projectId, change, undo) =>
      inProject(
        { projectId },
        null,
        "Nothing was changed, and your project is as it was. Try again.",
        (root) => git.undoChange(root, change, undo),
      ).pipe(
        Effect.filterOrFail(
          (result) => result !== null,
          () => new TaskError({ message: GONE }),
        ),
      ),
    appAt: ({ projectId, taskId }) =>
      inProject({ projectId }, null, "Couldn't look at this app. Try again.", (root) =>
        taskId === null
          ? Effect.succeed({ folder: root, work: null })
          : Effect.all({
              folder: Effect.map(git.copyPath(root, taskId), (copy) => copy ?? root),
              work: git.workOf(root, taskId),
            }),
      ),
    stage: ({ projectId, taskId }, folder) =>
      inProject(
        { projectId },
        undefined,
        "Couldn't put this app in a folder of its own. Try again.",
        (root) => git.stage(root, taskId, folder),
      ),
    waiting: Effect.gen(function* () {
      const shells = yield* projects.listShells();
      const found = yield* Effect.forEach(
        new Set(shells.map((project) => project.workspaceRoot)),
        (root) => git.waiting(root).pipe(Effect.catchCause(() => Effect.succeed([]))),
        { concurrency: 4 },
      );
      return found.flat().map((id) => TaskId.make(id));
    }).pipe(Effect.catchCause(() => Effect.succeed([]))),
  } satisfies JobCopiesShape;
});

export const JobCopiesLive = Layer.effect(JobCopies, make);
