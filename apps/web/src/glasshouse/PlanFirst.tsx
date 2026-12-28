import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { DEFAULT_RUNTIME_MODE, type ThreadId } from "@t3tools/contracts";
import { ListChecksIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import { Textarea } from "../components/ui/textarea";
import { newMessageId, newThreadId } from "../lib/utils";
import { resolveDefaultProviderModelSelection } from "../providerInstances";
import { useEnvironmentProviders } from "../state/environments";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { failureMessage } from "./DecisionDetail";
import { planFirst } from "./plan";

/** Asks for a plan before anything gets built. The plan comes back to Home as a card. */
export function PlanFirst(props: {
  readonly project: EnvironmentProject;
  readonly openChat: (threadId: ThreadId) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" className="shrink-0" onClick={() => setOpen(true)}>
        <ListChecksIcon />
        Plan first
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup>
          <PlanForm {...props} onClose={() => setOpen(false)} />
        </DialogPopup>
      </Dialog>
    </>
  );
}

function PlanForm(props: Parameters<typeof PlanFirst>[0] & { readonly onClose: () => void }) {
  const { environmentId, id: projectId, defaultModelSelection } = props.project;
  const providers = useEnvironmentProviders().get(environmentId);
  const send = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chat, setChat] = useState<ThreadId | null>(null);
  const model =
    defaultModelSelection ?? resolveDefaultProviderModelSelection(providers ?? [], null);
  const wish = text.trim();

  const ask = async () => {
    if (model === null) return;
    setBusy(true);
    setError(null);
    const threadId = newThreadId();
    const createdAt = new Date().toISOString();
    const title = wish.split("\n")[0]!.slice(0, 60);
    const modes = { runtimeMode: DEFAULT_RUNTIME_MODE, interactionMode: "plan" } as const;
    const failed = failureMessage(
      await send({
        environmentId,
        input: {
          threadId,
          message: {
            messageId: newMessageId(),
            role: "user",
            text: planFirst(wish),
            attachments: [],
          },
          modelSelection: model,
          titleSeed: title,
          ...modes,
          bootstrap: {
            createThread: {
              projectId,
              title,
              modelSelection: model,
              ...modes,
              branch: null,
              worktreePath: null,
              createdAt,
            },
          },
          createdAt,
        },
      }),
      "That didn't go through. Try again.",
    );
    setBusy(false);
    if (failed) setError(failed);
    else setChat(threadId);
  };

  if (chat !== null)
    return (
      <>
        <DialogHeader>
          <DialogTitle>It's making your plan</DialogTitle>
          <DialogDescription>
            It reads your project now and builds nothing. The plan shows up on Home when it's ready.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => props.openChat(chat)}>
            Open chat
          </Button>
          <Button onClick={props.onClose}>OK</Button>
        </DialogFooter>
      </>
    );
  return (
    <>
      <DialogHeader>
        <DialogTitle>Plan first</DialogTitle>
        <DialogDescription>
          Say what you want. You get a plan in plain words, and nothing gets built until you say so.
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="flex flex-col gap-3 text-sm">
          <Textarea
            aria-label="What do you want to change or add?"
            placeholder="What do you want to change or add?"
            value={text}
            disabled={busy}
            onChange={(event) => setText(event.target.value)}
          />
          {model === null && providers !== undefined ? (
            <p role="alert" className="text-warning-foreground">
              No AI is ready on this computer. Connect one in Settings, Providers.
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="text-destructive-foreground">
              {error}
            </p>
          ) : null}
        </div>
      </DialogPanel>
      <DialogFooter>
        <Button variant="outline" onClick={props.onClose}>
          Cancel
        </Button>
        <Button disabled={busy || wish === "" || model === null} onClick={() => void ask()}>
          Make a plan
        </Button>
      </DialogFooter>
    </>
  );
}
