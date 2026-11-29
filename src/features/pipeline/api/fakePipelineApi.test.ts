import { afterEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_USER_ID, DEAL_STAGES } from '../constants';
import { OWNERS } from '../data/owners';
import type { Deal } from '../types';
import { FakePipelineApi } from './fakePipelineApi';
import { TeammateSimulator } from './teammateSimulator';
import { DEFAULT_NETWORK_SETTINGS } from './simulationSettings';
import type { StageUpdateRequest } from './apiTypes';

const REFERENCE = new Date(2026, 10, 26, 12, 0, 0).getTime();

function makeDeal(overrides: Partial<Deal> = {}): Deal {
  return {
    id: 'OP-TEST-1',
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
  options: ConstructorParameters<typeof FakePipelineApi>[2] = {},
) {
  const api = new FakePipelineApi(deals, OWNERS, {
    random: () => 0.5,
    now: () => REFERENCE + 100_000,
    sleep: async () => {},
    ...options,
  });
  api.setNetworkSettings({
    minimumLatencyMs: 0,
    maximumLatencyMs: 0,
    failureProbability: 0,
    offline: false,
  });
  return api;
}

function request(
  overrides: Partial<StageUpdateRequest> = {},
): StageUpdateRequest {
  return {
    operationId: 'operation-1',
    dealId: 'OP-TEST-1',
    targetStage: 'contacted',
    expectedVersion: 1,
    actorId: CURRENT_USER_ID,
    ...overrides,
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('FakePipelineApi authoritative state', () => {
  it('copies incoming, returned, and event records', async () => {
    const source = makeDeal();
    const api = createApi([source]);
    source.stage = 'lost';

    const read = api.getDeal(source.id);
    expect(read?.stage).toBe('new_lead');
    if (read) read.stage = 'won';
    expect(api.getDeal(source.id)?.stage).toBe('new_lead');

    const result = await api.updateDealStage(request());
    expect(result.type).toBe('success');
    if (result.type !== 'success') return;
    result.deal.stage = 'lost';
    expect(api.getDeal(source.id)?.stage).toBe('contacted');
  });

  it('returns an independent snapshot of every server record', () => {
    const api = createApi([makeDeal(), makeDeal({ id: 'OP-TEST-2' })]);
    const records = api.getDeals();
    records[0].stage = 'lost';
    records.pop();

    expect(api.getDeals()).toHaveLength(2);
    expect(api.getDeal('OP-TEST-1')?.stage).toBe('new_lead');
  });

  it('commits updates by ID with version, time, actor, and a typed event', async () => {
    const api = createApi();
    const events: unknown[] = [];
    api.subscribe((event) => events.push(event));

    const result = await api.updateDealStage(request());

    expect(result).toMatchObject({
      type: 'success',
      operationId: 'operation-1',
      changed: true,
      deal: {
        id: 'OP-TEST-1',
        stage: 'contacted',
        version: 2,
        updatedAt: REFERENCE + 100_000,
        updatedBy: CURRENT_USER_ID,
      },
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'deal_changed',
      dealId: 'OP-TEST-1',
      actorId: CURRENT_USER_ID,
      operationId: 'operation-1',
      source: 'local-user',
      previousVersion: 1,
      version: 2,
    });
  });

  it('accepts a current-version no-op without incrementing or emitting', async () => {
    const api = createApi();
    const listener = vi.fn();
    api.subscribe(listener);

    const result = await api.updateDealStage(
      request({ targetStage: 'new_lead' }),
    );

    expect(result).toMatchObject({ type: 'success', changed: false });
    expect(api.getDeal('OP-TEST-1')?.version).toBe(1);
    expect(listener).not.toHaveBeenCalled();
  });

  it('detects a stale no-op as a version conflict', async () => {
    const api = createApi([makeDeal({ version: 2 })]);
    const result = await api.updateDealStage(
      request({ targetStage: 'new_lead', expectedVersion: 1 }),
    );

    expect(result).toMatchObject({
      type: 'conflict',
      expectedVersion: 1,
      actualVersion: 2,
      latestDeal: { version: 2, stage: 'new_lead' },
    });
  });

  it('validates deal, stage, actor, version, and operation ID', async () => {
    const api = createApi();
    const invalidRequests = [
      request({ operationId: ' ' }),
      request({ dealId: 'missing' }),
      request({ targetStage: 'not-a-stage' as Deal['stage'] }),
      request({ actorId: 'unknown-owner' }),
      request({ expectedVersion: 0 }),
    ];
    const reasons = [
      'missing_operation_id',
      'unknown_deal',
      'invalid_stage',
      'invalid_actor',
      'invalid_expected_version',
    ];

    for (const [index, invalidRequest] of invalidRequests.entries()) {
      const result = await api.updateDealStage(invalidRequest);
      expect(result).toMatchObject({
        type: 'invalid_request',
        reason: reasons[index],
      });
    }
    expect(api.getDeal('OP-TEST-1')?.version).toBe(1);
  });

  it('fails and preserves state while offline, then allows a same-ID retry', async () => {
    const api = createApi();
    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: true,
    });

    const offlineResult = await api.updateDealStage(request());
    expect(offlineResult).toMatchObject({
      type: 'network_failure',
      reason: 'offline',
      retryable: true,
    });
    expect(api.getDeal('OP-TEST-1')?.version).toBe(1);

    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: false,
    });
    const retryResult = await api.updateDealStage(request());
    expect(retryResult).toMatchObject({ type: 'success', changed: true });
  });

  it('rejects a request if offline mode was enabled during its latency', async () => {
    const delay = createDeferred<void>();
    const api = createApi([makeDeal()], { sleep: () => delay.promise });
    const pending = api.updateDealStage(request());

    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: true,
    });
    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: false,
    });
    delay.resolve();

    expect(await pending).toMatchObject({
      type: 'network_failure',
      reason: 'offline_during_request',
    });
    expect(api.getDeal('OP-TEST-1')?.version).toBe(1);
  });

  it('uses the request payload captured before awaiting simulated latency', async () => {
    const delay = createDeferred<void>();
    const api = createApi([makeDeal()], { sleep: () => delay.promise });
    const mutation = request();
    const pending = api.updateDealStage(mutation);
    mutation.targetStage = 'lost';
    delay.resolve();

    expect(await pending).toMatchObject({
      type: 'success',
      deal: { stage: 'contacted' },
    });
  });

  it('implements zero and 100 percent random failure probabilities', async () => {
    const alwaysLow = createApi([makeDeal()], { random: () => 0 });
    alwaysLow.setNetworkSettings({
      ...alwaysLow.getSimulatorControls().network,
      failureProbability: 0,
    });
    expect(await alwaysLow.updateDealStage(request())).toMatchObject({
      type: 'success',
    });

    const alwaysHigh = createApi([makeDeal()], { random: () => 0.5 });
    alwaysHigh.setNetworkSettings({
      ...alwaysHigh.getSimulatorControls().network,
      failureProbability: 1,
    });
    expect(await alwaysHigh.updateDealStage(request())).toMatchObject({
      type: 'network_failure',
      reason: 'random_failure',
    });
  });

  it('validates latency and failure settings', () => {
    const api = createApi();
    expect(() =>
      api.setNetworkSettings({
        ...DEFAULT_NETWORK_SETTINGS,
        minimumLatencyMs: 1501,
        maximumLatencyMs: 1500,
      }),
    ).toThrow(RangeError);
    expect(() =>
      api.setNetworkSettings({
        ...DEFAULT_NETWORK_SETTINGS,
        minimumLatencyMs: -1,
      }),
    ).toThrow(RangeError);
    expect(() =>
      api.setNetworkSettings({
        ...DEFAULT_NETWORK_SETTINGS,
        failureProbability: 1.1,
      }),
    ).toThrow(RangeError);
  });

  it('uses the configured latency range', async () => {
    const sleep = vi.fn(async () => {});
    const api = createApi([makeDeal()], { random: () => 0.5, sleep });
    api.setNetworkSettings({
      minimumLatencyMs: 300,
      maximumLatencyMs: 1500,
      failureProbability: 0,
      offline: false,
    });

    await api.updateDealStage(request());

    expect(sleep).toHaveBeenCalledWith(900);
  });
});

