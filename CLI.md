# Advanced CLI and recovery reference

The desktop app is the primary interface. This reference is for maintainers and recovery.

# Native Shopify notification rollout

Editable Node.js / TypeScript / Playwright implementation. **Not validated against your Shopify admin. Do not launch against production until the authorization and adapter calibration below are complete.** No public notification-editing API is assumed; this uses visible admin controls only, with no private endpoint replay, credentials automation, CAPTCHA bypass, or stealth plugins.

## Before using Shopify

Shopify's [Terms of Service](https://www.shopify.com/legal/terms) restrict automated access. Organization ownership and staff permissions alone do not establish permission for browser automation. Ask your Plus/Enterprise account team for a supported organization-wide deployment mechanism first. Obtain written authorization or applicable contractual coverage for this specific UI workflow, stores, rate, operator, and duration before running even login or dry-run. The project does not collect or validate an approval reference; resolve applicable permissions through your organization’s normal process. If Shopify does not authorize the workflow, use an approved manual process or Shopify-assisted service instead.

Shopify documents editing subject/body under Settings > Notifications > notification > Edit code in [its help center](https://help.shopify.com/en/manual/fulfillment/setup/notifications/customizing-notification-template). That page also describes preview and test email. This project deliberately does not claim a stable automation contract for that interface.

## Install

Use Node 22+ and npm on a controlled workstation with disk encryption. From this project directory:

```sh
npm ci
npx playwright install chromium
npm run check
npm test
```

Dependencies have explicit versions and a supplied package-lock.json. Use `npm ci` on deployment hosts. Review dependency security and Playwright updates and recalibrate before upgrading. The supplied version is a reproducible starting point, not a claim of current security certification.

## Single-command update (no separate plan required)

After login and adapter calibration, edit your local subject/body files, save them, and run:

```powershell
npm run cli -- update work/cli/config/local.json pilot
```

This reads the configured template files once, backs up the live Shopify subject and complete body, then writes the replacements. It records the source snapshot, originals and audit in a new artifacts directory automatically. A backup failure stops before editing fields. Already-matching templates are backed up and skipped. Files changed during a run do not change that run's snapshot; run again to use the new files. Selected stores run sequentially and retain rate/circuit-breaker and pilot gate checks.

By default `update` skips the post-save persisted readback, as requested. In-editor content readback before Save, store URL/title guards, and the Save-bar completion wait remain. A saved entry is recorded as unverified; no save is automatically retried. Optional post-save verification:

```powershell
npm run cli -- update work/cli/config/local.json pilot --verify
```

The automatically generated `plan.json` is a recovery/verification record, not a prerequisite. You can pass it to the existing `verify` or `rollback-plan` command later. Each template also gets `.backup.json`, `.before.subject.txt`, `.before.body.liquid` and a compatible `.recovery-plan.json` BEFORE writing, so recovery remains possible if a later template fails and no combined plan/receipt is produced. Do not delete interrupted run records. `release.json` captures the replacements. Existing two-step plan/deploy commands remain available below. Unverified updates cannot satisfy fleet pilot sign-off until separately verified.

Login and the read-only `calibrate` command are permitted with `adapterValidated: false`. All planning, verification and deployment commands still require true. See [CALIBRATION.md](CALIBRATION.md) before changing that flag.


## Private CLI workspace

Run these commands from the repository root when the advanced CLI is needed. The desktop app does not use these files.

```powershell
New-Item -ItemType Directory -Force work/cli/config, work/cli/templates
Copy-Item docs/examples/cli.config.json work/cli/config/local.json
Copy-Item docs/examples/order-confirmation.subject.txt work/cli/templates/
Copy-Item docs/examples/order-confirmation.liquid work/cli/templates/
```

Replace every placeholder before using the CLI. Its settings, session and run records stay under ignored `work/cli/`. The checked-in examples contain no approved production templates. Paths in commands below are relative to the repository root.

## Configure and calibrate

1. Create a private CLI workspace using the commands below, then edit `work/cli/config/local.json`. Replace every placeholder, set the operator, and assign a unique version for each approved release. Configuration paths for template files are relative to the CLI data directory (`work/cli`, the parent of its config directory).
2. Inventory all stores explicitly; never discover stores from an unreviewed account list during deployment. Each `id` is the exact admin store handle. Each store has a `wave` and a map from logical notification ID to the exact notification detail pathname observed in that store. Routes may use `/store/<id>/settings/notifications/...` or `/store/<id>/email_templates/<notification>/edit`. The store prefix is always checked. Do not guess Shopify notification slug mappings. Include order confirmation, shipping confirmation/update, cancellation, refund, and every other notification required as separate entries in `templates`, route maps and title guards.
3. Replace template files with your complete reviewed Liquid/HTML and subjects. The example is intentionally unusable. Files are loaded exactly, including trailing newline. Do not append a newline to a subject unless intended. All selected stores receive identical source; branding and Liquid may still render differently per store.
4. On an authorized test store, inspect visible controls using Playwright Inspector or browser accessibility tools. Configure the exact notification titles and editor selectors. The adapter checks the Shopify admin origin, exact configured store/editor pathname and notification heading. It does not match a storefront domain. Set `adapterValidated:true` after calibration.
5. The adapter supports INPUT subjects with either TEXTAREA bodies (`bodyType: "textarea"`) or CodeMirror 6 contenteditable bodies (`bodyType: "codemirror"`). Every configured route must open the editor directly. The adapter does not click Edit code and has no `edit` configuration field. CodeMirror uses Select All plus synthetic DOM copy/paste events handled by the editor to serialize and replace the full document, without the OS clipboard or private model access. Unsupported or unhandled events stop the operation. CodeMirror concurrency must be 1. See [CALIBRATION.md](CALIBRATION.md) for your pilot configuration and read-only calibration commands.

The configuration is strict, rejects placeholders and duplicate IDs, and caps concurrency at 2. Start at 1. `intervalMs` is a global minimum between scheduled navigation jobs and post-save verification navigations (minimum 3 seconds); it is not a limit on Shopify's background requests or every click. Confirm acceptable pacing with Shopify. Each template runs sequentially within a worker, with no automatic write retry. A failure stops new work; an already active worker may finish its current operation.

## Authorized authentication

Use a named, least-privileged staff identity with access to the approved stores and notification settings. Confirm sender email and other Shopify prerequisites. Do not share owner accounts or use access tokens as browser sessions. Apply a restrictive OS ACL to `work/cli/.private/` and `work/cli/artifacts/` before login (POSIX mode arguments alone do not enforce Windows ACLs). Limit access to the operator and recovery custodians.

```sh
npm run cli -- login work/cli/config/local.json
```

A headed browser opens. Complete SSO and MFA yourself, verify the intended organization, then press Enter in the terminal. The session is stored in `work/cli/.private/session.json`; it is a bearer credential. Never commit, upload, email or log it. Use short-lived sessions, sign out/revoke and delete the local file after the change window. Session expiry or a challenge stops a run; log in again manually. Some SSO providers need sessionStorage or a managed browser arrangement not supported here; validate authentication persistence on the test store rather than exporting browser profiles. Do not run unattended if your organization's identity policy requires attended use.

## Dry-run, review, deploy and verify

Freeze manual notification edits during the change window. Planning navigates and reads but never fills or saves. All commands hold an exclusive workstation lock under `work/cli/.private/`; use one deployment host for this organization. This is not a distributed lock. If a process dies, reconcile its audit and actual stores before removing the lock.

```sh
npm run cli -- plan work/cli/config/local.json pilot
```

The command prints an artifact directory, a `plan.json` path and approval SHA256. Each plan embeds exact before/target content and hashes the parsed configuration. Every template also has an exclusive, fsynced backup. Review actual before/target text with a trusted local diff viewer; protect output because Liquid may contain store-specific or sensitive literals. Archive backups and plan to encrypted, access-controlled durable storage and verify recovery access before deploy. Local disk alone is not disaster recovery.

```sh
npm run cli -- deploy work/cli/config/local.json work/cli/artifacts/RUN/plan.json REVIEWED_SHA256
npm run cli -- verify work/cli/config/local.json work/cli/artifacts/RUN/plan.json
```

Replace RUN and REVIEWED_SHA256 with the printed values. The hash is a review gate, not a digital signature or independent proof of authorization. Use a second reviewer/change ticket in your release process. Config must remain identical from plan to deploy/verify/rollback; archive the release config with the artifacts. Changing routes, pacing or scope requires a fresh plan and review.

Deploy re-reads each editor. If already at target it records success without saving; if different from both original and target it stops for conflict review. Before saving it writes another durable backup and audit intent. After saving it navigates back and compares exact persisted subject and body. Shopify normalization, partial saves or stale reads fail closed. No automatic newline/HTML normalization hides changes. There is no UI compare-and-swap: the read/write race cannot be eliminated, so the edit freeze is required. The adapter verifies the full in-editor content before Save, waits for the Save button to disappear, then reopens the page to check persisted content. A timeout is an uncertain outcome requiring reconciliation. Use LF body files; newline transformations fail exact readback before saving.

`verify` never fills or saves. Successful deploy/verify creates `receipt.json`; the audit is structured JSONL with timestamps, operator, store, notification IDs and hashes. No screenshots, HAR, trace, cookies or template bodies are logged in the audit. Plan and backup files do contain full template content. The audit is local and mutable; copy it to your organization's append-only audit storage if required. Use a dedicated host, enforce retention, and preserve failed/uncertain run artifacts.

## Pilot and waves

### Optional deployment without post-save readback

```sh
npm run cli -- deploy work/cli/config/local.json work/cli/artifacts/RUN/plan.json REVIEWED_SHA256 --skip-post-save-verify
```

This flag skips only the navigation/readback after Save. The approved plan, baseline conflict check, backup, store/title checks, in-editor content readback before Save, and wait for Save-bar completion remain. It does not force a rewrite when live content already equals the target. A completed run records `verified: false` in its receipt and `completed_unverified` in the audit, even though `success: true` means the command completed. It cannot establish pilot success for wider rollout. Run `verify` separately when wanted and use that verified receipt for pilot sign-off; older receipts without an explicit `verified: true` also require a fresh verify. No save is automatically retried. After manual Shopify edits, generate a fresh plan rather than bypassing conflict checks.


Use 1–3 representative pilot stores, including distinct locale/branding and fulfillment setups. First rehearse deploy and rollback on a nonproduction store. After pilot source verification, manually review Shopify Preview and send authorized test emails to an internal mailbox. Check subject rendering, links, images, taxes/currencies, discounts, pickup/shipping splits, partial fulfillment, cancellation and refund cases as applicable. Liquid source equality does not establish Liquid correctness, rendered correctness, deliverability or coverage of translated notifications. Translations, SMS, marketing automation and logos/colors are outside this tool's scope.

After pilot validation, create `work/cli/.private/pilot-VERSION.json` (substitute configuration version):

```json
{
  "version": "notifications-2026-11-12-v1",
  "configHash": "COPY configHash FROM SUCCESSFUL PILOT receipt.json",
  "reviewedBy": "Release reviewer / change ticket",
  "evidence": "Internal preview and test-email review evidence reference",
  "successReceipt": "work/cli/artifacts/PILOT_DEPLOY_RUN/receipt.json"
}
```

Receipt path is relative to the working directory. The gate checks a successful pilot deploy receipt, matching version and config hash; it does not validate your human evidence or prevent malicious local tampering. Only trusted operators may write this directory. Choose all wave assignments before the pilot because config hashing covers the full inventory. Plan and deploy wave `wave-01` (e.g. 10 stores), then 25, 50 and subsequent bounded batches after review. Run commands separately for each wave; no automatic fleet-wide promotion. Monitor access challenges, UI drift and rendering feedback. Bulk native UI editing has no transactional all-store commit.

## Failure, resume and rollback

401/403/429 from the admin origin opens the circuit breaker. Selector, store URL, title, authentication, drift or verification errors stop scheduling. There is no blind retry/backoff loop against access controls or rate limits. Honor Shopify guidance/Retry-After, investigate, then resume explicitly. The process exits nonzero on failure. An in-flight save may have persisted even if no receipt exists: reconcile every write_intent without verified against the actual store before resuming. Re-running the same reviewed plan skips exact targets and rejects unrelated edits. Preserve the original backups.

```sh
npm run cli -- rollback-plan work/cli/config/local.json work/cli/artifacts/ORIGINAL_RUN/plan.json
npm run cli -- deploy work/cli/config/local.json work/cli/artifacts/ROLLBACK_PLAN_RUN/plan.json REVIEWED_ROLLBACK_SHA256
npm run cli -- verify work/cli/config/local.json work/cli/artifacts/ROLLBACK_PLAN_RUN/plan.json
```

Rollback planning is local and swaps each exact original and deployed template. Review it like a deploy. It restores only when the live content is exactly the deployed target, skips already-original content, and rejects intervening edits. For a partially completed rollout this safely restores changed entries and skips untouched entries. Do not overwrite a newer human edit; resolve with the store owner and a new reviewed plan. Do not use Shopify “revert to default” as rollback: originals may be customized. Rollback does not retract already-sent emails or undo rendering side effects. It creates its own backups/audit and needs no pilot gate because it is an incident recovery path.

## Limits and extension points

The project is an operational baseline requiring live calibration, not a prevalidated Shopify integration. Tests cover conflict/idempotency decisions, exact hashes, backup overwrite protection and configuration guards, plus a real local CodeMirror fixture for virtualized full-document reads, writes, save/reload and rollback. They do not prove Shopify authentication, live editor compatibility or rendered-email correctness. Complete the read-only calibration and nonproduction rehearsal in CALIBRATION.md, then human pilot review before fleet rollout. For stronger governance, add signed plans/receipts, remote append-only audit, a central deployment lease and organization-specific change approvals.

The former custom `authorization` configuration field has been removed. It was bookkeeping, not Shopify authentication or a reliable permission check. Remove it from older configs. This schema change changes configuration hashes; regenerate plans and pilot sign-offs rather than reusing older ones.

Store template paths may omit the store prefix: `"order-confirmation": "/email_templates/order_confirmation/edit"`. The configuration loader prepends `/store/<id>` separately for each store and validates the resulting route. Existing full paths are also accepted. Both forms produce the same effective configuration hash.

Domain checks have been removed: do not include store `identityText`, `adapter.identity` or `adapter.identityText`. The adapter checks the exact Shopify admin origin, store/editor pathname and notification heading before editing and before saving. Config changes invalidate old plan hashes; use a new plan for plan-based commands.

## Artifact folders by store

Each new run groups template-specific files by store:

```text
work/cli/artifacts/<run>/
  9975-p3-qa-store-2/
    order-confirmation.backup.json
    order-confirmation.before.subject.txt
    order-confirmation.before.body.liquid
    order-confirmation.recovery-plan.json
    shipping-confirmation.backup.json
    ...
  bkstr-9916/
    ...
  bkstr-9975/
    ...
  audit.jsonl
  plan.json
  receipt.json
  release.json
```

The store folders also hold calibration and plan/deploy backups. Shared records stay at run level. Recovery plans can still be supplied directly to rollback-plan using their new paths. Existing run records are left in their original layout.
