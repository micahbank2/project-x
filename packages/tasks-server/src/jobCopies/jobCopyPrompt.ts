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
`;
}
