# Next steps for bkstr-9975

The code now supports your direct editor route and CodeMirror. The adapter always opens the configured editor URL directly; `adapter.edit` has been removed. The configuration uses `bodyType: "codemirror"`. The invalid `[exact=true]` selector suffix was removed; heading text is still checked exactly in code. Your operator and templates were preserved.

1. The custom `authorization` field has been removed from both configs and validation. No reference, email address or token is required by the project. Shopify terms and your organization’s permissions still apply independently of configuration.
2. Keep `adapterValidated: false`. Close other automation/browser runs. After the authorization prerequisite is met, run:

   ```powershell
   npm run cli -- login config/local.json
   npm run cli -- calibrate config/local.json pilot
   ```

3. Complete SSO/MFA manually during login. Calibration selects and copies the body through CodeMirror's DOM copy handler but does not fill or save fields. It dispatches synthetic clipboard events scoped to the editor; it does not use the system clipboard or inspect private editor state. Some Shopify/editor versions may reject these events; this is an intentional stop condition, not a reason to bypass checks.
4. Calibration writes the exact captured subject/body to `artifacts/<run>/bkstr-9975/order-confirmation.subject.txt`, `.body.liquid`, and `.calibration.json`. Protect these files. Compare the complete body against a manual Select All / Copy from Shopify, including final lines, Unicode, blank lines and trailing newline. Two stable reads alone do not establish completeness. Check the subject as well. The generated subject ID `P0-0` and store-domain selector still need live confirmation.
5. Only after the manual read comparison and selector checks succeed, mark `adapterValidated: true`. This is a human attestation, not a flag the program sets automatically. Create a NEW dry-run plan after changing the flag. On this test store, rehearse reviewed deployment, fresh verification, Preview/test-email review and rollback before any wider rollout. The write path now checks the full in-editor subject/body before clicking Save and waits for the observed Save bar button to disappear; actual server persistence is checked by reopening the editor.

```powershell
npm run cli -- plan config/local.json pilot
# Review the generated plan, then use its printed path and approval hash:
npm run cli -- deploy config/local.json artifacts/RUN/plan.json REVIEWED_SHA256
npm run cli -- verify config/local.json artifacts/RUN/plan.json
```

Use LF line endings for the body template and no unintended trailing newline in the subject. CodeMirror can normalize CRLF to LF; exact readback detects that and stops before saving. It never silently normalizes your approved template. If Save remains visible, disappears with an error, or the server read differs, stop and reconcile using the original plan/backups.

For the fleet, configure each store handle and notification routes. Storefront domain fields and domain checks have been removed. Exact Shopify admin origin/store path and notification headings are still checked. Keep CodeMirror concurrency at 1. Old plans must be regenerated after configuration changes.

Local checks: `npm run check` and `npm test`. The tests now include a real virtualized CodeMirror fixture with 4,000 lines, exact whitespace/Unicode, direct navigation, save/reload, rollback, readback rejection and store URL/title checks. Every fixture request is intercepted locally; none contacts Shopify. Install Chromium using `npx playwright install chromium` if needed. Live pilot validation is still pending.
