# Product requirements

## Product

**Opportunities Workspace — Sales Pipeline** is a HighLevel SDE 2/3 frontend take-home assignment. It is intended for a B2B sales team of 20 people sharing approximately 50,000 potential deals; some stages may contain 10,000 deals.

Each deal represents a potential sale and has a company, deal value, owner, and stage. The pipeline stages are:

1. New Lead
2. Contacted
3. Demo Done
4. Proposal Sent
5. Negotiation
6. Won
7. Lost

There is no real backend. The application includes an independent in-memory fake API that simulates latency, failed saves, offline conditions, and teammate changes. While online, the workspace subscribes to simulated API events; missed offline changes are reconciled from a versioned snapshot on reconnect. Refreshing the page resets simulated server changes.

## Users and needs

- **Sales representative:** identify today's follow-ups, prioritize valuable opportunities, move individual deals quickly, and know whether changes saved.
- **Sales manager:** see the shared pipeline; filter by owner, stage, and priority; identify overdue and stagnant deals.
- **Sales operations executive:** manage thousands of deals, perform large bulk stage updates, and understand successes, failures, and conflicts.
- **All users:** complete core workflows with keyboard access.

The product should address these customer pains:

1. “I don't know which deals to work on today.”
2. “I moved a deal, but it didn't save, and nobody told me.”
3. “Deals keep jumping around because teammates are editing at the same time.”
4. “At quarter end I need to move thousands of old deals to Lost, and I can only do it a few at a time.”
5. “I can't use a mouse for long.”

## Mandatory assignment requirements

- Remain smooth and responsive with 50,000 deals, including large stages.
- Support moving one deal or many deals between stages.
- Simulate save latency randomly between 300 and 1500 ms and default save failure probability of 10%.
- Reflect simulated teammate changes without unnecessarily disrupting users.
- Support keyboard-driven operation.
- Provide adjustable controls for the fake API simulation.

## Product workflows and decisions

The primary experience is a **table-first workspace** with a compact pipeline-stage overview. Do not build a separate Kanban view. A table better supports information density, large datasets, filtering, sorting, bulk selection, keyboard access, and deal comparison.

### Approved product decisions

The following are product decisions for this project, not externally mandated assignment requirements:

- A deal is **stagnant** when it is open and has not been updated for 30 days. Won and Lost deals are excluded from stagnant views.
- **Updated Today** uses the browser's local timezone. Day-sensitive views and metrics refresh at local midnight, including when a backgrounded tab returns after the local date changes.
- Automatic teammate simulation defaults to an interval of 5 seconds; the interval will be configurable in the planned simulator.
- The simulated current user is one of the 20 pipeline owners.
- The default landing view is the simulated current user's open deals with due or overdue follow-ups.
- Won and Lost deals are excluded from attention views.
- Currency is USD throughout the workspace; no currency conversion or switching is planned.
- Optional Phase 11.6 persistence uses native IndexedDB for authoritative demo changes, operation recovery, bulk recovery snapshots and simulator settings. It is browser-local and not a real backend or cross-tab collaboration service.
- Needs Attention defaults to Attention Priority: overdue first, due today next, then earlier follow-up timestamps, higher deal values, and stable deal IDs. Records without follow-ups sort after scheduled follow-ups. Other views default to Recently Updated unless the user has chosen a sort for that view.
- Needs Attention's owner scope is the simulated current user. The owner filter is unavailable in this view; users can switch to All Deals to filter another owner.
- Follow-up labels are relative to browser-local calendar days. Due dates retain their exact date in a tooltip or accessible name; closed deals do not display follow-up urgency.
- Clearing filters removes user-applied filters without changing the selected view.
- The domain/data foundation uses stable stage IDs, owner IDs, epoch-millisecond timestamps, integer USD values, and versioned deals. A seeded generator creates 50,000 records by default and supports configurable size, seed, and reference time.
- Synthetic data uses weighted owner workloads, follow-up categories, update/creation age cohorts, and deal-value bands to exercise varied workflows. These distributions are illustrative generator choices, not observed customer data, assignment requirements, or forecasts.
- The UI computes filters, sorting, counts, and metrics against the complete generated dataset. The table virtualizes the complete matching collection and reports the visible range and matching count.
- The fake API owns an independent copied Map of authoritative in-memory records, supports version-checked single and batch stage changes, bounded idempotency, typed events, offline/failure simulation, and teammate updates. The Simulator panel configures this server simulation. The workspace coalesces subscribed changes by deal ID and applies only newer versions; reconnect reconciles missed offline updates from the authoritative snapshot without clearing pending user intentions.
- A simulated individual save may commit while its response is lost. Present this as an uncertain outcome, retain the intention, and check status by replaying the exact operation ID and payload; do not offer Revert until the result is known. A matching operation event may confirm the save. Bulk response dropping is not simulated.
- Teammate updates refresh row content and metrics without reordering the current displayed result. When a teammate change affects view membership or the active sort key, the workspace explains that its displayed result is a snapshot, reports the latest matching count, and offers Refresh View. Refresh preserves a visible row anchor where possible; ID-based selection remains intact and selected records outside the current view are reported.
- Automatic teammate activity defaults to one server-side update every five seconds. Disabling the loop and closing the application clear its timer. Teammates can change server records while client offline mode is enabled.
- Fail Next Save and Trigger Conflict are one-shot API controls. Invalid or initially offline requests do not consume them; Fail Next Save takes precedence if both are armed. Trigger Conflict commits a real teammate change to the same record during the simulated request delay.
- Simulator defaults reset settings and armed controls only. They do not undo committed server changes. All simulated server changes are in memory and disappear on refresh; the baseline is regenerated at page initialization with the configured seed and current reference time.
- Bulk updates use batches of up to 200 records and at most three active batches. One simulated latency applies to each batch; random failures, version conflicts, and commits are evaluated independently per record. These are implementation decisions, not assignment-specified limits.
- Bulk work captures the selected IDs, versions, previous stages, target, actor, and unique per-record operation IDs at confirmation. Selection and filters can subsequently change without changing the job snapshot.
- Existing same-stage records are counted as skipped rather than successful. Records with unresolved single-deal mutations are explicitly skipped. Moving to Lost or selecting 100 or more deals requires one accessible confirmation.
- One bulk job is retained at a time. Retry reuses the captured request only for failed records; conflicts require explicit per-deal review. Undo is a new bounded batch mutation using each successful result's committed version. The user must dismiss results (which also removes remaining Undo eligibility) before starting another job.

