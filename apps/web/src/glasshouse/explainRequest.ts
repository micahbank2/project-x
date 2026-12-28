/**
 * Says in plain English what an agent asks to do. It runs on this device and sends nothing out.
 *
 * The rule: when in doubt, show the command. A command counts as understood only when every word
 * of it is on the lists below. Anything else keeps the raw text in view, and a risky command keeps
 * it in view even when it is understood.
 */
import type { ThreadPendingApproval } from "@t3tools/client-runtime/state/thread-requests";
import { approvalTextParts } from "@t3tools/client-runtime/state/thread-requests";
import { commandHardToUndo, readHardToUndo } from "@t3tools/shared/hardToUndo";

export type RiskKind =
  | "deletes"
  | "overwrites"
  | "sends"
  | "publishes"
  | "spends"
  | "installs"
  | "settings"
  | "admin"
  | "secrets"
  | "stops"
  | "runs-code";

/** What each risk says on the card. `sure` is false when the words were found but not understood. */
const RISK_TEXT: Readonly<Record<RiskKind, { readonly sure: string; readonly maybe: string }>> = {
  deletes: {
    sure: "Deletes. This may not be possible to undo.",
    maybe: "May delete something for good.",
  },
  overwrites: {
    sure: "Replaces what is already there.",
    maybe: "May replace files that are already there.",
  },
  sends: {
    sure: "Sends something over the internet.",
    maybe: "May send something over the internet.",
  },
  publishes: {
    sure: "Publishes. Other people may see it.",
    maybe: "May publish something that other people can see.",
  },
  spends: {
    sure: "Can cost money.",
    maybe: "May cost money or change something that is live.",
  },
  installs: {
    sure: "Installs software from the internet.",
    maybe: "May install software from the internet.",
  },
  settings: {
    sure: "Changes settings on this computer.",
    maybe: "May change settings on this computer.",
  },
  admin: {
    sure: "Runs with full control of this computer.",
    maybe: "May run with full control of this computer.",
  },
  secrets: {
    sure: "Touches a file that can hold passwords or keys.",
    maybe: "May touch passwords or keys.",
  },
  stops: { sure: "Stops running programs.", maybe: "May stop running programs." },
  "runs-code": {
    sure: "Runs code that is not shown here.",
    maybe: "May run code that is not shown here.",
  },
};

const RISK_ORDER: ReadonlyArray<RiskKind> = [
  "deletes",
  "admin",
  "publishes",
  "spends",
  "sends",
  "secrets",
  "installs",
  "settings",
  "overwrites",
  "stops",
  "runs-code",
];

export interface RequestExplanation {
  /** What the request does, one plain sentence for each step. */
  readonly steps: ReadonlyArray<string>;
  /** Plain warnings, the worst first. */
  readonly risks: ReadonlyArray<string>;
  /** True when every part was understood. */
  readonly understood: boolean;
  /** False only for an understood request without a risk, whose raw text may wait behind a button. */
  readonly showRaw: boolean;
}

/** Thrown inside the parser when a command holds something the lists do not cover. */
const UNKNOWN = new Error("Not understood");

const giveUp = (): never => {
  throw UNKNOWN;
};

interface Word {
  readonly text: string;
  /** Holds an unquoted `*`, `?` or `[`, which stands for more names than it shows. */
  readonly glob: boolean;
}

interface Redirect {
  readonly kind: "replace" | "append" | "read";
  readonly target: string;
}

interface SimpleCommand {
  readonly words: ReadonlyArray<Word>;
  readonly redirects: ReadonlyArray<Redirect>;
  /** Reads what the command before it printed. */
  readonly piped: boolean;
}

const MAX_COMMAND = 2_000;
const MAX_WORD = 160;
const MAX_STEPS = 8;

