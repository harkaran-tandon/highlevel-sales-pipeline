import { useStore } from 'zustand';
import { RotateCcw } from 'lucide-react';
import { DEAL_STAGE_BY_ID } from '../constants';
import { pipelineStore, type UndoEntry } from '../state/pipelineStore';

function RecentStageAction({
  entry,
  onReview,
}: {
  entry: UndoEntry;
  onReview: (dealId: string) => void;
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
        Review Undo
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
        disabled={mutation !== undefined}
        title={
          mutation
            ? 'Resolve the current save before undoing this change'
            : undefined
        }
        type="button"
        onClick={() => {
          void pipelineStore.getState().undo(entry.operationId);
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
}: {
  onReview: (dealId: string) => void;
}) {
  const history = useStore(pipelineStore, (state) => state.undoHistory);
  if (history.length === 0) return null;

  return (
    <section
      aria-label="Recent stage changes"
      aria-live="polite"
      className="recent-stage-actions"
      role="region"
    >
      {history.slice(0, 3).map((entry) => (
        <RecentStageAction
          entry={entry}
          key={entry.operationId}
          onReview={onReview}
        />
      ))}
    </section>
  );
}
