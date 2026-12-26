import type { ProjectId } from "@t3tools/contracts";
import { TaskError } from "@t3tools/tasks-contracts/v1";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import { makeSavedFile } from "./savedFile.ts";

export interface PausedProjectsShape {
  readonly list: Effect.Effect<ReadonlyArray<string>, TaskError>;
  readonly set: (id: ProjectId, paused: boolean) => Effect.Effect<void, TaskError>;
}

/** Projects where no job starts for now. Running jobs go on, and a message to a worker still reaches it. */
export class PausedProjects extends Context.Reference<PausedProjectsShape>(
  "project-x/PausedProjects",
  {
    defaultValue: () => ({
      list: Effect.succeed([]),
      set: () => Effect.fail(new TaskError({ message: "Work can't be paused on this computer." })),
    }),
  },
) {}

export const PausedProjectsLive = Layer.effect(
  PausedProjects,
  Effect.gen(function* () {
    const saved = yield* makeSavedFile({
      name: "project-x-paused.json",
      schema: Schema.Array(Schema.String),
      empty: [],
      unreadable: "Couldn't read which projects are paused.",
    });
    return {
      list: saved.get,
      set: (id, paused) =>
        saved.change(
          paused ? "Work isn't paused. Try again." : "Work is still paused. Try again.",
          (before) => {
            const others = before.filter((entry) => entry !== id);
            return paused ? [...others, id] : others;
          },
        ),
    } satisfies PausedProjectsShape;
  }),
);
