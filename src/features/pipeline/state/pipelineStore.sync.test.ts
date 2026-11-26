import { describe, expect, it, vi } from 'vitest';
import { CURRENT_USER_ID } from '../constants';
import { OWNERS } from '../data/owners';
import { FakePipelineApi } from '../api/fakePipelineApi';
import type { DealChangedEvent } from '../api/apiTypes';
import type { Deal } from '../types';
import { createPipelineStore, getCommittedDeal } from './pipelineStore';

const REFERENCE = new Date(2026, 10, 26, 12, 0, 0).getTime();

function makeDeal(overrides: Partial<Deal> = {}): Deal {
  return {
    id: 'OP-SYNC-1',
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

function createApi(
  deals: readonly Deal[] = [makeDeal()],
  sleep?: () => Promise<void>,
) {
  const api = new FakePipelineApi(deals, OWNERS, {
    random: () => 0.5,
    now: () => REFERENCE + 100_000,
    sleep: sleep ?? (async () => {}),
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
  return () => `sync-operation-${++nextId}`;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

async function flushChangeEvents() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('pipeline store collaboration synchronization', () => {
  it('merges newer teammate events and ignores duplicate and older versions', async () => {
    const api = createApi();
    const callbacks: Array<(event: DealChangedEvent) => void> = [];
    const originalSubscribe = api.subscribe.bind(api);
    vi.spyOn(api, 'subscribe').mockImplementation((listener) => {
      callbacks.push(listener);
      return originalSubscribe(listener);
    });
    const events: DealChangedEvent[] = [];
    api.subscribe((event) => events.push(event));
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
      now: () => REFERENCE,
    });
    store.getState().connect();

    api.simulateTeammateUpdate('OP-SYNC-1');
    await flushChangeEvents();
    const revision = store.getState().committedRevision;
    expect(getCommittedDeal(store.getState(), 'OP-SYNC-1')?.version).toBe(2);
    expect(store.getState().teammateChanges.size).toBe(1);

    callbacks[1](events[0]);
    callbacks[1]({
      ...events[0],
      version: 1,
      deal: { ...events[0].deal, version: 1 },
    });
    await flushChangeEvents();

    expect(store.getState().committedRevision).toBe(revision);
    expect(getCommittedDeal(store.getState(), 'OP-SYNC-1')?.version).toBe(2);
    store.getState().disconnect();
  });

  it('preserves a pending intention and original expected version through a teammate update', async () => {
    const delay = deferred<void>();
    const api = createApi([makeDeal()], () => delay.promise);
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    store.getState().connect();
    const save = store.getState().saveStage('OP-SYNC-1', 'contacted');

    api.simulateTeammateUpdate('OP-SYNC-1');
    await flushChangeEvents();
    expect(store.getState().pendingIntentions.get('OP-SYNC-1')).toBe(
      'contacted',
    );
    expect(
      store.getState().operationMetadata.get('OP-SYNC-1')?.request
        .expectedVersion,
    ).toBe(1);
    expect(store.getState().mutationStates.get('OP-SYNC-1')?.status).toBe(
      'saving',
    );

    delay.resolve();
    const result = await save;
    expect(result?.type).toBe('conflict');
    expect(getCommittedDeal(store.getState(), 'OP-SYNC-1')?.version).toBe(2);
    expect(store.getState().pendingIntentions.get('OP-SYNC-1')).toBe(
      'contacted',
    );
    expect(store.getState().mutationStates.get('OP-SYNC-1')?.status).toBe(
      'conflict',
    );
    store.getState().disconnect();
  });

  it('keeps failed intentions actionable and retries against the original version', async () => {
    const api = createApi();
    api.armFailNextSave();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    store.getState().connect();
    await store.getState().saveStage('OP-SYNC-1', 'contacted');

    api.simulateTeammateUpdate('OP-SYNC-1');
    await flushChangeEvents();
    expect(store.getState().mutationStates.get('OP-SYNC-1')?.status).toBe(
      'failed',
    );
    expect(getCommittedDeal(store.getState(), 'OP-SYNC-1')?.version).toBe(2);
    expect(
      store.getState().operationMetadata.get('OP-SYNC-1')?.request
        .expectedVersion,
    ).toBe(1);

    const result = await store.getState().retry('OP-SYNC-1');
    expect(result?.type).toBe('conflict');
    expect(store.getState().pendingIntentions.get('OP-SYNC-1')).toBe(
      'contacted',
    );
    store.getState().revert('OP-SYNC-1');
    expect(store.getState().pendingIntentions.has('OP-SYNC-1')).toBe(false);
    expect(getCommittedDeal(store.getState(), 'OP-SYNC-1')?.version).toBe(2);
    store.getState().disconnect();
  });

  it('does not let an older local response replace a newer teammate commit', async () => {
    const delay = deferred<void>();
    const api = createApi([makeDeal()], () => delay.promise);
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    store.getState().connect();
    const save = store.getState().saveStage('OP-SYNC-1', 'contacted');

    api.simulateTeammateUpdate('OP-SYNC-1');
    await flushChangeEvents();
    const teammateStage = getCommittedDeal(
      store.getState(),
      'OP-SYNC-1',
    )?.stage;
    delay.resolve();
    await save;

    expect(getCommittedDeal(store.getState(), 'OP-SYNC-1')).toMatchObject({
      stage: teammateStage,
      version: 2,
    });
    expect(store.getState().mutationStates.get('OP-SYNC-1')?.status).toBe(
      'conflict',
    );
    store.getState().disconnect();
  });

  it('preserves a newer teammate change when Undo detects a version conflict', async () => {
    const api = createApi();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    store.getState().connect();
    await store.getState().saveStage('OP-SYNC-1', 'contacted');
    await flushChangeEvents();
    api.simulateTeammateUpdate('OP-SYNC-1');
    await flushChangeEvents();
    const teammateStage = getCommittedDeal(
      store.getState(),
      'OP-SYNC-1',
    )?.stage;

    const undoEntry = store.getState().undoHistory[0];
    expect(undoEntry).toBeDefined();
    const result = await store.getState().undo(undoEntry.operationId);

    expect(result?.type).toBe('conflict');
    expect(getCommittedDeal(store.getState(), 'OP-SYNC-1')).toMatchObject({
      stage: teammateStage,
      version: 3,
    });
    store.getState().disconnect();
  });

  it('resynchronizes missed offline changes without discarding failed intentions', async () => {
    const api = createApi();
    api.armFailNextSave();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    store.getState().connect();
    await store.getState().saveStage('OP-SYNC-1', 'contacted');
    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: true,
    });
    api.simulateTeammateUpdate('OP-SYNC-1');
    expect(store.getState().connectionStatus).toBe('offline');
    expect(getCommittedDeal(store.getState(), 'OP-SYNC-1')?.version).toBe(1);

    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: false,
    });
    await flushChangeEvents();
    await Promise.resolve();

    expect(store.getState().connectionStatus).toBe('online');
    expect(getCommittedDeal(store.getState(), 'OP-SYNC-1')?.version).toBe(2);
    expect(store.getState().pendingIntentions.get('OP-SYNC-1')).toBe(
      'contacted',
    );
    expect(store.getState().mutationStates.get('OP-SYNC-1')?.status).toBe(
      'failed',
    );
    expect(
      store.getState().operationMetadata.get('OP-SYNC-1')?.request
        .expectedVersion,
    ).toBe(1);
    store.getState().disconnect();
  });

  it('reconciles reconnect snapshots by version if a newer event arrives during synchronization', async () => {
    const api = createApi();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    store.getState().connect();
    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: true,
    });
    api.simulateTeammateUpdate('OP-SYNC-1');

    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: false,
    });
    api.simulateTeammateUpdate('OP-SYNC-1');
    await flushChangeEvents();
    await Promise.resolve();

    expect(getCommittedDeal(store.getState(), 'OP-SYNC-1')?.version).toBe(3);
    expect(store.getState().connectionStatus).toBe('online');
    store.getState().disconnect();
  });

  it('cancels stale reconnect snapshots across rapid offline and online toggles', async () => {
    const api = createApi();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    store.getState().connect();
    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: true,
    });
    api.simulateTeammateUpdate('OP-SYNC-1');

    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: false,
    });
    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: true,
    });
    api.simulateTeammateUpdate('OP-SYNC-1');
    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: false,
    });
    await flushChangeEvents();
    await Promise.resolve();

    expect(store.getState().connectionStatus).toBe('online');
    expect(getCommittedDeal(store.getState(), 'OP-SYNC-1')?.version).toBe(3);
    store.getState().disconnect();
  });

  it('cleans up subscriptions on disconnect and applies local mutation events once', async () => {
    const api = createApi();
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    store.getState().connect();
    await store.getState().saveStage('OP-SYNC-1', 'contacted');
    await flushChangeEvents();
    expect(store.getState().committedRevision).toBe(1);
    store.getState().disconnect();

    api.simulateTeammateUpdate('OP-SYNC-1');
    await flushChangeEvents();
    expect(store.getState().committedRevision).toBe(1);
    expect(getCommittedDeal(store.getState(), 'OP-SYNC-1')?.version).toBe(2);
  });

  it('keeps bulk scope stable while a targeted teammate update causes a version conflict', async () => {
    const delay = deferred<void>();
    const api = createApi([makeDeal()], () => delay.promise);
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    store.getState().connect();
    const bulk = store.getState().startBulk(['OP-SYNC-1'], 'contacted');

    api.simulateTeammateUpdate('OP-SYNC-1');
    await flushChangeEvents();
    delay.resolve();
    await bulk;

    expect(store.getState().bulkOperation).toMatchObject({
      total: 1,
      counts: { conflict: 1 },
    });
    expect(getCommittedDeal(store.getState(), 'OP-SYNC-1')?.version).toBe(2);
    expect(store.getState().pendingIntentions.get('OP-SYNC-1')).toBe(
      'contacted',
    );
    store.getState().disconnect();
  });

  it('coalesces local bulk change events and merges each changed deal only once', async () => {
    const deals = Array.from({ length: 200 }, (_, index) =>
      makeDeal({ id: `OP-SYNC-BULK-${index}` }),
    );
    const api = createApi(deals);
    const store = createPipelineStore(api, {
      createOperationId: createIdFactory(),
    });
    store.getState().connect();

    await store.getState().startBulk(
      deals.map((deal) => deal.id),
      'contacted',
    );
    await flushChangeEvents();

    expect(store.getState().committedRevision).toBe(1);
    expect(store.getState().bulkOperation?.counts.succeeded).toBe(200);
    expect(
      getCommittedDeal(store.getState(), 'OP-SYNC-BULK-199')?.version,
    ).toBe(2);
    store.getState().disconnect();
  });
});
