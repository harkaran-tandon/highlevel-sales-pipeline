import {
  Activity,
  CircleHelp,
  Command,
  Layers3,
  SlidersHorizontal,
  UserRound,
} from 'lucide-react';
import PipelineWorkspace from '@/features/pipeline/PipelineWorkspace';
import { CURRENT_USER, SAMPLE_DEALS } from '@/features/pipeline/sampleDeals';

function initials(name: string): string {
  return name
    .split(' ')
    .map((part) => part[0])
    .join('');
}

export default function App() {
  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-brand">
          <span className="product-mark" aria-hidden="true">
            <Layers3 size={19} strokeWidth={2.2} />
          </span>
          <span className="product-name">Opportunities</span>
          <span className="brand-divider" aria-hidden="true" />
          <span className="workspace-label">Sales workspace</span>
        </div>

        <div className="header-actions">
          <span
            className="collaboration-status"
            title="Teammate updates are not connected in this phase"
          >
            <Activity size={14} aria-hidden="true" />
            <span className="status-indicator" />
            Collaboration preview
          </span>
          <button
            className="button button-secondary header-button"
            type="button"
            disabled
            title="Simulator controls are not available in this phase"
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            Simulator
            <span className="unavailable-label">Soon</span>
          </button>
          <button
            className="icon-button help-button"
            type="button"
            disabled
            aria-label="Keyboard shortcuts help, not available in this phase"
            title="Keyboard shortcuts help is not available in this phase"
          >
            <CircleHelp size={17} aria-hidden="true" />
          </button>
          <span className="header-divider" aria-hidden="true" />
          <div className="current-user">
            <span className="user-avatar" aria-hidden="true">
              {initials(CURRENT_USER)}
            </span>
            <span className="current-user-name">{CURRENT_USER}</span>
            <UserRound
              className="user-menu-indicator"
              size={14}
              aria-hidden="true"
            />
          </div>
        </div>
      </header>

      <main className="main-content">
        <div className="page-heading">
          <div>
            <div className="eyebrow">
              <span className="eyebrow-mark" />
              Revenue workspace
            </div>
            <h1>Sales pipeline</h1>
            <p>
              Keep the right opportunities moving, and know what needs your
              attention next.
            </p>
          </div>
          <div className="heading-context">
            <span className="sample-pill">
              <span className="sample-pill-dot" />
              Phase 3 preview
            </span>
            <span className="heading-record-count">
              {SAMPLE_DEALS.length} sample opportunities
            </span>
          </div>
        </div>

        <PipelineWorkspace />

        <footer className="page-footer">
          <span>Opportunities Workspace</span>
          <span className="footer-dot" />
          <span>UI foundation · sample records only</span>
          <span className="footer-command">
            <Command size={12} aria-hidden="true" />
            Designed for focused work
          </span>
        </footer>
      </main>
    </div>
  );
}
