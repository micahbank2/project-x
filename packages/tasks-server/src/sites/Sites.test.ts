import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProjectId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as TestClock from "effect/testing/TestClock";
import { HttpClient, HttpClientResponse } from "effect/http";

import { ProjectStoreV2, ServerConfig } from "../../../../apps/server/src/extensionApi.ts";
import { makeSites } from "./Sites.ts";

const PROJECT = ProjectId.make("garage-sale");
const HOST = "https://here.now";
const PAGE = '<link href="look.css"><h1>Garage sale</h1><a href="more.html">More</a>';

interface Online {
  readonly files: Map<string, string>;
  owner: string | null;
  readonly token: string;
}

/** here.now's documented answers, kept in memory. */
const setUp = Effect.fn("setUp")(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = yield* fileSystem.makeTempDirectoryScoped({ prefix: "site-" });
  const root = path.join(folder, "app");
  yield* fileSystem.makeDirectory(root);
  const sites = new Map<string, Online>();
  const expiresAt = "1970-01-02T00:00:00.000Z";

  const answer = (method: string, url: string, headers: Record<string, string>, text: string) => {
    const reply = (body: unknown, status = 200) => ({ status, body });
    const body = text.startsWith("{") ? JSON.parse(text) : {};
    const who = headers["authorization"] === "Bearer key-1" ? "me" : null;
    const at = url.replace(HOST, "");
    const [, slug = "", action = ""] = /^\/api\/v1\/publish\/([\w-]+)\/?(\w*)$/u.exec(at) ?? [];
    const site = sites.get(slug);
    if (url.startsWith("https://storage.test/")) {
      const [target = "", name = ""] = url.slice("https://storage.test/".length).split("/");
      sites.get(target)?.files.set(name, text);
      return reply({});
    }
    if (at === "/api/auth/agent/request-code") return reply({ success: true });
    if (at === "/api/auth/agent/verify-code")
      return body.code === "ABCD-2345" ? reply({ apiKey: "key-1" }) : reply({ error: "no" }, 400);
    if (at === "/api/v1/publish" || method === "PUT") {
      const id = slug || `sale-${sites.size + 1}`;
      if (slug && site === undefined) return reply({ error: "gone" }, 404);
      if (site && !(site.owner === null ? body.claimToken === site.token : who === site.owner))
        return reply({ error: "no" }, 403);
      const next = site ?? { files: new Map(), owner: who, token: `token-${id}` };
      next.files.clear();
      sites.set(id, next);
      return reply({
        slug: id,
        siteUrl: `https://${id}.here.now/`,
        ...(site || who ? {} : { claimToken: next.token, expiresAt }),
        upload: {
          versionId: "v1",
          uploads: body.files.map((file: { path: string }) => ({
            path: file.path,
            url: `https://storage.test/${id}/${file.path}`,
          })),
        },
      });
    }
    if (site === undefined) return reply({ error: "gone" }, 404);
    if (action === "claim") {
      if (who === null || body.claimToken !== site.token) return reply({ error: "no" }, 403);
      site.owner = who;
    }
    if (method === "DELETE") sites.delete(slug);
    return reply({ success: true });
  };
  const http = HttpClient.make((request, url) =>
    Effect.sync(() => {
      const sent =
        request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "";
      const { status, body } = answer(request.method, url.toString(), request.headers, sent);
      return HttpClientResponse.fromWeb(request, new Response(JSON.stringify(body), { status }));
    }),
  );
  const service = yield* makeSites.pipe(
    Effect.provideService(HttpClient.HttpClient, http),
    Effect.provideService(ProjectStoreV2, {
      getShell: () => Effect.succeedSome({ title: "Garage sale", workspaceRoot: root }),
    } as never),
    Effect.provideService(ServerConfig, { secretsDir: path.join(folder, "secrets") } as never),
  );
  const write = (name: string, text: string) =>
    fileSystem.writeFileString(path.join(root, name), text);
  const put = Effect.fn("put")(function* () {
    const { digest } = yield* service.look(PROJECT);
    return yield* service.put(PROJECT, digest ?? "");
  });
  yield* write("index.html", PAGE);
  yield* write("look.css", "h1 { color: red }");
  yield* write("more.html", "<p>More</p>");
  return {
    service,
    sites,
    write,
    put,
    root,
  };
});

