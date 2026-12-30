# Project X on an always-on computer

This is for later: a Linux computer that stays on, so agents keep working when the Mac sleeps. It can be a
small computer at home or a rented one. Nothing here rents or signs up for anything.

## What you get

- Project X runs for one normal user and starts again after a crash or a restart.
- It is private. It answers only on the computer itself, at `127.0.0.1:47830`. No door is opened to the
  internet or to your home network.
- You reach it through SSH, an encrypted connection to a computer you may sign in to.
- It keeps chats and settings in `~/.project-x`, which only that user can read.
- No password or key is in this repository. Each AI service is signed in on the computer, by you.

## Which computer

| Memory                 | Building it                           | Running it |
| ---------------------- | ------------------------------------- | ---------- |
| 4 GB, no swap          | Does not work. Linux stops the build. | Works      |
| 4 GB with 4 GB of swap | Works                                 | Works      |
| 8 GB                   | Works                                 | Works      |

Swap is disk space that Linux uses as slow memory. The numbers below come from a computer with 2 cores, on
2026-12-25. The 4 GB rows had 3.6 GB for Project X, the 8 GB rows 7.6 GB, and the system kept the rest.

| Measured                                              | Result     |
| ----------------------------------------------------- | ---------- |
| The most memory the build used                        | 5.8 GB     |
| Whole set-up with 8 GB, with a fast connection        | 1 min 40 s |
| The build step that needs the most memory, 8 GB       | 53 s       |
| The same step, 4 GB with swap                         | 83 s       |
| Running, nothing to do                                | 0.33 GB    |
| Running with 9 practice chats that wait for an answer | 0.62 GB    |
| Disk                                                  | 4 GB       |

The practice AI is a small stand-in. A real AI program needs more memory for each chat that works at the
same time. That was not measured. With 4 GB, start with one or two chats at a time.

## The free one: Oracle Cloud

Oracle gives away one computer that is big enough: 2 cores and 12 GB of memory (checked 2026-12-30).

1. Make an account at <https://www.oracle.com/cloud/free/>. It asks for a card. Pick your home region
   with care: the free computer can only be there, and you can't change it later.
2. Choose **Create instance**. For the image pick **Ubuntu 24.04**. For the shape pick **Ampere**,
   **VM.Standard.A1.Flex**, with 2 OCPUs and 12 GB.
3. Save the private key that it offers. That is the only key to the computer.
4. Under the advanced options, find **cloud-init script**, and paste all of
   [`scripts/project-x-cloud.sh`](../scripts/project-x-cloud.sh).
5. Choose **Create**. If it says **Out of capacity**, try again later.
6. Wait about 15 minutes. Then sign in to it as `ubuntu`, with the key from step 3.
7. Run `sudo -iu projectx claude`, and sign in to Claude once.
8. Run `sudo project-x-phone`, and follow [Open it from your phone](#open-it-from-your-phone).

Oracle may take back a free computer that does almost nothing for seven days, and Project X at rest
counts as almost nothing. Its rule names only accounts on the free plan. Many people upgrade to
**Pay As You Go**, which charges nothing inside the free limits, but Oracle does not promise that this
protects you. Set a budget alert of $1 first. Keep no only copy of anything there.

The same file works on any new Ubuntu computer that takes a cloud-init script.

## Set it up by hand

You need Linux with systemd (Ubuntu 24.04 is a good choice), a normal user, and these programs:
`git curl tar python3 build-essential`. The script says what is missing.

1. Sign in to the computer with SSH, as the normal user.
2. Get the code. Put your own repository in place of `OWNER/project-x`.

   ```sh
   git clone --branch smart-home https://github.com/OWNER/project-x.git
   cd project-x
   ```

3. Build and start it.

   ```sh
   ./scripts/project-x-server.sh
   ```

4. If it says that Project X stops when you sign out, run the one `sudo` line that it prints.

## Open it from your phone

This is for a computer that `project-x-cloud.sh` set up. It uses [Tailscale](https://tailscale.com), a
private network between your own devices. It is free for personal use, not for a business.

1. Put the Tailscale app on your phone and sign in.
2. On the cloud computer, run `sudo project-x-phone`. The first time it prints a link: open it, and sign
   in to the same Tailscale account. If it asks to turn on HTTPS, say yes.
3. It prints an address and a square code. Scan the code with the phone. It works once and only for a
   short time. Do not share it. For another device, run the command again.
4. In Tailscale's list of machines, open the menu of `project-x` and choose **Disable key expiry**.
   Otherwise it drops off after 180 days.

Only devices in your own Tailscale network can open it. The name `project-x` appears on a public list of
certificates, but nobody can get in with the name. Never run `tailscale funnel` there: that puts a page
on the open internet. The AI's user is not allowed to run it.

## Open it from your Mac

1. On the Mac, open a private way in, and leave that window open.

   ```sh
   ssh -N -L 47830:127.0.0.1:47830 YOU@THE-COMPUTER
   ```

2. On the other computer, ask for a one-time address.

   ```sh
   ./scripts/project-x-server.sh pair
   ```

3. Open that address in the browser on the Mac. It works once and only for a short time. Do not share it.

## Keep it safe

- Do not open port 47830 in a firewall or a router, and do not run Project X with `--host 0.0.0.0` or `--lan`.
- Sign in to the computer with an SSH key, not with a password.
- An agent can do what the user can do. Give that user no admin rights and no files you would miss.
- New chats start with full access unless you choose another mode. Choose one that asks first in
  Settings.

## Update or remove it

- Update: `git pull`, then `./scripts/project-x-server.sh`. Chats and settings stay.
- Is it running, and is it private: `./scripts/project-x-server.sh status`
- See what goes wrong: `./scripts/project-x-server.sh run`
- Remove: `./scripts/project-x-server.sh remove`. Your data stays in `~/.project-x` until you delete it.

Do not use `up update` on it. That command brings the original app, not Project X.

## What was tested

- Tested: the whole script as a normal user, with the 4 GB and 8 GB limits above; that it refuses to run as
  the administrator or with too little memory; that the port cannot be reached at the computer's network
  address; pairing.
- `.github/workflows/project-x-check.yml` runs the cloud file on a new x86_64 computer and a new arm64
  computer at GitHub, after each push. Look there for the newest result.
- Not tested by hand: a real rented computer, an arm64 chip, systemd itself (the test computer has none, so a
  stand-in started the same command, and `systemd-analyze` read the service file), the download from
  nodejs.org (blocked there, so the same Node came from npm), and the SSH step.
