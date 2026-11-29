# Acceptance criteria

Items remain unchecked until the complete behavior is implemented and validated. Presentation-only samples do not satisfy planned production workflows.

## Product workflows

- [x] Provide daily deal tracking for Needs Attention, Updated Today, My Deals, and All Deals.
- [x] Make prioritization rules clear; include open deals with due or overdue follow-ups in Needs Attention and exclude Won and Lost.
- [x] Apply the approved product decisions: Needs Attention initially shows the current user's due/overdue open deals; stagnant means open and not updated for 30 days; Won and Lost are excluded from attention and stagnant views; Updated Today uses browser-local time.
- [x] Default Needs Attention to deterministic priority ordering: overdue first, earlier follow-up first, higher value next, then stable deal ID; other views default to Recently Updated unless the user chose a sort for that view.
- [x] Use browser-local calendar dates for relative follow-up labels, include the exact date accessibly, and do not imply closed deals need follow-up.
- [x] Use USD consistently as an intentional product assumption without currency conversion or switching.
- [x] Keep Needs Attention scoped to the current user without an incompatible owner filter; clearing filters preserves the selected view.
- [x] Provide useful search, filters, and sorting, including stage, owner, and relevant dates.
- [x] Show a compact stage overview alongside the primary table; do not add a separate Kanban view.
- [x] Make individual and bulk workflows understandable and efficient.

## Phase 4 data foundation

- [x] Define strict Deal, DealStage, and Owner models without derived or transient UI state.
- [x] Define shared ordered stage metadata with labels, colors, and open/closed status.
- [x] Generate exactly 50,000 deterministic deals by default, with 20 owners and the specified stage distribution.
- [x] Support configurable size, seed, and reference timestamp while preserving exact requested totals.
- [x] Validate unique IDs, valid owner references, valid timestamp ordering, whole-dollar values, and initial version 1.
- [x] Use deterministic weighted cohorts for owner workload, follow-ups, stage-dependent update/creation ages, and deal values; test distribution ranges without changing dataset size or stage totals.
- [x] Centralize and test date classification, filtering, sorting, human-readable follow-up labels, and full-dataset metrics.
- [x] Connect the generated dataset to metrics, distribution, views, filters, and sorting.
- [x] Previously cap rendered rows at 100 while disclosing matching counts (superseded by Phase 6 virtualization).
- [x] Implement virtualization for large result sets.

## Phase 6 virtualized table

- [x] Virtualize the full filtered and sorted collection with TanStack React Virtual.
- [x] Remove the 100-row rendering limit and keep mounted rows proportional to the viewport plus overscan.
- [x] Use stable deal IDs as virtual row keys and expose scroll-to-index/deal-ID methods.
- [x] Keep the table header sticky within one horizontal/vertical row scroller; constrain layout so the table takes remaining viewport height.
- [x] Preserve semantic table roles/headings, full row counts, row indexes, labels, selected styling, and focus visibility.
- [x] Select all matching deals, including unmounted rows, and support indeterminate and individual deselection states.
- [x] Preserve selection while scrolling/sorting; clear it when filters or view scope changes.
- [x] Reset scroll to the beginning when filters, view, search, or sorting changes; preserve scroll for selection and Simulator open/close.
- [x] Report the visible row range and full matching count; report zero matching deals for empty results.
- [x] Compact-format the open pipeline value and expose the exact USD amount accessibly.
- [x] Validate 50,000-row navigation, mounted DOM row count, responsiveness, and scrolling at desktop, laptop, and mobile widths.

## Phase 5 fake API and simulator

- [x] Initialize independent authoritative server records from the existing dataset using copied records in a deal-ID Map.
- [x] Return safe record copies and support efficient keyed record lookup.
- [x] Define typed asynchronous mutation success, network failure, uncertain outcome, conflict, and invalid-request outcomes.
- [x] Validate deal, stage, actor, expected version, and operation ID before simulation.
- [x] Simulate configurable latency, random pre-commit failures, offline requests, and offline transitions during in-flight requests.
- [x] Check the latest authoritative version after latency and commit synchronously; stale concurrent writes cannot both succeed.
- [x] Define no-op stage updates, including stale-version conflict behavior.
- [x] Implement bounded successful-operation idempotency (50,000 recent IDs), concurrent duplicate sharing, payload mismatch rejection, and same-payload retry after pre-commit failure; retain unconfirmed dropped-response results until replay.
- [x] Emit safe typed change events after commits only; isolate listeners and support unsubscribe.
- [x] Implement teammate server updates with valid teammate actors, version increments, event delivery, configurable automatic interval, manual trigger, and timer cleanup.
- [x] Provide adjustable network, teammate, deterministic failure/conflict, and reset controls in an accessible Simulator dialog.
- [x] Explain that in-app simulated teammate changes synchronize while online, offline changes reconcile on reconnect, and a page refresh resets simulated server state.
- [x] Reconcile individual save results, conflict snapshots, and subscribed teammate events with version-aware merges; preserve pending intentions and mutation state during reconciliation.
- [x] Add user-facing single-deal stage changes, Retry, Undo, and explicit conflict resolution.
- [x] Keep an uncertain save intention locked until the same operation ID is replayed or a matching commit event confirms it; never represent it as a definite failure.

