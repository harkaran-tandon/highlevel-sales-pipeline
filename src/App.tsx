import { useEffect, useRef, useState } from 'react';
import { useSyncExternalStore } from 'react';
import { useStore } from 'zustand';
import {
  Activity,
  CircleHelp,
  Command,
  Layers3,
  SlidersHorizontal,
} from 'lucide-react';
import PipelineWorkspace, {
  type PipelineWorkspaceHandle,
} from '@/features/pipeline/PipelineWorkspace';
import {
  INITIAL_DEALS,
  INITIAL_REFERENCE_TIMESTAMP,
} from '@/features/pipeline/data/initialDeals';
import { OWNERS } from '@/features/pipeline/data/owners';
import { CURRENT_USER_ID } from '@/features/pipeline/constants';
import SimulatorPanel from '@/features/pipeline/components/SimulatorPanel';
import KeyboardShortcutsDialog from '@/features/pipeline/components/KeyboardShortcutsDialog';
import { pipelineStore } from '@/features/pipeline/state/pipelineStore';
import {
  fakePipelineApi,
  pipelineSimulator,
} from '@/features/pipeline/api/pipelineSimulation';
import { pipelinePersistence } from '@/features/pipeline/persistence/pipelineRepository';
import {
  DATASET_GENERATOR_VERSION,
  PERSISTENCE_SCHEMA_VERSION,
} from '@/features/pipeline/persistence/persistenceTypes';
import {
  DEFAULT_DATASET_SIZE,
  DEFAULT_RANDOM_SEED,
} from '@/features/pipeline/constants';

const currentUser = OWNERS.find((owner) => owner.id === CURRENT_USER_ID);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable="true"], [role="textbox"], [role="combobox"]',
    ),
  );
}

