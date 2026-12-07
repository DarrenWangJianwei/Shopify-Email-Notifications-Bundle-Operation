# Railway dashboard and paired local workers

The Railway service now hosts a lightweight dashboard and persistent job broker. It does not run Chromium, Xvfb or VNC. Shopify login, session files, template sources, backups and browser execution remain on each paired computer. See [LOCAL_WORKER.md](LOCAL_WORKER.md) for operator setup.

## Deploy or upgrade the Railway service

1. Deploy the reviewed repository with the new Dockerfile. The service starts `dist/server/main.js`; do not override its start command with the local helper or old desktop scripts.
2. Keep ONE replica and attach the existing persistent volume at `/data`. Pairing credentials are stored as hashes in `/data/.private/local-workers.json`; this file also contains job metadata. Back it up to protected storage. Pairing codes exist only in memory and expire on redeploy.
3. Set these Railway variables:

   | Variable | Value |
   | --- | --- |
   | `APP_ORIGIN` | Exact HTTPS dashboard origin, e.g. `https://fearless-light-production-8b3bac06.up.railway.app` |
   | `DASHBOARD_PASSWORD` | Unique strong dashboard password, at least 24 characters |
   | `DATA_DIR` | `/data` |
   | `PORT` | `3000` if the generated public domain targets port 3000 |
   | `HOSTED_WRITE_ENABLED` | `false` |

   `CONFIG_PATH`, `DISPLAY` and `BROWSER_HEADLESS` are no longer used by the Railway service. Store inventories come from the local helpers. Updates are enabled only by a local helper started with `--allow-updates`; `HOSTED_WRITE_ENABLED` cannot enable server-side browser execution.
4. Publish only the HTTP dashboard port. No VNC, WebSocket bridge, Playwright server or local-computer inbound port is required.
5. Open the root dashboard URL and sign in. Generate a pairing code and follow LOCAL_WORKER.md on your computer. The old `/desktop/...` and `/api/session/import` routes are no longer served. Previously imported Shopify session files on the Railway volume are unused; do not upload new ones.
6. Test local login and read-only capture on a test store, then deliberately enable local updates for a controlled test. The upgrade does not automatically pair or start a helper.

The image adjusts volume ownership at startup and then runs Node as the non-root `node` user. `/health` checks the dashboard, not a worker's connectivity or Shopify authentication. The dashboard shows each owned worker's online status and currently advertised stores.

## Security and operation model

Dashboard requests use password authentication, HttpOnly/SameSite cookies, exact Origin validation and per-session CSRF tokens. A separate signed ownership cookie binds workers to a dashboard browser profile for 30 days and persists through ordinary dashboard sign-out/re-login. This is a single-password trusted-operator model, not individual company accounts or enterprise SSO. Sharing a browser profile shares its paired computers. Use individual profiles and protect the dashboard password.

A one-time pairing code authorizes one computer. The helper stores a random bearer credential privately and initiates outbound HTTPS requests. Only its hash is persisted on Railway; status endpoints never return it. The local helper refuses non-HTTPS remote origins and HTTP redirects, validates the fixed job-type allowlist, enforces its own store configuration and update capability, and never executes arbitrary commands from the dashboard.

Jobs target one named worker and one configured store. Claims are durable and never automatically requeued. A server restart retains claimed work. Missing heartbeats or a crashed helper mark unfinished work uncertain; the operator must inspect local records before acknowledging an interrupted job. Duplicate completion requests are idempotent. Only one browser operation can be active per local project; an additional runner lock prevents two helper processes sharing a local state directory.

If a helper is offline, opening the dashboard cannot start a browser on it. Start the helper manually first and keep the computer awake. After reconnecting, allow any completion acknowledgement to finish before starting more work. A local update may have already saved even if the network connection or helper fails; recover from local backups rather than blindly retrying.

## Local build and tests

```powershell
npm ci
npx playwright install chromium
npm run check
npm run build:server
npm test
docker build -t shopify-local-worker-console .
```

The Railway image does not need browser binaries; install Chromium only on operator computers and test hosts. Existing CLI login/calibration/update/verify/rollback commands remain available locally.

Railway references: [Dockerfiles](https://docs.railway.com/builds/dockerfiles), [volumes](https://docs.railway.com/volumes), [health checks](https://docs.railway.com/deployments/healthchecks). This design does not change Shopify's terms or authentication requirements and does not bypass verification challenges.
