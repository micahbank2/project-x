import type { ProviderApprovalDecision } from "@t3tools/contracts";
import { OctagonAlertIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "../components/ui/button";

/** Says in one plain sentence what would be gone for good. */
export function HardToUndoWarning(props: { readonly loss: string }) {
  return (
    <p className="flex gap-2.5 rounded-xl border border-destructive/40 bg-error-surface px-3.5 py-3 text-base font-medium text-destructive-foreground select-text">
      <OctagonAlertIcon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <span className="min-w-0 break-words">{props.loss}</span>
    </p>
  );
}

/** No comes first and bright. Yes takes two presses, so a quick click never does it. */
export function HardToUndoAnswers(props: {
  readonly disabled: boolean;
  readonly onAnswer: (decision: Extract<ProviderApprovalDecision, "accept" | "decline">) => void;
}) {
  const [sure, setSure] = useState(false);
  if (sure)
    return (
      <div
        role="group"
        aria-label="Are you sure?"
        className="flex w-full flex-col gap-3 rounded-xl border border-destructive/40 p-3.5 text-sm"
      >
        <p className="font-medium">Are you sure? There may be no way back.</p>
        <div className="flex flex-wrap gap-2">
          {/* Focus lands on the way out, so Enter twice never says yes. */}
          <Button autoFocus variant="outline" onClick={() => setSure(false)}>
            Go back
          </Button>
          <Button
            variant="destructive"
            disabled={props.disabled}
            onClick={() => props.onAnswer("accept")}
          >
            Yes, I'm sure
          </Button>
        </div>
      </div>
    );
  return (
    <div className="flex w-full flex-col gap-2">
      <Button
        size="multiline"
        className="w-full justify-start text-start"
        disabled={props.disabled}
        onClick={() => props.onAnswer("decline")}
      >
        No, don't do this
      </Button>
      <Button
        size="multiline"
        variant="destructive-outline"
        className="w-full justify-start text-start"
        disabled={props.disabled}
        onClick={() => setSure(true)}
      >
        Yes, do it
      </Button>
    </div>
  );
}