## Performance

- [x] Load and operate on 50,000 deals, including stages with 10,000 deals.
- [x] Virtualize large result sets rather than rendering all rows.
- [x] Keep scrolling, search, filtering, sorting, and selection responsive.
- [x] Run bulk operations in bounded work without blocking interaction or creating an unbounded number of requests/timers.

## Single-deal mutations

- [x] Support inline stage updates with clear saving and saved feedback.
- [x] Simulate 300–1500 ms save latency and a default 10% failure probability.
- [x] Make failed saves visible and provide retry using the original operation.
- [x] Allow users to revert failed, unsaved intentions without a server mutation.
- [x] Offer Undo for successful operations only when safe; perform Undo as a version-checked mutation.
- [x] Handle rapid consecutive edits to the same deal safely by allowing one unresolved operation per deal.
- [x] Prevent stale responses from overwriting newer state.

## Bulk mutations

- [x] Select individual and multiple deals, including records across pages or virtualized windows.
- [x] Select all records matching active filters and communicate the selection scope and count.
- [x] Snapshot selected IDs before an operation and keep selection stable during background changes.
- [x] Show non-blocking progress.
- [x] Preserve successful changes when other records fail and report accurate totals.
- [x] Retry failed records only and report conflicts separately.
- [x] Offer safe Undo for successfully updated records.
- [x] Stop scheduling bulk batches safely, settle in-flight work, account for untouched records, and resume only their original version-checked requests.
- [x] Guard against accidental large destructive stage changes.

## Collaboration and simulation

- [x] Reflect simulated teammate updates promptly without unexpectedly changing the current displayed row order or ID-based selection.
- [x] Avoid disruptive background row reordering; disclose latest matching counts and let users refresh pending ordering or membership while restoring the visible row anchor.
- [x] Detect version conflicts and prevent silent overwrites.
- [x] Show both the latest committed value and the user's intended value for a conflict.
- [x] Let users explicitly keep the latest value or reapply their intention.
- [x] Provide adjustable latency, failure probability, teammate-update toggle/frequency, offline simulation, practical deterministic triggers, and reset controls.
- [x] Default to 300–1500 ms latency, 10% save failure probability, and enabled teammate simulation at a configurable 10-second interval; the simulated current user is one of the 20 owners.

## Accessibility

- [x] Support keyboard navigation between deals, keyboard selection, and keyboard stage editing.
- [x] Provide visible focus and automatically scroll focused rows into view.
- [x] Use accessible semantic HTML and accessible dialogs, dropdowns, and buttons.
- [x] Keep shortcuts discoverable and avoid interfering with native keyboard interactions.

## Reliability and testing

- [x] Handle offline scenarios, network failures, and recovery without showing unsaved changes as saved.
- [x] Provide meaningful loading, empty, and error states.
- [x] Add automated tests for prioritization, filtering, mutation outcomes, retries, Undo, stale responses, independent concurrent saves, partial bulk results, bounded 50,000-record bulk operations, and keyboard navigation/range-selection helpers. Browser smoke validation covers keyboard interactions; full assistive-technology testing remains a limitation.
- [x] Test dropped-response replay, uncertain-state recovery, event confirmation, bulk stop/resume, and version conflicts during resume. Bulk dropped-response simulation remains deferred.
- [x] Clean up timers and subscriptions when their owners unmount or simulations stop.
- [x] Document material trade-offs, assumptions, and limitations honestly.

## Submission

- [ ] Provide setup instructions and a one-command application startup.
- [ ] Prepare a 1–2 page write-up covering UX decisions, rejected alternatives, failed saves, teammate updates, assumptions, limitations, and potential improvements.
- [ ] Record a 2–3 minute product demonstration.

## Phase 11.6 optional durability enhancements

- [x] Persist authoritative changed deals and operation outcomes in native IndexedDB.
- [x] Restore a matching baseline and changed authoritative versions after refresh.
- [x] Restore client recovery state and simulator configuration.
- [x] Surface incompatible or unavailable storage and provide temporary in-memory mode.
- [x] Add deterministic bulk lost-response simulation with uncertain outcomes and same-ID reconciliation.
- [x] Add Reset Demo Data with confirmation and baseline/history reset behavior.
- [x] Add injectable persistence and deterministic restoration/reset/lost-response regression tests.
- [ ] Independently verify cross-browser IndexedDB behavior and assistive-technology compatibility.

## Manual acceptance follow-up

- [x] Reconcile restored bulk snapshots against authoritative deals and convert interrupted coordinators into stopped recovery states.
- [x] Surface blocked individual Retry reasons and preserve unrelated deal retryability.
- [x] Add deterministic dropped-response diagnostics for the evaluator.
- [x] Add bounded Simulator target-deal search.
- [x] Replace in-flow selection controls and dense operation presentation with fixed non-layout surfaces.
- [x] Improve focus-visible treatments for metric and dropdown controls.
- [x] Add a custom accessible dropdown primitive for pipeline, sort, bulk and stage controls.
- [ ] Complete the 44,992-record Undo browser benchmark.
- [ ] Complete independent manual dropdown, focus-ring and assistive-technology verification.
