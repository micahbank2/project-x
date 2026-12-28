const PLAIN = "In plain words";

const HOW = `I don't write code. Start the plan with a part that has the heading "${PLAIN}". Use everyday words and short sentences there: what I will see when it is done, what changes, what stays as it is, and anything I have to decide. Put the technical part under it.`;

export const planFirst = (wish: string) =>
  `${wish}\n\nMake a plan for this first and show it to me as a plan. Don't build anything yet. ${HOW}`;

/** Asks for the same plan with a start that a person who never coded can follow. */
export const SAY_IT_PLAIN = `Show me this plan again, still as a plan. Don't build anything yet. ${HOW}`;

export const changePlan = (change: string) =>
  `${change}\n\nShow me the plan again with this change, still as a plan. Don't build anything yet. ${HOW}`;

/** Without the second half, an agent asks who should build it. The person already said yes. */
export const BUILD_IT =
  "The plan is good, with your recommended answers for anything still open in it. Start now and don't ask me who should build it: if this project has a worker that does this kind of work, give it the whole plan as one job, and otherwise build it yourself in this chat.";

const heading = (line: string) => /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/u.exec(line);

/** A plan's part for people, and the whole of it. `plain` is null when the agent wrote none. */
export function readPlan(markdown: string): {
  readonly plain: string | null;
  readonly start: string;
} {
  const lines = markdown.replace(/\r\n?/gu, "\n").trim().split("\n");
  const at = lines.findIndex((line) => heading(line)?.[2]?.toLowerCase() === PLAIN.toLowerCase());
  if (at !== -1) {
    const depth = heading(lines[at]!)![1]!.length;
    const rest = lines.slice(at + 1);
    const end = rest.findIndex((line) => (heading(line)?.[1]?.length ?? 7) <= depth);
    const plain = (end === -1 ? rest : rest.slice(0, end)).join("\n").trim();
    if (plain !== "") return { plain, start: plain };
  }
  // The title is shown above it already.
  const body = (heading(lines[0] ?? "") ? lines.slice(1) : lines).join("\n").trim();
  const [first = ""] = body.split(/\n(?= {0,3}#{1,6}\s)/u);
  return { plain: null, start: first.trim() === "" ? body : first.trim() };
}
