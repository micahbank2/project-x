import { TaskError } from "@t3tools/tasks-contracts/v1";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import { ServerConfig } from "../../../../apps/server/src/extensionApi.ts";

/** One small value kept in a file of this fork's own, so Up.computer's database stays as it is. */
export const makeSavedFile = Effect.fn("makeSavedFile")(function* <A, I>(options: {
  readonly name: string;
  readonly schema: Schema.Codec<A, I>;
  readonly empty: A;
  readonly unreadable: string;
}) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig;
  const json = Schema.fromJsonString(options.schema);
  const decode = Schema.decodeUnknownEffect(json);
  const encode = Schema.encodeEffect(json);
  // Read when needed: a problem with this file must never stop the tasks beside it.
  const file = () => path.join(config.stateDir, options.name);
  const lock = yield* Semaphore.make(1);
  let known: A | null = null;

  const load = Effect.fn("savedFile.load")(function* () {
    if (known !== null) return known;
    const store = file();
    const saved = (yield* fileSystem.exists(store))
      ? yield* decode(yield* fileSystem.readFileString(store))
      : options.empty;
    known = saved;
    return saved;
  });

  const plain = <B, E>(message: string, effect: Effect.Effect<B, E>) =>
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
    get: plain(options.unreadable, load()),
    /** `failed` is what the person reads when the change was not kept. */
    change: (failed: string, next: (before: A) => A) =>
      plain(
        failed,
        Effect.gen(function* () {
          const changed = next(yield* load());
          const store = file();
          yield* fileSystem.writeFileString(`${store}.next`, yield* encode(changed));
          yield* fileSystem.rename(`${store}.next`, store);
          known = changed;
        }),
      ),
  };
});
