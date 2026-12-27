import { NonNegativeInt, ProjectId } from "@t3tools/contracts";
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
  page: Schema.NullOr(
    Schema.Struct({
      folder: Schema.String,
      path: Schema.String,
      /** Words that are new in the page, to find the change by. */
      words: Schema.optional(Schema.Array(Schema.String)),
    }),
  ),
});
export type JobCopyState = typeof JobCopyState.Type;

export const JobCopyAddResult = Schema.Struct({
  ...JobCopyState.fields,
  /** Whether the work is in the project now. A clash adds nothing. */
  added: Schema.Boolean,
  /** Whether the project's history has it too. A project with unsaved work gets the files only. */
  committed: Schema.Boolean,
  /** Names what went in, so it can be taken back out. Null when nothing did. */
  change: Schema.NullOr(Schema.String),
});
export type JobCopyAddResult = typeof JobCopyAddResult.Type;

export const JobCopyInput = Schema.Struct({ taskId: TaskId });
export const JobCopyWaitingResult = Schema.Struct({ taskIds: Schema.Array(TaskId) });

/** Something that went into a project: finished work a person added, or a saved version. */
export const ProjectChange = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  /** When it went in, as seconds since 1970. */
  at: Schema.Number,
  /** The job it came from. Null for a version saved in a chat or by hand. */
  taskId: Schema.NullOr(TaskId),
  undone: Schema.Boolean,
  /** False for a project's first version, which has nothing before it. */
  canUndo: Schema.Boolean,
});
export type ProjectChange = typeof ProjectChange.Type;

export const ProjectChangesInput = Schema.Struct({ projectId: ProjectId });
export const ProjectChangesResult = Schema.Struct({
  /** Null when the project keeps no saved versions, so nothing can be undone. */
  changes: Schema.NullOr(Schema.Array(ProjectChange)),
});
export const ProjectChangeInput = Schema.Struct({ projectId: ProjectId, id: Schema.String });
export const ProjectChangeFilesResult = Schema.Struct({ files: Schema.Array(JobCopyFile) });
/** `undo` false puts an undone change back. */
export const ProjectChangeUndoInput = Schema.Struct({
  projectId: ProjectId,
  id: Schema.String,
  undo: Schema.Boolean,
});
export const ProjectChangeUndoResult = Schema.Struct({
  /** The files where something newer is in the way. Nothing was touched when there are any. */
  clashes: Schema.Array(Schema.String),
});
export type ProjectChangeUndoResult = typeof ProjectChangeUndoResult.Type;
