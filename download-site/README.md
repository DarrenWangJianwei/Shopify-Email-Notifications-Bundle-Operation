# Public application download website

This service distributes Shopify Notification Manager. Visitors do not need an account, Railway login, dashboard password or Shopify login to download. Shopify authentication happens only inside the installed desktop app. This service has no session upload, store editor or remote desktop endpoints.

## Run locally

From `download-site`, run `npm start`, then open `http://localhost:3000`. Run `npm test` for HTTP/access checks. Node 22 or newer is needed for development only. End users only download the installer.

## Deploy to Railway

The hosting owner must be signed into Railway to deploy; this is separate from visitor access. The saved local Railway CLI login was expired during preparation, so a live deployment has not yet been made.

1. Create a new service from `DarrenWangJianwei/Shopify-Email-Notifications-Bundle-Operation` using branch `feature/railway`.
2. Use Root Directory `/` and Config File Path `/railway.json`. The root Dockerfile copies only the public website. Existing services configured with Root Directory `/download-site` and Config File Path `/download-site/railway.json` are also supported; keep those two settings together.
3. Use the Dockerfile builder and `node server.mjs` startup command from the config file. Clear any custom `npm start`, desktop build, pre-deploy or VNC commands inherited from the old service. Do not set `RAILWAY_DOCKERFILE_PATH` to an old Dockerfile. The desktop application's `npm start` remains for local desktop development only.
4. Remove inherited dashboard authentication or VNC variables if using an old service. A new service is recommended. No application secrets, volumes or passwords are required. Railway supplies `PORT`; the server listens on `0.0.0.0`.
5. Deploy, then generate a public domain targeting the application's port (Railway's supplied PORT; default 3000 locally). Health check is `/health`.
6. Open the generated HTTPS domain in a private browser window. Confirm no login is shown, all three downloads work, and `/health` returns `ok`.

The image contains only the static public assets and the small Node server. No desktop code, credentials, approved Liquid templates or artifacts enter the image. GitHub Release assets serve the large installers directly.

## Installer publication

`.github/workflows/publish-downloads.yml` builds and checks the Windows installer, downloads the already validated Mac installers from run `48001178576`, verifies their original SHA-256 digests, and creates the public **pilot prerelease** `desktop-v1.7.0` with three installers and `SHA256SUMS.txt`.

The workflow deliberately fails instead of replacing an existing release. Its source Mac artifacts expire after 14 days; if they have expired, rebuild the native Mac packages and update the source run ID and expected hashes before retrying. Published release assets do not depend on artifact retention.

Do not announce the website until that workflow succeeds and all three download URLs return files. A website deployment alone does not publish installer assets.

## Release a new app version

Build and test the new installers, publish a new versioned release with checksums, then update the three download URLs, version labels and approximate sizes in `public/index.html`. Keep old releases available. Installer binaries never belong in Git. The current Windows build is unsigned. Mac downloads use Developer ID signed and Apple-notarized installers from `desktop-v1.7.0-notarized-mac`; the original ad-hoc pilot release is preserved.

## Public scope

Only `/`, `/style.css`, `/stores.png` and `/health` are served. GET and HEAD are supported; writes are rejected. There is no analytics, tracking cookie, visitor login or account database. Shopify is a trademark of its respective owner; this independent tool is not endorsed by Shopify.

## If Railway reports missing Electron libraries

An error mentioning `/app/node_modules/electron/dist/electron` means the service is running the desktop application. Do not install GUI libraries on this download service. Confirm branch `feature/railway`, use one matched Root Directory / Config File pair above, remove inherited desktop commands and redeploy the latest commit. Website logs should say `Public download website listening on <port>`. No Electron, Chromium, VNC or Shopify login is needed by this service.

## Previous 1.7.0 notarized Mac downloads

The website uses permanent release `desktop-v1.7.0-notarized-mac` for Mac and the existing `desktop-v1.7.0` release for Windows. `.github/workflows/publish-notarized-mac.yml` publishes only the verified artifacts from successful signing run 48414362561, with pinned source commit and SHA-256 checks. App version remains 1.7.0. Release downloads do not depend on Actions artifact retention.


## Version 1.7.1 downloads

All three platform downloads use permanent release `desktop-v1.7.1`. The signed Mac workflow now also builds/checks Windows and publishes a new release only after all native packaged app checks succeed. Source run: 48421844606. This release fixes the template body-file selection deadlock and preserves unsaved subjects/selections during file import. Older releases remain available.
