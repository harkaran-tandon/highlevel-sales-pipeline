import type { DealStage, DealStageMetadata } from './types';

export const DEFAULT_DATASET_SIZE = 50_000;
export const DEFAULT_RANDOM_SEED = 20_261_126;
export const DEFAULT_REFERENCE_TIMESTAMP = Date.UTC(2026, 10, 26, 12, 0, 0);
export const STAGNANT_AFTER_DAYS = 30;
export const CURRENT_USER_ID = 'owner-maya-chen';

export const DEAL_STAGES = [
  {
    id: 'new_lead',
    label: 'New Lead',
    order: 0,
    textColor: '#475569',
    backgroundColor: '#f1f5f9',
    barColor: '#94a3b8',
    isOpen: true,
  },
  {
    id: 'contacted',
    label: 'Contacted',
    order: 1,
    textColor: '#1d4ed8',
    backgroundColor: '#eff6ff',
    barColor: '#60a5fa',
    isOpen: true,
  },
  {
    id: 'demo_done',
    label: 'Demo Done',
    order: 2,
    textColor: '#6d28d9',
    backgroundColor: '#f5f3ff',
    barColor: '#a78bfa',
    isOpen: true,
  },
  {
    id: 'proposal_sent',
    label: 'Proposal Sent',
    order: 3,
    textColor: '#a16207',
    backgroundColor: '#fefce8',
    barColor: '#facc15',
    isOpen: true,
  },
  {
    id: 'negotiation',
    label: 'Negotiation',
    order: 4,
    textColor: '#c2410c',
    backgroundColor: '#fff7ed',
    barColor: '#fb923c',
    isOpen: true,
  },
  {
    id: 'won',
    label: 'Won',
    order: 5,
    textColor: '#15803d',
    backgroundColor: '#f0fdf4',
    barColor: '#4ade80',
    isOpen: false,
  },
  {
    id: 'lost',
    label: 'Lost',
    order: 6,
    textColor: '#b91c1c',
    backgroundColor: '#fef2f2',
    barColor: '#f87171',
    isOpen: false,
  },
] as const satisfies readonly DealStageMetadata[];

export const DEAL_STAGE_IDS: readonly DealStage[] = DEAL_STAGES.map(
  ({ id }) => id,
);

export const STAGE_DISTRIBUTION: Readonly<Record<DealStage, number>> = {
  new_lead: 11_000,
  contacted: 10_000,
  demo_done: 8_000,
  proposal_sent: 7_000,
  negotiation: 6_000,
  won: 5_000,
  lost: 3_000,
};

export const DEAL_STAGE_BY_ID = new Map(
  DEAL_STAGES.map((stage) => [stage.id, stage]),
);
