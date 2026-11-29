# Architecture

## Current foundation

The project is initialized with React, strict TypeScript, Vite, Tailwind CSS 4, Lucide React, ESLint, Prettier, and npm. Phase 3 established the design system and table-first workspace. Phase 4 adds strict domain types, 20 owner records, a seeded 50,000-deal generator, pure date/filter/sort/metric utilities, and domain tests. Phase 5 adds an independent in-memory authoritative fake API, typed versioned stage mutation outcomes, deterministic simulation controls, synchronous server-change events, and a teammate simulator. Phase 7 connects individual stage changes to the API; Phase 9 adds continuous in-process teammate-event reconciliation. Refreshing the application resets all simulated server changes.

## Planned boundaries

Keep three responsibilities distinct:

1. **UI:** accessible views and controls for browsing, filtering, selecting, and editing deals.
2. **Business logic:** pure, testable functions for prioritization, filtering, selection, mutation decisions, and conflict handling.
3. **Fake API:** an independent in-app simulator responsible for committed server state, latency, failures, offline conditions, and teammate updates. It is not a real backend or WebSocket service.

Do not introduce a real backend or real WebSocket infrastructure. Keep committed data separate from client-side pending intentions so failed or conflicting changes remain visible rather than appearing saved.

## Data and scale

- The default data source is a deterministic custom generator for 50,000 deals and 20 owners; it accepts dataset size, seed, and reference timestamp. Proportional stage allocation preserves the requested total.
- Stage identifiers, display labels, ordering, colors, and open/closed classification are shared in stage metadata. Stored domain records use those identifiers, epoch-millisecond timestamps, integer USD values, owner IDs, version 1, and no derived or transient UI fields.
- The browser creates the generated dataset once at module initialization. Filtering, sorting, and metrics operate on the full array. The virtualized UI receives the complete filtered and sorted collection and mounts only visible rows plus overscan.
- Phase 6 uses `@tanstack/react-virtual` (React Virtual v3) directly; TanStack Table is not needed because the existing table owns its filtering, sorting, and column presentation.
- ESLint's React Compiler diagnostics report `react-hooks/incompatible-library` at `useVirtualizer()`: the hook returns a virtualizer instance with methods that the compiler cannot safely memoize, so compilation of this component is skipped. This is a compiler-optimization compatibility notice for the library API, not a Rules of Hooks violation or a runtime error; the documented hook remains in normal React use. The rule is not disabled or suppressed.
- The deal row is a fixed 56 CSS pixels, matching the table row/td CSS height. The virtualizer estimates 56 pixels and measures mounted rows to adapt if content or viewport styling changes. Eight rows of overscan are rendered on either side.
- `.table-scroll-region` is the single horizontal and vertical scroll container. The workspace is a constrained flex column within the viewport; its row area has `min-height: 0` and takes the remaining height. The table header is sticky within that scroller. The semantic table reports its full matching row/column counts and each mounted row's one-based `aria-rowindex`.
- Selection is a set of stable deal IDs and is independent of mounted virtual rows. The header checkbox selects or clears all filtered matches, including unmounted records; it exposes indeterminate state. Individual selection survives scrolling and sorting. A view or filter/search scope change clears selection. Sorting changes preserve selection but reset scroll to the first row.
- Search/filter/sort computation remains memoized on those inputs only; row scrolling and selection do not rerun filtering, sorting, or pipeline metrics. The open-pipeline metric uses compact USD formatting with the exact total available as a title.
- The table exposes an imperative `PipelineWorkspaceHandle` with scroll-to-index and scroll-to-deal-ID methods. Phase 10 adds row focus preservation and keyboard navigation on top of that interface.
- `FakePipelineApi` initializes once from that dataset, copies each input record into a `Map<dealId, Deal>`, and returns new deal copies from reads, mutation results, and events. Individual reads and writes are keyed lookups; a mutation never recreates or scans the dataset. This map is authoritative only for the in-memory simulation.
- The Phase 7 Zustand store initializes client snapshots from the API and keeps entities in 256 ID-hash buckets. A committed update clones the outer bucket map and only the affected bucket and entity, avoiding a full 50,000-record copy per save. Committed snapshots, pending stage intentions, per-deal mutation state, operation metadata, and bounded Undo history are distinct.
- Workspace filtering, sorting, membership, and metrics use committed snapshots. A row can display its pending intended stage with a saving/failure/conflict state, but aggregates and view membership do not treat an unsaved intention as committed. Row controls subscribe by deal ID; an operation on one deal does not block unrelated deals. A second operation for the same deal is rejected while its first operation is unresolved.
- The API accepts injectable random, clock, and delay functions and can be instantiated with isolated data for tests.
- Use stable, unique deal IDs; store selection by ID, never by row position.
- Normalize deal entities and use granular subscriptions where useful.
- Consider fields `id`, `name`, `company`, `ownerId`, `value`, `stage`, `createdAt`, `updatedAt`, `nextFollowUpAt`, `updatedBy`, and `version`. This is a proposed schema, not a mandated external contract.
- Use virtualization for large result sets and avoid rendering all 50,000 rows at once.
- Keep background synchronization independent of rendered row ordering and preserve current focus, selection, and scroll position.
- Use efficient bounded bulk batches; do not create tens of thousands of simultaneous requests or timers. Throttle progress notifications to avoid excessive rendering.

