# Persistence and recovery design

## Scope

Phase 11.6 adds browser-local durability for the in-memory fake API. It does not add a backend, real collaboration, or cross-tab synchronization.

## Storage

- Native IndexedDB stores the active demo metadata, changed authoritative deals, operation records, client recovery state, and simulator configuration.
- The 50,000-record baseline remains deterministic and is reconstructed from the existing generator.
- Individual mutations persist the changed authoritative deal and successful operation outcome in one `deals`/`operations` transaction before the in-memory API emits a successful response.
- Teammate and reset operations use the same authoritative API map and persist changed records or clear demo stores.
- Persistence failures return a storage-failure outcome rather than a false durable success.

## Initialization

On startup the app:

1. Opens IndexedDB.
2. Validates schema, generator, seed, reference timestamp, and dataset size.
3. Reconstructs the deterministic baseline.
4. Applies only persisted changed deals.
5. Restores operation and client recovery records.
6. Restores regular simulator settings with offline mode forced off.
7. Starts the client store and teammate loop.

An incompatible or unavailable database is surfaced with Retry Storage and Continue Temporarily choices. Temporary mode is explicitly in-memory and is not claimed to survive refresh.

## Recovery

- Pending, failed, conflicted, uncertain, Undo, and bulk state is saved separately from authoritative deals.
- Refresh restores committed results through authoritative versions and operation IDs.
- Refresh does not replay an uncommitted local mutation automatically.
- Bulk jobs retain their immutable selection snapshot and per-record operation payloads; interrupted work is not restarted automatically.
- Persisted active bulk phases are reconciled during restoration. They become stopped/interrupted recovery operations, not misleading in-process coordinators.
- Pending or processing move/Undo records are compared with authoritative versions and stages to confirm success, conflict or not-processed state.
- Bulk lost responses produce `uncertain` results, which can be reconciled with same-ID replay. Replay does not increment versions again.

## Reset and multi-tab limits

Reset Demo Data stops teammate activity and store synchronization, clears IndexedDB demo stores, reinitializes the baseline, and starts with default simulator settings. Old asynchronous completions are not allowed to repopulate the reset session.

This implementation does not implement cross-tab collaboration. Independent tabs can open the same database, so supported behavior is one active demo-session writer. IndexedDB persistence is not presented as production multi-user coordination.

The app requests an exclusive Web Lock named `highlevel-sales-pipeline-writer`. When a second tab cannot acquire it, the workspace is restricted rather than allowed to write stale authoritative state. Close the active tab or reopen after it releases the lock.

## Known limitations

- Refresh persistence depends on IndexedDB availability.
- Independent browser tabs are not synchronized.
- The operation journal is bounded; confirmed operation cleanup follows the existing retention policy.
- Bulk lost-response support is deterministic and evaluator-controlled.
- Full assistive-technology and independent cross-browser storage testing remain deferred.
