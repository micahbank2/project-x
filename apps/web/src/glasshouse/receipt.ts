export type ReceiptPart = "checked" | "unchecked" | "yours";

export interface Receipt {
  /** The worker's note without the lists. */
  readonly note: string;
  readonly parts: Readonly<Record<ReceiptPart, ReadonlyArray<string>>>;
}

const HEADINGS: ReadonlyArray<readonly [ReceiptPart, RegExp]> = [
  ["checked", /^(?:i |we )?checked$/iu],
  [
    "unchecked",
    /^(?:not checked|nobody (?:checked|could check)|(?:i |we )?(?:couldn['’]t|could not) check)$/iu,
  ],
  ["yours", /^you should check$/iu],
];
const POINT = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/u;
const EMPTY = /^(?:none|nothing|n\/a)\.?$/iu;

const headingOf = (line: string) => {
  const words = line.replace(/[#*_:]/gu, "").trim();
  return HEADINGS.find(([, pattern]) => pattern.test(words))?.[0] ?? null;
};

/**
 * Splits what a worker wrote into its note and its receipt. A worker that wrote no lists, or wrote
 * them another way, keeps its whole note.
 */
export function readReceipt(output: string): Receipt {
  const parts: Record<ReceiptPart, Array<string>> = { checked: [], unchecked: [], yours: [] };
  const note: Array<string> = [];
  let open: { readonly part: ReceiptPart; readonly line: string; used: boolean } | null = null;
  let afterGap = false;
  const close = () => {
    // A heading with no list under it is part of the note.
    if (open !== null && !open.used) note.push(open.line);
    open = null;
  };
  for (const line of output.split("\n")) {
    const heading = headingOf(line);
    if (heading !== null) {
      close();
      open = { part: heading, line, used: false };
      afterGap = false;
      continue;
    }
    if (open === null) {
      note.push(line);
      continue;
    }
    if (line.trim() === "") {
      afterGap = true;
      continue;
    }
    const list = parts[open.part];
    const point = POINT.exec(line)?.[1]?.trim();
    if (point !== undefined) {
      open.used = true;
      if (!EMPTY.test(point) && !list.includes(point)) list.push(point);
    } else if (EMPTY.test(line.trim())) open.used = true;
    else if (open.used && !afterGap && list.length > 0) list.push(`${list.pop()} ${line.trim()}`);
    else {
      close();
      note.push("", line);
    }
    afterGap = false;
  }
  close();
  return {
    note: note
      .join("\n")
      .replace(/\n{3,}/gu, "\n\n")
      .trim(),
    parts,
  };
}