### Phase 11.2 synthetic generator profile

The generator keeps the 50,000-record default and exact seven-stage totals, but now uses seeded weighted cohorts rather than index-derived follow-ups and mostly uniform update ages. Owner weights vary, follow-up plans are allocated per owner, overdue dates favor the recent past, update-age rates vary by stage, creation lags reflect pipeline stage, and deal values span four weighted bands. This data is illustrative and is not calibrated to empirical CRM data.

For the default seed and reference timestamp, the generator produced 2,150–2,806 deals per owner; Maya Chen had 57 overdue, 30 due-today, and 87 attention deals. The open pipeline had 10,676 stagnant records and $4,801,139,486 in value; 3,351 deals were updated today. These are measured fixture outputs, not hardcoded UI metrics. Generation took about 52.4 ms in a local Vite SSR measurement, comparable to the prior approximately 52.35 ms measurement; this is not a production performance guarantee.

## Mutations and concurrency

- Give each deal a version and validate expected versions atomically when fake-server changes commit.
- Keep pending user intent separate from committed values.
- Prevent stale responses from overwriting newer state; coordinate rapid mutations to the same deal safely.
- Distinguish network/offline failures from version conflicts.
- Retry with safe operation semantics. Retry only failed bulk records.
- Implement Undo as a new version-checked mutation, not a client-only rollback.
- Preserve successful records on partial bulk failure; report successes, failures, and conflicts accurately.
- Snapshot IDs before bulk execution and keep selection stable when page, virtual window, or background data changes.
- On conflict, show committed and intended values and require explicit resolution; do not silently overwrite.

### Phase 5 fake API contract

