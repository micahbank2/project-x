const MAX_WORDS = 20;
const MAX_LENGTH = 200;
const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  quot: '"',
  apos: "'",
  "#39": "'",
  lt: "<",
  gt: ">",
  nbsp: " ",
};

const wordsOf = (line: string) =>
  line
    .split(/<[^>]*>/u)
    .map((text) =>
      text
        .replace(/&(#39|\w+);/gu, (whole, name: string) => ENTITIES[name] ?? whole)
        .replace(/\s+/gu, " ")
        .trim(),
    )
    .filter((text) => text.length > 2);

/** The text a page gained, from its Git diff. Styles and scripts come along: no reader sees them. */
export function newWords(diff: string): ReadonlyArray<string> {
  const lines = diff.split("\n");
  // Everything before the first hunk names files.
  const body = lines.slice(lines.findIndex((line) => line.startsWith("@@")));
  const side = (sign: string) =>
    body.filter((line) => line.startsWith(sign)).flatMap((line) => wordsOf(line.slice(1)));
  const old = new Set(side("-"));
  return [...new Set(side("+"))]
    .filter((text) => !old.has(text))
    .slice(0, MAX_WORDS)
    .map((text) => text.slice(0, MAX_LENGTH));
}
