import type { ProjectId } from "@t3tools/contracts";
import { type SiteKeepInput, type SiteState, TaskError } from "@t3tools/tasks-contracts/v1";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import { ProjectStoreV2, ServerConfig } from "../../../../apps/server/src/extensionApi.ts";
import { HostRefused, makeHereNow } from "./hereNow.ts";
import { readSite, siteFile, type SiteFile } from "./siteFiles.ts";

const Site = Schema.Struct({
  slug: Schema.String,
  url: Schema.String,
  /** Lets this computer change a site that no account owns yet. */
  token: Schema.NullOr(Schema.String),
  expiresAt: Schema.NullOr(Schema.String),
  /** What is online. Null while the first upload has not finished. */
  digest: Schema.NullOr(Schema.String),
});
type Site = typeof Site.Type;
const Saved = Schema.fromJsonString(
  Schema.Struct({
    account: Schema.NullOr(Schema.Struct({ email: Schema.String, key: Schema.String })),
    sites: Schema.Record(Schema.String, Site),
  }),
);
type Saved = typeof Saved.Type;
const decodeSaved = Schema.decodeUnknownEffect(Saved);
const encodeSaved = Schema.encodeSync(Saved);

const isTaskError = Schema.is(TaskError);
const isRefused = Schema.is(HostRefused);
const say = (message: string, cause?: unknown) =>
  new TaskError({ message, ...(cause === undefined ? {} : { cause }) });

/** An expiring site cannot be deleted without an account, so its page is replaced. */
const OFFLINE = siteFile(
  "index.html",
  "text/html; charset=utf-8",
  new TextEncoder().encode(
    "<!doctype html><title>Offline</title><meta name=robots content=noindex><p>This page is offline.</p>",
  ),
);

export interface SitesShape {
  readonly look: (projectId: ProjectId) => Effect.Effect<SiteState, TaskError>;
  readonly put: (projectId: ProjectId, digest: string) => Effect.Effect<SiteState, TaskError>;
  readonly remove: (projectId: ProjectId) => Effect.Effect<SiteState, TaskError>;
  readonly keep: (input: SiteKeepInput) => Effect.Effect<SiteState, TaskError>;
}

/** Puts a project's finished page online, so other people can open it. */
export class Sites extends Context.Reference<SitesShape>("project-x/Sites", {
  defaultValue: () => {
    const none = () => Effect.fail(say("Pages can't go online from this computer."));
    return { look: none, put: none, remove: none, keep: none };
  },
}) {}