/** Splits a command line into simple commands. Anything beyond plain words and quotes gives up. */
function parse(source: string): ReadonlyArray<SimpleCommand> {
  const commands: Array<SimpleCommand> = [];
  let words: Array<Word> = [];
  let redirects: Array<Redirect> = [];
  let redirect: Redirect["kind"] | null = null;
  let text = "";
  let open = false;
  let glob = false;
  let piped = false;

  const endWord = () => {
    if (!open) return;
    if (redirect === null) words.push({ text, glob });
    else {
      if (glob) giveUp();
      redirects.push({ kind: redirect, target: text });
      redirect = null;
    }
    text = "";
    open = false;
    glob = false;
  };
  const endCommand = (nextIsPiped: boolean, required: boolean) => {
    endWord();
    if (redirect !== null) giveUp();
    if (words.length === 0) {
      if (required || redirects.length > 0 || piped) giveUp();
      return;
    }
    commands.push({ words, redirects, piped });
    words = [];
    redirects = [];
    piped = nextIsPiped;
  };

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]!;
    const next = source[index + 1];
    switch (character) {
      case "'": {
        const end = source.indexOf("'", index + 1);
        if (end === -1) giveUp();
        text += source.slice(index + 1, end);
        open = true;
        index = end;
        break;
      }
      case '"': {
        open = true;
        index += 1;
        while (source[index] !== '"') {
          const inside = source[index];
          if (inside === undefined || inside === "$" || inside === "`") giveUp();
          if (inside === "\\") {
            const escaped = source[index + 1];
            if (escaped === '"' || escaped === "\\") {
              text += escaped;
              index += 2;
              continue;
            }
            giveUp();
          }
          text += inside;
          index += 1;
        }
        break;
      }
      case "\\":
        // A line that goes on. Any other escape is rare in honest commands and good at hiding.
        if (next !== "\n") giveUp();
        index += 1;
        break;
      case " ":
      case "\t":
        endWord();
        break;
      case "\n":
      case ";":
        if (next === ";") giveUp();
        endCommand(false, character === ";");
        break;
      case "&":
        if (next === "&") {
          index += 1;
          endCommand(false, true);
          break;
        }
        // `2>&1` only joins the error text to the answer; `&` alone leaves a program running.
        giveUp();
        break;
      case "|":
        if (next === "|") {
          index += 1;
          endCommand(false, true);
        } else {
          if (next === "&") giveUp();
          endCommand(true, true);
        }
        break;
      case ">": {
        if (open && (text === "1" || text === "2") && !glob) {
          text = "";
          open = false;
        } else if (open) {
          // `a>b` reads as a word and a file, as the shell does.
          endWord();
        }
        const joined = /^>&[12](?=[\s;|&)]|$)/u.exec(source.slice(index));
        if (joined) {
          index += joined[0].length - 1;
          break;
        }
        if (redirect !== null) giveUp();
        if (next === ">") {
          index += 1;
          redirect = "append";
        } else redirect = "replace";
        if (/^[&|(>]/u.test(source.slice(index + 1))) giveUp();
        break;
      }
      case "<":
        if (/^[<(&>]/u.test(source.slice(index + 1)) || redirect !== null) giveUp();
        endWord();
        redirect = "read";
        break;
      case "$":
      case "`":
      case "(":
      case ")":
      case "{":
      case "}":
      case "!":
        giveUp();
        break;
      case "#":
        if (!open) giveUp();
        text += character;
        break;
      case "*":
      case "?":
      case "[":
        glob = true;
        text += character;
        open = true;
        break;
      default:
        text += character;
        open = true;
    }
  }
  endCommand(false, false);
  if (piped || commands.length === 0) giveUp();
  for (const command of commands) {
    for (const word of command.words) if (word.text.length > MAX_WORD) giveUp();
  }
  return commands;
}

/** A name in the shown sentence. Quotes keep a name from reading as part of the sentence. */
const named = (text: string) => `“${text}”`;

