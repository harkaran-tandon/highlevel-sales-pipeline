import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { AlertTriangle, Check, RotateCcw, X } from 'lucide-react';
import { DEAL_STAGE_BY_ID } from '../constants';
import {
  getBulkRecord,
  getCommittedDeal,
  pipelineStore,
} from '../state/pipelineStore';
import type { BulkOperation } from '../state/pipelineStore';
import type { DealStage } from '../types';

function ConflictItem({
  operation,
  dealId,
}: {
  operation: BulkOperation;
  dealId: string;
}) {
  const record = getBulkRecord(operation, dealId);
  const deal = useStore(pipelineStore, (state) =>
    getCommittedDeal(state, dealId),
  );
  const intended = useStore(pipelineStore, (state) =>
    state.pendingIntentions.get(dealId),
  );
  const operationMetadata = useStore(pipelineStore, (state) =>
    state.operationMetadata.get(dealId),
  );
  const savedLabel = deal
    ? (DEAL_STAGE_BY_ID.get(deal.stage)?.label ?? deal.stage)
    : 'Unavailable';
  const intendedStage = intended ?? record?.request?.targetStage;
  const intendedLabel = intendedStage
    ? (DEAL_STAGE_BY_ID.get(intendedStage)?.label ?? intendedStage)
    : 'Unavailable';
  const undoConflict = operationMetadata?.mode === 'bulk_undo';

  if (!record || !deal) return null;

  return (
    <li className="bulk-conflict-item">
      <div className="bulk-conflict-details">
        <strong>{record.dealName}</strong>
        <span>
          Latest: {savedLabel} · v{deal.version}
        </span>
        <span>
          {undoConflict ? 'Undo intended' : 'Bulk intended'}: {intendedLabel}
        </span>
      </div>
      <div className="bulk-conflict-actions">
        <button
          className="button button-secondary"
          type="button"
          onClick={() => {
            void pipelineStore
              .getState()
              .resolveBulkConflict(dealId, 'keep_latest');
          }}
        >
          Keep latest
        </button>
        <button
          className="button button-primary"
          type="button"
          disabled={intendedStage === undefined || deal.stage === intendedStage}
          onClick={() => {
            void pipelineStore
              .getState()
              .resolveBulkConflict(dealId, 'apply_intended');
          }}
        >
          Apply intended
        </button>
      </div>
    </li>
  );
}

