import { describe, expect, it } from 'vitest';
import { CURRENT_USER_ID } from '../constants';
import { OWNERS } from '../data/owners';
import { FakePipelineApi } from '../api/fakePipelineApi';
import { TeammateSimulator } from '../api/teammateSimulator';
import { filterDeals } from '../utils/dealFilters';
import { calculatePipelineMetrics } from '../utils/pipelineMetrics';
import type { Deal } from '../types';
import {
  createPipelineStore,
  getCommittedDeal,
  getCommittedDeals,
} from './pipelineStore';

const REFERENCE = new Date(2026, 10, 26, 12, 0, 0).getTime();

function makeDeal(overrides: Partial<Deal> = {}): Deal {
  return {
    id: 'OP-000001',
    name: 'Regional platform rollout',
    company: 'Northstar Systems',
    ownerId: CURRENT_USER_ID,
    value: 25_000,
    stage: 'new_lead',
    createdAt: REFERENCE - 10_000,
    updatedAt: REFERENCE - 5_000,
    nextFollowUpAt: REFERENCE + 10_000,
    updatedBy: CURRENT_USER_ID,
    version: 1,
    ...overrides,
  };
}

function setup(deals: readonly Deal[]) {
  const api = new FakePipelineApi(deals, OWNERS, {
    random: () => 0.5,
    now: () => REFERENCE + 100_000,
    sleep: async () => {},
  });
  api.setNetworkSettings({
    minimumLatencyMs: 0,
    maximumLatencyMs: 0,
    failureProbability: 0,
    offline: false,
  });
  let nextId = 0;
  const store = createPipelineStore(api, {
    createOperationId: () => `closed-op-${++nextId}`,
  });
  return { api, store };
}

describe('closed-deal stage changes in the store', () => {
  it('reopens a Won deal, updates metrics and supports Undo back to Won', async () => {
    const { store } = setup([
      makeDeal({ id: 'OP-000001', stage: 'won' }),
      makeDeal({ id: 'OP-000002', stage: 'contacted' }),
    ]);
    const before = calculatePipelineMetrics(
      getCommittedDeals(store.getState()),
      REFERENCE,
    );
    expect(before.totalOpenDeals).toBe(1);

    const reopened = await store.getState().saveStage('OP-000001', 'demo_done');
    expect(reopened?.type).toBe('success');
    const after = calculatePipelineMetrics(
      getCommittedDeals(store.getState()),
      REFERENCE,
    );
    expect(after.totalOpenDeals).toBe(2);
    expect(after.totalOpenPipelineValue).toBe(50_000);
    expect(after.stageCounts.won).toBe(0);
    expect(after.stageCounts.demo_done).toBe(1);

    const undone = await store.getState().undo('closed-op-1');
    expect(undone?.type).toBe('success');
    expect(getCommittedDeal(store.getState(), 'OP-000001')?.stage).toBe('won');
    expect(
      calculatePipelineMetrics(getCommittedDeals(store.getState()), REFERENCE)
        .totalOpenDeals,
    ).toBe(1);
  });

  it('corrects Lost to Won and Won to Lost', async () => {
    const { store } = setup([makeDeal({ stage: 'lost' })]);
    await store.getState().saveStage('OP-000001', 'won');
    expect(getCommittedDeal(store.getState(), 'OP-000001')?.stage).toBe('won');
    await store.getState().saveStage('OP-000001', 'lost');
    expect(getCommittedDeal(store.getState(), 'OP-000001')?.stage).toBe('lost');
  });

  it('turns a stale confirmed version into a conflict instead of overwriting', async () => {
    const { api, store } = setup([makeDeal({ stage: 'lost' })]);
    const confirmedVersion = getCommittedDeal(
      store.getState(),
      'OP-000001',
    )!.version;
    api.simulateTeammateUpdate('OP-000001');

    const result = await store
      .getState()
      .saveStage('OP-000001', 'negotiation', confirmedVersion);

    expect(result?.type).toBe('conflict');
    expect(store.getState().mutationStates.get('OP-000001')?.status).toBe(
      'conflict',
    );
    expect(api.getDeal('OP-000001')?.version).toBe(confirmedVersion + 1);
  });

  it('keeps same-stage selection a no-op', async () => {
    const { store } = setup([makeDeal({ stage: 'won' })]);
    const result = await store.getState().saveStage('OP-000001', 'won');
    expect(result).toBeNull();
    expect(store.getState().undoHistory).toHaveLength(0);
    expect(getCommittedDeal(store.getState(), 'OP-000001')?.version).toBe(1);
  });

  it('moves a mixed open and closed bulk selection with accurate counts and Undo', async () => {
    const { store } = setup([
      makeDeal({ id: 'OP-000001', stage: 'new_lead' }),
      makeDeal({ id: 'OP-000002', stage: 'won' }),
      makeDeal({ id: 'OP-000003', stage: 'lost' }),
      makeDeal({ id: 'OP-000004', stage: 'negotiation' }),
    ]);

    await store
      .getState()
      .startBulk(
        ['OP-000001', 'OP-000002', 'OP-000003', 'OP-000004'],
        'negotiation',
      );

    const operation = store.getState().bulkOperation;
    expect(operation?.counts.succeeded).toBe(3);
    expect(operation?.counts.skipped).toBe(1);
    expect(getCommittedDeal(store.getState(), 'OP-000002')?.stage).toBe(
      'negotiation',
    );

    await store.getState().undoBulk();
    expect(getCommittedDeal(store.getState(), 'OP-000002')?.stage).toBe('won');
    expect(getCommittedDeal(store.getState(), 'OP-000003')?.stage).toBe('lost');
    expect(getCommittedDeal(store.getState(), 'OP-000001')?.stage).toBe(
      'new_lead',
    );
  });
});

describe('deal ID search and targeted simulation', () => {
  const deals = [
    makeDeal({ id: 'OP-000123', name: 'Alpha', company: 'Acme' }),
    makeDeal({ id: 'OP-000124', name: 'Beta', company: 'Bolt' }),
    makeDeal({ id: 'OP-004567', name: 'Gamma', company: 'Core' }),
  ];
  const base = { view: 'all_deals' as const, referenceTimestamp: REFERENCE };

  it('finds deals by full, partial and case-insensitive ID', () => {
    expect(
      filterDeals(deals, { ...base, search: 'OP-000123' }).map((d) => d.id),
    ).toEqual(['OP-000123']);
    expect(
      filterDeals(deals, { ...base, search: 'op-00012' }).map((d) => d.id),
    ).toEqual(['OP-000123', 'OP-000124']);
    expect(
      filterDeals(deals, { ...base, search: '4567' }).map((d) => d.id),
    ).toEqual(['OP-004567']);
  });

  it('targets a teammate update at the displayed deal ID only', () => {
    const { api } = setup(deals);
    const simulator = new TeammateSimulator(api);

    const updated = simulator.triggerTeammateUpdate('OP-000124');

    expect(updated.id).toBe('OP-000124');
    expect(updated.version).toBe(2);
    expect(api.getDeal('OP-000123')?.version).toBe(1);
    expect(api.getDeal('OP-004567')?.version).toBe(1);
    expect(simulator.getSnapshot().lastTeammateUpdate?.dealId).toBe(
      'OP-000124',
    );
  });
});
