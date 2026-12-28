import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

const Manifest = Schema.fromJsonString(
  Schema.Struct({ scripts: Schema.optional(Schema.Record(Schema.String, Schema.String)) }),
);
const readManifest = Schema.decodeUnknownOption(Manifest);

/** In the order a person would want them: the working version before a finished build. */
const START_SCRIPTS = ["dev", "start", "serve", "preview"] as const;

/** By the lock file a project keeps. Each installs what that file names and leaves it as it is. */
const MANAGERS = [
  { lock: "pnpm-lock.yaml", name: "pnpm", install: "pnpm install --frozen-lockfile" },
  { lock: "yarn.lock", name: "yarn", install: "yarn install --frozen-lockfile" },
  { lock: "bun.lock", name: "bun", install: "bun install --frozen-lockfile" },
  { lock: "bun.lockb", name: "bun", install: "bun install --frozen-lockfile" },
  { lock: "package-lock.json", name: "npm", install: "npm ci --no-audit --no-fund" },
] as const;
const NPM = "npm install --no-package-lock --no-audit --no-fund";

const startScript = Effect.fn("appCommand.startScript")(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* fileSystem
    .readFileString(path.join(folder, "package.json"))
    .pipe(Effect.orElseSucceed(() => ""));
  const scripts = Option.getOrNull(readManifest(text))?.scripts ?? {};
  return START_SCRIPTS.find((name) => scripts[name]?.trim()) ?? null;
});

/** Whether the folder holds an app that has to be started before a browser can show it. */
export const hasApp = (folder: string) =>
  startScript(folder).pipe(Effect.map((script) => script !== null));

/** The folder an app starts from, relative to the project: its top, or one or two levels down. */
export const findApp = Effect.fn("appCommand.findApp")(function* (root: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  if (yield* hasApp(root)) return ".";
  const inside = (folder: string) =>
    fileSystem.readDirectory(path.join(root, folder)).pipe(
      Effect.map((names) =>
        names
          .filter((name) => !name.startsWith(".") && name !== "node_modules")
          .toSorted()
          .map((name) => path.join(folder, name)),
      ),
      Effect.orElseSucceed((): ReadonlyArray<string> => []),
    );
  const first = yield* inside(".");
  for (const folder of first) if (yield* hasApp(path.join(root, folder))) return folder;
  for (const folder of first)
    for (const deeper of yield* inside(folder))
      if (yield* hasApp(path.join(root, deeper))) return deeper;
  return null;
});

const quoted = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

/** Printed first. What comes before it is the terminal's own. */
export const GETTING = "project-x: getting what the app needs";
/** Printed between installing and starting, so the screen can say which of the two it is. */
export const STARTING = "project-x: starting the app";

/** A shell script that installs what the app needs, when that changed, and starts it. */
export const startCommand = Effect.fn("appCommand.startCommand")(function* (
  root: string,
  app: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = path.join(root, app);
  const script = yield* startScript(folder);
  if (script === null) return null;
  // Apps in one repository often share a lock file above them.
  let manager: { readonly name: string; readonly install: string } = { name: "npm", install: NPM };
  let home = folder;
  search: for (let at = folder; ; at = path.dirname(at)) {
    for (const known of MANAGERS)
      if (yield* fileSystem.exists(path.join(at, known.lock))) {
        manager = known;
        home = at;
        break search;
      }
    if (at === root) break;
  }
  const install =
    manager.name === "npm" && manager.install !== NPM
      ? // A lock file that no longer fits its package.json stops `npm ci`.
        `{ ${manager.install} || ${NPM}; }`
      : manager.install;
  return [
    "#!/bin/sh",
    `echo ${quoted(GETTING)}`,
    // Up.computer runs in production mode, where installs leave out what a start needs.
    "unset NODE_ENV CI",
    "export BROWSER=none NEXT_TELEMETRY_DISABLED=1",
    `cd ${quoted(home)} || exit 1`,
    `want=$(cat package.json *lock* ${quoted(path.join(folder, "package.json"))} 2>/dev/null | cksum)`,
    `if [ ! -d node_modules ] || [ "$(cat node_modules/.project-x 2>/dev/null)" != "$want" ]; then`,
    `  ${install} || exit 1`,
    `  mkdir -p node_modules && printf '%s' "$want" > node_modules/.project-x`,
    "fi",
    `cd ${quoted(folder)} || exit 1`,
    `echo ${quoted(STARTING)}`,
    `exec ${manager.name} run ${script}`,
    "",
  ].join("\n");
});