function listed(names: ReadonlyArray<string>): string {
  const shown = names.map(named);
  if (shown.length <= 1) return shown[0] ?? "";
  return `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
}

interface Arguments {
  readonly flags: ReadonlySet<string>;
  readonly values: ReadonlyMap<string, string>;
  readonly rest: ReadonlyArray<string>;
}

/**
 * Reads the words after a program's name. `allowed` holds the options that change only how the
 * answer looks or are handled by the caller: letters for short ones, `--name` for long ones, and a
 * trailing `=` for one that takes a value. An option outside it gives up.
 */
function readArguments(
  words: ReadonlyArray<Word>,
  allowed: { readonly letters?: string; readonly names?: ReadonlyArray<string> },
): Arguments {
  const flags = new Set<string>();
  const values = new Map<string, string>();
  const rest: Array<string> = [];
  const letters = allowed.letters ?? "";
  const names = new Set(allowed.names);
  let onlyNames = false;
  for (let index = 0; index < words.length; index += 1) {
    const { text, glob } = words[index]!;
    if (onlyNames || !text.startsWith("-") || text === "-") {
      rest.push(text);
      continue;
    }
    if (glob) giveUp();
    if (text === "--") {
      onlyNames = true;
      continue;
    }
    const equals = text.indexOf("=");
    const name = equals === -1 ? text : text.slice(0, equals);
    if (names.has(`${name}=`)) {
      const value = equals === -1 ? words[(index += 1)]?.text : text.slice(equals + 1);
      if (value === undefined) giveUp();
      values.set(name, value!);
      continue;
    }
    if (names.has(text)) {
      flags.add(text);
      continue;
    }
    if (text.startsWith("--")) giveUp();
    for (const letter of text.slice(1)) {
      if (!letters.includes(letter)) giveUp();
      flags.add(letter);
    }
  }
  return { flags, values, rest };
}

interface Meaning {
  readonly says: string;
  readonly risks?: ReadonlyArray<RiskKind>;
}

type Explain = (words: ReadonlyArray<Word>, command: SimpleCommand) => Meaning;

const SECRET_PATH =
  /(?:^|[/\s"'=@:])(?:\.env(?:\.[\w.-]+)?|\.envrc|\.netrc|\.npmrc|\.pypirc|\.pgpass|\.git-credentials|id_(?:rsa|dsa|ecdsa|ed25519)[\w.]*|credentials(?:\.json)?|secrets?(?:\.\w+)?|\.credentials\.json|auth\.json)(?=$|[\s"':/])|\.(?:ssh|aws|gnupg|kube|docker)(?=$|[\s"'/])|\.(?:pem|p12|pfx|key|keychain|keychain-db)(?=$|[\s"':])|Keychains/iu;
const SETTINGS_PATH =
  /(?:^|[/\s"'=])\.(?:zshrc|zprofile|zshenv|zlogin|bashrc|bash_profile|profile|gitconfig|config)(?=$|[\s"'/])|LaunchAgents|LaunchDaemons|\/etc\/|\/Library\/Preferences|\/System\/|\.git\/(?:hooks|config)|\.claude\/|\.codex\//iu;

const reads =
  (
    one: (names: string) => string,
    piped: string | null,
    allowed: Parameters<typeof readArguments>[1],
  ): Explain =>
  (words, command) => {
    const { rest } = readArguments(words, allowed);
    if (rest.length > 0) return { says: one(listed(rest)) };
    if (piped === null || !command.piped) giveUp();
    return { says: piped! };
  };

const installs =
  (program: string): Explain =>
  (words) => {
    const [action, ...others] = words;
    const packages = others.filter((word) => !word.text.startsWith("-")).map((word) => word.text);
    if (/^(?:i|install|add|ci|get)$/u.test(action?.text ?? "")) {
      return {
        says:
          packages.length === 0
            ? "Install the software this project lists as its parts."
            : `Install ${listed(packages)} from the internet.`,
        risks: ["installs", "runs-code"],
      };
    }
    if (action?.text === "publish") {
      return { says: "Publish this project for other people to download.", risks: ["publishes"] };
    }
    if (/^(?:uninstall|remove|rm|un)$/u.test(action?.text ?? "") && packages.length > 0) {
      return { says: `Remove the software ${listed(packages)}.`, risks: ["deletes"] };
    }
    if (action?.text === "--version" && words.length === 1) {
      return { says: `Show which version of ${program} is installed.` };
    }
    return giveUp();
  };

const deletedNames = (names: ReadonlyArray<string>): string => {
  const everything = names.find((name) =>
    /^(?:\/|~\/?|\/\*|~\/\*|\*|\.|\.\/|\.\.|\.\/\*)$/u.test(name),
  );
  if (everything === undefined) return "";
  if (/^\/\*?$/u.test(everything)) return " This is everything on this computer.";
  if (/^~/u.test(everything)) return " This is everything in your home folder.";
  return " This is everything in that folder.";
};

const GIT_VIEW = {
  letters: "pquwbs0123456789",
  names: [
    "--stat",
    "--name-only",
    "--name-status",
    "--oneline",
    "--short",
    "--porcelain",
    "--graph",
    "--all",
    "--cached",
    "--staged",
    "--no-color",
    "--decorate",
    "--branch",
    "--patch",
    "--no-pager",
    "-n=",
    "--max-count=",
    "--since=",
    "--until=",
    "--author=",
    "--format=",
    "--pretty=",
  ],
} as const;

const GIT: Readonly<Record<string, Explain>> = {
  status: (words) => {
    if (readArguments(words, GIT_VIEW).rest.length > 0) giveUp();
    return { says: "Show which files changed." };
  },
  diff: (words) => {
    const { rest } = readArguments(words, GIT_VIEW);
    return {
      says:
        rest.length === 0
          ? "Show what changed in the files."
          : `Show what changed in ${listed(rest)}.`,
    };
  },
  log: (words) => {
    readArguments(words, GIT_VIEW);
    return { says: "Show the list of saved versions." };
  },
  show: (words) => {
    const { rest } = readArguments(words, GIT_VIEW);
    return {
      says:
        rest.length === 0
          ? "Show the last saved version."
          : `Show the saved version ${listed(rest)}.`,
    };
  },
  branch: (words) => {
    const { rest } = readArguments(words, {
      letters: "avr",
      names: ["--show-current", "--all", "--list"],
    });
    if (rest.length > 0) giveUp();
    return { says: "Show the project's branches, its separate lines of work." };
  },
  add: (words) => {
    const { flags, rest } = readArguments(words, { letters: "Au", names: ["--all"] });
    if (rest.length === 0 && flags.size === 0) giveUp();
    return {
      says:
        rest.length === 0 || rest.includes(".")
          ? "Mark all changed files to go into the next saved version."
          : `Mark ${listed(rest)} to go into the next saved version.`,
    };
  },
  commit: (words) => {
    const { flags, values, rest } = readArguments(words, {
      letters: "aq",
      names: ["-m=", "--message=", "-am=", "--all"],
    });
    const message = values.get("-m") ?? values.get("-am") ?? values.get("--message");
    if (message === undefined || rest.length > 0) giveUp();
    const all = flags.has("a") || flags.has("--all") || values.has("-am");
    return {
      says: `Save a version of ${all ? "all the changes" : "the marked changes"} on this computer, with the note ${named(message!)}.`,
    };
  },
  switch: (words) => {
    const { flags, rest } = readArguments(words, { letters: "c" });
    if (rest.length !== 1) giveUp();
    return {
      says: flags.has("c")
        ? `Start a new branch, a separate line of work, called ${listed(rest)}.`
        : `Switch to the branch ${listed(rest)}.`,
    };
  },
  checkout: (words) => {
    const { flags, rest } = readArguments(words, { letters: "b" });
    if (flags.has("b") && rest.length === 1) {
      return { says: `Start a new branch, a separate line of work, called ${listed(rest)}.` };
    }
    // Without -b the same words can switch branches or throw changes away.
    return giveUp();
  },
  fetch: (words) => {
    if (
      readArguments(words, { letters: "pq", names: ["--all", "--prune", "--tags"] }).rest.length > 1
    )
      giveUp();
    return {
      says: "Get the newest history from the project's online copy. Your files stay as they are.",
    };
  },
  pull: (words) => {
    if (readArguments(words, { letters: "q", names: ["--ff-only"] }).rest.length > 2) giveUp();
    return { says: "Bring the newest changes from the project's online copy into your files." };
  },
  push: (words) => {
    const { flags, rest } = readArguments(words, {
      letters: "uqfd",
      names: ["--set-upstream", "--force", "--force-with-lease", "--delete", "--tags", "--all"],
    });
    const forced =
      flags.has("f") ||
      flags.has("--force") ||
      flags.has("--force-with-lease") ||
      rest.some((name) => name.startsWith("+"));
    const deletes =
      flags.has("d") || flags.has("--delete") || rest.some((name) => name.startsWith(":"));
    const where = rest.length === 0 ? "" : ` (${listed(rest)})`;
    if (deletes) {
      return {
        says: `Delete a branch or tag from the project's online copy${where}.`,
        risks: ["deletes", "publishes", "sends"],
      };
    }
    if (forced) {
      return {
        says: `Replace the project's online copy with the version on this computer${where}. Work that is only online is lost.`,
        risks: ["deletes", "publishes", "sends"],
      };
    }
    return {
      says: `Send the saved versions to the project's online copy${where}.`,
      risks: ["publishes", "sends"],
    };
  },
  reset: (words) => {
    const { flags, rest } = readArguments(words, { letters: "q", names: ["--hard"] });
    if (!flags.has("--hard") || rest.length > 1) giveUp();
    return { says: "Throw away every change that is not saved yet.", risks: ["deletes"] };
  },
  clean: (words) => {
    readArguments(words, { letters: "fdxXq", names: ["--force"] });
    return {
      says: "Delete every file that was never saved in the project's history.",
      risks: ["deletes"],
    };
  },
  rm: (words) => {
    const { rest } = readArguments(words, { letters: "rfq", names: ["--force"] });
    if (rest.length === 0) giveUp();
    return { says: `Delete ${listed(rest)}.${deletedNames(rest)}`, risks: ["deletes"] };
  },
};