describe('FakePipelineApi concurrency and idempotency', () => {
  it('allows only one concurrent update from the same expected version', async () => {
    const delay = createDeferred<void>();
    const api = createApi([makeDeal()], { sleep: () => delay.promise });
    const first = api.updateDealStage(
      request({ operationId: 'first', targetStage: 'contacted' }),
    );
    const second = api.updateDealStage(
      request({ operationId: 'second', targetStage: 'demo_done' }),
    );
    delay.resolve();

    const results = await Promise.all([first, second]);
    expect(results.map(({ type }) => type).sort()).toEqual([
      'conflict',
      'success',
    ]);
    expect(api.getDeal('OP-TEST-1')?.version).toBe(2);
  });

  it('returns a real conflict after a teammate commits during simulated latency', async () => {
    const api = createApi();
    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      failureProbability: 1,
    });
    api.armConflictNextSave();
    const events: string[] = [];
    api.subscribe((event) => events.push(event.source));

    const result = await api.updateDealStage(request());

    expect(result).toMatchObject({
      type: 'conflict',
      expectedVersion: 1,
      actualVersion: 2,
      latestDeal: { version: 2 },
    });
    expect(events).toEqual(['teammate']);
  });

  it('deduplicates concurrent and replayed successful operation IDs', async () => {
    const api = createApi();
    const original = request();
    const first = api.updateDealStage(original);
    const duplicate = api.updateDealStage(original);
    expect(duplicate).toBe(first);

    const result = await first;
    const replay = await api.updateDealStage(original);
    expect(result).toMatchObject({ type: 'success', changed: true });
    expect(replay).toMatchObject({ type: 'success', changed: true });
    expect(api.getDeal('OP-TEST-1')?.version).toBe(2);
  });

  it('replays a saved operation after its first response is dropped', async () => {
    const api = createApi([makeDeal()], { maxRememberedOperations: 1 });
    api.armDropNextSaveResponse();

    const uncertain = await api.updateDealStage(request());

    expect(uncertain).toMatchObject({
      type: 'uncertain_outcome',
      operationId: 'operation-1',
      retryable: true,
    });
    expect(api.getDeal('OP-TEST-1')).toMatchObject({
      stage: 'contacted',
      version: 2,
    });
    expect(api.getSimulatorControls().dropNextSaveResponseArmed).toBe(false);

    await api.updateDealStage(
      request({
        operationId: 'operation-2',
        targetStage: 'demo_done',
        expectedVersion: 2,
      }),
    );
    const replay = await api.updateDealStage(request());

    expect(replay).toMatchObject({
      type: 'success',
      operationId: 'operation-1',
      changed: true,
      deal: { stage: 'contacted', version: 2 },
    });
    expect(api.getDeal('OP-TEST-1')).toMatchObject({
      stage: 'demo_done',
      version: 3,
    });
  });

  it('does not consume response dropping on a bulk batch', async () => {
    const api = createApi();
    api.armDropNextSaveResponse();
    const batchResult = await api.updateDealStages([
      request({ operationId: 'batch-operation' }),
    ]);

    expect(batchResult[0]).toMatchObject({ type: 'success' });
    expect(api.getSimulatorControls().dropNextSaveResponseArmed).toBe(true);
    expect(
      await api.updateDealStage(
        request({
          operationId: 'single-operation',
          expectedVersion: 2,
          targetStage: 'demo_done',
        }),
      ),
    ).toMatchObject({
      type: 'uncertain_outcome',
    });
  });

  it('rejects reuse of an operation ID with a different payload', async () => {
    const api = createApi();
    await api.updateDealStage(request());

    expect(
      await api.updateDealStage(
        request({ targetStage: 'demo_done', expectedVersion: 2 }),
      ),
    ).toMatchObject({
      type: 'invalid_request',
      reason: 'operation_id_reused',
    });
    expect(api.getDeal('OP-TEST-1')?.version).toBe(2);
  });

  it('does not permanently reserve a failed operation ID against a valid retry', async () => {
    const api = createApi();
    api.armFailNextSave();
    expect(await api.updateDealStage(request())).toMatchObject({
      type: 'network_failure',
      reason: 'simulated_failure',
    });
    expect(await api.updateDealStage(request())).toMatchObject({
      type: 'success',
    });
  });

  it('gives fail-next precedence and leaves a queued conflict armed', async () => {
    const api = createApi();
    api.armConflictNextSave();
    api.armFailNextSave();

    expect(await api.updateDealStage(request())).toMatchObject({
      type: 'network_failure',
      reason: 'simulated_failure',
    });
    expect(api.getSimulatorControls()).toMatchObject({
      failNextSaveArmed: false,
      conflictNextSaveArmed: true,
    });
    expect(
      await api.updateDealStage(request({ operationId: 'operation-2' })),
    ).toMatchObject({ type: 'conflict' });
  });

  it('does not consume deterministic controls for invalid or initially offline requests', async () => {
    const api = createApi();
    api.armFailNextSave();
    await api.updateDealStage(request({ actorId: 'invalid' }));
    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: true,
    });
    await api.updateDealStage(request());
    expect(api.getSimulatorControls().failNextSaveArmed).toBe(true);

    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: false,
    });
    expect(await api.updateDealStage(request())).toMatchObject({
      type: 'network_failure',
      reason: 'simulated_failure',
    });
  });

  it('bounds remembered operation history', async () => {
    const api = createApi([makeDeal()], { maxRememberedOperations: 1 });
    await api.updateDealStage(request({ operationId: 'first' }));
    await api.updateDealStage(
      request({
        operationId: 'second',
        targetStage: 'demo_done',
        expectedVersion: 2,
      }),
    );

    expect(api.getDeal('OP-TEST-1')?.version).toBe(3);
    expect(
      await api.updateDealStage(
        request({
          operationId: 'first',
          targetStage: 'contacted',
          expectedVersion: 1,
        }),
      ),
    ).toMatchObject({ type: 'conflict', actualVersion: 3 });
  });
});