- `updateDealStage` accepts an operation ID, deal ID, target stage, expected version, and actor ID. It returns a discriminated `success`, `network_failure`, `uncertain_outcome`, `conflict`, or `invalid_request` result; expected validation failures are values rather than thrown generic exceptions.
- Requests are validated before simulation. Valid online requests snapshot the latency and random-failure settings, await one configured delay, then check current connectivity and the current authoritative record. The final version comparison and replacement run synchronously with no intervening `await`, so simultaneous stale requests cannot both commit.
- Network failure and offline outcomes happen before commit and do not change versions or emit events. Offline mode is checked before starting and after latency; a connectivity transition to offline during an in-flight request makes that request fail even if connectivity is restored before the delay ends. Teammate commits are server-side and are not blocked by client offline mode.
- A current-version request to the already committed stage succeeds as a no-op (`changed: false`) without incrementing the version or emitting an event. Version mismatch is checked first, so even a stale no-op request returns a conflict.
- Default save latency is 300–1500 ms and default random pre-commit failure probability is 10%. Latency endpoints must be non-negative integers with minimum no greater than maximum; failure probability is in the inclusive 0–1 range. Random failure probability is captured when the request starts; offline state is checked again before commit.
- In-memory idempotency prunes settled, unpinned operation records to a 50,000-ID capacity, enough for one maximum-size bulk snapshot. Pending and unconfirmed dropped-response records remain protected and can temporarily put the map above that capacity. Concurrent identical requests share one in-flight result. Replaying a successful identical request returns a safe copy of its original success without another commit. Reusing a remembered ID with another payload is invalid. Pre-commit failures and conflicts are not cached as completed results; retrying the same payload and ID is allowed, while conflict resolution should use a new ID. A successful operation whose response was deliberately dropped remains pinned until a same-ID replay or an explicit acknowledgment of its matching local commit event, so bounded pruning cannot discard the result needed for recovery. After confirmation, ordinary retention applies; an evicted, already-confirmed ID is no longer protected from reuse, while the version check still prevents stale commits.
- Successful changes synchronously emit a typed `deal_changed` event with a safe deal copy, actor, source, operation ID when applicable, prior version, and new version. While client offline mode is active, teammate commits still update the authoritative map but their events are not delivered or replayed. The Phase 9 store reconciles them from a full authoritative snapshot after reconnect, merging only newer versions. Listener failures are reported through the listener-error handler and do not stop other listeners. Subscriptions return an unsubscribe function. This models in-process server-pushed events, not a real WebSocket.
- One-shot deterministic controls are consumed by the next valid, online, non-duplicate local request when accepted. Fail Next Save takes precedence over Trigger Conflict; if both are armed, the conflict remains armed for a later request. Invalid or initially offline requests do not consume them. A forced conflict performs an actual teammate commit to the target deal during the request delay and then relies on the normal version comparison; it skips random failure to guarantee the conflict. A request that goes offline after acceptance still fails before commit, and any one-shot reserved for it is already consumed.
- Drop Next Individual Save Response is distinct from failure/conflict controls: it remains armed through pre-commit failures and is consumed only after a successful individual result, which is then withheld from that caller.
- The simulator panel configures these server-side controls and the automatic teammate loop. The Phase 9 store subscribes to events while connected, coalesces queued changes by deal ID, and applies the highest version newer than the committed client snapshot. Store connection and simulator-control subscriptions are idempotent and cleaned up on disconnect.
- `updateDealStages` accepts at most 200 record requests, snapshots each payload, and waits once for the configured batch latency. Random failure and version validation are then applied independently per record. The first eligible record consumes an armed deterministic control; Fail Next Save takes precedence and leaves Trigger Conflict armed. If the batch becomes offline during its wait, every not-yet-committed record in that batch fails; commits from previously completed batches remain authoritative.
- Each batch entry reuses the same validation, ID-keyed authoritative map, synchronous version check, commit function, event emission, and per-record idempotency cache as a single update. There is no unconditional write path. Retrying a failed entry reuses its operation ID and captured payload; a conflict is not cached and must be explicitly resolved with a fresh ID.
- The Simulator can deterministically drop the response to the next successful individual save after the API commits. This returns `uncertain_outcome`, not a definite failure; Retry / Check Status replays the same operation ID and payload. The API returns the original success without a second commit. A matching local operation event can also confirm and acknowledge the result before the user retries. The one-shot control is deliberately excluded from batch requests; bulk lost-response simulation remains deferred.

### Phase 7 single-deal mutation lifecycle

- The inline stage control submits a version-checked API request with a unique operation ID and the simulated current owner as actor. Saving is visible per row; the committed snapshot remains unchanged until a successful result arrives.
- Successful results merge only when newer than the client's committed version, clear the pending intention, and enter a bounded 20-item Undo history. A same-stage no-op does not issue a request. Failed requests retain the user's intention and can be retried with the original operation ID and payload or reverted without a server mutation.
- Conflict responses merge the latest API snapshot and retain the intended stage for explicit resolution. Keep latest drops the intention; Apply my change uses a fresh operation ID against the latest version. Conflicts are never silently rebased.
- Undo is a new version-checked API request. A failed or conflicting Undo remains recoverable through the same review flow. A successful newer edit to a deal removes that deal's previous Undo entry.
- An uncertain response is not a definite failure: the intention remains locked against revert, and Check Status retries the identical operation ID/payload. A matching local commit event confirms it and creates one Undo entry; replay does not duplicate that history.
- Stale operation completions are ignored, and older successful versions cannot replace a newer committed snapshot. Mutation state is held outside row components so it survives virtualization and filtering. The UI has browser-tested single-save, failure/retry/revert, conflict resolution, Undo, offline recovery, unrelated concurrent saves, and row-unmount flows. Bounded bulk operations are implemented in Phase 8; continuous teammate-event reconciliation is described in the Phase 9 section below.

### Phase 8 bounded bulk lifecycle

