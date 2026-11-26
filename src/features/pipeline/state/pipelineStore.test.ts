import { describe, expect, it, vi } from 'vitest';
import { CURRENT_USER_ID } from '../constants';
import { OWNERS } from '../data/owners';
import { FakePipelineApi } from '../api/fakePipelineApi';
import type { Deal } from '../types';
import type { StageUpdateResult } from '../api/apiTypes';
import { createPipelineStore, getCommittedDeal } from './pipelineStore';

const REFERENCE = new Date(2026, 10, 26, 12, 0, 0).getTime();

function makeDeal(overrides: Partial<Deal> = {}): Deal {
  return {
    id: 'OP-STORE-1',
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

function createApi(deals: readonly Deal[] = [makeDeal()]) {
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
  return api;
}

function createIdFactory() {
  let nextId = 0;
  return () => `store-operation-${++nextId}`;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe('pipeline mutation store', () => {
  it('initializes committed client snapshots from the authoritative API', () => {
    const api = createApi();
    api.simulateTeammateUpdate('OP-STORE-1');
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    const deal = getCommittedDeal(store.getState(), 'OP-STORE-1');

    expect(deal).toEqual(api.getDeal('OP-STORE-1'));
    expect(deal).not.toBe(api.getDeal('OP-STORE-1'));
    expect(Object.isFrozen(deal)).toBe(true);
  });

  it('shows an optimistic stage while the committed snapshot remains unchanged', async () => {
    const delay = deferred<void>();
    const api = new FakePipelineApi([makeDeal()], OWNERS, {
      random: () => 0.5,
      now: () => REFERENCE + 100_000,
      sleep: () => delay.promise,
    });
    api.setNetworkSettings({
      minimumLatencyMs: 0,
      maximumLatencyMs: 0,
      failureProbability: 0,
      offline: false,
    });
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    const save = store.getState().saveStage('OP-STORE-1', 'contacted');

    expect(store.getState().pendingIntentions.get('OP-STORE-1')).toBe(
      'contacted',
    );
    expect(store.getState().mutationStates.get('OP-STORE-1')?.status).toBe(
      'saving',
    );
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')).toMatchObject({
      stage: 'new_lead',
      version: 1,
    });

    delay.resolve();
    await save;
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')).toMatchObject({
      stage: 'contacted',
      version: 2,
    });
    expect(store.getState().pendingIntentions.has('OP-STORE-1')).toBe(false);
  });

  it('preserves a failed intention and retries the original operation payload', async () => {
    const api = createApi();
    api.armFailNextSave();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    const requestSpy = vi.spyOn(api, 'updateDealStage');

    await store.getState().saveStage('OP-STORE-1', 'contacted');
    const failedOperation = store
      .getState()
      .operationMetadata.get('OP-STORE-1');

    expect(store.getState().pendingIntentions.get('OP-STORE-1')).toBe(
      'contacted',
    );
    expect(store.getState().mutationStates.get('OP-STORE-1')).toMatchObject({
      status: 'failed',
      retryable: true,
    });
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')?.stage).toBe(
      'new_lead',
    );

    await store.getState().retry('OP-STORE-1');
    expect(requestSpy.mock.calls[1][0]).toEqual(requestSpy.mock.calls[0][0]);
    expect(api.getDeal('OP-STORE-1')).toMatchObject({
      stage: 'contacted',
      version: 2,
    });
    expect(failedOperation?.request).toEqual({
      operationId: 'store-operation-1',
      dealId: 'OP-STORE-1',
      targetStage: 'contacted',
      expectedVersion: 1,
      actorId: CURRENT_USER_ID,
    });
    expect(store.getState().undoHistory[0]).toMatchObject({
      previousStage: 'new_lead',
      committedStage: 'contacted',
      expectedVersion: 2,
    });
  });

  it('turns a retried failed save into an explicit conflict', async () => {
    const api = createApi();
    api.armFailNextSave();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    await store.getState().saveStage('OP-STORE-1', 'lost');
    api.armConflictNextSave();

    const result = await store.getState().retry('OP-STORE-1');

    expect(result?.type).toBe('conflict');
    expect(store.getState().mutationStates.get('OP-STORE-1')?.status).toBe(
      'conflict',
    );
    expect(store.getState().pendingIntentions.get('OP-STORE-1')).toBe('lost');
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')).toMatchObject({
      version: 2,
      stage: 'negotiation',
    });
  });

  it('reverts a failed intention without sending another server mutation', async () => {
    const api = createApi();
    api.armFailNextSave();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    await store.getState().saveStage('OP-STORE-1', 'contacted');
    const spy = vi.spyOn(api, 'updateDealStage');

    store.getState().revert('OP-STORE-1');

    expect(spy).not.toHaveBeenCalled();
    expect(store.getState().pendingIntentions.has('OP-STORE-1')).toBe(false);
    expect(store.getState().mutationStates.has('OP-STORE-1')).toBe(false);
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')?.stage).toBe(
      'new_lead',
    );
    expect(api.getDeal('OP-STORE-1')?.version).toBe(1);
  });

  it('merges conflict snapshots and supports Keep latest and explicit reapply', async () => {
    const api = createApi();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    const requestSpy = vi.spyOn(api, 'updateDealStage');
    api.armConflictNextSave();

    await store.getState().saveStage('OP-STORE-1', 'lost');
    expect(store.getState().pendingIntentions.get('OP-STORE-1')).toBe('lost');
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')).toMatchObject({
      stage: 'negotiation',
      version: 2,
    });

    await store.getState().applyMyChange('OP-STORE-1');
    expect(requestSpy.mock.calls[1][0]).toMatchObject({
      operationId: 'store-operation-2',
      expectedVersion: 2,
      targetStage: 'lost',
    });
    expect(api.getDeal('OP-STORE-1')).toMatchObject({
      stage: 'lost',
      version: 3,
    });
    expect(store.getState().undoHistory[0]).toMatchObject({
      previousStage: 'negotiation',
      committedStage: 'lost',
      expectedVersion: 3,
    });

    api.armConflictNextSave();
    await store.getState().saveStage('OP-STORE-1', 'won');
    store.getState().keepLatest('OP-STORE-1');
    expect(store.getState().pendingIntentions.has('OP-STORE-1')).toBe(false);
    expect(store.getState().mutationStates.has('OP-STORE-1')).toBe(false);
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')?.stage).toBe(
      'proposal_sent',
    );
  });

  it('keeps offline failures retryable without changing committed data', async () => {
    const api = createApi();
    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: true,
    });
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });

    await store.getState().saveStage('OP-STORE-1', 'contacted');
    expect(store.getState().mutationStates.get('OP-STORE-1')).toMatchObject({
      status: 'failed',
      retryable: true,
      reason: 'You are offline. Restore connectivity, then retry this save.',
    });
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')?.stage).toBe(
      'new_lead',
    );

    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: false,
    });
    await store.getState().retry('OP-STORE-1');
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')).toMatchObject({
      stage: 'contacted',
      version: 2,
    });
  });

  it('prevents duplicate submissions for one deal but permits unrelated saves', async () => {
    const delay = deferred<void>();
    const api = new FakePipelineApi(
      [makeDeal(), makeDeal({ id: 'OP-STORE-2' })],
      OWNERS,
      {
        random: () => 0.5,
        now: () => REFERENCE + 100_000,
        sleep: () => delay.promise,
      },
    );
    api.setNetworkSettings({
      minimumLatencyMs: 0,
      maximumLatencyMs: 0,
      failureProbability: 0,
      offline: false,
    });
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    const spy = vi.spyOn(api, 'updateDealStage');
    const first = store.getState().saveStage('OP-STORE-1', 'contacted');
    const duplicate = await store.getState().saveStage('OP-STORE-1', 'won');
    const other = store.getState().saveStage('OP-STORE-2', 'demo_done');

    expect(duplicate).toBeNull();
    expect(store.getState().mutationStates.size).toBe(2);
    expect(spy).toHaveBeenCalledTimes(2);

    delay.resolve();
    await Promise.all([first, other]);
    expect(api.getDeal('OP-STORE-1')?.stage).toBe('contacted');
    expect(api.getDeal('OP-STORE-2')?.stage).toBe('demo_done');
  });

  it('does not let an old completion clear or replace a newer intention', async () => {
    const api = createApi();
    const first = deferred<StageUpdateResult>();
    const second = deferred<StageUpdateResult>();
    vi.spyOn(api, 'updateDealStage')
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    const olderSave = store.getState().saveStage('OP-STORE-1', 'contacted');
    store.getState().revert('OP-STORE-1');
    const newerSave = store.getState().saveStage('OP-STORE-1', 'won');

    first.resolve({
      type: 'success',
      operationId: 'store-operation-1',
      changed: true,
      deal: makeDeal({ stage: 'contacted', version: 2 }),
    });
    await olderSave;
    expect(store.getState().pendingIntentions.get('OP-STORE-1')).toBe('won');
    expect(store.getState().mutationStates.get('OP-STORE-1')?.operationId).toBe(
      'store-operation-2',
    );
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')?.version).toBe(1);

    second.resolve({
      type: 'success',
      operationId: 'store-operation-2',
      changed: true,
      deal: makeDeal({ stage: 'won', version: 2 }),
    });
    await newerSave;
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')).toMatchObject({
      stage: 'won',
      version: 2,
    });
  });

  it('does not replace a newer committed snapshot with an older response', async () => {
    const api = createApi();
    const pending = deferred<StageUpdateResult>();
    vi.spyOn(api, 'updateDealStage').mockReturnValue(pending.promise);
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    const save = store.getState().saveStage('OP-STORE-1', 'contacted');

    const state = store.getState();
    const bucketEntry = [...state.committedBuckets.entries()].find(
      ([, bucket]) => bucket.has('OP-STORE-1'),
    );
    if (!bucketEntry) throw new Error('Expected the test deal bucket.');
    const [bucketId, bucket] = bucketEntry;
    const committedBuckets = new Map(state.committedBuckets);
    const newerBucket = new Map(bucket);
    newerBucket.set(
      'OP-STORE-1',
      Object.freeze(makeDeal({ stage: 'lost', version: 3 })),
    );
    committedBuckets.set(bucketId, newerBucket);
    store.setState({
      committedBuckets,
      committedRevision: state.committedRevision + 1,
    });

    pending.resolve({
      type: 'success',
      operationId: 'store-operation-1',
      changed: true,
      deal: makeDeal({ stage: 'contacted', version: 2 }),
    });
    await save;

    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')).toMatchObject({
      stage: 'lost',
      version: 3,
    });
    expect(store.getState().undoHistory).toHaveLength(0);
  });

  it('performs Undo as a fresh version-checked server mutation', async () => {
    const api = createApi();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    const original = await store
      .getState()
      .saveStage('OP-STORE-1', 'contacted');
    const undoRequest = vi.spyOn(api, 'updateDealStage');

    expect(original?.type).toBe('success');
    await store.getState().undo('store-operation-1');

    expect(undoRequest).toHaveBeenCalledWith({
      operationId: 'store-operation-2',
      dealId: 'OP-STORE-1',
      targetStage: 'new_lead',
      expectedVersion: 2,
      actorId: CURRENT_USER_ID,
    });
    expect(api.getDeal('OP-STORE-1')).toMatchObject({
      stage: 'new_lead',
      version: 3,
    });
    expect(store.getState().undoHistory).toHaveLength(0);
  });

  it('preserves committed state on failed Undo and allows retry', async () => {
    const api = createApi();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    await store.getState().saveStage('OP-STORE-1', 'contacted');
    api.armFailNextSave();

    await store.getState().undo('store-operation-1');
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')?.stage).toBe(
      'contacted',
    );
    expect(store.getState().mutationStates.get('OP-STORE-1')?.status).toBe(
      'failed',
    );
    expect(store.getState().undoHistory).toHaveLength(1);

    await store.getState().retry('OP-STORE-1');
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')).toMatchObject({
      stage: 'new_lead',
      version: 3,
    });
    expect(store.getState().undoHistory).toHaveLength(0);
  });

  it('surfaces an Undo version conflict without overwriting a teammate', async () => {
    const api = createApi();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    await store.getState().saveStage('OP-STORE-1', 'contacted');
    api.simulateTeammateUpdate('OP-STORE-1');

    const result = await store.getState().undo('store-operation-1');

    expect(result?.type).toBe('conflict');
    expect(store.getState().mutationStates.get('OP-STORE-1')?.status).toBe(
      'conflict',
    );
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')?.version).toBe(3);
    expect(store.getState().pendingIntentions.get('OP-STORE-1')).toBe(
      'new_lead',
    );
    store.getState().keepLatest('OP-STORE-1');
    expect(store.getState().undoHistory).toHaveLength(0);
    expect(api.getDeal('OP-STORE-1')?.stage).toBe('negotiation');
  });

  it('does not send no-op changes or create Undo history', async () => {
    const api = createApi();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    const spy = vi.spyOn(api, 'updateDealStage');

    await store.getState().saveStage('OP-STORE-1', 'new_lead');

    expect(spy).not.toHaveBeenCalled();
    expect(store.getState().undoHistory).toHaveLength(0);
  });

  it('keeps mutation state independent of any mounted virtual row', async () => {
    const api = createApi();
    api.armFailNextSave();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    await store.getState().saveStage('OP-STORE-1', 'contacted');

    const stateWhileRowIsUnmounted = store.getState();
    expect(stateWhileRowIsUnmounted.pendingIntentions.get('OP-STORE-1')).toBe(
      'contacted',
    );
    expect(
      stateWhileRowIsUnmounted.mutationStates.get('OP-STORE-1')?.status,
    ).toBe('failed');
    expect(
      getCommittedDeal(stateWhileRowIsUnmounted, 'OP-STORE-1')?.stage,
    ).toBe('new_lead');
  });

  it('bounds successful Undo history', async () => {
    const deals = Array.from({ length: 3 }, (_, index) =>
      makeDeal({ id: `OP-STORE-${index + 1}` }),
    );
    const store = createPipelineStore(createApi(deals), {
      createOperationId: createIdFactory(),
      undoLimit: 2,
    });

    await store.getState().saveStage('OP-STORE-1', 'contacted');
    await store.getState().saveStage('OP-STORE-2', 'demo_done');
    await store.getState().saveStage('OP-STORE-3', 'won');

    expect(store.getState().undoHistory.map((entry) => entry.dealId)).toEqual([
      'OP-STORE-3',
      'OP-STORE-2',
    ]);
  });
});
