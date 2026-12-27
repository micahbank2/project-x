import { CheckIcon, CircleDashedIcon, EyeIcon, type LucideIcon } from "lucide-react";

import { AssistantMessageMarkdown } from "../components/chat/AssistantMessageMarkdown";
import type { Receipt, ReceiptPart } from "./receipt";

const PARTS: ReadonlyArray<{
  readonly id: ReceiptPart;
  readonly title: string;
  readonly Icon: LucideIcon;
  readonly tone: string;
}> = [
  { id: "checked", title: "Checked", Icon: CheckIcon, tone: "text-success-foreground" },
  {
    id: "unchecked",
    title: "Nobody checked",
    Icon: CircleDashedIcon,
    tone: "text-muted-foreground",
  },
  { id: "yours", title: "You should check", Icon: EyeIcon, tone: "text-warning-foreground" },
];

/** What the workers say they tried, what nobody tried, and what is left for the person. */
export function ReceiptList({ parts }: Pick<Receipt, "parts">) {
  const shown = PARTS.filter(({ id }) => parts[id].length > 0);
  if (shown.length === 0) return null;
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3">
      {shown.map(({ id, title, Icon, tone }) => (
        <section key={id} aria-label={title}>
          <h3 className="text-muted-foreground">{title}</h3>
          <ul className="flex flex-col gap-1 pt-1">
            {parts[id].map((point) => (
              <li key={point} className="flex items-start gap-2">
                <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${tone}`} />
                <AssistantMessageMarkdown
                  text={point}
                  cwd={undefined}
                  className="min-w-0 flex-1 text-sm"
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