- At start, the store snapshots the selected stable IDs and each current committed version, previous stage, target stage, actor, and unique per-record operation ID. It never uses virtual row positions or re-evaluates filters. Newly matching records are excluded; records that leave the view remain in the job.
- A selected no-op is counted as skipped. A record with an unresolved single-deal mutation is also skipped with a reason; the coordinator never races a local and bulk write for the same ID. All eligible IDs remain reserved while the job runs, while unrelated records and workspace controls remain interactive.
- The API maximum batch size is 200; the coordinator runs no more than three batches concurrently. It uses a fixed worker set, makes no request per record, and yields naturally at the asynchronous batch boundary. A completed batch reconciles all returned deals/conflicts in one grouped update; only affected hash buckets are cloned, and metrics/filter/sort inputs are refreshed once per batch, not once per record.
- Bulk records are stored in fixed-size batch pages with an ID-to-page position map. Aggregate outcome counts update incrementally as each bounded page changes. Outcome IDs (failed, conflict, succeeded) are retained for actions; conflict details render only a 10-record page. The job snapshot and unresolved outcomes survive row virtualization and filtering.
- The UI displays submitted/processed progress, destination, and separate success/failure/conflict/skipped/invalid/not-started totals. It requests confirmation when the target is Lost or the selected count is at least 100. One bulk job is retained; another cannot start until results are dismissed. Dismissing explicitly discards that job's remaining Undo eligibility.
- Stop prevents workers from scheduling another batch, but lets every already-started batch settle and reconcile. Untouched initial requests are marked not started and their reservations are released. Resume reuses only the original, never-submitted immutable request snapshots and expected versions; intervening teammate changes become normal version conflicts, never silent rebases. There is no attempt to cancel network work that has already started.
- Retry selects only failed record requests and reuses their original IDs, stages, actors, and expected versions. A newer server version becomes a conflict; retry never rebases. Conflicts can be kept or explicitly applied against the latest known version with a new operation ID.
- Bulk Undo is a separate version-checked batch using each successful change's previous stage and returned committed version. It excludes failures, conflicts, and no-op skips. Retry handles failed Undo requests only; conflicts preserve newer server state and use the explicit resolution flow. Successful bulk Undo does not create another recursive Undo history.
- Browser smoke tests exercised a bulk conflict resolved by applying the intended stage, an Undo conflict resolved by keeping the latest teammate value, select-all scope and count, and Lost-stage confirmation/cancellation for 50,000 selected records. Automated coordinator tests also cover partial offline batches and failed Undo retry. With zero simulated latency, a 50,000-record operation completed in 2.18 seconds in the local Vitest process using 250 requests of at most 200 records each; this is a local benchmark, not a production throughput guarantee.

### Phase 9 teammate synchronization and stable views

- The store subscribes to API change events and simulator connectivity controls. A zero-delay flush coalesces queued events by deal ID, keeps the highest queued version, and merges only records newer than the committed client version. Bulk events are applied in one grouped bucket update; local mutation responses and their corresponding events do not double-apply a version.
- Events are not emitted while offline. On reconnection, the store reads the authoritative API snapshot and merges only versions newer than the client state. A reconciliation sequence invalidates stale snapshots after disconnects or rapid offline/online transitions. Reconnection does not clear pending intentions, mutation metadata, or bulk operation state; version conflicts remain explicit.
- The collaboration indicator distinguishes online simulated updates, offline last-known data, resynchronizing, and synchronization errors. A failed resynchronization is surfaced with an explicit Retry sync action. This remains an in-memory simulation, not WebSockets or a production collaboration service.
- For a stable query, the workspace retains displayed deal IDs while teammate-only data changes arrive. Current row contents and committed-data metrics update, while the latest matching count remains visible. A pending-view banner is shown when updates affect query membership or the active sort key; Refresh View adopts the newest sorted result and restores the visible row anchor (or a bounded index fallback). Selection remains keyed by deal ID and reports selected records outside the displayed view.
- Browser smoke checks verified that a targeted teammate update changed row content without moving the frozen row, Refresh View adopted the new order while preserving the visible anchor and selection, and an offline teammate update stayed out of the client snapshot until reconnect. Automated store tests cover version ordering, duplicate/older events, pending intentions, reconnect snapshots, rapid offline/online toggles, subscription cleanup, and bulk-event coalescing.

### Teammate simulation and bulk API

