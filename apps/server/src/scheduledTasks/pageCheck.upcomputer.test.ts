// oxlint-disable effecttsgo/node-builtin-import -- runs the script in a real shell against a real page
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { pageCheckScript, pageCheckUrl } from "./pageCheck.ts";

const run = NodeUtil.promisify(NodeChildProcess.execFile);

describe.skipIf(!NodeFS.existsSync("/bin/sh"))("page check", () => {
  let home = "";
  let page: string | null = "";
  let address = "";
  const server = NodeHttp.createServer((_request, response) => {
    response.writeHead(page === null ? 503 : 200, { "content-type": "text/html" });
    response.end(page ?? "down");
  });
  const words = "The plan costs ten dollars a month. ".repeat(10);

  beforeAll(async () => {
    home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "page-check-"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    address = `http://127.0.0.1:${(server.address() as NodeNet.AddressInfo).port}/`;
  });
  afterAll(() => {
    server.close();
    NodeFS.rmSync(home, { recursive: true, force: true });
  });

  const wakes = (url: string, owner: string) =>
    run("/bin/sh", ["-c", pageCheckScript(url, owner)], {
      env: { PATH: process.env.PATH, HOME: home },
      cwd: home,
    }).then(
      () => true,
      (error: { readonly code: number }) => {
        expect(error.code).toBe(1);
        return false;
      },
    );

  it("stays asleep only while the words of the page are the same", async () => {
    page = `<script>var visit = 1</script><p>${words}</p>`;
    expect(await wakes(address, "same")).toBe(true);
    page = `<script>var visit = 2</script><p class="new">${words}</p>`;
    expect(await wakes(address, "same")).toBe(false);
    page = `<p>${words.replace("ten", "twelve")}</p>`;
    expect(await wakes(address, "same")).toBe(true);
    expect(await wakes(address, "same")).toBe(false);
  });

  it("wakes the bot when it can't tell", async () => {
    page = null;
    expect(await wakes(address, "down")).toBe(true);
    expect(await wakes(address, "down")).toBe(true);
    // A page that a browser has to draw.
    page = `<div id="root"></div><script>${words}</script>`;
    expect(await wakes(address, "empty")).toBe(true);
    expect(await wakes(address, "empty")).toBe(true);
    page = `<p>${words}</p>`;
    await wakes(address, "old");
    expect(await wakes(address, "old")).toBe(false);
    const folder = NodePath.join(home, ".upcomputer", "page-checks");
    const file = NodeFS.readdirSync(folder).find((name) => name.startsWith("old."))!;
    const longAgo = 1_700_000_000;
    NodeFS.utimesSync(NodePath.join(folder, file), longAgo, longAgo);
    expect(await wakes(address, "old")).toBe(true);
    expect(await wakes(address, "old")).toBe(false);
  });

  it("never runs what an address says", async () => {
    page = `<p>${words}</p>`;
    for (const trick of ["';touch${IFS}hacked;'", "$(touch${IFS}hacked)", "`touch${IFS}hacked`"]) {
      const url = `${address}?${trick}`;
      await wakes(url, "$(touch hacked)");
      expect(pageCheckUrl(pageCheckScript(url, "trick"))).toBe(url);
    }
    expect(NodeFS.existsSync(NodePath.join(home, "hacked"))).toBe(false);
    // Settings edits the script in a one-line field.
    expect(pageCheckScript(address, "line")).not.toContain("\n");
    expect(pageCheckUrl("test -f ready")).toBeUndefined();
  });
});
