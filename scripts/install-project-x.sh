#!/bin/bash
# Builds Project X from source on this Mac and installs it for this user only.
#
#   install-project-x.sh OWNER/REPOSITORY COMMIT   build that exact commit, install and open it
#   install-project-x.sh --check                   only say whether this Mac is ready
#   install-project-x.sh --uninstall               remove what this script installed
#
# Everything it downloads stays in ~/.project-x-build. It needs no admin password, does not touch
# the shell profile or any other app, and leaves every macOS security check on.
#
# It must run in the bash 3.2 that macOS ships.
set -euo pipefail

# Official checksums from nodejs.org and static.rust-lang.org. A download that differs is refused.
NODE_VERSION="26.14.0"
NODE_SHA_ARM64="1c65aaa7d4f1a86e3448f09c536ea45f6e23e2ef472390eee080e9a8deb9a1fe"
NODE_SHA_X64="beb83702da2b17cef03a9b714ece776ccdc4cc424c21d6403e4f5d12d9a74ce8"
RUSTUP_VERSION="1.29.4"
RUSTUP_SHA_ARM64="217d1f3386b158fa54c14e234bf59b060abfb955d511e2603e94ace0467796f8"
RUSTUP_SHA_X64="f97e49b1b02ec47930267463c8f1167971e1cef8b664ef98eabb891cdd420d40"
RUST_VERSION="1.100.1"

APP_NAME="Project X"
APP_ID="local.projectx.desktop"
MIN_MACOS="13.5"
NEED_GB=12

ROOT="$HOME/.project-x-build"
APPS="$HOME/Applications"
APP="$APPS/$APP_NAME.app"
MARKER="$ROOT/.made-by-install-project-x"
INSTALLED="$ROOT/installed-commit"
# The system's own tools only, so a Homebrew or nvm set-up cannot change the build.
SYSTEM_PATH="${PROJECT_X_SYSTEM_PATH:-/usr/bin:/bin:/usr/sbin:/sbin}"
PATH="$SYSTEM_PATH"
export PATH

LOG=""
CHILD=""

say() { printf '%s\n' "$*"; }

stop() {
  printf '\n%s\n' "$*" >&2
  exit 1
}

# Background work ignores Control-C, so the whole tree is stopped by hand, children first.
stop_tree() {
  local child
  for child in $(ps -axo pid=,ppid= | awk -v parent="$1" '$2 == parent { print $1 }'); do
    stop_tree "$child"
  done
  kill -TERM "$1" 2>/dev/null || true
}

on_exit() {
  local code=$?
  trap - EXIT INT TERM
  if [ -n "$CHILD" ]; then stop_tree "$CHILD"; fi
  if [ -d "$ROOT/lock" ] && [ "$(cat "$ROOT/lock/pid" 2>/dev/null || true)" = "$$" ]; then
    rm -rf "$ROOT/lock"
  fi
  exit "$code"
}

