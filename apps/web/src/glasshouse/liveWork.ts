import type { isCompleteTurnItemRow } from "@t3tools/client-runtime/state/threads";
import * as DateTime from "effect/DateTime";

import { explainApproval } from "./explainRequest";

/** Streamed text changes many times a second, so the rows come without it. */
export type LiveItem = Parameters<typeof isCompleteTurnItemRow>[0]["item"];
type Item = LiveItem;

export interface LiveStep {
  readonly emoji: string;
  readonly says: string;
  /** Milliseconds. For a step that ended, when it ended. */
  readonly at: number;
  readonly failed: boolean;
}

export interface LiveWork {
  readonly now: LiveStep;
  /** Where it stands on its own list, when it keeps one. */
  readonly list: { readonly step: number; readonly of: number; readonly text: string } | null;
  /** What it did before this, the newest first. */
  readonly before: ReadonlyArray<LiveStep>;
  /** The last message it wrote. */
  readonly wroteId: string | null;
  /** How many files it changed. */
  readonly files: number;
  /** A plain reason to go and look, or null. */
  readonly stuck: string | null;
}

const MINUTE = 60_000;
const QUIET = 5;
const SLOW = 10;
const SAME_FAULT = 3;
const SHOWN_BEFORE = 5;

export const active = (item: Item) =>
  item.status === "pending" || item.status === "running" || item.status === "waiting";
export const millis = (time: Item["startedAt"]) =>
  time === null ? 0 : DateTime.toEpochMillis(time);
export const lastTouch = (item: Item) =>
  Math.max(
    millis(item.startedAt),
    millis(item.completedAt),
    "updatedAt" in item ? millis(item.updatedAt) : 0,
  );

export const nameOf = (path: string) =>
  path.split(/[\\/]/u).findLast((part) => part !== "") ?? path;
const quoted = (text: string) => `“${text.length > 60 ? `${text.slice(0, 59)}…` : text}”`;

