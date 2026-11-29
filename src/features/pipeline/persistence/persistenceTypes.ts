import type { Deal } from '../types';
import type {
  NetworkSimulationSettings,
  StageUpdateRequest,
  StageUpdateResult,
} from '../api/apiTypes';

export const PERSISTENCE_SCHEMA_VERSION = 1;
export const DATASET_GENERATOR_VERSION = 'weighted-v1';

export interface PersistenceMetadata {
  schemaVersion: number;
  generatorVersion: string;
  seed: number;
  referenceTimestamp: number;
  datasetSize: number;
  sessionGeneration: number;
}

export interface PersistedOperationRecord {
  operationId: string;
  fingerprint: string;
  request: StageUpdateRequest;
  result: StageUpdateResult | null;
  awaitingConfirmation: boolean;
  updatedAt: number;
}

export interface PersistedClientState {
  pendingIntentions: Record<string, string>;
  mutationStates: Record<
    string,
    {
      status: 'saving' | 'failed' | 'conflict' | 'uncertain';
      operationId: string;
      reason?: string;
      retryable: boolean;
    }
  >;
  operationMetadata: Record<string, unknown>;
  undoHistory: readonly unknown[];
  bulkOperation: unknown | null;
  savedAt: number;
}

export interface PersistedSession {
  metadata: PersistenceMetadata;
  changedDeals: readonly Deal[];
  operations: readonly PersistedOperationRecord[];
  clientState: PersistedClientState | null;
  simulatorSettings: {
    network: NetworkSimulationSettings;
    automaticTeammateActivityEnabled: boolean;
    teammateIntervalMs: number;
  } | null;
}

export interface PipelinePersistence {
  load(): Promise<PersistedSession | null>;
  initialize(metadata: PersistenceMetadata): Promise<void>;
  persistMetadata(metadata: PersistenceMetadata): Promise<void>;
  persistDeals(
    deals: readonly Deal[],
    operations: readonly PersistedOperationRecord[],
  ): Promise<void>;
  persistOperation(operation: PersistedOperationRecord): Promise<void>;
  persistClientState(state: PersistedClientState): Promise<void>;
  persistSimulatorSettings(
    settings: PersistedSession['simulatorSettings'],
  ): Promise<void>;
  clear(): Promise<void>;
}
