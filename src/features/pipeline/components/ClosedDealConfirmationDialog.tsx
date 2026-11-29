import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { DEAL_STAGE_BY_ID } from '../constants';
import type { DealStage } from '../types';
import { classifyStageTransition } from '../utils/stageTransitions';

interface ClosedDealConfirmationDialogProps {
  dealName: string;
  fromStage: DealStage;
  toStage: DealStage;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function ClosedDealConfirmationDialog({
  dealName,
  fromStage,
  toStage,
  onCancel,
  onConfirm,
}: ClosedDealConfirmationDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const ignoreCleanupClose = useRef(false);
  const fromLabel = DEAL_STAGE_BY_ID.get(fromStage)?.label ?? fromStage;
  const toLabel = DEAL_STAGE_BY_ID.get(toStage)?.label ?? toStage;
  const isReopen = classifyStageTransition(fromStage, toStage) === 'reopen';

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
      aria-describedby="closed-deal-confirmation-description"
      aria-labelledby="closed-deal-confirmation-title"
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
            <p className="eyebrow">
              {isReopen ? 'Reopen closed deal' : 'Correct closed status'}
            </p>
            <h2 id="closed-deal-confirmation-title">
              {isReopen
                ? `Reopen ${dealName} as ${toLabel}?`
                : `Change ${dealName} from ${fromLabel} to ${toLabel}?`}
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
          <p id="closed-deal-confirmation-description">
            {isReopen
              ? `This deal is currently ${fromLabel}. Reopening it returns it to open-deal views and metrics.`
              : `This deal is currently recorded as ${fromLabel}. Correcting it to ${toLabel} changes its closed outcome.`}{' '}
            Changing a closed deal may affect pipeline reporting.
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
            {isReopen ? 'Reopen deal' : 'Correct status'}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
