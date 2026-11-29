import { Check } from 'lucide-react';
import AccessibleSelect from '@/components/ui/AccessibleSelect';
import { DEAL_STAGES } from '../constants';
import type { DealStage } from '../types';

export default function BulkActionBar({
  count,
  targetStage,
  operationActive,
  onTargetChange,
  onMove,
  onClear,
}: {
  count: number;
  targetStage: DealStage | '';
  operationActive: boolean;
  onTargetChange: (stage: DealStage | '') => void;
  onMove: () => void;
  onClear: () => void;
}) {
  if (count === 0) return null;

  return (
    <div
      className={`bulk-action-bar${operationActive ? ' is-suppressed' : ''}`}
      role="region"
      aria-label="Selected deal actions"
    >
      <div className="bulk-selection-summary">
        <span className="bulk-selection-check">
          <Check size={14} aria-hidden="true" />
        </span>
        <strong>{count.toLocaleString()} selected</strong>
        <button className="text-button" type="button" onClick={onClear}>
          Clear selection
        </button>
      </div>
      <div className="bulk-controls">
        <label className="sr-only" htmlFor="bulk-stage">
          Destination stage
        </label>
        <AccessibleSelect
          ariaLabel="Destination stage"
          className="bulk-destination-select"
          options={[
            { value: '', label: 'Move to stage', disabled: true },
            ...DEAL_STAGES.map((stage) => ({
              value: stage.id,
              label: stage.label,
              color: stage.barColor,
            })),
          ]}
          placeholder="Move to stage"
          value={targetStage}
          onChange={(value) => onTargetChange(value as DealStage | '')}
        />
        <button
          className="button button-primary bulk-move-button"
          type="button"
          disabled={!targetStage || operationActive}
          title={
            operationActive
              ? 'Finish or dismiss the current bulk operation before starting another.'
              : !targetStage
                ? 'Choose a destination stage.'
                : undefined
          }
          onClick={onMove}
        >
          Move {count.toLocaleString()} {count === 1 ? 'deal' : 'deals'}
        </button>
        {operationActive && (
          <span className="preview-label">Operation in progress</span>
        )}
      </div>
    </div>
  );
}