describe('FakePipelineApi batch stage updates', () => {
  const batchDeals = [
    makeDeal({ id: 'OP-BATCH-1' }),
    makeDeal({ id: 'OP-BATCH-2' }),
    makeDeal({ id: 'OP-BATCH-3' }),
  ];

  function batchRequests(): StageUpdateRequest[] {
    return batchDeals.map((deal, index) => ({
      operationId: `bulk-operation:${index}`,
      dealId: deal.id,
      targetStage: 'contacted',
      expectedVersion: 1,
      actorId: CURRENT_USER_ID,
    }));
  }

  it('commits each changed record with one shared simulated delay', async () => {
    const sleep = vi.fn(async () => {});
    const api = createApi(batchDeals, { sleep });
    const result = await api.updateDealStages(batchRequests());

    expect(sleep).toHaveBeenCalledTimes(1);
    expect(result.map((item) => item.type)).toEqual([
      'success',
      'success',
      'success',
    ]);
    expect(api.getDeals().map((deal) => deal.version)).toEqual([2, 2, 2]);
    expect(api.getDeals().map((deal) => deal.updatedBy)).toEqual([
      CURRENT_USER_ID,
      CURRENT_USER_ID,
      CURRENT_USER_ID,
    ]);
  });

  it('reports deterministic failure independently and commits remaining records', async () => {
    const api = createApi(batchDeals);
    api.armFailNextSave();
    const result = await api.updateDealStages(batchRequests());

    expect(result.map((item) => item.type)).toEqual([
      'network_failure',
      'success',
      'success',
    ]);
    expect(api.getDeals().map((deal) => deal.version)).toEqual([1, 2, 2]);
  });

  it('reports a real teammate version conflict beside successful records', async () => {
    const api = createApi(batchDeals);
    api.armConflictNextSave();
    const result = await api.updateDealStages(batchRequests());

    expect(result.map((item) => item.type)).toEqual([
      'conflict',
      'success',
      'success',
    ]);
    expect(api.getDeal('OP-BATCH-1')?.version).toBe(2);
    expect(api.getDeal('OP-BATCH-2')?.stage).toBe('contacted');
  });

  it('independently rejects stale versions and handles current-version no-ops', async () => {
    const api = createApi([
      batchDeals[0],
      makeDeal({ id: 'OP-BATCH-2', version: 2 }),
      makeDeal({ id: 'OP-BATCH-3', stage: 'contacted' }),
    ]);
    const requests = batchRequests();
    requests[1].expectedVersion = 1;
    const result = await api.updateDealStages(requests);

    expect(result.map((item) => item.type)).toEqual([
      'success',
      'conflict',
      'success',
    ]);
    expect(result[2]).toMatchObject({ type: 'success', changed: false });
    expect(api.getDeal('OP-BATCH-3')?.version).toBe(1);
  });

  it('replays successful operation IDs without a second commit', async () => {
    const api = createApi(batchDeals);
    const requests = batchRequests();
    const first = await api.updateDealStages(requests);
    const second = await api.updateDealStages(requests);

    expect(second).toEqual(first);
    expect(api.getDeals().map((deal) => deal.version)).toEqual([2, 2, 2]);
  });

  it('rejects duplicate operation IDs with different payloads in one batch', async () => {
    const api = createApi(batchDeals);
    const result = await api.updateDealStages([
      request({
        operationId: 'duplicate-operation',
        dealId: 'OP-BATCH-1',
      }),
      request({
        operationId: 'duplicate-operation',
        dealId: 'OP-BATCH-2',
        targetStage: 'demo_done',
      }),
    ]);

    expect(result[0]).toMatchObject({
      type: 'success',
      deal: { id: 'OP-BATCH-1', stage: 'contacted' },
    });
    expect(result[1]).toMatchObject({
      type: 'invalid_request',
      dealId: 'OP-BATCH-2',
      reason: 'operation_id_reused',
    });
    expect(api.getDeal('OP-BATCH-2')).toMatchObject({
      stage: 'new_lead',
      version: 1,
    });
  });

  it('drops a successful bulk batch response and reconciles it without another commit', async () => {
    const api = createApi(batchDeals);
    api.armDropNextBulkResponse();

    const result = await api.updateDealStages([
      request({
        operationId: 'lost-batch-1',
        dealId: 'OP-BATCH-1',
      }),
      request({
        operationId: 'lost-batch-2',
        dealId: 'OP-BATCH-2',
      }),
    ]);

    expect(result).toEqual([
      expect.objectContaining({
        type: 'uncertain_outcome',
        dealId: 'OP-BATCH-1',
      }),
      expect.objectContaining({
        type: 'uncertain_outcome',
        dealId: 'OP-BATCH-2',
      }),
    ]);
    expect(api.getDeal('OP-BATCH-1')?.version).toBe(2);
    expect(api.getDeal('OP-BATCH-2')?.version).toBe(2);
    expect(api.getSimulatorControls().dropNextBulkResponseArmed).toBe(false);

    const replay = await api.updateDealStages([
      request({
        operationId: 'lost-batch-1',
        dealId: 'OP-BATCH-1',
      }),
      request({
        operationId: 'lost-batch-2',
        dealId: 'OP-BATCH-2',
      }),
    ]);
    expect(replay.map((item) => item.type)).toEqual(['success', 'success']);
    expect(api.getDeal('OP-BATCH-1')?.version).toBe(2);
    expect(api.getDeal('OP-BATCH-2')?.version).toBe(2);
  });

  it('fails all uncommitted records offline and rejects oversized batches', async () => {
    const api = createApi(batchDeals);
    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: true,
    });
    const result = await api.updateDealStages(batchRequests());
    expect(result.every((item) => item.type === 'network_failure')).toBe(true);
    expect(api.getDeals().map((deal) => deal.version)).toEqual([1, 1, 1]);
    await expect(
      api.updateDealStages(
        Array.from({ length: 201 }, (_, index) =>
          request({
            operationId: `too-large-${index}`,
            dealId: 'OP-BATCH-1',
          }),
        ),
      ),
    ).rejects.toThrow('cannot exceed 200');
  });

  it('keeps already committed entries when connectivity drops during batch latency', async () => {
    const delay = createDeferred<void>();
    const api = createApi(batchDeals, { sleep: () => delay.promise });
    const pending = api.updateDealStages(batchRequests());
    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: true,
    });
    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: false,
    });
    delay.resolve();

    const result = await pending;
    expect(result.every((item) => item.type === 'network_failure')).toBe(true);
    expect(api.getDeals().map((deal) => deal.version)).toEqual([1, 1, 1]);
  });
});

