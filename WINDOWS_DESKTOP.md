# Standalone Shopify Notification Manager

Version 1.7 runs directly on Windows x64. No website, Railway service, dashboard password, pairing code, Node installation or source checkout is needed by users. Internet access to Shopify is still required. This is a computer application, not an app installed into individual stores.

The app has four separate pages: **Stores Configuration**, **Email templates**, **Actions**, and **Monitor process**. Step 1 saves your name and stores with **Save stores**. Step 2 contains the Customer, Staff and Fulfillment request tiers and saves their selections, subjects, body files and review settings with **Save templates**. Unsaved template drafts are retained while navigating or saving store details. Save store changes before saving templates or starting actions. Steps 3 and 4 provide the existing actions and progress monitor. Read and Update open step 4 automatically; the percentage reflects completed stores rather than estimated time.

## Getting started

1. Install `Shopify-Notification-Manager-Setup-1.7.0.exe` and open **Shopify Notification Manager**. This pilot installer is unsigned; trusted publisher signing and dependency security review are still required before broad distribution.
2. Enter your name. Paste one Shopify admin URL or store ID per line, then click **Save stores** and continue to **Email templates**. Start with a test store.
3. On **Email templates**, expand the Customer, Staff or Fulfillment request tier and select the notifications to work with. Enter the email subject directly for each selected notification (Liquid such as `{{name}}` is supported), and choose the complete approved body `.liquid`/`.html` file. Click **Save templates** after editing subjects. Existing subjects are prefilled when upgrading. Body files are copied into app storage; choose them again to import a new revision. Body files must be UTF-8; CRLF is normalized to LF.
4. On the **Actions** page, select one or more stores and click **Log into Shopify**. Starting with v1.7.2, login opens the first selected store in the list. For earlier versions, select one store for login. Finish login/MFA in the separate local browser. Open the expected store, then click **Save login** in the app.
5. Select the stores to inspect and click **Read current templates**. Open **local records**, find the recorded run folders, and compare full captures with Shopify. Read does not change any notification.
6. Return to **Email templates** and check **I have read and reviewed…** and **Allow this app to save…**, then click **Save templates**. Return to **Actions**, select the intended stores, click **Update selected stores**, and review the confirmation listing the target stores before continuing.
7. Watch progress and Recent jobs. Originals are backed up before editing. The existing behavior skips persisted readback after Save: a completed save is unverified. Review the resulting subject, body and preview in Shopify during the pilot.

All selected notification types apply to each selected store. You may choose any subset of saved stores for a job. Store and notification changes reset update approval. Source imports turn off updates until you enable them again. The catalog exposes 62 available entries in the supplied categories, including the original two. Expand a category to select an entry, enter its subject and choose its body file. New entries are unselected by default. Read each new type on a test store before enabling writes. Routes come from the supplied admin URLs; exact headings and editor compatibility have not been validated on live Shopify. The POS Email and SMS receipts entry preserves exactly `?receipt=order`; other query parameters are rejected. It does not automate a separate SMS control. If this page uses a different editor, the existing guards stop rather than attempting an unsupported write. The 54 original entries are under Customer notifications, retaining their categories. Staff notifications has 7 separate entries; New change request is displayed as unavailable without a route or selectable checkbox. Fulfillment request notifications contains Fulfillment request, using the supplied `/email_templates/fulfillment_request/edit` route. Shared display names across tiers use independent IDs, subjects and body files. The subscription Payment reminder is independent of the Payments category reminder, with separate subjects and body files.

## Jobs and recovery

Stores run sequentially, with a five-second gap between stores and the existing five-second notification interval. A failure stops remaining stores. **Stop after current store** lets the current store finish and skips later stores; it does not interrupt a Save. Closing the app offers to finish the current store before closing. An open login browser can be closed with **Close login browser**.

Failed updates and interrupted jobs block subsequent writes until you review Shopify and local backups, then click **Acknowledge review**. Nothing is replayed automatically. Acknowledging does not undo or repeat changes. For rollback, the original subject/body files and recovery plans remain in each run's store folder; an administrator can restore them using the existing CLI recovery workflow in [CLI.md](CLI.md). There is no desktop rollback button in this release.

