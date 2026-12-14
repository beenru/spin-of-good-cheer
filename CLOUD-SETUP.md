# Spin of Good Cheer v1.3 — Cloud Edition

**This is an upgrade overlay, not a standalone project.** It uses the actual repeated-prize v1.2 `main.tsx` and `core.ts` supplied in this chat, and replaces the sync implementation. Keep your existing `src/Wheel.tsx`, `src/style.css`, local-font dependencies, `index.html`, package.json, Tailwind/PostCSS configuration and other project files. The previous ZIP is unavailable here, so this avoids guessing or replacing those files. Keep the original working v1.2 folder untouched as an offline emergency backup. The local Node server remains in that original folder; the cloud version uses Workers, not `npm start`. Do not copy historical event data into D1. A new browser-storage key and cloud origin begin fresh.

## What is included

- React frontend modifications: cloud setup-key field, repeat-prize rounds, batch winners, quick-count presets, public QR sharing, read-only tally with WebSocket invalidation and polling recovery.
- Offline-first host: localStorage state and ordered outbox; writes saved before requests, persistent pending operations, exponential retries, idempotency, Web Locks, heartbeat, restore from cloud backup.
- Cloudflare Worker API, SQLite-backed D1 migration, WebSocket Durable Object using hibernation, static asset hosting and PWA generation. Organizer API never returns the employee list or host secret; only one event's winners are selected with an index. Unchanged-revision polls return metadata only.
- Setup-key-protected event creation, 128-bit random share codes, 256-bit host secrets (hashed in D1), authenticated writes, no cross-origin writes, no caching API responses. An organizer link is a bearer capability: anyone who possesses it can read that event's winners. Keep it within your organization. The host recovery secret must be private; stop the old host before restoring because Web Locks coordinate tabs on one browser/origin only, not two laptops.
- Local SQL/API tests and deployment instructions. No actual employee or winner data included.

## 1. Prepare the project on Windows

1. Stop the old server (`Ctrl+C`). Make a COPY of your entire working v1.2 folder and name it `spin-of-good-cheer-v1.3-cloud`. Keep the old folder unchanged. Do not copy old `data` or `.sqlite` files into a cloud repository; if they are already in the copied folder, remove them **from the copy only**. Never commit real employee lists or host secrets. Keep your old database offline as a backup.
2. Extract this ZIP into that copy's project root, the folder containing `package.json`. Allow replacement of `src/main.tsx`, `src/core.ts`, and `src/sync.ts`. Your `src/style.css` and wheel component are not replaced. The ZIP contents should be directly at the project root, not nested another folder.
3. Open the copied folder in VS Code. Open a terminal there. Use Node.js 22.16+ (prefer a supported current LTS). Run:

```powershell
node scripts/cloud-prepare.mjs
npm install
npm run test:cloud
npm run build:cloud
```

The preparation script adds Cloudflare Wrangler, cloud scripts, version 1.3.0 and Git ignore rules without replacing your existing React dependencies. The cloud build bundles fonts and produces a content-versioned service worker at `dist/sw.js` that caches app assets. `npm run build:cloud` is the cloud build command. The copied Node server may not be compatible with the new sync protocol; use the original v1.2 folder for local emergency operation. If npm reports missing packages, check that this overlay was extracted into the complete working project rather than an empty directory. Do not use `npm start` for the cloud version.

## 2. Create the Cloudflare account and database

1. Sign up at https://dash.cloudflare.com/sign-up (choose the free Workers plan if available for your organization's use).
2. Authorize the CLI:

```powershell
npx wrangler login
npx wrangler d1 create spin-of-good-cheer
```

3. The CLI prints a D1 database ID. Copy the UUID into `wrangler.jsonc`, replacing only `REPLACE_WITH_D1_DATABASE_ID`. Keep `database_name` and binding `DB` unchanged. If Wrangler auto-edits the config, inspect it and ensure there is exactly one D1 binding named `DB`. If a database of that name already exists, use its ID only if it is an intentionally empty new cloud database for this project; otherwise choose a different name consistently in the config and migration command.
4. Create the empty tables:

```powershell
npx wrangler d1 migrations apply spin-of-good-cheer --remote
```

The config also creates a SQLite-backed Durable Object class `LiveHub` on the first Worker deployment. It distributes small notification messages to connected organizer browsers. The actual tally is persisted in D1, not in the host laptop or the Durable Object.

## 3. Deploy and protect event creation

```powershell
npm run deploy:cloud
```

Wrangler will print the public HTTPS address, usually `https://spin-of-good-cheer.<your-subdomain>.workers.dev`. Cloudflare may prompt you to register a free `workers.dev` subdomain first. If needed do that in the dashboard and repeat deploy. Use the real address printed by Wrangler; the example is not an active website.

