import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";

const hasOnly = (value: Record<string, unknown>, fields: ReadonlyArray<string>): boolean =>
  Object.keys(value).every((field) => fields.includes(field));

/**
 * Mobbin's searches only look. Its other tools save and post, and its "deep" search, which is what
 * it does when no mode is given, can cost credits.
 */
export function searchesDesigns(toolName: string, input: Record<string, unknown>): boolean {
  const search = /^mcp__(?:claude_ai_)?mobbin__search_(screens|flows|sections)$/iu.exec(toolName);
  return search !== null && (search[1] !== "screens" || input.mode === "standard");
}

// -I matters: without it, Python would first run any file called http or socket in the folder.
const SHOW_FOLDER =
  /^python3 -I -m http\.server \d{4,5} --bind 127\.0\.0\.1 --directory (?:"(\/[^"$`\\!\r\n]*)"|(\/[\w./-]*))$/u;
const CLAUDE_SCRATCHPAD = /^(?:\/private)?\/tmp\/claude-\d+\/[^/]+\/[^/]+\/scratchpad(?:\/|$)/u;

const isInside = (folder: string, parent: string): boolean =>
  folder === parent || folder.startsWith(parent.endsWith("/") ? parent : `${parent}/`);

/** Drawing in Claude's own scratch folder, which holds nothing of the person's. */
export function drawsInScratchpad(toolName: string, input: Record<string, unknown>): boolean {
  if (toolName !== "Write" && toolName !== "Edit") return false;
  const file = input.file_path;
  return (
    typeof file === "string" && !file.split("/").includes("..") && CLAUDE_SCRATCHPAD.test(file)
  );
}

const COPY_FILE =
  /^cp (?:"(\/[^"$`\\!\r\n]+)"|(\/[\w./-]+)) (?:"(\/[^"$`\\!\r\n]+)"|(\/[\w./-]+))$/u;

/**
 * One plain copy of a project file into the scratch folder. The file's real place decides, because
 * a link inside a project can lead to a private file outside it.
 */
export const copiesToScratchpad = Effect.fn("copiesToScratchpad")(function* (
  fileSystem: Pick<FileSystem.FileSystem, "realPath">,
  toolName: string,
  input: Record<string, unknown>,
  project: string | null | undefined,
) {
  if (toolName !== "Bash" || typeof input.command !== "string" || !project) return false;
  if (!hasOnly(input, ["command", "description", "timeout"])) return false;
  const match = COPY_FILE.exec(input.command);
  const from = match?.[1] ?? match?.[2];
  const to = match?.[3] ?? match?.[4];
  if (from === undefined || to === undefined) return false;
  if (to.split("/").includes("..") || !CLAUDE_SCRATCHPAD.test(to)) return false;
  const real = yield* Effect.all([fileSystem.realPath(from), fileSystem.realPath(project)]).pipe(
    Effect.orElseSucceed(() => null),
  );
  return real !== null && isInside(real[0], real[1]);
});

/**
 * The one command that shows a folder in the built-in browser. It must be this exact command, for
 * this computer only, on the bot's project or on Claude's scratch folder.
 */
export function showsFolderHere(
  toolName: string,
  input: Record<string, unknown>,
  place: { readonly project: string | null | undefined; readonly home: string },
): boolean {
  if (toolName !== "Bash" || input.run_in_background !== true) return false;
  if (!hasOnly(input, ["command", "description", "run_in_background", "timeout"])) return false;
  const match = typeof input.command === "string" ? SHOW_FOLDER.exec(input.command) : null;
  const folder = match?.[1] ?? match?.[2];
  const parts = folder?.split("/").filter((part) => part !== "" && part !== ".");
  if (parts === undefined || parts.includes("..")) return false;
  const clean = `/${parts.join("/")}`;
  if (isInside(place.home, clean)) return false;
  return (
    CLAUDE_SCRATCHPAD.test(clean) ||
    (typeof place.project === "string" && isInside(clean, place.project))
  );
}
