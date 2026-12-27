import type { JobCopyState } from "@t3tools/tasks-contracts/v1";
import { useState } from "react";

import { Button } from "../components/ui/button";

/** What the worker is told when its work no longer fits the project. */
export const settleClash = (copy: JobCopyState) =>
  `The project changed in the same places as your work: ${copy.clashes.join(", ")}. In your copy, commit your work, run \`git merge ${copy.newer ?? ""}\`, settle each place so both changes keep working, and commit the merge. Test it again, then set the task to To Verify.`;

const SHOWN_FILES = 8;

/** What a job changed: in its own copy, or in the app once it was `added`. */
export function ChangedFiles(props: {
  readonly files: JobCopyState["files"];
  readonly added?: boolean;
}) {
  const { files } = props;
  const [all, setAll] = useState(false);
  const shown = all ? files : files.slice(0, SHOWN_FILES);
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs text-muted-foreground">
        {files.length === 1 ? "Changes 1 file" : `Changes ${files.length} files`}.
        {props.added ? null : " Your app doesn't have this yet."}
      </p>
      <ul className="flex flex-col gap-1 rounded-lg border border-border bg-code p-3 font-mono text-xs">
        {shown.map((file) => (
          <li key={file.path} className="flex gap-3">
            <span className="min-w-0 flex-1 wrap-anywhere">{file.path}</span>
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {file.added === null ? "not text" : `+${file.added} −${file.removed ?? 0}`}
            </span>
          </li>
        ))}
      </ul>
      {files.length > shown.length ? (
        <Button
          size="sm"
          variant="ghost-muted"
          className="-ms-2.5 self-start"
          onClick={() => setAll(true)}
        >
          Show all {files.length}
        </Button>
      ) : null}
    </div>
  );
}

export function Clash({ files }: { readonly files: ReadonlyArray<string> }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-warning/30 bg-warning-surface px-3 py-2.5 text-warning-foreground">
      <p>
        Your app changed in the same places while this job was running, so it can't go in yet.
        Nothing in your app was touched.
      </p>
      <p className="wrap-anywhere">{files.join(", ")}</p>
    </div>
  );
}
