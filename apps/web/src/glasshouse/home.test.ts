import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import type { TaskAgent, TaskAgentRun } from "@t3tools/tasks-contracts/v1";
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
import { fromAutomation, saysWhen, weekOf } from "./projectSchedule";
import { boardOf, doneToday, whoLooked } from "./factory";
import { readCheck, readPlan, readTalk, splitWhy } from "./idea";
import { readReceipt } from "./receipt";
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
    now: Date.UTC(2026, 11, 25, 1),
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

  it("brings back a job whose worker was cut off, but not one that is only being handed over", () => {
    const at = (id: string, latestRunStatus: string | null, minute: number) => ({
      ...task(id, "In Progress", ["build"], minute),
      latestRunStatus,
      updatedAt: new Date(Date.UTC(2026, 11, 25, 0, minute)).toISOString(),
    });
    const decisions = order([
      at("cut off", "stopped", 5),
      at("running", "running", 5),
      at("wrapping up", "finalizing:result", 5),
      at("just handed over", "completed", 60),
      at("by hand", null, 5),
      { ...at("waits for the checker", "completed", 5), status: "In Review" },
      { ...at("checker cut off", "interrupted", 5), status: "Testing" },
    ]);
    expect(decisions.map(({ title, kind }) => [title, kind])).toEqual([
      ["checker cut off", "stopped"],
      ["cut off", "stopped"],
    ]);
  });

  it("only passes on a suggestion the agent made", () => {
    expect(readOption("When they book (Recommended)")).toEqual({
      label: "When they book",
      suggested: true,
    });
    expect(readOption("After the walk")).toEqual({ label: "After the walk", suggested: false });
  });
});