export default function App() {
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [initializationError, setInitializationError] = useState<string | null>(
    null,
  );
  const [writerRestricted, setWriterRestricted] = useState(false);
  const simulatorButtonRef = useRef<HTMLButtonElement>(null);
  const shortcutsButtonRef = useRef<HTMLButtonElement>(null);
  const workspaceRef = useRef<PipelineWorkspaceHandle>(null);
  const shortcutsOpenRef = useRef(false);
  const shortcutsReturnFocusRef = useRef<HTMLElement | null>(null);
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

  function closeShortcuts() {
    shortcutsOpenRef.current = false;
    setShortcutsOpen(false);
    const returnTarget = shortcutsReturnFocusRef.current;
    shortcutsReturnFocusRef.current = null;
    requestAnimationFrame(() => {
      const target = returnTarget?.isConnected
        ? returnTarget
        : shortcutsButtonRef.current;
      target?.focus({ preventScroll: true });
    });
  }

  useEffect(() => {
    function handleWorkspaceShortcut(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        isEditableTarget(event.target) ||
        document.querySelector(
          'dialog[open], [role="dialog"][aria-modal="true"]',
        )
      ) {
        return;
      }

      if (event.key === '/' && !event.shiftKey) {
        event.preventDefault();
        workspaceRef.current?.focusSearch();
      } else if (event.key === '?') {
        if (shortcutsOpenRef.current) return;
        event.preventDefault();
        shortcutsOpenRef.current = true;
        const activeElement = document.activeElement;
        const returnTarget =
          activeElement instanceof HTMLElement && activeElement.tabIndex >= 0
            ? activeElement
            : shortcutsButtonRef.current;
        if (returnTarget === shortcutsButtonRef.current) {
          shortcutsButtonRef.current?.focus({ preventScroll: true });
        }
        shortcutsReturnFocusRef.current = returnTarget;
        setShortcutsOpen(true);
      }
    }

    window.addEventListener('keydown', handleWorkspaceShortcut);
    return () => window.removeEventListener('keydown', handleWorkspaceShortcut);
  }, []);

  async function resetDemoData(): Promise<void> {
    pipelineSimulator.stop();
    pipelineStore.getState().disconnect();
    await fakePipelineApi.resetPersistentDemo(INITIAL_DEALS, {
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      generatorVersion: DATASET_GENERATOR_VERSION,
      seed: DEFAULT_RANDOM_SEED,
      referenceTimestamp: INITIAL_REFERENCE_TIMESTAMP,
      datasetSize: DEFAULT_DATASET_SIZE,
      sessionGeneration: 1,
    });
    pipelineStore.getState().reinitializeFromApi();
    pipelineSimulator.resetDefaults();
    pipelineSimulator.start();
    pipelineStore.getState().connect();
  }

  useEffect(() => {
    let cancelled = false;
    let releaseLease: (() => void) | undefined;
    const leaseHeld = new Promise<void>((resolve) => {
      releaseLease = resolve;
    });
    const initialize = async () => {
      try {
        const stored = await fakePipelineApi.initializePersistence(
          INITIAL_DEALS,
          {
            schemaVersion: PERSISTENCE_SCHEMA_VERSION,
            generatorVersion: DATASET_GENERATOR_VERSION,
            seed: DEFAULT_RANDOM_SEED,
            referenceTimestamp: INITIAL_REFERENCE_TIMESTAMP,
            datasetSize: DEFAULT_DATASET_SIZE,
            sessionGeneration: 1,
          },
        );
        if (stored?.simulatorSettings) {
          pipelineSimulator.restoreSettings(stored.simulatorSettings);
        }
        pipelineStore.getState().reinitializeFromApi();
        if (stored?.clientState) {
          pipelineStore.getState().restoreRecoveryState(stored.clientState);
        }
        pipelineSimulator.start();
        pipelineStore.getState().connect();
        if (!cancelled) setInitialized(true);
      } catch (error) {
        if (!cancelled) {
          setInitializationError(
            error instanceof Error
              ? error.message
              : 'Persistent storage could not be initialized.',
          );
        }
      }
    };
    if ('locks' in navigator) {
      const acquire = async (retryCount = 0): Promise<void> => {
        await navigator.locks.request(
          'highlevel-sales-pipeline-writer',
          { ifAvailable: true },
          async (lock) => {
            if (!lock) {
              if (retryCount < 2) {
                await new Promise((resolve) => setTimeout(resolve, 150));
                if (!cancelled) await acquire(retryCount + 1);
              } else if (!cancelled) {
                setWriterRestricted(true);
              }
              return;
            }
            await initialize();
            await leaseHeld;
          },
        );
      };
      void acquire();
    } else {
      void initialize();
    }
    return () => {
      cancelled = true;
      releaseLease?.();
      pipelineSimulator.stop();
      pipelineStore.getState().disconnect();
    };
  }, []);

  useEffect(() => {
    if (!initialized) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = pipelineStore.subscribe((state) => {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        const operation = state.bulkOperation;
        const serializedBulk = operation
          ? {
              ...operation,
              batches: [...operation.batches.entries()],
              recordPositions: [...operation.recordPositions.entries()],
            }
          : null;
        void pipelinePersistence
          .persistClientState({
            pendingIntentions: Object.fromEntries(state.pendingIntentions),
            mutationStates: Object.fromEntries(state.mutationStates),
            operationMetadata: Object.fromEntries(state.operationMetadata),
            undoHistory: state.undoHistory,
            bulkOperation: serializedBulk,
            savedAt: Date.now(),
          })
          .catch(() => undefined);
      }, 100);
    });
    return () => {
      if (timer !== undefined) clearTimeout(timer);
      unsubscribe();
    };
  }, [initialized]);

  const collaborationStatus =
    connectionStatus === 'offline'
      ? 'Offline · showing last known data'
      : connectionStatus === 'resynchronizing'
        ? 'Resynchronizing simulated data'
        : connectionStatus === 'error'
          ? 'Synchronization needs attention'
          : `Live updates · simulated${simulatorSnapshot.automaticTeammateActivityEnabled ? '' : ' · teammate activity paused'}`;

  if (!initialized) {
    return (
      <main className="initialization-screen" aria-busy={!initializationError}>
        {writerRestricted ? (
          <section className="initialization-card" role="alert">
            <h1>Another demo tab is active</h1>
            <p>
              This tab cannot safely write persisted demo data while another tab
              owns the demo session. Close the other tab, or reopen this tab
              after it is closed.
            </p>
          </section>
        ) : initializationError ? (
          <section className="initialization-card" role="alert">
            <h1>Persistent demo data unavailable</h1>
            <p>{initializationError}</p>
            <div className="initialization-actions">
              <button
                className="button button-secondary"
                type="button"
                onClick={() => window.location.reload()}
              >
                Retry storage
              </button>
              <button
                className="button button-primary"
                type="button"
                onClick={() => {
                  fakePipelineApi.disablePersistence();
                  setInitializationError(null);
                  pipelineStore.getState().reinitializeFromApi();
                  pipelineSimulator.start();
                  pipelineStore.getState().connect();
                  setInitialized(true);
                }}
              >
                Continue temporarily
              </button>
            </div>
          </section>
        ) : (
          <section className="initialization-card" aria-live="polite">
            <h1>Opening Opportunities Workspace</h1>
            <p>Restoring simulated demo data and recovery state...</p>
          </section>
        )}
      </main>
    );
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-brand">
          <span className="product-mark" aria-hidden="true">
            <Layers3 size={19} strokeWidth={2.2} />
          </span>
          <span className="product-name">Opportunities</span>
          <span className="brand-divider" aria-hidden="true" />
          <span className="workspace-label">Sales pipeline</span>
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
            ref={shortcutsButtonRef}
            type="button"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            onClick={() => {
              shortcutsOpenRef.current = true;
              shortcutsReturnFocusRef.current = shortcutsButtonRef.current;
              setShortcutsOpen(true);
            }}
          >
            <CircleHelp size={17} aria-hidden="true" />
          </button>
          <span className="header-divider" aria-hidden="true" />
          <div
            aria-label={`Simulated current user: ${currentUser?.name ?? 'Unknown'}`}
            className="current-user"
            title={`Simulated current user: ${currentUser?.name ?? 'Unknown'}`}
          >
            <span className="user-avatar" aria-hidden="true">
              {currentUser?.initials}
            </span>
            <span className="current-user-name">{currentUser?.name}</span>
          </div>
        </div>
      </header>

      {simulatorOpen && (
        <SimulatorPanel
          onClose={closeSimulator}
          onResetDemoData={resetDemoData}
        />
      )}
      {shortcutsOpen && <KeyboardShortcutsDialog onClose={closeShortcuts} />}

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

        <PipelineWorkspace ref={workspaceRef} />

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
