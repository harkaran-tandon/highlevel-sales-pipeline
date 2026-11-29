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
  it('restores an interrupted bulk operation without a false running coordinator', async () => {
    const delay = deferred<void>();
    const deal = makeDeal({ id: 'OP-RESTORE-BULK' });
    const api = new FakePipelineApi([deal], OWNERS, {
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
    const running = store
      .getState()
      .startBulk(['OP-RESTORE-BULK'], 'contacted');
    await Promise.resolve();
    const operation = store.getState().bulkOperation;
    expect(operation?.phase).toBe('moving');

    store.getState().reinitializeFromApi();
    store.getState().restoreRecoveryState({
      pendingIntentions: {},
      mutationStates: {},
      operationMetadata: {},
      undoHistory: [],
      bulkOperation: operation
        ? {
            ...operation,
            batches: [...operation.batches.entries()],
            recordPositions: [...operation.recordPositions.entries()],
          }
        : null,
      savedAt: REFERENCE,
    });

    const restored = store.getState().bulkOperation;
    expect(restored?.phase).toBe('stopped');
    expect(restored?.interrupted).toBe(true);
    expect(restored?.counts.not_processed).toBe(1);

    delay.resolve();
    await running;
  });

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

  it('keeps an uncertain save locked until the same operation is confirmed', async () => {
    const api = createApi();
    api.armDropNextSaveResponse();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    const requestSpy = vi.spyOn(api, 'updateDealStage');

    const uncertain = await store
      .getState()
      .saveStage('OP-STORE-1', 'contacted');

    expect(uncertain?.type).toBe('uncertain_outcome');
    expect(store.getState().mutationStates.get('OP-STORE-1')).toMatchObject({
      status: 'uncertain',
      retryable: true,
    });
    expect(api.getDeal('OP-STORE-1')).toMatchObject({
      stage: 'contacted',
      version: 2,
    });

    store.getState().revert('OP-STORE-1');
    expect(store.getState().mutationStates.get('OP-STORE-1')?.status).toBe(
      'uncertain',
    );

    const confirmed = await store.getState().retry('OP-STORE-1');

    expect(confirmed?.type).toBe('success');
    expect(
      requestSpy.mock.calls.map(([request]) => request.operationId),
    ).toEqual(['store-operation-1', 'store-operation-1']);
    expect(api.getDeal('OP-STORE-1')?.version).toBe(2);
    expect(store.getState().mutationStates.has('OP-STORE-1')).toBe(false);
    expect(store.getState().undoHistory).toHaveLength(1);
  });

  it('confirms an uncertain save from its matching local operation event', async () => {
    const api = createApi();
    api.armDropNextSaveResponse();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    store.getState().connect();

    await store.getState().saveStage('OP-STORE-1', 'contacted');
    expect(store.getState().mutationStates.get('OP-STORE-1')?.status).toBe(
      'uncertain',
    );

    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(store.getState().mutationStates.has('OP-STORE-1')).toBe(false);
    expect(store.getState().pendingIntentions.has('OP-STORE-1')).toBe(false);
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')).toMatchObject({
      stage: 'contacted',
      version: 2,
    });
    expect(store.getState().undoHistory).toHaveLength(1);
    store.getState().disconnect();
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

  it('snapshots selected IDs and skips no-op or locally blocked records', async () => {
    const api = createApi([
      makeDeal(),
      makeDeal({ id: 'OP-STORE-2', stage: 'contacted' }),
      makeDeal({ id: 'OP-STORE-3' }),
    ]);
    api.armFailNextSave();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    await store.getState().saveStage('OP-STORE-3', 'won');
    const selected = ['OP-STORE-1', 'OP-STORE-2', 'OP-STORE-3'];
    const run = store.getState().startBulk(selected, 'contacted');
    selected.pop();
    await run;

    const operation = store.getState().bulkOperation;
    expect(operation?.total).toBe(3);
    expect(operation?.counts.succeeded).toBe(1);
    expect(operation?.counts.skipped).toBe(2);
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')?.stage).toBe(
      'contacted',
    );
    expect(getCommittedDeal(store.getState(), 'OP-STORE-3')?.stage).toBe(
      'new_lead',
    );
  });

  it('retries failed records only with their original operation and version', async () => {
    const api = createApi([
      makeDeal(),
      makeDeal({ id: 'OP-STORE-2' }),
      makeDeal({ id: 'OP-STORE-3' }),
    ]);
    api.armFailNextSave();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    const batchSpy = vi.spyOn(api, 'updateDealStages');

    await store
      .getState()
      .startBulk(['OP-STORE-1', 'OP-STORE-2', 'OP-STORE-3'], 'contacted');

    expect(store.getState().bulkOperation?.counts).toMatchObject({
      succeeded: 2,
      failed: 1,
      conflict: 0,
    });
    expect(store.getState().bulkOperation?.failedIds).toEqual(['OP-STORE-1']);
    const failedRequest = batchSpy.mock.calls[0][0][0];
    await store.getState().retryBulkFailures();

    expect(batchSpy).toHaveBeenCalledTimes(2);
    expect(batchSpy.mock.calls[1][0]).toEqual([failedRequest]);
    expect(store.getState().bulkOperation?.counts).toMatchObject({
      succeeded: 3,
      failed: 0,
    });
    expect(api.getDeals().map((deal) => deal.version)).toEqual([2, 2, 2]);
  });

  it('requires explicit version-based conflict resolution and tracks apply as a new save', async () => {
    const api = createApi([makeDeal(), makeDeal({ id: 'OP-STORE-2' })]);
    api.armConflictNextSave();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    const batchSpy = vi.spyOn(api, 'updateDealStages');
    await store.getState().startBulk(['OP-STORE-1', 'OP-STORE-2'], 'lost');

    const operation = store.getState().bulkOperation;
    expect(operation?.counts).toMatchObject({ conflict: 1, succeeded: 1 });
    const conflictedId = operation?.conflictIds[0];
    expect(conflictedId).toBe('OP-STORE-1');
    const teammateStage = getCommittedDeal(
      store.getState(),
      'OP-STORE-1',
    )?.stage;
    await store.getState().resolveBulkConflict(conflictedId!, 'apply_intended');

    expect(batchSpy).toHaveBeenCalledTimes(2);
    expect(batchSpy.mock.calls[1][0][0]).toMatchObject({
      dealId: 'OP-STORE-1',
      expectedVersion: 2,
      targetStage: 'lost',
    });
    expect(batchSpy.mock.calls[1][0][0].operationId).not.toBe(
      batchSpy.mock.calls[0][0][0].operationId,
    );
    expect(store.getState().bulkOperation?.counts).toMatchObject({
      succeeded: 2,
      conflict: 0,
    });
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')?.stage).toBe(
      'lost',
    );
    expect(teammateStage).not.toBe('lost');
  });

  it('bounds active batch concurrency and reports progress per completed outcome', async () => {
    const pendingDelays: Array<ReturnType<typeof deferred<void>>> = [];
    let activeDelays = 0;
    let maximumActiveDelays = 0;
    const api = new FakePipelineApi(
      Array.from({ length: 1_000 }, (_, index) =>
        makeDeal({ id: `OP-BULK-${index}` }),
      ),
      OWNERS,
      {
        random: () => 0.5,
        now: () => REFERENCE + 100_000,
        sleep: () => {
          activeDelays += 1;
          maximumActiveDelays = Math.max(maximumActiveDelays, activeDelays);
          const delay = deferred<void>();
          pendingDelays.push(delay);
          return delay.promise.finally(() => {
            activeDelays -= 1;
          });
        },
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
    const batchSpy = vi.spyOn(api, 'updateDealStages');
    const run = store.getState().startBulk(
      Array.from({ length: 1_000 }, (_, index) => `OP-BULK-${index}`),
      'contacted',
    );

    expect(pendingDelays).toHaveLength(3);
    expect(store.getState().bulkOperation?.counts.processing).toBe(600);
    let settledBatches = 0;
    while (settledBatches < 5) {
      const currentDelays = pendingDelays.splice(0);
      currentDelays.forEach((delay) => delay.resolve());
      settledBatches += currentDelays.length;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await run;

    expect(maximumActiveDelays).toBe(3);
    expect(batchSpy).toHaveBeenCalledTimes(5);
    expect(
      batchSpy.mock.calls.every(([requests]) => requests.length <= 200),
    ).toBe(true);
    expect(store.getState().bulkOperation?.counts).toMatchObject({
      succeeded: 1_000,
      pending: 0,
      processing: 0,
    });
  });

  it('stops scheduling bulk batches and accounts for deals never started', async () => {
    const pendingDelays: Array<ReturnType<typeof deferred<void>>> = [];
    let holdRequests = true;
    const api = new FakePipelineApi(
      Array.from({ length: 1_000 }, (_, index) =>
        makeDeal({ id: `OP-STOP-${index}` }),
      ),
      OWNERS,
      {
        random: () => 0.5,
        now: () => REFERENCE + 100_000,
        sleep: () => {
          if (!holdRequests) return Promise.resolve();
          const delay = deferred<void>();
          pendingDelays.push(delay);
          return delay.promise;
        },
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
    const batchSpy = vi.spyOn(api, 'updateDealStages');
    const run = store.getState().startBulk(
      Array.from({ length: 1_000 }, (_, index) => `OP-STOP-${index}`),
      'contacted',
    );

    expect(pendingDelays).toHaveLength(3);
    store.getState().stopBulk();
    expect(store.getState().bulkOperation?.phase).toBe('stopping');
    pendingDelays.splice(0).forEach((delay) => delay.resolve());
    await run;

    expect(batchSpy).toHaveBeenCalledTimes(3);
    expect(store.getState().bulkOperation).toMatchObject({
      phase: 'stopped',
      counts: {
        succeeded: 600,
        pending: 0,
        processing: 0,
        not_processed: 400,
      },
    });
    expect(store.getState().bulkLockedIds.size).toBe(0);
    expect(store.getState().mutationStates.size).toBe(0);
    expect(api.getDeal('OP-STOP-0')).toMatchObject({ stage: 'contacted' });
    expect(api.getDeal('OP-STOP-999')).toMatchObject({ stage: 'new_lead' });

    api.simulateTeammateUpdate('OP-STOP-999');
    holdRequests = false;
    await store.getState().resumeBulkRemaining();

    const resumedRequest = batchSpy.mock.calls
      .slice(3)
      .flatMap(([requests]) => requests)
      .find((request) => request.dealId === 'OP-STOP-999');
    expect(resumedRequest).toMatchObject({
      operationId: 'store-operation-1:record:999',
      expectedVersion: 1,
    });
    expect(store.getState().bulkOperation).toMatchObject({
      phase: 'complete',
      counts: {
        succeeded: 999,
        conflict: 1,
        not_processed: 0,
      },
    });
    expect(api.getDeal('OP-STOP-999')?.version).toBe(2);
    expect(store.getState().mutationStates.get('OP-STOP-999')?.status).toBe(
      'conflict',
    );
  });

  it('keeps move work resumable when a resumed Undo is stopped', async () => {
    const pendingDelays: Array<ReturnType<typeof deferred<void>>> = [];
    let holdRequests = true;
    const deals = Array.from({ length: 1_600 }, (_, index) =>
      makeDeal({ id: `OP-RESUME-${index}` }),
    );
    const api = new FakePipelineApi(deals, OWNERS, {
      random: () => 0.5,
      now: () => REFERENCE + 100_000,
      sleep: () => {
        if (!holdRequests) return Promise.resolve();
        const delay = deferred<void>();
        pendingDelays.push(delay);
        return delay.promise;
      },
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
    const settle = async (count: number) => {
      pendingDelays.splice(0, count).forEach((delay) => delay.resolve());
      await new Promise((resolve) => setTimeout(resolve, 0));
    };

    const move = store.getState().startBulk(
      deals.map((deal) => deal.id),
      'contacted',
    );
    await settle(3);
    await settle(1);
    store.getState().stopBulk();
    await settle(3);
    await move;
    expect(store.getState().bulkOperation?.counts).toMatchObject({
      succeeded: 1_400,
      not_processed: 200,
    });

    const undo = store.getState().undoBulk();
    expect(pendingDelays).toHaveLength(3);
    store.getState().stopBulk();
    await settle(3);
    await undo;
    expect(store.getState().bulkOperation?.undoCounts).toMatchObject({
      succeeded: 600,
      not_processed: 800,
    });

    const resumeUndo = store.getState().resumeBulkRemaining();
    expect(pendingDelays).toHaveLength(3);
    store.getState().stopBulk();
    await settle(3);
    await resumeUndo;
    expect(store.getState().bulkOperation).toMatchObject({
      phase: 'stopped',
      counts: { pending: 0, not_processed: 200 },
      undoCounts: { pending: 0, not_processed: 200 },
    });

    holdRequests = false;
    await store.getState().resumeBulkRemaining();
    expect(store.getState().bulkOperation).toMatchObject({
      phase: 'complete',
      counts: { succeeded: 1_600, pending: 0, not_processed: 0 },
      undoCounts: { succeeded: 1_400, pending: 0, not_processed: 0 },
    });
    expect(store.getState().bulkLockedIds.size).toBe(0);
  });

  it('prevents a local save racing a record reserved by a running bulk job', async () => {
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
    const bulk = store.getState().startBulk(['OP-STORE-1'], 'contacted');

    expect(await store.getState().saveStage('OP-STORE-1', 'won')).toBeNull();
    const unrelated = store.getState().saveStage('OP-STORE-2', 'won');
    expect(store.getState().mutationStates.get('OP-STORE-2')?.status).toBe(
      'saving',
    );
    delay.resolve();
    await Promise.all([bulk, unrelated]);
  });

  it('uses captured successful versions for bulk Undo and preserves teammate updates', async () => {
    const api = createApi([
      makeDeal(),
      makeDeal({ id: 'OP-STORE-2' }),
      makeDeal({ id: 'OP-STORE-3' }),
    ]);
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    const batchSpy = vi.spyOn(api, 'updateDealStages');
    await store
      .getState()
      .startBulk(['OP-STORE-1', 'OP-STORE-2', 'OP-STORE-3'], 'contacted');
    api.simulateTeammateUpdate('OP-STORE-1');

    await store.getState().undoBulk();

    expect(batchSpy.mock.calls[1][0]).toHaveLength(3);
    expect(batchSpy.mock.calls[1][0][0]).toMatchObject({
      dealId: 'OP-STORE-1',
      expectedVersion: 2,
      targetStage: 'new_lead',
    });
    expect(store.getState().bulkOperation?.undoCounts).toMatchObject({
      succeeded: 2,
      conflict: 1,
    });
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')?.version).toBe(3);
    expect(getCommittedDeal(store.getState(), 'OP-STORE-1')?.stage).toBe(
      'negotiation',
    );
  });

  it('retains commits from completed batches when a later batch goes offline', async () => {
    const delays: Array<ReturnType<typeof deferred<void>>> = [];
    const api = new FakePipelineApi(
      Array.from({ length: 201 }, (_, index) =>
        makeDeal({ id: `OP-OFFLINE-${index}` }),
      ),
      OWNERS,
      {
        random: () => 0.5,
        now: () => REFERENCE + 100_000,
        sleep: () => {
          const delay = deferred<void>();
          delays.push(delay);
          return delay.promise;
        },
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
    const run = store.getState().startBulk(
      Array.from({ length: 201 }, (_, index) => `OP-OFFLINE-${index}`),
      'contacted',
    );
    expect(delays).toHaveLength(2);

    delays[0].resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.getDeal('OP-OFFLINE-0')?.version).toBe(2);
    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: true,
    });
    delays[1].resolve();
    await run;

    expect(store.getState().bulkOperation?.counts).toMatchObject({
      succeeded: 200,
      failed: 1,
      conflict: 0,
    });
    expect(api.getDeal('OP-OFFLINE-200')?.version).toBe(1);
  });

  it('retries only failed bulk Undo requests with the original captured version', async () => {
    const api = createApi([
      makeDeal(),
      makeDeal({ id: 'OP-STORE-2' }),
      makeDeal({ id: 'OP-STORE-3' }),
    ]);
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    const requestSpy = vi.spyOn(api, 'updateDealStages');
    await store
      .getState()
      .startBulk(['OP-STORE-1', 'OP-STORE-2', 'OP-STORE-3'], 'contacted');
    api.armFailNextSave();
    await store.getState().undoBulk();

    expect(store.getState().bulkOperation?.undoCounts).toMatchObject({
      succeeded: 2,
      failed: 1,
    });
    const failedUndo = store
      .getState()
      .bulkOperation?.undoIds.map((id) => ({
        id,
        record: store
          .getState()
          .bulkOperation?.batches.get(0)
          ?.find((record) => record.dealId === id),
      }))
      .find(({ record }) => record?.undoStatus === 'failed');
    expect(failedUndo?.record?.undoRequest?.expectedVersion).toBe(2);

    await store.getState().retryBulkUndo();
    expect(requestSpy).toHaveBeenCalledTimes(3);
    expect(requestSpy.mock.calls[2][0]).toEqual([
      failedUndo?.record?.undoRequest,
    ]);
    expect(store.getState().bulkOperation?.undoCounts).toMatchObject({
      succeeded: 3,
      failed: 0,
    });
  });

  it('processes 5,000 selected records in 200-record batch calls', async () => {
    const deals = Array.from({ length: 5_000 }, (_, index) =>
      makeDeal({ id: `OP-PERF-${index}` }),
    );
    const api = createApi(deals);
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    const requestSpy = vi.spyOn(api, 'updateDealStages');
    const startedAt = performance.now();

    await store.getState().startBulk(
      deals.map((deal) => deal.id),
      'contacted',
    );

    const elapsedMs = performance.now() - startedAt;
    expect(requestSpy).toHaveBeenCalledTimes(25);
    expect(
      requestSpy.mock.calls.every(([requests]) => requests.length <= 200),
    ).toBe(true);
    expect(store.getState().bulkOperation?.counts.succeeded).toBe(5_000);
    console.info(
      `[bulk benchmark] 5,000 records completed in ${elapsedMs.toFixed(1)} ms (zero simulated latency)`,
    );
  });

  it('processes all 50,000 deals without per-record requests', async () => {
    const deals = Array.from({ length: 50_000 }, (_, index) =>
      makeDeal({ id: `OP-FULL-${index}` }),
    );
    const api = createApi(deals);
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    const requestSpy = vi.spyOn(api, 'updateDealStages');
    const startedAt = performance.now();

    await store.getState().startBulk(
      deals.map((deal) => deal.id),
      'contacted',
    );

    const elapsedMs = performance.now() - startedAt;
    expect(requestSpy).toHaveBeenCalledTimes(250);
    expect(
      requestSpy.mock.calls.every(([requests]) => requests.length <= 200),
    ).toBe(true);
    expect(store.getState().bulkOperation?.counts.succeeded).toBe(50_000);
    console.info(
      `[bulk benchmark] 50,000 records completed in ${elapsedMs.toFixed(1)} ms (zero simulated latency)`,
    );
  });
});