Data lives under `%APPDATA%\shopify-notification-rollout\worker-data`, including `settings.json`, managed `config` and `templates`, `jobs.json`, `artifacts`, and `.private`. The recent job view shows the latest 20 jobs; the journal retains 100 and detailed run artifacts are kept separately. Uninstall preserves data and backups.

Shopify session data uses Windows protection through Electron safeStorage when idle. A private working `session.json` exists while an operation runs and is encrypted again afterward. A hard crash may leave that working copy until the next startup. Use a protected Windows account and encrypted disk; mode 0600 alone does not configure Windows ACL isolation. Do not share `.private` or run with a shared Windows account. Session expiry, store permissions and manual Shopify challenges still apply. No CAPTCHA bypass or private API replay is provided.

At startup, locks with a confirmed dead PID are removed; an active or unreadable old lock blocks startup for administrator review. A recorded unfinished standalone job is marked interrupted and blocked for review. Do not delete job history or backups to force a retry.

## Upgrade from the paired desktop pilot

Close the old app/helper before installing 1.7.0. Existing desktop stores, sources, sessions and backups are kept. The old dashboard/computer-name settings are discarded, with a backup in `settings-before-standalone.json`; update approval resets. Settings and sessions in a separate developer checkout are not imported automatically.

The standalone app ignores old pairing credentials. Before retiring the cloud service, revoke old computer pairings through its dashboard and stop any CLI helpers. The web service, broker, VNC and Railway deployment sources have been removed from this project; this change does **not** stop or delete an already deployed Railway service. After confirming the standalone pilot works, stop/delete that service in Railway to avoid ongoing hosting charges. Preserve any cloud records your organization needs first.

## Maintainer commands

```powershell
npm ci
npx playwright install chromium
npm run check
npm run check:desktop
npm test
npm run desktop
npm run package:win
```

The installer is written to `outputs/desktop/Shopify-Notification-Manager-Setup-1.7.0.exe`. Electron and the pinned Playwright Chromium are bundled. No local configuration, actual approved templates, Shopify credentials or artifacts are included. The desktop page has isolated rendering, a narrow local IPC interface and no HTTP listener or remote navigation. The shared browser engine is under `engine/`; the advanced CLI is retained.

`scripts/smoke-desktop.ts` tests the packaged interface with an isolated profile and intercepted synthetic stores, including login, session encryption, multi-store reads/updates, original backups and history. Set `DESKTOP_SMOKE_EXE` to the unpacked app executable. It makes no network requests to real Shopify. Do not use its synthetic confirmation responses for a live run.

This pilot has no automatic updater. Organization signing, publisher identity and icon, clean-machine standard-user validation and dependency security review remain release work. Previously reported advisories in Zod 3 and packaging dependencies remain documented; the runtime major version was retained for compatibility. Recalibrate UI selectors after Shopify changes. Use the workflow only within your organization's authorized Shopify access and applicable agreements.

Version 1.7.0 fixes bundled-browser initialization before Playwright loads. The Windows installer is `Shopify-Notification-Manager-Setup-1.7.0.exe`; MacBook builds and verified native test results are described in [MACOS_DESKTOP.md](MACOS_DESKTOP.md).


## Version 1.7.1 — template body import fix

[Release 1.7.1](https://github.com/DarrenWangJianwei/Shopify-Email-Notifications-Bundle-Operation/releases/tag/desktop-v1.7.1) fixes the Save templates / Choose body file deadlock. Choose a body file with unsaved template subjects/selections; those drafts remain intact after import, cancellation and invalid file errors. Template edits clear update approval, and incomplete drafts can be saved without enabling Shopify updates. Complete source and review requirements still apply before writes. Store changes must still be saved on step 1.

Close the app before installing the new version over the existing app. Its settings/backups use the same application-data location. Native Windows, Apple Silicon and Intel packaged builds passed the existing app/browser smoke check plus the new file-import regression check in run 48421844606; no live Shopify access was used. Mac installers are Developer ID signed and Apple notarized. Windows remains unsigned.
