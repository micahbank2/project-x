// oxlint-disable effecttsgo/node-builtin-import -- the tests run real Git in real folders
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { makeJobCopyGit, type RunGit } from "./jobCopyGit.ts";

const git = (cwd: string, args: ReadonlyArray<string>, env?: NodeJS.ProcessEnv) =>
  NodeChildProcess.spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
const run: RunGit<never> = (cwd, args, options) =>
  Effect.suspend(() => {
    const { status, stdout, stderr } = git(cwd, args, options?.env);
    return status === 0 || options?.allowFailure
      ? Effect.succeed({ exitCode: status ?? 1, stdout })
      : Effect.die(new Error(`git ${args.join(" ")}: ${stderr}`));
  });

const TASK = "task:1234 ~x";
const LINES = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

/** A project with one saved version, and the job's copy of it. */
const setUp = Effect.fn("setUp")(function* (before?: (root: string) => void) {
  const folder = yield* Effect.acquireRelease(
    Effect.sync(() => NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "job-copy-"))),
    (path) => Effect.sync(() => NodeFS.rmSync(path, { recursive: true, force: true })),
  );
  const root = NodePath.join(folder, "app");
  NodeFS.mkdirSync(root);
  const file = (at: string, name: string) => ({
    read: () => NodeFS.readFileSync(NodePath.join(at, name), "utf8"),
    write: (text: string) => NodeFS.writeFileSync(NodePath.join(at, name), text),
    exists: () => NodeFS.existsSync(NodePath.join(at, name)),
  });
  git(root, ["init", "-b", "main"]);
  git(root, ["config", "user.email", "person@example.com"]);
  git(root, ["config", "user.name", "Person"]);
  file(root, "page.txt").write(LINES.join("\n"));
  file(root, ".gitignore").write(".env\nnode_modules\n");
  file(root, ".env").write("KEY=1");
  git(root, ["add", "-A"]);
  git(root, ["commit", "-m", "First"]);
  before?.(root);

  const jobs = yield* makeJobCopyGit(run);
  const copies = { count: 0 };
  const copy = Effect.fn("copy")(function* () {
    const start = yield* jobs.startingPoint(root, TASK);
    const path = NodePath.join(folder, `copy-${copies.count++}`);
    git(root, ["branch", "--force", jobs.branchOf(TASK), start]);
    git(root, ["worktree", "add", path, jobs.branchOf(TASK)]);
    yield* jobs.markCopy(path, TASK);
    yield* jobs.copyPrivateSettings(root, path);
    return path;
  });
  return { root, jobs, copy, file, folder };
});
const change = (line: number, to: string) =>
  LINES.map((text, index) => (index === line ? to : text)).join("\n");
const status = (root: string) => git(root, ["status", "--porcelain"]).stdout;
const log = (root: string) => git(root, ["log", "--format=%s"]).stdout.trim().split("\n");