describe('FakePipelineApi change events', () => {
  it('emits only committed changes and supports unsubscription', async () => {
    const api = createApi();
    const listener = vi.fn();
    const unsubscribe = api.subscribe(listener);
    api.armFailNextSave();
    await api.updateDealStage(request());
    expect(listener).not.toHaveBeenCalled();

    unsubscribe();
    await api.updateDealStage(request({ operationId: 'operation-2' }));
    expect(listener).not.toHaveBeenCalled();
  });

  it('isolates listeners and reports listener errors without stopping delivery', async () => {
    const onListenerError = vi.fn();
    const api = createApi([makeDeal()], { onListenerError });
    const afterFailure = vi.fn();
    api.subscribe(() => {
      throw new Error('listener failure');
    });
    api.subscribe(afterFailure);

    await api.updateDealStage(request());

    expect(onListenerError).toHaveBeenCalledOnce();
    expect(afterFailure).toHaveBeenCalledOnce();
  });

  it('does not expose event records that can mutate server state or other listeners', async () => {
    const api = createApi();
    const observingListener = vi.fn();
    api.subscribe((event) => {
      event.deal.stage = 'lost';
    });
    api.subscribe(observingListener);

    await api.updateDealStage(request());

    expect(observingListener).toHaveBeenCalledWith(
      expect.objectContaining({
        deal: expect.objectContaining({ stage: 'contacted' }),
      }),
    );
    expect(api.getDeal('OP-TEST-1')?.stage).toBe('contacted');
  });
});

