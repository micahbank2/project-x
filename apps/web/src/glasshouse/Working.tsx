/* oxlint-disable shadcn/no-unknown-classes -- `glasshouse-working` is in working.css. */
import type { EnvironmentId } from "@t3tools/contracts";
import { useMessages } from "gt-react";

import type { BotCharacterState } from "../components/bot-character-configurable/catalog";
import { formatWorkingTimerNow } from "../components/chat/TimelineWorkGroupRows.logic";
import { tickTextContent } from "../lib/tickTextContent";
import { cn } from "../lib/utils";
import { observeVisibleAnimation } from "../lib/visibleAnimation";
import "./working.css";

/** Three dots that pulse one after another: something is at work, and it does not wait for you. */
export const WorkingDots = () => (
  <span
    ref={observeVisibleAnimation}
    aria-hidden
    data-sign="working"
    className="glasshouse-working inline-flex h-3.5 shrink-0 items-center gap-0.75 text-info-foreground"
  >
    <i className="size-1.25 rounded-full bg-current" />
    <i className="size-1.25 rounded-full bg-current" />
    <i className="size-1.25 rounded-full bg-current" />
  </span>
);

/** One still dot: blue for done and not read yet, amber for waiting on you. */
export const StillDot = (props: { readonly sign: "unread" | "you" }) => (
  <span
    aria-hidden
    data-sign={props.sign}
    className={cn(
      "size-2 shrink-0 rounded-full",
      props.sign === "unread" ? "bg-info" : "bg-warning",
    )}
  />
);

/** What a bot's row says at its end. Its face says the same, but too small to see at a glance. */
export const BotSign = (props: { readonly state: BotCharacterState }) =>
  props.state === "working" ? (
    <WorkingDots />
  ) : props.state === "attention" ? (
    <StillDot sign="you" />
  ) : props.state === "done" ? (
    <StillDot sign="unread" />
  ) : null;

function Elapsed(props: { readonly since: string; readonly environmentId: EnvironmentId }) {
  const m = useMessages();
  return (
    <>
      {" for "}
      <span
        ref={tickTextContent(
          () => formatWorkingTimerNow(props.since, props.environmentId, m),
          true,
        )}
      />
    </>
  );
}

/** Above the message box, so it stays on screen wherever the chat is scrolled to. */
export function WorkingLine(props: {
  readonly working: boolean;
  readonly waitsForYou: boolean;
  readonly since: string | null;
  readonly environmentId: EnvironmentId;
}) {
  if (!props.working && !props.waitsForYou) return null;
  return (
    <div
      data-working-line={props.waitsForYou ? "you" : "working"}
      className="flex h-7 items-center gap-2 px-3 text-sm text-muted-foreground tabular-nums"
    >
      {props.waitsForYou ? (
        <>
          <StillDot sign="you" />
          <span className="text-warning-foreground">Waiting for you</span>
        </>
      ) : (
        <>
          <WorkingDots />
          <span>
            Working
            {props.since === null ? null : (
              <Elapsed since={props.since} environmentId={props.environmentId} />
            )}
          </span>
        </>
      )}
    </div>
  );
}
