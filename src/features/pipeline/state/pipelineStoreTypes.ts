import type { StoreApi } from 'zustand/vanilla';
import { MAX_STAGE_UPDATE_BATCH_SIZE } from '../api/apiTypes';
import type { StageUpdateRequest, StageUpdateResult } from '../api/apiTypes';
import type { fakePipelineApi } from '../api/pipelineSimulation';
import type { Deal, DealStage } from '../types';
import type { PersistedClientState } from '../persistence/persistenceTypes';

export const BULK_BATCH_SIZE = MAX_STAGE_UPDATE_BATCH_SIZE;
export const BULK_MAX_CONCURRENT_BATCHES = 3;
export const LARGE_BULK_CONFIRMATION_THRESHOLD = 100;

export type MutationStatus = 'saving' | 'failed' | 'conflict' | 'uncertain';
export type MutationMode = 'stage' | 'undo' | 'bulk' | 'bulk_undo';
export type BulkRecordStatus =
  | 'pending'
  | 'processing'
  | 'succeeded'
  | 'failed'
  | 'conflict'
  | 'skipped'
  | 'invalid'
  | 'not_processed'
  | 'uncertain';
export type BulkDisposition = 'keep_latest' | 'apply_intended';
export type RunningBulkPhase =
  'moving' | 'retrying' | 'resolving' | 'undoing' | 'retrying_undo';

export interface BulkCounts {
  pending: number;
  processing: number;
  succeeded: number;
  failed: number;
  conflict: number;
  skipped: number;
  invalid: number;
  not_processed: number;
  uncertain: number;
}

export interface BulkRecord {
  dealId: string;
  dealName: string;
  status: BulkRecordStatus;
  request?: StageUpdateRequest;
  snapshotRequest?: StageUpdateRequest;
  previousStage?: DealStage;
  undoPreviousStage?: DealStage;
  committedVersion?: number;
  undoStatus?: BulkRecordStatus;
  undoRequest?: StageUpdateRequest;
  reason?: string;
  latestVersion?: number;
}

export interface BulkOperation {
  id: string;
  targetStage: DealStage;
  actorId: string;
  total: number;
  phase:
    | 'moving'
    | 'retrying'
    | 'resolving'
    | 'undoing'
    | 'retrying_undo'
    | 'stopping'
    | 'stopped'
    | 'complete';
  stoppingFrom?: RunningBulkPhase;
  batches: ReadonlyMap<number, readonly BulkRecord[]>;
  recordPositions: ReadonlyMap<
    string,
    { batchIndex: number; recordIndex: number }
  >;
  counts: BulkCounts;
  failedIds: readonly string[];
  conflictIds: readonly string[];
  succeededIds: readonly string[];
  undoCounts: BulkCounts;
  undoIds: readonly string[];
  undoInProgress: boolean;
  interrupted?: boolean;
}

export interface BulkQueueItem {
  dealId: string;
  request: StageUpdateRequest;
  previousStage?: DealStage;
  mode: 'bulk' | 'bulk_undo';
}

export interface MutationOperation {
  request: StageUpdateRequest;
  mode: MutationMode;
  previousStage: DealStage;
  undoEntryId?: string;
}

export interface DealMutationState {
  status: MutationStatus;
  operationId: string;
  reason?: string;
  retryable: boolean;
}

export interface UndoEntry {
  operationId: string;
  dealId: string;
  dealName: string;
  previousStage: DealStage;
  committedStage: DealStage;
  expectedVersion: number;
}

export interface TeammateDealChange {
  previous: Deal;
  latest: Deal;
}

export interface PipelineStoreState {
  committedBuckets: ReadonlyMap<number, ReadonlyMap<string, Deal>>;
  dealIds: readonly string[];
  committedRevision: number;
  displayOrderRevision: number;
  connectionStatus: 'online' | 'offline' | 'resynchronizing' | 'error';
  lastSynchronizedAt: number | null;
  teammateChanges: ReadonlyMap<string, TeammateDealChange>;
  syncError: string | null;
  pendingIntentions: ReadonlyMap<string, DealStage>;
  mutationStates: ReadonlyMap<string, DealMutationState>;
  operationMetadata: ReadonlyMap<string, MutationOperation>;
  undoHistory: readonly UndoEntry[];
  bulkOperation: BulkOperation | null;
  bulkLockedIds: ReadonlySet<string>;
  actionFeedback: ReadonlyMap<string, string>;
  connect: () => void;
  disconnect: () => void;
  resynchronize: () => Promise<void>;
  clearTeammateChanges: () => void;
  saveStage: (
    dealId: string,
    targetStage: DealStage,
    expectedVersion?: number,
  ) => Promise<StageUpdateResult | null>;
  retry: (dealId: string) => Promise<StageUpdateResult | null>;
  revert: (dealId: string) => void;
  keepLatest: (dealId: string) => void;
  applyMyChange: (dealId: string) => Promise<StageUpdateResult | null>;
  undo: (operationId: string) => Promise<StageUpdateResult | null>;
  startBulk: (
    dealIds: readonly string[],
    targetStage: DealStage,
  ) => Promise<void>;
  retryBulkFailures: () => Promise<void>;
  retryBulkUncertain: () => Promise<void>;
  retryBulkDeal: (dealId: string) => Promise<void>;
  resolveBulkConflict: (
    dealId: string,
    disposition: BulkDisposition,
  ) => Promise<void>;
  undoBulk: () => Promise<void>;
  retryBulkUndo: () => Promise<void>;
  skipBulkDeal: (dealId: string) => void;
  dismissBulk: () => void;
  stopBulk: () => void;
  resumeBulkRemaining: () => Promise<void>;
  reinitializeFromApi: () => void;
  restoreRecoveryState: (state: PersistedClientState) => void;
  clearActionFeedback: (dealId: string) => void;
}

export interface PipelineStoreOptions {
  createOperationId?: () => string;
  undoLimit?: number;
  now?: () => number;
}

export type PipelineStore = StoreApi<PipelineStoreState>;

export type PipelineApi = Pick<
  typeof fakePipelineApi,
  | 'getDeals'
  | 'getDeal'
  | 'getSimulatorControls'
  | 'subscribe'
  | 'subscribeSimulatorControls'
  | 'acknowledgeOperation'
  | 'updateDealStage'
  | 'updateDealStages'
>;

export type PipelineStoreGet = StoreApi<PipelineStoreState>['getState'];
export type PipelineStoreSet = StoreApi<PipelineStoreState>['setState'];
