import { ProjectId, TrimmedNonEmptyString } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

/** A project's web page: what would go online, and what is online now. */
export const SiteState = Schema.Struct({
  /** The files that would be public. Null while `problem` says why nothing can go online. */
  files: Schema.NullOr(Schema.Array(Schema.String)),
  problem: Schema.NullOr(Schema.String),
  /** The first page's place in the project's folder. An older computer leaves it out. */
  page: Schema.optional(Schema.NullOr(Schema.String)),
  /** Things to check before anyone sees the page. */
  warnings: Schema.Array(Schema.String),
  /** Stands for the exact content of `files`, so what goes online is what the person saw. */
  digest: Schema.NullOr(Schema.String),
  site: Schema.NullOr(
    Schema.Struct({
      url: Schema.String,
      /** When the link stops working. Null when it stays. */
      expiresAt: Schema.NullOr(Schema.String),
      /** Whether the project's page differs from the one online. */
      changed: Schema.Boolean,
    }),
  ),
  /** The email the sites are kept under. */
  email: Schema.NullOr(Schema.String),
});
export type SiteState = typeof SiteState.Type;

export const SiteInput = Schema.Struct({ projectId: ProjectId });
export const SitePutInput = Schema.Struct({ projectId: ProjectId, digest: Schema.String });
/** Without a code, one is sent to the email. */
export const SiteKeepInput = Schema.Struct({
  projectId: ProjectId,
  email: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(320))),
  code: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(40))),
});
export type SiteKeepInput = typeof SiteKeepInput.Type;
