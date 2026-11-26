# Architecture

## Current foundation

The project is initialized with React, strict TypeScript, Vite, Tailwind CSS 4, Lucide React, ESLint, Prettier, and npm. Phase 3 established the design system and table-first workspace. Phase 4 adds strict domain types, 20 owner records, a seeded 50,000-deal generator, pure date/filter/sort/metric utilities, and domain tests. Phase 5 adds an independent in-memory authoritative fake API, typed versioned stage mutation outcomes, deterministic simulation controls, synchronous server-change events, and a teammate simulator. The visible table remains disconnected from server mutations until client reconciliation is implemented. Refreshing the application resets all simulated server changes.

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
- The table exposes an imperative `PipelineWorkspaceHandle` with scroll-to-index and scroll-to-deal-ID methods for future keyboard workflows. Keyboard focus preservation for rows that unmount, row navigation shortcuts, and full screen-reader interaction testing remain for the dedicated accessibility phase.
- `FakePipelineApi` initializes once from that dataset, copies each input record into a `Map<dealId, Deal>`, and returns new deal copies from reads, mutation results, and events. Individual reads and writes are keyed lookups; a mutation never recreates or scans the dataset. This map is authoritative only for the in-memory simulation. The table still uses its separate initial records and does not subscribe or reconcile API events in this phase.
- The API accepts injectable random, clock, and delay functions and can be instantiated with isolated data for tests.
- Use stable, unique deal IDs; store selection by ID, never by row position.
- Normalize deal entities and use granular subscriptions where useful.
- Consider fields `id`, `name`, `company`, `ownerId`, `value`, `stage`, `createdAt`, `updatedAt`, `nextFollowUpAt`, `updatedBy`, and `version`. This is a proposed schema, not a mandated external contract.
- Use virtualization for large result sets and avoid rendering all 50,000 rows at once.
- Keep background synchronization independent of rendered row ordering and preserve current focus, selection, and scroll position.
- Use efficient bounded bulk batches; do not create tens of thousands of simultaneous requests or timers. Throttle progress notifications to avoid excessive rendering.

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

- `updateDealStage` accepts an operation ID, deal ID, target stage, expected version, and actor ID. It returns a discriminated `success`, `network_failure`, `conflict`, or `invalid_request` result; expected validation failures are values rather than thrown generic exceptions.
- Requests are validated before simulation. Valid online requests snapshot the latency and random-failure settings, await one configured delay, then check current connectivity and the current authoritative record. The final version comparison and replacement run synchronously with no intervening `await`, so simultaneous stale requests cannot both commit.
- Network failure and offline outcomes happen before commit and do not change versions or emit events. Offline mode is checked before starting and after latency; a connectivity transition to offline during an in-flight request makes that request fail even if connectivity is restored before the delay ends. Teammate commits are server-side and are not blocked by client offline mode.
- A current-version request to the already committed stage succeeds as a no-op (`changed: false`) without incrementing the version or emitting an event. Version mismatch is checked first, so even a stale no-op request returns a conflict.
- Default save latency is 300–1500 ms and default random pre-commit failure probability is 10%. Latency endpoints must be non-negative integers with minimum no greater than maximum; failure probability is in the inclusive 0–1 range. Random failure probability is captured when the request starts; offline state is checked again before commit.
- In-memory idempotency remembers at most 2,000 operation IDs. Concurrent identical requests share one in-flight result. Replaying a successful identical request returns a safe copy of its original success without another commit. Reusing a remembered ID with another payload is invalid. Pre-commit failures and conflicts are not cached as completed results; retrying the same payload and ID is allowed, while conflict resolution should use a new ID. Once an ID is evicted from the bounded history, the server no longer guarantees detection of its reuse; the version check still protects against stale commits.
- Successful changes synchronously emit a typed `deal_changed` event with a safe deal copy, actor, source, operation ID when applicable, prior version, and new version. While client offline mode is active, teammate commits still update the authoritative map but their events are not delivered and are not replayed after reconnect; a later client phase must reconcile with keyed reads or a snapshot. Listener failures are reported through the listener-error handler and do not stop other listeners. Subscriptions return an unsubscribe function. This models in-process server-pushed events, not a real WebSocket.
- One-shot deterministic controls are consumed by the next valid, online, non-duplicate local request when accepted. Fail Next Save takes precedence over Trigger Conflict; if both are armed, the conflict remains armed for a later request. Invalid or initially offline requests do not consume them. A forced conflict performs an actual teammate commit to the target deal during the request delay and then relies on the normal version comparison; it skips random failure to guarantee the conflict. A request that goes offline after acceptance still fails before commit, and any one-shot reserved for it is already consumed.
- The simulator panel configures these server-side controls and the automatic teammate loop, but explicitly warns that the displayed table is not reconciled. The UI must not represent teammate events as connected/live collaboration.

