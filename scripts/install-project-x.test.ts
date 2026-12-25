// oxlint-disable effecttsgo/node-builtin-import -- runs a shell script against stand-ins for the Mac's own commands
/**
 * The Mac-only commands (sw_vers, xcode-select, codesign, open and so on) and the downloads are
 * stand-ins, so this proves the script's decisions, not that a Mac builds or opens the app.
 * Set PROJECT_X_TEST_BASH to run it in the bash 3.2 that macOS ships.
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import * as HostProcess from "@t3tools/shared/HostProcess";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

const SCRIPT = NodeURL.fileURLToPath(new URL("install-project-x.sh", import.meta.url));
const BASH = process.env.PROJECT_X_TEST_BASH ?? "/bin/bash";
const COMMIT = "a".repeat(40);
const NEXT_COMMIT = "b".repeat(40);
const APP = "Applications/Project X.app";

let sandbox: string;
let home: string;
let bin: string;
let state: string;

const at = (...parts: string[]) => NodePath.join(home, ...parts);
const exists = (path: string) => NodeFS.existsSync(at(path));
const set = (name: string, value = "1") => NodeFS.writeFileSync(NodePath.join(state, name), value);
const calls = () =>
  NodeFS.existsSync(NodePath.join(state, "calls"))
    ? NodeFS.readFileSync(NodePath.join(state, "calls"), "utf8")
    : "";

function put(path: string, text: string, mode = 0o644) {
  NodeFS.mkdirSync(NodePath.dirname(path), { recursive: true });
  NodeFS.writeFileSync(path, text, { mode });
}

/** A stand-in command. `$S` is the state folder; every call is recorded. */
function standIn(name: string, body: string) {
  put(
    NodePath.join(bin, name),
    `#!/bin/bash\nS='${state}'\necho "${name} $*" >>"$S/calls"\nhas() { [ -e "$S/$1" ]; }\nvalue() { cat "$S/$1" 2>/dev/null || printf '%s' "$2"; }\n${body}\n`,
    0o755,
  );
}

function run(args: ReadonlyArray<string>, options: { readonly tty?: string } = {}) {
  const env = {
    HOME: home,
    PATH: "/usr/bin:/bin",
    PROJECT_X_SYSTEM_PATH: `${bin}:/usr/bin:/bin`,
    // Must not reach the build.
    GITHUB_TOKEN: "secret-value",
    T3CODE_HOME: at(".upcomputer"),
    NODE_OPTIONS: "--no-such-option",
  };
  // Like `curl ... | bash -s -- ARGS`: the script itself arrives on standard input.
  const piped = `cat '${SCRIPT}' | '${BASH}' -s -- ${args.join(" ")}`;
  const result =
    options.tty === undefined
      ? NodeChildProcess.spawnSync("setsid", ["-w", "/bin/bash", "-c", piped], {
          env,
          encoding: "utf8",
        })
      : NodeChildProcess.spawnSync("script", ["-qec", `/bin/bash -c "${piped}"`, "/dev/null"], {
          env,
          encoding: "utf8",
          input: options.tty,
        });
  return { code: result.status, text: `${result.stdout}${result.stderr}` };
}

const install = (commit = COMMIT) => run(["owner/project-x", commit]);

function snapshot(root: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of NodeFS.readdirSync(root, { recursive: true, encoding: "utf8" })) {
    const path = NodePath.join(root, entry);
    if (NodeFS.lstatSync(path).isFile()) files[entry] = NodeFS.readFileSync(path, "utf8");
  }
  return files;
}

