# Update Project X from the original

Project X is an unofficial copy, based on Up.computer and T3 Code. It never updates itself. This page
is for the person, or the agent, who brings the newest code of the original into the branch
`my-upcomputer`.

Do it every 1 to 2 weeks. The clashes grow with the gap.

## Steps

Run these in a copy of the repository, with the Node version from `package.json` and `vp` on the path.

1. Start clean, on a throwaway branch.

   ```sh
   git switch my-upcomputer
   git status --short          # must print nothing
   git switch -c try-update
   ```

2. Get the newest code of the original. The first line is needed once.

   ```sh
   git remote add upcomputer https://github.com/krl-gr/upcomputer.git
   git fetch --no-tags upcomputer main
   git merge --no-commit --no-ff upcomputer/main
   ```

3. Fix each clash. `git status` lists them. The table below says what to keep.

4. Check what a merge can change without a clash.

   ```sh
   grep -n -A25 "UPCOMPUTER_PRODUCT_FLAGS:" packages/shared/src/productFlags.ts
   git diff my-upcomputer -- LICENSE TRADEMARK.md package.json
   ```

   `cliCommand`, `usageDataNotice` and `mobileApp` must be `false`. If `package.json` asks for another
   Node version, put that version and its two checksums from
   `https://nodejs.org/dist/v<version>/SHASUMS256.txt` in `scripts/install-project-x.sh`.

5. Run the checks. All must pass.

   ```sh
   pnpm install --frozen-lockfile
   vp run check
   node scripts/check-branding.ts
   vp test run scripts/project-x.test.ts scripts/install-project-x.test.ts scripts/upcomputer-identity.test.ts
   (cd apps/server && vp test run src/telemetry src/userSurveys)
   (cd apps/web && vp test run src/glasshouse src/product src/components/onboarding)
   APP_VERSION=0.0.0-projectx.1 T3CODE_WEB_SOURCEMAP=0 vp run --filter @t3tools/web --filter t3 build
   ```

6. Open the app and approve one request on Home.

7. Only when everything passes, keep it.

   ```sh
   git commit
   git switch my-upcomputer
   git merge --ff-only try-update
   git push
   ```

   If something fails, `git merge --abort`, `git switch my-upcomputer` and
   `git branch -D try-update` put everything back.

8. On the Mac, run the install command with the new commit. The chats and settings stay.

## The rehearsal on 2026-12-25

The newest code of the original could not be fetched: that session was only allowed to read this
repository. The rehearsal used the original's real changes that were already here.

- The start was the original as it was on 2026-12-19, with the changes of Project X on top.
- The update was the original as it was on 2026-12-24: 679 changed files.
- One file clashed: `apps/web/src/product/productFlags.test.tsx`. Both sides had added lines to the
  same list. Keeping both was right.
- One thing changed back without a clash: the original had turned `mobileApp` on. The test in
  `scripts/project-x.test.ts` now fails when that happens.
- After those two fixes the result was the same code as `my-upcomputer`, whose checks are the ones above.

Not rehearsed: the network steps with `upcomputer`, and any change made after 2026-12-24.

## What to keep when files clash

A dry run against older versions, up to 4 weeks back, clashed in the files marked with a star.

| File                                                                                                              | Keep                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `packages/shared/src/productFlags.ts`, `productFlags.test.ts` \*, `apps/web/src/product/productFlags.test.tsx` \* | Theirs, then set the three flags to `false` and count the hidden ids again.                              |
| `scripts/lib/branding-exceptions.ts` \*                                                                           | Both sides.                                                                                              |
| `apps/server/src/telemetry/AnalyticsService.ts` \*                                                                | Theirs, then put each use of `hasOwnAccount` back. Without it the app reports to the original's account. |
| `packages/shared/src/upcomputerIdentity.ts`                                                                       | Both. The `projectx` part keeps the app's data, port and name apart.                                     |
| `apps/desktop/src/app/DesktopApp.ts`, `DesktopCliCommand.ts`                                                      | Theirs, then put the `resolveUpcomputerLocalBuildIdentity` lines back.                                   |
| `scripts/build-desktop-artifact.ts` \*                                                                            | Theirs, then put each `isProjectXVersion` line back.                                                     |
| `apps/web/vite.config.ts` \*, `apps/server/vite.config.ts`, `apps/desktop/vite.config.ts` \*                      | Theirs, then put `projectXBrandPlugins()` back in the plugins.                                           |
| `apps/web/src/components/onboarding/WelcomePage.tsx` \*, `apps/web/src/sendFeedback/useSendFeedback.ts`           | Theirs, then put the one Project X line back.                                                            |
| `apps/web/src/glasshouse/`                                                                                        | Ours. The original has no such folder.                                                                   |

