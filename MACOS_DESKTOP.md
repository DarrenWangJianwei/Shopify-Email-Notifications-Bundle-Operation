# MacBook installer builds

MacBooks run macOS; this is not an iPhone/iPad iOS app. The same desktop workflow can be packaged as a DMG for a MacBook. Two separate builds bundle the matching Electron runtime and Playwright Chromium:

- `mac-arm64.dmg`: Apple Silicon (M-series chip).
- `mac-x64.dmg`: Intel processor.

Check **Apple menu > About This Mac**: Chip identifies Apple Silicon; Processor identifies Intel. No Node, code checkout or separate browser is required on an end user's computer. Shopify login and approved template sources are still required, and Windows sessions/settings are not included in the installer.

## Build status and distribution

Version 1.7.0 was built and tested successfully on native Apple Silicon and Intel runners in [the verified GitHub Actions run](https://github.com/DarrenWangJianwei/Shopify-Email-Notifications-Bundle-Operation/actions/runs/48001178576). Both jobs passed type checks, all 22 tests, ad-hoc signature checks and packaged-app tests with an empty external browser cache. This verifies the CI-built pilot, not real Shopify editor compatibility or trusted distribution. Mac packaging, runtime and signing checks were performed on the Mac runners, not on Windows. The build uses explicit ad-hoc signing and disables notarization/hardened runtime for a development pilot. This is not a trusted, notarized company release. macOS Gatekeeper or your organization's policies may block it on another computer. For normal manager distribution, configure Developer ID signing, appropriate entitlements/hardened runtime, and Apple notarization with your organization's Apple Developer credentials. Do not place certificates, passwords or API keys in the repository or disable macOS protections to distribute this pilot.

## GitHub build

`.github/workflows/mac-desktop.yml` runs separate native architecture jobs: Apple Silicon on `macos-15`, and Intel on `macos-15-intel`. It can be run manually after the workflow is available on the default branch. Isolated `codex/mac-installer-*` build branches also trigger it on push. It installs pinned dependencies and native Chromium, checks types/tests, builds a DMG, verifies its ad-hoc signature, and exercises the packaged app using intercepted synthetic stores. Real Shopify credentials and stores are never used. Installers are uploaded only after checks pass, with architecture-specific artifact names and SHA256 files. No public GitHub Release is created.

Download the appropriate artifact from the completed workflow run. The DMG filename includes the version and architecture, e.g. `Shopify-Notification-Manager-1.7.0-mac-arm64.dmg`. After an approved build is available, open its DMG and drag **Shopify Notification Manager** to **Applications**, then launch it from Applications. Manager computers need no development tools. A clean real-Mac installation/pilot must still be reviewed before broader distribution; a CI smoke test is not a Gatekeeper/notarization approval.

## Build locally on a Mac (maintainer only)

```sh
npm ci
npx playwright install chromium
npm run check
npm run check:desktop
npm test
npm run package:mac
```

The command defaults to native architecture. `npm run package:mac -- arm64` requires native Apple Silicon Node; `npm run package:mac -- x64` requires native Intel Node. Cross-architecture browser mixing is rejected. Do not build both architectures from one cached browser directory or use the Windows Chromium bundle.

Output is under `outputs/desktop`. The generated `.desktop-browsers` staging directory is safely rebuilt with the host browser and a platform/architecture manifest. Mac framework symlinks are preserved. No user settings, templates, session data, artifacts or local configuration are packaged.

## Local data and Keychain

On macOS the app uses Electron's per-user Application Support directory (normally `~/Library/Application Support/shopify-notification-rollout/worker-data`). Login encryption is backed by the macOS Keychain. A Keychain access prompt may require the local user's approval. The existing working session file is restored only during browser operations and encrypted again afterward. Do not copy Windows-encrypted session files to a Mac; log in separately on that computer. Store and notification changes still reset update approval. Read/review new templates on a test store before enabling updates.

The bundled browser is initialized before the Playwright engine is loaded. Packaged smoke tests deliberately point the normal browser cache at an empty directory and assert that the runtime uses `Contents/Resources/playwright`, so successful tests do not accidentally depend on a preinstalled developer browser.

Official references: https://www.electron.build/v26/docs/mac/ and https://www.electron.build/v26/docs/features/multi-platform-build/.

Verified installers are saved locally under `outputs/desktop/mac/` with their SHA256 files. The approved source-only build branch is `codex/mac-installer-170`; the working branch and repository default branch were not changed. The build snapshot excludes Shopify sessions, approved source templates, local configuration and run artifacts. The repository now explicitly uses full peer dependency resolution in `.npmrc` so clean Mac and Windows installs share the same lockfile behavior.
