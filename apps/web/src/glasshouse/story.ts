import type { TaskAgentRun } from "@t3tools/tasks-contracts/v1";
import { factoryRoleOf } from "@t3tools/tasks-contracts/v1";

import {
  active,
  firstLine,
  lastTouch,
  type LiveItem,
  millis,
  nameOf,
  sameTry,
  WORK,
  wordsFor,
} from "./liveWork";

export type StoryItem = LiveItem & { readonly text?: string };

/** A status that a worker's run gave the job, as the server recorded it. */
export interface StoryMove {
  readonly agentRunId: string;
  readonly to: string;
  readonly at: string;
}

export interface StoryDeed {
  readonly emoji: string;
  readonly says: string;
  /** It went wrong and was not put right in this part. */
  readonly failed: boolean;
}

export interface StoryPart {
  /** What the worker wrote before it did this, in its own words. */
  readonly said: string | null;
  readonly did: ReadonlyArray<StoryDeed>;
}

export interface StoryChapter {
  readonly key: string;
  readonly who: string;
  readonly role: "builder" | "checker" | "tester";
  /** Somebody of this role was on the job before. */
  readonly again: boolean;
  /** What the job came back with, when it went back to the same worker. */
  readonly sentBack: string | null;
  readonly minutes: number;
  readonly parts: ReadonlyArray<StoryPart>;
  /** The last words of a checker or tester. A builder's are the note on the card. */
  readonly ended: string | null;
  /** The files that differ between the start and the end of this turn, however they were changed. */
  readonly changed: string | null;
  /** What a checker or tester did with the job. */
  readonly verdict: string | null;
}

export interface Story {
  readonly chapters: ReadonlyArray<StoryChapter>;
  readonly workers: number;
  readonly minutes: number;
  /** Steps that went wrong first and worked later. */
  readonly fixed: number;
}

const times = (count: number) => (count === 1 ? "" : count === 2 ? " twice" : ` ${count} times`);

