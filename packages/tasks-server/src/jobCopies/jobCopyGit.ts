import type { JobCopyAddResult, JobCopyFile, JobCopyState } from "@t3tools/tasks-contracts/v1";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import { hasApp } from "./appCommand.ts";
import { makeChangeGit } from "./changeGit.ts";
import { newWords } from "./newWords.ts";

export interface GitOutput {
  readonly exitCode: number;
  readonly stdout: string;
}
export type RunGit<E> = (
  cwd: string,
  args: ReadonlyArray<string>,
  options?: { readonly env?: NodeJS.ProcessEnv; readonly allowFailure?: boolean },
) => Effect.Effect<GitOutput, E>;

/** All state is in the project's own refs, so it survives a restart and a removed copy. */
const REFS = "refs/project-x/job";
/** base: the project as the copy last matched it. tip: the job's work. offered: the project's
 * state a clashing job was told to bring in. */
/** Git refuses some characters in a name, and a task id may have them. */
const encoded = (taskId: string) => Buffer.from(taskId, "utf8").toString("hex");
const decoded = (name: string) => Buffer.from(name, "hex").toString("utf8");
const jobRef = (taskId: string, name: "base" | "tip" | "offered") =>
  `${REFS}/${encoded(taskId)}/${name}`;

const NOTHING: JobCopyState = { type: "none", files: [], clashes: [], newer: null, page: null };
const clashOf = (taskId: string, clashes: ReadonlyArray<string>): JobCopyState => ({
  type: "clash",
  files: [],
  clashes,
  newer: jobRef(taskId, "offered"),
  page: null,
});
const lines = (text: string) => text.split("\n").filter((line) => line !== "");

