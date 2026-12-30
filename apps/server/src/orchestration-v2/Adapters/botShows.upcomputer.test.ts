import { assert, describe, it } from "@effect/vitest";

import * as Effect from "effect/Effect";

import {
  copiesToScratchpad,
  drawsInScratchpad,
  searchesDesigns,
  showsFolderHere,
} from "./botShows.ts";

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

  it.effect("copies a project file to the scratch folder, and asks for any other copy", () =>
    Effect.gen(function* () {
      // `secret` is a link that leads out of the project.
      const realPath = (path: string) =>
        Effect.succeed(path === `${project}/secret` ? "/Users/me/.ssh/id" : path);
      const copies = (command: string, more: Record<string, unknown> = {}) =>
        copiesToScratchpad({ realPath }, "Bash", { command, ...more }, project);
      assert.isTrue(yield* copies(`cp ${project}/calc.js ${scratch}/calc.js`));
      assert.isTrue(yield* copies(`cp "${project}/my calc.js" "${scratch}/calc.js"`));
      for (const command of [
        `cp ${project}/secret ${scratch}/x`,
        `cp /Users/me/.zshrc ${scratch}/x`,
        `cp ${scratch}/calc.js ${project}/calc.js`,
        `cp ${project}/calc.js ${scratch}/../../../../../../Users/me/x`,
        `cp -R ${project}/src ${scratch}/src`,
        `cp ${project}/calc.js ${scratch}/calc.js; ls`,
      ]) {
        assert.isFalse(yield* copies(command), command);
      }
      const copy = `cp ${project}/calc.js ${scratch}/calc.js`;
      assert.isFalse(yield* copies(copy, { dangerouslyDisableSandbox: true }));
    }),
  );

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
