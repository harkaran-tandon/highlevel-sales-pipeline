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

There is no real backend. The application includes an independent in-memory fake API that simulates latency, failed saves, offline conditions, and teammate changes. Successful individual saves and conflict snapshots update the displayed workspace, but teammate-only updates are not continuously synchronized. Refreshing resets simulated server changes.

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

## Planned workflows and product decisions

The primary experience is a **table-first workspace** with a compact pipeline-stage overview. Do not build a separate Kanban view. A table better supports information density, large datasets, filtering, sorting, bulk selection, keyboard access, and deal comparison.

### Approved product decisions

The following are product decisions for this project, not externally mandated assignment requirements:

- A deal is **stagnant** when it is open and has not been updated for 30 days. Won and Lost deals are excluded from stagnant views.
- **Updated Today** uses the browser's local timezone.
- Automatic teammate simulation defaults to an interval of 5 seconds; the interval will be configurable in the planned simulator.
- The simulated current user is one of the 20 pipeline owners.
- The default landing view is the simulated current user's open deals with due or overdue follow-ups.
- Won and Lost deals are excluded from attention views.
- Currency is USD throughout the workspace; no currency conversion or switching is planned.
- Needs Attention defaults to Attention Priority: overdue first, due today next, then earlier follow-up timestamps, higher deal values, and stable deal IDs. Records without follow-ups sort after scheduled follow-ups. Other views default to Recently Updated unless the user has chosen a sort for that view.
- Needs Attention's owner scope is the simulated current user. The owner filter is unavailable in this view; users can switch to All Deals to filter another owner.
- Follow-up labels are relative to browser-local calendar days. Due dates retain their exact date in a tooltip or accessible name; closed deals do not display follow-up urgency.
- Clearing filters removes user-applied filters without changing the selected view.
- The domain/data foundation uses stable stage IDs, owner IDs, epoch-millisecond timestamps, integer USD values, and versioned deals. A seeded generator creates 50,000 records by default and supports configurable size, seed, and reference time.
- The UI computes filters, sorting, counts, and metrics against the complete generated dataset. The table virtualizes the complete matching collection and reports the visible range and matching count.
- The fake API owns an independent copied Map of authoritative in-memory records, supports async version-checked stage changes, bounded idempotency, typed events, offline/failure simulation, and teammate updates. The Simulator panel configures this server simulation; it does not make the visible deal table or collaboration live.
- Automatic teammate activity defaults to one server-side update every five seconds. Disabling the loop and closing the application clear its timer. Teammates can change server records while client offline mode is enabled.
- Fail Next Save and Trigger Conflict are one-shot API controls. Invalid or initially offline requests do not consume them; Fail Next Save takes precedence if both are armed. Trigger Conflict commits a real teammate change to the same record during the simulated request delay.
- Simulator defaults reset settings and armed controls only. They do not undo committed server changes. All simulated server changes are in memory and disappear on refresh; the baseline is regenerated at page initialization with the configured seed and current reference time.

### Daily prioritization

Plan views for **Needs Attention**, **Updated Today**, **My Deals**, and **All Deals**. Provide search and relevant stage, owner, and date filters. Make prioritization rules transparent. Needs Attention should include open deals with due or overdue follow-ups and exclude Won and Lost deals.

### Individual updates

Inline stage editing uses explicit saving, saved, failed, and conflict states. Failed operations are retryable with the original operation payload; pending intentions can be reverted. Undo of a successful save is a new version-checked operation and is available only while its expected version remains current. Conflict resolution is explicit: keep the latest server value or reapply the user's intended stage against the newest version. These individual workflows are implemented against the in-memory API; bulk stage operations are not.

### Bulk updates

Plan row selection, clear selection counts and scope, and selection of all records matching the current filters. Snapshot selected IDs before execution. Show progress without blocking the workspace. Preserve successful changes when other records fail; allow retry of failed records only; report conflicts separately; offer safe Undo for successful changes. Add safeguards against accidental large destructive stage changes.

### Collaboration

The product goal is to reflect teammate changes promptly while preserving focus, selection, and scroll position. The current phase detects teammate changes when a save conflicts, shows the latest committed and intended values, and allows keeping the latest value or explicitly reapplying the intention. Continuous event reconciliation, background updates, and refreshable pending ordering or membership are not implemented; the interface discloses that limitation.

### Accessibility

Plan keyboard navigation between deals, keyboard selection and stage editing, accessible controls and dialogs, visible focus, and automatic scrolling of focused rows into view. Shortcuts should be discoverable and must not interfere with native keyboard interactions.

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
