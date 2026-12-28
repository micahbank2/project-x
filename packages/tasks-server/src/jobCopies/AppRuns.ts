import type { DiscoveredLocalServer } from "@t3tools/contracts";
import * as NetService from "@t3tools/shared/Net";
import { type AppRunState, type AppRunTarget, TaskError } from "@t3tools/tasks-contracts/v1";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import { HttpClient, HttpClientRequest } from "effect/http";

import {
  PortDiscovery,
  ServerConfig,
  TerminalManager,
} from "../../../../apps/server/src/extensionApi.ts";
import { findApp, GETTING, startCommand, STARTING } from "./appCommand.ts";
import { JobCopies } from "./JobCopies.ts";

export interface AppRunsShape {
  readonly look: (target: AppRunTarget) => Effect.Effect<AppRunState, TaskError>;
  readonly start: (target: AppRunTarget) => Effect.Effect<AppRunState, TaskError>;
  readonly stop: (target: AppRunTarget) => Effect.Effect<AppRunState, TaskError>;
}

const state = (
  status: AppRunState["status"],
  more: Partial<Omit<AppRunState, "status">> = {},
): AppRunState => ({ status, url: null, shows: true, keys: false, said: "", ...more });

/** Starts an app so a person can see it, in a folder of its own. */
export class AppRuns extends Context.Reference<AppRunsShape>("project-x/AppRuns", {
  defaultValue: () => {
    const none = () => Effect.succeed(state("none"));
    return { look: none, start: none, stop: none };
  },
}) {}

const TERMINAL = "app";
const LOOK_EVERY = "1 second";
/** The first start has everything to install. */
const GETTING_LIMIT_MS = 10 * 60_000;
const STARTING_LIMIT_MS = 2 * 60_000;
/** Some apps open more than one address, and the one with pages can come second. */
const PAGE_LIMIT_MS = 10_000;
/** An app that nobody looks at any more only takes memory. */
const IDLE_LIMIT_MS = 5 * 60_000;
const OUTPUT_LIMIT = 16_000;
const SAID_LINES = 30;

interface Run {
  readonly target: AppRunTarget;
  readonly work: string | null;
  readonly thread: string;
  readonly scope: Scope.Closeable;
  state: AppRunState;
  output: string;
  /** It has what it needs, so the app itself is starting. */
  installed: boolean;
  exited: boolean;
  seen: number;
}

/** What a terminal wrote, without its colors and cursor moves. */
export const plainText = (text: string) =>
  text
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/gu, "")
    .replace(/\r\n?/gu, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/gu, "");

/** The app's own last words. An installer's turning wheel is one character on a line. */
const lastLines = (output: string) =>
  (plainText(output).split(`${GETTING}\n`).at(-1) ?? "")
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 1 && !line.includes(STARTING))
    .slice(-SAID_LINES)
    .join("\n");

