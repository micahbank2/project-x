import type { ProjectId } from "@t3tools/contracts";
import { TaskError } from "@t3tools/tasks-contracts/v1";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import { ServerConfig } from "../../../../apps/server/src/extensionApi.ts";

const Saved = Schema.fromJsonString(Schema.Array(Schema.String));
const decodeSaved = Schema.decodeUnknownEffect(Saved);
const encodeSaved = Schema.encodeSync(Saved);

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

export const makePausedProjects = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig;
  // Read when needed: a problem with this file must never stop the tasks beside it.
  const storeFile = () => path.join(config.stateDir, "project-x-paused.json");
  const lock = yield* Semaphore.make(1);
  let known: ReadonlyArray<string> | null = null;

  const load = Effect.fn("PausedProjects.load")(function* () {
    if (known !== null) return known;
    const store = storeFile();
    const saved = (yield* fileSystem.exists(store))
      ? yield* decodeSaved(yield* fileSystem.readFileString(store))
      : [];
    known = saved;
    return saved;
  });

  const plain = <A, E>(message: string, effect: Effect.Effect<A, E>) =>
    lock
      .withPermits(1)(effect)
      .pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning(message, { cause: Cause.pretty(cause) }).pipe(
            Effect.andThen(Effect.fail(new TaskError({ message }))),
          ),
        ),
      );

  return {
    list: plain("Couldn't read which projects are paused.", load()),
    set: (id, paused) =>
      plain(
        paused ? "Work isn't paused. Try again." : "Work is still paused. Try again.",
        Effect.gen(function* () {
          const others = (yield* load()).filter((entry) => entry !== id);
          const next = paused ? [...others, id] : others;
          const store = storeFile();
          yield* fileSystem.writeFileString(`${store}.next`, encodeSaved(next));
          yield* fileSystem.rename(`${store}.next`, store);
          known = next;
        }),
      ),
  } satisfies PausedProjectsShape;
});

export const PausedProjectsLive = Layer.effect(PausedProjects, makePausedProjects);
