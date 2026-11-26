import { useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { X } from 'lucide-react';
import { DEAL_STAGE_BY_ID } from '../constants';
import { getCommittedDeal, pipelineStore } from '../state/pipelineStore';

interface MutationReviewDialogProps {
  dealId: string;
  onClose: () => void;
}

export default function MutationReviewDialog({
  dealId,
  onClose,
}: MutationReviewDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const ignoreCleanupClose = useRef(false);
  const deal = useStore(pipelineStore, (state) =>
    getCommittedDeal(state, dealId),
  );
  const intention = useStore(pipelineStore, (state) =>
    state.pendingIntentions.get(dealId),
  );
  const mutation = useStore(pipelineStore, (state) =>
    state.mutationStates.get(dealId),
  );
  const operation = useStore(pipelineStore, (state) =>
    state.operationMetadata.get(dealId),
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) {
        ignoreCleanupClose.current = true;
        dialog.close();
      }
    };
  }, []);

  if (!deal || !mutation || !operation) return null;

  const isConflict = mutation.status === 'conflict';
  const isUncertain = mutation.status === 'uncertain';
  const isUndo = operation.mode === 'undo' || operation.mode === 'bulk_undo';
  const isBulk = operation.mode === 'bulk' || operation.mode === 'bulk_undo';
  const savedStage = DEAL_STAGE_BY_ID.get(deal.stage)?.label ?? deal.stage;
  const intendedStage =
    DEAL_STAGE_BY_ID.get(intention ?? operation.request.targetStage)?.label ??
    operation.request.targetStage;

  function close() {
    onClose();
    dialogRef.current?.close();
  }

  return (
    <dialog
      aria-describedby="mutation-review-description"
      aria-labelledby="mutation-review-title"
      className="mutation-review-dialog"
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          close();
        }
      }}
      onClose={() => {
        if (ignoreCleanupClose.current) {
          ignoreCleanupClose.current = false;
          return;
        }
        onClose();
      }}
    >
      <div className="mutation-review-content">
        <header className="mutation-review-header">
          <div>
            <p className="eyebrow">Deal save status</p>
            <h2 id="mutation-review-title">
              {isConflict
                ? 'Review stage conflict'
                : isUndo
                  ? 'Review Undo'
                  : isUncertain
                    ? 'Confirm save status'
                    : 'Review failed save'}
            </h2>
            <p id="mutation-review-description">{deal.name}</p>
          </div>
          <button
            aria-label="Close save status"
            className="icon-button"
            type="button"
            onClick={close}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>

        <div className="mutation-review-body">
          {isConflict ? (
            <p>
              Another teammate changed this deal. Review the latest saved stage
              before deciding whether to keep it or reapply your intention.
            </p>
          ) : (
            <p>{mutation.reason ?? 'This stage change was not saved.'}</p>
          )}
          <dl className="mutation-stage-comparison">
            <div>
              <dt>Latest saved stage</dt>
              <dd>{savedStage}</dd>
            </div>
            <div>
              <dt>Your intended stage</dt>
              <dd>{intendedStage}</dd>
            </div>
          </dl>
        </div>

        <footer className="mutation-review-footer">
          {isConflict ? (
            <>
              <button
                className="button button-secondary"
                type="button"
                onClick={() => {
                  pipelineStore.getState().keepLatest(dealId);
                  close();
                }}
              >
                Keep latest
              </button>
              <button
                className="button button-primary"
                type="button"
                onClick={() => {
                  void pipelineStore.getState().applyMyChange(dealId);
                  close();
                }}
              >
                Apply my change
              </button>
            </>
          ) : (
            <>
              {mutation.retryable && (
                <button
                  className="button button-primary"
                  type="button"
                  onClick={() => {
                    void pipelineStore.getState().retry(dealId);
                    close();
                  }}
                >
                  {isUncertain
                    ? 'Check save status'
                    : isUndo
                      ? 'Retry Undo'
                      : isBulk
                        ? 'Retry this record'
                        : 'Retry save'}
                </button>
              )}
              {!isUncertain && (
                <button
                  className="button button-secondary"
                  type="button"
                  onClick={() => {
                    pipelineStore.getState().revert(dealId);
                    close();
                  }}
                >
                  {isBulk
                    ? isUndo
                      ? 'Skip Undo'
                      : 'Skip this record'
                    : isUndo
                      ? 'Cancel Undo'
                      : 'Revert change'}
                </button>
              )}
            </>
          )}
        </footer>
      </div>
    </dialog>
  );
}