beforeEach(() => {
  sandbox = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "install-project-x-"));
  // The space is on purpose: a Mac home folder can hold one.
  home = NodePath.join(sandbox, "the home");
  bin = NodePath.join(sandbox, "bin");
  state = NodePath.join(sandbox, "state");
  for (const folder of [home, bin, state]) NodeFS.mkdirSync(folder);

  standIn("uname", `case "$1" in -m) value machine arm64 ;; *) value system Darwin ;; esac`);
  standIn("sw_vers", `value macos 26.1`);
  standIn("sysctl", `value translated 0`);
  standIn("xcode-select", `has no-tools && exit 2; echo /Library/Developer/CommandLineTools`);
  standIn("xcrun", `echo /usr/bin/clang`);
  standIn(
    "df",
    `echo "Filesystem 1024-blocks Used Available"; echo "/dev/disk 1 1 $(value free 90000000)"`,
  );
  standIn("caffeinate", ``);
  standIn("sudo", `exit 1`);
  standIn("open", `has cannot-open && exit 1; exit 0`);
  standIn("id", `case "$1" in -u) value uid 501 ;; *) echo someone ;; esac`);
  standIn(
    "ps",
    `/usr/bin/ps "$@"; has running && echo "${at(APP)}/Contents/MacOS/Project X"; exit 0`,
  );
  standIn("plutil", `for last; do :; done; sed -n 's/^id=//p' "$last"`);
  standIn(
    "codesign",
    `for last; do :; done
case "$1" in
  --verify) [ -e "$last/signed" ] ;;
  --force) touch "$last/signed" ;;
esac`,
  );
  // The pinned checksums are read out of the script, so a changed pin still has to match its file.
  standIn(
    "shasum",
    `for last; do :; done
has bad-checksum && { echo "0000 $last"; exit; }
key=NODE_SHA; case "$last" in *rustup*) key=RUSTUP_SHA ;; esac
arch=ARM64; [ "$(value machine arm64)" = x86_64 ] && [ "$(value translated 0)" = 0 ] && arch=X64
echo "$(sed -n "s/^$key"_"$arch=\\"\\(.*\\)\\"$/\\1/p" '${SCRIPT}') $last"`,
  );
  const buildStandIn = `#!/bin/bash
S='${state}'
echo "node $*" >>"$S/calls"
case "$1" in
  -p) exec '${process.execPath}' "$@" ;;
esac
env >"$S/build-env"
echo "secret-looking noise from the build"
if [ -e "$S/slow-build" ]; then sleep 60 & echo $! >"$S/slow-pid"; wait; fi
if [ -e "$S/broken-build" ]; then echo "the build broke here"; exit 1; fi
while [ $# -gt 0 ]; do case "$1" in --output-dir) out=$2 ;; esac; shift; done
app="$out/mac-arm64/Project X.app"
mkdir -p "$app/Contents/MacOS"
echo "id=local.projectx.desktop" >"$app/Contents/Info.plist"
cat "$S/built" >"$app/Contents/MacOS/Project X"
`;
  put(NodePath.join(state, "node/x/bin/node"), buildStandIn, 0o755);
  put(
    NodePath.join(state, "node/x/bin/npm"),
    `#!/bin/bash
echo "npm $*" >>'${state}/calls'
mkdir -p "$3/node_modules/.bin"
printf '#!/bin/bash\\necho "pnpm $*" >>${state}/calls\\n' >"$3/node_modules/.bin/pnpm"
chmod +x "$3/node_modules/.bin/pnpm"
`,
    0o755,
  );
  standIn(
    "curl",
    `has offline && { echo "curl: (6) no internet" >&2; exit 6; }
while [ $# -gt 0 ]; do case "$1" in --output) out=$2 ;; esac; url=$1; shift; done
case "$url" in
  *nodejs.org*) tar -czf "$out" -C "$S/node" x ;;
  *rust-lang.org*) printf '#!/bin/bash\\necho "rustup $*" >>%q/calls\\nmkdir -p "$CARGO_HOME/bin"; touch "$CARGO_HOME/bin/cargo"; chmod +x "$CARGO_HOME/bin/cargo"\\n' "$S" >"$out" ;;
esac`,
  );
  standIn(
    "git",
    `case "$*" in
  "init "*) mkdir -p "$3/.git" ;;
  *" checkout "*)
    echo "$6" >"$S/built"
    mkdir -p "$2/apps/server"
    echo '{"engines":{"node":"'"$(value wanted-node 26.14.0)"'"},"packageManager":"pnpm@12.26.0"}' >"$2/package.json"
    echo '{"version":"0.0.44"}' >"$2/apps/server/package.json" ;;
esac`,
  );

  // What a person may already have.
  for (const path of [
    ".zshrc",
    ".zprofile",
    ".gitconfig",
    ".upcomputer/userdata/statev2.sqlite",
    ".t3/userdata/statev2.sqlite",
    ".threebot/data",
    ".cargo/config.toml",
    "orca/data",
    "Applications/Up.computer (Alpha).app/Contents/Info.plist",
    "Applications/T3 Code.app/Contents/Info.plist",
    "Library/Application Support/Up.computer/Local State",
  ]) {
    put(at(path), `original ${path}`);
  }
});

