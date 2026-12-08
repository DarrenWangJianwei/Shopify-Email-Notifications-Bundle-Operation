# Browser editor calibration

The desktop app's **Read current templates** action reads the selected stores and notification types without saving changes. Compare each captured subject and complete Liquid/HTML body with a manual copy from Shopify before enabling updates. Check the final lines, blank lines, Unicode and trailing newline; matching character counts alone do not establish completeness.

Read a newly added store or notification on a test store first. Exact Shopify headings and editor controls can change. The adapter opens the editor directly, checks its store route and notification heading, and reads the full CodeMirror document through editor copy/paste events. Unsupported controls stop the operation.

For advanced CLI use, follow [private workspace setup](CLI.md#private-cli-workspace), then run:

```powershell
npm run cli -- login work/cli/config/local.json
npm run cli -- calibrate work/cli/config/local.json pilot
```

Complete login, SSO and MFA manually. Keep `adapterValidated: false` until the manual read comparison succeeds; setting it to true is a human attestation. Review calibration files under `work/cli/artifacts/<run>/`. Rehearse writes, persisted verification, Preview/test-email review and rollback on a test store before broader rollout. Calibration itself performs no saves.

The installed desktop app's runtime data is stored under its own application-data folder, separate from this developer CLI workspace. Use its backup-opening action to locate desktop run records.
