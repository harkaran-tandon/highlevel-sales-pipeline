import { describe, expect, it } from 'vitest';
import {
  classifyStageTransition,
  requiresClosedDealConfirmation,
  summarizeBulkTransitions,
} from './stageTransitions';
import { DEAL_STAGE_IDS } from '../constants';
import type { DealStage } from '../types';

const OPEN: DealStage[] = [
  'new_lead',
  'contacted',
  'demo_done',
  'proposal_sent',
  'negotiation',
];

describe('stage transition classification', () => {
  it('allows every open-to-open change without confirmation', () => {
    for (const from of OPEN) {
      for (const to of OPEN) {
        if (from === to) continue;
        expect(classifyStageTransition(from, to)).toBe('open_to_open');
        expect(requiresClosedDealConfirmation(from, to)).toBe(false);
      }
    }
  });

  it('allows open deals to close as Won or Lost without confirmation', () => {
    for (const from of OPEN) {
      for (const to of ['won', 'lost'] as const) {
        expect(classifyStageTransition(from, to)).toBe('close');
        expect(requiresClosedDealConfirmation(from, to)).toBe(false);
      }
    }
  });

  it('requires confirmation to reopen a Won or Lost deal', () => {
    for (const from of ['won', 'lost'] as const) {
      for (const to of OPEN) {
        expect(classifyStageTransition(from, to)).toBe('reopen');
        expect(requiresClosedDealConfirmation(from, to)).toBe(true);
      }
    }
  });

  it('requires confirmation to correct Won to Lost and Lost to Won', () => {
    expect(classifyStageTransition('won', 'lost')).toBe('correct_closed');
    expect(classifyStageTransition('lost', 'won')).toBe('correct_closed');
    expect(requiresClosedDealConfirmation('won', 'lost')).toBe(true);
    expect(requiresClosedDealConfirmation('lost', 'won')).toBe(true);
  });

  it('treats same-stage selection as a no-op for every stage', () => {
    for (const stage of DEAL_STAGE_IDS) {
      expect(classifyStageTransition(stage, stage)).toBe('no_change');
      expect(requiresClosedDealConfirmation(stage, stage)).toBe(false);
    }
  });
});

describe('bulk transition summary', () => {
  it('separates open changes, reopened and corrected closed deals, and skips', () => {
    const summary = summarizeBulkTransitions(
      [
        { stage: 'new_lead', blocked: false },
        { stage: 'contacted', blocked: false },
        { stage: 'won', blocked: false },
        { stage: 'won', blocked: false },
        { stage: 'lost', blocked: false },
        { stage: 'negotiation', blocked: true },
        { stage: 'negotiation', blocked: false },
        undefined,
      ],
      'negotiation',
    );

    expect(summary).toEqual({
      selectedCount: 8,
      openChangeCount: 2,
      reopenCount: 3,
      correctionCount: 0,
      alreadyInTargetCount: 2,
      blockedCount: 0,
      missingCount: 1,
      changeCount: 5,
      closedChangeCount: 3,
    });
  });

  it('counts Won and Lost corrections separately from reopened deals', () => {
    const summary = summarizeBulkTransitions(
      [
        { stage: 'lost', blocked: false },
        { stage: 'lost', blocked: true },
        { stage: 'won', blocked: false },
        { stage: 'contacted', blocked: false },
      ],
      'won',
    );

    expect(summary).toMatchObject({
      selectedCount: 4,
      correctionCount: 1,
      reopenCount: 0,
      openChangeCount: 1,
      alreadyInTargetCount: 1,
      blockedCount: 1,
      closedChangeCount: 1,
      changeCount: 2,
    });
    const accounted =
      summary.changeCount +
      summary.alreadyInTargetCount +
      summary.blockedCount +
      summary.missingCount;
    expect(accounted).toBe(summary.selectedCount);
  });
});