### Teammate simulation and future bulk API

- Automatic teammate simulation defaults to enabled with one update every 5 seconds. The application starts/stops a single interval with its mounted lifetime; changing interval replaces the timer, disabling/disposal clears it. Manual updates operate on the same authoritative map, use a valid non-current owner, change to a different stage, increment version, update timestamp/actor, and emit the same typed event.
- Events missed while the client is offline are not replayed; a later reconciliation pass should fetch changed records by ID or a versioned snapshot after reconnect. This phase does not implement that pass.
- The in-memory server resets to the generated baseline from the current page initialization on refresh. The fixed generator seed is combined with a fresh reference timestamp, so date fields are regenerated relative to page load. Reset Defaults changes only simulator settings and one-shot controls; it does not revert committed simulated deal changes.
- Future bulk operations should use bounded batches with one simulated delay per batch, while preserving per-record validation, version checks, and success/failure/conflict results. Do not start a delay, promise, or timer per deal. Full bulk execution is not implemented here.

### Phase 6 performance validation

Measured in the integrated VS Code browser (Chrome 150 / Electron 43.8.3), with the 50,000-deal generator, full-array filters, and sort helpers executed through Vite's transformed modules. Median of three consecutive runs: generation 57.9 ms; All Deals filtering 1.4 ms; Updated-descending sort of all 50,000 deals 15.1 ms; Needs Attention filtering 1.2 ms (840 matches); attention-priority sort 3.0 ms. These are local development timings, not production guarantees.

At 1440×900, 13 rows were mounted at the top, 21 mid-scroll, and 12 at the end; the full scroll height was about 2.8 million CSS pixels and the final range reached rows 49,997–50,000. At 1024×768 the table remained horizontally scrollable inside the workspace with no page-level horizontal overflow. At 390×844, the workspace uses normal page scrolling to reach a 320px-tall table scroller, which also scrolls horizontally; this keeps the table usable without forcing the page wider. No FPS claim is made.

## Simulator controls

The accessible Simulator dialog provides adjustable minimum/maximum latency, failure probability, automatic teammate-update toggle and frequency, offline simulation, deterministic failure/conflict triggers, manual teammate updates, and reset-to-default controls. Network settings are applied explicitly; invalid ranges are prevented by input constraints and API validation. Teammate intervals are configurable from 1 to 60 seconds to bound timer frequency.

Defaults: 300–1500 ms save latency, 10% save failure probability, online mode, and teammate simulation enabled at a 5-second interval. The interval is configurable. The 5-second interval is an approved product decision, not an assignment requirement. Changes to simulator controls should be explicit and observable.

The simulated current user is Maya Chen from the 20 generated owners. The default landing view is that user's open deals with due or overdue follow-ups. Updated Today uses the browser's local timezone. An open stagnant deal is one whose update timestamp is at least 30 days old; Won and Lost deals are excluded from both stagnant and attention views. Currency is USD without switching or conversion. These are approved product decisions, not assignment requirements.

The workspace uses USD as an intentional product assumption; do not add currency switching or conversion. Needs Attention uses a deterministic priority order (overdue, due today, earlier follow-up timestamp, higher value, stable ID); other views default to Recently Updated, retaining explicit user sort choices per view. The current-user scope in Needs Attention is not combined with an owner filter. Relative follow-up labels use local calendar dates and expose the exact date accessibly. Open pipeline value is compact-formatted in the metric with the exact USD value available via title.

## State and libraries

Choose state and table tools only when implementation demonstrates a concrete need. Zustand, TanStack Table, and TanStack Virtual are candidates, not requirements; avoid adding dependencies prematurely. Accessible UI primitives and Sonner may be used if they materially improve the experience. Use a deterministic custom data generator or Faker as appropriate. Vitest and React Testing Library are planned test options; Playwright may be added for critical end-to-end workflows if time permits.

Favor simple, domain-specific modules over premature abstraction. Keep components focused, use strict types, handle asynchronous operations explicitly, and clean up subscriptions and timers.

## Validation and honest reporting

Run relevant lint, type, build, and test validation after implementation changes. Add meaningful tests for business logic, mutation outcomes, concurrency, bulk partial failures, and keyboard workflows. Document trade-offs and limitations; do not describe planned behavior as implemented. Current limitations include no user-facing stage edits, client-side event reconciliation, retry/undo UI, bulk execution, persistence, or real network transport.
