# Railway dashboard with a local Shopify browser

Railway now hosts only the dashboard and job broker. The helper on your computer opens Shopify, completes browser jobs, saves the session and creates backups. There is no VNC or browser-session upload in this mode. Nothing automatically runs in a person's regular Chrome profile: the helper opens its own normal visible Playwright browser on that person's computer.

## First-time setup on each computer

Use Node.js 22+ and this repository. In the project directory:

```powershell
npm ci
npx playwright install chromium
```

Configure `config/local.json` with the stores, notification routes and template file paths this computer is allowed to use. The server cannot supply arbitrary URLs, file paths, shell commands or template source. Existing local calibration/update commands still work. Complete calibration before enabling updates; CodeMirror concurrency stays at 1.

1. Deploy the new code to Railway and open the dashboard. Sign in using the existing dashboard password.
2. Run this locally, replacing the domain with your deployed origin:

   ```powershell
   npm run worker -- pair --server https://fearless-light-production-8b3bac06.up.railway.app --name "Darren's computer"
   ```

3. In the dashboard, click **Generate pairing code**. Paste the code into the local terminal prompt. It expires in five minutes and works once. Do not share it in chat.
4. Start the helper in read-only mode:

   ```powershell
   npm run worker -- run --config config/local.json
   ```

5. Keep that terminal running. Your named computer should appear as **online** in the same dashboard browser profile that generated its code.

## Login and read

1. Select your computer and one of the stores advertised by its local configuration.
2. Click **Open Shopify login on this computer**. The helper opens a browser locally. Complete SSO/MFA manually and navigate to the selected store admin.
3. In the dashboard click **Save local session**. This saves `.private/session.json` on the selected computer, not on Railway.
4. Click **Read templates**. Status/progress and character counts return to Railway. Template source, screenshots, backups and the Shopify session remain in the local project's `.private` and `artifacts` directories.

Login closes after 15 minutes if not completed. If a login window is open, use Save/Close before starting a read. Shopify verification is still handled manually; the helper does not bypass it. Local execution uses the environment where your earlier workflow worked, but is not a guarantee against future Shopify verification.

## Enable updates deliberately

Stop the read-only helper with Ctrl+C. Check the local template files and `adapterValidated` flag, then start:

```powershell
npm run worker -- run --config config/local.json --allow-updates
```

The dashboard now enables **Update templates** for that computer. The button updates ALL notification types configured on that computer for the ONE selected store. Source files are loaded from that computer at the start of each job. Existing Shopify content and recovery plans are saved locally before each write. Already-matching templates are skipped. Post-save verification is skipped as in the existing single-command update workflow; a completed job does not prove persisted source/rendered-email correctness. Use local verification/Preview afterward. Non-pilot waves retain the existing verified-pilot sign-off requirement.

The dashboard shows exactly which computer and store are selected. Start with a test store. Never leave an updates-enabled helper running on a shared unattended computer. The explicit flag grants your paired dashboard profile permission to send updates from this local configuration while the helper runs; there is no repeated local approval prompt for each click.

## Ownership and multiple people

- Each person installs/runs their own helper and pairs from their own dashboard browser profile. Two different profiles cannot see or control each other's workers, even when using the same dashboard password.
- Ownership is a signed, HttpOnly browser cookie, not an individual company account. Sharing a browser profile shares worker ownership. This is not organizational SSO or role-based user administration.
- The ownership cookie lasts 30 days and survives dashboard sign-out/re-login. Do not clear cookies or switch profiles if you expect to see the same pairings. A changed dashboard password invalidates the ownership signature; re-pair as needed.
- A pairing can be revoked using **Disconnect this computer**. Its bearer credential is then rejected and an online helper stops. An in-flight write may already have saved; review local recovery records.
- The long-lived helper credential is stored in `.private/worker.json` and only its hash is stored on Railway. Treat that file like a password. Pairing codes, helper credentials and Shopify sessions are not interchangeable.

## Disconnects and interrupted jobs

Only one job can be queued/running on a computer. Claimed jobs are persisted on Railway and are never automatically requeued. The local helper records active work in `.private/worker-active.json` BEFORE opening the browser. It retries only completion acknowledgements, never a browser write.

- A normal network interruption pauses polling/reporting. Local progress and backups remain available. Keep the helper running until its completion is acknowledged.
- After a helper crash, restart reports unfinished work as **uncertain** without replaying it. Inspect local artifacts and actual Shopify content, then use **Acknowledge interrupted job** to release that computer for another job.
- Railway marks an active worker job uncertain if its heartbeat is lost for more than 90 seconds. A reconnect may complete that same job, but never starts a duplicate automatically.
- Reboot/force-close may leave `.private/worker-runner.lock` or `.private/operator.lock`. Confirm no helper/browser job remains and reconcile records before removing a stale lock. Do not run the local CLI and a dashboard job simultaneously.
- Worker configuration is loaded at helper startup. Restart the helper after changing stores/routes. Local template source files are loaded anew for each update job.
- If pairing must be replaced, revoke it in its owning dashboard profile, stop the helper, remove only `.private/worker.json` after review, then pair again. If an old `worker-active.json` remains, reconcile that job and its backups before removing the pending record; the helper will not replay work belonging to an older pairing. Do not delete `.private/session.json` or backups accidentally.

No inbound local server, firewall port or browser-extension permission is required. The helper initiates HTTPS requests to Railway; redirects are refused and credentials never appear in URLs. Railway persists pairings/job metadata on its volume. Back up that registry and local recovery artifacts through your protected storage process.
