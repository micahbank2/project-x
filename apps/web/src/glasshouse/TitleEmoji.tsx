import { cn } from "../lib/utils";
import { titleEmoji } from "./emojiForTitle";

/** The emoji for a name, sized by its box like a project icon. The name beside it says the rest. */
export function TitleEmoji(props: {
  readonly title: string;
  readonly className?: string | undefined;
}) {
  return (
    <span
      aria-hidden="true"
      data-title-emoji=""
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center leading-none select-none [container-type:size]",
        props.className,
      )}
    >
      <span className="text-[length:80cqh] leading-none">{titleEmoji(props.title)}</span>
    </span>
  );
}
