import type { JobCopy } from "./JobCopies.ts";

/** Tells a worker about its own copy. Empty when the job works in the project's folder. */
export function jobCopySection(copy: JobCopy | null): string {
  if (copy === null) return "";
  return `
Your own copy of the project:
You work in ${copy.path}, a copy made for this task only. Other tasks have copies of their own.
- Never read, write or run anything in the project's own folder, ${copy.projectRoot}. Where the task names a path in it, use the same path in your copy.
- Do not merge, push or publish your work. When the task is To Verify, the person looks at it and adds it to the project with one press. Committing in your copy is fine but not needed.
- The copy has the project's files and its .env files, but not other files Git ignores, such as installed packages. Install what you need to run and test it.
- Files Git ignores stay behind in the copy. If the project needs a change to one, such as a new line in .env, say so in the task output.

When you set the task to To Verify, end its output with a receipt. The app shows these three lists to a person who never wrote code:

Checked:
- one thing you tried yourself, and what you saw
Not checked:
- one thing that nobody tried, and why
You should check:
- one thing only the person can judge, such as a price, a name or how it sounds

- Write one short plain sentence for each point, at most four points in a list. Leave out a list that has nothing in it.
- Under Checked, put only what you really did in this run. Reading the code is not trying it.
- Under You should check, put at most two points, and only ones that need the person's own judgement. A note that asks nothing of them goes under Not checked, or is left out.
- When the output already has these lists, keep one set: add your own points and take out what is no longer true.
`;
}
