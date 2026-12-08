# Shopify Notification Manager

Desktop application for updating approved native Shopify notification subjects and Liquid/HTML templates across selected stores. A separate public website distributes the Windows and Mac installers.

## Desktop application

Installers and checksums are available from the [1.7.0 pilot release](https://github.com/DarrenWangJianwei/Shopify-Email-Notifications-Bundle-Operation/releases/tag/desktop-v1.7.0). See [Windows setup](WINDOWS_DESKTOP.md) and [Mac setup](MACOS_DESKTOP.md). Users do not need code, Node.js or a hosting account. Shopify login, templates, settings and backups stay on their computer.

The app contains 62 available notification entries: 54 Customer, 7 Staff and 1 Fulfillment request. New change request is unavailable. It retains route/title guards, complete CodeMirror reads/writes, backups before edits, serial execution and explicit opt-in for updates. Persisted post-save verification is skipped by default; review pilot results in Shopify. Windows builds are unsigned; Mac builds are ad-hoc signed and not Apple notarized.

For development: `npm ci`, `npx playwright install chromium`, `npm run check`, `npm run check:desktop`, `npm test`, `npm run desktop`. Package with `npm run package:win` or the Mac build instructions.

## Public download website

The independent service in `download-site/` has no visitor login and serves no Shopify credentials or store operations. Railway uses branch `feature/railway`, Root Directory `/download-site` and Config File Path `/download-site/railway.json`. See [website deployment](download-site/README.md). The old hosted editor and VNC service are retired.

## Project layout

| Folder | Purpose |
| --- | --- |
| `desktop/` | Desktop interface, settings and operation controller |
| `engine/` | Shared browser worker, sessions and diagnostics |
| `src/` | Shared editor, validation and update logic; advanced CLI |
| `download-site/` | Public installer download website |
| `scripts/` | Packaging and isolated desktop smoke checks |
| `test/` | Automated tests and synthetic fixtures |
| `docs/examples/` | Placeholder examples for optional CLI recovery |
| `outputs/desktop/` | Ignored local installers and packaging output |

The desktop generates its own `config`, `templates`, `.private` and `artifacts` directories under its application-data folder. These runtime folders are not required in the repository root. Generated `work/` and `desktop-dist/` directories are recreated by tests/builds. Browser caches and dependencies remain ignored.

The [advanced CLI and recovery reference](CLI.md) uses an isolated, ignored `work/cli/` workspace. No production templates, sessions, local store lists or run backups should be committed. See [validation notes](VALIDATION.md) for the limits of synthetic checks.
