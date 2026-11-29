import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Activity, RotateCcw, UserRound, X } from 'lucide-react';
import { OWNERS } from '../data/owners';
import { pipelineSimulator } from '../api/pipelineSimulation';
import type { NetworkSimulationSettings } from '../api/apiTypes';
import { fakePipelineApi } from '../api/pipelineSimulation';
import { DEAL_STAGE_BY_ID } from '../constants';

interface SimulatorPanelProps {
  onClose: () => void;
  onResetDemoData?: () => Promise<void>;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unable to update settings.';
}

export default function SimulatorPanel({
  onClose,
  onResetDemoData,
}: SimulatorPanelProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const snapshot = useSyncExternalStore(
    pipelineSimulator.subscribe,
    pipelineSimulator.getSnapshot,
    pipelineSimulator.getSnapshot,
  );
  const [networkDraft, setNetworkDraft] = useState(snapshot.network);
  const [teammateIntervalDraft, setTeammateIntervalDraft] = useState<
    number | ''
  >(snapshot.teammateIntervalMs);
  const [settingsError, setSettingsError] = useState('');
  const [activityError, setActivityError] = useState('');
  const [targetDealId, setTargetDealId] = useState('');
  const [targetSearch, setTargetSearch] = useState('');
  const networkDraftDirty =
    networkDraft.minimumLatencyMs !== snapshot.network.minimumLatencyMs ||
    networkDraft.maximumLatencyMs !== snapshot.network.maximumLatencyMs ||
    networkDraft.failureProbability !== snapshot.network.failureProbability ||
    networkDraft.offline !== snapshot.network.offline;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const body = document.body;
    const root = document.documentElement;
    const previousBodyOverflow = body.style.overflow;
    const previousRootOverflow = root.style.overflow;
    const previousScrollX = window.scrollX;
    const previousScrollY = window.scrollY;

    body.style.overflow = 'hidden';
    root.style.overflow = 'hidden';
    dialog.showModal();
    closeButtonRef.current?.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
      body.style.overflow = previousBodyOverflow;
      root.style.overflow = previousRootOverflow;
      if (
        window.scrollX !== previousScrollX ||
        window.scrollY !== previousScrollY
      ) {
        window.scrollTo(previousScrollX, previousScrollY);
      }
    };
  }, []);

  function updateNetworkDraft<Key extends keyof NetworkSimulationSettings>(
    key: Key,
    value: NetworkSimulationSettings[Key],
  ) {
    setSettingsError('');
    setNetworkDraft((current) => ({ ...current, [key]: value }));
  }

  function applyNetworkSettings(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) return;
    try {
      pipelineSimulator.setNetworkSettings(networkDraft);
      setSettingsError('');
    } catch (error) {
      setSettingsError(getErrorMessage(error));
    }
  }

  function triggerTeammateUpdate() {
    try {
      pipelineSimulator.triggerTeammateUpdate(targetDealId.trim() || undefined);
      setActivityError('');
    } catch (error) {
      setActivityError(getErrorMessage(error));
    }
  }

  function applyTeammateInterval() {
    if (typeof teammateIntervalDraft !== 'number') {
      setActivityError('Enter an update interval in milliseconds.');
      return;
    }

    try {
      pipelineSimulator.setTeammateInterval(teammateIntervalDraft);
      setActivityError('');
    } catch (error) {
      setActivityError(getErrorMessage(error));
    }
  }

  const normalizedTargetSearch = targetSearch.trim().toLowerCase();
  const targetResults = normalizedTargetSearch
    ? fakePipelineApi
        .getDeals()
        .filter(
          (deal) =>
            deal.name.toLowerCase().includes(normalizedTargetSearch) ||
            deal.company.toLowerCase().includes(normalizedTargetSearch) ||
            deal.id.toLowerCase().includes(normalizedTargetSearch),
        )
        .sort((left, right) => left.name.localeCompare(right.name))
        .slice(0, 8)
    : [];

  return (
    <dialog
      aria-labelledby="simulator-title"
      aria-describedby="simulator-notice"
      className="simulator-dialog"
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className="simulator-panel">
        <header className="simulator-panel-header">
          <div>
            <p className="simulator-eyebrow">Development controls</p>
            <h2 id="simulator-title">Simulator</h2>
          </div>
          <button
            aria-label="Close simulator"
            autoFocus
            className="icon-button"
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </header>

        <div className="simulator-notice" id="simulator-notice" role="note">
          <Activity size={16} aria-hidden="true" />
          <p>
            This in-app simulation synchronizes teammate changes while online.
            Offline teammate changes are reconciled when connectivity returns.
          </p>
        </div>

        <form className="simulator-section" onSubmit={applyNetworkSettings}>
          <div className="simulator-section-heading">
            <div>
              <h3>Network</h3>
              <p>Latency and failure settings apply to new save requests.</p>
            </div>
            <span
              className={`simulator-state${snapshot.network.offline ? ' is-offline' : ''}`}
            >
              {snapshot.network.offline ? 'Offline' : 'Online'}
            </span>
            {networkDraftDirty && (
              <span className="simulator-state is-paused">
                Unapplied changes
              </span>
            )}
          </div>

          <div className="simulator-fields">
            <label>
              <span>Minimum latency</span>
              <span className="simulator-input-suffix">
                <input
                  aria-label="Minimum latency in milliseconds"
                  max={networkDraft.maximumLatencyMs}
                  min={0}
                  required
                  step={1}
                  type="number"
                  value={
                    Number.isNaN(networkDraft.minimumLatencyMs)
                      ? ''
                      : networkDraft.minimumLatencyMs
                  }
                  onChange={(event) =>
                    updateNetworkDraft(
                      'minimumLatencyMs',
                      event.currentTarget.valueAsNumber,
                    )
                  }
                />
                <span>ms</span>
              </span>
            </label>
            <label>
              <span>Maximum latency</span>
              <span className="simulator-input-suffix">
                <input
                  aria-label="Maximum latency in milliseconds"
                  min={networkDraft.minimumLatencyMs}
                  required
                  step={1}
                  type="number"
                  value={
                    Number.isNaN(networkDraft.maximumLatencyMs)
                      ? ''
                      : networkDraft.maximumLatencyMs
                  }
                  onChange={(event) =>
                    updateNetworkDraft(
                      'maximumLatencyMs',
                      event.currentTarget.valueAsNumber,
                    )
                  }
                />
                <span>ms</span>
              </span>
            </label>
            <label>
              <span>Failure probability</span>
              <span className="simulator-input-suffix">
                <input
                  aria-label="Failure probability percent"
                  max={100}
                  min={0}
                  required
                  step={1}
                  type="number"
                  value={
                    Number.isNaN(networkDraft.failureProbability)
                      ? ''
                      : Math.round(networkDraft.failureProbability * 100)
                  }
                  onChange={(event) =>
                    updateNetworkDraft(
                      'failureProbability',
                      event.currentTarget.valueAsNumber / 100,
                    )
                  }
                />
                <span>%</span>
              </span>
            </label>
          </div>

          <label className="simulator-checkbox-row">
            <input
              checked={networkDraft.offline}
              type="checkbox"
              onChange={(event) =>
                updateNetworkDraft('offline', event.currentTarget.checked)
              }
            />
            <span>Simulate offline mode</span>
          </label>
          {settingsError && (
            <p className="simulator-error" role="alert">
              {settingsError}
            </p>
          )}
          <button className="button button-secondary" type="submit">
            Apply network settings
          </button>
        </form>

        <section className="simulator-section">
          <div className="simulator-section-heading">
            <div>
              <h3>Teammate activity</h3>
              <p>
                Teammates update authoritative records, including while you are
                offline.
              </p>
            </div>
            <span
              className={`simulator-state${snapshot.automaticTeammateActivityEnabled ? '' : ' is-paused'}`}
            >
              {snapshot.automaticTeammateActivityEnabled ? 'Enabled' : 'Paused'}
            </span>
          </div>

          <label className="simulator-checkbox-row">
            <input
              checked={snapshot.automaticTeammateActivityEnabled}
              type="checkbox"
              onChange={(event) =>
                pipelineSimulator.setAutomaticTeammateActivityEnabled(
                  event.currentTarget.checked,
                )
              }
            />
            <span>Enable automatic teammate updates</span>
          </label>

          <label className="simulator-inline-field">
            <span>Update interval</span>
            <span className="simulator-input-suffix">
              <input
                aria-label="Teammate update interval in milliseconds"
                max={60_000}
                min={1000}
                step={1000}
                type="number"
                value={teammateIntervalDraft}
                onChange={(event) => {
                  setActivityError('');
                  setTeammateIntervalDraft(
                    event.currentTarget.value === ''
                      ? ''
                      : event.currentTarget.valueAsNumber,
                  );
                }}
              />
              <span>ms</span>
            </span>
          </label>
          <label className="simulator-inline-field">
            <span>Search target deal</span>
            <input
              aria-label="Search target deal by name, company or deal ID"
              type="search"
              value={targetSearch}
              placeholder="Name, company or deal ID"
              onChange={(event) => {
                setTargetSearch(event.currentTarget.value);
                setActivityError('');
              }}
            />
          </label>
          {targetResults.length > 0 && (
            <div className="simulator-target-results" role="listbox">
              {targetResults.map((deal) => (
                <button
                  aria-selected={targetDealId === deal.id}
                  className="simulator-target-result"
                  key={deal.id}
                  role="option"
                  type="button"
                  onClick={() => {
                    setTargetDealId(deal.id);
                    setTargetSearch(`${deal.name} · ${deal.company}`);
                    setActivityError('');
                  }}
                >
                  <strong>{deal.name}</strong>
                  <span>
                    {deal.company} · {DEAL_STAGE_BY_ID.get(deal.stage)?.label}
                  </span>
                  <code>{deal.id}</code>
                </button>
              ))}
            </div>
          )}
          {targetSearch && targetResults.length === 0 && (
            <p className="simulator-help" role="status">
              No matching deal found. Search again or leave target blank for a
              random teammate update.
            </p>
          )}
          <button
            className="button button-secondary"
            type="button"
            onClick={applyTeammateInterval}
          >
            Apply interval
          </button>

          <button
            className="button button-secondary"
            type="button"
            onClick={triggerTeammateUpdate}
          >
            <UserRound size={15} aria-hidden="true" />
            Trigger teammate update
          </button>
          {snapshot.lastTeammateUpdate && (
            <p className="simulator-help" role="status">
              Last simulated update: {snapshot.lastTeammateUpdate.dealId},
              version {snapshot.lastTeammateUpdate.version} by{' '}
              {OWNERS.find(
                (owner) => owner.id === snapshot.lastTeammateUpdate?.actorId,
              )?.name ?? 'teammate'}
              {snapshot.network.offline
                ? ' · workspace will reconcile when online.'
                : ' · synchronized to the workspace.'}
              {snapshot.lastTeammateUpdate.previousStage &&
                snapshot.lastTeammateUpdate.newStage &&
                ` · ${DEAL_STAGE_BY_ID.get(snapshot.lastTeammateUpdate.previousStage)?.label ?? snapshot.lastTeammateUpdate.previousStage} → ${DEAL_STAGE_BY_ID.get(snapshot.lastTeammateUpdate.newStage)?.label ?? snapshot.lastTeammateUpdate.newStage} · v${snapshot.lastTeammateUpdate.previousVersion} → v${snapshot.lastTeammateUpdate.version}`}
            </p>
          )}
          {activityError && (
            <p className="simulator-error" role="alert">
              {activityError}
            </p>
          )}
        </section>

        <section className="simulator-section">
          <div className="simulator-section-heading">
            <div>
              <h3>Save testing</h3>
              <p>
                Failure and conflict apply to the next eligible request;
                response dropping waits for a successful individual save.
              </p>
            </div>
          </div>
          <div className="simulator-testing-actions">
            <button
              className="button button-secondary"
              type="button"
              onClick={() => pipelineSimulator.armFailNextSave()}
            >
              Fail next save
              {snapshot.failNextSaveArmed && (
                <span className="simulator-armed">Armed</span>
              )}
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => pipelineSimulator.armConflictNextSave()}
            >
              Trigger next conflict
              {snapshot.conflictNextSaveArmed && (
                <span className="simulator-armed">Armed</span>
              )}
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => pipelineSimulator.armDropNextSaveResponse()}
            >
              Drop next individual save response
              {snapshot.dropNextSaveResponseArmed && (
                <span className="simulator-armed">Armed</span>
              )}
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => pipelineSimulator.armDropNextBulkResponse()}
            >
              Drop next bulk batch response
              {snapshot.dropNextBulkResponseArmed && (
                <span className="simulator-armed">Armed</span>
              )}
            </button>
          </div>
          <p className="simulator-help">
            Fail-next and conflict controls affect the next eligible table save.
            Fail-next takes precedence if both controls are armed. Response
            Individual and bulk response dropping are separately armed controls.
          </p>
          {snapshot.dropResponseDiagnostic && (
            <p className="simulator-help" role="status">
              {snapshot.dropResponseDiagnostic}
            </p>
          )}
        </section>

        <footer className="simulator-panel-footer">
          <p>
            Reset changes simulation settings only. Committed in-memory server
            changes remain until the page is refreshed.
          </p>
          <button
            className="button button-secondary"
            type="button"
            onClick={() => {
              pipelineSimulator.resetDefaults();
              setNetworkDraft(pipelineSimulator.getSnapshot().network);
              setTeammateIntervalDraft(
                pipelineSimulator.getSnapshot().teammateIntervalMs,
              );
              setSettingsError('');
              setActivityError('');
            }}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Reset defaults
          </button>
          {onResetDemoData && (
            <button
              className="button button-danger"
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    'Reset demo data? Saved deals, operation history and bulk recovery state will be removed.',
                  )
                ) {
                  void onResetDemoData().then(() => {
                    const reset = pipelineSimulator.getSnapshot();
                    setNetworkDraft(reset.network);
                    setTeammateIntervalDraft(reset.teammateIntervalMs);
                  });
                }
              }}
            >
              <RotateCcw size={14} aria-hidden="true" />
              Reset demo data
            </button>
          )}
        </footer>
      </div>
    </dialog>
  );
}
