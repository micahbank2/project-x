/**
 * Finds steps that are hard to take back, so the server can ask first, even with Full access on.
 * It is not a wall: a program can hide what it does. When nothing says a step is hard to undo it
 * stays quiet, because a warning that comes every day is one nobody reads.
 */

const MARK = "Hard to undo: ";

/** The reason an approval carries, so every screen that shows reasons says it in words. */
export const hardToUndoReason = (loss: string): string => `${MARK}${loss}`;

/** What would be lost, when the approval came from this check. */
export function readHardToUndo(reason: string | null | undefined): string | null {
  return reason?.startsWith(MARK) ? reason.slice(MARK.length) : null;
}

export interface CommandPlace {
  /** The folder the work belongs to. Deletes inside it are everyday work. */
  readonly root?: string | undefined;
  /** The folder the shell is in now. */
  readonly cwd?: string | undefined;
  readonly home?: string | undefined;
}

/** Stands for text the command does not show, such as a variable set somewhere else. */
const UNKNOWN = "\u0000";
const TEMP_FOLDER =
  /^(?:\/private)?\/(?:tmp|var\/tmp|var\/folders)(?:\/|$)|^\/dev\/(?:null|stdout|stderr)$/u;
const SHELL = /^(?:ba|z|da|k|fi)?sh$/u;
const MAX_DEPTH = 4;

interface Step {
  readonly words: ReadonlyArray<string>;
  readonly piped: boolean;
  readonly input: string;
  readonly inner: ReadonlyArray<string>;
}

type Expand = (name: string) => string;

/** Splits a command line into its steps. Unlike a shell it never fails; it takes what it can read. */
function readSteps(source: string, expand: Expand, onStep: (step: Step) => void): void {
  let words: Array<string> = [];
  let inner: Array<string> = [];
  let input = "";
  let word: string | null = null;
  let quoted = false;
  let dropNext = false;
  let piped = false;
  let endings: Array<string> = [];

  const endWord = () => {
    if (word === null) return;
    if (dropNext) dropNext = false;
    else words.push(word);
    word = null;
    quoted = false;
  };
  const endStep = (nextIsPiped: boolean) => {
    endWord();
    dropNext = false;
    if (words.length > 0 || inner.length > 0) onStep({ words, piped, input, inner });
    words = [];
    inner = [];
    input = "";
    piped = nextIsPiped;
  };
  const closing = (from: number): number => {
    let depth = 1;
    let quote = "";
    for (let at = from; at < source.length; at += 1) {
      const character = source[at]!;
      if (quote) {
        if (character === "\\" && quote === '"') at += 1;
        else if (character === quote) quote = "";
      } else if (character === "\\") at += 1;
      else if (character === "'" || character === '"') quote = character;
      else if (character === "(") depth += 1;
      else if (character === ")" && (depth -= 1) === 0) return at;
    }
    return source.length;
  };
  /** Reads `$NAME`, `${NAME}`, `$(…)` or a backtick at `at`. Returns the last position it used. */
  const readValue = (at: number): number => {
    const add = (value: string) => {
      word = (word ?? "") + value;
    };
    const run = (command: string) => {
      inner.push(command);
      const program = command.trim();
      add(program.startsWith("mktemp") ? "/tmp/new" : program === "pwd" ? expand("PWD") : UNKNOWN);
    };
    if (source[at] === "`") {
      const end = source.indexOf("`", at + 1);
      run(source.slice(at + 1, end === -1 ? undefined : end));
      return end === -1 ? source.length : end;
    }
    if (source[at + 1] === "(") {
      const end = closing(at + 2);
      run(source.slice(at + 2, end));
      return end;
    }
    const simple = /^\$(?:\{(\w+)(?::?-([^}]*))?\}|(\w+)|\$)/u.exec(source.slice(at, at + 400));
    if (simple === null) {
      add("$");
      return at;
    }
    const name = simple[1] ?? simple[3];
    const value = name === undefined ? "1" : expand(name);
    add(value === UNKNOWN && simple[2] ? simple[2] : value);
    return at + simple[0].length - 1;
  };

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]!;
    const next = source[index + 1];
    if (character === "'") {
      const end = source.indexOf("'", index + 1);
      word = (word ?? "") + source.slice(index + 1, end === -1 ? undefined : end);
      quoted = true;
      index = end === -1 ? source.length : end;
    } else if (character === '"') {
      word ??= "";
      quoted = true;
      for (index += 1; index < source.length && source[index] !== '"'; index += 1) {
        const inside = source[index]!;
        if (inside === "\\") word += source[(index += 1)] ?? "";
        else if (inside === "$" || inside === "`") index = readValue(index);
        else word += inside;
      }
    } else if (character === "\\") {
      if (next !== "\n") word = (word ?? "") + (next ?? "");
      index += 1;
    } else if (character === "$" || character === "`") index = readValue(index);
    else if (character === " " || character === "\t" || character === "\r") endWord();
    else if (character === "#" && word === null) {
      const end = source.indexOf("\n", index);
      index = end === -1 ? source.length : end - 1;
    } else if (character === "<" && next === "<" && source[index + 2] !== "<") {
      const opening = /^<<-?\s*(["']?)([\w.-]+)\1/u.exec(source.slice(index));
      endWord();
      if (opening) endings.push(opening[2]!);
      index += (opening?.[0].length ?? 2) - 1;
    } else if (character === ">" || character === "<") {
      // `2>` names an output, not a word.
      if (word !== null && !quoted && /^\d$/u.test(word)) word = null;
      endWord();
      while (/[<>&|]/u.test(source[index + 1] ?? "")) index += 1;
      dropNext = true;
    } else if (character === "\n") {
      for (const ending of endings) {
        const lines = source.slice(index + 1).split("\n");
        const last = lines.findIndex((line) => line.trim() === ending);
        const body = lines.slice(0, last === -1 ? undefined : last).join("\n");
        input += body;
        index += body.length + (last === -1 ? 0 : ending.length + 2);
      }
      endings = [];
      endStep(false);
    } else if (character === "&" && next === ">") endWord();
    else if (character === "|") {
      if (next === "|" || next === "&") index += 1;
      endStep(next !== "|");
    } else if (character === ";" || character === "&" || character === "(" || character === ")") {
      endStep(false);
    } else word = (word ?? "") + character;
  }
  endStep(false);
}