## The original's files that Project X changes

| File                                                                                                                                                  | Why                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared/src/upcomputerIdentity.ts`                                                                                                           | Its own name, app ID, data folder and port.                                                                                                                                                                                      |
| `packages/shared/src/productFlags.ts`                                                                                                                 | Hides the `up` command, the phone app and the usage data notice of the original.                                                                                                                                                 |
| `apps/server/src/telemetry/AnalyticsService.ts`                                                                                                       | Sends nothing without a key of its own.                                                                                                                                                                                          |
| `apps/desktop/src/app/DesktopApp.ts`                                                                                                                  | Starts at its own port, 47730.                                                                                                                                                                                                   |
| `apps/desktop/src/app/DesktopCliCommand.ts`                                                                                                           | Does not take the original's `up` command.                                                                                                                                                                                       |
| `apps/web/src/components/onboarding/WelcomePage.tsx`                                                                                                  | Says that usage data is off.                                                                                                                                                                                                     |
| `apps/web/src/sendFeedback/useSendFeedback.ts`                                                                                                        | Hides the form that writes to the original's makers.                                                                                                                                                                             |
| `apps/web/src/product/productEntry.ts`, `vite.config.ts`                                                                                              | Add the Home and Spaces screens.                                                                                                                                                                                                 |
| `apps/web/vite.config.ts`, `apps/server/vite.config.ts`, `apps/desktop/vite.config.ts`                                                                | Put the name Project X in the finished app.                                                                                                                                                                                      |
| `scripts/build-desktop-artifact.ts`, `scripts/lib/brand-assets.ts`, `scripts/apply-web-brand-assets.ts`                                               | Its own icons, licence file and credit.                                                                                                                                                                                          |
| `scripts/lib/branding-exceptions.ts`                                                                                                                  | Allows the credit by name.                                                                                                                                                                                                       |
| `packages/tasks-contracts/src/v1/bots.ts`, `packages/tasks-server/src/bots/BotService.ts`                                                             | Save the name of a bot's fluffy face (`face`).                                                                                                                                                                                   |
| `packages/tasks-web/src/bots/botData.tsx`, `packages/tasks-web/src/bots/BotPage.tsx`                                                                  | Draw that face. A new bot starts as one from `botStarters.ts`. Its name comes from `botNames.ts`.                                                                                                                                |
| `apps/server/src/orchestration-v2/Adapters/ClaudeAdapter.ts`                                                                                          | Lets a Supervised bot read the web in its own chat without asking, also with sharp-search and context-mode's page reader. It may also search Mobbin, draw in its scratch folder and show pages on this computer (`botShows.ts`). |
| `packages/contracts/src/orchestratorMcp.ts`, `apps/server/src/mcp/OrchestratorMcpService.ts`, `apps/server/src/mcp/toolkits/orchestrator/handlers.ts` | Lets a bot's schedule check a page for free (`wakeOnPageChange`, in `pageCheck.ts`).                                                                                                                                             |
| `apps/server/src/scheduledTasks/ScheduledTaskService.ts`                                                                                              | `catchesUp`: a bot's own chat runs once for the times it missed.                                                                                                                                                                 |
| `apps/web/src/sidebarThreadRow/ThreadStatusLabel.tsx`, `packages/tasks-web/src/bots/Bots.tsx`, `apps/web/src/components/ChatView.tsx`                 | Show who is at work: pulsing dots, a blue dot for unread, and a line above the message box (`Working.tsx`).                                                                                                                      |
| `apps/web/src/components/ChatView.tsx`                                                                                                                | Closing the "not available" notice of an add-on closes it in every chat (`quietAddOns.ts`).                                                                                                                                      |
| `apps/web/package.json`, `pnpm-lock.yaml`                                                                                                             | Add `open-bot-avatar`, which draws the faces.                                                                                                                                                                                    |
| `README.md`                                                                                                                                           | Says at the top that this copy is unofficial.                                                                                                                                                                                    |
| Nine test files next to these                                                                                                                         | Follow the changes above.                                                                                                                                                                                                        |
