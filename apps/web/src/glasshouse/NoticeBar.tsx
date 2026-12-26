import { CheckIcon, Undo2Icon } from "lucide-react";

import { Button } from "../components/ui/button";

/** What the last answer did. `undo` is there only when it can be taken back. */
export interface Notice {
  readonly message: string;
  readonly undoKey: string | null;
  /** The project that just gained finished work, by `projectKey`. */
  readonly online?: string | null;
}

export function NoticeBar(props: {
  readonly notice: Notice;
  readonly onUndo: (key: string) => void;
  readonly onOnline: (project: string) => void;
}) {
  const { undoKey, online } = props.notice;
  return (
    <div
      role="status"
      className="flex min-h-10 items-center gap-2 rounded-xl border border-border bg-card py-1 ps-3 pe-1.5 text-sm"
    >
      <CheckIcon aria-hidden className="size-4 shrink-0 text-success-foreground" />
      <span className="min-w-0 flex-1 break-words">{props.notice.message}</span>
      {online ? (
        <Button size="sm" variant="ghost-muted" onClick={() => props.onOnline(online)}>
          Put it online
        </Button>
      ) : null}
      {undoKey ? (
        <Button size="sm" variant="ghost-muted" onClick={() => props.onUndo(undoKey)}>
          <Undo2Icon />
          Undo
        </Button>
      ) : null}
    </div>
  );
}
