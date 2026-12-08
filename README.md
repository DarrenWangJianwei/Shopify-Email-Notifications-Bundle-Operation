# Shopify Notification Manager

Standalone Windows desktop application for updating approved native Shopify notification subject and Liquid/HTML body templates across selected stores.

Install the latest executable in `outputs/desktop`, then follow [Windows setup and operation](WINDOWS_DESKTOP.md). Users do not need code, Node.js, a website, Railway or pairing. Shopify login, reads, update controls, progress and history are in the app. Templates, sessions and backups remain on the computer.

The desktop catalog contains 62 available notification entries: 54 Customer notifications, 7 Staff notifications and 1 Fulfillment request notification; New change request is unavailable. New types require read/review on a test store before use; the POS receipt page may require a separate adapter if its editor differs. It retains route/title guards, complete CodeMirror reads/writes, backups before edits, serial execution and explicit opt-in for updates. Saves are unverified by default; review pilot results in Shopify.

For maintainers: `npm ci`, `npx playwright install chromium`, `npm run check`, `npm run check:desktop`, `npm test`, `npm run desktop`, and `npm run package:win`. See [CLI.md](CLI.md) for the retained advanced CLI and recovery process. This is an unsigned pilot release, with signing and security release review still outstanding.

The former web service has been removed from this repository. Existing Railway deployments are not automatically stopped by this change; see the migration instructions before retiring them.

Version 1.7.0 MacBook pilot installers have been built and tested on native Apple Silicon and Intel runners. See [MACOS_DESKTOP.md](MACOS_DESKTOP.md) for Mac runner build status, pilot signing limits and distribution instructions.