const PROGRAMS: Readonly<Record<string, Explain>> = {
  ls: (words) => {
    const { rest } = readArguments(words, { letters: "laAhtrSRF1dGp" });
    return {
      says:
        rest.length === 0 ? "List the files in the folder." : `List the files in ${listed(rest)}.`,
    };
  },
  pwd: (words) =>
    words.length === 0 ? { says: "Show which folder the agent works in." } : giveUp(),
  whoami: (words) =>
    words.length === 0 ? { says: "Show the name of the signed-in user." } : giveUp(),
  date: (words) => (words.length === 0 ? { says: "Show the date and time." } : giveUp()),
  cd: (words) => {
    const { rest } = readArguments(words, {});
    if (rest.length !== 1 || rest[0] === "-") giveUp();
    return { says: `Go to the folder ${listed(rest)}.` };
  },
  cat: reads((names) => `Read ${names}.`, null, { letters: "nbse" }),
  head: reads(
    (names) => `Read the start of ${names}.`,
    "Keep only the first lines of the answer.",
    {
      letters: "0123456789q",
      names: ["-n=", "-c="],
    },
  ),
  tail: reads((names) => `Read the end of ${names}.`, "Keep only the last lines of the answer.", {
    letters: "0123456789q",
    names: ["-n=", "-c="],
  }),
  wc: reads(
    (names) => `Count the lines or words in ${names}.`,
    "Count the lines or words of the answer.",
    {
      letters: "lwcm",
    },
  ),
  sort: reads((names) => `Show ${names} in order.`, "Put the answer in order.", {
    letters: "nrufhbk0123456789",
  }),
  uniq: (words, command) =>
    command.piped && readArguments(words, { letters: "cdui" }).rest.length === 0
      ? { says: "Leave out repeated lines of the answer." }
      : giveUp(),
  file: reads((names) => `Say what kind of file ${names} is.`, null, { letters: "b" }),
  stat: reads((names) => `Show the size and dates of ${names}.`, null, {}),
  du: reads((names) => `Show how much space ${names} takes.`, null, {
    letters: "shkmcd0123456789",
  }),
  df: (words) => {
    readArguments(words, { letters: "hkm" });
    return { says: "Show how much space is free on this computer." };
  },
  which: reads((names) => `Show where the program ${names} is.`, null, { letters: "a" }),
  echo: (words, command) => {
    const text = words.map((word) => word.text).join(" ");
    if (words.some((word) => word.glob) || text.startsWith("-")) giveUp();
    if (command.redirects.some((redirect) => redirect.kind !== "read"))
      return { says: `Write the text ${named(text)}.` };
    return { says: text === "" ? "Show an empty line." : `Show the text ${named(text)}.` };
  },
  grep: (words, command) => {
    const { rest } = readArguments(words, {
      letters: "rRinlLcvwEFHhoqs",
      names: ["-A=", "-B=", "-C=", "-m=", "--include=", "--exclude=", "--exclude-dir=", "--color="],
    });
    const [pattern, ...places] = rest;
    if (
      pattern === undefined ||
      (places.length === 0 && !command.piped && !/r/iu.test(words.map((w) => w.text).join("")))
    )
      giveUp();
    return {
      says: `Search for ${named(pattern!)} in ${places.length > 0 ? listed(places) : command.piped ? "the answer" : "the folder"}.`,
    };
  },
  rg: (words) => {
    const { rest } = readArguments(words, {
      letters: "inlcvwFNSu",
      names: [
        "--files",
        "--hidden",
        "--no-ignore",
        "-A=",
        "-B=",
        "-C=",
        "-g=",
        "--glob=",
        "-t=",
        "--type=",
        "-m=",
      ],
    });
    const [pattern, ...places] = rest;
    if (pattern === undefined) giveUp();
    return {
      says: `Search for ${named(pattern!)} in ${places.length > 0 ? listed(places) : "the folder"}.`,
    };
  },
  find: (words) => {
    const places: Array<string> = [];
    let index = 0;
    while (words[index] !== undefined && !words[index]!.text.startsWith("-"))
      places.push(words[index++]!.text);
    let deletes = false;
    let rules = false;
    const looksFor: Array<string> = [];
    for (; index < words.length; index += 1) {
      const option = words[index]!.text;
      if (/^-(?:i?name|i?path|type|maxdepth|mindepth|size|mtime|mmin)$/u.test(option)) {
        const value = words[(index += 1)]?.text;
        if (value === undefined) giveUp();
        if (/name|path/u.test(option)) looksFor.push(value!);
        else rules = true;
      } else if (option === "-delete") deletes = true;
      else if (/^-(?:not|empty|o|or)$/u.test(option)) rules = true;
      else if (option !== "-print") giveUp();
    }
    const where = places.length === 0 ? "the folder" : listed(places);
    // "Every file with this name" would be wrong once other rules pick the files.
    if (deletes && rules) giveUp();
    if (rules) return { says: `Look for files in ${where}.` };
    if (deletes) {
      return {
        says: `Delete every file${looksFor.length > 0 ? ` with a name like ${listed(looksFor)}` : ""} in ${where} and the folders inside it.`,
        risks: ["deletes"],
      };
    }
    return {
      says: `Look for files${looksFor.length > 0 ? ` with a name like ${listed(looksFor)}` : ""} in ${where}.`,
    };
  },
  sed: (words) => {
    // Only `sed -n '1,80p' file`, which prints some lines. Other sed scripts can write files.
    const [quiet, script, path] = words;
    const lines = /^(\d+)(?:,(\d+))?p$/u.exec(script?.text ?? "");
    if (words.length !== 3 || quiet?.text !== "-n" || lines === null || path!.text.startsWith("-"))
      return giveUp();
    return {
      says: `Read ${lines[2] ? `lines ${lines[1]} to ${lines[2]}` : `line ${lines[1]}`} of ${named(path!.text)}.`,
    };
  },
  mkdir: (words) => {
    const { rest } = readArguments(words, { letters: "pv" });
    if (rest.length === 0) giveUp();
    return { says: `Make the folder ${listed(rest)}.` };
  },
  touch: (words) => {
    const { rest } = readArguments(words, {});
    if (rest.length === 0) giveUp();
    return { says: `Make the empty file ${listed(rest)}, or update its date.` };
  },
  cp: (words) => {
    const { rest } = readArguments(words, { letters: "rRpafnv" });
    if (rest.length < 2) giveUp();
    return {
      says: `Copy ${listed(rest.slice(0, -1))} to ${named(rest.at(-1)!)}.`,
      risks: ["overwrites"],
    };
  },
  mv: (words) => {
    const { rest } = readArguments(words, { letters: "fnv" });
    if (rest.length < 2) giveUp();
    return {
      says: `Move or rename ${listed(rest.slice(0, -1))} to ${named(rest.at(-1)!)}.`,
      risks: ["overwrites"],
    };
  },
  rm: (words) => {
    const { flags, rest } = readArguments(words, {
      letters: "rRfvd",
      names: ["--recursive", "--force"],
    });
    if (rest.length === 0) giveUp();
    const deep = flags.has("r") || flags.has("R") || flags.has("--recursive");
    return {
      says: `Delete ${listed(rest)}${deep ? " and everything inside" : ""}. It does not go to the Trash.${deletedNames(rest)}`,
      risks: ["deletes"],
    };
  },
  rmdir: (words) => {
    const { rest } = readArguments(words, { letters: "p" });
    if (rest.length === 0) giveUp();
    return { says: `Delete the empty folder ${listed(rest)}.`, risks: ["deletes"] };
  },
  chmod: (words) => {
    const { flags, rest } = readArguments(words, { letters: "Rv" });
    if (rest.length < 2) giveUp();
    return {
      says: `Change who may open, change or run ${listed(rest.slice(1))}${flags.has("R") ? " and everything inside" : ""}.`,
      risks: ["settings"],
    };
  },
  kill: (words) => {
    if (
      words.length === 0 ||
      !words.every((word) => /^(?:-(?:9|15|TERM|KILL|INT))$|^\d+$/u.test(word.text))
    )
      giveUp();
    return { says: "Stop a running program, given by its number.", risks: ["stops"] };
  },
  curl: (words) => {
    const { flags, values, rest } = readArguments(words, {
      letters: "sSLfIiO",
      names: [
        "--silent",
        "--show-error",
        "--location",
        "--fail",
        "--head",
        "-o=",
        "--output=",
        "-m=",
        "--max-time=",
      ],
    });
    const [address] = rest;
    if (rest.length !== 1 || !/^https?:\/\/[^\s@]+$/iu.test(address!)) giveUp();
    const file = values.get("-o") ?? values.get("--output");
    if (file !== undefined && file !== "/dev/null") {
      return {
        says: `Download ${named(address!)} and save it as ${named(file)}.`,
        risks: ["sends", "overwrites"],
      };
    }
    if (flags.has("O"))
      return { says: `Download ${named(address!)} and save it.`, risks: ["sends", "overwrites"] };
    return {
      says: `Open the web address ${named(address!)} and read the answer.`,
      risks: ["sends"],
    };
  },
  npm: installs("npm"),
  pnpm: installs("pnpm"),
  yarn: installs("Yarn"),
  bun: installs("Bun"),
  brew: installs("Homebrew"),
  pip: installs("pip"),
  pip3: installs("pip"),
  git: (words) => {
    const [action, ...rest] = words;
    const explain =
      action !== undefined && Object.hasOwn(GIT, action.text) ? GIT[action.text] : undefined;
    return explain === undefined
      ? giveUp()
      : explain(rest, { words: rest, redirects: [], piped: false });
  },
};

