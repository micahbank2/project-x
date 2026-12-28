import { ProjectId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { TaskId } from "./tasks.ts";

/** An app that has to be started before it can be seen: a job's version of it, or the project's. */
export const AppRunTarget = Schema.Struct({
  projectId: ProjectId,
  /** Null for the project as it is now. */
  taskId: Schema.NullOr(TaskId),
});
export type AppRunTarget = typeof AppRunTarget.Type;

export const AppRunState = Schema.Struct({
  /** `none`: nothing here can be started. `getting`: installing what the app needs. */
  status: Schema.Literals(["none", "off", "getting", "starting", "on", "broken"]),
  /** Where it answers on the project's own computer, while it is `on`. */
  url: Schema.NullOr(Schema.String),
  /** False for an app that refuses to be shown inside another page. */
  shows: Schema.Boolean,
  /** The app gets the project's own keys, so what it saves or sends can be real. */
  keys: Schema.Boolean,
  /** The last lines it wrote, once it is `broken`. */
  said: Schema.String,
});
export type AppRunState = typeof AppRunState.Type;