it.layer(Layer.mergeAll(NodeServices.layer))("a page that goes online", (it) => {
  it.effect("shares only what the page uses, and stops on a private key", () =>
    Effect.gen(function* () {
      const { service, write, root } = yield* setUp();
      const fileSystem = yield* FileSystem.FileSystem;
      yield* write(".env", "KEY=1");
      yield* write("notes.json", '{"private":true}');
      yield* fileSystem.symlink(`${root}/.env`, `${root}/link.json`);
      yield* write("more.html", "<p>Date: To be added</p> link.json .env");
      const seen = yield* service.look(PROJECT);
      assert.deepEqual([...(seen.files ?? [])].toSorted(), ["index.html", "look.css", "more.html"]);
      assert.deepEqual(seen.warnings, ['The page still says "To be added" somewhere.']);

      yield* write("more.html", `<script>key = "sk-ant-${"a1".repeat(20)}"</script>`);
      const leaking = yield* service.look(PROJECT);
      assert.isNull(leaking.files);
      assert.include(leaking.problem, "private key");
      assert.isTrue(
        (yield* Effect.exit(service.put(PROJECT, seen.digest ?? "")))._tag === "Failure",
      );

      yield* write("package.json", "{}");
      assert.include((yield* service.look(PROJECT)).problem, "has to be built");
    }),
  );

  it.effect("keeps one link through updates, keeping it for good, and going offline", () =>
    Effect.gen(function* () {
      const { service, sites, write, put } = yield* setUp();
      const first = yield* put();
      assert.deepInclude(first.site, { url: "https://sale-1.here.now/", changed: false });
      assert.isNotNull(first.site?.expiresAt);
      assert.equal(sites.get("sale-1")?.files.get("index.html"), PAGE);

      yield* write("look.css", "h1 { color: blue }");
      assert.isTrue((yield* service.look(PROJECT)).site?.changed);
      // What goes online is what the person saw.
      assert.equal((yield* Effect.exit(service.put(PROJECT, first.digest ?? "")))._tag, "Failure");
      assert.equal((yield* put()).site?.url, first.site?.url);
      assert.equal(sites.get("sale-1")?.files.get("look.css"), "h1 { color: blue }");

      yield* service.keep({ projectId: PROJECT, email: "me@example.com" });
      const wrong = { projectId: PROJECT, email: "me@example.com", code: "nope" };
      assert.equal((yield* Effect.exit(service.keep(wrong)))._tag, "Failure");
      const kept = yield* service.keep({ ...wrong, code: "ABCD-2345" });
      assert.deepInclude(kept, { email: "me@example.com" });
      assert.isNull(kept.site?.expiresAt);
      yield* write("more.html", "<p>Even more</p>");
      assert.equal((yield* put()).site?.url, first.site?.url);

      assert.isNull((yield* service.remove(PROJECT)).site);
      assert.equal(sites.size, 0);
      assert.isNull((yield* put()).site?.expiresAt);
    }),
  );

  it.effect("empties a link nobody owns, and starts a new one after its time or removal", () =>
    Effect.gen(function* () {
      const { service, sites, put } = yield* setUp();
      yield* put();
      assert.isNull((yield* service.remove(PROJECT)).site);
      assert.deepEqual([...(sites.get("sale-1")?.files.keys() ?? [])], ["index.html"]);
      assert.include(sites.get("sale-1")?.files.get("index.html"), "offline");

      yield* put();
      sites.delete("sale-2");
      assert.equal((yield* put()).site?.url, "https://sale-2.here.now/");
      yield* service.remove(PROJECT);
      const last = yield* put();
      yield* TestClock.adjust("2 days");
      assert.isNull((yield* service.look(PROJECT)).site);
      assert.notEqual((yield* put()).site?.url, last.site?.url);
    }),
  );
});
