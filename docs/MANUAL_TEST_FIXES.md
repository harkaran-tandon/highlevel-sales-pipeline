# Manual acceptance fixes

This report records fixes made after independent manual testing of Phases 11.4 and 11.6.

## 1. Frozen bulk Undo after reload

- **Original:** A running bulk Undo could remain in a running state after reload, and Stop appeared ineffective.
- **Root cause:** The persisted bulk snapshot was restored verbatim; it contained `pending`/`processing` records and an active phase, but the in-memory queue coordinator was not recreated.
- **Fix:** Restored bulk snapshots are reconciled against current authoritative deals. Move and Undo records are classified as confirmed success, conflict, failed or not processed; active phases become recoverable stopped/interrupted states. Pending mutations no longer leave bulk locks.
- **Browser result:** The restored state is not expected to expose Stop because no coordinator exists; Resume/Retry/Review actions are based on reconciled counts.
- **Automated coverage:** Added a store regression that restores a held bulk operation and verifies it becomes stopped, interrupted and 1-record not processed.
- **Large 44,992-record Undo:** Not verified. Do not infer large-scale correctness from smaller tests.

## 2. Silent individual Retry during bulk

- **Original:** Retry could return without visible feedback.
- **Root cause:** Store guards silently returned for bulk reservations, existing mutations, offline state and missing eligible operations.
- **Fix:** Retry now reports bulk reservation, another save, offline reconnect and no-eligible-operation reasons in visible row status feedback. Successful Retry clears feedback and immediately enters saving state.
- **Browser result:** Logic is implemented; the complete live unrelated-bulk test matrix requires an independently operated browser session.

## 3. Intermittent dropped individual Save Response

- **Original:** The one-shot dropped-response control sometimes appeared normal because matching commit events confirmed it immediately.
- **Root cause:** The control was consumed by a valid successful individual mutation, while the event reconciler could confirm it before an uncertain state was manually inspected. Pre-commit failures, conflicts and no-op saves follow different paths.
- **Fix:** Retained individual uncertain behavior and added evaluator-facing diagnostic text: armed, dropped/confirmation pending, or confirmed through an authoritative event.
- **Browser result:** Bulk drop reconciliation was visually verified; exact repeated individual drop refresh scenarios remain partially manual.

## 4. Targeted teammate updates

- **Original:** Targeted updates required an opaque deal ID and could not be discovered conveniently.
- **Root cause:** The Simulator text field had no in-app target search.
- **Fix:** Added bounded search for deal name, company or ID with eight result rows. Selected target stage and deal ID are visible. Simulator feedback reports affected ID, previous stage, new stage and version transition.
- **Verified:** Targeted picker code and same-authoritative-update semantics are implemented. Independent browser selection of a visible row is pending.

## 5. Table-height and layout shifts

- **Original:** Selecting deals inserted an in-flow toolbar and bulk progress consumed usable table space.
- **Root cause:** Both surfaces participated in workspace layout.
- **Fix:** Selection controls are fixed and non-layout-affecting. Bulk operation summaries are compact fixed panels with internal scrolling. Header, metric, overview and filter spacing were tightened.
- **Automated/initial browser:** Desktop table scroller was measured at 212 px height in one 1440×900 check before the final spacing pass. Exact before/after row counts after the final pass are not claimed.
- **Remaining:** Re-measure 1920×1080, 1440×900, 1280×720 and mobile viewports after the dense-layout pass.

## 6. Clipped keyboard focus rings

- **Original:** Metric-card focus rings could extend into container edges.
- **Root cause:** Sparse container padding and outline offset against overflow constraints.
- **Fix:** Added deliberate visible focus treatment for metric cards, view tabs and accessible dropdown triggers. Dropdown and dialog controls retain restrained outlines.
- **Remaining:** Full Tab/Shift+Tab capture across all containers and mobile widths requires manual verification.

## 7. Inconsistent dropdown popups

- **Original:** Native browser popup menus differed from the CRM design.
- **Root cause:** Closed controls used native `select` elements whose open menus are browser-owned.
- **Fix:** Added a lightweight accessible custom select component with fixed positioning, option hover/selected states, outside/Escape closure, arrow/Home/End/Enter/Space/typeahead behavior and stage colors. Pipeline filters, sort, bulk destination and individual deal stage controls use it.
- **Browser result:** Stage-filter and bottom-row stage menus opened and showed all seven stage options; Escape closed without changing the value. Mouse selection closed the menu and invoked one stage mutation. Keyboard Enter/Space, Arrow, and Escape interactions were implemented and partially browser-verified.

## Retest status

| Issue | Status                                                                                      |
| ----- | ------------------------------------------------------------------------------------------- |
| 1     | Partially verified; large Undo and repeated reloads not verified                            |
| 2     | Implemented with automated store coverage; full concurrent browser pass not verified        |
| 3     | Implemented and documented; repeated individual event/suppression matrix not fully verified |
| 4     | Implemented; independent targeted browser update not fully verified                         |
| 5     | Implemented; exact final row-count matrix not verified                                      |
| 6     | Implemented; full manual ring capture not verified                                          |
| 7     | Implemented and partial browser dropdown verification passed                                |

No independent manual acceptance claim is made.
