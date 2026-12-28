import type { TaskAgentRun } from "@t3tools/tasks-contracts/v1";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { type StoryItem, tellStory } from "./story";

const START = Date.parse("2026-01-05T10:00:00Z");
let count = 0;
/** Only the fields that are read. */
const item = (runId: string, minute: number, fields: Record<string, unknown>): StoryItem => {
  const time = DateTime.makeUnsafe(START + minute * 60_000);
  return {
    id: `item-${(count += 1)}`,
    runId,
    status: "completed",
    startedAt: time,
    completedAt: time,
    updatedAt: time,
    ...fields,
  } as unknown as StoryItem;
};
const says = (runId: string, minute: number, text: string) =>
  item(runId, minute, { type: "assistant_message", text });
const asks = (runId: string, minute: number, text: string) =>
  item(runId, minute, { type: "user_message", text });
const change = (runId: string, minute: number, fileName: string) =>
  item(runId, minute, { type: "file_change", fileName, operation: "edit" });
const read = (runId: string, minute: number, file_path: string) =>
  item(runId, minute, { type: "dynamic_tool", toolName: "Read", input: { file_path } });
const test = (runId: string, minute: number, status = "completed") =>
  item(runId, minute, { type: "command_execution", input: "npm test", status });

const run = (threadId: string, agentId: string) =>
  ({ id: `run-${threadId}`, threadId, agentId }) as unknown as Pick<
    TaskAgentRun,
    "id" | "threadId" | "agentId"
  >;
const names = new Map([
  ["builder-1", "Page builder"],
  ["factory-checker:p", "Checker"],
]);

describe("the story of a job", () => {
  const story = tellStory(
    [run("build", "builder-1"), run("check", "factory-checker:p"), run("build", "builder-1")],
    new Map([
      [
        "build",
        [
          asks("r1", 0, "Do the task."),
          read("r1", 0, "/a/index.html"),
          read("r1", 0, "/a/calc.js"),
          says("r1", 1, "The total is worked out in **calc.js**, so I start there."),
          change("r1", 1, "/a/calc.js"),
          change("r1", 2, "/a/calc.js"),
          test("r1", 2, "failed"),
          test("r1", 3),
          says("r1", 4, "All done."),
          asks(
            "r2",
            9,
            "Task-agent run continued:\nThis thread continues ended run x.\n- agentRunId: y\nFinish as before: release the task.\n\nMake the button blue",
          ),
          change("r2", 10, "/a/index.html"),
        ],
      ],
      [
        "check",
        [
          asks("c1", 5, "Check it."),
          read("c1", 6, "/a/calc.js"),
          says("c1", 7, "No faults found."),
        ],
      ],
    ]),
    names,
    [],
  );

  it("puts the workers' turns in order", () => {
    expect(story.chapters.map(({ who, role, sentBack }) => [who, role, sentBack])).toEqual([
      ["Page builder", "builder", null],
      ["Checker", "checker", null],
      ["Page builder", "builder", "Make the button blue"],
    ]);
    expect(story.chapters.map(({ again }) => again)).toEqual([false, false, true]);
    expect(story.workers).toBe(2);
    expect(story.minutes).toBe(7);
  });

  it("joins steps under the words that led to them", () => {
    expect(story.chapters[0]!.parts).toEqual([
      { said: null, did: [{ emoji: "📖", says: "Read index.html and calc.js", failed: false }] },
      {
        said: "The total is worked out in calc.js, so I start there.",
        did: [
          { emoji: "✏️", says: "Changed calc.js twice", failed: false },
          { emoji: "🧪", says: "Ran the tests, twice", failed: false },
        ],
      },
    ]);
  });

  it("counts what went wrong and was fixed", () => {
    expect(story.fixed).toBe(1);
  });

  it("keeps a checker's last words, and leaves a builder's to the card", () => {
    expect(story.chapters.map(({ ended }) => ended)).toEqual([null, "No faults found.", null]);
  });

  it("names the files that a script changed, and what a checker decided", () => {
    const told = tellStory(
      [run("build", "builder-1"), run("check", "factory-checker:p")],
      new Map([
        [
          "build",
          [
            test("r1", 0),
            item("r1", 1, {
              type: "checkpoint",
              files: [{ path: "calc.js" }, { path: "a/b.css" }],
            }),
          ],
        ],
        [
          "check",
          [
            read("c1", 2, "/a/calc.js"),
            says("c1", 3, "It adds up."),
            item("c1", 3, { type: "checkpoint", files: [] }),
          ],
        ],
      ]),
      names,
      [
        { agentRunId: "run-build", to: "To Verify", at: "2026-01-05T10:01:00Z" },
        { agentRunId: "run-check", to: "To Do", at: "2026-01-05T10:03:30Z" },
      ],
    );
    expect(told.chapters.map(({ changed, verdict, ended }) => [changed, verdict, ended])).toEqual([
      ["calc.js and b.css", null, null],
      [null, "Found something wrong and sent it back.", "It adds up."],
    ]);
  });

  it("says so when the last try failed", () => {
    const sad = tellStory(
      [run("build", "builder-1")],
      new Map([["build", [test("r1", 0), test("r1", 1, "failed")]]]),
      names,
      [],
    );
    expect(sad.chapters[0]!.parts[0]!.did[0]!.failed).toBe(true);
    expect(sad.fixed).toBe(0);
  });

  it("has no chapters when the chats are gone", () => {
    expect(tellStory([run("build", "builder-1")], new Map(), names, []).chapters).toEqual([]);
  });
});
