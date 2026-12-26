import { ModelSelection, ProjectId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { TaskAgentId } from "./agents.ts";

export const PausedProjectsResult = Schema.Struct({ projectIds: Schema.Array(Schema.String) });
export type PausedProjectsResult = typeof PausedProjectsResult.Type;
export const PauseProjectInput = Schema.Struct({ projectId: ProjectId, paused: Schema.Boolean });

/** How careful a job is handled. A lead marks it with a tag, and an unmarked job is `everyday`. */
export const FactoryPath = Schema.Literals(["small", "everyday", "careful"]);
export type FactoryPath = typeof FactoryPath.Type;

/** Tags that say how to handle a job, not which worker takes it. */
export const JOB_TAG_PREFIX = "job:";

export function factoryPathOf(tags: ReadonlyArray<string>): FactoryPath {
  if (tags.includes(`${JOB_TAG_PREFIX}careful`)) return "careful";
  return tags.includes(`${JOB_TAG_PREFIX}small`) ? "small" : "everyday";
}

/** Who looks at a project's jobs between the worker and the person, and which AI each one uses. */
export const FactorySetup = Schema.Struct({
  check: Schema.Array(FactoryPath),
  test: Schema.Array(FactoryPath),
  models: Schema.Struct({
    /** Null leaves each worker the model it was created with. */
    builder: Schema.NullOr(ModelSelection),
    checker: ModelSelection,
    tester: ModelSelection,
  }),
});
export type FactorySetup = typeof FactorySetup.Type;

export const FactoryLookInput = Schema.Struct({ projectId: ProjectId });
export const FactorySaveInput = Schema.Struct({ projectId: ProjectId, setup: FactorySetup });
export const FactoryLookResult = Schema.Struct({ setup: Schema.NullOr(FactorySetup) });

export type FactoryRole = "builder" | "checker" | "tester";

export const factoryAgentId = (role: "checker" | "tester", projectId: ProjectId) =>
  TaskAgentId.make(`factory-${role}:${projectId}`);

export function factoryRoleOf(agentId: string): FactoryRole {
  if (agentId.startsWith("factory-checker:")) return "checker";
  return agentId.startsWith("factory-tester:") ? "tester" : "builder";
}

/** The status a job has while each one looks at it. Only that one starts there. */
export const CHECKING_STATUS = "In Review";
export const TESTING_STATUS = "Testing";
/** What a worker says when the job is ready for the person. */
export const READY_STATUS = "To Verify";
export const NEEDS_PERSON_STATUS = "Needs You";
