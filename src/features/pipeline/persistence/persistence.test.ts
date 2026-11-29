import { describe, expect, it } from 'vitest';
import { DEFAULT_RANDOM_SEED } from '../constants';
import {
  INITIAL_DEALS,
  INITIAL_REFERENCE_TIMESTAMP,
} from '../data/initialDeals';
import type { PipelinePersistence, PersistedSession } from './persistenceTypes';
import {
  DATASET_GENERATOR_VERSION,
  PERSISTENCE_SCHEMA_VERSION,
} from './persistenceTypes';
import { FakePipelineApi } from '../api/fakePipelineApi';
import { OWNERS } from '../data/owners';

function createMemoryPersistence(): PipelinePersistence & {
  session: PersistedSession | null;
} {
  let session: PersistedSession | null = null;
  return {
    get session() {
      return session;
    },
    async load() {
      return session;
    },
    async initialize(metadata) {
      session = {
        metadata,
        changedDeals: [],
        operations: [],
        clientState: null,
        simulatorSettings: null,
      };
    },
    async persistMetadata(metadata) {
      if (session) session = { ...session, metadata };
    },
    async persistDeals(deals, operations) {
      if (!session) return;
      const changed = new Map(
        session.changedDeals.map((deal) => [deal.id, deal]),
      );
      deals.forEach((deal) => changed.set(deal.id, deal));
      session = {
        ...session,
        changedDeals: [...changed.values()],
        operations: [
          ...session.operations.filter(
            (item) =>
              !operations.some(
                (operation) => operation.operationId === item.operationId,
              ),
          ),
          ...operations,
        ],
      };
    },
    async persistOperation(operation) {
      if (!session) return;
      session = {
        ...session,
        operations: [
          ...session.operations.filter(
            (item) => item.operationId !== operation.operationId,
          ),
          operation,
        ],
      };
    },
    async persistClientState(clientState) {
      if (session) session = { ...session, clientState };
    },
    async persistSimulatorSettings(simulatorSettings) {
      if (session) session = { ...session, simulatorSettings };
    },
    async clear() {
      session = null;
    },
  };
}

const metadata = {
  schemaVersion: PERSISTENCE_SCHEMA_VERSION,
  generatorVersion: DATASET_GENERATOR_VERSION,
  seed: DEFAULT_RANDOM_SEED,
  referenceTimestamp: INITIAL_REFERENCE_TIMESTAMP,
  datasetSize: 50_000,
  sessionGeneration: 1,
};

describe('pipeline persistence recovery', () => {
  it('restores authoritative changed deals and versions', async () => {
    const persistence = createMemoryPersistence();
    await persistence.initialize(metadata);
    const api = new FakePipelineApi(INITIAL_DEALS.slice(0, 20), OWNERS, {
      random: () => 0.5,
      now: () => INITIAL_REFERENCE_TIMESTAMP + 1000,
      sleep: async () => {},
      persistence,
    });
    api.setNetworkSettings({
      minimumLatencyMs: 0,
      maximumLatencyMs: 0,
      failureProbability: 0,
      offline: false,
    });
    await api.initializePersistence(INITIAL_DEALS.slice(0, 20), metadata);
    await api.updateDealStage({
      operationId: 'persisted-operation',
      dealId: INITIAL_DEALS[0].id,
      targetStage: 'contacted',
      expectedVersion: INITIAL_DEALS[0].version,
      actorId: 'owner-maya-chen',
    });

    const restored = new FakePipelineApi(INITIAL_DEALS.slice(0, 20), OWNERS, {
      random: () => 0.5,
      now: () => INITIAL_REFERENCE_TIMESTAMP + 2000,
      sleep: async () => {},
      persistence,
    });
    await restored.initializePersistence(INITIAL_DEALS.slice(0, 20), metadata);

    expect(restored.getDeal(INITIAL_DEALS[0].id)).toMatchObject({
      stage: 'contacted',
      version: 2,
    });
  });

  it('rejects incompatible persisted dataset metadata', async () => {
    const persistence = createMemoryPersistence();
    await persistence.initialize({ ...metadata, seed: 1 });
    const api = new FakePipelineApi(INITIAL_DEALS.slice(0, 20), OWNERS, {
      persistence,
    });

    await expect(
      api.initializePersistence(INITIAL_DEALS.slice(0, 20), metadata),
    ).rejects.toThrow(/incompatible|unsupported/i);
  });

  it('reset clears authoritative changes and operation history', async () => {
    const persistence = createMemoryPersistence();
    await persistence.initialize(metadata);
    const api = new FakePipelineApi(INITIAL_DEALS.slice(0, 20), OWNERS, {
      random: () => 0.5,
      now: () => INITIAL_REFERENCE_TIMESTAMP + 1000,
      sleep: async () => {},
      persistence,
    });
    await api.initializePersistence(INITIAL_DEALS.slice(0, 20), metadata);
    await api.updateDealStage({
      operationId: 'before-reset',
      dealId: INITIAL_DEALS[0].id,
      targetStage: 'contacted',
      expectedVersion: INITIAL_DEALS[0].version,
      actorId: 'owner-maya-chen',
    });

    await api.resetPersistentDemo(INITIAL_DEALS.slice(0, 20), metadata);

    expect(api.getDeal(INITIAL_DEALS[0].id)).toMatchObject({
      stage: INITIAL_DEALS[0].stage,
      version: 1,
    });
    expect(persistence.session?.changedDeals).toEqual([]);
    expect(persistence.session?.operations).toEqual([]);
  });
});