function namesOf(files: ReadonlyArray<string>): string {
  const names = [...new Set(files.map(nameOf))];
  if (names.length > 3) return `${names.length} files`;
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

const readFile = (item: LiveItem): string | null => {
  if (item.type !== "dynamic_tool" || !/^(?:read|view)$/iu.test(item.toolName ?? "")) return null;
  const input = item.input as Readonly<Record<string, unknown>> | null;
  const path = input?.["file_path"] ?? input?.["path"];
  return typeof path === "string" ? path : null;
};

/** Joins what was done between two messages into a few short sentences. */
function deedsOf(items: ReadonlyArray<LiveItem>): ReadonlyArray<StoryDeed> {
  const read: Array<string> = [];
  const changed = new Map<string, number>();
  const made: Array<string> = [];
  const gone: Array<string> = [];
  const others = new Map<string, { emoji: string; count: number; worked: boolean }>();
  const missed = new Set<string>();
  let looked = false;
  for (const item of items) {
    const file = readFile(item);
    if (file !== null) read.push(file);
    else if (item.type === "file_change" && item.status === "completed") {
      if (item.operation === "create") made.push(item.fileName);
      else if (item.operation === "delete") gone.push(item.fileName);
      else changed.set(item.fileName, (changed.get(item.fileName) ?? 0) + 1);
    } else {
      const words = wordsFor(item);
      if (item.type === "file_change") missed.add(item.fileName);
      if (words === null || item.type === "file_change") continue;
      if (words.emoji === "🔎" || words.emoji === "📖") {
        looked = true;
        continue;
      }
      const before = others.get(words.did);
      others.set(words.did, {
        emoji: words.emoji,
        count: (before?.count ?? 0) + 1,
        // The last try decides.
        worked: item.status === "completed",
      });
    }
  }
  const changes = [...changed.keys()].filter((file) => !made.includes(file));
  const edits = changes.reduce((sum, file) => sum + (changed.get(file) ?? 0), 0);
  const fine = (emoji: string, says: string): StoryDeed => ({ emoji, says, failed: false });
  return [
    ...(read.length > 0
      ? [fine("📖", `Read ${namesOf(read)}`)]
      : looked
        ? [fine("🔎", "Looked through the project")]
        : []),
    ...(made.length > 0 ? [fine("📄", `Made ${namesOf(made)}`)] : []),
    ...(changes.length > 0
      ? [fine("✏️", `Changed ${namesOf(changes)}${changes.length === 1 ? times(edits) : ""}`)]
      : []),
    ...[...missed]
      .filter((name) => !changed.has(name) && !made.includes(name) && !gone.includes(name))
      .map((name) => ({ emoji: "✏️", says: `Tried to change ${nameOf(name)}`, failed: true })),
    ...(gone.length > 0 ? [fine("🗑️", `Deleted ${namesOf(gone)}`)] : []),
    ...[...others].map(([says, { emoji, count, worked }]) => ({
      emoji,
      says: `${says}${count > 1 ? `,${times(count)}` : ""}`,
      failed: !worked,
    })),
  ];
}

/** Steps that failed and then worked, each counted once. */
function fixedIn(items: ReadonlyArray<LiveItem>): number {
  const failed = new Set<string>();
  const fixed = new Set<string>();
  for (const item of items) {
    const key = sameTry(item);
    if (key === null || item.toolNonExecutionKind !== undefined) continue;
    if (item.status === "failed") failed.add(key);
    else if (item.status === "completed" && failed.has(key)) fixed.add(key);
  }
  return fixed.size;
}

/** What the app puts before a message that sends a worker back. The person did not write it. */
const APP_WORDS = [
  /^Task-agent run continued:[\s\S]*?\nFinish as before:[^\n]*\n+/u,
  /^Another worker looked at this job after you\.[^\n]*\n+/u,
];
const ownWords = (text: string) =>
  firstLine(APP_WORDS.reduce((rest, pattern) => rest.replace(pattern, ""), text));

/** What Git saw change, which also holds for files that a script wrote. */
function changedIn(items: ReadonlyArray<LiveItem>): string | null {
  const points = items.filter((item) => item.type === "checkpoint");
  const files = points.flatMap((point) => point.files.map(({ path }) => path));
  if (files.length > 0) return namesOf(files);
  const count = Math.max(0, ...points.map((point) => point.filesTotal?.count ?? 0));
  return count === 0 ? null : count === 1 ? "1 file" : `${count} files`;
}

const VERDICTS: Readonly<Record<string, string>> = {
  "to verify": "Found nothing wrong and passed it on.",
  "to do": "Found something wrong and sent it back.",
  "needs you": "Had a question for you.",
  blocked: "Couldn't look at it.",
};

const minutesOf = (from: number, to: number) => Math.max(1, Math.round((to - from) / 60_000));

/**
 * Tells a job from the steps that were recorded, not from what a worker says about itself. The
 * words in quotes are the worker's own.
 */
export function tellStory(
  runs: ReadonlyArray<Pick<TaskAgentRun, "id" | "threadId" | "agentId">>,
  chats: ReadonlyMap<string, ReadonlyArray<StoryItem>>,
  names: ReadonlyMap<string, string>,
  moves: ReadonlyArray<StoryMove>,
): Story {
  const goes: Array<{
    readonly threadId: string;
    readonly start: number;
    readonly end: number;
    readonly chapter: StoryChapter;
  }> = [];
  let fixed = 0;
  const agents = new Map(runs.map((run) => [String(run.threadId), run.agentId]));
  for (const [threadId, agentId] of agents) {
    const items = chats.get(threadId) ?? [];
    const role = factoryRoleOf(agentId);
    const runIds = [...new Set(items.flatMap((item) => (item.runId === null ? [] : [item.runId])))];
    for (const [index, runId] of runIds.entries()) {
      const mine = items.filter((item) => item.runId === runId);
      const last = mine.findLastIndex((item) => WORK.has(item.type) && wordsFor(item) !== null);
      const parts: Array<{ said: string | null; items: Array<LiveItem> }> = [];
      let ended: string | null = null;
      for (const [at, item] of mine.entries()) {
        if (item.type === "assistant_message") {
          const said = firstLine(item.text ?? "");
          if (at > last) ended = said ?? ended;
          else if (said !== null) parts.push({ said, items: [] });
        } else if (WORK.has(item.type) && !active(item)) {
          if (parts.length === 0) parts.push({ said: null, items: [] });
          parts.at(-1)!.items.push(item);
        }
      }
      const told = parts
        .map((part) => ({ said: part.said, did: deedsOf(part.items) }))
        .filter((part) => part.did.length > 0 || part.said !== null);
      const asked = mine.find((item) => item.type === "user_message");
      if (told.length === 0 && ended === null && changedIn(mine) === null) continue;
      fixed += fixedIn(mine);
      const start = Math.min(
        ...mine.map((item) => millis(item.startedAt)).filter((time) => time > 0),
      );
      const end = Math.max(...mine.map(lastTouch));
      goes.push({
        threadId,
        start,
        end,
        chapter: {
          key: `${threadId}:${runId}`,
          who: names.get(agentId) ?? "A worker",
          role,
          again: false,
          sentBack: index === 0 ? null : ownWords(asked?.text ?? ""),
          minutes: minutesOf(start, end),
          parts: told,
          ended: role === "builder" ? null : ended,
          changed: changedIn(mine),
          verdict: null,
        },
      });
    }
  }
  goes.sort((a, b) => a.start - b.start);
  const chatOf = new Map(runs.map((run) => [String(run.id), String(run.threadId)]));
  const verdicts = new Map<string, string>();
  // Oldest first, so the last word of a turn stays.
  for (const move of moves.toSorted((a, b) => a.at.localeCompare(b.at))) {
    const threadId = chatOf.get(move.agentRunId);
    const turn = goes.findLast((go) => go.threadId === threadId && go.start <= Date.parse(move.at));
    const verdict = VERDICTS[move.to.trim().toLowerCase()];
    if (turn && verdict && turn.chapter.role !== "builder") verdicts.set(turn.chapter.key, verdict);
  }
  return {
    chapters: goes.map(({ chapter }, index) => ({
      ...chapter,
      verdict: verdicts.get(chapter.key) ?? null,
      again: goes.slice(0, index).some((go) => go.chapter.role === chapter.role),
    })),
    workers: new Set(goes.map((go) => go.chapter.who)).size,
    minutes: goes.length === 0 ? 0 : goes.reduce((sum, go) => sum + go.chapter.minutes, 0),
    fixed,
  };
}
