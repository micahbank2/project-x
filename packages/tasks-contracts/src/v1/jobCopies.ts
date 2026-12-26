import { NonNegativeInt } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { TaskId } from "./tasks.ts";

/** One file a job changed in its own copy of the project. */
export const JobCopyFile = Schema.Struct({
  path: Schema.String,
  /** Null for a file that is not text, such as a picture. */
  added: Schema.NullOr(NonNegativeInt),
  removed: Schema.NullOr(NonNegativeInt),
});
export type JobCopyFile = typeof JobCopyFile.Type;

/** What a job's copy holds that the project does not have yet. */
export const JobCopyState = Schema.Struct({
  /** `none`: no copy, or nothing new in it. `clash`: the project changed in the same places. */
  type: Schema.Literals(["none", "ready", "clash"]),
  files: Schema.Array(JobCopyFile),
  clashes: Schema.Array(Schema.String),
  /** On a clash, the Git name of the project's newer state, for the worker to bring in. */
  newer: Schema.NullOr(Schema.String),
  /** A page to show before the work is added, when a browser can open it as it is. */
  page: Schema.NullOr(Schema.Struct({ folder: Schema.String, path: Schema.String })),
});
export type JobCopyState = typeof JobCopyState.Type;

export const JobCopyAddResult = Schema.Struct({
  ...JobCopyState.fields,
  /** Whether the work is in the project now. A clash adds nothing. */
  added: Schema.Boolean,
  /** Whether the project's history has it too. A project with unsaved work gets the files only. */
  committed: Schema.Boolean,
});
export type JobCopyAddResult = typeof JobCopyAddResult.Type;

export const JobCopyInput = Schema.Struct({ taskId: TaskId });
export const JobCopyWaitingResult = Schema.Struct({ taskIds: Schema.Array(TaskId) });
