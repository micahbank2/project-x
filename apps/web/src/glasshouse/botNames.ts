import { botStarters } from "./botStarters";

const same = (left: string, right: string): boolean =>
  left.trim().toLowerCase() === right.trim().toLowerCase();

/** `name`, or the first of "name 2", "name 3" and so on that no other bot has. */
const free = (name: string, taken: ReadonlyArray<string>): string => {
  let candidate = name;
  for (let next = 2; taken.some((other) => same(other, candidate)); next += 1) {
    candidate = `${name} ${next}`;
  }
  return candidate;
};

/** A name of its own for a bot: its job, then its project. `project` is null for "No project". */
export const botNameFor = (
  job: string,
  project: string | null,
  taken: ReadonlyArray<string>,
): string => (job === "" ? "" : free(project === null ? job : `${job} - ${project}`, taken));

/** The ready-made job in a name that the app gave. None for a name that a person typed. */
const jobIn = (name: string, project: string | null): string | undefined => {
  const base = name.trim().replace(/ \d+$/u, "");
  return botStarters.find(
    (starter) =>
      starter.name !== "" &&
      (base === starter.name || (project !== null && base === `${starter.name} - ${project}`)),
  )?.name;
};

/** The name after a move to another project. A typed name stays. */
export const nameInProject = (
  name: string,
  from: string | null,
  to: string | null,
  taken: ReadonlyArray<string>,
): string => {
  const job = jobIn(name, from);
  return job === undefined ? name : botNameFor(job, to, taken);
};

/** A clearer name to offer, when another bot has this one or it does not say its project yet. */
export const clearerName = (
  name: string,
  project: string | null,
  taken: ReadonlyArray<string>,
): string | undefined => {
  if (name.trim() === "") return undefined;
  const job = jobIn(name, project);
  const saysProject = project !== null && name.includes(` - ${project}`);
  const isTaken = taken.some((other) => same(other, name));
  if (!isTaken && (job === undefined || project === null || saysProject)) return undefined;
  return botNameFor(
    saysProject ? name.trim() : (job ?? name.trim()),
    saysProject ? null : project,
    taken,
  );
};
