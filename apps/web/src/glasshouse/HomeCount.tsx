import { useDecisions } from "./HomePage";

/** How many decisions wait, beside Home in the sidebar. Nothing at zero. */
export function HomeCount() {
  const { decisions } = useDecisions();
  if (decisions.length === 0) return null;
  return (
    <span
      className="text-warning-foreground tabular-nums"
      aria-label={
        decisions.length === 1 ? "1 decision waits" : `${decisions.length} decisions wait`
      }
    >
      {decisions.length}
    </span>
  );
}
