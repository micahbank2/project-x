import { IsoDateTime, ModelSelection, ProjectId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { type TaskAgent, TaskAgentId } from "./agents.ts";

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

/** The role a lead is saved with, so it can be told from other bots after a rename. */
export const LEAD_ROLE = "Project lead";

export const isLeadAgent = (agent: Pick<TaskAgent, "name" | "config">) =>
  agent.config.role === LEAD_ROLE || agent.name.trim().toLowerCase() === "lead";

/** An open ticket in the project's own GitHub repository. */
export const FactoryTicket = Schema.Struct({
  /** Its number, as GitHub names it. */
  key: Schema.String,
  title: Schema.String,
  url: Schema.String,
  /** Who wrote it, or null for the person signed in to GitHub on this computer. */
  from: Schema.NullOr(Schema.String),
  createdAt: IsoDateTime,
  /** The lead was told about it. */
  given: Schema.Boolean,
});
export type FactoryTicket = typeof FactoryTicket.Type;

export const FactoryTicketsResult = Schema.Struct({
  /** Null when the project is not on GitHub. */
  repository: Schema.NullOr(Schema.String),
  tickets: Schema.Array(FactoryTicket),
  /** Whether new tickets by the person go to the lead by themselves. */
  pickUp: Schema.Boolean,
  /** Why the tickets could not be read, in words for the person. */
  problem: Schema.NullOr(Schema.String),
});
export type FactoryTicketsResult = typeof FactoryTicketsResult.Type;

export const FactoryPickUpInput = Schema.Struct({ projectId: ProjectId, on: Schema.Boolean });
export const FactoryGiveTicketInput = Schema.Struct({ projectId: ProjectId, key: Schema.String });