const SYSTEM_FOLDER = /^\/(?:usr\/(?:local\/)?bin|bin|opt\/homebrew\/bin)\//u;
const SHELL_NAME = /^(?:ba|z|da)?sh$/u;

function explainCommand(command: SimpleCommand, depth: number): ReadonlyArray<Meaning> {
  const [first, ...rest] = command.words;
  if (first === undefined || first.glob || first.text.includes("=")) return giveUp();
  const program = first.text.replace(SYSTEM_FOLDER, "");
  // Agents wrap a command as `bash -lc "…"`; what counts is the command inside.
  if (SHELL_NAME.test(program)) {
    const [option, inner] = rest;
    if (
      rest.length !== 2 ||
      !/^-l?c$/u.test(option!.text) ||
      command.piped ||
      command.redirects.length > 0 ||
      depth > 0
    )
      giveUp();
    return parse(inner!.text).flatMap((next) => explainCommand(next, depth + 1));
  }
  const explain = Object.hasOwn(PROGRAMS, program) ? PROGRAMS[program] : undefined;
  if (explain === undefined) return giveUp();
  const meaning = explain(rest, command);
  const files: Array<Meaning> = [];
  for (const { kind, target } of command.redirects) {
    if (kind === "read") giveUp();
    if (target === "/dev/null") continue;
    if (target.startsWith("/dev/")) giveUp();
    files.push(
      kind === "append"
        ? { says: `Add the result to the end of ${named(target)}.` }
        : {
            says: `Put the result in ${named(target)}, in place of what is there.`,
            risks: ["overwrites"],
          },
    );
  }
  return [meaning, ...files];
}

