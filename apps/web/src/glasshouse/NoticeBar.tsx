import { CheckIcon, Undo2Icon } from "lucide-react";
import { useState } from "react";

import { Button } from "../components/ui/button";
import { type AddedChange, inTheWay, undoChange } from "./changes";

/** What the last answer did. `undo` is there only when it can be taken back. */
export interface Notice {
  readonly message: string;
  readonly undoKey: string | null;
  /** The project that just gained finished work, by `projectKey`. */
  readonly online?: string | null;
  /** Finished work that just went into the project, which can be taken out again. */
  readonly change?: AddedChange | null;
}

export function NoticeBar(props: {
  readonly notice: Notice;
  readonly onUndo: (key: string) => void;
  readonly onOnline: (project: string) => void;
}) {
  const { undoKey, online, change } = props.notice;
  const [taking, setTaking] = useState(false);
  const [outcome, setOutcome] = useState<string | null>(null);
  const takeOut = async (added: AddedChange) => {
    setTaking(true);
    try {
      const { clashes } = await undoChange(added, true);
      setOutcome(
        clashes.length > 0
          ? inTheWay(clashes)
          : "Taken out again. You can put it back from Changes, in the Factory.",
      );
    } catch (cause) {
      setOutcome(
        cause instanceof Error && cause.message ? cause.message : "That didn't work. Try again.",
      );
    }
    setTaking(false);
  };
  return (
    <div
      role="status"
      className="flex min-h-10 items-center gap-2 rounded-xl border border-border bg-card py-1 ps-3 pe-1.5 text-sm"
    >
      <CheckIcon aria-hidden className="size-4 shrink-0 text-success-foreground" />
      <span className="min-w-0 flex-1 break-words">{outcome ?? props.notice.message}</span>
      {online && outcome === null ? (
        <Button size="sm" variant="ghost-muted" onClick={() => props.onOnline(online)}>
          Put it online
        </Button>
      ) : null}
      {change && outcome === null ? (
        <Button
          size="sm"
          variant="ghost-muted"
          disabled={taking}
          onClick={() => void takeOut(change)}
        >
          <Undo2Icon />
          {taking ? "Taking it out…" : "Undo"}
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
