import { useEffect, useMemo } from 'react';
import type { Ref } from 'react';
import { useStore } from 'zustand';
import { RotateCcw } from 'lucide-react';
import { DEAL_STAGE_BY_ID } from '../constants';
import {
  getCommittedDeal,
  pipelineStore,
  type UndoEntry,
} from '../state/pipelineStore';

function RecentStageAction({
  entry,
  onReview,
  onRecoveryAvailable,
  onUndoSettled,
}: {
  entry: UndoEntry;
  onReview: (dealId: string) => void;
  onRecoveryAvailable: (dealId: string) => void;
  onUndoSettled: (dealId: string, succeeded: boolean) => void;
}) {
  const mutation = useStore(pipelineStore, (state) =>
    state.mutationStates.get(entry.dealId),
  );
  const operation = useStore(pipelineStore, (state) =>
    state.operationMetadata.get(entry.dealId),
  );
  const stage =
    DEAL_STAGE_BY_ID.get(entry.committedStage)?.label ?? entry.committedStage;

  if (mutation && operation?.mode === 'undo') {
    if (mutation.status === 'saving') {
      return (
        <span className="recent-stage-action-status" role="status">
          Undoing {entry.dealName}
        </span>
      );
    }
    return (
      <button
        className="recent-stage-review"
        type="button"
        onClick={() => onReview(entry.dealId)}
      >
        {mutation.status === 'uncertain' ? 'Check Undo status' : 'Review Undo'}
      </button>
    );
  }

  return (
    <span className="recent-stage-action">
      <span>
        Saved {entry.dealName} as {stage}
      </span>
      <button
        aria-label={`Undo moving ${entry.dealName} to ${stage}`}
        className="recent-stage-undo"
        data-undo-deal-id={entry.dealId}
        disabled={mutation !== undefined}
        title={
          mutation
            ? 'Resolve the current save before undoing this change'
            : undefined
        }
        type="button"
        onClick={() => {
          void pipelineStore
            .getState()
            .undo(entry.operationId)
            .then((result) => {
              if (result?.type !== 'success') {
                onRecoveryAvailable(entry.dealId);
              }
              onUndoSettled(entry.dealId, result?.type === 'success');
            });
        }}
      >
        <RotateCcw size={13} aria-hidden="true" />
        Undo
      </button>
    </span>
  );
}

export default function RecentStageActions({
  onReview,
  onRecoveryAvailable,
  onUndoSettled,
  recoveryDealIds,
  onForgetRecoveries,
  containerRef,
}: {
  onReview: (dealId: string) => void;
  onRecoveryAvailable: (dealId: string) => void;
  onUndoSettled: (dealId: string, succeeded: boolean) => void;
  recoveryDealIds: readonly string[];
  onForgetRecoveries: (dealIds: readonly string[]) => void;
  containerRef?: Ref<HTMLElement>;
}) {
  const history = useStore(pipelineStore, (state) => state.undoHistory);
  const mutationStates = useStore(
    pipelineStore,
    (state) => state.mutationStates,
  );
  const operationMetadata = useStore(
    pipelineStore,
    (state) => state.operationMetadata,
  );
  const committedBuckets = useStore(
    pipelineStore,
    (state) => state.committedBuckets,
  );
  const recoveryItems = useMemo(
    () =>
      recoveryDealIds.flatMap((dealId) => {
        const mutation = mutationStates.get(dealId);
        const operation = operationMetadata.get(dealId);
        if (
          !mutation ||
          !operation ||
          (operation.mode !== 'stage' && operation.mode !== 'undo')
        ) {
          return [];
        }
        const deal = getCommittedDeal({ committedBuckets }, dealId);
        return deal ? [{ deal, mutation, operation }] : [];
      }),
    [recoveryDealIds, mutationStates, operationMetadata, committedBuckets],
  );
  const activeRecoveryIds = useMemo(
    () => new Set(recoveryItems.map(({ deal }) => deal.id)),
    [recoveryItems],
  );
  const availableHistory = history.filter(
    (entry) => !activeRecoveryIds.has(entry.dealId),
  );

  useEffect(() => {
    const staleIds = recoveryDealIds.filter(
      (dealId) => !activeRecoveryIds.has(dealId),
    );
    if (staleIds.length > 0) onForgetRecoveries(staleIds);
  }, [recoveryDealIds, activeRecoveryIds, onForgetRecoveries]);

  if (availableHistory.length === 0 && recoveryItems.length === 0) return null;

  function renderHistory(entries: readonly UndoEntry[]) {
    return entries.map((entry) => (
      <RecentStageAction
        entry={entry}
        key={entry.operationId}
        onRecoveryAvailable={onRecoveryAvailable}
        onReview={onReview}
        onUndoSettled={onUndoSettled}
      />
    ));
  }

  return (
    <section
      aria-label="Recent stage changes and saves needing review"
      className="recent-stage-actions"
      ref={containerRef}
      role="region"
      tabIndex={-1}
    >
      {recoveryItems.map(({ deal, mutation, operation }) => (
        <span
          className="recent-stage-action-status"
          key={deal.id}
          role="status"
          aria-live="polite"
        >
          {mutation.status === 'saving' ? (
            operation.mode === 'undo' ? (
              `Undoing ${deal.name}`
            ) : (
              `Saving ${deal.name}`
            )
          ) : (
            <button
              data-recovery-deal-id={deal.id}
              className="recent-stage-review"
              type="button"
              onClick={() => onReview(deal.id)}
            >
              {mutation.status === 'conflict'
                ? `Review conflict · ${deal.name}`
                : mutation.status === 'uncertain'
                  ? `Check save status · ${deal.name}`
                  : operation.mode === 'undo'
                    ? `Review Undo · ${deal.name}`
                    : `Review failed save · ${deal.name}`}
            </button>
          )}
        </span>
      ))}
      {renderHistory(availableHistory.slice(0, 3))}
      {availableHistory.length > 3 && (
        <details className="recent-stage-older">
          <summary>{availableHistory.length - 3} earlier changes</summary>
          {renderHistory(availableHistory.slice(3))}
        </details>
      )}
    </section>
  );
}
