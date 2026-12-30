/** For a POSIX shell: one word, whatever is in it. */
const quoted = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

const MARK = ": 'page-check' ";

/** Leaves the words of a page. Its scripts and tags often differ from one visit to the next. */
const PAGE_TEXT = String.raw`perl -0pe 's/<(script|style|noscript|svg)\b.*?<\/\1>|<!--.*?-->|<[^>]*>/ /gis; s/\s+/ /g'`;

/**
 * A gate script that lets a run start only when the page's text changed. The caller gives an
 * address and never a command, because an agent that must ask before it runs one can call this.
 *
 * Doubt starts the run: the page can't be read, it has almost no text without a browser, or a week
 * passed. It stays on one line because Settings edits it in a one-line field.
 */
export const pageCheckScript = (url: string, owner: string): string =>
  [
    `${MARK}${quoted(url)}`,
    `k=$(printf %s ${quoted(url)} | cksum | tr ' ' -)`,
    `f="\${T3CODE_HOME:-$HOME/.upcomputer}/page-checks/${owner.replace(/[^\w-]/gu, "-")}.$k"`,
    `mkdir -p "\${f%/*}" || exit 0`,
    `p=$(curl -fsSL --proto '=http,https' --max-time 40 --max-filesize 5000000 ${quoted(url)}) || exit 0`,
    `t=$(printf %s "$p" | ${PAGE_TEXT}) || exit 0`,
    `[ "\${#t}" -ge 200 ] || exit 0`,
    `s=$(printf %s "$t" | cksum)`,
    `[ "$s" = "$(cat "$f" 2>/dev/null)" ] && [ -z "$(find "$f" -mtime +6)" ] && exit 1`,
    `printf '%s\\n' "$s" > "$f"`,
    `exit 0`,
  ].join("; ");

/** The page a gate script checks. Undefined for a script that somebody wrote. */
export const pageCheckUrl = (script: string | undefined): string | undefined => {
  if (!script?.startsWith(MARK)) return undefined;
  const word = /^'((?:[^']|'\\'')*)'/u.exec(script.slice(MARK.length));
  return word?.[1]?.replaceAll(`'\\''`, "'");
};
