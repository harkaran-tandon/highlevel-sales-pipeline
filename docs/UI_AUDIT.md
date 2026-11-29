# Opportunities Workspace UI Audit

## Scope and method

This targeted review covered the application header, pipeline overview, filters,
deal table, selection and bulk flows, dialogs, keyboard navigation, and
responsive layouts. The browser checks used the running application with its
generated dataset and in-app simulation. No mutation, synchronization, dataset,
or virtualization architecture was intentionally changed.

## Findings and refinements

| Priority | Finding                                                                                                       | Refinement                                                                                                                                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High     | At short desktop heights, the overview consumed too much room for the primary deal table.                     | Tightened spacing for short viewports and removed redundant footer space where applicable. The table region measured about 190 px at 1280×720 and 204 px at 1024×768.                                                  |
| High     | Opening keyboard help with `?` while focus was on the page body could return focus to the body after closing. | The shortcut now focuses the help button before opening the native dialog when the prior focus target is not keyboard-focusable. A browser check confirmed Escape closes the dialog and restores focus to that button. |
| Medium   | View tabs were clipped on narrow screens.                                                                     | The mobile view tabs now use a two-column layout; all four tabs fit at 390 px without document-level horizontal overflow.                                                                                              |
| Medium   | Active metric and stage filters had insufficiently clear visual state.                                        | Added visible active styling and pressed semantics to the filter actions.                                                                                                                                              |
| Medium   | Bulk confirmation wording used a plural noun for a single selected deal.                                      | Confirmation now distinguishes selected and eligible counts and uses correct singular/plural copy.                                                                                                                     |
| Low      | A header icon suggested a user menu that does not exist, and the workspace label was unclear.                 | Removed the nonfunctional menu affordance and clarified the header as “Sales pipeline.”                                                                                                                                |
| Low      | Collaboration status was repeated in the workspace footer.                                                    | Removed the redundant footer copy while retaining the concise status in the application header and workspace notice.                                                                                                   |

## Browser checks

Checked the application at 1920×1080, 1440×900, 1280×720, 1024×768,
768×1024, and 390×844. At 390×844, all four view tabs were visible, metric
labels fit their cards, and the document width matched the 390 px viewport.

Additional workflow checks covered:

- Needs Attention, All Deals, My Deals, and Updated Today, including default
  attention ordering and current-user scope.
- Search, stage, owner, overdue, stagnant, and no-match filters; clearing
  filters preserves the selected view and matching counts.
- Empty results, row selection and clearing, and bulk confirmation wording.
- Single and bulk save success, Undo, failure and Retry, conflict handling,
  offline recovery, teammate updates, refresh, and simulator controls.
- Keyboard search, keyboard help, Escape, focus restoration, table navigation,
  and access to the final virtualized row.
- Dialog centering and internal scrolling, with focus return after close.

At 1024×768, the virtual table reported 50,001 accessible rows including the
header, mounted only a small viewport window, and aligned the Deal / Company
header and cells after horizontal scrolling. The sticky header stayed at the
same position while scrolling to the middle and end; the final visible row had
`aria-rowindex="50001"`.

## Accessibility and limitations

The review checked visible focus states, labels and accessible names, semantic
pressed states, small-text readability, responsive overflow, and representative
warning/error treatments. This was a browser-based review, not a formal WCAG
conformance audit; screen-reader and other assistive-technology testing still
requires independent manual verification.

ESLint reports its existing `react-hooks/incompatible-library` diagnostic at
TanStack Virtual's `useVirtualizer()` call. This is the documented React
Compiler compatibility notice for the hook's returned instance, not a Rules of
Hooks violation or a runtime error. It remains unsuppressed, as described in
[Architecture](./ARCHITECTURE.md).

Records, save states, teammate activity, and simulator effects are development
fixtures. Browser checks of these flows verify the local simulation only; they
do not establish production collaboration or backend behavior.

## Post-11.6 manual-follow-up

- Bulk selection and operation surfaces were moved toward fixed, non-disruptive
  presentation surfaces. Exact final desktop and mobile visible-row counts need
  a repeated viewport measurement.
- A bounded target-deal picker was added to the Simulator.
- Pipeline filters, sort, bulk destination and individual stage controls now use
  a custom accessible select component instead of browser-native popup menus.
- Restored running bulk operations are reconciled into stopped/interrupted
  recovery states instead of displaying a live coordinator that no longer exists.
- Visible feedback was added for blocked individual retry and similar mutation
  guards.
- Full keyboard focus-ring capture, the 44,992-record Undo benchmark and
  independent assistive-technology testing remain unverified.
