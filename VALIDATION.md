# Standalone desktop validation

The desktop now runs the shared Shopify engine directly, with no HTTP listener, broker, pairing or Railway dependency. Type checks, local engine tests and standalone controller tests cover full document editing, route guards, backups, serial jobs, stopping between stores, failure blocks and interrupted-job reconciliation.

The packaged Windows UI smoke test uses an isolated profile and intercepted synthetic Shopify store pages. It verifies local login, encrypted idle sessions, multi-store reads and updates, original backups and local history. All browser requests are intercepted; no live Shopify credentials or stores are used.

Signing and clean-machine validation remain release requirements. The default update behavior intentionally skips persisted post-save verification. Run a reviewed Shopify pilot before a fleet rollout. The removed website's old tests are no longer part of the suite; corresponding browser-engine tests have been retained under the engine directory.

Version 1.2 packaged UI testing also verifies separate workflow pages, automatic navigation to monitoring for Read/Update, preservation of form inputs between pages, and actual completed-store progress at 50% and 100% for a two-store fixture run. No live Shopify requests were made.

Version 1.3: 22 tests pass. The catalog contains all 28 supplied entries with unique IDs, store-specific paths and guarded headings. Tests cover preservation of existing subjects and rejection of unknown or changed receipt queries. Packaged fixture tests verify grouped UI selection, automatic review reset, and multi-store reads for Draft order invoice and Email and SMS receipts (`?receipt=order`). These are synthetic fixtures; live headings and special POS editor compatibility remain unverified.

Version 1.4: all 22 tests pass with 54 catalog entries. Checks verify 6 return/cancellation, 10 account/outreach and 10 subscription entries, unique IDs and separate order/subscription Payment reminder subjects and routes. The packaged interface fixture test reads Return created, Customer account invite and Subscription Payment reminder on two simulated stores. Existing subject persistence, local updates, backups and progress checks remain included. Live Shopify headings/editors remain subject to Read calibration.

Version 1.5: all 22 tests pass for 61 available entries (54 Customer, 7 Staff). Tests exclude unavailable New change request from selectable IDs and verify independent customer/staff subscription subjects and routes. The packaged UI check verifies all three top-level tiers, the empty Fulfillment request tier, and multi-store reads of customer New subscription order alongside staff New order, New subscription order and Payment failure on intercepted fixture pages. No live Shopify access was used; exact live headings and editor controls still require Read review.

Version 1.5.1: all 22 tests pass with 62 available entries (54 Customer, 7 Staff, 1 Fulfillment request). The packaged interface check verifies the new entry is initially unselected and reads Fulfillment request on both simulated stores using the supplied route. No live Shopify requests or changes were made; live heading/editor compatibility still requires Read review.

Version 1.6: desktop type checking and packaged interface checks pass for four pages: Stores Configuration, Email templates, Actions and Monitor process. Checks verify template tiers are hidden on the store page, scoped store saves preserve template drafts, selections persist through navigation, and Read/Update open step 4 with real completed-store progress. Existing simulated login, encrypted idle sessions, multi-store updates, backups and fulfillment reads remain verified. No live Shopify requests were made.
