import type { ProjectId } from "@t3tools/contracts";
import {
  CHECKING_STATUS,
  factoryAgentId,
  type FactoryPath,
  type FactoryRole,
  FactorySetup,
  type TaskAgent,
  TaskError,
  TESTING_STATUS,
} from "@t3tools/tasks-contracts/v1";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import { CHECKER_INSTRUCTIONS, TESTER_INSTRUCTIONS } from "./instructions.ts";
import { makeSavedFile } from "./savedFile.ts";

export interface FactorySetupsShape {
  readonly get: (id: ProjectId) => Effect.Effect<FactorySetup | null, TaskError>;
  readonly set: (id: ProjectId, setup: FactorySetup) => Effect.Effect<void, TaskError>;
}

/** Who checks and tests each project's jobs. A project without a setup goes straight to the person. */
export class FactorySetups extends Context.Reference<FactorySetupsShape>(
  "project-x/FactorySetups",
  {
    defaultValue: () => ({
      get: () => Effect.succeed(null),
      set: () =>
        Effect.fail(new TaskError({ message: "The factory can't be set up on this computer." })),
    }),
  },
) {}

export const FactorySetupsLive = Layer.effect(
  FactorySetups,
  Effect.gen(function* () {
    const saved = yield* makeSavedFile({
      name: "project-x-factory.json",
      schema: Schema.Record(Schema.String, FactorySetup),
      empty: {},
      unreadable: "Couldn't read how this project's work gets done.",
    });
    return {
      get: (id) => Effect.map(saved.get, (setups) => setups[id] ?? null),
      set: (id, setup) =>
        saved.change("That didn't save. Try again.", (before) => ({ ...before, [id]: setup })),
    } satisfies FactorySetupsShape;
  }),
);

/** The checker sends a job back this often at most. Then the person decides. */
export const MAX_CHECKS = 3;

/** Where a job goes when a worker calls it ready for the person. Null: to the person. */
export function nextStep(
  role: FactoryRole,
  path: FactoryPath,
  setup: Pick<FactorySetup, "check" | "test">,
): string | null {
  if (role === "builder" && setup.check.includes(path)) return CHECKING_STATUS;
  return role !== "tester" && setup.test.includes(path) ? TESTING_STATUS : null;
}

/** The project's own checker and tester. Each starts at its step only, on every job there. */
export function factoryAgents(
  projectId: ProjectId,
  setup: FactorySetup,
): ReadonlyArray<Omit<TaskAgent, "createdAt" | "updatedAt">> {
  // Always on: a job that is already at a step still gets looked at after that step is taken out.
  const common = {
    projectId,
    enabled: true,
    startTags: [],
    startRunStatuses: [],
    archivedAt: null,
  };
  return [
    {
      ...common,
      id: factoryAgentId("checker", projectId),
      name: "Checker",
      startStatuses: [CHECKING_STATUS],
      config: {
        role: "Checker",
        instructions: CHECKER_INSTRUCTIONS,
        modelSelection: setup.models.checker,
      },
    },
    {
      ...common,
      id: factoryAgentId("tester", projectId),
      name: "Tester",
      startStatuses: [TESTING_STATUS],
      config: {
        role: "Tester",
        instructions: TESTER_INSTRUCTIONS,
        modelSelection: setup.models.tester,
      },
    },
  ];
}