describe("the factory", () => {
  const projectId = "p" as ProjectId;
  const worker = (name: string) =>
    ({
      id: name,
      name,
      enabled: true,
      archivedAt: null,
      projectId: null,
      startStatuses: ["To Do"],
      startTags: [name],
    }) as unknown as TaskAgent;
  const run = (taskId: string, agentId: string, completedAt: string | null) =>
    ({
      taskId,
      agentId,
      startedAt: "2026-12-25T10:00:00Z",
      completedAt,
    }) as unknown as TaskAgentRun;

  it("puts every job in one place and says who has it", () => {
    const tasks = [
      task("next", "Queued", ["build"]),
      task("free", "Queued", ["photos"]),
      task("lost", "Queued", ["nobody"]),
      task("now", "In Progress", ["build"]),
      task("starting", "To Do", ["mail"]),
      task("checked", "In Review", ["mail"]),
      task("asks", "Needs You", ["build"]),
      { ...task("elsewhere", "In Progress", ["build"]), projectId: "other" as ProjectId },
    ];
    const board = boardOf({
      environmentId,
      projectId,
      tasks,
      decisions: order(tasks),
      workers: ["build", "photos", "mail"].map(worker),
      runs: [
        run("now", "build", null),
        run("starting", "mail", null),
        run("next", "build", "2026-12-25T09:00:00Z"),
      ],
    });
    expect(
      board.queued.map(({ task: { title }, worker: who, behind }) => [title, who, behind]),
    ).toEqual([
      ["next", "build", true],
      ["free", "photos", false],
      ["lost", null, false],
    ]);
    expect(board.building.map((card) => card.task.title)).toEqual(["now", "starting"]);
    expect(board.checking.map((card) => card.task.title)).toEqual(["checked"]);
    expect(board.needsYou.map((decision) => decision.title)).toEqual(["asks"]);
    expect(board.working).toBe(2);
  });

  it("says who looked at a job since it last changed", () => {
    const by = (role: string, minute: number, status = "completed") =>
      ({
        agentId: role === "builder" ? "build" : `factory-${role}:p`,
        startedAt: `2026-12-25T10:0${minute}:00Z`,
        status,
      }) as unknown as TaskAgentRun;
    expect(whoLooked([by("builder", 1), by("checker", 2), by("tester", 3)])).toMatch(
      /^A checker read it and a tester tried it/,
    );
    expect(whoLooked([by("builder", 1), by("checker", 2), by("builder", 3)])).toMatch(/^No second/);
    expect(whoLooked([by("builder", 1), by("checker", 2, "failed")])).toMatch(/^No second/);
  });

  it("counts a job as done today only once its work is in the project", () => {
    const now = new Date(2026, 11, 25, 18).getTime();
    const at = (id: string, day: number, hour: number) => ({
      ...task(id, "Done", []),
      triggerChangedAt: new Date(2026, 11, day, hour).toISOString(),
    });
    const tasks = [at("early", 25, 1), at("late", 25, 17), at("before", 24, 23), at("kept", 25, 9)];
    expect(doneToday(tasks, new Set([tasks[3]!.id]), now).map(({ id }) => id)).toEqual([
      "late",
      "early",
    ]);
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

describe("a project's schedule", () => {
  const cron = (expression: string, over: object = {}) =>
    fromAutomation(
      {
        id: "a",
        name: "Site check",
        status: "enabled",
        schedule: { cron: expression, timezone: "Here" },
        nextRunAt: null,
        ...over,
      } as never,
      "Here",
    );
  // A Sunday, 3 in the afternoon.
  const now = new Date(2026, 11, 27, 15).getTime();

  it("puts what still runs on its days, and nothing that is off", () => {
    const week = weekOf([cron("0 9 * * 1-5"), cron("0 9 * * *", { status: "disabled" })], now);
    expect(week.map(({ runs }) => runs.length)).toEqual([0, 1, 1, 1, 1, 1, 0]);
    expect(weekOf([cron("30 14 * * *"), cron("30 16 * * *")], now)[0]?.runs).toHaveLength(1);
  });

  it("knows only the next run of an unusual plan or another time zone", () => {
    const nextRunAt = new Date(2026, 11, 29, 8).toISOString();
    const odd = cron("*/7 8 * * *", { nextRunAt });
    const away = cron("0 9 * * *", { nextRunAt, schedule: { cron: "0 9 * * *", timezone: "Far" } });
    for (const entry of [odd, away]) {
      expect(saysWhen(entry)).toBeNull();
      expect(weekOf([entry], now).map(({ runs }) => runs.length)).toEqual([0, 0, 1, 0, 0, 0, 0]);
    }
    expect(saysWhen(cron("0 9 * * 1-5"))).toMatch(/^Weekdays at 9:00/);
  });
});

describe("a worker's receipt", () => {
  it("takes the three lists out of the note", () => {
    const { note, parts } = readReceipt(
      "The button is bigger.\n\n**Checked:**\n- Opened it on a phone size,\n  and it fits\n\n- Pressed it\n\n## Not checked\n- None\n\nYou should check:\n1. The street name\n\nThanks!",
    );
    expect(note).toBe("The button is bigger.\n\nThanks!");
    expect(parts).toEqual({
      checked: ["Opened it on a phone size, and it fits", "Pressed it"],
      unchecked: [],
      yours: ["The street name"],
    });
  });

  it("keeps a note that has no lists as it is", () => {
    for (const text of ["I checked the page and it works.", "Checked:\nall of it, twice"])
      expect(readReceipt(text).note.replace("\n\n", "\n")).toBe(text);
  });
});

describe("a new idea", () => {
  const CHECK = `Did I get this right?
A page where neighbors book a dog walk.
Can it be built: Yes. The hardest part is **card payments**.
Already exists:
- [Rover](https://rover.com), but it takes a cut
Must have:
- Pick a day
- Pay by card
Not doing:
- An app from the App Store
What I picked for you:
- Only you see the bookings
You didn't mention:
- People will type their home address.`;
  const PLAN = `The plan
1. A page you can open: your prices and photos.
When it's done, you can: open it on your phone.
**2. People can book: pick a day and a time.**
- When it's done, you can book a pretend walk.`;

  it("reads what the lead understood", () => {
    expect(readCheck(CHECK)).toMatchObject({
      summary: "A page where neighbors book a dog walk.",
      answer: "yes",
      hardest: "The hardest part is card payments.",
      lists: {
        must: ["Pick a day", "Pay by card"],
        later: [],
        not: ["An app from the App Store"],
        picked: ["Only you see the bookings"],
      },
    });
    expect(readCheck("I started the job.")).toBeNull();
  });

  it("reads the plan in stages", () => {
    expect(readPlan(PLAN)?.stages).toEqual([
      {
        title: "A page you can open",
        what: "Your prices and photos.",
        tryIt: "Open it on your phone.",
      },
      { title: "People can book", what: "Pick a day and a time.", tryIt: "Book a pretend walk." },
    ]);
    expect(readPlan("The plan is good.")).toBeNull();
  });

  it("splits a question from its reason", () => {
    expect(splitWhy("Who is it for?\nWhy I'm asking: it decides who signs in.")).toEqual({
      ask: "Who is it for?",
      why: "it decides who signs in.",
    });
    expect(splitWhy("Who is it for?").why).toBeNull();
  });

  it("goes by what the lead sent after the person's last message", () => {
    const item = (entry: object) => ({ item: entry });
    const items = [
      item({ type: "user_message", messageId: "1", text: "New idea: Dog walks" }),
      item({
        type: "user_input_request",
        requestId: "r",
        questions: [{ id: "q", question: "Who is it for?", options: [] }],
      }),
      item({ type: "assistant_message", messageId: "2", text: CHECK, streaming: false }),
    ];
    const read = (visibleTurnItems: ReadonlyArray<object>) =>
      readTalk({
        visibleTurnItems,
        runtimeRequests: [{ id: "r", answers: { q: "My street (Recommended)" } }],
        messages: [],
      } as never);
    expect(read(items).heard).toEqual([{ id: "r:q", ask: "Who is it for?", said: "My street" }]);
    expect(read(items).step?.kind).toBe("check");
    const yes = item({ type: "user_message", messageId: "3", text: "That's right." });
    expect(read([...items, yes]).step).toBeNull();
  });
});