# version_at_least HAVE WANT, for versions such as 26.1 or 13.5.2.
version_at_least() {
  local have_major have_minor want_major want_minor
  have_major=${1%%.*}
  have_minor=0
  case "$1" in *.*) have_minor=${1#*.} have_minor=${have_minor%%.*} ;; esac
  want_major=${2%%.*}
  want_minor=${2#*.}
  want_minor=${want_minor%%.*}
  [ "$have_major" -gt "$want_major" ] ||
    { [ "$have_major" -eq "$want_major" ] && [ "$have_minor" -ge "$want_minor" ]; }
}

check_mac() {
  local version free_kb free_gb
  [ "$(uname -s)" = "Darwin" ] || stop "This only works on a Mac."
  [ "$(id -u)" != "0" ] || stop "Run this as yourself, without sudo."

  version=$(sw_vers -productVersion)
  version_at_least "$version" "$MIN_MACOS" ||
    stop "This Mac has macOS $version. $APP_NAME needs macOS $MIN_MACOS or newer. Update macOS in System Settings > General > Software Update, then paste the command again."

  # A Terminal running under Rosetta says Intel on an Apple chip.
  if [ "$(uname -m)" = "arm64" ] || [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = "1" ]; then
    ARCH="arm64" RUST_ARCH="aarch64" CHIP="Apple chip"
    NODE_SHA=$NODE_SHA_ARM64 RUSTUP_SHA=$RUSTUP_SHA_ARM64
  else
    ARCH="x64" RUST_ARCH="x86_64" CHIP="Intel chip"
    NODE_SHA=$NODE_SHA_X64 RUSTUP_SHA=$RUSTUP_SHA_X64
  fi

  # Asked before git runs: without these tools, macOS answers "git" with a pop-up.
  if ! xcode-select -p >/dev/null 2>&1 || ! xcrun --find clang >/dev/null 2>&1 ||
    ! xcrun --find python3 >/dev/null 2>&1; then
    stop "This Mac is missing Apple's free developer tools, which $APP_NAME needs to be built.
Paste this, press Return, and click Install in the window that opens:

  xcode-select --install

When it says it is done, paste the $APP_NAME command again."
  fi
  git --version >/dev/null 2>&1 ||
    stop "Git does not run on this Mac. If you see a message about the Xcode license, open Xcode once and accept it, then paste the command again."

  free_kb=$(df -Pk "$HOME" | awk 'NR == 2 { print $4 }')
  free_gb=$((free_kb / 1024 / 1024))
  [ "$free_gb" -ge "$NEED_GB" ] ||
    stop "This Mac has $free_gb GB free. Building $APP_NAME needs $NEED_GB GB while it works. Free some space, then paste the command again."

  say "This Mac is ready: $CHIP, macOS $version, $free_gb GB free, Apple's developer tools found."
}

app_id_of() {
  /usr/libexec/PlistBuddy -c "Print :CFBundleIdentifier" "$1/Contents/Info.plist" 2>/dev/null ||
    plutil -extract CFBundleIdentifier raw "$1/Contents/Info.plist" 2>/dev/null || true
}

app_is_ours() { [ "$(app_id_of "$APP")" = "$APP_ID" ]; }

app_is_running() {
  ps -axo command= | awk -v app="$APP/Contents/MacOS/" 'index($0, app) == 1 { found = 1 } END { exit !found }'
}

claim_root() {
  if [ -e "$ROOT" ] && [ ! -f "$MARKER" ] && [ -n "$(ls -A "$ROOT")" ]; then
    stop "The folder $ROOT exists, but this script did not make it. Nothing was changed. Move that folder away, then paste the command again."
  fi
  mkdir -p "$ROOT/logs" "$ROOT/tmp" "$ROOT/home" "$ROOT/tools"
  [ -f "$MARKER" ] || say "This folder holds the tools that build $APP_NAME. The installer made it." >"$MARKER"

  if ! mkdir "$ROOT/lock" 2>/dev/null; then
    local owner
    owner=$(cat "$ROOT/lock/pid" 2>/dev/null || true)
    if [ -n "$owner" ] && kill -0 "$owner" 2>/dev/null; then
      stop "The $APP_NAME installer is already running in another window. Wait for it to finish."
    fi
    rm -rf "$ROOT/lock"
    mkdir "$ROOT/lock"
  fi
  printf '%s\n' "$$" >"$ROOT/lock/pid"
  LOG="$ROOT/logs/install-$(date +%Y%m%d-%H%M%S).log"
  : >"$LOG"
}

# step "What it does" COMMAND...: runs quietly, shows it is alive, and explains a failure.
step() {
  local title=$1 started now shown=0 code=0
  shift
  say "$title"
  printf '\n== %s\n' "$title" >>"$LOG"
  started=$(date +%s)
  "$@" >>"$LOG" 2>&1 </dev/null &
  CHILD=$!
  while kill -0 "$CHILD" 2>/dev/null; do
    sleep 0.2
    now=$(date +%s)
    if [ $((now - started)) -ge $((shown + 60)) ]; then
      shown=$((shown + 60))
      say "  still working ($((shown / 60)) min)"
    fi
  done
  wait "$CHILD" || code=$?
  CHILD=""
  if [ "$code" -ne 0 ]; then
    printf '\nThe last lines of the log:\n' >&2
    tail -n 15 "$LOG" >&2
    stop "This step did not work: ${title#Step ? of ?: }
Nothing you had before was changed. Paste the same command to try again, it is safe.
If it fails again, send this file to Claude: $LOG"
  fi
}

checksum_of() { shasum -a 256 "$1" | awk '{ print $1 }'; }

# download URL SHA256 FILE
download() {
  local part="$3.part"
  rm -f "$part"
  curl --fail --silent --show-error --location --proto '=https' --retry 3 \
    --connect-timeout 30 --output "$part" "$1" ||
    { say "Could not download $1. Check the internet connection."; return 1; }
  if [ "$(checksum_of "$part")" != "$2" ]; then
    rm -f "$part"
    say "The download from $1 is not the file it should be, so it was thrown away."
    return 1
  fi
  mv "$part" "$3"
}

node_home() { printf '%s' "$ROOT/tools/node-v$NODE_VERSION-$ARCH"; }

get_node() {
  local home archive
  home=$(node_home)
  [ ! -x "$home/bin/node" ] || return 0
  archive="node-v$NODE_VERSION-darwin-$ARCH"
  download "https://nodejs.org/dist/v$NODE_VERSION/$archive.tar.gz" "$NODE_SHA" "$ROOT/tmp/node.tar.gz" || return 1
  rm -rf "$ROOT/tmp/node" && mkdir "$ROOT/tmp/node"
  tar -xzf "$ROOT/tmp/node.tar.gz" -C "$ROOT/tmp/node" --strip-components 1 || return 1
  rm -rf "$home" "$ROOT/tmp/node.tar.gz"
  mv "$ROOT/tmp/node" "$home"
}

get_rust() {
  [ ! -x "$ROOT/tools/cargo/bin/cargo" ] || [ "$(cat "$ROOT/tools/rust-version" 2>/dev/null)" != "$RUST_VERSION" ] || return 0
  download "https://static.rust-lang.org/rustup/archive/$RUSTUP_VERSION/$RUST_ARCH-apple-darwin/rustup-init" \
    "$RUSTUP_SHA" "$ROOT/tmp/rustup-init" || return 1
  chmod +x "$ROOT/tmp/rustup-init"
  # --no-modify-path keeps it out of the shell profile.
  in_build_shell "$ROOT/tmp/rustup-init" -y --no-modify-path --profile minimal \
    --default-host "$RUST_ARCH-apple-darwin" --default-toolchain "$RUST_VERSION" || return 1
  rm -f "$ROOT/tmp/rustup-init"
  printf '%s\n' "$RUST_VERSION" >"$ROOT/tools/rust-version"
}

# Runs a tool with a home folder, caches and temp files of its own, and none of this shell's settings.
in_build_shell() {
  local name
  local -a settings
  settings=(
    "HOME=$ROOT/home"
    "TMPDIR=$ROOT/tmp"
    "CARGO_HOME=$ROOT/tools/cargo"
    "RUSTUP_HOME=$ROOT/tools/rustup"
    "PATH=$(node_home)/bin:$ROOT/tools/pnpm/node_modules/.bin:$ROOT/tools/cargo/bin:$ROOT/source/node_modules/.bin:$SYSTEM_PATH"
    "USER=$(id -un)"
    "LANG=en_US.UTF-8"
    "DO_NOT_TRACK=1"
    "GIT_CONFIG_GLOBAL=/dev/null"
    "GIT_TERMINAL_PROMPT=0"
    "CSC_IDENTITY_AUTO_DISCOVERY=false"
    # Less memory and a smaller app. These files only help people who debug it.
    "T3CODE_WEB_SOURCEMAP=0"
  )
  for name in HTTPS_PROXY https_proxy NO_PROXY no_proxy NODE_EXTRA_CA_CERTS SSL_CERT_FILE; do
    if [ -n "${!name:-}" ]; then settings[${#settings[@]}]="$name=${!name}"; fi
  done
  env -i "${settings[@]}" "$@"
}

get_source() {
  local source="$ROOT/source"
  if [ "$(cat "$ROOT/source-commit" 2>/dev/null)" = "$COMMIT" ] && [ -d "$source/.git" ]; then return 0; fi
  rm -f "$ROOT/source-commit"
  rm -rf "$source"
  in_build_shell git init --quiet "$source" || return 1
  in_build_shell git -C "$source" remote add origin "$REPOSITORY_URL" || return 1
  # .repos is reference material for the people who write the app; the build never reads it.
  in_build_shell git -C "$source" sparse-checkout set --no-cone '/*' '!/.repos/' || return 1
  in_build_shell git -C "$source" fetch --quiet --depth 1 origin "$COMMIT" || return 1
  in_build_shell git -C "$source" checkout --quiet --detach "$COMMIT" || return 1
  printf '%s\n' "$COMMIT" >"$ROOT/source-commit"
}

# The versions pinned above must be the ones the downloaded code asks for.
get_packages() {
  local source="$ROOT/source" wanted pnpm
  wanted=$(in_build_shell node -p 'require(process.argv[1]).engines.node' "$source/package.json") || return 1
  if [ "$wanted" != "$NODE_VERSION" ]; then
    say "This code needs Node $wanted, but this installer brings Node $NODE_VERSION. Use the installer from the same commit."
    return 1
  fi
  pnpm=$(in_build_shell node -p 'require(process.argv[1]).packageManager.split("+")[0]' "$source/package.json") || return 1
  if [ "$(cat "$ROOT/tools/pnpm/version" 2>/dev/null)" != "$pnpm" ]; then
    rm -rf "$ROOT/tools/pnpm"
    mkdir -p "$ROOT/tools/pnpm"
    in_build_shell npm install --prefix "$ROOT/tools/pnpm" --no-audit --no-fund "$pnpm" || return 1
    printf '%s\n' "$pnpm" >"$ROOT/tools/pnpm/version"
  fi
  (
    cd "$source" &&
      in_build_shell pnpm install --frozen-lockfile \
        --filter @t3tools/monorepo --filter '@t3tools/scripts...' --filter '@t3tools/desktop...' \
        --filter 't3...' --filter '@t3tools/web...'
  )
}

build_app() {
  local source="$ROOT/source" base
  base=$(in_build_shell node -p 'require(process.argv[1]).version.split("-")[0]' "$source/apps/server/package.json") || return 1
  rm -rf "$ROOT/out"
  (
    cd "$source" &&
      in_build_shell node scripts/build-desktop-artifact.ts --platform mac --target dir --arch "$ARCH" \
        --build-version "$base-projectx.1" --output-dir "$ROOT/out" --verbose
  ) || return 1
  built_app >/dev/null || { say "The build finished without an app."; return 1; }
}

built_app() {
  local found
  for found in "$ROOT/out"/mac*/"$APP_NAME.app"; do
    if [ -d "$found" ]; then printf '%s' "$found" && return 0; fi
  done
  return 1
}

# Apple chips only run signed code. An app built on this Mac gets this Mac's own local signature
# ("ad hoc"), which macOS accepts here and nowhere else. No macOS check is turned off.
sign_app() {
  local app
  app=$(built_app)
  if codesign --verify --deep --strict "$app"; then return 0; fi
  codesign --force --deep --sign - "$app" && codesign --verify --deep --strict "$app"
}

put_app_in_place() {
  local app next="$APPS/.$APP_NAME.installing" old="$ROOT/tmp/previous.app"
  app=$(built_app)
  mkdir -p "$APPS"
  rm -rf "$next" "$old"
  cp -Rp "$app" "$next" || { rm -rf "$next"; return 1; }
  if [ -e "$APP" ]; then mv "$APP" "$old" || return 1; fi
  if ! mv "$next" "$APP"; then
    [ ! -e "$old" ] || mv "$old" "$APP"
    return 1
  fi
  printf '%s\n' "$COMMIT" >"$INSTALLED"
  rm -rf "$old"
}

# Keeps the small tools for the next update and gives the rest of the space back.
tidy() {
  rm -rf "$ROOT/out" "$ROOT/source" "$ROOT/source-commit" "$ROOT/built-commit" \
    "${ROOT:?}/tmp" "${ROOT:?}/home"
  mkdir -p "$ROOT/tmp" "$ROOT/home"
}

open_app() {
  open "$APP" || stop "$APP_NAME is installed in $APPS, but macOS did not open it. Double-click it there."
}

install_app() {
  check_mac
  if [ -e "$APP" ] && ! app_is_ours; then
    stop "There is already a different app called $APP_NAME in $APPS. Nothing was changed. Rename or move it, then paste the command again."
  fi
  claim_root
  trap on_exit EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  if [ -e "$APP" ] && [ "$(cat "$INSTALLED" 2>/dev/null)" = "$COMMIT" ]; then
    say "This version of $APP_NAME is already installed. Opening it."
    open_app
    return 0
  fi

  # Keeps the Mac awake until this script ends; it changes no setting.
  if command -v caffeinate >/dev/null 2>&1; then caffeinate -i -w $$ & fi

  if [ "$(cat "$ROOT/built-commit" 2>/dev/null)" != "$COMMIT" ] || ! built_app >/dev/null; then
    say "Building $APP_NAME on this Mac. This takes a while, and you can use the Mac meanwhile."
    rm -f "$ROOT/built-commit"
    step "Step 1 of 6: Getting Node, the engine the app is built with" get_node
    step "Step 2 of 6: Getting Rust, for one small helper program" get_rust
    step "Step 3 of 6: Getting the code" get_source
    step "Step 4 of 6: Getting the parts the app is made of" get_packages
    step "Step 5 of 6: Building the app (the long one)" build_app
    printf '%s\n' "$COMMIT" >"$ROOT/built-commit"
  fi

  if app_is_running; then
    stop "The new version is built. $APP_NAME is open now, so quit it (Command-Q) and paste the same command again. The rest takes a few seconds."
  fi
  step "Step 6 of 6: Putting the app in your Applications folder" sign_and_place
  tidy
  say ""
  say "$APP_NAME is installed in $APPS. Opening it."
  open_app
}

sign_and_place() { sign_app && put_app_in_place; }

ask() {
  local answer=""
  printf '%s ' "$1"
  # The script itself may arrive on standard input, so the answer comes from the keyboard.
  if { : </dev/tty; } 2>/dev/null; then
    read -r answer </dev/tty || true
  else
    printf '(nobody to ask, so no)'
  fi
  printf '\n'
  [ "$answer" = "yes" ]
}

uninstall_app() {
  local found="" path
  [ "$(uname -s)" = "Darwin" ] || stop "This only works on a Mac."
  if app_is_running; then stop "$APP_NAME is open. Quit it (Command-Q), then run this again."; fi

  if [ -e "$APP" ]; then
    if app_is_ours; then
      rm -rf "$APP"
      say "Removed the app."
    else
      say "Left $APP alone: it is a different app."
    fi
  else
    say "The app is not in $APPS."
  fi
  if [ -f "$MARKER" ]; then
    rm -rf "$ROOT"
    say "Removed the tools it was built with."
  elif [ -e "$ROOT" ]; then
    say "Left $ROOT alone: this script did not make it."
  fi

  for path in \
    "$HOME/.project-x" \
    "$HOME/Library/Application Support/$APP_NAME" \
    "$HOME/Library/Caches/$APP_ID" \
    "$HOME/Library/HTTPStorages/$APP_ID" \
    "$HOME/Library/Preferences/$APP_ID.plist" \
    "$HOME/Library/Saved Application State/$APP_ID.savedState"; do
    if [ -e "$path" ]; then found="$found
  $path"; fi
  done
  if [ -z "$found" ]; then return 0; fi
  say ""
  say "Your $APP_NAME chats, settings and any work copies of your projects are still here:$found"
  if ask "Delete them for good? This cannot be undone. Type yes to delete, or press Return to keep them:"; then
    printf '%s\n' "$found" | while IFS= read -r path; do
      path=${path#  }
      [ -z "$path" ] || rm -rf "$path"
    done
    say "Deleted your $APP_NAME data."
  else
    say "Kept your data."
  fi
}

usage() {
  say "Use it like this:
  install-project-x.sh OWNER/REPOSITORY COMMIT
  install-project-x.sh --check
  install-project-x.sh --uninstall"
}

main() {
  case "${1:-}" in
    --check) check_mac ;;
    --uninstall) uninstall_app ;;
    --help | -h | "") usage ;;
    *)
      REPOSITORY=$1
      COMMIT=${2:-}
      [[ $REPOSITORY =~ ^[A-Za-z0-9_-]+/[A-Za-z0-9._-]+$ ]] ||
        stop "The first word after the script must be OWNER/REPOSITORY."
      [[ $COMMIT =~ ^[0-9a-f]{40}$ ]] ||
        stop "The second word after the script must be the full 40-character commit."
      REPOSITORY_URL="https://github.com/$REPOSITORY.git"
      install_app
      ;;
  esac
}

# Last line on purpose: a download that was cut off runs nothing.
main "$@"
