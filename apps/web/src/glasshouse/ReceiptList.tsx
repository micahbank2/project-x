import { CheckIcon, CircleDashedIcon, EyeIcon, type LucideIcon } from "lucide-react";
import { useState } from "react";

import { AssistantMessageMarkdown } from "../components/chat/AssistantMessageMarkdown";
import { Button } from "../components/ui/button";
import type { Receipt } from "./receipt";

/** What is left for the person, what nobody tried, and what the workers say they tried. */
export function ReceiptList({ parts }: Pick<Receipt, "parts">) {
  const { checked, unchecked, yours } = parts;
  const [all, setAll] = useState(false);
  if (checked.length + unchecked.length + yours.length === 0) return null;
  const short = !all && yours.length + unchecked.length > 0;
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3">
      <Part title="You should check" points={yours} Icon={EyeIcon} tone="text-warning-foreground" />
      <Part
        title="Nobody checked"
        points={unchecked}
        Icon={CircleDashedIcon}
        tone="text-muted-foreground"
      />
      {short && checked.length > 0 ? (
        <Button
          size="sm"
          variant="ghost-muted"
          className="-ms-2.5 -mb-1 self-start"
          onClick={() => setAll(true)}
        >
          <CheckIcon />
          {checked.length === 1 ? "1 thing was checked" : `${checked.length} things were checked`}
        </Button>
      ) : (
        <Part title="Checked" points={checked} Icon={CheckIcon} tone="text-success-foreground" />
      )}
    </div>
  );
}

function Part(props: {
  readonly title: string;
  readonly points: ReadonlyArray<string>;
  readonly Icon: LucideIcon;
  readonly tone: string;
}) {
  const { title, points, Icon, tone } = props;
  if (points.length === 0) return null;
  return (
    <section aria-label={title}>
      <h3 className="text-muted-foreground">{title}</h3>
      <ul className="flex flex-col gap-1 pt-1">
        {points.map((point) => (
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
  );
}
