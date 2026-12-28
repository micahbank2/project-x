import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { firstLine, type LiveItem as Item, liveWork } from "./liveWork";

const START = Date.parse("2026-01-05T10:00:00Z");
const at = (minutes: number) => DateTime.makeUnsafe(START + minutes * 60_000);
let count = 0;
/** Only the fields that are read. */
const item = (fields: Record<string, unknown>, minute = 0): Item => {
  const ended = !["running", "waiting"].includes(String(fields["status"] ?? "completed"));
  return {
    id: `item-${(count += 1)}`,
    runId: "run-1",
    status: "completed",
    startedAt: at(minute),
    completedAt: ended ? at(minute) : null,
    updatedAt: at(minute),
    ...fields,
  } as unknown as Item;
};
const command = (input: string, fields: Record<string, unknown> = {}, minute = 0) =>
  item({ type: "command_execution", input, ...fields }, minute);
const change = (fileName: string, fields: Record<string, unknown> = {}, minute = 0) =>
  item({ type: "file_change", fileName, operation: "edit", ...fields }, minute);
const look = (items: ReadonlyArray<Item>, minute = 0) => liveWork(items, START + minute * 60_000);

describe("what a worker does now", () => {
  it.each([
    [change("/a/b/index.html", { status: "running" }), "✏️", "Changing index.html"],
    [command("npm test", { status: "running" }), "🧪", "Running the tests"],
    [
      command("npm test", { status: "running", description: "Check the total adds up." }),
      "🧪",
      "Check the total adds up",
    ],
    [command("ls src", { status: "running" }), "📖", "List the files in “src”"],
    [command("x=$(foo) | bar", { status: "running" }), "⚙️", "Running a command"],
    [
      item({
        type: "dynamic_tool",
        toolName: "Read",
        input: { file_path: "/a/prices.html" },
        status: "running",
      }),
      "📖",
      "Reading prices.html",
    ],
    [
      item({ type: "dynamic_tool", toolName: "mcp__Notion__save", input: {}, status: "running" }),
      "🔌",
      "Using notion",
    ],
  ])("says it in plain words", (row, emoji, says) => {
    expect(look([row])?.now).toMatchObject({ emoji, says });
  });

  it("says that it is finishing up after its last saved point", () => {
    expect(look([change("a"), item({ type: "checkpoint" })])?.now.says).toBe("Finishing up");
  });

  it("reads the newest run only, and nothing before the first", () => {
    expect(look([])).toBeNull();
    const old = { ...change("old.html"), runId: "run-0" } as Item;
    const live = look([old, change("new.html")]);
    expect(live?.before.map(({ says }) => says)).toEqual(["Changed new.html"]);
    expect(live?.now.says).toBe("Thinking, after changing new.html");
  });

  it("leaves out housekeeping and commands it can't put in words", () => {
    const tool = (toolName: string) => item({ type: "dynamic_tool", toolName, input: {} });
    const live = look([
      change("a.html"),
      command("x=$(foo) | bar", { status: "failed" }),
      tool("ToolSearch"),
      tool("mcp__t3-code__task_get"),
      tool("TodoWrite"),
    ]);
    expect(live?.before.map(({ says }) => says)).toEqual(["Changed a.html"]);
    expect(look([command("make", { description: "Check the total" })])?.now.says).toBe("Thinking");
  });

  it.each([
    [
      "cat > t.mjs <<'EOF'\nconst b = await chromium.launch();\n// npm install\nEOF\nnode t.mjs",
      "🌐",
    ],
    ["cd /a && npm i playwright", "📦"],
    ["cd /a && git add -A && git commit -m 'npm test'", "💾"],
    ["CI=1 npm test", "🧪"],
  ])("goes by what a command does, not by words inside it", (input, emoji) => {
    expect(look([command(input, { status: "running" })])?.now.emoji).toBe(emoji);
  });

  it("does not guess from a word in a script", () => {
    const script = "python3 - <<'EOF'\ns = open('a.js').read() # npm install, Chrome\nEOF";
    expect(look([change("a"), command(script)])?.before.map(({ says }) => says)).toEqual([
      "Changed a",
    ]);
    expect(look([command("ls /Applications | grep 'Google Chrome'")])?.before[0]?.emoji).not.toBe(
      "🌐",
    );
  });

  it("joins repeats, counts files once and keeps its place on its list", () => {
    const live = look([
      item({
        type: "todo_list",
        steps: [
          { id: "1", text: "Read it", status: "completed" },
          { id: "2", text: "Fix the total", status: "running" },
        ],
      }),
      change("a.html"),
      change("a.html"),
      change("b.html"),
    ]);
    expect(live?.before.map(({ says }) => says)).toEqual(["Changed b.html", "Changed a.html"]);
    expect(live?.files).toBe(2);
    expect(live?.list).toEqual({ step: 2, of: 2, text: "Fix the total" });
  });

  it("waits for the person before anything else, and is not stuck then", () => {
    const live = look(
      [
        command("rm -rf ~/x", { status: "running" }),
        item({ type: "approval_request", status: "waiting" }),
      ],
      60,
    );
    expect(live?.now.says).toBe("Waiting for your answer");
    expect(live?.stuck).toBeNull();
  });
});

describe("maybe stuck", () => {
  const failed = () => command("npm test", { status: "failed" });

  it("needs three faults in a row on the same step", () => {
    expect(look([failed(), failed()])?.stuck).toBeNull();
    expect(look([failed(), change("a"), failed(), change("a"), failed()])?.stuck).toContain(
      "failed 3 times",
    );
    expect(look([failed(), failed(), command("npm test"), failed()])?.stuck).toBeNull();
  });

  it("lets go once it tries something else", () => {
    const other = command("npm run build", { status: "running" });
    expect(look([failed(), failed(), failed(), other])?.stuck).toBeNull();
  });

  it("does not count a step the person said no to", () => {
    const no = () => command("x", { status: "failed", toolNonExecutionKind: "permission-rule" });
    expect(look([no(), no(), no()])?.stuck).toBeNull();
  });

  it("notices silence after 5 minutes and one step after 10", () => {
    expect(look([change("a")], 4)?.stuck).toBeNull();
    expect(look([change("a")], 6)?.stuck).toBe("Nothing new for 6 minutes.");
    const long = command("npm run build", { status: "running" });
    expect(look([long], 9)?.stuck).toBeNull();
    expect(look([long], 12)?.stuck).toContain("going for 12 minutes");
  });
});

it("takes the first plain line of a message", () => {
  expect(firstLine("\n## **Done**\nmore")).toBe("Done");
  expect(firstLine("  \n")).toBeNull();
});
