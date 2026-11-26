import { useEffect, useRef, useState } from 'react';
import { useSyncExternalStore } from 'react';
import { useStore } from 'zustand';
import {
  Activity,
  CircleHelp,
  Command,
  Layers3,
  SlidersHorizontal,
  UserRound,
} from 'lucide-react';
import PipelineWorkspace from '@/features/pipeline/PipelineWorkspace';
import { INITIAL_DEALS } from '@/features/pipeline/data/initialDeals';
import { OWNERS } from '@/features/pipeline/data/owners';
import { CURRENT_USER_ID } from '@/features/pipeline/constants';
import SimulatorPanel from '@/features/pipeline/components/SimulatorPanel';
import { pipelineSimulator } from '@/features/pipeline/api/pipelineSimulation';
import { pipelineStore } from '@/features/pipeline/state/pipelineStore';

const currentUser = OWNERS.find((owner) => owner.id === CURRENT_USER_ID);

export default function App() {
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const simulatorButtonRef = useRef<HTMLButtonElement>(null);
  const connectionStatus = useStore(
    pipelineStore,
    (state) => state.connectionStatus,
  );
  const lastSynchronizedAt = useStore(
    pipelineStore,
    (state) => state.lastSynchronizedAt,
  );
  const syncError = useStore(pipelineStore, (state) => state.syncError);
  const simulatorSnapshot = useSyncExternalStore(
    pipelineSimulator.subscribe,
    pipelineSimulator.getSnapshot,
    pipelineSimulator.getSnapshot,
  );

  function closeSimulator() {
    setSimulatorOpen(false);
    requestAnimationFrame(() =>
      simulatorButtonRef.current?.focus({ preventScroll: true }),
    );
  }

  useEffect(() => {
    pipelineSimulator.start();
    pipelineStore.getState().connect();
    return () => {
      pipelineSimulator.stop();
      pipelineStore.getState().disconnect();
    };
  }, []);

  const collaborationStatus =
    connectionStatus === 'offline'
      ? 'Offline · showing last known data'
      : connectionStatus === 'resynchronizing'
        ? 'Resynchronizing simulated data'
        : connectionStatus === 'error'
          ? 'Synchronization needs attention'
          : `Live updates · simulated${simulatorSnapshot.automaticTeammateActivityEnabled ? '' : ' · teammate activity paused'}`;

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
            aria-live="polite"
            aria-atomic="true"
            className={`collaboration-status collaboration-status-${connectionStatus}${!simulatorSnapshot.automaticTeammateActivityEnabled ? ' is-teammate-paused' : ''}`}
            title={
              syncError ??
              (lastSynchronizedAt === null
                ? 'In-app teammate simulation; not a production collaboration service.'
                : `In-app simulation · last synchronized ${new Intl.DateTimeFormat(
                    undefined,
                    { dateStyle: 'medium', timeStyle: 'short' },
                  ).format(lastSynchronizedAt)}`)
            }
          >
            <Activity size={14} aria-hidden="true" />
            <span className="status-indicator" />
            {collaborationStatus}
            {connectionStatus === 'error' && (
              <button
                className="sync-retry-button"
                type="button"
                onClick={() => void pipelineStore.getState().resynchronize()}
              >
                Retry sync
              </button>
            )}
          </span>
          <button
            className="button button-secondary header-button"
            ref={simulatorButtonRef}
            type="button"
            title="Configure latency, failures, offline mode and teammate changes for in-memory API saves"
            onClick={() => setSimulatorOpen(true)}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            Simulator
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
              {currentUser?.initials}
            </span>
            <span className="current-user-name">{currentUser?.name}</span>
            <UserRound
              className="user-menu-indicator"
              size={14}
              aria-hidden="true"
            />
          </div>
        </div>
      </header>

      {simulatorOpen && <SimulatorPanel onClose={closeSimulator} />}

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
              Generated sample data
            </span>
            <span className="heading-record-count">
              {INITIAL_DEALS.length.toLocaleString()} generated deals
            </span>
          </div>
        </div>

        <PipelineWorkspace />

        <footer className="page-footer">
          <span>Opportunities Workspace</span>
          <span className="footer-dot" />
          <span>Local data · USD</span>
          <span className="footer-command">
            <Command size={12} aria-hidden="true" />
            Designed for focused work
          </span>
        </footer>
      </main>
    </div>
  );
}