- Automatic teammate simulation defaults to enabled with one update every 10 seconds. The application starts/stops a single interval with its mounted lifetime; changing interval replaces the timer, disabling/disposal clears it. Manual updates operate on the same authoritative map, use a valid non-current owner, change to a different stage, increment version, update timestamp/actor, and emit the same typed event.
- Events missed while the client is offline are not replayed. The Phase 9 store fetches the authoritative full snapshot after reconnect and version-merges it into client state.
- The in-memory server resets to the generated baseline from the current page initialization on refresh. The fixed generator seed is combined with a fresh reference timestamp, so date fields are regenerated relative to page load. Reset Defaults changes only simulator settings and one-shot controls; it does not revert committed simulated deal changes.
- Bulk uses bounded batches with one simulated delay per batch and per-record validation, version checks, and success/failure/conflict results. It does not start a delay, promise, or timer per deal.

### Phase 6 performance validation

Measured in the integrated VS Code browser (Chrome 150 / Electron 43.8.3), with the 50,000-deal generator, full-array filters, and sort helpers executed through Vite's transformed modules. Median of three consecutive runs: generation 57.9 ms; All Deals filtering 1.4 ms; Updated-descending sort of all 50,000 deals 15.1 ms; Needs Attention filtering 1.2 ms (840 matches); attention-priority sort 3.0 ms. These are local development timings, not production guarantees.

At 1440×900, 13 rows were mounted at the top, 21 mid-scroll, and 12 at the end; the full scroll height was about 2.8 million CSS pixels and the final range reached rows 49,997–50,000. At 1024×768 the table remained horizontally scrollable inside the workspace with no page-level horizontal overflow. At 390×844, the workspace uses normal page scrolling to reach a 320px-tall table scroller, which also scrolls horizontally; this keeps the table usable without forcing the page wider. No FPS claim is made.

### Phase 10 keyboard interaction

- Keep native table semantics; this is a row-navigation pattern, not an ARIA grid. Exactly one deal row is tabbable at a time. Focus is tracked by deal ID, and the focused row is included in the virtual range while the table has focus. Arrow keys, Home/End, and Page Up/Down navigate the filtered result; movement uses the prebuilt ID-to-index map. A completed manual scroll transfers focus to the first visible row if the prior focused row left the viewport.
- Space selects or deselects the focused row. Shift+Arrow Up/Down expands or contracts a range from its stable-ID anchor while preserving the selection that existed before the range. Checkboxes and stage selects remain labeled native controls but are removed from sequential Tab order; Space and Enter expose their row actions without adding a tab stop per deal.
- Enter focuses the row's native stage select. Selecting a stage immediately returns focus to the row while the save proceeds; persistent save/review controls stay outside virtualized rows so failures and conflicts remain reachable after row unmount or filtering.
- `/` focuses search and `?` opens the shortcut guide. Global shortcuts ignore editable controls and open dialogs. Native modal dialogs implement Escape closing, focus trapping, scroll locking where needed, and focus restoration; mutation review falls back to the row, recovery region, or search if its original trigger disappears after Retry or Revert.
- `dealKeyboardNavigation.ts` contains pure bounded-index navigation and ID-based range-selection transitions, covered by unit tests. Browser smoke validation covers navigation at the first and last of 50,000 records, row selection and ranges, stage editing, recovery, shortcuts, modal Escape/focus return, and responsive widths. This does not claim a full screen-reader or assistive-technology audit; native select behavior may vary by browser and platform.

## Simulator controls

The accessible Simulator dialog provides adjustable minimum/maximum latency, failure probability, automatic teammate-update toggle and frequency, offline simulation, deterministic failure/conflict triggers, manual teammate updates, and reset-to-default controls. Network settings are applied explicitly; invalid ranges are prevented by input constraints and API validation. Teammate intervals are configurable from 1 to 60 seconds to bound timer frequency.

Defaults: 300–1500 ms save latency, 10% save failure probability, online mode, and teammate simulation enabled at a 10-second interval. The interval is configurable. The 10-second interval is an approved product decision, not an assignment requirement. Changes to simulator controls should be explicit and observable.

The simulated current user is Maya Chen from the 20 generated owners. The default landing view is that user's open deals with due or overdue follow-ups. Updated Today uses the browser's local timezone. An open stagnant deal is one whose update timestamp is at least 30 days old; Won and Lost deals are excluded from both stagnant and attention views. Currency is USD without switching or conversion. These are approved product decisions, not assignment requirements.

