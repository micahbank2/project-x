import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { TriangleAlertIcon } from "lucide-react";

import { Button } from "../components/ui/button";
import { environmentThreadDetails } from "../state/threads";
import { Busy } from "./Busy";
import { firstLine, liveWork } from "./liveWork";
import { formatAgo } from "./time";
import { useNow } from "./useNow";

interface Where {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}

function useLiveWork({ environmentId, threadId }: Where) {
  const rows = useAtomValue(
    environmentThreadDetails.quietVisibleTurnItemsAtom(scopeThreadRef(environmentId, threadId)),
  );
  // The minute clock can be older than the newest step.
  const minute = useNow();
  const newest = rows.at(-1)?.item.startedAt;
  const now = Math.max(minute, newest ? DateTime.toEpochMillis(newest) : 0);
  return {
    live: liveWork(
      rows.map(({ item }) => item),
      now,
    ),
    now,
  };
}

/** One line under a job's name: what it does now, or why to go and look. */
export function LiveLine(props: Where) {
  const { live } = useLiveWork(props);
  if (live === null) return null;
  return live.stuck ? (
    <span className="line-clamp-2 text-xs text-warning-foreground wrap-anywhere">
      Maybe stuck. {live.stuck}
    </span>
  ) : (
    <span className="line-clamp-2 text-xs wrap-anywhere">
      <span aria-hidden>{live.now.emoji}</span> {live.now.says}
    </span>
  );
}

/** What a worker does now, in plain words, while it works. */
export function LiveCard(props: Where & { readonly who: string; readonly onOpenChat: () => void }) {
  const { live, now } = useLiveWork(props);
  const wrote = useAtomValue(
    environmentThreadDetails.assistantMessageTextAtom(
      scopeThreadRef(props.environmentId, props.threadId),
      live?.wroteId ?? "",
    ),
  );
  const said = wrote === null ? null : firstLine(wrote);
  if (live === null)
    return (
      <p role="status" className="px-4 pb-4 text-sm text-muted-foreground">
        {props.who} is getting started.
      </p>
    );
  const time = formatAgo(new Date(live.now.at).toISOString(), now);
  return (
    <section
      aria-label="Right now"
      className="mx-4 mb-4 flex shrink-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 text-sm"
    >
      <div className="flex items-center gap-2 text-muted-foreground">
        <h3 className="min-w-0 flex-1 truncate">{props.who}, right now</h3>
        <Busy />
      </div>
      <p className="flex gap-2.5 text-base font-medium">
        <span aria-hidden>{live.now.emoji}</span>
        <span className="min-w-0 flex-1 wrap-anywhere">{live.now.says}</span>
        {time === "now" ? null : (
          <span className="shrink-0 text-sm font-normal text-muted-foreground tabular-nums">
            {time}
          </span>
        )}
      </p>
      {live.stuck ? (
        <p className="flex gap-2 rounded-xl border border-warning/30 bg-warning-surface px-3 py-2.5 text-warning-foreground">
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>Maybe stuck. {live.stuck} Open its chat to help it.</span>
        </p>
      ) : null}
      {live.list ? (
        <div className="flex flex-col gap-1.5">
          <p>
            <span className="text-muted-foreground">
              Step {live.list.step} of {live.list.of}:
            </span>{" "}
            {live.list.text}
          </p>
          <div
            role="progressbar"
            aria-label="Steps done"
            aria-valuemin={0}
            aria-valuemax={live.list.of}
            aria-valuenow={live.list.step - 1}
            className="h-1 overflow-hidden rounded-full bg-foreground/10"
          >
            <div
              className="h-full rounded-full bg-info"
              style={{ width: `${((live.list.step - 1) / live.list.of) * 100}%` }}
            />
          </div>
        </div>
      ) : null}
      {said ? <p className="text-muted-foreground">It says: {said}</p> : null}
      {live.before.length > 0 ? (
        <div className="border-t border-border pt-3">
          <h4 className="pb-1.5 text-xs text-muted-foreground">
            Before that
            {live.files > 0
              ? `. ${live.files} ${live.files === 1 ? "file" : "files"} changed`
              : null}
          </h4>
          <ul className="flex flex-col gap-1">
            {live.before.map((step) => (
              <li key={`${step.at}:${step.says}`} className="flex gap-2">
                <span aria-hidden>{step.emoji}</span>
                <span className="min-w-0 flex-1 wrap-anywhere">
                  {step.says}
                  {step.failed ? (
                    <span className="text-warning-foreground"> (didn't work)</span>
                  ) : null}
                </span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {formatAgo(new Date(step.at).toISOString(), now)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <Button size="sm" variant="outline" className="self-start" onClick={props.onOpenChat}>
        Open its chat
      </Button>
    </section>
  );
}