function BulkConflictDialog({
  operation,
  onClose,
}: {
  operation: BulkOperation;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const ignoreCleanupClose = useRef(false);
  const [page, setPage] = useState(0);
  const currentOperation = useStore(pipelineStore, (state) =>
    state.bulkOperation?.id === operation.id ? state.bulkOperation : operation,
  );
  const pageSize = 10;
  const conflictIds = currentOperation.conflictIds;
  const pageCount = Math.max(1, Math.ceil(conflictIds.length / pageSize));
  const activePage = Math.min(page, pageCount - 1);
  const pageIds = conflictIds.slice(
    activePage * pageSize,
    (activePage + 1) * pageSize,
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

  return (
    <dialog
      aria-labelledby="bulk-conflict-title"
      className="mutation-review-dialog bulk-conflict-dialog"
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
        dialogRef.current?.close();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
          dialogRef.current?.close();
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
            <p className="eyebrow">
              Bulk operation · {conflictIds.length} unresolved
            </p>
            <h2 id="bulk-conflict-title">Review conflicts</h2>
          </div>
          <button
            aria-label="Close conflict review"
            className="icon-button"
            type="button"
            onClick={() => {
              onClose();
              dialogRef.current?.close();
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="mutation-review-body bulk-conflict-body">
          <p>
            Each decision is version-checked. Applying the intended stage
            creates a new save; it never forces an overwrite.
          </p>
          {pageIds.length > 0 ? (
            <ul className="bulk-conflict-list">
              {pageIds.map((dealId) => (
                <ConflictItem
                  dealId={dealId}
                  key={dealId}
                  operation={currentOperation}
                />
              ))}
            </ul>
          ) : (
            <p>No unresolved conflicts.</p>
          )}
        </div>
        <footer className="mutation-review-footer bulk-conflict-pagination">
          <span>
            {conflictIds.length === 0
              ? '0 conflicts'
              : `${activePage * pageSize + 1}–${Math.min((activePage + 1) * pageSize, conflictIds.length)} of ${conflictIds.length}`}
          </span>
          <button
            className="button button-secondary"
            type="button"
            disabled={activePage === 0}
            onClick={() => setPage((current) => Math.max(0, current - 1))}
          >
            Previous
          </button>
          <button
            className="button button-secondary"
            type="button"
            disabled={activePage + 1 >= pageCount}
            onClick={() =>
              setPage((current) => Math.min(pageCount - 1, current + 1))
            }
          >
            Next
          </button>
        </footer>
      </div>
    </dialog>
  );
}

function formatStage(stage: DealStage): string {
  return DEAL_STAGE_BY_ID.get(stage)?.label ?? stage;
}

function formatCount(count: number, singular: string): string {
  return `${count.toLocaleString()} ${singular}${count === 1 ? '' : 's'}`;
}

export default function BulkOperationPanel() {
  const operation = useStore(pipelineStore, (state) => state.bulkOperation);
  const [reviewConflicts, setReviewConflicts] = useState(false);
  if (!operation) return null;

  const counts = operation.counts;
  const completed =
    counts.succeeded +
    counts.failed +
    counts.conflict +
    counts.skipped +
    counts.invalid;
  const undoPhase =
    operation.phase === 'undoing' || operation.phase === 'retrying_undo';
  const total = undoPhase
    ? Object.values(operation.undoCounts).reduce((sum, count) => sum + count, 0)
    : operation.total;
  const processed = undoPhase
    ? operation.undoCounts.succeeded +
      operation.undoCounts.failed +
      operation.undoCounts.conflict +
      operation.undoCounts.skipped +
      operation.undoCounts.invalid
    : completed;
  const processing = undoPhase
    ? operation.undoCounts.processing
    : counts.processing;
  const percent = total === 0 ? 100 : Math.floor((processed / total) * 100);
  const running = operation.phase !== 'complete';
  const stageLabel = formatStage(operation.targetStage);
  const canDismiss =
    !running &&
    counts.failed === 0 &&
    counts.conflict === 0 &&
    operation.undoCounts.failed === 0 &&
    operation.undoCounts.conflict === 0 &&
    !operation.undoInProgress;
  const undoRemaining = operation.succeededIds.filter(
    (dealId) => getBulkRecord(operation, dealId)?.undoStatus === undefined,
  ).length;
  const runningSummary = undoPhase
    ? `Undoing ${formatCount(total, 'deal')}`
    : operation.phase === 'resolving'
      ? `Resolving ${formatCount(total, 'conflict')}`
      : `${operation.phase === 'retrying' ? 'Retrying' : 'Moving'} ${formatCount(operation.total, 'deal')} to ${stageLabel}`;

  return (
    <>
      <section
        aria-label="Bulk stage operation"
        className="bulk-operation-panel"
        role="region"
      >
        <div className="bulk-operation-heading">
          <div>
            <strong aria-atomic="true" aria-live="polite" role="status">
              {running
                ? runningSummary
                : `Bulk move to ${stageLabel} · ${operation.total.toLocaleString()} selected`}
            </strong>
            <span>
              {running
                ? `${processed.toLocaleString()} of ${total.toLocaleString()} completed · ${processing.toLocaleString()} processing · ${percent}%`
                : `${counts.succeeded.toLocaleString()} updated · ${counts.failed.toLocaleString()} failed · ${counts.conflict.toLocaleString()} conflicts · ${counts.skipped.toLocaleString()} skipped · ${counts.invalid.toLocaleString()} invalid`}
            </span>
          </div>
          {running && (
            <span className="bulk-running-indicator">
              <span className="status-indicator" />
              In progress
            </span>
          )}
        </div>
        <progress
          aria-label="Bulk operation progress"
          aria-valuetext={`${processed.toLocaleString()} of ${total.toLocaleString()} completed; ${processing.toLocaleString()} processing`}
          className="bulk-operation-progress"
          max={Math.max(total, 1)}
          value={processed}
        />
        {(operation.undoInProgress || operation.undoCounts.succeeded > 0) && (
          <p className="bulk-undo-progress" role="status">
            Undo: {operation.undoCounts.succeeded.toLocaleString()} restored
            {operation.undoCounts.failed > 0 &&
              ` · ${operation.undoCounts.failed.toLocaleString()} failed`}
            {operation.undoCounts.conflict > 0 &&
              ` · ${operation.undoCounts.conflict.toLocaleString()} conflicts`}
          </p>
        )}
        <div className="bulk-operation-actions">
          {counts.failed > 0 && !running && (
            <button
              className="button button-secondary"
              type="button"
              onClick={() => void pipelineStore.getState().retryBulkFailures()}
            >
              Retry {counts.failed.toLocaleString()} failed
            </button>
          )}
          {counts.conflict + operation.undoCounts.conflict > 0 && !running && (
            <button
              className="button button-secondary"
              type="button"
              onClick={() => setReviewConflicts(true)}
            >
              <AlertTriangle size={14} aria-hidden="true" />
              Review {counts.conflict + operation.undoCounts.conflict} conflicts
            </button>
          )}
          {undoRemaining > 0 && !running && (
            <button
              className="button button-secondary"
              type="button"
              onClick={() => void pipelineStore.getState().undoBulk()}
            >
              <RotateCcw size={14} aria-hidden="true" />
              Undo {formatCount(undoRemaining, 'successful move')}
            </button>
          )}
          {operation.undoIds.some(
            (dealId) =>
              getBulkRecord(operation, dealId)?.undoStatus === 'failed',
          ) &&
            !running && (
              <button
                className="button button-secondary"
                type="button"
                onClick={() => void pipelineStore.getState().retryBulkUndo()}
              >
                Retry failed Undo
              </button>
            )}
          {canDismiss && (
            <button
              className="text-button bulk-dismiss-button"
              type="button"
              title="Clear this operation summary and any remaining Undo eligibility."
              onClick={() => pipelineStore.getState().dismissBulk()}
            >
              <Check size={14} aria-hidden="true" />
              Dismiss results
            </button>
          )}
        </div>
        {(counts.failed > 0 || counts.conflict > 0) && !running && (
          <p className="bulk-operation-notice">
            Failures are not committed; conflicts are unresolved. Successful
            records are not retried.
          </p>
        )}
      </section>
      {reviewConflicts && (
        <BulkConflictDialog
          operation={operation}
          onClose={() => setReviewConflicts(false)}
        />
      )}
    </>
  );
}