The workspace uses USD as an intentional product assumption; do not add currency switching or conversion. Needs Attention uses a deterministic priority order (overdue, due today, earlier follow-up timestamp, higher value, stable ID); other views default to Recently Updated, retaining explicit user sort choices per view. The current-user scope in Needs Attention is not combined with an owner filter. Relative follow-up labels use local calendar dates and expose the exact date accessibly. Open pipeline value is compact-formatted in the metric with the exact USD value available via title.

## State and libraries

Zustand vanilla stores normalized committed snapshots, individual and bulk mutation state, and bounded individual Undo history; React subscribes through `useStore`. A single bulk job is retained until explicitly dismissed so unresolved failures cannot disappear and its Undo eligibility is not silently discarded. Bulk outcome records are page-grouped and their aggregate counts update incrementally. TanStack React Virtual renders the filtered 50,000-record collection. TanStack Table is not used because the existing table owns its presentation and operations. The project uses a deterministic custom generator and Vitest; targeted browser workflows are validated in the integrated browser.

Favor simple, domain-specific modules over premature abstraction. Keep components focused, use strict types, handle asynchronous operations explicitly, and clean up subscriptions and timers.

## Validation and honest reporting

Run relevant lint, type, build, and test validation after implementation changes. Add meaningful tests for business logic, mutation outcomes, concurrency, bulk partial failures, and keyboard workflows. Document trade-offs and limitations; do not describe planned behavior as implemented. Current limitations include full assistive-technology validation and real network transport; teammate synchronization remains an in-memory simulation.

### Phase 11.1 deferred-work decisions

- Refresh persistence is implemented locally with IndexedDB for authoritative changed deals, operation outcomes, client recovery state, bulk snapshots and simulator settings. It remains browser-local rather than a production durable service.
- Cross-tab synchronization remains deferred because tabs do not share an authoritative server. `BroadcastChannel` alone could copy stale client snapshots without atomic version checks and would falsely imply production collaboration.
- Bulk lost-response simulation is deterministic and evaluator-controlled. It retains successful authoritative commits and exposes uncertain per-record outcomes until same-ID replay reconciles them.
- Full screen-reader/assistive-technology compatibility testing remains deferred to manual platform testing. Automated semantic/keyboard checks and integrated-browser smoke tests do not establish compatibility with actual assistive technologies.

### Phase 11.4 reliability audit

- Batch idempotency checks the payload fingerprint for every occurrence of an operation ID, including duplicates within a single batch. A duplicate with a different payload is rejected as `operation_id_reused`; it cannot inherit another record's result.
- Bulk resume transitions only the phase about to run from `not_processed` to `pending`. If resumed Undo is stopped, original move work remains `not_processed` and is eligible for a later resume.
- Date-sensitive workspace state is refreshed at the next browser-local midnight and after a hidden tab becomes visible on a new local day. Calendar classification uses local calendar dates rather than elapsed 24-hour periods.
- Real-latency bulk observations and the audit's remaining limitations are recorded in [ENGINEERING_AUDIT.md](./ENGINEERING_AUDIT.md). Browser measurements are local development evidence, not production throughput guarantees.

### Phase 11.6 durable simulation and recovery

- Native IndexedDB persists changed authoritative deals, successful operation outcomes, client recovery state, bulk snapshots, and stable simulator settings. The deterministic baseline is reconstructed from the stored seed and initialization timestamp.
- Changed deals and operation outcomes are stored in the same read/write transaction boundary. Storage failure prevents a durable-success response rather than silently diverging authoritative state.
- Startup validates schema and dataset metadata before restoring data and starts teammate activity only after restoration. Incompatible or unavailable storage offers retry or explicit temporary in-memory mode.
- Restored client state is reconciled without replaying uncommitted mutations automatically. Bulk jobs remain immutable, and interrupted work is not restarted without user action.
- The next-bulk-batch control returns uncertain outcomes for successful per-record commits. Same-ID replay recovers original success outcomes without another version increment.
- Reset Demo Data stops simulation and synchronization, clears demo stores, regenerates the baseline, clears recovery history and restarts default settings.
- Independent tabs are not synchronized. Persistent state does not imply cross-tab collaboration or production multi-user consistency.