describe('teammate simulation', () => {
  it('changes an authoritative deal as a teammate and emits a versioned event', () => {
    const api = createApi();
    const listener = vi.fn();
    api.subscribe(listener);

    const update = api.simulateTeammateUpdate('OP-TEST-1');

    expect(update.deal.version).toBe(2);
    expect(update.deal.updatedBy).not.toBe(CURRENT_USER_ID);
    expect(update.deal.stage).not.toBe('new_lead');
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'teammate',
        actorId: update.deal.updatedBy,
        previousVersion: 1,
        version: 2,
      }),
    );
    expect(api.getDeal('OP-TEST-1')).toEqual(update.deal);
  });

  it('continues teammate updates when client offline mode is enabled', () => {
    const api = createApi();
    const listener = vi.fn();
    api.subscribe(listener);
    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: true,
    });

    expect(api.simulateTeammateUpdate().deal.version).toBe(2);
    expect(api.getDeal('OP-TEST-1')?.version).toBe(2);
    expect(listener).not.toHaveBeenCalled();

    api.setNetworkSettings({
      ...api.getSimulatorControls().network,
      offline: false,
    });
    expect(listener).not.toHaveBeenCalled();
    expect(api.getDeal('OP-TEST-1')?.version).toBe(2);
  });

  it('runs one automatic interval, stops it, and clears it on disposal', () => {
    vi.useFakeTimers();
    const api = createApi();
    const simulator = new TeammateSimulator(api);
    const initialDeal = api.getDeal('OP-TEST-1');
    simulator.start();
    simulator.start();
    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(10_000);
    expect(api.getDeal('OP-TEST-1')?.version).toBe(2);
    expect(simulator.getSnapshot().lastTeammateUpdate).not.toBeNull();

    simulator.setAutomaticTeammateActivityEnabled(false);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10_000);
    expect(api.getDeal('OP-TEST-1')?.version).toBe(2);

    simulator.setAutomaticTeammateActivityEnabled(true);
    simulator.dispose();
    expect(vi.getTimerCount()).toBe(0);
    expect(initialDeal?.version).toBe(1);
  });

  it('updates the interval, manually triggers updates, and resets settings only', () => {
    vi.useFakeTimers();
    const api = createApi();
    const simulator = new TeammateSimulator(api);
    simulator.start();
    simulator.setTeammateInterval(2000);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(2000);
    const versionAfterTimer = api.getDeal('OP-TEST-1')?.version;

    const manual = simulator.triggerTeammateUpdate();
    expect(manual.version).toBe((versionAfterTimer ?? 1) + 1);
    api.armFailNextSave();
    simulator.setAutomaticTeammateActivityEnabled(false);
    simulator.resetDefaults();

    expect(api.getDeal('OP-TEST-1')?.version).toBe(manual.version);
    expect(simulator.getSnapshot()).toMatchObject({
      network: DEFAULT_NETWORK_SETTINGS,
      automaticTeammateActivityEnabled: true,
      teammateIntervalMs: 10_000,
      failNextSaveArmed: false,
      conflictNextSaveArmed: false,
      dropNextSaveResponseArmed: false,
    });
    simulator.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('defaults to a 10-second interval and keeps explicitly restored intervals', () => {
    const simulator = new TeammateSimulator(createApi());
    expect(simulator.getSnapshot().teammateIntervalMs).toBe(10_000);
    simulator.restoreSettings({
      network: DEFAULT_NETWORK_SETTINGS,
      automaticTeammateActivityEnabled: false,
      teammateIntervalMs: 5000,
    });
    expect(simulator.getSnapshot().teammateIntervalMs).toBe(5000);
    simulator.resetDefaults();
    expect(simulator.getSnapshot().teammateIntervalMs).toBe(10_000);
    simulator.dispose();
  });

  it('validates teammate update intervals', () => {
    const simulator = new TeammateSimulator(createApi());
    expect(() => simulator.setTeammateInterval(500)).toThrow(RangeError);
    expect(() => simulator.setTeammateInterval(60_001)).toThrow(RangeError);
    simulator.dispose();
  });

  it('cleans up control subscriptions on stop and resubscribes on start', () => {
    const api = createApi();
    const simulator = new TeammateSimulator(api);
    const listener = vi.fn();
    simulator.subscribe(listener);
    simulator.start();
    const callsAfterStart = listener.mock.calls.length;
    simulator.stop();

    api.armFailNextSave();
    expect(listener).toHaveBeenCalledTimes(callsAfterStart);
    expect(simulator.getSnapshot().failNextSaveArmed).toBe(false);

    simulator.start();
    expect(simulator.getSnapshot().failNextSaveArmed).toBe(true);
    expect(listener).toHaveBeenCalledTimes(callsAfterStart + 1);
    simulator.dispose();
  });

  it('uses defined pipeline stages without making no-op teammate updates', () => {
    const api = createApi();
    const updated = api.simulateTeammateUpdate().deal;
    expect(DEAL_STAGES.some(({ id }) => id === updated.stage)).toBe(true);
    expect(updated.stage).not.toBe('new_lead');
    expect(updated.version).toBe(2);
  });
});
