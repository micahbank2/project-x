# Overnight build

Working name: Project X. An unofficial copy, based on Up.computer and T3 Code.
Branch: `my-upcomputer`, started from `try-upcomputer` at a764b9e40d.

- [x] 1. A Mac build of its own: own name, own app ID, own data folder, own port, no update feed
- [x] 2. Usage reporting off by default, with proof
- [x] 3. One install command for the Mac, plus an uninstall option
- [x] 4. The app checked in a real browser: Home, approvals, questions, Spaces, light and dark, 390 pixels wide
- [x] 5. Plain words on the approval cards
- [x] 6. A bot's question reaches Home
- [x] 7. An update rehearsed, except for fetching the newest code (see below)
- [x] 8. A set-up script for an always-on Linux computer, with memory numbers

## Install, update and remove

Put the repository and the commit in place of the capital words.

```sh
curl -fsSL https://raw.githubusercontent.com/OWNER/project-x/COMMIT/scripts/install-project-x.sh | bash -s -- OWNER/project-x COMMIT
```

- The same command again only opens the app. A newer commit updates it and keeps the data.
- To remove it, use the same address with `| bash -s -- --uninstall`. It asks before it deletes any data.
- The app is in `~/Applications`, the data in `~/.project-x`, the build tools in `~/.project-x-build`.

## What only a Mac can prove

- The finished app opens, macOS accepts its local signature, and the terminal part and the small Rust helper
  get built. On Linux, the real build script made the whole Mac app folder, with stand-ins for these parts.
- The first sign-in to Claude, with a real account.

## What was found

- **Nothing went to Up.computer or T3 accounts.** The server and the packaged app ran on a fake internet that
  logged every address they asked for, through chats, approvals, bots and Settings. The app does download one public
  file from GitHub, kept by the makers of the first original: the list of AI models. It sends nothing about the user.
- **A bot's question reaches Home** when the bot uses its question tool. After a restart it used to
  disappear; that is fixed. A question a bot only writes as plain text in its chat does not make a card.
- **New chats start with full access**, as in the original, so an AI acts without asking and Home has nothing to approve.
  Settings > Threads > Permissions changes that. It was left as it is, because it is the owner's choice.
- **The newest code of the original was not fetched.** The session was only allowed to read this
  repository. The rehearsal used 5 days of the original's real changes instead. See `docs/project-x-updates.md`.
- One test fails here with and without these changes: `DesktopCliShim.test.ts`, "tears down the whole mounter session
  on exit". It concerns Linux app images only.

## Choices made

- The first Mac port is 47730 and the server port 47830. The original starts at 3773.
- Hidden, because they belong to the original's makers: the feedback form, the request for a GitHub star, the phone app
  offers, the usage data notice, and the `up` command.
- Their remote access service is not set up in this copy.
- On Home, a risky request, or one that cannot be explained for certain, has no "Always allow" button. The chat still does.
- Apple's own dictation is left out when the Mac's developer tools are older than version 26.
- The icon is a plain ring on a grey tile, drawn by `scripts/project-x-icons.py`.
- The list of the original's files that were changed, with the reasons, is in `docs/project-x-updates.md`.
