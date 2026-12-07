# Standalone desktop validation

The desktop now runs the shared Shopify engine directly, with no HTTP listener, broker, pairing or Railway dependency. Type checks, local engine tests and standalone controller tests cover full document editing, route guards, backups, serial jobs, stopping between stores, failure blocks and interrupted-job reconciliation.

The packaged Windows UI smoke test uses an isolated profile and intercepted synthetic Shopify store pages. It verifies local login, encrypted idle sessions, multi-store reads and updates, original backups and local history. All browser requests are intercepted; no live Shopify credentials or stores are used.

Signing and clean-machine validation remain release requirements. The default update behavior intentionally skips persisted post-save verification. Run a reviewed Shopify pilot before a fleet rollout. The removed website's old tests are no longer part of the suite; corresponding browser-engine tests have been retained under the engine directory.