export const makeSites = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const projects = yield* ProjectStoreV2;
  const config = yield* ServerConfig;
  const host = yield* makeHereNow;
  // Read when needed: a problem with this file must never stop the tasks beside it.
  const storeFile = () => path.join(config.secretsDir, "project-x-sites.json");
  const lock = yield* Semaphore.make(1);

  const load = Effect.fn("Sites.load")(function* () {
    const store = storeFile();
    if (!(yield* fileSystem.exists(store))) return { account: null, sites: {} } satisfies Saved;
    return yield* decodeSaved(yield* fileSystem.readFileString(store));
  });
  const save = Effect.fn("Sites.save")(function* (saved: Saved) {
    yield* fileSystem.makeDirectory(config.secretsDir, { recursive: true });
    const store = storeFile();
    const next = `${store}.next`;
    yield* fileSystem.writeFileString(next, encodeSaved(saved), { mode: 0o600 });
    yield* fileSystem.rename(next, store);
  });
  const saveSite = Effect.fn("Sites.saveSite")(function* (id: string, site: Site | null) {
    const saved = yield* load();
    const { [id]: _old, ...others } = saved.sites;
    yield* save({ ...saved, sites: site === null ? others : { ...others, [id]: site } });
  });

  const projectOf = Effect.fn("Sites.projectOf")(function* (id: ProjectId) {
    const project = yield* projects.getShell(id);
    if (Option.isNone(project)) return yield* say("This project no longer exists.");
    return project.value;
  });
  /** The project's site, unless its time is over. */
  const siteOf = Effect.fn("Sites.siteOf")(function* (saved: Saved, id: string) {
    const site = saved.sites[id];
    if (site === undefined) return null;
    const now = yield* DateTime.now;
    return site.expiresAt !== null && Date.parse(site.expiresAt) <= DateTime.toEpochMillis(now)
      ? null
      : site;
  });
  const stateOf = Effect.fn("Sites.stateOf")(function* (id: ProjectId) {
    const project = yield* projectOf(id);
    const content = yield* readSite(project.workspaceRoot);
    const saved = yield* load();
    const site = yield* siteOf(saved, id);
    const digest = content.problem === null ? content.digest : null;
    return {
      files: content.problem === null ? content.files.map((file) => file.path) : null,
      problem: content.problem,
      page: content.problem === null ? content.page : null,
      warnings: content.problem === null ? content.warnings : [],
      digest,
      site:
        site === null || site.digest === null
          ? null
          : {
              url: site.url,
              expiresAt: site.expiresAt,
              changed: digest !== null && digest !== site.digest,
            },
      email: saved.account?.email ?? null,
    } satisfies SiteState;
  });

  /** Over the given site, or as a new one. */
  const publish = Effect.fn("Sites.publish")(function* (
    id: ProjectId,
    name: string,
    content: { readonly files: ReadonlyArray<SiteFile>; readonly digest: string },
    site: Site | null,
  ) {
    const saved = yield* load();
    const account = saved.account === null ? null : { key: saved.account.key };
    const { digest } = content;
    let current: Site | null = site;
    yield* host.publish(
      content.files,
      name,
      site?.slug ?? null,
      site?.token ? { token: site.token } : account,
      (created) => {
        current =
          site === null
            ? {
                slug: created.slug,
                url: created.siteUrl,
                token: created.claimToken ?? null,
                expiresAt: created.expiresAt ?? null,
                digest: null,
              }
            : { ...site, url: created.siteUrl };
        return saveSite(id, current);
      },
    );
    if (current !== null) yield* saveSite(id, { ...current, digest });
  });

  const put = Effect.fn("Sites.put")(function* (id: ProjectId, digest: string) {
    const project = yield* projectOf(id);
    const content = yield* readSite(project.workspaceRoot);
    if (content.problem !== null) return yield* say(content.problem);
    if (content.digest !== digest)
      return yield* say("The page changed since you opened this. Close it, look again, and retry.");
    const old = yield* siteOf(yield* load(), id);
    const publishAs = (site: Site | null) => publish(id, project.title, content, site);
    yield* old === null
      ? publishAs(null)
      : publishAs(old).pipe(
          // Deleted on the host's own website: start over with a new link.
          Effect.catchIf(
            (error) => isRefused(error) && (error.status === 404 || error.status === 410),
            () => publishAs(null),
          ),
        );
    return yield* stateOf(id);
  });

  const remove = Effect.fn("Sites.remove")(function* (id: ProjectId) {
    const saved = yield* load();
    const site = yield* siteOf(saved, id);
    if (site !== null) {
      const gone = (error: unknown) =>
        isRefused(error) && (error.status === 404 || error.status === 410);
      if (site.token !== null)
        yield* host
          .publish([OFFLINE], "Offline", site.slug, { token: site.token }, () => Effect.void)
          .pipe(Effect.catchIf(gone, () => Effect.void));
      else if (saved.account !== null)
        yield* host
          .remove(site.slug, saved.account.key)
          .pipe(Effect.catchIf(gone, () => Effect.void));
      yield* saveSite(id, null);
    }
    return yield* stateOf(id);
  });

  const keep = Effect.fn("Sites.keep")(function* (input: SiteKeepInput) {
    let saved = yield* load();
    if (saved.account === null) {
      if (input.email === undefined) return yield* say("Type your email first.");
      if (input.code === undefined) {
        yield* host.requestCode(input.email).pipe(
          Effect.catchTags({
            HostRefused: (error) =>
              Effect.fail(
                say("here.now couldn't send a code to that email. Check it and try again.", error),
              ),
          }),
        );
        return yield* stateOf(input.projectId);
      }
      const key = yield* host.verifyCode(input.email, input.code).pipe(
        Effect.catchTags({
          HostRefused: (error) =>
            Effect.fail(say("That code didn't work. Check it, or ask for a new one.", error)),
        }),
      );
      saved = { ...saved, account: { email: input.email, key } };
      yield* save(saved);
    }
    const site = yield* siteOf(saved, input.projectId);
    if (site !== null && site.token !== null && saved.account !== null) {
      yield* host.claim(site.slug, site.token, saved.account.key);
      yield* saveSite(input.projectId, { ...site, token: null, expiresAt: null });
    }
    return yield* stateOf(input.projectId);
  });

  const plain = <A, E>(failed: string, effect: Effect.Effect<A, E>) =>
    lock
      .withPermits(1)(effect)
      .pipe(
        Effect.catchCause((cause) => {
          const error = Cause.squash(cause);
          if (isTaskError(error)) return Effect.fail(error);
          const message =
            isRefused(error) && error.status === 401
              ? "here.now no longer accepts this computer's sign-in. Nothing changed."
              : isRefused(error) && error.status === 429
                ? "here.now says that's too many tries for now. Wait an hour and try again."
                : failed;
          return Effect.logWarning(failed, { cause: Cause.pretty(cause) }).pipe(
            Effect.andThen(Effect.fail(say(message, error))),
          );
        }),
      );
  const provide = <A, E>(
    effect: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>,
  ): Effect.Effect<A, E> =>
    effect.pipe(
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
    );

  return {
    look: (id) => plain("Couldn't read this project's page. Try again.", provide(stateOf(id))),
    put: (id, digest) => plain("The page didn't go online. Try again.", provide(put(id, digest))),
    remove: (id) => plain("The page is still online. Try again.", provide(remove(id))),
    keep: (input) =>
      plain("That didn't work. The link still ends when it said.", provide(keep(input))),
  } satisfies SitesShape;
});

export const SitesLive = Layer.effect(Sites, makeSites);
