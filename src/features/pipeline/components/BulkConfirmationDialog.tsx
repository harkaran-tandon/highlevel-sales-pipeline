import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { DEAL_STAGE_BY_ID } from '../constants';
import type { DealStage } from '../types';
import type { BulkTransitionSummary } from '../utils/stageTransitions';

interface BulkConfirmationDialogProps {
  summary: BulkTransitionSummary;
  inViewCount: number;
  outsideViewCount: number;
  targetStage: DealStage;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function BulkConfirmationDialog({
  summary,
  inViewCount,
  outsideViewCount,
  targetStage,
  onCancel,
  onConfirm,
}: BulkConfirmationDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const ignoreCleanupClose = useRef(false);
  const targetLabel = DEAL_STAGE_BY_ID.get(targetStage)?.label ?? targetStage;
  const { selectedCount, changeCount, closedChangeCount } = summary;
  const skippedCount =
    summary.alreadyInTargetCount + summary.blockedCount + summary.missingCount;
  const plural = (count: number) => (count === 1 ? 'deal' : 'deals');
  const countRow = (label: string, count: number) => (
    <div>
      <dt>{label}</dt>
      <dd>
        {count.toLocaleString()} {plural(count)}
      </dd>
    </div>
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

  function close() {
    onCancel();
    dialogRef.current?.close();
  }

  return (
    <dialog
      aria-describedby="bulk-confirmation-description"
      aria-labelledby="bulk-confirmation-title"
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
        onCancel();
      }}
    >
      <div className="mutation-review-content">
        <header className="mutation-review-header">
          <div>
            <p className="eyebrow">Confirm bulk stage change</p>
            <h2 id="bulk-confirmation-title">
              Move {selectedCount.toLocaleString()} selected{' '}
              {plural(selectedCount)}?
            </h2>
          </div>
          <button
            aria-label="Close confirmation"
            className="icon-button"
            type="button"
            onClick={close}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="mutation-review-body">
          <dl className="bulk-confirmation-counts">
            {countRow('Selected', selectedCount)}
            {outsideViewCount > 0 && countRow('In current view', inViewCount)}
            {outsideViewCount > 0 &&
              countRow('Outside current view', outsideViewCount)}
            {countRow('Eligible changes', changeCount)}
            {countRow('Open deals', summary.openChangeCount)}
            {summary.reopenCount > 0 &&
              countRow('Closed deals to reopen', summary.reopenCount)}
            {summary.correctionCount > 0 &&
              countRow('Closed deals to correct', summary.correctionCount)}
            {countRow('Skipped', skippedCount)}
          </dl>
          <p id="bulk-confirmation-description">
            Eligible deals will move to {targetLabel}.
            {closedChangeCount > 0 &&
              ` ${closedChangeCount.toLocaleString()} selected closed ${plural(closedChangeCount)} will be changed, which may affect pipeline reporting.`}
            {targetStage === 'lost' &&
              ' Closed deals leave open-deal views and metrics.'}{' '}
            Skipped records are already in this stage or blocked by an
            unresolved save.
          </p>
          <p className="bulk-confirmation-note">
            Only records that successfully change can be undone. Undo checks
            each saved version and may require conflict review.
          </p>
        </div>
        <footer className="mutation-review-footer">
          <button
            className="button button-secondary"
            type="button"
            onClick={close}
          >
            Cancel
          </button>
          <button
            className="button button-primary"
            type="button"
            onClick={() => {
              onConfirm();
              dialogRef.current?.close();
            }}
          >
            {closedChangeCount > 0
              ? 'Confirm closed-deal changes'
              : 'Confirm move'}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
