import { assert, describe, it } from "@effect/vitest";

import { drawsInScratchpad, searchesDesigns, showsFolderHere } from "./botShows.ts";

const project = "/Users/me/.project-x/projects/calc";
const scratch = "/private/tmp/claude-501/-Users-me-calc/41dce1bd/scratchpad/mock";
const serve = (folder: string) =>
  `python3 -I -m http.server 8931 --bind 127.0.0.1 --directory ${folder}`;
const shows = (command: string, more: Record<string, unknown> = {}, home = "/Users/me") =>
  showsFolderHere("Bash", { command, run_in_background: true, ...more }, { project, home });

describe("what a bot may show without asking", () => {
  it("shows its project or its scratch folder, on this computer only", () => {
    assert.isTrue(shows(serve(project)));
    assert.isTrue(shows(serve(`"${project}/my site"`), { description: "Show it" }));
    assert.isTrue(shows(serve(`"${scratch}"`)));
  });

  it("asks for any other folder", () => {
    for (const folder of [
      "/Users/me",
      "/",
      "//Users/./me/",
      "/Users/me/.ssh",
      `${project}-secret`,
      `${project}/../../..`,
      `"${scratch}/../../../../../../Users/me"`,
      "/tmp/claude-501/x/y/other",
      "relative",
    ]) {
      assert.isFalse(shows(serve(folder)), folder);
    }
    assert.isFalse(shows(serve(project), {}, project), "a project that is the home folder");
  });

  it("asks when the command does anything else", () => {
    const command = serve(project);
    for (const other of [
      `${command}; rm -rf x`,
      `${command} && ls`,
      `${command}\nls`,
      serve(`"${project}/$(ls)"`),
      serve(`"${project}/\`ls\`"`),
      `cd /tmp && ${command}`,
      command.replace(" -I", ""),
      command.replace("127.0.0.1", "0.0.0.0"),
      command.replace(" --bind 127.0.0.1", ""),
    ]) {
      assert.isFalse(shows(other), other);
    }
    assert.isFalse(shows(command, { run_in_background: false }));
    assert.isFalse(shows(command, { dangerouslyDisableSandbox: true }));
  });

  it("draws in the scratch folder, and asks before it writes anywhere else", () => {
    const writes = (file_path: string, tool = "Write") => drawsInScratchpad(tool, { file_path });
    assert.isTrue(writes(`${scratch}/index.html`));
    assert.isTrue(writes(`${scratch}/index.html`, "Edit"));
    assert.isFalse(writes(`${project}/index.html`));
    assert.isFalse(writes(`${scratch}/../../../../../../Users/me/.zshrc`));
    assert.isFalse(writes(`${scratch}/index.html`, "Bash"));
  });

  it("searches Mobbin, but asks before it saves, posts or spends credits", () => {
    const query = { platform: "ios", query: "calculator" };
    const mobbin = (tool: string, input: Record<string, unknown> = query) =>
      searchesDesigns(`mcp__claude_ai_Mobbin__${tool}`, input);
    assert.isTrue(mobbin("search_screens", { ...query, mode: "standard" }));
    assert.isTrue(mobbin("search_flows"));
    assert.isTrue(mobbin("search_sections"));
    assert.isFalse(mobbin("search_screens"));
    assert.isFalse(mobbin("search_screens", { ...query, mode: "deep" }));
    assert.isFalse(mobbin("save_content"));
    assert.isFalse(mobbin("add_comment"));
    assert.isFalse(searchesDesigns("mcp__other__search_flows", query));
  });
});
