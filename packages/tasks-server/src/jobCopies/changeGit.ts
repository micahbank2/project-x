import type { JobCopyFile, ProjectChangeUndoResult } from "@t3tools/tasks-contracts/v1";
import * as Effect from "effect/Effect";

import type { RunGit } from "./jobCopyGit.ts";

const CHANGES = "refs/project-x/change";
/** One name for each change that is taken out now. */
const UNDONE = "refs/project-x/undone";
const UNDO_TRAILER = "Project-X-Undo";
const SHOWN = 50;
const FIELD = "%x1f";
const RECORD = "%x1e";
const FORMAT = [`%H`, `%P`, `%ct`, `%s`, `%(trailers:key=${UNDO_TRAILER},valueonly)`].join(FIELD);

export interface Change {
  readonly id: string;
  readonly title: string;
  readonly at: number;
  /** The encoded task it came from, or null. */
  readonly job: string | null;
  readonly undone: boolean;
  /** The project just before it. */
  readonly before: string | null;
}

/** What went into a project, and taking one thing back out while what came later stays. */
export function makeChangeGit<E, R>(git: {
  readonly run: RunGit<E>;
  readonly email: (root: string) => Effect.Effect<string, E>;
  readonly treeOf: (root: string, commit: string) => Effect.Effect<string, E>;
  readonly snapshot: (root: string) => Effect.Effect<string, E | R>;
  readonly filesBetween: (
    root: string,
    from: string,
    to: string,
  ) => Effect.Effect<ReadonlyArray<JobCopyFile>, E>;
  readonly bringIn: (
    root: string,
    ours: string,
    tree: string,
    message: string,
  ) => Effect.Effect<unknown, E | R>;
}) {
  const { run } = git;

  /** Remembers which job a change came from, and keeps one that no saved version holds. */
  const record = (root: string, job: string, commit: string) =>
    run(root, ["update-ref", `${CHANGES}/${job}/${commit}`, commit]).pipe(Effect.asVoid);

  const read = Effect.fn("changeGit.read")(function* (root: string, args: ReadonlyArray<string>) {
    const { stdout } = yield* run(root, ["log", `--format=${FORMAT}${RECORD}`, ...args]);
    return stdout
      .split("\x1e")
      .map((entry) => entry.trimStart().split("\x1f"))
      .flatMap(([id = "", parents = "", at = "0", title = "", undo = ""]) =>
        id === "" || undo.trim() !== ""
          ? []
          : [{ id, title, at: Number(at), before: parents.split(" ")[0] || null }],
      );
  });

  const refs = Effect.fn("changeGit.refs")(function* (root: string, under: string) {
    const { stdout } = yield* run(root, [
      "for-each-ref",
      "--sort=-committerdate",
      "--format=%(refname) %(objectname)",
      `${under}/`,
    ]);
    return stdout
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => {
        const [name = "", commit = ""] = line.split(" ");
        return { name: name.slice(under.length + 1), commit };
      });
  });

  /** Newest first: work that was added, and versions saved under the person's own name. */
  const list = Effect.fn("changeGit.list")(function* (root: string) {
    const [added, undone, email] = yield* Effect.all([
      refs(root, CHANGES),
      refs(root, UNDONE),
      git.email(root),
    ]);
    const jobs = new Map(
      added.map(({ name, commit }) => [commit, name.split("/")[0] ?? null] as const),
    );
    const out = new Set(undone.map(({ commit }) => commit));
    const kept = added.slice(0, SHOWN).map(({ commit }) => commit);
    const saved = yield* read(root, [
      "--first-parent",
      `--max-count=${SHOWN}`,
      "--fixed-strings",
      `--author=<${email}>`,
      "HEAD",
    ]);
    const others = kept.length === 0 ? [] : yield* read(root, ["--no-walk=unsorted", ...kept]);
    return [...new Map([...saved, ...others].map((change) => [change.id, change])).values()]
      .toSorted((a, b) => b.at - a.at)
      .slice(0, SHOWN)
      .map((change): Change => ({
        ...change,
        job: jobs.get(change.id) ?? null,
        undone: out.has(change.id),
      }));
  });

  const find = (root: string, id: string) =>
    list(root).pipe(Effect.map((changes) => changes.find((change) => change.id === id) ?? null));

  const files = Effect.fn("changeGit.files")(function* (root: string, id: string) {
    const change = yield* find(root, id);
    if (change === null || change.before === null) return [];
    return yield* git.filesBetween(root, change.before, change.id);
  });

  /** Null when there is no such change. A clash touches nothing. */
  const undo = Effect.fn("changeGit.undo")(function* (root: string, id: string, out: boolean) {
    const change = yield* find(root, id);
    if (change === null || change.before === null) return null;
    const [from, to] = out ? [change.id, change.before] : [change.before, change.id];
    const ours = yield* git.snapshot(root);
    const merged = yield* run(
      root,
      [
        "merge-tree",
        "--write-tree",
        "--name-only",
        "--no-messages",
        `--merge-base=${from}`,
        ours,
        to,
      ],
      { allowFailure: true },
    );
    const [tree, ...clashes] = merged.stdout.split("\n").filter((line) => line !== "");
    if (tree === undefined || merged.exitCode > 1)
      return yield* Effect.die(new Error("Git could not work out the project without the change."));
    if (merged.exitCode === 1)
      return { clashes: [...new Set(clashes)] } satisfies ProjectChangeUndoResult;
    if (tree !== (yield* git.treeOf(root, ours)))
      yield* git.bringIn(
        root,
        ours,
        tree,
        `${out ? "Undo" : "Put back"}: ${change.title}\n\n${UNDO_TRAILER}: ${change.id}`,
      );
    const mark = `${UNDONE}/${change.id}`;
    yield* run(root, out ? ["update-ref", mark, change.id] : ["update-ref", "-d", mark]);
    return { clashes: [] } satisfies ProjectChangeUndoResult;
  });

  return { record, list, files, undo };
}
