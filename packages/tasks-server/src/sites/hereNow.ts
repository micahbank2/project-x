import { TaskError } from "@t3tools/tasks-contracts/v1";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import type { SiteFile } from "./siteFiles.ts";

/** here.now hosts the pages: https://here.now/docs. Another address serves tests. */
const BaseUrl = Config.String("PROJECT_X_SITES_URL").pipe(Config.withDefault("https://here.now"));
const TIMEOUT = "60 seconds";
const FINALIZE_ATTEMPTS = 6;

const Created = Schema.Struct({
  slug: Schema.String.check(Schema.isPattern(/^[\w-]{1,100}$/u)),
  siteUrl: Schema.String.check(Schema.isPattern(/^https?:\/\//u)),
  claimToken: Schema.optional(Schema.NullOr(Schema.String)),
  expiresAt: Schema.optional(Schema.NullOr(Schema.String)),
  upload: Schema.Struct({
    versionId: Schema.String,
    uploads: Schema.Array(
      Schema.Struct({
        path: Schema.String,
        url: Schema.String,
        headers: Schema.optional(Schema.Record(Schema.String, Schema.String)),
      }),
    ),
  }),
});
export type Created = typeof Created.Type;
const Verified = Schema.Struct({ apiKey: Schema.String });
const readCreated = HttpClientResponse.schemaBodyJson(Created);
const readVerified = HttpClientResponse.schemaBodyJson(Verified);

/** Who may change a site: the key of the person's account, or a new site's own token. */
export type Permission = { readonly key: string } | { readonly token: string } | null;

export class HostRefused extends Schema.TaggedError<HostRefused>()("HostRefused", {
  status: Schema.Number,
}) {}

const unreachable = (cause: unknown) =>
  new TaskError({
    message: "Couldn't reach here.now, the service that shows your page. Try again in a minute.",
    cause,
  });

export const makeHereNow = Effect.gen(function* () {
  const base = (yield* BaseUrl.pipe(Effect.orDie)).replace(/\/+$/u, "");
  const http = yield* HttpClient.HttpClient;

  const send = (request: HttpClientRequest.HttpClientRequest) =>
    http.execute(request).pipe(
      Effect.timeout(TIMEOUT),
      Effect.mapError(unreachable),
      Effect.filterOrFail(
        (response) => response.status >= 200 && response.status < 300,
        ({ status }) => new HostRefused({ status }),
      ),
    );
  const call = (
    method: "POST" | "PUT" | "DELETE",
    path: string,
    body: Record<string, unknown>,
    key: string | null,
  ) =>
    send(
      HttpClientRequest.make(method)(`${base}${path}`).pipe(
        HttpClientRequest.setHeader("x-herenow-client", "project-x/app"),
        key === null
          ? (request) => request
          : HttpClientRequest.setHeader("authorization", `Bearer ${key}`),
        method === "DELETE" ? (request) => request : HttpClientRequest.bodyJsonUnsafe(body),
      ),
    );
  const finalize = Effect.fn("hereNow.finalize")(function* (created: Created, key: string | null) {
    for (let attempt = 1; ; attempt++) {
      const done = yield* call(
        "POST",
        `/api/v1/publish/${created.slug}/finalize`,
        { versionId: created.upload.versionId },
        key,
      ).pipe(
        Effect.as(true),
        // Still working, or busy: the same call answers later.
        Effect.catchTags({
          HostRefused: (error) =>
            attempt < FINALIZE_ATTEMPTS && [409, 429, 503].includes(error.status)
              ? Effect.succeed(false)
              : Effect.fail(error),
        }),
      );
      if (done) return;
      yield* Effect.sleep("2 seconds");
    }
  });

  return {
    /**
     * Puts files online, as a new site or over the one with `slug`. `onCreated` runs before
     * anything is uploaded: a new site's token comes only once.
     */
    publish: Effect.fn("hereNow.publish")(function* <E, R>(
      files: ReadonlyArray<SiteFile>,
      name: string,
      slug: string | null,
      permission: Permission,
      onCreated: (created: Created) => Effect.Effect<void, E, R>,
    ) {
      const key = permission !== null && "key" in permission ? permission.key : null;
      const token = permission !== null && "token" in permission ? permission.token : null;
      const created = yield* call(
        slug === null ? "POST" : "PUT",
        slug === null ? "/api/v1/publish" : `/api/v1/publish/${slug}`,
        {
          displayName: name.slice(0, 80),
          files: files.map((file) => ({
            path: file.path,
            size: file.bytes.length,
            contentType: file.contentType,
            hash: file.hash,
          })),
          ...(token === null ? {} : { claimToken: token }),
        },
        key,
      ).pipe(
        Effect.flatMap((response) => readCreated(response).pipe(Effect.mapError(unreachable))),
      );
      yield* onCreated(created);
      yield* Effect.forEach(
        created.upload.uploads,
        (upload) => {
          const file = files.find((entry) => entry.path === upload.path);
          return file === undefined
            ? Effect.fail(unreachable(new Error("Asked for a file that was not offered.")))
            : send(
                HttpClientRequest.put(upload.url).pipe(
                  HttpClientRequest.setHeaders(upload.headers ?? {}),
                  HttpClientRequest.bodyUint8Array(file.bytes, file.contentType),
                ),
              );
        },
        { concurrency: 4, discard: true },
      );
      yield* finalize(created, key);
    }),
    remove: (slug: string, key: string) =>
      call("DELETE", `/api/v1/publish/${slug}`, {}, key).pipe(Effect.asVoid),
    claim: (slug: string, token: string, key: string) =>
      call("POST", `/api/v1/publish/${slug}/claim`, { claimToken: token }, key).pipe(Effect.asVoid),
    requestCode: (email: string) =>
      call("POST", "/api/auth/agent/request-code", { email }, null).pipe(Effect.asVoid),
    verifyCode: (email: string, code: string) =>
      call("POST", "/api/auth/agent/verify-code", { email, code, keyName: "Project X" }, null).pipe(
        Effect.flatMap((response) => readVerified(response).pipe(Effect.mapError(unreachable))),
        Effect.map(({ apiKey }) => apiKey),
      ),
  };
});