const make = Effect.gen(function* () {
  const copies = yield* JobCopies;
  const terminals = yield* TerminalManager;
  const ports = yield* PortDiscovery;
  const net = yield* NetService.NetService;
  const http = yield* HttpClient.HttpClient;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig;
  const services = yield* Scope.Scope;
  const lock = yield* Semaphore.make(1);
  /** One for each project, because its folder and what is installed there are used again. */
  const runs = new Map<string, Run>();

  const files = <A, E>(effect: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>) =>
    effect.pipe(
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
    );
  const isFor = (run: Run, target: AppRunTarget) => run.target.taskId === target.taskId;
  const forget = Effect.fn("AppRuns.forget")(function* (run: Run) {
    if (runs.get(run.target.projectId) === run) runs.delete(run.target.projectId);
    yield* Scope.close(run.scope, Exit.void);
  });

  /** Whether a page answers there, and whether another page may show it. */
  const ask = (url: string) =>
    http.execute(HttpClientRequest.get(url, { headers: { accept: "text/html" } })).pipe(
      Effect.map(({ headers }) => ({
        page: /html/iu.test(headers["content-type"] ?? ""),
        shows:
          headers["x-frame-options"] === undefined &&
          !/frame-ancestors/iu.test(headers["content-security-policy"] ?? ""),
      })),
      Effect.scoped,
      Effect.timeout("20 seconds"),
      Effect.orElseSucceed(() => null),
    );

  const answering = Effect.fn("AppRuns.answering")(function* (
    servers: ReadonlyArray<DiscoveredLocalServer>,
    anything: boolean,
  ) {
    const found = yield* Effect.forEach(servers, ({ url }) =>
      Effect.map(ask(url), (answer) => ({ url, answer })),
    );
    const best =
      found.find(({ answer }) => answer?.page) ??
      (anything ? found.find(({ answer }) => answer !== null) : undefined);
    return best === undefined ? null : { url: best.url, shows: best.answer?.shows ?? true };
  });

  /** Follows an app from its start until it answers, stops, or nobody looks at it any more. */
  const follow = Effect.fn("AppRuns.follow")(function* (run: Run) {
    const { keys } = run.state;
    const broken = (why: string) => {
      const said = lastLines(run.output);
      run.state = state("broken", { keys, said: said === "" ? why : `${said}\n${why}`.trim() });
      return terminals.close({ threadId: run.thread, deleteHistory: true }).pipe(Effect.ignore);
    };
    const began = yield* Clock.currentTimeMillis;
    let starting: number | null = null;
    let opened: number | null = null;
    while (true) {
      yield* Effect.sleep(LOOK_EVERY);
      const now = yield* Clock.currentTimeMillis;
      if (run.exited) return yield* broken("");
      if (now - run.seen > IDLE_LIMIT_MS) {
        // It waits for nothing, so the screen offers to start it again.
        yield* forget(run).pipe(Effect.forkIn(services));
        return;
      }
      if (run.state.status === "on") continue;
      if (starting === null) {
        if (run.installed) {
          starting = now;
          run.state = state("starting", { keys });
        } else if (now - began > GETTING_LIMIT_MS)
          return yield* broken("Getting the software it needs took more than 10 minutes.");
        else continue;
      }
      const servers = (yield* ports.scan()).filter(
        ({ terminal }) => terminal?.threadId === run.thread,
      );
      if (servers.length > 0) opened ??= now;
      const answer = yield* answering(servers, opened !== null && now - opened > PAGE_LIMIT_MS);
      if (answer !== null) run.state = state("on", { ...answer, keys });
      else if (now - starting > STARTING_LIMIT_MS)
        return yield* broken("It ran for 2 minutes, but opened no page.");
    }
  });

  const start = Effect.fn("AppRuns.start")(function* (target: AppRunTarget) {
    const old = runs.get(target.projectId);
    if (old !== undefined) yield* forget(old);
    if ((yield* copies.appAt(target)) === null) return state("none");

    const id = Buffer.from(target.projectId, "utf8").toString("hex");
    const place = path.join(config.stateDir, "project-x-apps");
    const folder = path.join(place, id);
    yield* fileSystem.makeDirectory(place, { recursive: true });
    yield* copies.stage(target, folder);
    // After the copy, which saves the job's work.
    const work = (yield* copies.appAt(target))?.work ?? null;
    const app = yield* files(findApp(folder));
    const command = app === null ? null : yield* files(startCommand(folder, app));
    if (app === null || command === null) return state("none");
    const script = path.join(place, `${id}.sh`);
    yield* fileSystem.writeFileString(script, command);

    const scope = yield* Scope.make();
    const run: Run = {
      target,
      work,
      thread: `project-x-app-${id}`,
      scope,
      state: state("getting", { keys: yield* hasKeys(folder, app) }),
      output: "",
      installed: false,
      exited: false,
      seen: yield* Clock.currentTimeMillis,
    };
    runs.set(target.projectId, run);
    yield* Scope.addFinalizer(
      scope,
      terminals.close({ threadId: run.thread, deleteHistory: true }).pipe(Effect.ignore),
    );
    const unsubscribe = yield* terminals.subscribe((event) =>
      Effect.sync(() => {
        if (event.threadId !== run.thread) return;
        if (event.type === "output") {
          run.output = (run.output + event.data).slice(-OUTPUT_LIMIT);
          run.installed ||= run.output.includes(STARTING);
        } else if (event.type === "exited" || event.type === "closed" || event.type === "error")
          run.exited = true;
      }),
    );
    yield* Scope.addFinalizer(scope, Effect.sync(unsubscribe));
    const port = yield* net.reserveLoopbackPort();
    yield* terminals.open({
      threadId: run.thread,
      terminalId: TERMINAL,
      cwd: folder,
      cols: 120,
      rows: 30,
      env: { PORT: String(port) },
    });
    // The person's own shell knows where their tools are. It becomes the app, so both end together.
    yield* terminals.write({
      threadId: run.thread,
      terminalId: TERMINAL,
      data: ` exec /bin/sh "${script}"\r`,
    });
    yield* follow(run).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("Lost track of a started app", { cause: Cause.pretty(cause) }).pipe(
          Effect.andThen(
            Effect.sync(() => {
              run.state = state("broken", { said: "Project X lost track of it." });
            }),
          ),
        ),
      ),
      Effect.forkIn(scope),
    );
    return run.state;
  });

  const hasKeys = (folder: string, app: string) =>
    Effect.forEach([folder, path.join(folder, app)], (at) =>
      fileSystem
        .readDirectory(at)
        .pipe(
          Effect.map((names) => names.some((name) => /^\.env(?!.*(?:example|sample))/u.test(name))),
        ),
    ).pipe(
      Effect.map((found) => found.includes(true)),
      Effect.orElseSucceed(() => false),
    );

  const look = Effect.fn("AppRuns.look")(function* (target: AppRunTarget) {
    const at = yield* copies.appAt(target);
    if (at === null) return state("none");
    const run = runs.get(target.projectId);
    if (run !== undefined && isFor(run, target)) {
      if (run.work === at.work) {
        run.seen = yield* Clock.currentTimeMillis;
        return run.state;
      }
      // The worker changed it since, so what runs is an old version.
      yield* forget(run);
    }
    const app = yield* files(findApp(at.folder));
    return app === null ? state("none") : state("off", { keys: yield* hasKeys(at.folder, app) });
  });

  const stop = Effect.fn("AppRuns.stop")(function* (target: AppRunTarget) {
    const run = runs.get(target.projectId);
    if (run !== undefined && isFor(run, target)) yield* forget(run);
    return yield* look(target);
  });

  const plain = <E>(failed: string, effect: Effect.Effect<AppRunState, E>) =>
    lock
      .withPermits(1)(effect)
      .pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning(failed, { cause: Cause.pretty(cause) }).pipe(
            Effect.andThen(Effect.fail(new TaskError({ message: failed }))),
          ),
        ),
      );

  yield* Effect.addFinalizer(() =>
    Effect.forEach([...runs.values()], forget, { concurrency: "unbounded", discard: true }),
  );

  return {
    look: (target) => plain("Couldn't look at this app. Try again.", look(target)),
    start: (target) => plain("The app didn't start. Try again.", start(target)),
    stop: (target) => plain("The app is still running. Try again.", stop(target)),
  } satisfies AppRunsShape;
});

export const AppRunsLive = Layer.effect(AppRuns, make).pipe(Layer.provide(NetService.layer));