### Daily prioritization

Provide **Needs Attention**, **Updated Today**, **My Deals**, and **All Deals**. Search and stage, owner, follow-up, and update-date filters work over the full dataset. Needs Attention includes open deals with due or overdue follow-ups and excludes Won and Lost deals.

### Individual updates

Inline stage editing uses explicit saving, saved, failed, uncertain, and conflict states. Definite failed operations are retryable with the original operation payload and can be reverted. An uncertain operation can only be checked by replaying that same request; it cannot be reverted while the server outcome is unknown. Undo of a successful save is a new version-checked operation and is available only while its expected version remains current. Conflict resolution is explicit: keep the latest server value or reapply the user's intended stage against the newest version. Individual and bulk stage workflows are implemented against the in-memory API.

### Bulk updates

Row selection, clear-selection counts and scope, and select-all-matching operate over stable deal IDs, including virtualized rows. A bulk operation snapshots selected IDs and their committed versions/stages; it does not re-evaluate filters. A compact progress/results panel remains visible while the workspace stays usable. Successful, failed, conflicted, skipped, invalid, and not-started records are counted separately. Users can stop scheduling new batches, allow in-flight batches to settle, and resume only never-started requests from their captured versions. Retry targets failed requests only; conflicts are reviewed individually; Undo is a new version-checked operation for successful changes only. Moving to Lost and selections of 100 or more receive a single confirmation.

### Deferred reliability decisions

The following are implementation-scope decisions rather than assignment requirements: simulated data is not persisted across refreshes; tabs do not synchronize through a client-only broadcast channel; the deterministic dropped-response control applies only to individual saves; and full assistive-technology compatibility testing requires manual screen-reader/platform validation. Rationale and status are tracked in [DEFERRED_ITEMS.md](./DEFERRED_ITEMS.md).

### Collaboration

The workspace reflects simulated teammate events while online and reconciles missed updates from a full authoritative snapshot after reconnect. The collaboration indicator explicitly identifies this as simulated, not a production collaboration service. To avoid disruptive movement, teammate updates do not silently change the displayed result order or membership; a pending-view notice provides the latest match count and an explicit Refresh View action. Selection remains ID-based across refreshes, with out-of-view selections disclosed. A pending local intention retains its original expected version; a subsequent stale save remains a conflict for explicit resolution rather than silently overwriting the teammate's change.

### Accessibility

Keyboard operation uses the semantic HTML table rather than converting it into an ARIA grid. The virtualized table keeps one deal row in the tab order, preserves the focused deal by stable ID, and scrolls keyboard navigation targets into view. Arrow keys move between deals; Home/End and Page Up/Down navigate the current result; Space toggles the focused deal; Shift+Arrow extends an anchored selection range; Enter focuses the row's native stage select. Changing a stage returns focus to its row.

The `/` shortcut focuses search and `?` opens a keyboard guide. Shortcuts ignore editable controls and do not run while a dialog is open. Dialogs support Escape and return focus to a usable trigger or workspace target. Focus remains visible, and selection is stored by deal ID rather than virtual row position. Full assistive-technology compatibility testing remains a separate validation limitation.

## Design direction

Build a professional enterprise CRM workspace, not a generic developer dashboard:

- Restrained visual hierarchy, light neutral backgrounds, white surfaces, consistent spacing and typography, subtle borders and shadows, and accessible contrast.
- Restrained blue primary accent and semantic colors for success, warning, error, and deal stages.
- Compact but readable table density, clear hierarchy, and consistent loading, empty, and error states.
- Responsive layouts that retain core workflows; use tooltips where they clarify controls.
- Avoid excessive gradients, decorative animation, oversized cards, unnecessary illustrations, excessive rounding, fake navigation links, and features outside the assignment.

Usability and reliability take precedence over decorative polish.

## Scope boundaries

Do not implement authentication, a real backend, extra CRM pages, real WebSocket infrastructure, a separate Kanban board, AI lead scoring, unnecessary CRUD, or decorative features unrelated to user workflows. The assignment recommends approximately six hours: prioritize a small, thoughtful, complete product over an oversized unfinished one.

## Submission expectations

The eventual submission should include a GitHub repository, one-command startup, setup instructions, a short 1–2 page write-up explaining UX choices and rejected alternatives, failed-save and teammate-update behavior, assumptions and limitations, and what could improve with more time. A 2–3 minute screen recording is also expected.
