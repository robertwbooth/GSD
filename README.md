# GSD

A personal, self-hosted task app modelled on TickTick, with Notion-style notes and Goblin.Tools-style task breakdown on the way. See [docs/SPEC.md](docs/SPEC.md) for the full plan.

## What works today (milestone 1)

- Smart lists: Today, Tomorrow, Next 7 Days, Inbox, All, Completed, Won't Do, Trash
- Lists with list and board (Kanban) views, sections, drag between columns
- Quick add with natural language: `Call mum tomorrow 5pm !high #family ~Personal every week`
- Tasks with due date and time, priority, tags (nested with `/`), repeats, checklist, subtasks, notes
- Undo for complete and delete, search, tags in the sidebar
- Works offline and syncs between devices through your server
- Installable as an app from the browser (PWA), phone-friendly layout
- Reminder notifications on your phone or computer through web push: set reminders on a task, then turn notifications on in **Settings** on each device (needs https, which Tailscale Serve gives you)
- Feedback button (or press `F`) that files a GitHub issue in this repo
- Nightly database backups, kept for 30 days

**Shortcuts:** `N` add a task · `F` send feedback · `Esc` close · `Ctrl/Cmd+Z` undo

## Run it on your home server

You need Docker.

```sh
git clone https://github.com/robertwbooth/gsd.git
cd gsd
cp .env.example .env      # then set GSD_PASSWORD
docker compose up -d --build
```

Open `http://<server-ip>:8080` and sign in with your password. Data lives in the `gsd-data` Docker volume (database plus `backups/`).

To update: `git pull && docker compose up -d --build`.

### Feedback to GitHub (optional)

1. On GitHub, go to Settings → Developer settings → Fine-grained tokens → Generate new token.
2. Repository access: only `robertwbooth/gsd`. Permissions: Issues → Read and write.
3. Put the token in `.env` as `GSD_GITHUB_TOKEN` and restart.

Without a token, feedback is saved on the server and shown on the Feedback page.

### Live sync with TickTick (optional)

While you move over, GSD can check TickTick every 15 minutes. New tasks and edits in TickTick come into GSD, tasks no longer open in TickTick are marked done, and ticking a synced task in GSD completes it in TickTick. Tags and completed history come from the backup import, because TickTick's API doesn't offer them.

1. In TickTick on the web, open **Settings → Account → API Token** and create a token.
2. In GSD, open Import, paste the token under **TickTick live sync**, and press **Connect**.

GSD keeps the token on the server only. Disconnect in GSD, or revoke the token in TickTick, to stop.

If you'd rather sign in through TickTick, register an app at https://developer.ticktick.com/manage with the redirect URL `<your GSD address>/api/ticktick/callback`, add `GSD_PUBLIC_URL`, `GSD_TICKTICK_CLIENT_ID` and `GSD_TICKTICK_CLIENT_SECRET` to `.env`, and restart. A "sign in with TickTick" link then appears next to the token field.

### Use it away from home (Tailscale)

No router ports need opening.

1. Install Tailscale on the server and on your Mac and Android phone, signed in to the same account.
2. On the server: `sudo tailscale serve --bg 8080`. This gives the app an HTTPS address like `https://<server-name>.<tailnet>.ts.net` that only your devices can reach.
3. Open that address on each device and install it: in Chrome or Edge use "Install app"; on Android use "Add to Home screen"; in Safari on Mac use File → Add to Dock.

HTTPS is needed for installing the app and for offline mode, so use the Tailscale address on every device, even at home.

## Android app

There's also a native Android app with a Material look that schedules task reminders on the phone itself, so they go off on time even with no signal.

- **Install:** open the repository's [Android app release](../../releases/tag/android) on your phone and tap `GSD.apk`. Allow installs from your browser when Android asks. Later versions install over the top.
- **Sign in:** enter your server's Tailscale address (for example `your-server.your-tailnet.ts.net`) and your password. Tailscale needs to be on.
- **Reminders:** go to Settings → Turn on notifications.

GitHub builds the app on every change to `main`. Release builds need a signing key, kept in two repository secrets so every version installs as an update:

```sh
keytool -genkeypair -keystore gsd.keystore -alias gsd -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=GSD"
base64 -i gsd.keystore | gh secret set ANDROID_KEYSTORE_BASE64
gh secret set ANDROID_KEYSTORE_PASSWORD   # the password you chose above
```

Keep `gsd.keystore` and its password somewhere safe: a new key means uninstalling the app before the next update. Without the secrets, GitHub still builds a debug APK for each change (under the workflow run's artifacts), but doesn't publish it.

To build locally: `cd apps/web && npm run build && npx cap sync android && npx cap open android`.

## Develop

```sh
npm install
npm run dev          # server on :8080 (password "dev"), web on :5173
npm test             # unit tests
npm run test:e2e     # browser tests (builds and starts its own server)
npm run typecheck
```

Layout: `packages/core` (task model, quick-add parser, repeats, smart lists, sync merge), `apps/server` (Fastify + SQLite), `apps/web` (React + Vite).