/**
 * Words that point at a risk wherever they stand, also inside quotes and in commands the parser
 * does not understand. A false alarm costs a look at the command; a miss costs much more.
 */
const RISK_WORDS: ReadonlyArray<readonly [RiskKind, RegExp]> = [
  [
    "deletes",
    /\b(?:rm|rmdir|unlink|shred|srm|truncate|mkfs\w*|diskutil|wipefs|fdisk|trash|deltree|del|erase|rimraf|remove-item)\b|\bdd\b.*\bof=|--?delete\b|\bdelete\b|\bdestroy\b|\bpurge\b|\bdrop\s+(?:table|database|schema|index|view|user)\b|\btruncate\s+table\b|\bgit\b.*\b(?:clean|reset|restore|rebase|filter-branch|filter-repo|gc|prune)\b|\bgit\b.*\bcheckout\b|\bgit\b.*\bstash\s+(?:drop|clear|pop)\b|\bgit\b.*\bpush\b.*(?:\s-f\b|--force|\s\+)|\bgit\b.*\bbranch\b.*\s-[dD]\b|\bgit\b.*\bworktree\s+remove\b|\bdocker\b.*\b(?:rm|rmi|prune|down)\b|\bflushall\b|\brmtree\b|\bunlinkSync\b|\brmSync\b/iu,
  ],
  [
    "publishes",
    /\bpublish\b|\bgit\b.*\bpush\b|\bgh\b.*\b(?:create|merge|comment|review|edit|close|release|upload|fork|sync|api|workflow|run)\b|\bdeploy\b|\brelease\b|\btweet\b|\bpost\b|\b(?:vercel|netlify|wrangler|flyctl|fly|heroku|surge|firebase|eas)\b|\bdocker\b.*\bpush\b|\btwine\b|\bgem\s+push\b/iu,
  ],
  [
    "spends",
    /\b(?:stripe|paypal|aws|gcloud|az|doctl|terraform|tofu|pulumi|kubectl|helm|vercel|netlify|wrangler|supabase|flyctl|fly|heroku|firebase|neonctl|planetscale|pscale|twilio|modal|runpodctl|vastai)\b|\b(?:purchase|checkout\/sessions|payment|charge|subscribe|invoice|billing|transfer)\b/iu,
  ],
  [
    "sends",
    /https?:\/\/|wss?:\/\/|ftp:\/\/|\b(?:curl|wget|httpie|http|https|ssh|scp|sftp|rsync|ftp|nc|ncat|netcat|telnet|socat|sendmail|mail|mailx|mutt|msmtp|ngrok|cloudflared|tailscale|rclone|aria2c|nslookup|dig|smtp|imap|slack|webhook|gh|glab)\b|\/dev\/(?:tcp|udp)\/|\burllib\b|\brequests\.\w+\(|\bfetch\(|\bsocket\b|\bsend(?:_?(?:mail|message|email))?\b|\bupload\b|\bgit\b.*\b(?:push|send-email)\b/iu,
  ],
  [
    "installs",
    /\b(?:install|npx|bunx|pnpx|uvx|pipx|dlx|brew|apt|apt-get|yum|dnf|port|softwareupdate|mas|installer|easy_install)\b|\b(?:npm|pnpm|yarn|bun)\b.*\b(?:i|add|ci|exec|create|init|update|up|upgrade)\b|\bgo\s+(?:get|install)\b|\bcargo\s+add\b|\.(?:pkg|dmg|deb|rpm)\b/iu,
  ],
  [
    "settings",
    /\b(?:chmod|chown|chgrp|chflags|xattr|defaults|launchctl|systemctl|crontab|networksetup|scutil|systemsetup|spctl|csrutil|tccutil|pmset|sysctl|nvram|dscl|security|visudo|pfctl|osascript|plutil|PlistBuddy|ln|export|alias|useradd|usermod|passwd|profiles|fdesetup)\b|\bgit\b.*\bconfig\b|\b(?:npm|pnpm|yarn|gh)\b.*\bconfig\b|\bset(?:x|env)\b/iu,
  ],
  ["admin", /\b(?:sudo|doas|su|pkexec|administrator privileges|root)\b/iu],
  [
    "secrets",
    /\b(?:keychain|find-generic-password|find-internet-password|dump-keychain|printenv|password|passwd|api[_-]?key|secret|token|private[_-]key|credential)s?\b|(?:^|[\s;|&])env(?:$|[\s;|&])/iu,
  ],
  [
    "overwrites",
    /(?:^|[^<>0-9&=-])>{1,2}(?!\s*(?:&|\/dev\/null))|\b(?:tee|mv|cp|install|ln|patch|rsync|dd|unzip|tar)\b|\bsed\b.*\s-i|\bperl\b.*\s-\w*i|--(?:write|fix|in-place|overwrite|output)\b/iu,
  ],
  [
    "stops",
    /\b(?:kill|pkill|killall|shutdown|reboot|halt|poweroff|logout)\b|\b(?:stop|restart|down)\b/iu,
  ],
  [
    "runs-code",
    /\|\s*(?:sudo\s+)?(?:\/\S*\/)?(?:ba|z|da|k|fi)?sh\b|\|\s*(?:sudo\s+)?(?:python[\d.]*|node|ruby|perl|php|osascript)\b|\b(?:eval|exec|source|xargs|base64|xxd|openssl)\b|\$\(|`|<\(|\\x[0-9a-f]{2}|\b(?:bash|sh|zsh|python[\d.]*|node|deno|bun|ruby|perl|php|osascript|npx|bunx|uvx)\b|(?:^|[\s;|&])\.{1,2}\//iu,
  ],
];

function riskWordsIn(text: string): Set<RiskKind> {
  // A backslash or an empty pair of quotes inside a word hides it from a word search, not from a shell.
  const plain = text.replace(/\\\r?\n/gu, " ").replace(/\\(?=[A-Za-z])|''|""/gu, "");
  // Tool names such as `mail__send_email` and `sendEmail` hold several words in one.
  const separate = plain.replace(/([a-z])([A-Z])/gu, "$1 $2").replaceAll("_", " ");
  const found = new Set<RiskKind>();
  for (const [kind, pattern] of RISK_WORDS) {
    if ([text, plain, separate].some((form) => pattern.test(form))) found.add(kind);
  }
  if (SECRET_PATH.test(text)) found.add("secrets");
  if (SETTINGS_PATH.test(text)) found.add("settings");
  return found;
}

const inOrder = (kinds: ReadonlySet<RiskKind>, sure: ReadonlySet<RiskKind>) =>
  RISK_ORDER.filter((kind) => kinds.has(kind)).map(
    (kind) => RISK_TEXT[kind][sure.has(kind) ? "sure" : "maybe"],
  );

const hasHiddenCharacters = (text: string) =>
  approvalTextParts(text).parts.some((part) => part.named === true);

const HIDDEN_CHARACTERS =
  "It holds characters a screen does not show, which can make it look like something else.";

const NOT_UNDERSTOOD =
  "This app cannot explain this one for certain. Read it, or ask the agent, before you approve.";

function explainShell(detail: string, network: string | null): RequestExplanation {
  const words = riskWordsIn(detail);
  if (network !== null) words.add("sends");
  const notUnderstood = (): RequestExplanation => ({
    steps: [NOT_UNDERSTOOD],
    risks: [
      ...(hasHiddenCharacters(detail) ? [HIDDEN_CHARACTERS] : []),
      ...inOrder(words, new Set()),
    ],
    understood: false,
    showRaw: true,
  });
  if (detail.length > MAX_COMMAND || hasHiddenCharacters(detail)) return notUnderstood();
  let meanings: ReadonlyArray<Meaning>;
  try {
    meanings = parse(detail).flatMap((command) => explainCommand(command, 0));
  } catch (error) {
    if (error === UNKNOWN) return notUnderstood();
    throw error;
  }
  if (meanings.length > MAX_STEPS) return notUnderstood();
  const sure = new Set(meanings.flatMap((meaning) => meaning.risks ?? []));
  if (network !== null) sure.add("sends");
  if (SECRET_PATH.test(detail)) sure.add("secrets");
  // An understood command that only reads a settings file changes nothing, so these two stay
  // words of caution unless the command writes.
  const writes =
    meanings.some((meaning) => (meaning.risks ?? []).length > 0) || /[^2&]>|>>/u.test(detail);
  const kinds = new Set(sure);
  if (writes && SETTINGS_PATH.test(detail)) kinds.add("settings");
  return {
    steps: [
      ...meanings.map((meaning) => meaning.says),
      ...(network === null ? [] : [`Use the internet to reach ${named(network)}.`]),
    ],
    risks: inOrder(kinds, sure),
    understood: true,
    showRaw: kinds.size > 0,
  };
}

/** Codex puts the folder and the site it asks for on their own lines below the command. */
function splitCodexContext(detail: string): {
  command: string;
  network: string | null;
  folder: string | undefined;
} {
  const lines = detail.split("\n");
  let network: string | null = null;
  const site = /^network \S+ (\S+)$/u.exec(lines.at(-1) ?? "");
  if (site && lines.length > 1) {
    network = site[1]!;
    lines.pop();
  }
  let folder: string | undefined;
  if (lines.length > 1 && /^cwd \//u.test(lines.at(-1)!)) folder = lines.pop()!.slice(4);
  return { command: lines.join("\n"), network, folder };
}

/**
 * What would be gone for good, or null for everyday work. The server says so for Claude; for the
 * other agents, which ask on their own, the command itself is read here.
 */
export function hardToUndo(
  approval: Pick<ThreadPendingApproval, "requestKind" | "detail" | "reason">,
): string | null {
  const said = readHardToUndo(approval.reason);
  if (said !== null || approval.requestKind !== "command" || !approval.detail) return said;
  const { command, folder } = splitCodexContext(approval.detail);
  return commandHardToUndo(command, { root: folder });
}

/** A file name such as `post.ts` says nothing about publishing, so only the place counts here. */
function fileRisksIn(detail: string, deletes: boolean): Set<RiskKind> {
  const kinds = new Set<RiskKind>();
  if (deletes) kinds.add("deletes");
  if (SECRET_PATH.test(detail)) kinds.add("secrets");
  if (SETTINGS_PATH.test(detail)) kinds.add("settings");
  return kinds;
}

/** The agent sent the change itself, so the card says which of making, changing or replacing it is. */
function explainFileChange(
  change: NonNullable<ThreadPendingApproval["fileChange"]>,
  detail: string,
): RequestExplanation {
  const name = named(change.path.split(/[\\/]/u).at(-1) ?? change.path);
  const texts = change.parts.flatMap((part) => [part.before, part.after]);
  const kinds = fileRisksIn(`${change.path}\n${detail}`, false);
  if (change.operation === "replace") kinds.add("overwrites");
  const says = {
    create: `Make a new file called ${name}.`,
    edit: `Change ${change.parts.length === 1 && !change.parts[0]!.everywhere ? "one part" : "some parts"} of the file ${name}.`,
    replace: `Replace everything in the file ${name}.`,
  }[change.operation];
  return {
    steps: [says],
    risks: [
      ...([change.path, detail, ...texts].some(hasHiddenCharacters) ? [HIDDEN_CHARACTERS] : []),
      ...inOrder(kinds, new Set<RiskKind>(["overwrites", "secrets"])),
    ],
    understood: false,
    showRaw: true,
  };
}

/** What the card says about an approval. It never needs the network. */
export function explainApproval(
  approval: Pick<
    ThreadPendingApproval,
    "requestKind" | "detail" | "appName" | "pushHooks" | "fileChange"
  >,
): RequestExplanation {
  const detail = approval.detail ?? "";
  const words = riskWordsIn(detail);
  const hidden = hasHiddenCharacters(detail) ? [HIDDEN_CHARACTERS] : [];
  const inView = (steps: ReadonlyArray<string>, extra: ReadonlyArray<string> = []) => ({
    steps,
    risks: [...hidden, ...extra, ...inOrder(words, new Set())],
    understood: false,
    showRaw: true,
  });

  if (approval.pushHooks) {
    return inView(
      ["Run small programs that came with this project, before it sends your work online."],
      [RISK_TEXT["runs-code"].sure],
    );
  }
  switch (approval.requestKind) {
    case "command": {
      if (detail.trim() === "") return inView(["Do something, but the agent did not say what."]);
      const { command, network } = splitCodexContext(detail);
      return explainShell(command, network);
    }
    case "file-change": {
      if (approval.fileChange) return explainFileChange(approval.fileChange, detail);
      // Some agents send only the file names, also when they move or delete them.
      const deletes = /^(?:delete|remove)\b/imu.test(detail);
      return {
        ...inView(["Change files. This can also mean making, moving or deleting them."]),
        risks: [
          ...hidden,
          ...inOrder(fileRisksIn(detail, deletes), new Set<RiskKind>(["deletes", "secrets"])),
        ],
      };
    }
    case "file-read": {
      const kinds = new Set<RiskKind>();
      if (SECRET_PATH.test(detail)) kinds.add("secrets");
      if (/https?:\/\//iu.test(detail)) kinds.add("sends");
      return {
        ...inView(["Read files or look something up."]),
        risks: [...hidden, ...inOrder(kinds, new Set<RiskKind>(["secrets"]))],
      };
    }
    default:
      return inView([
        approval.appName
          ? `Use the app or tool ${named(approval.appName)}.`
          : "Use an app, a tool or an extra permission.",
      ]);
  }
}