afterEach(() => {
  NodeFS.rmSync(sandbox, { recursive: true, force: true });
});

/** The same files as before, apart from Project X's own. */
function expectOthersUntouched(before: Record<string, string>) {
  const others = Object.fromEntries(
    Object.entries(snapshot(home)).filter(
      ([path]) => !path.startsWith(".project-x") && !path.startsWith(APP),
    ),
  );
  expect(others).toEqual(before);
  expect(calls()).not.toMatch(/^sudo/m);
}

describe.skipIf(HostProcess.Platform.defaultValue() !== "linux")("install-project-x.sh", () => {
  it("builds the exact commit, installs it, opens it and touches nothing else", () => {
    const before = snapshot(home);
    const { code, text } = install();
    expect(text).toContain("Project X is installed in");
    expect(code).toBe(0);
    expect(NodeFS.readFileSync(at(APP, "Contents/MacOS/Project X"), "utf8").trim()).toBe(COMMIT);
    expect(calls()).toContain("remote add origin https://github.com/owner/project-x.git");
    expect(calls()).toContain(`fetch --quiet --depth 1 origin ${COMMIT}`);
    expect(calls()).toMatch(
      /--platform mac --target dir --arch arm64 --build-version 0\.0\.44-projectx\.1/,
    );
    expect(calls()).toContain(`open ${at(APP)}`);
    expect(calls()).toMatch(/rustup .*--no-modify-path/);
    expectOthersUntouched(before);

    const env = NodeFS.readFileSync(NodePath.join(state, "build-env"), "utf8");
    expect(env).toContain(`HOME=${at(".project-x-build/home")}`);
    expect(env).not.toMatch(/secret-value|T3CODE_HOME|NODE_OPTIONS/);
  });

  it("only opens the app when the same command runs again", () => {
    install();
    NodeFS.rmSync(NodePath.join(state, "calls"));
    const { code, text } = install();
    expect(code).toBe(0);
    expect(text).toContain("already installed");
    expect(calls()).not.toMatch(/^(curl|git (init|-C)|node)/m);
    expect(calls()).toContain(`open ${at(APP)}`);
  });

  it("replaces the app with a newer commit and keeps the person's data", () => {
    install();
    put(at(".project-x/userdata/statev2.sqlite"), "chats");
    const { code } = install(NEXT_COMMIT);
    expect(code).toBe(0);
    expect(NodeFS.readFileSync(at(APP, "Contents/MacOS/Project X"), "utf8").trim()).toBe(
      NEXT_COMMIT,
    );
    expect(NodeFS.readFileSync(at(".project-x/userdata/statev2.sqlite"), "utf8")).toBe("chats");
  });

  it("never replaces an open app, and finishes without a second build once it is closed", () => {
    install();
    set("running");
    const open = install(NEXT_COMMIT);
    expect(open.code).toBe(1);
    expect(open.text).toContain("quit it (Command-Q)");
    expect(NodeFS.readFileSync(at(APP, "Contents/MacOS/Project X"), "utf8").trim()).toBe(COMMIT);

    NodeFS.rmSync(NodePath.join(state, "running"));
    NodeFS.rmSync(NodePath.join(state, "calls"));
    expect(install(NEXT_COMMIT).code).toBe(0);
    expect(calls()).not.toContain("build-desktop-artifact");
    expect(NodeFS.readFileSync(at(APP, "Contents/MacOS/Project X"), "utf8").trim()).toBe(
      NEXT_COMMIT,
    );
  });

  it.each([
    ["an old macOS", "macos", "13.4", "needs macOS 13.5 or newer"],
    ["a full disk", "free", "9000000", "has 8 GB free"],
    ["no developer tools", "no-tools", "1", "xcode-select --install"],
    ["a computer that is not a Mac", "system", "Linux", "only works on a Mac"],
    ["an administrator shell", "uid", "0", "without sudo"],
  ])("stops before it changes anything on %s", (_name, key, value, sentence) => {
    set(key, value);
    const before = snapshot(home);
    const { code, text } = install();
    expect(code).toBe(1);
    expect(text).toContain(sentence);
    expect(snapshot(home)).toEqual(before);
    expect(calls()).not.toMatch(/^(curl|git (init|-C))/m);
  });

  it.each([
    ["x86_64", "0", "darwin-x64", "--arch x64"],
    ["x86_64", "1", "darwin-arm64", "--arch arm64"],
  ])("on %s with translation %s it builds for %s", (machine, translated, node, arch) => {
    set("machine", machine);
    set("translated", translated);
    expect(install().code).toBe(0);
    expect(calls()).toContain(node);
    expect(calls()).toContain(arch);
  });

  it.each([
    ["a download that was changed", "bad-checksum", "not the file it should be"],
    ["no internet", "offline", "Check the internet connection"],
    ["a build that breaks", "broken-build", "the build broke here"],
  ])("keeps the old app after %s, and works when run again", (_name, key, sentence) => {
    install();
    // Tools from the first run would hide a bad download.
    NodeFS.rmSync(at(".project-x-build/tools"), { recursive: true });
    set(key);
    const failed = install(NEXT_COMMIT);
    expect(failed.code).toBe(1);
    expect(failed.text).toContain(sentence);
    expect(failed.text).toContain("Nothing you had before was changed");
    expect(NodeFS.readFileSync(at(APP, "Contents/MacOS/Project X"), "utf8").trim()).toBe(COMMIT);

    NodeFS.rmSync(NodePath.join(state, key));
    expect(install(NEXT_COMMIT).code).toBe(0);
  });

  it("refuses code that needs another Node than the one it brings", () => {
    set("wanted-node", "27.0.0");
    const { code, text } = install();
    expect(code).toBe(1);
    expect(text).toContain("needs Node 27.0.0");
  });

  it("leaves a different app or folder with its name alone", () => {
    put(at(APP, "Contents/Info.plist"), "id=com.example.other");
    const app = install();
    expect(app.code).toBe(1);
    expect(app.text).toContain("different app called Project X");
    expect(NodeFS.readFileSync(at(APP, "Contents/Info.plist"), "utf8")).toBe(
      "id=com.example.other",
    );

    NodeFS.rmSync(at(APP), { recursive: true });
    put(at(".project-x-build/something"), "theirs");
    const folder = install();
    expect(folder.code).toBe(1);
    expect(folder.text).toContain("this script did not make it");
    run(["--uninstall"]);
    expect(exists(".project-x-build/something")).toBe(true);
  });

  it("stops every program it started when it is stopped", async () => {
    set("slow-build");
    const child = NodeChildProcess.spawn(BASH, [SCRIPT, "owner/project-x", COMMIT], {
      env: { HOME: home, PROJECT_X_SYSTEM_PATH: `${bin}:/usr/bin:/bin` },
      stdio: "ignore",
    });
    const slowPid = NodePath.join(state, "slow-pid");
    await expect.poll(() => NodeFS.existsSync(slowPid), { timeout: 20_000 }).toBe(true);
    const pid = Number(NodeFS.readFileSync(slowPid, "utf8"));
    const closed = new Promise((resolve) => child.once("close", resolve));
    child.kill("SIGINT");
    await closed;
    const running = NodeChildProcess.spawnSync("ps", ["-o", "stat=", "-p", String(pid)], {
      encoding: "utf8",
    }).stdout.trim();
    expect(running === "" || running.startsWith("Z")).toBe(true);
    expect(exists(".project-x-build/lock")).toBe(false);
  });

  it("uninstalls only what it installed and keeps the data when nobody answers", () => {
    const before = snapshot(home);
    install();
    put(at(".project-x/userdata/statev2.sqlite"), "chats");
    const { code, text } = run(["--uninstall"]);
    expect(code).toBe(0);
    expect(text).toContain("Kept your data");
    expect(exists(APP)).toBe(false);
    expect(exists(".project-x-build")).toBe(false);
    expect(exists(".project-x/userdata/statev2.sqlite")).toBe(true);
    expectOthersUntouched(before);
  });

  it("deletes the data only after a typed yes", () => {
    install();
    const before = snapshot(at(".upcomputer"));
    put(at(".project-x/userdata/statev2.sqlite"), "chats");
    put(at("Library/Application Support/Project X/Preferences"), "{}");
    expect(run(["--uninstall"], { tty: "no\n" }).text).toContain("Kept your data");
    expect(exists(".project-x")).toBe(true);
    expect(run(["--uninstall"], { tty: "yes\n" }).text).toContain("Deleted your Project X data");
    expect(exists(".project-x")).toBe(false);
    expect(exists("Library/Application Support/Project X")).toBe(false);
    expect(exists("Library/Application Support/Up.computer/Local State")).toBe(true);
    expect(snapshot(at(".upcomputer"))).toEqual(before);
  });
});
