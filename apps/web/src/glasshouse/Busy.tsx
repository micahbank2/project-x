import { Spinner } from "../components/ui/spinner";

/** Turns while somebody works. The words beside it say who. */
export const Busy = () => (
  <span className="inline-flex shrink-0 text-info-foreground">
    <Spinner size="sm" role="presentation" aria-label={undefined} />
  </span>
);