Generate a strong setup key in the terminal (copy it into a password manager; do not share it or commit it):

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
npx wrangler secret put SETUP_KEY
```

Paste the generated value at the secure prompt. This secret is stored by Cloudflare, not in Git or the public frontend. Before it is configured, the Worker rejects new event creation. To correct a typo in a pending create operation, open the host Sync status popup, enter the correct setup key, and select Update key and retry. The key is temporarily stored locally only as part of a pending create operation, then removed when the server acknowledges it. Browser-local storage is not encrypted by the app: use a trusted host laptop and OS login.

## 4. Use the online app

1. Open the deployed HTTPS homepage on the designated host laptop using current Chrome or Edge. Create a practice event with the private deployment setup key. Wait until Synced. No employee data from `localhost:8787` is imported. The first new cloud event starts at round 1 with an empty employee list and tally.
2. Import synthetic names (the original project's example list if available) via Entries. Confirm 100 winners, start the next round with the same prize, confirm another 100, then open Tally > Share live tally. Save the event code and private host secret in a password manager for recovery. The QR must point at the HTTPS domain, not a LAN IP or localhost.
3. On a phone using mobile data (Wi-Fi off), scan the QR. The tally should update as soon as confirmed changes reach D1 and the WebSocket notification arrives. If WebSockets are blocked, foreground fallback checks every ~8 seconds (and every ~25 seconds when the stream is connected, with ~60 seconds in hidden tabs). D1 does not return all winners again unless the tally revision changed. The phone is read-only.
4. Close the host browser; on the phone, the last synced results should still be visible and the host status should become offline after the heartbeat expires (approximately 45 seconds, subject to polling/timer timing). The website itself stays hosted online.
5. Reopen the host. Wait for PWA caching before a deliberate offline rehearsal: in Chrome DevTools > Application > Service Workers, verify an activated service worker and the cache under Cache Storage. Disable Wi-Fi, reload, spin and confirm a winner. Verify the local tally and pending status. Reconnect and wait for Synced. Verify that the phone receives the new result once, not twice. If the browser is offline before the first successful cache install, a fresh load cannot work.
6. Create the real event when ready (Event setup > Create event). Import only the final approved employee list. Save the new event credentials and use its own organizer link. Practice and real events remain separate. Do not reuse the practice QR. Use one designated host laptop; if you switch laptops, stop the old host, wait for all pending changes to sync, then restore on the replacement using the event code and host secret.

## 5. Future updates and GitHub (optional automatic deployment)

- Create a PRIVATE repository at https://github.com/new. Do not add real employee lists, exported winners, database files, local backups, `.dev.vars`, `.env`, or secrets. Inspect `git status` before pushing. The D1 UUID in the Wrangler config is an identifier, not the host secret. `package-lock.json` should be committed. If using a copied Git repository, check its history for any old data or credentials; a new clean repository is safer.
- From the prepared copy, use GitHub Desktop's Add Local Repository/Create Repository and Publish (keep private), or Git commands in a fresh repository:

```powershell
git init
git add .
git status
git commit -m "Spin of Good Cheer v1.3 Cloud Edition"
git branch -M main
git remote add origin https://github.com/YOUR-ACCOUNT/YOUR-PRIVATE-REPO.git
git push -u origin main
```

- In Cloudflare Workers & Pages, open the deployed Worker, find its Builds/Git integration settings, connect the private repository and production branch `main`. Grant access to that repository only. Set the project root to the folder containing package.json (usually repository root), build command `npm run build:cloud`, deploy command `npx wrangler deploy`. If the dashboard asks for an install command, use `npm ci`. Do not set the deployment setup key as a public build variable; retain the Worker runtime secret. Dashboard names may differ. If direct Git integration is not available for the existing Worker, keep deploying with `npm run deploy:cloud` or follow Cloudflare's current Git integration setup without creating a second database/Worker by mistake.
- Future Git pushes to the connected branch can build and deploy automatically. For schema changes in future releases, apply the reviewed D1 migrations separately before deploying incompatible code. Never redeploy during the raffle. Rehearse upgrades with synthetic data, and preserve backups. For manual deployments, only `npm run deploy:cloud` is needed after edits; users open the website without VS Code or Node running.

## Cost, limits and privacy

The target is the free Workers, D1 and SQLite Durable Objects tiers with a `workers.dev` subdomain, not a guaranteed zero bill. Current pricing, quotas, Git integration and availability were not verified online in this environment. Check the provider's plan and terms before entering company data: https://developers.cloudflare.com/workers/platform/pricing/ , https://developers.cloudflare.com/d1/platform/pricing/ , https://developers.cloudflare.com/durable-objects/platform/pricing/ . Use the dashboard usage meter during rehearsal. Polling and reconnects still consume requests; D1 counts rows read/written, including indexes. Do not keep dozens of organizer tabs open indefinitely. A few organizers are the intended usage. The app limits a batch to 1,500 winners, one operation to 1.5 MB, and entries to 10,000 (typical 1,200 entries comfortably fit); browser localStorage quota varies and repeatedly editing large lists offline can fill it. The UI refuses to acknowledge a write it cannot save locally. Confirm company authorization to put employee names/offices in Cloudflare; use a private repository and share the live link only with authorized organizers. Do not use real employee data in tests.

## Verified locally vs. unverified

Seven automated test groups ran using Node's in-memory SQLite adapter executing the exact Worker SQL: parsing, 3,377,250 landing checks, repeated prize/office filtering, event isolation and authorization, 100+100 winner batches and transactional retries/removal/clear/restore, 1,500-winner batch, offline outbox replay. Worker/core passed strict TypeScript checking; changed frontend/sync syntax was transpilation-checked. These are local tests, not actual Cloudflare D1/Workers/DO integration tests. The full React production build, Wrangler deployment, PWA behavior, host Web Locks and physical-device connections require testing in the complete project and your account. The original full ZIP was unavailable here, so the existing CSS and Wheel implementation were not re-tested. No deployment has been performed.
