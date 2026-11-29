import { DEAL_STAGE_BY_ID } from '../constants';
import type { DealStage } from '../types';

export type StageTransitionKind =
  'no_change' | 'open_to_open' | 'close' | 'reopen' | 'correct_closed';

export function isClosedStage(stage: DealStage): boolean {
  return DEAL_STAGE_BY_ID.get(stage)?.isOpen === false;
}

export function classifyStageTransition(
  from: DealStage,
  to: DealStage,
): StageTransitionKind {
  if (from === to) return 'no_change';
  const fromClosed = isClosedStage(from);
  const toClosed = isClosedStage(to);
  if (!fromClosed) return toClosed ? 'close' : 'open_to_open';
  return toClosed ? 'correct_closed' : 'reopen';
}

// Only changes that start from a committed closed stage need confirmation.
export function requiresClosedDealConfirmation(
  from: DealStage,
  to: DealStage,
): boolean {
  const kind = classifyStageTransition(from, to);
  return kind === 'reopen' || kind === 'correct_closed';
}

export interface BulkTransitionSummary {
  selectedCount: number;
  openChangeCount: number;
  reopenCount: number;
  correctionCount: number;
  alreadyInTargetCount: number;
  blockedCount: number;
  missingCount: number;
  changeCount: number;
  closedChangeCount: number;
}

export interface BulkTransitionInput {
  stage: DealStage;
  blocked: boolean;
}

export function summarizeBulkTransitions(
  inputs: readonly (BulkTransitionInput | undefined)[],
  targetStage: DealStage,
): BulkTransitionSummary {
  const summary: BulkTransitionSummary = {
    selectedCount: inputs.length,
    openChangeCount: 0,
    reopenCount: 0,
    correctionCount: 0,
    alreadyInTargetCount: 0,
    blockedCount: 0,
    missingCount: 0,
    changeCount: 0,
    closedChangeCount: 0,
  };

  for (const input of inputs) {
    if (!input) {
      summary.missingCount += 1;
      continue;
    }
    const kind = classifyStageTransition(input.stage, targetStage);
    if (kind === 'no_change') {
      summary.alreadyInTargetCount += 1;
    } else if (input.blocked) {
      summary.blockedCount += 1;
    } else if (kind === 'reopen') {
      summary.reopenCount += 1;
    } else if (kind === 'correct_closed') {
      summary.correctionCount += 1;
    } else {
      summary.openChangeCount += 1;
    }
  }

  summary.closedChangeCount = summary.reopenCount + summary.correctionCount;
  summary.changeCount = summary.openChangeCount + summary.closedChangeCount;
  return summary;
}