it.layer(NodeServices.layer)("a job's own copy", (it) => {
  it.effect("says which words a page gained, so the preview can open at them", () =>
    Effect.gen(function* () {
      const { root, jobs, copy, file } = yield* setUp();
      file(root, "index.html").write("<p>Hours</p>\n<p>Hours <b>9 to 2</b></p>\n");
      git(root, ["add", "."]);
      git(root, ["commit", "-m", "Page"]);
      const path = yield* copy();
      file(path, "index.html").write(
        '<p>Hours</p>\n<p>Hours <b>9 to 3</b></p>\n<p class="new">Cash &amp; bags</p>\n',
      );
      const { page } = yield* jobs.look(root, TASK, true);
      assert.deepEqual(page?.words, ["9 to 3", "Cash & bags"]);
    }),
  );

  it.effect(
    "keeps the project as it is until the work is added, then saves it as one version",
    () =>
      Effect.gen(function* () {
        const { root, jobs, copy, file } = yield* setUp();
        const path = yield* copy();
        assert.equal(file(path, ".env").read(), "KEY=1");
        // Committed, uncommitted and new work all count, on whichever branch the worker is.
        git(path, ["switch", "-c", "elsewhere"]);
        file(path, "page.txt").write(change(0, "ONE"));
        git(path, ["commit", "-am", "wip"]);
        file(path, "new file.txt").write("new");
        assert.deepEqual(yield* jobs.waiting(root), []);
        yield* jobs.save(root, TASK);
        assert.deepEqual(yield* jobs.waiting(root), [TASK]);
        assert.equal(file(root, "page.txt").read(), LINES.join("\n"));

        const seen = yield* jobs.look(root, TASK, true);
        assert.deepEqual(seen, {
          type: "ready",
          newer: null,
          page: null,
          clashes: [],
          files: [
            { path: "new file.txt", added: 1, removed: 0 },
            { path: "page.txt", added: 1, removed: 1 },
          ],
        });
        const result = yield* jobs.add(root, TASK, "Booking page");
        assert.isTrue(result.added && result.committed);
        assert.equal(file(root, "page.txt").read(), change(0, "ONE"));
        assert.equal(file(root, "new file.txt").read(), "new");
        assert.deepEqual(log(root), ["Booking page", "First"]);
        assert.equal(status(root), "");
        assert.isFalse(NodeFS.existsSync(path));
        assert.deepEqual(yield* jobs.waiting(root), []);

        // The same job goes on later, from the project as it is by then.
        file(root, "page.txt").write(change(8, "NINE"));
        const again = yield* copy();
        assert.equal(file(again, "page.txt").read(), change(8, "NINE"));
      }),
  );

  it.effect("starts from unsaved work and adds to it without saving or staging it", () =>
    Effect.gen(function* () {
      const { root, jobs, copy, file } = yield* setUp((at) => {
        NodeFS.writeFileSync(NodePath.join(at, "page.txt"), change(8, "mine"));
        NodeFS.writeFileSync(NodePath.join(at, "draft.txt"), "draft");
      });
      const before = status(root);
      const path = yield* copy();
      assert.equal(status(root), before);
      assert.equal(file(path, "draft.txt").read(), "draft");
      file(path, "page.txt").write(file(path, "page.txt").read().replace("one", "ONE"));
      // The person goes on working meanwhile.
      file(root, "draft.txt").write("draft two");

      const result = yield* jobs.add(root, TASK, "Booking page");
      assert.isTrue(result.added);
      assert.isFalse(result.committed);
      assert.equal(file(root, "page.txt").read(), change(8, "mine").replace("one", "ONE"));
      assert.equal(file(root, "draft.txt").read(), "draft two");
      assert.deepEqual(log(root), ["First"]);
      assert.equal(status(root), before);
    }),
  );

  it.effect("changes nothing on a clash, and adds the work once the worker has settled it", () =>
    Effect.gen(function* () {
      const { root, jobs, copy, file } = yield* setUp();
      const path = yield* copy();
      file(path, "page.txt").write(change(0, "job"));
      file(root, "page.txt").write(change(0, "person"));

      const clash = yield* jobs.add(root, TASK, "Booking page");
      assert.deepInclude(clash, { type: "clash", clashes: ["page.txt"], added: false });
      assert.equal(file(root, "page.txt").read(), change(0, "person"));
      assert.deepEqual(yield* jobs.waiting(root), [TASK]);

      git(path, ["commit", "-am", "job"]);
      git(path, ["merge", clash.newer ?? ""]);
      file(path, "page.txt").write(change(0, "both"));
      git(path, ["commit", "-am", "settled"]);
      assert.isTrue((yield* jobs.add(root, TASK, "Booking page")).added);
      assert.equal(file(root, "page.txt").read(), change(0, "both"));
    }),
  );

  it.effect("takes one change back out, keeps what came later, and can put it back", () =>
    Effect.gen(function* () {
      const { root, jobs, copy, file } = yield* setUp();
      file(yield* copy(), "page.txt").write(change(0, "ONE"));
      const { change: id } = yield* jobs.add(root, TASK, "Booking page");
      file(root, "page.txt").write(file(root, "page.txt").read().replace("nine", "NINE"));
      git(root, ["commit", "-am", "By hand"]);
      const seen = () =>
        Effect.map(jobs.changes(root), (list) =>
          list
            .map(({ title, taskId, undone, canUndo }) => [title, taskId, undone, canUndo])
            .toSorted((a, b) => String(a[0]).localeCompare(String(b[0]))),
        );
      assert.deepEqual(yield* seen(), [
        ["Booking page", TASK, false, true],
        ["By hand", null, false, true],
        ["First", null, false, false],
      ]);
      assert.deepEqual(yield* jobs.changeFiles(root, id ?? ""), [
        { path: "page.txt", added: 1, removed: 1 },
      ]);

      assert.deepEqual(yield* jobs.undoChange(root, id ?? "", true), { clashes: [] });
      assert.equal(file(root, "page.txt").read(), change(8, "NINE"));
      assert.equal(status(root), "");
      assert.deepInclude(yield* seen(), ["Booking page", TASK, true, true]);
      assert.lengthOf(yield* seen(), 3);

      yield* jobs.undoChange(root, id ?? "", false);
      assert.equal(file(root, "page.txt").read(), change(0, "ONE").replace("nine", "NINE"));
      assert.deepInclude(yield* seen(), ["Booking page", TASK, false, true]);

      // Something newer in the same place stays, and nothing else is touched.
      file(root, "page.txt").write(change(0, "newer"));
      assert.deepEqual(yield* jobs.undoChange(root, id ?? "", true), { clashes: ["page.txt"] });
      assert.equal(file(root, "page.txt").read(), change(0, "newer"));
      assert.isNull(yield* jobs.undoChange(root, "HEAD", true));
    }),
  );

  it.effect("undoes work that went in beside unsaved work, without saving that work", () =>
    Effect.gen(function* () {
      const { root, jobs, copy, file } = yield* setUp((at) =>
        NodeFS.writeFileSync(NodePath.join(at, "page.txt"), change(8, "mine")),
      );
      const path = yield* copy();
      file(path, "page.txt").write(file(path, "page.txt").read().replace("one", "ONE"));
      file(path, "new.txt").write("new");
      const { change: id } = yield* jobs.add(root, TASK, "Booking page");
      yield* jobs.undoChange(root, id ?? "", true);
      assert.equal(file(root, "page.txt").read(), change(8, "mine"));
      assert.isFalse(file(root, "new.txt").exists());
      assert.deepEqual(log(root), ["First"]);
      yield* jobs.undoChange(root, id ?? "", false);
      assert.equal(file(root, "new.txt").read(), "new");
    }),
  );

  it.effect("adds two jobs that touch different places, one after the other", () =>
    Effect.gen(function* () {
      const { root, jobs, copy, file, folder } = yield* setUp();
      const first = yield* copy();
      const other = NodePath.join(folder, "other");
      const start = yield* jobs.startingPoint(root, "task-other");
      git(root, ["worktree", "add", "-b", jobs.branchOf("task-other"), other, start]);
      file(first, "page.txt").write(change(0, "ONE"));
      file(other, "page.txt").write(change(8, "NINE"));
      yield* jobs.add(root, TASK, "First job");
      assert.isTrue((yield* jobs.add(root, "task-other", "Second job")).committed);
      assert.equal(file(root, "page.txt").read(), change(0, "ONE").replace("nine", "NINE"));
      assert.deepEqual(log(root), ["Second job", "First job", "First"]);
    }),
  );

  it.effect("shows finished work together with what the project gained meanwhile", () =>
    Effect.gen(function* () {
      const { root, jobs, copy, file } = yield* setUp();
      const path = yield* copy();
      file(path, "page.txt").write(change(0, "ONE"));
      git(path, ["commit", "-am", "job"]);
      file(root, "page.txt").write(change(8, "NINE"));
      file(root, "added.txt").write("added");
      const both = change(0, "ONE").replace("nine", "NINE");

      // A worker that is still writing keeps its copy as it left it.
      yield* jobs.look(root, TASK, false);
      assert.equal(file(path, "page.txt").read(), change(0, "ONE"));

      const only = [{ path: "page.txt", added: 1, removed: 1 }];
      assert.deepEqual((yield* jobs.look(root, TASK, true)).files, only);
      assert.equal(file(path, "page.txt").read(), both);
      assert.equal(file(path, "added.txt").read(), "added");
      assert.equal(file(root, "page.txt").read(), change(8, "NINE"));
      assert.deepEqual((yield* jobs.look(root, TASK, true)).files, only);
      assert.deepEqual(yield* jobs.waiting(root), [TASK]);
      assert.isTrue((yield* jobs.add(root, TASK, "Booking page")).added);
      assert.equal(file(root, "page.txt").read(), both);
    }),
  );

  it.effect("sees a same-length edit made in the second Git last looked", () =>
    Effect.gen(function* () {
      const { root, jobs, copy, file } = yield* setUp();
      const path = yield* copy();
      const page = NodePath.join(path, "page.txt");
      const index = git(path, ["rev-parse", "--path-format=absolute", "--git-path", "index"]);
      const long = 1_000_000_000;
      git(root, ["config", "core.trustctime", "false"]);
      NodeFS.utimesSync(page, long, long);
      git(path, ["update-index", "--refresh"]);
      file(path, "page.txt").write(change(0, "ONE"));
      for (const at of [page, index.stdout.trim()]) NodeFS.utimesSync(at, long, long);
      yield* jobs.save(root, TASK);
      assert.deepEqual(yield* jobs.waiting(root), [TASK]);
    }),
  );

  it.effect("finds the page to show, unless the project has to be built first", () =>
    Effect.gen(function* () {
      const { root, jobs, copy, file } = yield* setUp((at) => {
        NodeFS.mkdirSync(NodePath.join(at, "site"));
        NodeFS.writeFileSync(NodePath.join(at, "site", "index.html"), "<p>Hi</p>");
        git(at, ["add", "-A"]);
        git(at, ["commit", "-m", "Site"]);
      });
      const path = yield* copy();
      const pageAfter = Effect.fn("pageAfter")(function* (name: string, text: string) {
        file(path, name).write(text);
        const { page } = yield* jobs.look(root, TASK, true);
        return page === null ? null : NodePath.relative(NodeFS.realpathSync(path), page.path);
      });
      assert.isNull(yield* pageAfter("notes.txt", "notes"));
      assert.equal(yield* pageAfter("site/look.css", "p {}"), "site/index.html");
      assert.equal(yield* pageAfter("site/about.html", "<p>Us</p>"), "site/about.html");
      assert.equal(yield* pageAfter("index.html", "<p>Home</p>"), "index.html");
      assert.isNull(yield* pageAfter("package.json", '{"scripts":{"dev":"vite"}}'));
    }),
  );

  it.effect(
    "fills a folder with what the person would get, and keeps what an app wrote there",
    () =>
      Effect.gen(function* () {
        const { root, jobs, copy, file, folder } = yield* setUp();
        const path = yield* copy();
        file(path, "page.txt").write(change(0, "ONE"));
        file(root, "page.txt").write(change(8, "NINE"));
        const shown = NodePath.join(folder, "shown");
        yield* jobs.stage(root, TASK, shown);
        assert.equal(file(shown, "page.txt").read(), change(0, "ONE").replace("nine", "NINE"));
        assert.equal(file(shown, ".env").read(), "KEY=1");

        // A started app writes files. None of them may reach the project or the job.
        NodeFS.mkdirSync(NodePath.join(shown, "node_modules"));
        file(shown, "node_modules/installed").write("yes");
        file(shown, "junk.txt").write("junk");
        file(shown, "page.txt").write("changed by the app");
        const { files } = yield* jobs.look(root, TASK, true);
        assert.deepEqual(files, [{ path: "page.txt", added: 1, removed: 1 }]);
        yield* jobs.stage(root, null, shown);
        assert.equal(file(shown, "page.txt").read(), change(8, "NINE"));
        assert.isFalse(file(shown, "junk.txt").exists());
        assert.isTrue(file(shown, "node_modules/installed").exists());
        assert.isFalse(file(root, "junk.txt").exists());

        NodeFS.rmSync(shown, { recursive: true });
        yield* jobs.stage(root, TASK, shown);
        assert.isTrue(file(shown, "page.txt").exists());
      }),
  );

  it.effect("says a folder without its own saved versions cannot have copies", () =>
    Effect.gen(function* () {
      const { root, jobs, folder } = yield* setUp();
      const inside = NodePath.join(root, "inside");
      NodeFS.mkdirSync(inside);
      const empty = NodePath.join(folder, "empty");
      NodeFS.mkdirSync(empty);
      assert.isNull(yield* jobs.projectHead(inside));
      assert.isNull(yield* jobs.projectHead(empty));
      git(empty, ["init"]);
      assert.isNull(yield* jobs.projectHead(empty));
      assert.isNotNull(yield* jobs.projectHead(root));
    }),
  );
});
