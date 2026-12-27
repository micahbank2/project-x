import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import type { FactoryTicketsResult } from "@t3tools/tasks-contracts/v1";
import { readTasksWebAccess, readTasksWebClient } from "@t3tools/tasks-web/environment";
import { useEffect, useState } from "react";

import { Button } from "../components/ui/button";
import { Switch } from "../components/ui/switch";
import { formatAgo } from "./time";
import { TitleEmoji } from "./TitleEmoji";

const SHOWN = 4;
const LOOK_AGAIN_MS = 60_000;

/** The project's open GitHub tickets, and the way they reach its lead. Nothing without GitHub. */
export function TicketList(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly hasLead: boolean;
  readonly now: number;
}) {
  const { environmentId, projectId, hasLead } = props;
  const [found, setFound] = useState<FactoryTicketsResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const canChange = readTasksWebAccess(environmentId).canMutateAgents && hasLead;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads GitHub through the project's computer while this shows
  useEffect(() => {
    let stale = false;
    const look = () => {
      if (document.visibilityState === "hidden") return;
      // An older computer has no tickets, and a failed look keeps what was there.
      readTasksWebClient(environmentId)
        .agents.factoryTickets({ projectId })
        .then(
          (result) => !stale && setFound(result),
          () => undefined,
        );
    };
    look();
    const timer = setInterval(look, LOOK_AGAIN_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      stale = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [environmentId, projectId]);

  if (found === null || found.repository === null) return null;
  const change = async (what: string, call: () => Promise<FactoryTicketsResult>) => {
    setBusy(what);
    setError(null);
    try {
      setFound(await call());
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message ? cause.message : "That didn't work. Try again.",
      );
    }
    setBusy(null);
  };
  const { agents } = readTasksWebClient(environmentId);
  const { tickets } = found;
  const shown = all ? tickets : tickets.slice(0, SHOWN);

  return (
    <section aria-label="GitHub tickets" className="pt-8 text-sm">
      <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 px-1 text-muted-foreground">
        <h2>GitHub tickets</h2>
        <span className="tabular-nums">{tickets.length}</span>
        <label className="ms-auto flex cursor-pointer items-center gap-2">
          New ones I write go to my lead
          <Switch
            size="sm"
            checked={found.pickUp}
            disabled={!canChange || busy !== null}
            onCheckedChange={(on) =>
              void change("switch", () => agents.factoryPickUp({ projectId, on }))
            }
          />
        </label>
      </div>
      {error || found.problem ? (
        <p role="alert" className="px-1 pt-1 text-warning-foreground">
          {error ?? found.problem}
        </p>
      ) : tickets.length === 0 ? (
        <p className="px-1 pt-1 text-muted-foreground">No open tickets in {found.repository}.</p>
      ) : null}
      <ul className="pt-1">
        {shown.map((ticket) => (
          <li key={ticket.key} className="flex min-h-11 items-center gap-2 px-1">
            <TitleEmoji title={ticket.title} className="size-5" />
            <span className="min-w-0 flex-1">
              <a
                href={ticket.url}
                target="_blank"
                rel="noreferrer"
                className="block truncate rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                {ticket.title}
              </a>
              <span className="block truncate text-xs text-muted-foreground">
                #{ticket.key} from {ticket.from ?? "you"}, {formatAgo(ticket.createdAt, props.now)}
              </span>
            </span>
            {ticket.given ? (
              <span className="shrink-0 text-xs text-muted-foreground">Your lead has it</span>
            ) : (
              <Button
                size="sm"
                variant="outline"
                className="shrink-0"
                disabled={!canChange || busy !== null}
                title={hasLead ? undefined : "Set up a lead first"}
                onClick={() =>
                  void change(ticket.key, () =>
                    agents.factoryGiveTicket({ projectId, key: ticket.key }),
                  )
                }
              >
                {busy === ticket.key ? "Giving…" : "Give to lead"}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {tickets.length > shown.length ? (
        <Button size="sm" variant="ghost-muted" onClick={() => setAll(true)}>
          Show {tickets.length - shown.length} more
        </Button>
      ) : null}
    </section>
  );
}
