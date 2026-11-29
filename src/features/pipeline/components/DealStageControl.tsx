import { useStore } from 'zustand';
import { AlertCircle, Check, CircleDashed, TriangleAlert } from 'lucide-react';
import { DEAL_STAGE_BY_ID, DEAL_STAGES } from '../constants';
import { getCommittedDeal, pipelineStore } from '../state/pipelineStore';
import { requiresClosedDealConfirmation } from '../utils/stageTransitions';
import type { StageUpdateResult } from '../api/apiTypes';
import type { Deal, DealStage } from '../types';
import AccessibleSelect from '@/components/ui/AccessibleSelect';

export interface ClosedStageChangeRequest {
  dealId: string;
  dealName: string;
  fromStage: DealStage;
  toStage: DealStage;
  expectedVersion: number;
}

interface DealStageControlProps {
  deal: Deal;
  onRequestClosedStageChange?: (request: ClosedStageChangeRequest) => void;
  stageSelectRef?: (element: HTMLButtonElement | null) => void;
  onFocusReturn?: () => void;
  onSaveResult?: (dealId: string, result: StageUpdateResult | null) => void;
}

interface DealSaveStatusProps extends DealStageControlProps {
  onReview: (dealId: string) => void;
}

export function DealStageControl({
  deal,
  onRequestClosedStageChange,
  stageSelectRef,
  onFocusReturn,
  onSaveResult,
}: DealStageControlProps) {
  const intention = useStore(pipelineStore, (state) =>
    state.pendingIntentions.get(deal.id),
  );
  const mutation = useStore(pipelineStore, (state) =>
    state.mutationStates.get(deal.id),
  );
  const stage = intention ?? deal.stage;
  const metadata = DEAL_STAGE_BY_ID.get(stage);

  return (
    <AccessibleSelect
      ariaLabel={`Change stage for ${deal.name}`}
      className="stage-control"
      disabled={mutation !== undefined}
      options={DEAL_STAGES.map((item) => ({
        value: item.id,
        label: item.label,
        color: item.barColor,
      }))}
      tabIndex={-1}
      triggerRefCallback={stageSelectRef}
      triggerStyle={
        metadata
          ? {
              color: metadata.textColor,
              backgroundColor: metadata.backgroundColor,
              borderColor: `color-mix(in srgb, ${metadata.barColor} 28%, white)`,
            }
          : undefined
      }
      value={stage}
      onChange={(value) => {
        const targetStage = value as DealStage;
        const committed = getCommittedDeal(pipelineStore.getState(), deal.id);
        if (
          committed &&
          onRequestClosedStageChange &&
          requiresClosedDealConfirmation(committed.stage, targetStage)
        ) {
          onRequestClosedStageChange({
            dealId: committed.id,
            dealName: committed.name,
            fromStage: committed.stage,
            toStage: targetStage,
            expectedVersion: committed.version,
          });
          return;
        }
        void pipelineStore
          .getState()
          .saveStage(deal.id, targetStage)
          .then((result) => onSaveResult?.(deal.id, result));
        onFocusReturn?.();
      }}
    />
  );
}

export function DealSaveStatus({ deal, onReview }: DealSaveStatusProps) {
  const mutation = useStore(pipelineStore, (state) =>
    state.mutationStates.get(deal.id),
  );
  const operation = useStore(pipelineStore, (state) =>
    state.operationMetadata.get(deal.id),
  );
  const actionFeedback = useStore(pipelineStore, (state) =>
    state.actionFeedback.get(deal.id),
  );

  if (!mutation) {
    if (actionFeedback) {
      return (
        <span className="save-status-announcement" role="status">
          <button
            aria-label={`Action unavailable: ${actionFeedback}`}
            className="save-status-button is-failed"
            type="button"
            onClick={() =>
              pipelineStore.getState().clearActionFeedback(deal.id)
            }
          >
            <AlertCircle size={13} aria-hidden="true" />
            {actionFeedback}
          </button>
          <span className="sr-only">{actionFeedback}</span>
        </span>
      );
    }
    return (
      <span className="save-status status-idle">
        <Check size={13} aria-hidden="true" />
        Up to date
      </span>
    );
  }

  if (mutation.status === 'saving') {
    return (
      <span className="save-status status-saving" role="status">
        <CircleDashed size={13} aria-hidden="true" />
        {operation?.mode === 'undo' ? 'Undoing' : 'Saving'}
      </span>
    );
  }

  const conflict = mutation.status === 'conflict';
  const uncertain = mutation.status === 'uncertain';
  return (
    <span aria-live="polite" className="save-status-announcement" role="status">
      <button
        aria-label={`${conflict ? 'Review conflict' : uncertain ? 'Check save status' : 'Review failed save'} for ${deal.name}`}
        className={`save-status-button${conflict ? ' is-conflict' : uncertain ? ' is-uncertain' : ' is-failed'}`}
        type="button"
        onClick={() => onReview(deal.id)}
      >
        {conflict || uncertain ? (
          <TriangleAlert size={13} aria-hidden="true" />
        ) : (
          <AlertCircle size={13} aria-hidden="true" />
        )}
        {conflict
          ? 'Conflict · Review'
          : uncertain
            ? 'Save status · Check'
            : 'Not saved · Review'}
      </button>
    </span>
  );
}
