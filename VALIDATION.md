# Validation performed

TypeScript strict check and all eleven automated tests passed, including the single-command update and optional post-save verification.

- Baseline-only writes, idempotent resume, rollback direction and drift rejection.
- Exact subject/body hashes including significant whitespace.
- Single-command update backs up before writing; backup failure or concurrent edit prevents writing; already-current content is backed up and skipped. Update defaults to skipping post-save reads and supports explicit verification.
- Deployment skips persisted readback only when explicitly requested; the default still checks and rejects mismatches. Unknown flags and use of the skip flag outside deploy are rejected.
- Exclusive backups preserve original recovery data.
- Login/read-only calibration allowed before validation; deployment stays blocked.
- Direct routes accept only the configured store and reject encoded/traversal/query variants.
- A real local CodeMirror fixture with 4,000 lines verifies offscreen content, Unicode, trailing blank lines, direct editor navigation, full replacement, save/reload and rollback. It also checks failed readback never saves, wrong store URL and wrong notification title block writes, and unhandled copy events fail closed. The heading is inside an open shadow root.

All fixture requests are intercepted locally. No Shopify stores were accessed or modified. Live SSO/MFA, actual Shopify editor events, Save-bar completion and rendered emails still require pilot validation. See CALIBRATION.md.

## Railway proof of concept

- Strict TypeScript check and compiled server build passed.
- All 15 tests passed, including real browser form sign-in, dashboard authentication/expiry, Origin/CSRF checks, artifact access controls, and authenticated WebSocket relay.
- Docker image built successfully. Local container smoke test passed: health endpoint, dashboard login, noVNC connection displaying Shopify sign-in, manual-login cancellation, unauthenticated desktop rejection, and Node running as pwuser.
- No Shopify credentials were entered and no Shopify templates were changed. Railway deployment and authenticated template capture from Railway remain pending account connection and manual sign-in.

## Paired local workers

Strict TypeScript and server build passed. The full suite of 27 tests passed; the affected native-helper and dashboard tests were rerun after interrupted-job handling changes. Tests cover single-use pairing, owner isolation, private bearer credentials, local store allowlists, update opt-in, local backups before saving, native helper polling/revocation, durable claims and no replay across service restart. The browser-free Docker image built and a local synthetic-worker container/restart smoke test passed. No real Shopify session was uploaded and no live Shopify templates were changed. Redeployment and manual local pairing/login are still required.
