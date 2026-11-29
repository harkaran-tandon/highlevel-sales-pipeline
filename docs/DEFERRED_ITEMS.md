# Deferred items and Phase 11.1 decisions

This register records why work was deferred, its product value, implementation complexity and risk, the decision made, and current status. These are implementation decisions and limitations, not additional assignment requirements.

## Empirical calibration of synthetic data

- **Original reason for deferral:** No representative production CRM dataset or verified customer-distribution research is available for this take-home project.
- **Value:** Empirical calibration could make workload, follow-up, age, and deal-value distributions more representative of a real sales organization.
- **Complexity:** High without approved, privacy-safe data and an agreed measurement methodology.
- **Decision:** Use seeded weighted cohorts to provide varied, repeatable workflows while preserving the required dataset size and stage totals. Treat all generated records as illustrative; do not present their distributions as customer behavior or a forecast.
- **Status:** Weighted synthetic cohorts and deterministic distribution tests are implemented. Empirical calibration remains deferred.

## Bulk operation cancellation and resume

- **Original reason for deferral:** The bounded worker queue could not safely stop midway without distinguishing queued, in-flight, and settled records. Aborting an API promise would not undo a commit that had already happened.
- **Value:** Lets users stop a long bulk job without hiding partial outcomes or implying that requests already sent were cancelled.
- **Complexity:** Medium. The queue must stop dispatching synchronously, settle active batches, release locks for untouched records, and keep progress counts accurate.
- **Risks:** An interrupted request may already have committed; restarting it with a new payload or rebased version could duplicate or overwrite work.
- **Decision:** Implement Stop after current requests and Resume not-started. Resume uses only original, never-submitted request snapshots, operation IDs, and expected versions. A concurrent change is reported as a conflict. In-flight requests are never aborted.
- **Status:** Implemented and covered by deterministic store tests, including a teammate version change before resume and stopping a resumed Undo without stranding move work. A real-latency browser run also stopped and resumed a 6,000-record operation; see [ENGINEERING_AUDIT.md](./ENGINEERING_AUDIT.md).

## Lost individual save responses

- **Original reason for deferral:** The fake API returned reliable in-process outcomes; modeling a response lost after commit required an explicit uncertain state and safe idempotent recovery.
- **Value:** Demonstrates that a client timeout does not imply a failed server commit and prevents unsafe blind retries.
- **Complexity:** Medium. The API must retain the successful result, the UI must not offer Revert, and retry/event reconciliation must avoid duplicate commits or Undo entries.
- **Risks:** Treating uncertainty as failure could issue a second logical save; expiring the remembered result too soon could defeat replay safety.
- **Decision:** Add deterministic one-shot controls for individual and bulk successful saves. Individual outcomes emit `uncertain_outcome`; bulk outcomes expose per-record uncertain results and reconcile through same-ID replay. Bulk replay does not create new operation IDs or commits.
- **Status:** Individual and bulk paths implemented and tested; bulk lost-response browser reconciliation was verified in the integrated browser.

## Idempotency retention

- **Original reason for deferral:** The first bounded cache used a 2,000-operation default, chosen to limit memory without examining the maximum 50,000-record bulk workflow.
- **Value:** Replaying a committed operation must not commit it twice, especially while a response is known to be missing.
- **Complexity:** Low to medium. Capacity and eviction behavior must be reconciled with bulk size and uncertain operations.
- **Risks:** A too-small cache can evict a successful bulk operation before the largest job is retained; evicting an unconfirmed response makes safe recovery impossible.
- **Decision:** Raise settled, unpinned operation retention to 50,000 IDs, enough for one maximum-size bulk snapshot. Pending operations and successful operations with unconfirmed dropped responses stay protected and can temporarily exceed the capacity; event acknowledgment or same-ID replay releases the pin. Old confirmed IDs may eventually be evicted, and the API does not claim indefinite deduplication.
- **Status:** Implemented. Capacity remains bounded for normal completed work; the application store allows only one unresolved operation per deal.

## Persistence across refresh

- **Original reason for deferral:** The authoritative fake API and its versions are in-memory only and reset on page initialization.
- **Value:** Would preserve work, recovery controls, and user context after a reload.
- **Complexity:** High without a real backend; client-only persistence would need coordinated persistence of server records, versions, mutation history, and recovery state.
- **Risks:** Restoring client state without the matching authoritative version could show unsaved or stale data as committed.
- **Decision:** Keep persistence deferred until there is a durable authoritative source and a complete recovery contract. Do not persist only the client store.
- **Status:** Implemented for authoritative changed records, operation outcomes, client recovery state, simulator settings and bulk recovery snapshots using native IndexedDB. Restored bulk states are reconciled rather than presented as active coordinators. Refresh persistence is explicitly unavailable in temporary mode; incompatibility and reset behavior are documented in [PERSISTENCE_RECOVERY.md](./PERSISTENCE_RECOVERY.md).

## Cross-tab synchronization

- **Original reason for deferral:** Tabs have independent in-memory API instances and no shared authoritative service.
- **Value:** Could make updates visible across multiple tabs for one user.
- **Complexity:** High if correctness is required; message delivery, ordering, reconnect, and authoritative version checks need a common source of truth.
- **Risks:** `BroadcastChannel` alone can mirror stale snapshots and imply collaboration or concurrency guarantees that do not exist.
- **Decision:** Do not add client-only cross-tab synchronization. Revisit with shared authoritative state or a real service.
- **Status:** Deferred; teammate simulation is limited to one in-page instance. Native IndexedDB is browser-local, and independent tabs are not synchronized or presented as collaborative writers.

## Full assistive-technology validation

- **Original reason for deferral:** Automated browser and keyboard tests cannot substitute for testing actual screen readers and platform/browser combinations.
- **Value:** Finds announcement, focus, and interaction gaps that semantic markup checks do not detect.
- **Complexity:** Medium; requires a manual test matrix and access to supported assistive technologies.
- **Risks:** Reporting automated accessibility checks as full compatibility would overstate validation.
- **Decision:** Preserve semantic controls and keyboard coverage, but keep the compatibility claim explicitly limited until manual testing is performed.
- **Status:** Deferred; a full screen-reader/assistive-technology audit has not been completed.
