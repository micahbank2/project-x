import { getQuestionAnswerText } from "@t3tools/client-runtime/work-log/user-input";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { readOption } from "./inbox";

const NEW_IDEA = "New idea:";
export const YES_MAKE_THE_PLAN = "That's right. Make the plan.";
export const YOU_DECIDE = "You decide";

export const ideaMessage = (name: string, idea: string, holdMyHand: boolean) =>
  `${NEW_IDEA} ${name}\n\n${idea}\n\n${
    holdMyHand
      ? "How much help I want: hold my hand. Explain each step before it happens, and check with me often."
      : "How much help I want: work on your own. Stop only for choices that matter."
  }`;

export const startStage = (stage: number, title: string) => `Start stage ${stage}: ${title}`;

/** A question and, where the lead gave one, the reason it asks. */
export function splitWhy(question: string): { readonly ask: string; readonly why: string | null } {
  const [ask = question, why] = question.split(/\s*\bWhy I['’]m asking:\s*/iu);
  return { ask: ask.trim() || question, why: why?.trim() || null };
}

type CheckList = "exists" | "must" | "later" | "not" | "picked" | "unsaid";

export interface IdeaCheck {
  readonly kind: "check";
  readonly summary: string;
  readonly answer: "yes" | "partly" | "no" | null;
  readonly hardest: string;
  readonly lists: Readonly<Record<CheckList, ReadonlyArray<string>>>;
}

export interface Stage {
  readonly title: string;
  readonly what: string;
  readonly tryIt: string | null;
}

export interface IdeaPlan {
  readonly kind: "plan";
  readonly stages: ReadonlyArray<Stage>;
}

const LISTS: ReadonlyArray<readonly [CheckList, RegExp]> = [
  ["exists", /^already exists:?$/iu],
  ["must", /^(?:it )?must have:?$/iu],
  ["later", /^(?:nice to have )?later:?$/iu],
  ["not", /^not doing:?$/iu],
  ["picked", /^what i picked(?: for you)?:?$/iu],
  ["unsaid", /^(?:one thing )?you didn['’]t mention:?$/iu],
];

const plainLines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.replace(/\*\*|^\s*#+\s*/gu, "").trim())
    .filter((line) => line.length > 0);

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** What the lead understood, or null when a message is not that. */
export function readCheck(text: string): IdeaCheck | null {
  const lines = plainLines(text);
  const start = lines.findIndex((line) => /^did i get (?:this|it) right\??$/iu.test(line));
  if (start < 0) return null;
  const lists: Record<CheckList, Array<string>> = {
    exists: [],
    must: [],
    later: [],
    not: [],
    picked: [],
    unsaid: [],
  };
  const summary: Array<string> = [];
  let answer: IdeaCheck["answer"] = null;
  let hardest = "";
  let open: CheckList | null = null;
  for (const line of lines.slice(start + 1)) {
    const built = /^can it be built:\s*(yes|partly|no)\b[\s.,:]*(.*)$/iu.exec(line);
    const list = LISTS.find(([, pattern]) => pattern.test(line))?.[0];
    const point = /^[-*•]\s+(.*)$/u.exec(line)?.[1];
    if (built) {
      answer = built[1]!.toLowerCase() as "yes" | "partly" | "no";
      hardest = built[2]!;
      open = null;
    } else if (list) open = list;
    else if (open !== null) lists[open].push(point ?? line);
    else if (answer === null) summary.push(line);
  }
  return lists.must.length === 0
    ? null
    : { kind: "check", summary: summary.join(" "), answer, hardest, lists };
}

/** The stages of a plan, or null when a message holds none. */
export function readPlan(text: string): IdeaPlan | null {
  const lines = plainLines(text);
  const start = lines.findIndex((line) => /^the plan:?$/iu.test(line));
  if (start < 0) return null;
  const stages: Array<{ title: string; what: string; tryIt: string | null }> = [];
  for (const line of lines.slice(start + 1)) {
    const head = /^(?:stage\s+)?\d+[.):]\s+(.*)$/iu.exec(line)?.[1];
    const last = stages.at(-1);
    if (head !== undefined) {
      const [, title = head, what = ""] = /^(.*?)(?::\s+|\.\s+)(.*)$/u.exec(head) ?? [];
      stages.push({ title: title.trim(), what: capital(what.trim()), tryIt: null });
    } else if (last) {
      const tryIt = /^(?:[-*•]\s+)?when it['’]s done,? you can:?\s+(.*)$/iu.exec(line)?.[1];
      if (tryIt) last.tryIt = capital(tryIt);
      else if (last.tryIt === null) last.what = `${last.what} ${line}`.trim();
    }
  }
  return stages.length === 0 ? null : { kind: "plan", stages };
}

export interface IdeaTalk {
  /** What the person answered, oldest first. */
  readonly heard: ReadonlyArray<{
    readonly id: string;
    readonly ask: string;
    readonly said: string;
  }>;
  /** What the lead sent since the person's last message. */
  readonly step: IdeaCheck | IdeaPlan | { readonly kind: "said"; readonly text: string } | null;
}

/** Reads an interview back from the lead's chat, so leaving and coming back loses nothing. */
export function readTalk(
  projection: Pick<
    OrchestrationV2ThreadProjection,
    "visibleTurnItems" | "runtimeRequests" | "messages"
  >,
): IdeaTalk {
  const heard: Array<IdeaTalk["heard"][number]> = [];
  let step: IdeaTalk["step"] = null;
  const textOf = (item: { messageId: string; text: string; textOmitted?: unknown }) =>
    item.textOmitted === true
      ? (projection.messages.find(({ id }) => id === item.messageId)?.text ?? item.text)
      : item.text;
  for (const { item } of projection.visibleTurnItems) {
    if (item.type === "user_message") {
      step = null;
      if (textOf(item).startsWith(NEW_IDEA)) heard.length = 0;
    } else if (item.type === "assistant_message" && !item.streaming) {
      const text = textOf(item).trim();
      if (text) step = readPlan(text) ?? readCheck(text) ?? { kind: "said", text };
    } else if (item.type === "user_input_request") {
      const answers = projection.runtimeRequests.find(({ id }) => id === item.requestId)?.answers;
      if (answers === undefined) continue;
      for (const question of item.questions) {
        const said = readOption(getQuestionAnswerText(answers[question.id], question)).label;
        if (said)
          heard.push({
            id: `${item.requestId}:${question.id}`,
            ask: splitWhy(question.question).ask,
            said,
          });
      }
    }
  }
  return { heard, step };
}

/** Ideas started in this app, by project. Kept here so a long chat cannot push the plan out of reach. */
export const IDEAS_KEY = "project-x.ideas";
const SavedIdea = Schema.Struct({
  plan: Schema.NullOr(
    Schema.Array(
      Schema.Struct({
        title: Schema.String,
        what: Schema.String,
        tryIt: Schema.NullOr(Schema.String),
      }),
    ),
  ),
  /** The last stage the person started. */
  started: Schema.Number,
});
export type SavedIdea = typeof SavedIdea.Type;
export const SavedIdeas = Schema.Record(Schema.String, SavedIdea);
export const NO_IDEAS: typeof SavedIdeas.Type = {};
