# Railway read-only proof of concept

This adds a hosted workflow alongside the existing local CLI. The Railway dashboard supports manual Shopify login/MFA, protected local-session import, and read-only template capture. It has no automatic deployment, update, rollback, template-editing or configuration-editing endpoint. Setting `HOSTED_WRITE_ENABLED=true` refuses startup. Your existing local update commands remain separate.

## What is included

- Docker runtime with matched Playwright/browser versions, Xvfb, and a loopback-only noVNC bridge.
- Password-protected dashboard and remote browser. Both HTTP requests and WebSocket upgrades require a dashboard session. Mutations require a CSRF token and exact configured Origin. Dashboard sessions expire after one hour; login attempts are rate limited.
- Manual Shopify login inside the SERVER browser, or protected import of a session created by the local app. No password/MFA automation.
- One browser operation at a time, a persistent exclusive lock, and a 15-minute login timeout.
- Shopify read-only capture using the existing route/title guards and complete CodeMirror reads. Two matching reads are required, but completeness still needs manual comparison.
- Persistent session and run records, protected record downloads, graceful shutdown, and an unauthenticated minimal `/health` endpoint.

The remote desktop gives the signed-in operator normal manual staff-account access. "Read-only" describes the automation endpoints; it does not remove your Shopify account's ability to make manual changes. Use the browser only to sign in. The proof of concept is for one trusted operator with a strong shared dashboard password; organizational SSO, individual dashboard accounts and production write approvals are future work.

## Configure a test store

`config/railway.example.json` is a separate, intentionally limited cloud configuration. It initially includes only `bkstr-9975` and two notification types. Review that inventory and selectors before deployment. It is copied into the image as `/app/config/railway.json`; `config/local.json` is NOT copied.

The `subject` and `body` source-file paths are retained for compatibility with the existing config schema but are not loaded by hosted read-only capture. No local template files are copied into the container. `adapterValidated` may remain false for hosted reads; it is not a permission to deploy.

## Deploy into a new Railway project

1. Push the reviewed Docker/dashboard changes to your private project repository using your normal process. Do not commit `.private`, `artifacts`, local configuration or credentials.
2. In Railway, create a NEW project and connect the repository. The root `Dockerfile` and `railway.toml` configure the image and health check. Use the directory containing `package.json` as the service root.
3. Attach a persistent volume mounted at `/data` BEFORE using login. Set ONE replica and disable sleeping/serverless behavior for this interactive service. Do not create a TCP proxy or public endpoint for VNC ports 5900/6080. Only the dashboard's HTTP port is public.
4. Generate the Railway HTTPS domain. In service Variables set:

   | Variable | Value |
   | --- | --- |
   | `APP_ORIGIN` | Exact origin, e.g. `https://your-service.up.railway.app`, without a path |
   | `DASHBOARD_PASSWORD` | A unique random password of at least 24 characters; use a password manager |
   | `DATA_DIR` | `/data` |
   | `CONFIG_PATH` | `/app/config/railway.json` |
   | `HOSTED_WRITE_ENABLED` | `false` |

   Railway supplies `PORT`. Do not override its start command with the local CLI. The image starts the browser runtime and compiled dashboard together. The entrypoint adjusts volume permissions then runs Node/Chromium as `pwuser`. It needs the default root container startup for this one-time permission adjustment; the app itself drops privileges.

5. Deploy. Configure at least 1 GB memory as Railway's browser guidance suggests, and monitor actual usage. Multiple browser operations are disabled. `/health` confirms application/config/storage startup; it is NOT a Shopify login check or continuous external monitor.
6. Open the HTTPS domain and sign in with the dashboard password. Never paste this password into chat or commit it to Git.

The supplied Dockerfile matches the existing Playwright 1.56.1 dependency instead of upgrading the local project implicitly. Review browser/runtime security updates as part of adopting it; upgrade the npm dependency and Docker image together and recalibrate.