function cleanPath(path: string): string {
  const parts: Array<string> = [];
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "" && part !== ".") parts.push(part);
  }
  return `/${parts.join("/")}`;
}

const isInside = (path: string, folder: string) =>
  path === folder || path.startsWith(folder === "/" ? "/" : `${folder}/`);

const shown = (path: string) => `“${path.replaceAll(UNKNOWN, "…").slice(0, 120)}”`;

const options = (words: ReadonlyArray<string>) => words.filter((word) => word.startsWith("-"));
const named = (words: ReadonlyArray<string>) => words.filter((word) => !word.startsWith("-"));
/** True for `-f`, `-rf` and any of the long names. */
const has = (words: ReadonlyArray<string>, letters: string, ...names: ReadonlyArray<string>) =>
  options(words).some(
    (word) =>
      names.some((name) => word === name || word.startsWith(`${name}=`)) ||
      (letters !== "" && /^-[A-Za-z]+$/u.test(word) && [...letters].some((l) => word.includes(l))),
  );

interface Here {
  readonly root: string | undefined;
  readonly home: string;
  cwd: string | undefined;
}

/** What a delete of these places loses, or null when it is everyday clean-up. */
function deleteLoss(targets: ReadonlyArray<string>, deep: boolean, here: Here): string | null {
  for (const target of targets) {
    const hidden = target.indexOf(UNKNOWN);
    let path = target;
    if (hidden !== -1) {
      const known = target.slice(0, hidden);
      if (!known.includes("/")) {
        if (deep) return "Deletes a folder for good, and the command doesn't show which one.";
        continue;
      }
      path = known.slice(0, known.lastIndexOf("/") + 1) + "unknown";
    }
    if (path === "~" || path.startsWith("~/")) path = here.home + path.slice(1);
    const absolute = path.startsWith("/");
    if (!absolute && here.cwd === undefined) {
      if (/(?:^|\/)\.git(?:\/|$)/u.test(path)) return GIT_FOLDER;
      if (deep && /^(?:\.{1,2}\/?|(?:\.\/)?\*)$/u.test(path)) return EVERYTHING;
      if (path.startsWith("..")) return `Deletes ${shown(target)} for good.`;
      continue;
    }
    const full = cleanPath(absolute ? path : `${here.cwd}/${path}`);
    const star = full.search(/\/[^/]*[*?[]/u);
    const everythingIn = /\/(?:\.?\*|\.\[.*)$/u.test(full);
    const folder = star === -1 ? full : full.slice(0, star) || "/";
    const root = here.root ?? here.cwd;
    if (/\/\.git(?:\/|$)/u.test(full)) return GIT_FOLDER;
    if (root !== undefined) {
      if (deep && (star === -1 || everythingIn) && isInside(root, folder)) return EVERYTHING;
      if (star === -1 ? !(deep && full === root) && isInside(full, root) : isInside(folder, root))
        continue;
    }
    if (TEMP_FOLDER.test(full) && !/^(?:\/private)?\/(?:tmp|var\/tmp|var\/folders)$/u.test(full))
      continue;
    return `Deletes ${shown(target)} for good. It's outside this project, and it skips the Trash.`;
  }
  return null;
}

const GIT_FOLDER = "Deletes the project's whole saved history.";
const EVERYTHING = "Deletes everything in the project's folder, and it skips the Trash.";
const ONLINE_LOSS = "Replaces the online copy. Work that is only online is lost.";

function gitLoss(words: ReadonlyArray<string>, here: Here): string | null {
  let index = 0;
  while (words[index]?.startsWith("-")) index += /^-[Cc]$/u.test(words[index]!) ? 2 : 1;
  const action = words[index];
  const rest = words.slice(index + 1);
  const names = named(rest);
  const all = names.some((name) => /^(?:\.|\.\/|\*|:\/|:)$/u.test(name));
  switch (action) {
    case "push":
      if (has(rest, "d", "--delete", "--prune") || names.slice(1).some((n) => /^:./u.test(n)))
        return "Deletes a branch or version from the online copy.";
      return has(rest, "f", "--force", "--force-with-lease", "--mirror") ||
        names.slice(1).some((name) => name.startsWith("+"))
        ? ONLINE_LOSS
        : null;
    case "reset":
      return has(rest, "", "--hard") ? "Throws away every change that isn't saved yet." : null;
    case "clean":
      return has(rest, "f", "--force") && !has(rest, "n", "--dry-run")
        ? "Deletes every file that was never saved in the project's history."
        : null;
    case "checkout":
    case "restore": {
      if (action === "restore" && has(rest, "S", "--staged") && !has(rest, "W", "--worktree"))
        return null;
      return all || (action === "checkout" && has(rest, "f", "--force"))
        ? "Throws away every change that isn't saved yet."
        : null;
    }
    case "stash":
      return names[0] === "drop" || names[0] === "clear"
        ? "Throws away work that was put aside for later."
        : null;
    case "branch":
      return has(rest, "D") || (has(rest, "d", "--delete") && has(rest, "f", "--force"))
        ? "Deletes a branch, even if its work was never added to the project."
        : null;
    case "worktree":
      return names[0] === "remove" && has(rest, "f", "--force")
        ? "Deletes a copy of the project, with any work in it that isn't saved."
        : null;
    case "filter-branch":
    case "filter-repo":
      return "Rewrites the project's whole saved history.";
    case "update-ref":
      return has(rest, "d", "--delete") ? "Deletes a branch from the saved history." : null;
    case "reflog":
      return names[0] === "expire" || names[0] === "delete"
        ? "Deletes the notes that make lost versions findable."
        : null;
    case "gc":
      return has(rest, "", "--prune") ? "Deletes lost versions for good." : null;
    case "rm":
      return has(rest, "", "--cached") ? null : deleteLoss(names, has(rest, "r"), here);
    default:
      return null;
  }
}

function githubLoss(words: ReadonlyArray<string>): string | null {
  const [area, action] = named(words);
  if (area === "api") {
    const method = /(?:-X|--method)[ =]?(DELETE)\b/iu.test(words.join(" "));
    return method ? "Deletes something on GitHub." : null;
  }
  if (action === "delete") return `Deletes something on GitHub (${area}).`;
  if (area === "repo") {
    if (action === "edit" && has(words, "", "--visibility"))
      return "Changes who can see the project on GitHub.";
    if (action === "create" && has(words, "", "--public"))
      return "Puts the project on GitHub where anyone can see it.";
    if (action === "sync" && has(words, "", "--force")) return ONLINE_LOSS;
  }
  if (area === "pr" && action === "merge") return "Adds the changes to the main online copy.";
  if (area === "release" && action === "create") return "Publishes a version anyone can download.";
  if (area === "gist" && action === "create" && has(words, "p", "--public"))
    return "Puts text online where anyone can see it.";
  return null;
}

const PUBLISHES = "Publishes this for anyone to download. It may not be possible to take back.";
const PUTS_ONLINE = "Changes the live version that other people see.";
const COSTS = "Can cost money, or change something that is live.";
const DATABASE = "Deletes data from a database for good.";
const REMOVES_ONLINE = "Deletes something that is online.";

/** Programs that act on an online service: the words that delete, put online or cost money. */
const SERVICES: Readonly<Record<string, ReadonlyArray<readonly [RegExp, string]>>> = {
  vercel: [
    [/^(?:remove|rm)\b|\b(?:rm|remove)\b/u, REMOVES_ONLINE],
    [/\b(?:buy|transfer-in)\b/u, COSTS],
    [/--prod\b|\bpromote\b|\brollback\b|\balias set\b/u, PUTS_ONLINE],
  ],
  netlify: [
    [/\bdelete\b/u, REMOVES_ONLINE],
    [/--prod\b/u, PUTS_ONLINE],
  ],
  wrangler: [
    [/\bdelete\b/u, REMOVES_ONLINE],
    [/^(?:deploy|publish|pages deploy)\b/u, PUTS_ONLINE],
  ],
  firebase: [
    [/:(?:delete|disable|clear)\b|\bdelete\b/u, REMOVES_ONLINE],
    [/^deploy\b/u, PUTS_ONLINE],
  ],
  fly: [
    [/\bdestroy\b|\bdelete\b/u, REMOVES_ONLINE],
    [/^(?:deploy|launch|scale|machine run)\b/u, COSTS],
  ],
  railway: [
    [/^(?:down|delete)\b/u, REMOVES_ONLINE],
    [/^up\b/u, COSTS],
  ],
  heroku: [
    [/:destroy\b|^destroy\b|:reset\b/u, REMOVES_ONLINE],
    [/^(?:addons:create|ps:scale|ps:type)\b/u, COSTS],
  ],
  supabase: [
    [/^db reset\b.*--(?:linked|db-url)\b/u, DATABASE],
    [/\bdelete\b/u, REMOVES_ONLINE],
    [/^db push\b(?!.*--(?:local|dry-run))/u, "Changes the live database."],
    [/^projects create\b/u, COSTS],
  ],
  prisma: [[/^migrate reset\b|--force-reset\b|--accept-data-loss\b/u, DATABASE]],
  "drizzle-kit": [[/^push\b.*--force\b|^drop\b/u, DATABASE]],
  terraform: [[/^(?:apply|destroy)\b/u, COSTS]],
  tofu: [[/^(?:apply|destroy)\b/u, COSTS]],
  pulumi: [[/^(?:up|update|destroy)\b/u, COSTS]],
  aws: [
    [/\b(?:rm|rb|delete-[\w-]+|terminate-[\w-]+|deregister-[\w-]+)\b|--delete\b/u, REMOVES_ONLINE],
    [/\b(?:run-instances|create-[\w-]+|purchase-[\w-]+|request-[\w-]+)\b/u, COSTS],
  ],
  gcloud: [
    [/\bdelete\b/u, REMOVES_ONLINE],
    [/\b(?:create|deploy|resize)\b/u, COSTS],
  ],
  az: [
    [/\bdelete\b/u, REMOVES_ONLINE],
    [/\bcreate\b/u, COSTS],
  ],
  doctl: [
    [/\b(?:delete|rm)\b/u, REMOVES_ONLINE],
    [/\bcreate\b/u, COSTS],
  ],
  kubectl: [[/^delete\b/u, REMOVES_ONLINE]],
  stripe: [
    [
      /^(?:charges|payment_intents|payouts|transfers|refunds|subscriptions|invoices)\s+(?:create|confirm|capture|cancel|pay|finalize_invoice)\b/u,
      "Moves real money if this is the live account.",
    ],
    [/\bdelete\b/u, REMOVES_ONLINE],
  ],
  docker: [
    [/^push\b/u, PUBLISHES],
    [
      /^volume (?:rm|prune)\b|\bprune\b.*--volumes\b|\bcompose\b.*\bdown\b.*(?:\s-v\b|--volumes\b)/u,
      "Deletes saved data that belongs to other programs on this computer.",
    ],
  ],
  cargo: [[/^(?:publish|yank)\b/u, PUBLISHES]],
  gem: [[/^(?:push|yank)\b/u, PUBLISHES]],
  twine: [[/^upload\b/u, PUBLISHES]],
  vsce: [[/^(?:publish|unpublish)\b/u, PUBLISHES]],
  dropdb: [[/^/u, DATABASE]],
  "redis-cli": [[/\bflush(?:all|db)\b/iu, DATABASE]],
  diskutil: [
    [/^(?:erase|partition|secureErase|zeroDisk|randomDisk|apfs delete)/iu, "Wipes a disk."],
  ],
  tmutil: [[/^delete/iu, "Deletes a backup of this computer."]],
  crontab: [[/(?:^|\s)-\w*r/u, "Deletes every timed job on this computer."]],
  security: [[/^delete-/u, "Deletes a saved password or key."]],
};
const SAME_AS: Readonly<Record<string, string>> = {
  flyctl: "fly",
  ntl: "netlify",
  podman: "docker",
};

const DATABASE_PROGRAM =
  /^(?:psql|mysql|mariadb|sqlite3|sqlcmd|duckdb|mongosh?|clickhouse(?:-client)?|cockroach|turso|libsql|wrangler|supabase)$/u;
const DATABASE_LOSS =
  /\bdrop\s+(?:table|database|schema|view|user|role)\b|\btruncate\s+(?:table\s+)?["`\w]|\bdelete\s+from\s+["`\w.]+\s*(?:;|["']|$)|\bupdate\s+["`\w.]+\s+set\b(?![^;]*\bwhere\b)|\bdropDatabase\s*\(|\.drop\s*\(|\bdeleteMany\s*\(\s*(?:\{\s*\})?\s*\)/iu;
const CODE_DELETE =
  /\b(?:rmtree|rmSync|rmdirSync|unlinkSync|rm_rf|rm_r|remove_entry_secure|removeSync|remove_tree)\b|\b(?:fs|promises|os)\.(?:rm|rmdir|unlink|remove)\b/u;
const INTERPRETER = /^(?:python[\d.]*|node|deno|bun|ruby|perl|php|tsx)$/u;

/** Words before the real program that change nothing about what it does. */
const LEADS =
  /^(?:command|exec|builtin|nohup|time|caffeinate|then|do|else|elif|if|while|until|!|\{)$/u;
const RUNNERS = /^(?:npx|bunx|pnpx|uvx|pipx)$/u;

function stepLoss(step: Step, before: Step | null, here: Here, depth: number): string | null {
  let words = [...step.words];
  let admin = false;
  let fed = false;
  for (;;) {
    const first = words[0];
    if (first === undefined) return null;
    if (LEADS.test(first) || /^\w+=/u.test(first)) words = words.slice(1);
    else if (first === "sudo" || first === "doas") {
      admin = true;
      words = words.slice(1);
      while (words[0]?.startsWith("-")) words = words.slice(/^-[ugpCh]$/u.test(words[0]) ? 2 : 1);
    } else if (/^(?:env|nice|timeout|gtimeout|xargs|stdbuf)$/u.test(first)) {
      fed ||= first === "xargs";
      words = words.slice(1);
      while (words[0] !== undefined && /^-|^\w+=|^[\d.]+[smhd]?$/u.test(words[0]))
        words = words.slice(/^-[InPLsku]$/u.test(words[0]) ? 2 : 1);
    } else if (RUNNERS.test(first)) {
      words = words.slice(1);
      while (words[0]?.startsWith("-")) words = words.slice(1);
    } else if (/^(?:pnpm|yarn|npm|bun)$/u.test(first) && /^(?:exec|dlx|x)$/u.test(words[1] ?? ""))
      words = words.slice(words[2] === "--" ? 3 : 2);
    else break;
  }
  const program = (words[0]!.split("/").at(-1) ?? "").replace(/@[\w.^~-]+$/u, "");
  const rest = words.slice(1);
  const line = rest.join(" ");
  const loss = programLoss();
  return loss ?? (admin ? "Runs with full control of this computer." : null);

  function programLoss(): string | null {
    if (SHELL.test(program)) {
      const at = rest.findIndex((word) => /^-\w*c$/u.test(word));
      const script = at === -1 ? step.input : (rest[at + 1] ?? "");
      return script === "" ? null : commandLoss(script, here, depth + 1);
    }
    if (program === "eval") return commandLoss(line, here, depth + 1);
    if (INTERPRETER.test(program)) {
      const code = `${line}\n${step.input}`;
      if (CODE_DELETE.test(code)) {
        const places = [...code.matchAll(/["'`]((?:~|\/)[^"'`\n]*)["'`]/gu)].map((m) => m[1]!);
        if (/\b(?:expanduser|homedir|Path\.home)\b/u.test(code)) places.push(here.home);
        const lost = deleteLoss(places, true, here);
        if (lost) return lost;
      }
    }
    if (DATABASE_PROGRAM.test(program)) {
      const text = `${line}\n${step.input}\n${step.piped ? (before?.words.join(" ") ?? "") : ""}`;
      const file = program === "sqlite3" ? named(rest)[0] : undefined;
      // A database kept as a file in the project, or one on this computer, is there to play with.
      const practice =
        (file !== undefined && deleteLoss([file], false, here) === null) ||
        /\blocalhost\b|\b127\.0\.0\.1\b|--local\b/u.test(line);
      if (!practice && DATABASE_LOSS.test(text)) return DATABASE;
    }
    const service = SERVICES[SAME_AS[program] ?? program];
    if (service && !/(?:^|\s)(?:--help|-h|--dry-run)(?:\s|$)/u.test(line)) {
      const names = named(rest).join(" ");
      for (const [pattern, says] of service)
        if (pattern.test(line) || pattern.test(names)) return says;
      return null;
    }
    switch (program) {
      case "rm":
      case "rmdir":
      case "unlink":
      case "rimraf":
      case "shred":
      case "srm": {
        const deep = program === "rimraf" || has(rest, "rR", "--recursive");
        const targets = named(rest);
        const from = fed && before?.words[0] === "find" ? findPlaces(before.words.slice(1)) : [];
        return deleteLoss([...targets, ...from], deep, here);
      }
      case "find":
        return /\s-delete\b|\s-exec(?:dir)?\s+(?:sudo\s+)?(?:\S*\/)?(?:rm|shred|unlink)\b/u.test(
          ` ${line}`,
        )
          ? deleteLoss(findPlaces(rest), !/\s-(?:i?name|i?path|regex)\s/u.test(` ${line}`), here)
          : null;
      case "rsync": {
        const target = named(rest).at(-1) ?? "";
        if (!rest.some((word) => word.startsWith("--delete")) || has(rest, "n", "--dry-run"))
          return null;
        return target.includes(":") ? REMOVES_ONLINE : deleteLoss([target], true, here);
      }
      case "git":
        return gitLoss(rest, here);
      case "gh":
        return githubLoss(rest);
      case "npm":
      case "pnpm":
      case "yarn":
      case "bun":
        return /^(?:npm )?(?:publish|unpublish|deprecate)\b/u.test(named(rest).join(" ")) &&
          !has(rest, "", "--dry-run")
          ? PUBLISHES
          : null;
      case "uv":
      case "poetry":
        return rest[0] === "publish" ? PUBLISHES : null;
      case "dd":
        return /\bof=\/dev\/(?!null)/u.test(line) ? "Wipes a disk." : null;
      case "curl":
      case "wget":
      case "http":
        return /(?:-X|--request|--method)[ =]?DELETE\b|^DELETE\s/iu.test(line) &&
          !/\blocalhost\b|\b127\.0\.0\.1\b|\[::1\]/u.test(line)
          ? REMOVES_ONLINE
          : null;
      case "osascript": {
        const script = `${line}\n${step.input}`;
        if (/\bempty\s+(?:the\s+)?trash\b/iu.test(script)) return "Empties the Trash for good.";
        return /\bsend\b/iu.test(script) && /\b(?:Messages|Mail|Outlook)\b/u.test(script)
          ? "Sends a message from you."
          : null;
      }
      case "mail":
      case "sendmail":
      case "mutt":
        return "Sends a message from you.";
      default:
        return /^mkfs/u.test(program) ? "Wipes a disk." : null;
    }
  }
}

function findPlaces(words: ReadonlyArray<string>): ReadonlyArray<string> {
  const end = words.findIndex((word) => /^[-(!]/u.test(word));
  const places = words.slice(0, end === -1 ? undefined : end);
  return places.length === 0 ? ["."] : places;
}

function commandLoss(source: string, here: Here, depth: number): string | null {
  if (depth > MAX_DEPTH) return null;
  const values = new Map<string, string>([
    ["HOME", here.home],
    ["TMPDIR", "/tmp/"],
  ]);
  const expand: Expand = (name) =>
    name === "PWD" ? (here.cwd ?? ".") : (values.get(name) ?? UNKNOWN);
  let loss: string | null = null;
  let before: Step | null = null;
  readSteps(source, expand, (step) => {
    for (const inner of step.inner) loss ??= commandLoss(inner, { ...here }, depth + 1);
    const words = step.words[0] === "export" ? step.words.slice(1) : step.words;
    if (words.length > 0 && words.every((word) => /^\w+=/u.test(word))) {
      for (const word of words) {
        const equals = word.indexOf("=");
        values.set(word.slice(0, equals), word.slice(equals + 1));
      }
    } else if (words[0] === "for" && words[2] === "in") values.set(words[1]!, words[3] ?? UNKNOWN);
    else if (words[0] === "cd" || words[0] === "pushd") {
      const to = named(words.slice(1))[0] ?? "~";
      const path = to === "~" || to.startsWith("~/") ? here.home + to.slice(1) : to;
      if (path.includes(UNKNOWN)) here.cwd = undefined;
      else if (path.startsWith("/")) here.cwd = cleanPath(path);
      else if (here.cwd !== undefined) here.cwd = cleanPath(`${here.cwd}/${path}`);
    } else loss ??= stepLoss(step, before, here, depth);
    before = step;
  });
  return loss;
}

/** What a command would lose for good, in one plain sentence, or null when it is everyday work. */
export function commandHardToUndo(command: string, place: CommandPlace = {}): string | null {
  return commandLoss(
    command,
    {
      root: place.root === undefined ? undefined : cleanPath(place.root),
      home: place.home ?? "/Users/you",
      cwd: place.cwd ?? place.root,
    },
    0,
  );
}

const TOOL_LOSS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(?:purchase|buy|checkout|pay|charge|payout|refund|transfer)\b/u, "Can spend or move money."],
  [/\b(?:delete|destroy|drop|purge|wipe|erase|empty)\b/u, "Deletes something in another app."],
  [/\b(?:send|publish|tweet)\b/u, "Sends or publishes something as you."],
];

/** The same question for a connected app's tool, which has only its name to go by. */
export function toolHardToUndo(tool: string): string | null {
  const name = tool
    .replace(/([a-z])([A-Z])/gu, "$1 $2")
    .replace(/[_-]+/gu, " ")
    .toLowerCase();
  // A draft goes nowhere until the person sends it.
  if (/\b(?:draft|get|list|read|search|find|preview)\b/u.test(name)) return null;
  return TOOL_LOSS.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}