export const makeJobCopyGit = Effect.fn("makeJobCopyGit")(function* <E>(run: RunGit<E>) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const text = (cwd: string, args: ReadonlyArray<string>, env?: NodeJS.ProcessEnv) =>
    run(cwd, args, env === undefined ? {} : { env }).pipe(
      Effect.map(({ stdout }) => stdout.trim()),
    );
  /** The commit a name stands for, or null. */
  const commitOf = (cwd: string, name: string) =>
    run(cwd, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${name}^{commit}`], {
      allowFailure: true,
    }).pipe(Effect.map((result) => (result.exitCode === 0 ? result.stdout.trim() : null)));
  const treeOf = (cwd: string, commit: string) => text(cwd, ["rev-parse", `${commit}^{tree}`]);

  /** Commits need a name. The person's own is used when Git has one. */
  const identity = Effect.fn("jobCopyGit.identity")(function* (cwd: string) {
    const known = yield* run(cwd, ["config", "user.email"], { allowFailure: true });
    if (known.exitCode === 0 && known.stdout.trim() !== "") return {};
    const [name, email] = ["Project X", "project-x@localhost"];
    return {
      GIT_AUTHOR_NAME: name,
      GIT_AUTHOR_EMAIL: email,
      GIT_COMMITTER_NAME: name,
      GIT_COMMITTER_EMAIL: email,
    };
  });
  const commitTree = Effect.fn("jobCopyGit.commitTree")(function* (
    cwd: string,
    tree: string,
    parent: string,
    message: string,
  ) {
    return yield* text(
      cwd,
      ["commit-tree", tree, "-p", parent, "-m", message],
      yield* identity(cwd),
    );
  });

  /**
   * The folder exactly as it is, unsaved and new files included, as a commit. It uses an index of
   * its own, so what the person has staged stays as it was. HEAD itself when nothing differs.
   */
  const snapshot = Effect.fn("jobCopyGit.snapshot")(function* (cwd: string) {
    const head = yield* text(cwd, ["rev-parse", "HEAD"]);
    const index = path.resolve(cwd, yield* text(cwd, ["rev-parse", "--git-path", "index"]));
    const folder = yield* fileSystem.makeTempDirectoryScoped({ prefix: "project-x-job-" });
    const own = path.join(folder, "index");
    const env = { GIT_INDEX_FILE: own };
    // The real index knows which files are unchanged, so Git need not read them all again.
    if (yield* fileSystem.exists(index)) {
      const written = Option.getOrNull((yield* fileSystem.stat(index)).mtime);
      yield* fileSystem.copyFile(index, own);
      // Git re-reads files changed in the second its index was written, and tells by this time.
      // A copy with a new time would hide a same-length edit made in that second.
      const second = written === null ? 0 : Math.floor(written.getTime() / 1000);
      yield* fileSystem.utimes(own, second, second);
    } else yield* run(cwd, ["read-tree", head], { env });
    yield* run(cwd, ["add", "--all"], { env });
    const tree = yield* text(cwd, ["write-tree"], env);
    if (tree === (yield* treeOf(cwd, head))) return head;
    return yield* commitTree(cwd, tree, head, "Unsaved work");
  }, Effect.scoped);

  const setRef = (cwd: string, ref: string, commit: string) =>
    run(cwd, ["update-ref", ref, commit]).pipe(Effect.asVoid);
  const dropRef = (cwd: string, ref: string) =>
    run(cwd, ["update-ref", "-d", ref]).pipe(Effect.asVoid);

  /** The folder's own commit, or null when it is no repository of its own with a first commit. */
  const projectHead = Effect.fn("jobCopyGit.projectHead")(function* (root: string) {
    if (!(yield* fileSystem.exists(root))) return null;
    const top = yield* run(root, ["rev-parse", "--show-toplevel"], { allowFailure: true });
    if (top.exitCode !== 0 || top.stdout.trim() === "") return null;
    const [actual, wanted] = yield* Effect.all([
      fileSystem.realPath(top.stdout.trim()),
      fileSystem.realPath(root),
    ]);
    return actual === wanted ? yield* commitOf(root, "HEAD") : null;
  });

  const branchOf = (taskId: string) => {
    const id = taskId.replace(/[^a-zA-Z0-9]/gu, "").slice(-12);
    return `job/${id}`;
  };
  /** Where the job's branch is checked out, if its folder is still there. */
  const copyPath = Effect.fn("jobCopyGit.copyPath")(function* (root: string, taskId: string) {
    const listed = yield* text(root, ["worktree", "list", "--porcelain"]);
    const branch = branchOf(taskId);
    for (const block of listed.split("\n\n")) {
      const folder = /^worktree (.+)$/mu.exec(block)?.[1];
      if (folder === undefined) continue;
      if (!(yield* fileSystem.exists(folder))) continue;
      if (block.split("\n").includes(`branch refs/heads/${branch}`)) return folder;
      // The worker may have switched to another branch, so its own Git folder says whose it is.
      const marker = path.resolve(
        folder,
        yield* text(folder, ["rev-parse", "--git-path", "project-x-job"]),
      );
      const owner = yield* fileSystem.readFileString(marker).pipe(Effect.orElseSucceed(() => ""));
      if (owner === branch) return folder;
    }
    return null;
  });
  const markCopy = Effect.fn("jobCopyGit.markCopy")(function* (folder: string, taskId: string) {
    const marker = path.resolve(
      folder,
      yield* text(folder, ["rev-parse", "--git-path", "project-x-job"]),
    );
    yield* fileSystem.writeFileString(marker, branchOf(taskId));
  });

  /** Files such as .env are left out of Git, and a project often cannot run without them. */
  const copyPrivateSettings = Effect.fn("jobCopyGit.copyPrivateSettings")(function* (
    root: string,
    folder: string,
  ) {
    const { stdout } = yield* run(root, [
      "ls-files",
      "--others",
      "--ignored",
      "--exclude-standard",
      "--directory",
      "-z",
    ]);
    for (const file of stdout.split("\0")) {
      if (!/(?:^|\/)\.env(?:\.[\w.-]+)?$/u.test(file)) continue;
      const target = path.join(folder, file);
      yield* fileSystem.makeDirectory(path.dirname(target), { recursive: true });
      yield* fileSystem.copyFile(path.join(root, file), target);
    }
  });

  /** Points the job at the project as it is now, unless it holds work that is not added yet. */
  const startingPoint = Effect.fn("jobCopyGit.startingPoint")(function* (
    root: string,
    taskId: string,
  ) {
    const [base, tip] = yield* Effect.all([
      commitOf(root, jobRef(taskId, "base")),
      commitOf(root, jobRef(taskId, "tip")),
    ]);
    if (base !== null && tip !== null && (yield* treeOf(root, base)) !== (yield* treeOf(root, tip)))
      return tip;
    const now = yield* snapshot(root);
    yield* setRef(root, jobRef(taskId, "base"), now);
    yield* setRef(root, jobRef(taskId, "tip"), now);
    yield* dropRef(root, jobRef(taskId, "offered"));
    return now;
  });

  /** Keeps what is in the copy now, whether or not the worker committed it. */
  const save = Effect.fn("jobCopyGit.save")(function* (root: string, taskId: string) {
    const folder = yield* copyPath(root, taskId);
    if (folder !== null) yield* setRef(root, jobRef(taskId, "tip"), yield* snapshot(folder));
    return folder;
  });

  const compare = Effect.fn("jobCopyGit.compare")(function* (root: string, taskId: string) {
    const [firstBase, tip, offered] = yield* Effect.all([
      commitOf(root, jobRef(taskId, "base")),
      commitOf(root, jobRef(taskId, "tip")),
      commitOf(root, jobRef(taskId, "offered")),
    ]);
    if (firstBase === null || tip === null) return null;
    // A worker that brought the project's newer state in has already settled those places.
    const settled =
      offered !== null &&
      (yield* run(root, ["merge-base", "--is-ancestor", offered, tip], { allowFailure: true }))
        .exitCode === 0;
    const base = settled ? offered : firstBase;
    const ours = yield* snapshot(root);
    const merged = yield* run(
      root,
      [
        "merge-tree",
        "--write-tree",
        "--name-only",
        "--no-messages",
        `--merge-base=${base}`,
        ours,
        tip,
      ],
      { allowFailure: true },
    );
    const [tree, ...clashes] = lines(merged.stdout);
    if (merged.exitCode === 1 && tree !== undefined)
      return { ours, tip, tree: null, clashes: [...new Set(clashes)] };
    if (merged.exitCode !== 0 || tree === undefined)
      return yield* Effect.die(new Error("Git could not compare the job's copy with the project."));
    return { ours, tip, tree, clashes: [] };
  });

  const filesBetween = Effect.fn("jobCopyGit.filesBetween")(function* (
    root: string,
    from: string,
    to: string,
  ) {
    const { stdout } = yield* run(root, ["diff", "--numstat", "--no-renames", "-z", from, to]);
    return stdout
      .split("\0")
      .filter((record) => record !== "")
      .map((record): JobCopyFile => {
        const [added, removed, ...rest] = record.split("\t");
        const count = (value: string | undefined) =>
          value === undefined || value === "-" ? null : Number(value);
        return { path: rest.join("\t"), added: count(added), removed: count(removed) };
      });
  });

  /**
   * The page a person would open to see the work: a changed one, or the one a changed style or
   * picture belongs to. None where the page belongs to an app that has to be started first.
   */
  const pageOf = Effect.fn("jobCopyGit.pageOf")(function* (
    folder: string,
    files: ReadonlyArray<JobCopyFile>,
  ) {
    const has = (...parts: ReadonlyArray<string>) => fileSystem.exists(path.join(folder, ...parts));
    const above = (directory: string): ReadonlyArray<string> =>
      directory === "." ? ["."] : [directory, ...above(path.dirname(directory))];
    const depth = (file: string) => file.split("/").length;
    const changed = files
      .map((file) => file.path)
      .filter((file) => /\.html?$/iu.test(file))
      .toSorted(
        (a, b) =>
          Number(/(?:^|\/)index\.html?$/iu.test(b)) - Number(/(?:^|\/)index\.html?$/iu.test(a)) ||
          depth(a) - depth(b),
      );
    const owners = files.flatMap((file) =>
      /\.(?:css|m?js|svg|png|jpe?g|webp|gif)$/iu.test(file.path)
        ? above(path.dirname(file.path)).map((directory) => path.join(directory, "index.html"))
        : [],
    );
    for (const page of new Set([...changed, ...owners])) {
      if (!(yield* has(page))) continue;
      const built = yield* Effect.forEach(above(path.dirname(page)), (directory) =>
        hasApp(path.join(folder, directory)).pipe(
          Effect.provideService(FileSystem.FileSystem, fileSystem),
          Effect.provideService(Path.Path, path),
        ),
      );
      return built.includes(true) ? null : { folder, path: path.join(folder, page) };
    }
    return null;
  });

  const pageWithWords = Effect.fn("jobCopyGit.pageWithWords")(function* (
    root: string,
    folder: string,
    files: ReadonlyArray<JobCopyFile>,
    from: string,
    to: string,
  ) {
    const page = yield* pageOf(folder, files);
    if (page === null) return null;
    const { stdout } = yield* run(root, [
      "diff",
      "--unified=0",
      "--no-renames",
      "--no-ext-diff",
      "--no-color",
      from,
      to,
      "--",
      `:(top,literal)${path.relative(folder, page.path)}`,
    ]);
    return { ...page, words: newWords(stdout) };
  });

  /** Writes what differs between two commits into a folder. Git checks all of it before it writes. */
  const applyBetween = Effect.fn("jobCopyGit.applyBetween")(function* (
    folder: string,
    from: string,
    to: string,
  ) {
    const temporary = yield* fileSystem.makeTempDirectoryScoped({ prefix: "project-x-job-" });
    const patch = path.join(temporary, "work.patch");
    yield* run(folder, ["diff", "--binary", "--no-renames", `--output=${patch}`, from, to]);
    yield* run(folder, ["apply", "--whitespace=nowarn", patch]);
  }, Effect.scoped);

  /**
   * Brings what the project gained since into the copy, so the page shown from it is the one the
   * person gets. Only for a copy no worker is writing in.
   */
  const catchUp = Effect.fn("jobCopyGit.catchUp")(function* (
    root: string,
    taskId: string,
    folder: string,
    compared: { readonly ours: string; readonly tip: string; readonly tree: string },
  ) {
    if ((yield* treeOf(root, compared.tip)) === compared.tree) return;
    yield* applyBetween(folder, compared.tip, compared.tree);
    yield* setRef(root, jobRef(taskId, "tip"), yield* snapshot(folder));
    yield* setRef(root, jobRef(taskId, "base"), compared.ours);
    yield* dropRef(root, jobRef(taskId, "offered"));
  });

  const look = Effect.fn("jobCopyGit.look")(function* (
    root: string,
    taskId: string,
    idle: boolean,
  ) {
    const folder = yield* save(root, taskId);
    const compared = yield* compare(root, taskId);
    if (compared === null) return NOTHING;
    if (compared.tree === null) {
      yield* setRef(root, jobRef(taskId, "offered"), compared.ours);
      return clashOf(taskId, compared.clashes);
    }
    const { ours, tip, tree } = compared;
    const files = yield* filesBetween(root, ours, tree);
    if (files.length > 0) {
      if (idle && folder !== null) yield* catchUp(root, taskId, folder, { ours, tip, tree });
      return {
        type: "ready",
        files,
        clashes: [],
        newer: null,
        page: folder === null ? null : yield* pageWithWords(root, folder, files, ours, tree),
      } satisfies JobCopyState;
    }
    // The project already has all of it, so nothing waits any more.
    yield* setRef(root, jobRef(taskId, "base"), tip);
    return NOTHING;
  });

  /** Puts a tree in the project: as a saved version, or into the files beside unsaved work. */
  const bringIn = Effect.fn("jobCopyGit.bringIn")(function* (
    root: string,
    ours: string,
    tree: string,
    message: string,
  ) {
    const commit = yield* commitTree(root, tree, ours, message);
    const committed = ours === (yield* text(root, ["rev-parse", "HEAD"]));
    // Unsaved work is not ours to commit.
    if (committed) yield* run(root, ["merge", "--ff-only", "--quiet", commit]);
    else yield* applyBetween(root, ours, tree);
    return { commit, committed };
  });

  const changes = makeChangeGit({
    run,
    email: Effect.fn("jobCopyGit.email")(function* (root: string) {
      return (
        (yield* identity(root)).GIT_AUTHOR_EMAIL ?? (yield* text(root, ["config", "user.email"]))
      );
    }),
    treeOf,
    snapshot,
    filesBetween,
    bringIn,
  });

  const add = Effect.fn("jobCopyGit.add")(function* (root: string, taskId: string, title: string) {
    const folder = yield* save(root, taskId);
    const compared = yield* compare(root, taskId);
    const refuse = (state: JobCopyState): JobCopyAddResult => ({
      ...state,
      added: false,
      committed: false,
      change: null,
    });
    if (compared === null) return refuse(NOTHING);
    const { ours, tip, tree } = compared;
    if (tree === null) {
      yield* setRef(root, jobRef(taskId, "offered"), ours);
      return refuse(clashOf(taskId, compared.clashes));
    }
    const files = yield* filesBetween(root, ours, tree);
    const gained = files.length > 0 ? yield* bringIn(root, ours, tree, title) : null;
    if (gained !== null) yield* changes.record(root, encoded(taskId), gained.commit);
    yield* setRef(root, jobRef(taskId, "base"), tip);
    yield* dropRef(root, jobRef(taskId, "offered"));
    // Everything in it is saved in the tip. A job that goes on gets a new copy.
    if (folder !== null)
      yield* run(root, ["worktree", "remove", "--force", folder]).pipe(
        Effect.catch((cause) =>
          Effect.logWarning("Could not remove a finished job's copy", { taskId, cause }),
        ),
      );
    return {
      type: "none",
      files,
      clashes: [],
      newer: null,
      page: null,
      added: gained !== null,
      committed: gained?.committed ?? false,
      change: gained?.commit ?? null,
    } satisfies JobCopyAddResult;
  });

  /** The job's work as it was last saved, to tell when a started app is behind it. */
  const workOf = Effect.fn("jobCopyGit.workOf")(function* (root: string, taskId: string) {
    const tip = yield* commitOf(root, jobRef(taskId, "tip"));
    return tip === null ? null : yield* treeOf(root, tip);
  });

  /**
   * Fills a folder with the app as the person would get it, to start it there. What a started app
   * writes then never ends up in the project or in the job's work. Files Git ignores stay, so what
   * the last start installed is used again.
   */
  const stage = Effect.fn("jobCopyGit.stage")(function* (
    root: string,
    taskId: string | null,
    folder: string,
  ) {
    let tree: string | null = null;
    if (taskId !== null) {
      yield* save(root, taskId);
      const compared = yield* compare(root, taskId);
      if (compared !== null) tree = compared.tree ?? (yield* treeOf(root, compared.tip));
    }
    tree ??= yield* treeOf(root, yield* snapshot(root));
    const top = yield* run(path.dirname(folder), ["-C", folder, "rev-parse", "--show-toplevel"], {
      allowFailure: true,
    });
    const ready =
      top.exitCode === 0 &&
      (yield* fileSystem.realPath(top.stdout.trim())) === (yield* fileSystem.realPath(folder));
    if (!ready) {
      yield* fileSystem.remove(folder, { recursive: true, force: true });
      yield* run(root, ["worktree", "prune"]);
      yield* run(root, ["worktree", "add", "--force", "--detach", "--no-checkout", folder, "HEAD"]);
    }
    yield* run(folder, ["read-tree", "--reset", "-u", tree]);
    yield* run(folder, ["clean", "-ffdq"]);
    yield* copyPrivateSettings(root, folder);
  });

  /** Jobs whose copy differs from the project as they last matched it. */
  const waiting = Effect.fn("jobCopyGit.waiting")(function* (root: string) {
    const listed = yield* run(root, ["for-each-ref", "--format=%(refname) %(tree)", `${REFS}/`], {
      allowFailure: true,
    });
    if (listed.exitCode !== 0) return [];
    const trees = new Map<string, Map<string, string>>();
    for (const line of lines(listed.stdout)) {
      const [ref = "", tree = ""] = line.split(" ");
      const [taskId = "", name = ""] = ref.slice(REFS.length + 1).split("/");
      const known = trees.get(taskId) ?? new Map<string, string>();
      trees.set(taskId, known.set(name, tree));
    }
    return [...trees].flatMap(([taskId, refs]) =>
      refs.has("tip") && refs.get("tip") !== refs.get("base") ? [decoded(taskId)] : [],
    );
  });

  return {
    projectHead,
    branchOf,
    copyPath,
    markCopy,
    copyPrivateSettings,
    startingPoint,
    commitOf,
    save,
    look,
    add,
    changes: (root: string) =>
      Effect.map(changes.list(root), (list) =>
        list.map(({ job, before, ...change }) => ({
          ...change,
          taskId: job === null ? null : decoded(job),
          canUndo: before !== null,
        })),
      ),
    changeFiles: changes.files,
    workOf,
    stage,
    undoChange: changes.undo,
    waiting,
  };
});