Railway references: [Playwright containers](https://railway.com/guides/playwright), [volumes](https://docs.railway.com/volumes), [health checks](https://docs.railway.com/deployments/healthchecks). Playwright references: [Docker](https://playwright.dev/docs/docker), [authentication state](https://playwright.dev/docs/auth).

## Import a local session instead of using VNC

1. On your own computer, run `npm run cli -- login config/local.json`, complete Shopify login and MFA, then press Enter in the terminal to save the session.
2. Open the locally generated `.private/session.json` in a trusted text editor and copy the entire JSON. Do not paste it into chat, Jira, GitHub, logs or Railway variables.
3. Open the remote dashboard over HTTPS and sign in. Cancel any active remote login or wait for an active read to finish.
4. Under **Import a local Shopify session**, paste the JSON and click **Import and replace session**. This explicitly replaces the existing SERVER session at `/data/.private/session.json`.
5. The pasted text is cleared when submitted. The endpoint validates the Playwright file structure (including cookies, local storage and optional IndexedDB) with a 10 MB request limit, and saves via a private temporary file and atomic rename. Invalid input does not overwrite the old session. Neither responses nor audit entries contain the imported contents. There is no session-download endpoint.
6. Click **Run read-only check**. A successful import means the file was saved, not that Shopify accepted the login from Railway. Shopify may still require fresh manual login, MFA or a challenge. It is not a bypass for verification.
7. Clear your clipboard when finished. The dashboard does not use localStorage/sessionStorage to retain pasted credentials. Access to the dashboard grants the ability to replace the worker's Shopify session; keep it restricted to trusted operators.

The import requires the same dashboard authentication, CSRF token and exact Origin checks as other actions, plus the exclusive operation lock. It makes no Shopify network request during import and changes no notification template. The existing remote-browser login remains available as an alternative.

## First hosted login/read

1. Select the configured test store and click **Start Shopify login**.
2. Click **Open remote browser**. This is the server's Chromium, not your regular desktop browser. Complete Shopify sign-in, SSO and MFA manually. Navigate to the selected store admin if Shopify does not do so automatically.
3. Return to the dashboard and click **Save session**. The current URL must be on the selected Shopify store. The browser closes and saves state to `/data/.private/session.json` with restricted permissions.
4. Click **Run read-only check**. A fresh browser context reuses the SERVER session and reads the configured subject/body values. No fields are filled and no Save button is clicked. The remote desktop is unavailable during automated reads.
5. Download captured records and compare with a manual full copy, including offscreen final lines and whitespace. Test both templates. Do not use the local production update command on Railway during this proof of concept.
6. Restart/redeploy the service and repeat the read. This validates volume persistence and session reuse. Reauthentication may still be required by Shopify.

The hosted record layout is:

```text
/data/
  .private/session.json
  .private/operator.lock       # exists while a login/read operation is active
  artifacts/hosted-audit.jsonl
  artifacts/<run>/<store>/order-confirmation.calibration.json
  artifacts/<run>/<store>/order-confirmation.subject.txt
  artifacts/<run>/<store>/order-confirmation.body.liquid
  artifacts/<run>/receipt.json
```

Back up captured records to your protected off-service storage. Treat the session file as a credential. It has no HTTP download route and is excluded from the image/Git. Do not put it in Railway variables, a GitHub repository, Jira or chat. Removing the file only deletes local reuse; it does not revoke the Shopify session.

## Failure handling

- Login challenge/CAPTCHA/SSO: complete manually in the remote browser. No stealth, CAPTCHA bypass, proxies or automatic login retries are included. If Shopify refuses the cloud connection, stop and discuss an approved hosting approach.
- Origin rejected: `APP_ORIGIN` must exactly match the domain you visit. A changed Railway domain requires updating it and redeploying.
- Saved session rejected: start login again on the SERVER. An imported desktop session may be rejected by Shopify; manual login on the SERVER may still be required.
- Another operation/stale lock: wait if a browser job is active. After a crash, ensure no job/process remains, review `hosted-audit.jsonl`, then remove `/data/.private/operator.lock` through authenticated Railway volume management. Locks are not removed automatically after a crash.
- Browser/desktop unavailable: check Railway logs. Do not expose VNC directly as a workaround. Loss of Xvfb, VNC, bridge or Node terminates the container for restart.
- Storage not writable: ensure `/data` is the volume mount and the startup entrypoint runs with permission to adjust ownership.
- Disk/volume loss: preserve external backups; the volume itself is not a full disaster-recovery solution.

Do not redeploy while an operator is signing in or a capture is running. Railway volume-backed services have deployment downtime; one replica and the persistent lock prevent concurrent use of the shared session.

## Local checks

```powershell
npm ci
npx playwright install chromium
npm run check
npm test
npm run build:server
docker build -t shopify-notification-railway-poc:local .
```

For a local Docker check, supply a password using an untracked env file, use a Docker volume for `/data`, publish only port 3000 to `127.0.0.1`, and set `APP_ORIGIN=http://localhost:3000`. The browser interface uses the same authentication gate on localhost. Example untracked env file:

```text
APP_ORIGIN=http://localhost:3000
DASHBOARD_PASSWORD=<generate a unique password of 24+ characters>
```

```powershell
docker run --rm --name shopify-railway-demo -p 127.0.0.1:3000:3000 --env-file .env.railway.local -v shopify-railway-demo-data:/data shopify-notification-railway-poc:local
```

For a Node-only local development run, set `DATA_DIR` to a new local scratch directory, `CONFIG_PATH=config/railway.example.json`, `APP_ORIGIN=http://localhost:3000`, and your dashboard password, then `npm run dev:server`. Reads work without Linux desktop services, but the noVNC interface requires the Docker runtime. Do not point this at the local CLI's `.private` directory.
