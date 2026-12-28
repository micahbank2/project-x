import type { AppRunState, AppRunTarget } from "@t3tools/tasks-contracts/v1";
import type { EnvironmentId } from "@t3tools/contracts";
import { isLoopbackHost } from "@t3tools/shared/preview";
import { readTasksWebClient } from "@t3tools/tasks-web/environment";
import { ExternalLinkIcon, PlayIcon, SquareIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { resolveReachableExternalServerUrl } from "../browser/browserTargetResolver";
import { Button } from "../components/ui/button";
import { cn } from "../lib/utils";
import { ensureLocalApi } from "../localApi";
import { Busy } from "./Busy";
import { BigView } from "./SeeIt";

/** What the worker is told when the app it built does not start. */
export const fixStart = (said: string) =>
  `The person pressed "Start the app" to see your work, and the app didn't start. The start happens in a fresh copy: Project X installs what the lock file names, copies the project's .env files, and runs the start script from package.json. It said:\n\n${said || "(nothing)"}\n\nFind out why, fix it in your copy so a fresh start works, try that yourself, and then set the task to To Verify.`;

/** How long until the next look. Null where nothing changes by itself. */
const LOOK_AGAIN_MS = {
  none: null,
  off: null,
  getting: 1500,
  starting: 1500,
  on: 20_000,
  broken: null,
} as const;

interface RunItProps {
  readonly environmentId: EnvironmentId;
  readonly projectId: AppRunTarget["projectId"];
  /** Null for the project as it is now. */
  readonly taskId: AppRunTarget["taskId"];
  readonly title: string;
  readonly canStart: boolean;
  readonly className?: string;
  /** Shown when there is nothing to start. */
  readonly otherwise?: ReactNode;
  readonly onFix?: ((message: string) => void) | undefined;
}

/** An app that has to run before anyone can see it: starts it, shows it, and stops it. */
export function RunIt(props: RunItProps) {
  const { environmentId, projectId, taskId } = props;
  const [app, setApp] = useState<AppRunState | null>(null);
  const [asked, setAsked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wait = app === null ? 0 : LOOK_AGAIN_MS[app.status];
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows an app that runs on the project's computer, which stops it when nobody asks any more
  useEffect(() => {
    if (wait === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over = false;
    const { agents } = readTasksWebClient(environmentId);
    const later = (ms: number) => {
      if (!over) timer = setTimeout(look, ms);
    };
    const look = () =>
      void agents.appLook({ projectId, taskId }).then(
        (next) => {
          if (over) return;
          setApp(next);
          later(wait === 0 ? 1500 : wait);
        },
        () => later(5000),
      );
    later(wait);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [environmentId, projectId, taskId, wait]);

  const ask = async (what: "appStart" | "appStop") => {
    setAsked(true);
    setError(null);
    try {
      setApp(await readTasksWebClient(environmentId).agents[what]({ projectId, taskId }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That didn't work. Try again.");
    }
    setAsked(false);
  };

  if (app === null) return null;
  if (app.status === "none") return props.otherwise ?? null;
  const start = (label: string) => (
    <Button
      size="sm"
      variant="outline"
      disabled={asked || !props.canStart}
      onClick={() => void ask("appStart")}
    >
      {asked ? <Busy /> : <PlayIcon />}
      {label}
    </Button>
  );
  const stop = (
    <Button size="sm" variant="ghost-muted" disabled={asked} onClick={() => void ask("appStop")}>
      <SquareIcon />
      Stop the app
    </Button>
  );

  return (
    <section aria-label="The app" className="flex flex-col gap-1.5">
      {app.status === "on" && app.url ? (
        <Running {...props} url={app.url} shows={app.shows}>
          {stop}
        </Running>
      ) : (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3">
          {app.status === "off" ? (
            <>
              <p className="font-medium">See it running</p>
              <p className="text-muted-foreground">
                {taskId === null
                  ? "This starts a copy of your app and shows it here."
                  : "This starts a copy of your app with this work in it, and shows it here."}{" "}
                The first time can take a few minutes.
              </p>
              {app.keys ? (
                <p className="text-warning-foreground">
                  It uses this project's own keys, so what you save or send in it can be real.
                </p>
              ) : null}
              <div>{start("Start the app")}</div>
            </>
          ) : app.status === "broken" ? (
            <Broken said={app.said}>
              {props.onFix ? (
                <Button
                  size="sm"
                  disabled={!props.canStart}
                  onClick={() => props.onFix?.(fixStart(app.said))}
                >
                  Ask the worker to fix it
                </Button>
              ) : null}
              {start("Try again")}
            </Broken>
          ) : (
            <div className="flex flex-wrap items-center gap-2" role="status">
              <Busy />
              <p className="flex-1">
                {app.status === "getting"
                  ? "Getting the software your app needs…"
                  : "Starting your app…"}
              </p>
              {stop}
            </div>
          )}
        </div>
      )}
      {error ? <p className="text-destructive-foreground">{error}</p> : null}
    </section>
  );
}

function Broken(props: { readonly said: string; readonly children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <p className="font-medium">The app didn't start.</p>
      {open ? (
        <pre className="max-h-60 overflow-auto rounded-lg border border-border bg-code p-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere">
          {props.said}
        </pre>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {props.children}
        {props.said ? (
          <Button size="sm" variant="ghost-muted" onClick={() => setOpen(!open)}>
            {open ? "Hide what it said" : "Show what it said"}
          </Button>
        ) : null}
      </div>
    </>
  );
}

/** The address this device can open, or null when the app runs on another computer. */
const addressHere = (environmentId: EnvironmentId, url: string) => {
  try {
    const address = resolveReachableExternalServerUrl(environmentId, url);
    return isLoopbackHost(new URL(address).hostname) ? address : null;
  } catch {
    return null;
  }
};

function Running(
  props: RunItProps & {
    readonly url: string;
    readonly shows: boolean;
    readonly children: ReactNode;
  },
) {
  const [big, setBig] = useState(false);
  const address = addressHere(props.environmentId, props.url);
  const page = (
    <iframe
      src={address ?? undefined}
      title={props.title}
      // oxlint-disable-next-line react/iframe-missing-sandbox -- the app has an address of its own, so it can't reach this page; the sandbox stops it from taking the window over
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads"
      className="min-h-0 w-full flex-1 bg-white"
    />
  );
  return (
    <>
      {address === null || !props.shows ? (
        <p className="rounded-xl border border-border bg-card p-3">
          {address === null
            ? "Your app is running on the computer this project is on. Open Project X there to see it."
            : "Your app is running. It doesn't allow being shown in here, so open it in your browser."}
        </p>
      ) : (
        <div
          className={cn(
            "flex h-[34rem] flex-col overflow-hidden rounded-lg border border-border",
            props.className,
          )}
        >
          {page}
        </div>
      )}
      <div className="-ms-2.5 flex flex-wrap items-center">
        {address !== null && props.shows ? (
          <Button size="sm" variant="ghost-muted" onClick={() => setBig(true)}>
            See it bigger
          </Button>
        ) : null}
        {address === null ? null : (
          <Button
            size="sm"
            variant="ghost-muted"
            onClick={() => void ensureLocalApi().shell.openExternal(address)}
          >
            <ExternalLinkIcon />
            Open in your browser
          </Button>
        )}
        {props.children}
      </div>
      {address !== null && props.shows ? (
        <p className="text-xs text-muted-foreground">
          If signing in doesn't work here, open it in your browser.
        </p>
      ) : null}
      {big ? (
        <BigView title={props.title} onClose={() => setBig(false)}>
          {page}
        </BigView>
      ) : null}
    </>
  );
}
