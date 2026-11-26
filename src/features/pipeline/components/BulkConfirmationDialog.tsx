import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { DEAL_STAGE_BY_ID } from '../constants';
import type { DealStage } from '../types';

interface BulkConfirmationDialogProps {
  selectedCount: number;
  changeCount: number;
  targetStage: DealStage;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function BulkConfirmationDialog({
  selectedCount,
  changeCount,
  targetStage,
  onCancel,
  onConfirm,
}: BulkConfirmationDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const ignoreCleanupClose = useRef(false);
  const targetLabel = DEAL_STAGE_BY_ID.get(targetStage)?.label ?? targetStage;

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
              Move {selectedCount.toLocaleString()} selected deals?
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
          <p id="bulk-confirmation-description">
            Up to {changeCount.toLocaleString()} deals will move to{' '}
            {targetLabel}.
            {targetStage === 'lost' &&
              ' Closed deals leave open-deal views and metrics.'}{' '}
            Records already in this stage or blocked by an unresolved save will
            be reported as skipped.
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
            Confirm move
          </button>
        </footer>
      </div>
    </dialog>
  );
}
