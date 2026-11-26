# Architecture

## Current foundation

The project is initialized with React, strict TypeScript, Vite, Tailwind CSS 4, Lucide React, ESLint, Prettier, and npm. Phase 3 established the design system and table-first workspace. Phase 4 adds strict domain types, 20 owner records, a seeded 50,000-deal generator, pure date/filter/sort/metric utilities, and domain tests. The generated data is created once at module initialization and the current UI computes against the full dataset while rendering at most 100 matching rows. Virtualization, fake API, persistence, real save states, mutations, and collaboration remain unimplemented.

## Planned boundaries

Keep three responsibilities distinct:

1. **UI:** accessible views and controls for browsing, filtering, selecting, and editing deals.
2. **Business logic:** pure, testable functions for prioritization, filtering, selection, mutation decisions, and conflict handling.
3. **Fake API:** an independent in-app simulator responsible for committed server state, latency, failures, offline conditions, and teammate updates.

Do not introduce a real backend or real WebSocket infrastructure. Keep committed data separate from client-side pending intentions so failed or conflicting changes remain visible rather than appearing saved.

## Data and scale

- The default data source is a deterministic custom generator for 50,000 deals and 20 owners; it accepts dataset size, seed, and reference timestamp. Proportional stage allocation preserves the requested total.
- Stage identifiers, display labels, ordering, colors, and open/closed classification are shared in stage metadata. Stored domain records use those identifiers, epoch-millisecond timestamps, integer USD values, owner IDs, version 1, and no derived or transient UI fields.
- The browser creates the generated dataset once at module initialization. Filtering, sorting, and metrics operate on the full array. The UI currently renders no more than the first 100 matches and labels that limit; this is not pagination or virtualization.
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

## Simulator controls

Plan a discoverable panel with adjustable minimum/maximum latency, failure probability, automatic teammate-update toggle and frequency, offline simulation, deterministic failure/conflict triggers where practical, and reset-to-default controls.

Defaults: 300–1500 ms save latency, 10% save failure probability, and teammate simulation enabled at a 5-second interval. The interval is configurable. The 5-second interval is an approved product decision, not an assignment requirement. Changes to simulator controls should be explicit and observable.

The simulated current user is Maya Chen from the 20 generated owners. The default landing view is that user's open deals with due or overdue follow-ups. Updated Today uses the browser's local timezone. An open stagnant deal is one whose update timestamp is at least 30 days old; Won and Lost deals are excluded from both stagnant and attention views. Currency is USD without switching or conversion. These are approved product decisions, not assignment requirements.

The workspace uses USD as an intentional product assumption; do not add currency switching or conversion. Needs Attention uses a deterministic priority order (overdue, due today, earlier follow-up timestamp, higher value, stable ID); other views default to Recently Updated, retaining explicit user sort choices per view. The current-user scope in Needs Attention is not combined with an owner filter. Relative follow-up labels use local calendar dates and expose the exact date accessibly.

## State and libraries

Choose state and table tools only when implementation demonstrates a concrete need. Zustand, TanStack Table, and TanStack Virtual are candidates, not requirements; avoid adding dependencies prematurely. Accessible UI primitives and Sonner may be used if they materially improve the experience. Use a deterministic custom data generator or Faker as appropriate. Vitest and React Testing Library are planned test options; Playwright may be added for critical end-to-end workflows if time permits.

Favor simple, domain-specific modules over premature abstraction. Keep components focused, use strict types, handle asynchronous operations explicitly, and clean up subscriptions and timers.

## Validation and honest reporting

Run relevant lint, type, build, and test validation after implementation changes. Add meaningful tests for business logic, mutation outcomes, concurrency, bulk partial failures, and keyboard workflows. Document trade-offs and limitations; do not describe planned behavior as implemented.
