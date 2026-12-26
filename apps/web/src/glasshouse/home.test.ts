import type { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  decisionsOf,
  decisionGroup,
  jobsWaitingOn,
  readOption,
  readOutput,
  whyHere,
  type EnvironmentTasks,
} from "./inbox";
import { titleEmoji } from "./emojiForTitle";
import { hasEarlierInstructions, LEAD_INSTRUCTIONS } from "./leadInstructions";

type Task = EnvironmentTasks["tasks"][number];
const environmentId = "env" as EnvironmentId;
const task = (id: string, status: string, tags: ReadonlyArray<string>, minute = 0) =>
  ({
    id,
    title: id,
    status,
    tags,
    projectId: "p",
    archivedAt: null,
    audience: "agent",
    triggerChangedAt: new Date(Date.UTC(2026, 11, 25, 0, minute)).toISOString(),
  }) as unknown as Task;
const order = (tasks: ReadonlyArray<Task>, unadded: ReadonlyArray<Task> = []) =>
  decisionsOf({
    threads: [],
    projects: [],
    tasks: [{ environmentId, tasks, unadded: new Set(unadded.map(({ id }) => id)) }],
  });

describe("Home's order", () => {
  it("puts what holds up the most first, then the longest wait, and finished work after", () => {
    const decisions = order([
      task("finished", "To Verify", ["map"], 1),
      task("old", "Blocked", ["photos"], 2),
      task("holds two", "Needs You", ["build"], 9),
      task("waiting a", "Queued", ["build"]),
      task("waiting b", "Queued", ["build"]),
      task("crashed", "Failed", ["mail"], 5),
      task("running", "In Progress", ["other"]),
    ]);
    expect(decisions.map((decision) => decision.title)).toEqual([
      "holds two",
      "old",
      "crashed",
      "finished",
    ]);
    expect(whyHere(decisions[0]!).short).toBe("2 jobs waiting");
    expect(decisionGroup(decisions[3]!)).toBe("check");
  });

  it("keeps a done job until its work is in the project", () => {
    const done = task("done", "Done", ["map"]);
    expect(order([done])).toEqual([]);
    expect(order([done], [done]).map((decision) => decision.kind)).toEqual(["check"]);
  });

  it("does not blame a job for a queue its worker is already moving", () => {
    const stuck = task("stuck", "Needs You", ["build"]);
    const queued = task("next", "Queued", ["build"]);
    expect(jobsWaitingOn(stuck, [stuck, queued])).toBe(1);
    expect(jobsWaitingOn(stuck, [stuck, queued, task("now", "In Progress", ["build"])])).toBe(0);
  });

  it("only passes on a suggestion the agent made", () => {
    expect(readOption("When they book (Recommended)")).toEqual({
      label: "When they book",
      suggested: true,
    });
    expect(readOption("After the walk")).toEqual({ label: "After the walk", suggested: false });
  });
});

describe("readOutput", () => {
  it("keeps the worker's words and turns the crash note into a plain reason", () => {
    const note =
      "Run failed: Builder ran out of credits. Open the run to see what happened, then send it a message to continue. (run task-agent-run-95e8-22d3)";
    expect(readOutput(`Which color?\n\n${note}`)).toEqual({
      text: "Which color?",
      crash: "Builder ran out of credits.",
    });
    expect(readOutput(null)).toEqual({ text: "", crash: null });
  });
});

describe("titleEmoji", () => {
  it.each([
    ["Dog walks", "🐕"],
    ["Create hello.txt greeting file", "👋"],
    ["No project", "💬"],
    ["Fix the login page", "🔑"],
    ["When do people pay?", "💳"],
    ["finance-command-center", "🎛️"],
    ["🎯 Goals", "🎯"],
    ["Add three customer reviews to the dog walking page", "⭐"],
    ["Book a walk", "📅"],
  ])("%s", (title, emoji) => expect(titleEmoji(title)).toBe(emoji));

  it("always gives an unknown name the same emoji", () => {
    expect(titleEmoji("zzyzx")).toBe(titleEmoji("zzyzx"));
    expect(titleEmoji("")).not.toBe("");
  });
});

it("never takes the current lead instructions, or edited ones, for an earlier version", () => {
  expect(hasEarlierInstructions(LEAD_INSTRUCTIONS)).toBe(false);
  expect(hasEarlierInstructions("Help me sell bikes.")).toBe(false);
});
