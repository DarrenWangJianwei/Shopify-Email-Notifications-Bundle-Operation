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

## Signed and notarized builds

The separate `.github/workflows/mac-signed.yml` builds Developer ID signed apps with hardened runtime, notarizes them, checks their team and Gatekeeper acceptance, exercises the signed packaged app and bundled browser, then notarizes/staples the final DMGs. These are untested until credentials are provided and the native jobs succeed. The existing pilot builds/downloads are unchanged.

Add these repository Actions secrets under GitHub Settings > Secrets and variables > Actions:

| Secret | Value |
| --- | --- |
| `MAC_CERTIFICATE_BASE64` | Base64-encoded `DeveloperID-Application.p12` |
| `MAC_CERTIFICATE_PASSWORD` | The P12 Export Password, not the original PEM password |
| `APPLE_ID` | The Apple Developer account email |
| `APPLE_APP_SPECIFIC_PASSWORD` | A newly generated Apple app-specific password for notarization |

Team ID `L5WF4L253J` and signing identity `Jianwei Wang (L5WF4L253J)` are configured in the workflow/profile. They are identifiers, not secrets. Never store a certificate's private key or passwords in source or chat. The certificate alone is insufficient for signing; the P12 must contain its matching private key.

On the MacBook, copy the certificate data directly to the clipboard without printing it:

```sh
cd ~/AppleSigning
base64 -i DeveloperID-Application.p12 | tr -d '\n' | pbcopy
```

Paste into the GitHub secret `MAC_CERTIFICATE_BASE64`. Clear the clipboard afterward with `pbcopy < /dev/null`.

Generate a dedicated app-specific password at https://account.apple.com/ under Sign-In and Security > App-Specific Passwords. This is not your main Apple Account password. Two-factor authentication must be enabled.

After adding all four secrets, trigger the signed workflow on the reviewed `feature/railway` commit using a new `signed-mac-v*` tag (for example, `signed-mac-v1.7.1-test1`). Manual dispatch is also supported when GitHub exposes the workflow on the default branch. Do not trigger on pull requests or grant signing secrets to unreviewed code. Native jobs may need entitlement adjustments for the bundled browser; never disable checks to publish a failing build.

The signed workflow uploads `signed-mac-arm64` and `signed-mac-x64` artifacts after verification. It does not publish a release or alter website links. Test installation on a clean Mac, then publish a new reviewed version and checksums before updating the public downloads. Do not overwrite the old release's installers in place.

Local signed build (maintainer): set `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID` privately, then run `npm run package:mac -- arm64 --signed` (or native `x64`). Without `--signed`, the existing ad-hoc pilot behavior is preserved. A signed build fails early if a required credential is absent.

## Verified Developer ID builds — December 9, 2026

[Signed build run 48414362561](https://github.com/DarrenWangJianwei/Shopify-Email-Notifications-Bundle-Operation/actions/runs/48414362561) completed successfully for both native architectures from commit `d44e481087527ff4c704d13162f0ea72d7dcb997` (tag `signed-mac-v1.7.1-test15`). Installer/app metadata remains version **1.7.0**; the test tag is not a new app release version.

Both jobs passed the archive conversion regression check, exact certificate/password validation, both TypeScript checks, all 22 app tests, Developer ID Application signing with Team ID `L5WF4L253J`, hardened runtime, Apple app notarization, ticket validation, Gatekeeper assessment, packaged synthetic-store/browser checks, and final DMG notarization/stapling. No live Shopify stores were used.

The native macOS checks validate signing/notarization and fixture behavior. A fresh download/install on the recipient's Mac is still the next pilot check. Existing public release assets and website links have not been changed.

Artifacts `signed-mac-arm64` and `signed-mac-x64` contain the DMGs and SHA256 files; Actions artifact retention ends December 23, 2026. Local copies are under ignored `outputs/desktop/mac-signed/`, separate from the old ad-hoc installers.

The original uploaded P12 now matches the locally verified archive (3251 bytes, SHA256 `87c6541ca6802ea44ed5feb10cccc375c92b4b61fe8be0853acf0f5ccc2c51d6`). The runner converts the validated P12 into a temporary Keychain-compatible container with a fresh import password. Private key bytes pass between processes in memory and are erased from the extracted buffer; no plaintext private-key file is written. Temporary files are removed when packaging exits. Homebrew OpenSSL is used consistently on both runners.

## Version 1.7.1 — template body import fix

[Release 1.7.1](https://github.com/DarrenWangJianwei/Shopify-Email-Notifications-Bundle-Operation/releases/tag/desktop-v1.7.1) fixes the Save templates / Choose body file deadlock. Choose a body file with unsaved template subjects/selections; those drafts remain intact after import, cancellation and invalid file errors. Template edits clear update approval, and incomplete drafts can be saved without enabling Shopify updates. Complete source and review requirements still apply before writes. Store changes must still be saved on step 1.

Close the app before installing the new version over the existing app. Its settings/backups use the same application-data location. Native Windows, Apple Silicon and Intel packaged builds passed the existing app/browser smoke check plus the new file-import regression check in run 48421844606; no live Shopify access was used. Mac installers are Developer ID signed and Apple notarized. Windows remains unsigned.
