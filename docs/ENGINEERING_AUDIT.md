# Phase 11.4 engineering audit

## Scope and conclusion

This audit focused on idempotent API writes, bulk move/Undo recovery, date-sensitive workspace state, related regression coverage, project validation, and an in-browser bulk run using the configured simulated latency. No P0 issue was confirmed. One P1 and two P2 defects were fixed. No dependency was added.

The project remains a frontend take-home with an in-memory fake API. This audit does not establish production readiness, service reliability, or real-world throughput.

## Findings

| ID     | Priority | Finding and impact                                                                                                                                                                                                                                                                                                                                   | Resolution and evidence                                                                                                                                                                                                                      |
| ------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AUD-01 | P2       | Duplicate operation IDs with different payloads in the same batch could receive the first request's result instead of an `operation_id_reused` validation result. The second record could therefore be reported as updated when it was not. The normal store creates unique per-record IDs, so the defect required a malformed or colliding request. | Fixed by comparing the payload fingerprint for each duplicate in `FakePipelineApi.updateDealStages`. Regression coverage verifies the mismatched duplicate is rejected and its record is unchanged.                                          |
| AUD-02 | P1       | `resumeBulkRemaining` promoted both move and Undo records to `pending` before starting Undo. If the Undo phase stopped, untouched move records could be left pending without ever being dispatched or offered for resume.                                                                                                                            | Fixed by preparing only the phase about to run and changing its counters immediately before dispatch. A regression test stops move, Undo, and a resumed Undo phase, then verifies a later resume completes both original move and Undo work. |
| AUD-03 | P2       | Day-sensitive views and metrics held the page-load timestamp for the full mounted session and could remain stale after local midnight, especially in a backgrounded tab.                                                                                                                                                                             | Fixed with local-midnight scheduling and a visibility-change date check. Calendar-day helper tests include month/year and a DST-observing timezone case.                                                                                     |
| AUD-04 | P3       | TanStack Virtual's supported `useVirtualizer()` API triggers the React Compiler `react-hooks/incompatible-library` diagnostic, so compiler memoization is skipped for this component.                                                                                                                                                                | No runtime defect was found in the exercised table paths. The warning remains visible and documented; no lint rule was disabled or suppressed.                                                                                               |
| AUD-05 | P3       | Full screen-reader and assistive-technology compatibility has not been independently tested.                                                                                                                                                                                                                                                         | This is an explicit validation limitation, not a confirmed product defect. Keep it deferred until manual platform testing is available.                                                                                                      |

## Real-latency browser benchmark

The integrated browser was run against the local Vite application with Simulator defaults confirmed at 300–1,500 ms latency and 10% failure probability. Automatic teammate updates were paused during the runs to avoid unrelated writes; request latency and failure settings were left at their defaults.

### 6,000-record move, retry, and Undo

- Selected all 6,000 Negotiation deals and moved them to Contacted.
- The progress display showed 600 records processing concurrently, consistent with three 200-record batches. The rendered table had 15 rows total (one header and 14 virtualized deal rows).
- The first result was 5,426 successes, 574 simulated failures, and no conflicts or unstarted records.
- Retrying failed records completed all 6,000 moves. The initial Undo attempt had 620 failures; retrying failed Undo requests completed all 6,000 reversals. The source-stage count returned to 6,000.
- During the bulk Undo, search/filter interaction produced the empty state, scrolling moved the table scroller to 800 px, and an unrelated New Lead row save completed with “Up to date.” The bulk snapshot continued independently of the current view.
- Exact elapsed time for the first full move was not captured; no duration is claimed for that run.

### Stop and resume

- A separate 6,000-record move to Demo Done initially showed 600 records processing.
- Stop settled dispatched work and left 4,600 records not started: 1,273 updated, 127 failed, and 4,600 not started.
- Resume completed the remaining work in 9,966 ms. The final job totals were 5,409 updated, 591 failed, and zero not started or conflicted. Failures here are expected outcomes under the configured random 10% failure rate; this stop/resume run was not retried or undone.

These are single local browser observations, not statistically representative performance measurements or production guarantees. The in-memory simulation does not model network transport, server load, persistence, or multiple browser sessions.

## Validation and known limitations

- Targeted idempotency and calendar tests passed; the domain tests also passed with `TZ=America/New_York`.
- The full test suite passed: 116 tests. The domain suite also passed with `TZ=America/New_York`: 24 tests.
- Build and typecheck passed. ESLint reported no errors and retained the documented `react-hooks/incompatible-library` warning at TanStack Virtual's supported `useVirtualizer()` call; no rule was disabled.
- `npm audit` reported zero known vulnerabilities. Repository scans found no credential patterns, local user paths, unfinished TODO/FIXME markers, TypeScript suppressions, or ESLint suppressions in the scanned project files.
- Full screen-reader/platform testing remains deferred. Refresh persistence, cross-tab collaboration, a real backend, and bulk lost-response simulation remain intentionally out of scope.

## Remaining risks

- Idempotency retention is bounded. Pending and unconfirmed results are pinned, but already confirmed IDs may be evicted; the API does not promise indefinite deduplication.
- Browser benchmark timing is sensitive to the local machine and browser. The resumed-work duration should not be used as a service-level objective.
- The application has no durable authoritative server. Refresh resets simulated state, and separate tabs do not share updates.
- Automated keyboard and semantic checks do not replace manual assistive-technology verification.

## Final validation

- `npm run build`: passed.
- `npm run lint`: passed with the documented TanStack Virtual React Compiler warning and no errors.
- `npm run typecheck`: passed.
- `npm run format:check`: passed.
- `npm test`: passed, 116 tests across 6 files.
- `TZ=America/New_York npm test -- src/features/pipeline/__tests__/pipelineDomain.test.ts`: passed, 24 tests.
- `npm audit --audit-level=high`: passed, zero vulnerabilities.
- `git diff --check`: passed.
- Production-preview browser smoke test: passed. Initial load showed the default Needs Attention view with zero selected rows; an unmatched search displayed the empty state and Clear Filters; at 390×844, the document had no horizontal overflow while the table scroller retained horizontal overflow for its columns.

## Phase 11.6 durability and recovery

- Native IndexedDB now persists changed authoritative deals, operation outcomes, client recovery state, bulk snapshots and simulator settings. The baseline is reconstructed from the stored seed and initialization timestamp.
- Browser smoke testing verified a stage save surviving refresh, bulk lost-response uncertainty (179 uncertain records), successful reconciliation to zero uncertain records without duplicate versions, and Reset Demo Data restoring the 42,000 open-deal baseline with no bulk history.
- The integrated browser also exercised an incompatible existing IndexedDB session, showing the explicit recovery screen; storage retry and temporary in-memory mode are available.
- `npm test` now passes 120 tests across 7 files. The new persistence suite uses an injectable memory implementation; native browser persistence was smoke-tested in the integrated browser.
- Persistent interrupted bulk recovery and native cross-tab locking are implemented only to the documented snapshot/recovery boundary. Independent browser tabs are not synchronized.

## Manual acceptance follow-up

Manual testing identified frozen interrupted Undo presentation, silent action guards, intermittent dropped-response interpretation, limited target usability, layout shifts, clipped focus rings and inconsistent native select popups. Targeted fixes are documented in [MANUAL_TEST_FIXES.md](./MANUAL_TEST_FIXES.md).

The 44,992-record Undo benchmark, repeated reload Stop/Resume matrix, full targeted-teammate browser matrix and independent assistive-technology verification remain unverified. Native dropdown behavior passed a partial browser smoke check but has not completed the full mouse/keyboard/viewport matrix.