function field(input: unknown, ...names: ReadonlyArray<string>): string | null {
  if (typeof input !== "object" || input === null) return null;
  for (const name of names) {
    const value = (input as Record<string, unknown>)[name];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return null;
}

/** Kinds of command a person can picture, by how a step starts. The first that fits wins. */
const COMMANDS: ReadonlyArray<readonly [RegExp, string, string, string]> = [
  [
    /^(?:(?:npx|bunx|pnpm|yarn)\s+)?(?:vitest|jest|pytest|playwright\s+test|(?:npm|pnpm|yarn|bun)(?:\s+run)?\s+test|node\s+--test|go\s+test|cargo\s+test)\b/u,
    "🧪",
    "Running the tests",
    "Ran the tests",
  ],
  [
    /^(?:npm|pnpm|yarn|bun|pip3?|python3?\s+-m\s+pip|brew)\s+(?:install|add|ci|i)\b|^(?:npx\s+)?playwright\s+install\b/u,
    "📦",
    "Getting software it needs",
    "Got software it needs",
  ],
  [
    /^(?:npx\s+)?(?:tsc|vite\s+build|next\s+build)\b|^(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?build\b/u,
    "🏗️",
    "Putting the app together",
    "Put the app together",
  ],
  [/^git\s+(?:-C\s+\S+\s+)?commit\b/u, "💾", "Saving a version", "Saved a version"],
];
/** Only a page that really opens counts. The name of a browser alone says nothing. */
const OPENS_A_PAGE =
  /\b(?:chromium|firefox|webkit|puppeteer)\s*\.\s*launch|\bpage\.goto\(|--headless\b|--screenshot\b/u;

/** The steps of a command line. Text that a command writes or passes on is not a step. */
const stepsOf = (command: string) =>
  command
    .replace(/<<-?\s*(["']?)(\w+)\1[\s\S]*?(?:\n\s*\2(?=\s|$)|$)/gu, " ")
    .replace(/"(?:[^"\\]|\\[\s\S])*"|'[^']*'/gu, "_")
    .split(/&&|\|\||[;|\n]/u)
    .map((step) => step.trim().replace(/^(?:\w+=\S*\s+)+/u, ""));

function knownCommand(command: string) {
  const steps = stepsOf(command);
  const known = COMMANDS.find(([pattern]) => steps.some((step) => pattern.test(step)));
  if (known) return known;
  return OPENS_A_PAGE.test(command)
    ? ([null, "🌐", "Trying it in a browser", "Tried it in a browser"] as const)
    : undefined;
}

export interface Words {
  readonly emoji: string;
  readonly doing: string;
  readonly did: string;
  /** The words are this app's own, so they can stand inside a sentence. */
  readonly ours: boolean;
}

const words = (emoji: string, doing: string, did: string): Words => ({
  emoji,
  doing,
  did,
  ours: true,
});

/** Null when nothing plain can be said about the command. */
function commandWords(command: string, description: string | undefined): Words | null {
  const known = knownCommand(command);
  const own = description?.trim().replace(/\.$/u, "");
  // The agent's own words say why, which a command never does.
  if (own) return { emoji: known?.[1] ?? "⚙️", doing: own, did: own, ours: false };
  if (known) return words(known[1], known[2], known[3]);
  const explained = explainApproval({ requestKind: "command", detail: command });
  const says = explained.understood ? explained.steps.at(-1)?.replace(/\.$/u, "") : undefined;
  return says
    ? {
        emoji: /^(?:Read|Show|List|Search|Look|Count|Say|Go to)\b/u.test(says) ? "📖" : "⚙️",
        doing: says,
        did: says,
        ours: false,
      }
    : null;
}

/** Null for housekeeping, such as its own list or the job board. */
function toolWords(name: string, input: unknown): Words | null {
  const tool = name.toLowerCase().replace(/^mcp__/u, "");
  const path = field(input, "file_path", "path", "filePath", "notebook_path");
  if (/^(?:read|view|ls|list)/u.test(tool)) {
    const file = path === null ? "the project" : nameOf(path);
    return words("📖", `Reading ${file}`, `Read ${file}`);
  }
  if (/^(?:grep|glob|search|find)/u.test(tool)) {
    const what = field(input, "pattern", "query");
    return what === null
      ? words("🔎", "Looking through the project", "Looked through the project")
      : words("🔎", `Looking for ${quoted(what)}`, `Looked for ${quoted(what)}`);
  }
  if (/^(?:agent|task)$/u.test(tool)) return words("🤝", "Asking a helper", "Asked a helper");
  if (/browser|preview|screenshot|device|chrome/u.test(tool))
    return words("🌐", "Trying it in a browser", "Tried it in a browser");
  if (/^toolsearch$|todo|task|agent|bot|thread|wait/u.test(tool)) return null;
  const app = /^(.+?)__/u.exec(tool)?.[1]?.replace(/[_-]+/gu, " ");
  return app ? words("🔌", `Using ${app}`, `Used ${app}`) : null;
}

/** Says a step in plain words, or null when there is nothing useful to say. */
export function wordsFor(item: Item): Words | null {
  switch (item.type) {
    case "command_execution":
      return commandWords(item.input, item.description);
    case "file_change": {
      const file = nameOf(item.fileName);
      switch (item.operation) {
        case "create":
          return words("📄", `Making ${file}`, `Made ${file}`);
        case "delete":
          return words("🗑️", `Deleting ${file}`, `Deleted ${file}`);
        case "move":
          return words("📁", `Moving ${file}`, `Moved ${file}`);
        default:
          return words("✏️", `Changing ${file}`, `Changed ${file}`);
      }
    }
    case "file_search":
      return item.pattern
        ? words("🔎", `Looking for ${quoted(item.pattern)}`, `Looked for ${quoted(item.pattern)}`)
        : words("🔎", "Looking through the project", "Looked through the project");
    case "web_search": {
      const what = item.patterns?.[0];
      return what
        ? words("🌍", `Looking up ${quoted(what)}`, `Looked up ${quoted(what)}`)
        : words("🌍", "Looking something up online", "Looked something up online");
    }
    case "subagent":
      return words("🤝", "Waiting for a helper", "Got an answer from a helper");
    case "compaction":
      return words("🧹", "Tidying its memory", "Tidied its memory");
    case "dynamic_tool":
      return toolWords(item.toolName ?? "", item.input);
    default:
      return null;
  }
}

export const WORK: ReadonlySet<Item["type"]> = new Set([
  "command_execution",
  "file_change",
  "file_search",
  "web_search",
  "subagent",
  "compaction",
  "dynamic_tool",
]);
const WAITS: ReadonlySet<Item["type"]> = new Set([
  "approval_request",
  "user_input_request",
  "secret_request",
  "link_request",
  "handoff_request",
  "feedback_request",
]);

/** What makes two steps the same try. */
export const sameTry = (item: Item): string | null =>
  item.type === "command_execution"
    ? item.input
    : item.type === "file_change"
      ? item.fileName
      : null;

function stuckOn(
  work: ReadonlyArray<Item>,
  running: Item | undefined,
  quietSince: number,
  now: number,
): string | null {
  // The same command, or the same file, that keeps failing with no success in between.
  const last = work.findLast((item) => !active(item));
  const key = last && sameTry(last);
  const movedOn = running !== undefined && WORK.has(running.type) && sameTry(running) !== key;
  if (key && !movedOn) {
    let faults = 0;
    for (const item of work.toReversed()) {
      if (sameTry(item) !== key || active(item)) continue;
      // A step the person said no to is not a fault.
      if (item.status !== "failed" || item.toolNonExecutionKind !== undefined) break;
      faults += 1;
    }
    if (faults >= SAME_FAULT) return `The same step failed ${faults} times in a row.`;
  }
  const minutes = (since: number) => Math.floor((now - since) / MINUTE);
  if (running) {
    const took = minutes(millis(running.startedAt));
    return running.startedAt !== null && took >= SLOW
      ? `This one step has been going for ${took} minutes.`
      : null;
  }
  return quietSince > 0 && minutes(quietSince) >= QUIET
    ? `Nothing new for ${minutes(quietSince)} minutes.`
    : null;
}

/** The first plain line of what an agent wrote. */
export function firstLine(text: string): string | null {
  const line = text
    .split("\n")
    .map((part) =>
      part
        .replace(/^[#>\-*\d.\s]+/u, "")
        .replace(/[*_`]/gu, "")
        .trim(),
    )
    .find((part) => part !== "");
  return line === undefined ? null : line.length > 200 ? `${line.slice(0, 199)}…` : line;
}

/** What a working chat does now, read from its newest run. Null before it has done anything. */
export function liveWork(all: ReadonlyArray<Item>, now: number): LiveWork | null {
  const runId = all.findLast((item) => item.runId !== null)?.runId;
  if (runId === undefined) return null;
  const items = all.filter((item) => item.runId === runId);
  const work = items.filter((item) => WORK.has(item.type));
  const quietSince = Math.max(0, ...items.map(lastTouch));

  const waits = items.findLast((item) => WAITS.has(item.type) && item.status === "waiting");
  const current = work.findLast(active);
  const writing = items.findLast((item) => item.type === "assistant_message");

  const before: Array<LiveStep> = [];
  let after: Words | null = null;
  for (const item of work.toReversed()) {
    if (active(item)) continue;
    const said = wordsFor(item);
    if (said === null) continue;
    after ??= said;
    if (before.at(-1)?.says === said.did) continue;
    before.push({
      emoji: said.emoji,
      says: said.did,
      at: lastTouch(item),
      failed: item.status === "failed",
    });
    if (before.length === SHOWN_BEFORE) break;
  }
  const doing = current && wordsFor(current);
  const thinking = after?.ours
    ? `Thinking, after ${after.doing.charAt(0).toLowerCase()}${after.doing.slice(1)}`
    : "Thinking";

  const steps = items.findLast((item) => item.type === "todo_list")?.steps ?? [];
  const at = steps.findIndex((entry) => entry.status !== "completed");

  return {
    now: waits
      ? { emoji: "✋", says: "Waiting for your answer", at: millis(waits.startedAt), failed: false }
      : current && (doing || current.type === "command_execution")
        ? {
            emoji: doing?.emoji ?? "⚙️",
            says: doing?.doing ?? "Running a command",
            at: millis(current.startedAt),
            failed: false,
          }
        : writing?.streaming
          ? { emoji: "✍️", says: "Writing", at: millis(writing.startedAt), failed: false }
          : // A saved point after the last step means that its turn is over.
            items.at(-1)?.type === "checkpoint"
            ? { emoji: "🏁", says: "Finishing up", at: quietSince, failed: false }
            : { emoji: "💭", says: thinking, at: quietSince, failed: false },
    list:
      steps.length > 1 && at !== -1
        ? { step: at + 1, of: steps.length, text: steps[at]!.text }
        : null,
    before,
    wroteId: writing?.id ?? null,
    files: new Set(
      work.flatMap((item) =>
        item.type === "file_change" && item.status === "completed" ? [item.fileName] : [],
      ),
    ).size,
    stuck: waits ? null : stuckOn(work, items.findLast(active), quietSince, now),
  };
}
