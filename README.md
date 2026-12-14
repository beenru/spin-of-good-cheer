# Spin of Good Cheer v1.2

A Christmas-party raffle, with an offline-first host and an event-scoped, read-only real-time tally. React + TypeScript + Vite + Tailwind CSS; Node HTTP + SQLite WAL + server-sent events (SSE). No hosted database account is required.

## Run the app

Install Node.js 22.16 or newer (Node 22's SQLite and TypeScript stripping may print experimental warnings). In this directory:

```sh
npm install
npm run build
npm start
```

Open http://localhost:8787 on the host. Use a current Chromium browser (Chrome or Edge recommended) with local storage and Web Locks enabled. For development, use `npm run server` in one terminal and `npm run dev` in another; the dev server proxies API requests. **Use the production build to test offline reload**. Dependency installation needs internet access; once built, the app's runtime assets, including Fontsource fonts, are served locally. No Google Fonts or QR-code web service requests occur at runtime.

## Deployment and rehearsal

Use a single always-on Node process with a persistent writable `data/` volume (or configure `DATA_DIR`). `PORT` defaults to 8787. Expose it via an HTTPS reverse proxy on a stable company-accessible URL. Set the proxy to stream SSE without buffering, with idle timeouts greater than 30 seconds. HTTPS is needed for service workers, clipboard access and Web Locks outside localhost. Do not send organizers a localhost link or an inaccessible private-network address. Host and organizer URLs must reach the same server. The spinning laptop should not be the only server if its connection may drop. Back up the SQLite data volume using SQLite's backup mechanism or stop the server before copying the database and WAL files. Do not deploy multiple replicas of this server without adding cross-instance pub/sub and coordinated database access.

1. Create a test event and import `examples/1200-demo-employees.txt` (synthetic names, six offices). Check office counts and eligibility.
2. Wait until **Synced**. In Tally, open Share live tally. Open the link on another device. Save the private host secret and event code securely for recovery. Never share the secret with organizers.
3. Wait for the app service worker to activate (DevTools → Application → Service Workers). Reload the host once online. Test airplane mode / disconnecting Wi-Fi. Confirm several winners, remove one, reload offline, and verify local winners and pending operations remain. Reconnect and confirm that organizers receive the final synced results without duplicates.
4. Confirm a new winner online and verify the animation and CSV export. Test a round completing, office selection, absent winner, and restoring the event on a spare laptop after closing the original host. Clear the demo data or create a separate real event.
5. At the event, use one host device and one host tab. Do not clear browser site data, switch origins or use private browsing. Keep the app open until the outbox is empty. Save CSV backups periodically. If the sync badge reports a storage error, stop and resolve it before confirming more winners.

## Changes in v1.2 — consolidated release and Live Tally fixes

- Wider 680px winner dialog, with a responsive width cap; quick winner-count buttons (1, 5, 10, 50, 100) and custom numeric input.
- Share live tally discovers the server’s LAN IPv4 addresses and lets the host choose a reachable address or enter a custom HTTPS origin. Phones must be on the same reachable network for LAN links; allow TCP 8787 through the trusted private-network firewall if needed. Do not use localhost on phones. If the server has several adapters, choose the IP for the shared Wi-Fi network.
- The server accepts legacy individual and batch winner operations; the organizer receives SSE updates with a three-second fallback fetch when the stream is unavailable. The sync dialog reports backend errors. All backend relative TypeScript imports include explicit `.ts` extensions and point to the correct files.
- Windows-compatible service-worker precache paths and static-asset cache headers. The footer displays v1.2 to help identify stale browser builds.

### Upgrade without losing data

Stop the old server (`Ctrl+C`), and back up the old project’s entire `data/` directory (or the configured `DATA_DIR`), including any SQLite WAL/SHM files, before moving to the new extracted folder. Copy that data directory into the new project before starting the server. If you use an external `DATA_DIR`, keep using the same directory instead. Keep the same host browser/profile and URL (`http://localhost:8787`) to preserve local storage and pending outbox operations. Do not clear site data. If the old browser shows an older version after building, close all tabs of the app and reopen online so the new service worker can activate. Click the sync badge and Retry now, then verify the tally. Generate a fresh organizer QR code. If the old server database is missing, do not assume previously acknowledged local winners can be reconstructed by retrying the outbox; retain the old files and browser state for recovery.

## Changes in v1.1 — batch draws and prize-based rounds

- Enter a prize name and click **Set prize** or press Enter. The round number is read-only. A different prize name after confirmed winners begins the next round; correcting a name before confirming anyone keeps the current round number. The winner target, office and skip setting carry forward, so check them for each new prize. Unsubmitted prize edits disable spinning.
- Set **Winners this round** to the desired total (1–1,500). One spin selects all remaining places uniformly without replacement; the wheel lands on the first selected employee and the results dialog lists the full batch. Confirm all present employees at once or uncheck absent employees and confirm the rest. Spin again to fill the remaining places. Unconfirmed employees are eligible on later spins, as before. Repeat wins, if enabled, apply across rounds only; an employee cannot win twice in the same round. If the pool is too small, spinning is disabled until the target or eligibility changes.
- Batch confirmation writes one local state/outbox update and one transactional server operation, with separate IDs for each winner. The live tally updates with the whole confirmed batch. Existing event data, individual legacy winner operations, and organizer URLs remain compatible. Update the server before opening the new frontend, and sync/close the old host tab before the upgrade; preserve the existing data volume and browser origin.

## Architecture and behavior

- Each local event is persisted as a JSON record containing event identity, settings, employees, confirmed winners, and pending operations. State and its outbox are written together before the UI reports a change. An operation is removed only after a successful backend acknowledgment and a local save. A failed request backs off to 30 seconds; online events and Retry now can bypass the backoff. The server is contacted periodically even with an empty outbox to maintain host presence. Settings and entry changes are queued too.
- Each operation has a random 128-bit idempotency key. Each winner has a separate 128-bit identifier. SQLite writes and operation receipts commit in a transaction; replayed operations cannot apply twice. The winner primary key is `(event, id)`. Confirmed winners are distinct from tentative results. Absent results are not recorded and may be drawn again. Duplicate identities use normalized name + office, including when an employee is reimported.
- The draw uses rejection sampling of cryptographic random 32-bit values, chooses the winner first, and lands that index under the twelve-o'clock pointer. Canvas is painted once per pool, then CSS rotation is updated per animation frame for 6.5 seconds. The pointer text is updated directly without rerendering the employee list each frame. The office wheel gives each included office equal probability, independent of headcount. Excluded offices are excluded from the **office wheel only**. An explicitly selected office can still be used for a name draw.
- SQLite stores one event per random 128-bit share code; its private host credential is a separate 256-bit secret, stored hashed on the server. Organizer GET/SSE endpoints use the unguessable event code and do not expose employee lists, settings, or the secret. Only the secret holder may write or restore a backup. Keep share links private; anyone holding a link can see winners. Use HTTPS. Deploy behind company access controls if more restrictive policies are required.
- A Web Lock protects against multiple host tabs on the same browser/origin. A single physical writer across devices is an **operational rule** (not a distributed lock): do not restore the same secret on two active hosts. Offline writing cannot safely coordinate competing hosts. Before replacing the host, close the old host and wait for sync if possible. Only synced data is recoverable on a replacement laptop; unsent local changes are available only on the old laptop. New events can be created offline but live sharing is disabled until the create operation has synced.
- Live tally reads the indexed event's winners and event metadata, never the employee list. SSE sends a full winners snapshot on connect and after confirmed-winner mutations; small presence messages are sent every five seconds. Host presence expires after 18 seconds. Organizer stale detection is based on SSE or fallback fetch and heartbeat freshness; server restarts may briefly report offline. A disconnected organizer keeps its in-memory last tally until reconnect; it is not a second offline host.
- The production build generates a cache manifest covering all static assets, including bundled fonts. The service worker precaches the app and serves the cached shell on navigation; API responses and live streams are never cached. A new release installs in the background and activates when old pages close. An initial successful online load and cache installation are necessary before offline reload. Keep the same URL/browser profile. LocalStorage has a browser-specific quota; very long outages combined with repeated large employee-list changes can fill it (each queued entry change contains a snapshot). Storage errors are surfaced and changes are not claimed as saved. For a 1,200-name roster, normal winner/round operations are small.
- CSV import supports one record per physical line, including quoted comma-separated fields; there is no implicit header detection (remove spreadsheet headers first). Plain text uses pipe or tab delimiters, or one bare name; missing office becomes General. CSV export includes UTF-8 BOM, quotes cells, and neutralizes spreadsheet formula prefixes.

## Tests and verification

```sh
npm test
```

Nine test groups cover parsing/fallbacks/duplicates, quoted CSV, every chosen index for 1–1,500 slices at three offsets (3,377,250 landing checks), draw pool filtering, outbox ordering and retry idempotency against real SQLite, HTTP/SSE integration with host authorization and backup, 100-winner sampling/refill, automatic prize rounds, and atomic batch retries. The test suite runs using Node's built-in test runner without npm dependencies.

**Verification at delivery:** all nine groups passed in Node 22.16. Frontend TypeScript/TSX syntax was transpile-checked, but dependency installation, a full production build/type-check, browser rendering, service-worker reload behavior and actual mobile/1,200-name frame-rate testing could not be run in the offline authoring environment (npm packages were not cached). Run the rehearsal before using real employee data. This source package is not a hosted or prebuilt deployment. No npm lockfile was generated because dependencies could not be installed; commit the generated lockfile after a successful install.
