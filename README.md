# HighLevel Sales Pipeline

## Project Overview

This project is a frontend Opportunities Workspace for a shared sales pipeline containing 50,000 deals and 20 salespeople. It helps representatives decide what to work on, move opportunities through stages, and understand whether changes saved successfully.

The interface is table-first for fast scanning and information density. Sales representatives can prioritize attention, search and filter the complete dataset, make individual or bulk updates, and review failures or teammate changes without leaving the workspace.

## Live Demo

**Live deployment:** [Live](https://highlevel-sales-pipeline-blond.vercel.app/)

## Getting Started

### Requirements

- Node.js `20.19+` or `22.12+`
- npm

No external backend, database server, API keys, or environment variables are required. The application uses an in-browser fake API and browser-local IndexedDB persistence.

### Installation and development

```bash
npm ci
npm run dev
```

Open the local URL printed by Vite, usually `http://localhost:5173`.

### Production build

```bash
npm run build
npm run preview
```

`npm run build` creates the production bundle. `npm run preview` serves that bundle locally.

## Core Features

- **Daily prioritization:** Needs Attention includes the simulated user's open deals with due or overdue follow-ups. Metrics and pipeline distribution summarize the complete dataset.
- **Search and filtering:** Search by deal or company and filter by stage, owner, follow-up state and last-updated state. Attention Priority and other sorting options are available.
- **Large-result virtualized table:** TanStack Virtual renders only the visible portion of the 50,000-deal result set. Selection uses stable deal IDs and remains independent of mounted rows.
- **Reliable stage updates:** Individual and bulk stage changes use version-checked requests and distinct saving, saved, failed, conflict and uncertain states.
- **Recovery workflows:** Failed saves support Retry and Revert. Successful individual changes support Undo, while bulk operations retain partial successes and offer Retry, Resume, Stop and bounded Undo.
- **Conflict handling:** Stale updates preserve the latest server value and the user's intended stage for explicit Keep Latest or Apply My Change resolution.
- **Collaboration simulation:** The workspace reconciles in-app teammate updates, preserves display stability and offers Refresh View when membership or ordering may have changed.
- **Offline and lost-response simulation:** Offline requests, reconnect reconciliation and deterministic lost individual or bulk responses can be exercised through the Simulator.
- **Browser persistence:** IndexedDB restores committed demo changes, operation and bulk recovery state, and simulator settings across refreshes. It does not provide real multi-tab collaboration.
- **Keyboard access:** The workspace supports table navigation, range selection, stage editing, shortcuts, visible focus states and keyboard-operable menus.

## Simulator

Open **Simulator** in the header. Controls apply immediately or through the indicated Apply action.

| Control                            | Purpose                                                                        | Default              |
| ---------------------------------- | ------------------------------------------------------------------------------ | -------------------- |
| Minimum latency                    | Lowest delay for an individual or bulk request                                 | 300 ms               |
| Maximum latency                    | Highest delay for an individual or bulk request                                | 1500 ms              |
| Failure probability                | Random pre-commit failure probability                                          | 10%                  |
| Simulate offline mode              | Keeps the workspace offline and reconciles on reconnect                        | Off                  |
| Automatic teammate updates         | Enables periodic authoritative teammate changes                                | On                   |
| Update interval                    | Interval for automatic teammate updates                                        | 10000 ms             |
| Target deal picker                 | Searches a deal by name, company or ID for a targeted teammate update          | Random deal          |
| Fail next save                     | Forces the next eligible save to fail                                          | Armed only by action |
| Trigger next conflict              | Forces the next eligible save to encounter a newer teammate version            | Armed only by action |
| Drop next individual save response | Commits a valid individual save but drops the response                         | Armed only by action |
| Drop next bulk batch response      | Commits batch records while withholding the batch response for reconciliation  | Armed only by action |
| Reset defaults                     | Restores simulator settings and disarms one-shot controls                      | Available            |
| Reset demo data                    | Confirms before restoring the baseline dataset and clearing saved demo history | Available            |

For a focused test, set failure probability to 100%, change a deal stage, then use Retry in the recovery panel. Use the next-conflict control to create a version conflict, or combine offline mode with a stage edit to test reconnect recovery.

To test partial bulk failures, lower or retain default latency and failure probability, select a stage for multiple deals, and confirm a large bulk move. The operation panel reports successes, failures and conflicts separately and supports Retry and Undo.

For lost-response testing, arm one of the drop controls before an individual or bulk stage change. The workspace will distinguish immediate event confirmation from a genuinely unconfirmed outcome and provide reconciliation actions. Targeted teammate updates can be tested by searching for a visible deal in the Simulator and triggering the update.

## Keyboard Shortcuts

| Key                       | Behavior                              |
| ------------------------- | ------------------------------------- |
| `/`                       | Focus search                          |
| `?`                       | Open keyboard shortcuts               |
| Arrow Up / Down           | Move focus between deals              |
| Page Up / Page Down       | Move one table page                   |
| Home / End                | Move to the first / last deal         |
| Shift + Arrow Up / Down   | Extend anchored row selection         |
| Space                     | Select or deselect the focused deal   |
| Enter                     | Open the focused deal's stage control |
| Enter / Space in a menu   | Open or confirm a dropdown option     |
| Arrow Up / Down in a menu | Navigate options                      |
| Escape                    | Close a dialog or open dropdown       |

Global shortcuts are disabled inside text controls and open dialogs. Dropdown keyboard navigation takes precedence over table row navigation.

## Technology Stack

- **React 19 and TypeScript:** Component model, strict application types and state transitions.
- **Vite 8:** Development server and production bundling.
- **Tailwind CSS 4:** Utility and theme integration alongside the project design tokens.
- **Zustand:** Lightweight granular client and mutation state.
- **TanStack Virtual:** Fixed-row virtualization for 50,000 records.
- **Native IndexedDB:** Browser-local authoritative demo, operation and recovery persistence.
- **Lucide React:** Interface icons.
- **Vitest:** Automated unit and store regression tests.
- **ESLint and Prettier:** Linting and consistent formatting.

## Testing

```bash
npm test
npm run build
npm run lint
npm run typecheck
npm run format:check
```

The automated suite currently contains 121 passing tests across 7 test files.

## Limitations

The fake API and teammate updates run entirely in the browser. They are deterministic simulation tools, not a production backend or real multi-user collaboration service. IndexedDB persists data for this browser and origin; it does not synchronize independent tabs or devices. Independent screen-reader and assistive-technology testing is still needed for a full accessibility conformance claim.
