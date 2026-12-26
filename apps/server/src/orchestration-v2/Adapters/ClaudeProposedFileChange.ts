import type { ProviderApprovalFileChange } from "@t3tools/contracts";

/** Keeps a huge file out of the thread's history; the card says when text was left out. */
const TEXT_LIMIT = 20_000;

const isText = (value: unknown): value is string => typeof value === "string";

/** What a Claude file tool is about to do, or undefined for one whose input this does not know. */
export function claudeProposedFileChange(
  toolName: string,
  input: Readonly<Record<string, unknown>>,
  fileExists: boolean,
): ProviderApprovalFileChange | undefined {
  const path = input.file_path;
  if (!isText(path) || path.trim() === "") return undefined;

  let left = TEXT_LIMIT;
  let cut = false;
  const keep = (text: string) => {
    if (text.length > left) cut = true;
    const kept = text.slice(0, left);
    left -= kept.length;
    return kept;
  };

  if (toolName === "Write") {
    if (!isText(input.content)) return undefined;
    const parts = [{ before: "", after: keep(input.content) }];
    return { path, operation: fileExists ? "replace" : "create", parts, cut };
  }
  if (toolName !== "Edit" && toolName !== "MultiEdit") return undefined;
  const edits: ReadonlyArray<unknown> =
    toolName === "Edit" ? [input] : Array.isArray(input.edits) ? input.edits : [];
  const parts: Array<ProviderApprovalFileChange["parts"][number]> = [];
  for (const edit of edits) {
    if (typeof edit !== "object" || edit === null) return undefined;
    const { old_string, new_string, replace_all } = edit as Record<string, unknown>;
    if (!isText(old_string) || !isText(new_string)) return undefined;
    parts.push({
      before: keep(old_string),
      after: keep(new_string),
      ...(replace_all === true ? { everywhere: true } : {}),
    });
  }
  if (parts.length === 0) return undefined;
  // An edit that looks for nothing makes the file.
  const creates = !fileExists && parts[0]!.before === "";
  return { path, operation: creates ? "create" : "edit", parts, cut };
}
