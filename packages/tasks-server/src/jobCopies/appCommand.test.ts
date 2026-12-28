// oxlint-disable effecttsgo/node-builtin-import -- the tests run the script in real folders
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { findApp, startCommand } from "./appCommand.ts";

const project = Effect.fn("project")(function* (files: Record<string, string>) {
  const root = yield* Effect.acquireRelease(
    Effect.sync(() => NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "it's an app-"))),
    (path) => Effect.sync(() => NodeFS.rmSync(path, { recursive: true, force: true })),
  );
  for (const [name, text] of Object.entries(files)) {
    NodeFS.mkdirSync(NodePath.dirname(NodePath.join(root, name)), { recursive: true });
    NodeFS.writeFileSync(NodePath.join(root, name), text);
  }
  return root;
});
const manifest = (scripts: Record<string, string>) => JSON.stringify({ scripts });

it.layer(NodeServices.layer)("starting an app", (it) => {
  it.effect("finds the app at the top, or inside a folder of the project", () =>
    Effect.gen(function* () {
      const app = manifest({ dev: "vite" });
      const at = (files: Record<string, string>) => Effect.flatMap(project(files), findApp);
      assert.equal(yield* at({ "package.json": app, "web/package.json": app }), ".");
      assert.equal(
        yield* at({ "package.json": manifest({ test: "x" }), "web/package.json": app }),
        "web",
      );
      assert.equal(yield* at({ "apps/site/package.json": app }), "apps/site");
      assert.isNull(yield* at({ "index.html": "<p>Hi</p>", "package.json": "not json" }));
    }),
  );

  it.effect("installs once with the project's own tool, then only starts", () =>
    Effect.gen(function* () {
      const root = yield* project({
        "pnpm-lock.yaml": "a",
        "package.json": "{}",
        "apps/web/package.json": manifest({ start: "x", dev: "y" }),
        // Says what it was asked, and installs nothing.
        "tools/pnpm": '#!/bin/sh\necho "$PWD: $*"\n',
      });
      NodeFS.chmodSync(NodePath.join(root, "tools/pnpm"), 0o755);
      const command = (yield* startCommand(root, "apps/web")) ?? "";
      const run = () =>
        NodeChildProcess.spawnSync("/bin/sh", ["-c", command], {
          encoding: "utf8",
          env: { ...process.env, PATH: `${NodePath.join(root, "tools")}:${process.env.PATH}` },
        })
          .stdout.replaceAll(NodeFS.realpathSync(root), "")
          .replaceAll(root, "")
          .split("\n")
          .filter((line) => line.includes(": ") && !line.startsWith("project-x"));
      const [install, start] = [": install --frozen-lockfile", "/apps/web: run dev"];
      assert.deepEqual(run(), [install, start]);
      assert.deepEqual(run(), [start]);
      NodeFS.writeFileSync(NodePath.join(root, "pnpm-lock.yaml"), "b");
      assert.deepEqual(run(), [install, start]);
    }),
  );
});
