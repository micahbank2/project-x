import { ProjectId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

export const PausedProjectsResult = Schema.Struct({ projectIds: Schema.Array(Schema.String) });
export type PausedProjectsResult = typeof PausedProjectsResult.Type;
export const PauseProjectInput = Schema.Struct({ projectId: ProjectId, paused: Schema.Boolean });
