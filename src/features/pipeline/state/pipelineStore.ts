import { createStore, type StoreApi } from 'zustand/vanilla';
import { CURRENT_USER_ID } from '../constants';
import { fakePipelineApi } from '../api/pipelineSimulation';
import {
  MAX_STAGE_UPDATE_BATCH_SIZE,
  type BatchStageUpdateResult,
  type DealChangedEvent,
  type StageUpdateRequest,
  type StageUpdateResult,
} from '../api/apiTypes';
import type { Deal, DealStage } from '../types';
import type { PersistedClientState } from '../persistence/persistenceTypes';

const ENTITY_BUCKET_COUNT = 256;
const DEFAULT_UNDO_LIMIT = 20;
export const BULK_BATCH_SIZE = MAX_STAGE_UPDATE_BATCH_SIZE;
export const BULK_MAX_CONCURRENT_BATCHES = 3;
export const LARGE_BULK_CONFIRMATION_THRESHOLD = 100;
const MAX_BULK_RECORDS = 50_000;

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
type RunningBulkPhase =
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

interface BulkQueueItem {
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

type PipelineApi = Pick<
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

let operationSequence = 0;

function createOperationId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  operationSequence += 1;
  return `pipeline-operation-${Date.now()}-${operationSequence}`;
}

function bucketForDealId(dealId: string): number {
  let hash = 2166136261;
  for (let index = 0; index < dealId.length; index += 1) {
    hash ^= dealId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % ENTITY_BUCKET_COUNT;
}

function getFromBuckets(
  buckets: ReadonlyMap<number, ReadonlyMap<string, Deal>>,
  dealId: string,
): Deal | undefined {
  return buckets.get(bucketForDealId(dealId))?.get(dealId);
}

function createBuckets(deals: readonly Deal[]): {
  buckets: Map<number, Map<string, Deal>>;
  dealIds: string[];
} {
  const buckets = new Map<number, Map<string, Deal>>();
  const dealIds: string[] = [];

  for (const source of deals) {
    const deal = Object.freeze({ ...source });
    const bucketId = bucketForDealId(deal.id);
    let bucket = buckets.get(bucketId);
    if (!bucket) {
      bucket = new Map();
      buckets.set(bucketId, bucket);
    }
    bucket.set(deal.id, deal);
    dealIds.push(deal.id);
  }

  return { buckets, dealIds };
}

export function getCommittedDeal(
  state: Pick<PipelineStoreState, 'committedBuckets'>,
  dealId: string,
): Deal | undefined {
  return getFromBuckets(state.committedBuckets, dealId);
}

export function getCommittedDeals(
  state: Pick<PipelineStoreState, 'committedBuckets' | 'dealIds'>,
): Deal[] {
  const deals: Deal[] = [];
  for (const dealId of state.dealIds) {
    const deal = getFromBuckets(state.committedBuckets, dealId);
    if (deal) deals.push(deal);
  }
  return deals;
}

function updateCommittedBuckets(
  buckets: ReadonlyMap<number, ReadonlyMap<string, Deal>>,
  deal: Deal,
): ReadonlyMap<number, ReadonlyMap<string, Deal>> {
  const bucketId = bucketForDealId(deal.id);
  const nextBuckets = new Map(buckets);
  const nextBucket = new Map(buckets.get(bucketId));
  nextBucket.set(deal.id, Object.freeze({ ...deal }));
  nextBuckets.set(bucketId, nextBucket);
  return nextBuckets;
}

function updateCommittedBucketsBatch(
  buckets: ReadonlyMap<number, ReadonlyMap<string, Deal>>,
  deals: readonly Deal[],
): ReadonlyMap<number, ReadonlyMap<string, Deal>> {
  const nextBuckets = new Map(buckets);
  const changedBuckets = new Map<number, Map<string, Deal>>();
  for (const deal of deals) {
    const bucketId = bucketForDealId(deal.id);
    let bucket = changedBuckets.get(bucketId);
    if (!bucket) {
      bucket = new Map(buckets.get(bucketId));
      changedBuckets.set(bucketId, bucket);
    }
    bucket.set(deal.id, Object.freeze({ ...deal }));
  }
  for (const [bucketId, bucket] of changedBuckets) {
    nextBuckets.set(bucketId, bucket);
  }
  return nextBuckets;
}

function emptyBulkCounts(): BulkCounts {
  return {
    pending: 0,
    processing: 0,
    succeeded: 0,
    failed: 0,
    conflict: 0,
    skipped: 0,
    invalid: 0,
    not_processed: 0,
    uncertain: 0,
  };
}

function moveBulkCount(
  counts: BulkCounts,
  from: BulkRecordStatus,
  to: BulkRecordStatus,
): BulkCounts {
  if (from === to) return counts;
  return {
    ...counts,
    [from]: counts[from] - 1,
    [to]: counts[to] + 1,
  };
}

function isBulkOperationSettled(phase: BulkOperation['phase']): boolean {
  return phase === 'complete' || phase === 'stopped';
}

function isBulkOperationActive(
  phase: BulkOperation['phase'],
): phase is RunningBulkPhase {
  return (
    phase === 'moving' ||
    phase === 'retrying' ||
    phase === 'resolving' ||
    phase === 'undoing' ||
    phase === 'retrying_undo'
  );
}

export function getBulkRecord(
  operation: BulkOperation,
  dealId: string,
): BulkRecord | undefined {
  const position = operation.recordPositions.get(dealId);
  return position
    ? operation.batches.get(position.batchIndex)?.[position.recordIndex]
    : undefined;
}

function describeFailure(
  result: Extract<
    StageUpdateResult,
    { type: 'network_failure' | 'invalid_request' }
  >,
): string {
  if (result.type === 'invalid_request') {
    return `The save request was rejected (${result.reason.replaceAll('_', ' ')}).`;
  }
  switch (result.reason) {
    case 'offline':
    case 'offline_during_request':
      return 'You are offline. Restore connectivity, then retry this save.';
    case 'simulated_failure':
      return 'The simulator failed this save. Retry to try again.';
    case 'random_failure':
      return 'The simulated network did not save this change. Retry to try again.';
    case 'storage_failure':
      return 'Persistent storage failed, so this save was not confirmed. Retry after storage is available.';
  }
}

export function createPipelineStore(
  api: PipelineApi = fakePipelineApi,
  options: PipelineStoreOptions = {},
): PipelineStore {
  const initial = createBuckets(api.getDeals());
  const idFactory = options.createOperationId ?? createOperationId;
  const now = options.now ?? Date.now;
  const undoLimit = options.undoLimit ?? DEFAULT_UNDO_LIMIT;
  if (!Number.isInteger(undoLimit) || undoLimit < 1) {
    throw new RangeError('Undo history capacity must be positive.');
  }

  const store = createStore<PipelineStoreState>()((set, get) => {
    let bulkQueueRunning = false;
    const bulkStopRequested = new Set<string>();
    let connected = false;
    let everConnected = false;
    let networkOffline = api.getSimulatorControls().network.offline;
    let reconciliationSequence = 0;
    let unsubscribeChanges: (() => void) | undefined;
    let unsubscribeControls: (() => void) | undefined;
    let eventFlushTimer: ReturnType<typeof setTimeout> | undefined;
    const queuedEvents = new Map<string, DealChangedEvent>();
    const queuedOperationEvents = new Map<string, DealChangedEvent>();

    function mergeAuthoritativeSnapshots(
      deals: readonly Deal[],
      teammateUpdates: boolean,
    ): number {
      const current = get();
      const changedDeals: Deal[] = [];
      const teammateChanges = new Map(current.teammateChanges);
      for (const deal of deals) {
        const existing = getCommittedDeal(current, deal.id);
        if (!existing || deal.version <= existing.version) continue;
        changedDeals.push(deal);
        if (teammateUpdates && deal.updatedBy !== CURRENT_USER_ID) {
          const previous = teammateChanges.get(deal.id)?.previous ?? existing;
          teammateChanges.set(deal.id, { previous, latest: deal });
        }
      }
      if (changedDeals.length === 0) return 0;
      const committedBuckets = updateCommittedBucketsBatch(
        current.committedBuckets,
        changedDeals,
      );
      set({
        committedBuckets,
        committedRevision: current.committedRevision + 1,
        teammateChanges,
      });
      return changedDeals.length;
    }

    function flushQueuedEvents(): void {
      eventFlushTimer = undefined;
      if (
        !connected ||
        networkOffline ||
        (queuedEvents.size === 0 && queuedOperationEvents.size === 0)
      ) {
        queuedEvents.clear();
        queuedOperationEvents.clear();
        return;
      }
      const operationEvents = [...queuedOperationEvents.values()];
      const eventsByDealId = new Map(queuedEvents);
      queuedEvents.clear();
      queuedOperationEvents.clear();
      for (const event of operationEvents) {
        const latest = eventsByDealId.get(event.dealId);
        if (!latest || event.version > latest.version) {
          eventsByDealId.set(event.dealId, event);
        }
      }
      const current = get();
      const changedDeals: Deal[] = [];
      const teammateChanges = new Map(current.teammateChanges);
      const pendingIntentions = new Map(current.pendingIntentions);
      const mutationStates = new Map(current.mutationStates);
      const operationMetadata = new Map(current.operationMetadata);
      let undoHistory = current.undoHistory;
      let confirmedOperation = false;

      for (const event of operationEvents) {
        if (event.source !== 'local-user' || !event.operationId) continue;
        const operation = operationMetadata.get(event.dealId);
        if (
          operation?.request.operationId !== event.operationId ||
          event.deal.stage !== operation.request.targetStage ||
          event.version <= operation.request.expectedVersion
        ) {
          continue;
        }
        api.acknowledgeOperation(event.operationId);
        if (operation.mode === 'stage') {
          const previousDeal = getCommittedDeal(current, event.dealId);
          if (
            previousDeal &&
            event.version > operation.request.expectedVersion
          ) {
            const undoEntry: UndoEntry = {
              operationId: event.operationId,
              dealId: event.dealId,
              dealName: previousDeal.name,
              previousStage: operation.previousStage,
              committedStage: event.deal.stage,
              expectedVersion: event.version,
            };
            undoHistory = [
              undoEntry,
              ...undoHistory.filter((entry) => entry.dealId !== event.dealId),
            ].slice(0, undoLimit);
          }
        } else if (operation.mode === 'undo' && operation.undoEntryId) {
          undoHistory = undoHistory.filter(
            (entry) => entry.operationId !== operation.undoEntryId,
          );
        } else {
          continue;
        }
        pendingIntentions.delete(event.dealId);
        mutationStates.delete(event.dealId);
        operationMetadata.delete(event.dealId);
        confirmedOperation = true;
      }

      for (const event of eventsByDealId.values()) {
        const existing = getCommittedDeal(current, event.dealId);
        if (!existing || event.version <= existing.version) continue;
        changedDeals.push(event.deal);
        if (event.source === 'teammate') {
          const previous =
            teammateChanges.get(event.dealId)?.previous ?? existing;
          teammateChanges.set(event.dealId, {
            previous,
            latest: event.deal,
          });
        }
      }
      if (changedDeals.length === 0 && !confirmedOperation) return;
      set({
        ...(changedDeals.length > 0
          ? {
              committedBuckets: updateCommittedBucketsBatch(
                current.committedBuckets,
                changedDeals,
              ),
              committedRevision: current.committedRevision + 1,
            }
          : {}),
        teammateChanges,
        pendingIntentions,
        mutationStates,
        operationMetadata,
        undoHistory,
        displayOrderRevision:
          current.displayOrderRevision + (confirmedOperation ? 1 : 0),
        lastSynchronizedAt: now(),
      });
    }

    function enqueueChangeEvent(event: DealChangedEvent): void {
      if (!connected || networkOffline) return;
      const queued = queuedEvents.get(event.dealId);
      if (!queued || event.version > queued.version) {
        queuedEvents.set(event.dealId, event);
      }
      if (event.operationId) {
        const operation = get().operationMetadata.get(event.dealId);
        if (
          operation?.request.operationId === event.operationId &&
          (operation.mode === 'stage' || operation.mode === 'undo')
        ) {
          queuedOperationEvents.set(event.operationId, event);
        }
      }
      if (eventFlushTimer === undefined) {
        eventFlushTimer = setTimeout(flushQueuedEvents, 0);
      }
    }

    async function reconcileFromServer(): Promise<void> {
      if (!connected || networkOffline) return;
      const sequence = ++reconciliationSequence;
      set({ connectionStatus: 'resynchronizing', syncError: null });
      try {
        const snapshot = api.getDeals();
        await Promise.resolve();
        if (
          !connected ||
          networkOffline ||
          sequence !== reconciliationSequence
        ) {
          return;
        }
        mergeAuthoritativeSnapshots(snapshot, true);
        set({
          connectionStatus: 'online',
          lastSynchronizedAt: now(),
          syncError: null,
        });
      } catch (error) {
        if (!connected || sequence !== reconciliationSequence) return;
        const message =
          error instanceof Error
            ? error.message
            : 'Unable to synchronize the latest deal data.';
        console.error('Pipeline resynchronization failed.', error);
        set({
          connectionStatus: 'error',
          syncError: message,
        });
      }
    }

    function handleControlsChanged(): void {
      const isOffline = api.getSimulatorControls().network.offline;
      const wasOffline = networkOffline;
      networkOffline = isOffline;
      if (isOffline) {
        reconciliationSequence += 1;
        set({ connectionStatus: 'offline', syncError: null });
      } else if (wasOffline && connected) {
        void reconcileFromServer();
      }
    }

    function connect(): void {
      if (connected) return;
      connected = true;
      unsubscribeChanges = api.subscribe(enqueueChangeEvent);
      unsubscribeControls = api.subscribeSimulatorControls(
        handleControlsChanged,
      );
      const wasConnected = everConnected;
      everConnected = true;
      networkOffline = api.getSimulatorControls().network.offline;
      if (networkOffline) {
        set({ connectionStatus: 'offline', syncError: null });
      } else if (wasConnected) {
        void reconcileFromServer();
      } else {
        set({
          connectionStatus: 'online',
          lastSynchronizedAt: now(),
          syncError: null,
        });
      }
    }

    function disconnect(): void {
      if (!connected) return;
      connected = false;
      reconciliationSequence += 1;
      unsubscribeChanges?.();
      unsubscribeChanges = undefined;
      unsubscribeControls?.();
      unsubscribeControls = undefined;
      queuedEvents.clear();
      queuedOperationEvents.clear();
      if (eventFlushTimer !== undefined) {
        clearTimeout(eventFlushTimer);
        eventFlushTimer = undefined;
      }
    }

    async function runOperation(
      dealId: string,
      operation: MutationOperation,
    ): Promise<StageUpdateResult | null> {
      const { request } = operation;
      let result: StageUpdateResult;
      try {
        result = await api.updateDealStage(request);
      } catch (error) {
        const current = get();
        if (
          current.operationMetadata.get(dealId)?.request.operationId ===
          request.operationId
        ) {
          const mutationStates = new Map(current.mutationStates);
          mutationStates.set(dealId, {
            status: 'failed',
            operationId: request.operationId,
            reason:
              error instanceof Error
                ? `Unexpected save error: ${error.message}`
                : 'Unexpected save error. Please retry or revert.',
            retryable: true,
          });
          set({ mutationStates });
        }
        return null;
      }

      const current = get();
      if (
        current.operationMetadata.get(dealId)?.request.operationId !==
        request.operationId
      ) {
        return result;
      }

      if (result.type === 'success') {
        const currentDeal = getCommittedDeal(current, dealId);
        const shouldMerge =
          currentDeal !== undefined &&
          result.deal.version > currentDeal.version;
        const committedBuckets = shouldMerge
          ? updateCommittedBuckets(current.committedBuckets, result.deal)
          : current.committedBuckets;
        let undoHistory = current.undoHistory;

        if (
          operation.mode === 'stage' &&
          result.changed &&
          currentDeal &&
          result.deal.version >= currentDeal.version &&
          result.deal.version > request.expectedVersion
        ) {
          const newEntry: UndoEntry = {
            operationId: request.operationId,
            dealId,
            dealName: currentDeal.name,
            previousStage: operation.previousStage,
            committedStage: result.deal.stage,
            expectedVersion: result.deal.version,
          };
          undoHistory = [
            newEntry,
            ...undoHistory.filter((entry) => entry.dealId !== dealId),
          ].slice(0, undoLimit);
        } else if (operation.mode === 'undo' && operation.undoEntryId) {
          undoHistory = undoHistory.filter(
            (entry) => entry.operationId !== operation.undoEntryId,
          );
        }

        const pendingIntentions = new Map(current.pendingIntentions);
        pendingIntentions.delete(dealId);
        const mutationStates = new Map(current.mutationStates);
        mutationStates.delete(dealId);
        const operationMetadata = new Map(current.operationMetadata);
        operationMetadata.delete(dealId);
        set({
          committedBuckets,
          committedRevision: current.committedRevision + (shouldMerge ? 1 : 0),
          displayOrderRevision:
            current.displayOrderRevision +
            (result.changed && operation.mode !== 'bulk' ? 1 : 0),
          pendingIntentions,
          mutationStates,
          operationMetadata,
          undoHistory,
        });
        return result;
      }

      if (result.type === 'uncertain_outcome') {
        const mutationStates = new Map(current.mutationStates);
        mutationStates.set(dealId, {
          status: 'uncertain',
          operationId: request.operationId,
          reason:
            'The server may have saved this change, but its response was not received. Check the same save status to confirm without repeating the change.',
          retryable: result.retryable,
        });
        set({ mutationStates });
        return result;
      }

      if (
        result.type === 'network_failure' ||
        result.type === 'invalid_request'
      ) {
        const mutationStates = new Map(current.mutationStates);
        mutationStates.set(dealId, {
          status: 'failed',
          operationId: request.operationId,
          reason: describeFailure(result),
          retryable: result.type === 'network_failure' && result.retryable,
        });
        set({ mutationStates });
        return result;
      }

      const latest = getCommittedDeal(current, dealId);
      const shouldMerge =
        latest !== undefined && result.latestDeal.version > latest.version;
      const committedBuckets = shouldMerge
        ? updateCommittedBuckets(current.committedBuckets, result.latestDeal)
        : current.committedBuckets;
      const mutationStates = new Map(current.mutationStates);
      mutationStates.set(dealId, {
        status: 'conflict',
        operationId: request.operationId,
        reason:
          'Another teammate changed this deal before your save completed.',
        retryable: false,
      });
      set({
        committedBuckets,
        committedRevision: current.committedRevision + (shouldMerge ? 1 : 0),
        mutationStates,
      });
      return result;
    }

    function beginOperation(
      dealId: string,
      operation: MutationOperation,
    ): void {
      const current = get();
      const pendingIntentions = new Map(current.pendingIntentions);
      pendingIntentions.set(dealId, operation.request.targetStage);
      const mutationStates = new Map(current.mutationStates);
      mutationStates.set(dealId, {
        status: 'saving',
        operationId: operation.request.operationId,
        retryable: false,
      });
      const operationMetadata = new Map(current.operationMetadata);
      operationMetadata.set(dealId, operation);
      set({ pendingIntentions, mutationStates, operationMetadata });
    }

    function startOperation(
      dealId: string,
      operation: MutationOperation,
    ): Promise<StageUpdateResult | null> {
      const actionFeedback = new Map(get().actionFeedback);
      actionFeedback.delete(dealId);
      set({ actionFeedback });
      beginOperation(dealId, operation);
      return runOperation(dealId, operation);
    }

    function updateBulkRecords(
      operationId: string,
      items: readonly BulkQueueItem[],
      results: readonly BatchStageUpdateResult[],
    ): void {
      const current = get();
      const operation = current.bulkOperation;
      if (!operation || operation.id !== operationId) return;

      const changedRecords = new Map<number, Map<number, BulkRecord>>();
      const changedDeals: Deal[] = [];
      const pendingIntentions = new Map(current.pendingIntentions);
      const mutationStates = new Map(current.mutationStates);
      const operationMetadata = new Map(current.operationMetadata);
      let counts = operation.counts;
      let undoCounts = operation.undoCounts;
      const failedIds = new Set(operation.failedIds);
      const conflictIds = new Set(operation.conflictIds);
      const succeededIds = new Set(operation.succeededIds);
      const undoIds = new Set(operation.undoIds);

      for (const [index, item] of items.entries()) {
        const position = operation.recordPositions.get(item.dealId);
        const existing = getBulkRecord(operation, item.dealId);
        const result = results[index];
        if (!position || !existing || !result) continue;

        const isUndo = item.mode === 'bulk_undo';
        const previousStatus = isUndo
          ? (existing.undoStatus ?? 'pending')
          : existing.status;
        let nextStatus: BulkRecordStatus;
        let reason: string | undefined;
        let updatedRecord: BulkRecord = {
          ...existing,
          request: item.request,
          ...(isUndo ? { undoRequest: item.request } : {}),
        };

        if (result.type === 'success') {
          nextStatus = result.changed ? 'succeeded' : 'skipped';
          if (result.changed) {
            const currentDeal = getCommittedDeal(current, item.dealId);
            if (currentDeal && result.deal.version > currentDeal.version) {
              changedDeals.push(result.deal);
            }
            if (!isUndo) {
              updatedRecord = {
                ...updatedRecord,
                committedVersion: result.deal.version,
                undoPreviousStage: item.previousStage ?? existing.previousStage,
              };
            }
          }
          pendingIntentions.delete(item.dealId);
          mutationStates.delete(item.dealId);
          operationMetadata.delete(item.dealId);
        } else if (result.type === 'uncertain_outcome') {
          nextStatus = 'uncertain';
          reason =
            'The batch response was lost. Authoritative status has not been confirmed to this workspace.';
          updatedRecord = {
            ...updatedRecord,
            committedVersion: undefined,
          };
          pendingIntentions.set(item.dealId, item.request.targetStage);
          mutationStates.set(item.dealId, {
            status: 'uncertain',
            operationId: item.request.operationId,
            reason,
            retryable: true,
          });
          operationMetadata.set(item.dealId, {
            request: item.request,
            mode: item.mode,
            previousStage:
              item.previousStage ??
              existing.previousStage ??
              item.request.targetStage,
            undoEntryId: operation.id,
          });
        } else if (result.type === 'conflict') {
          nextStatus = 'conflict';
          reason =
            'Another user changed this deal before the bulk save completed.';
          updatedRecord = {
            ...updatedRecord,
            latestVersion: result.actualVersion,
          };
          const currentDeal = getCommittedDeal(current, item.dealId);
          if (currentDeal && result.latestDeal.version > currentDeal.version) {
            changedDeals.push(result.latestDeal);
          }
          pendingIntentions.set(item.dealId, item.request.targetStage);
          mutationStates.set(item.dealId, {
            status: 'conflict',
            operationId: item.request.operationId,
            reason,
            retryable: false,
          });
          operationMetadata.set(item.dealId, {
            request: item.request,
            mode: item.mode,
            previousStage:
              item.previousStage ??
              existing.previousStage ??
              item.request.targetStage,
            undoEntryId: operation.id,
          });
        } else if (result.type === 'network_failure') {
          nextStatus = 'failed';
          reason = describeFailure(result);
          pendingIntentions.set(item.dealId, item.request.targetStage);
          mutationStates.set(item.dealId, {
            status: 'failed',
            operationId: item.request.operationId,
            reason,
            retryable: result.retryable,
          });
          operationMetadata.set(item.dealId, {
            request: item.request,
            mode: item.mode,
            previousStage:
              item.previousStage ??
              existing.previousStage ??
              item.request.targetStage,
            undoEntryId: operation.id,
          });
        } else {
          nextStatus = 'invalid';
          reason = `The request was rejected (${result.reason.replaceAll('_', ' ')}).`;
          pendingIntentions.delete(item.dealId);
          mutationStates.delete(item.dealId);
          operationMetadata.delete(item.dealId);
        }

        updatedRecord = {
          ...updatedRecord,
          ...(isUndo
            ? { undoStatus: nextStatus }
            : { status: nextStatus, ...(reason ? { reason } : {}) }),
        };
        const batch = changedRecords.get(position.batchIndex) ?? new Map();
        batch.set(position.recordIndex, updatedRecord);
        changedRecords.set(position.batchIndex, batch);

        if (isUndo) {
          undoCounts = moveBulkCount(undoCounts, previousStatus, nextStatus);
          if (nextStatus === 'conflict') conflictIds.add(item.dealId);
          if (previousStatus === 'conflict' && nextStatus !== 'conflict') {
            conflictIds.delete(item.dealId);
          }
          if (nextStatus === 'succeeded' || nextStatus === 'skipped') {
            undoIds.delete(item.dealId);
          }
        } else {
          counts = moveBulkCount(counts, previousStatus, nextStatus);
          if (nextStatus === 'failed') failedIds.add(item.dealId);
          else failedIds.delete(item.dealId);
          if (nextStatus === 'conflict') conflictIds.add(item.dealId);
          else conflictIds.delete(item.dealId);
          if (nextStatus === 'succeeded') succeededIds.add(item.dealId);
          else succeededIds.delete(item.dealId);
        }
      }

      const batches = new Map(operation.batches);
      for (const [batchIndex, updates] of changedRecords) {
        const previousBatch = operation.batches.get(batchIndex);
        if (!previousBatch) continue;
        const nextBatch = [...previousBatch];
        for (const [recordIndex, record] of updates) {
          nextBatch[recordIndex] = record;
        }
        batches.set(batchIndex, nextBatch);
      }
      const committedBuckets =
        changedDeals.length > 0
          ? updateCommittedBucketsBatch(current.committedBuckets, changedDeals)
          : current.committedBuckets;

      set({
        bulkOperation: {
          ...operation,
          batches,
          counts,
          undoCounts,
          failedIds: [...failedIds],
          conflictIds: [...conflictIds],
          succeededIds: [...succeededIds],
          undoIds: [...undoIds],
        },
        committedBuckets,
        committedRevision:
          current.committedRevision + (changedDeals.length > 0 ? 1 : 0),
        pendingIntentions,
        mutationStates,
        operationMetadata,
      });
    }

    function markBulkProcessing(
      operationId: string,
      items: readonly BulkQueueItem[],
    ): void {
      const current = get();
      const operation = current.bulkOperation;
      if (!operation || operation.id !== operationId) return;
      const batches = new Map(operation.batches);
      const changedRecords = new Map<number, Map<number, BulkRecord>>();
      let counts = operation.counts;
      let undoCounts = operation.undoCounts;

      for (const item of items) {
        const position = operation.recordPositions.get(item.dealId);
        const record = getBulkRecord(operation, item.dealId);
        if (!position || !record) continue;
        const isUndo = item.mode === 'bulk_undo';
        const previous = isUndo
          ? (record.undoStatus ?? 'pending')
          : record.status;
        if (previous === 'processing') continue;
        if (isUndo)
          undoCounts = moveBulkCount(undoCounts, previous, 'processing');
        else counts = moveBulkCount(counts, previous, 'processing');
        const batch = changedRecords.get(position.batchIndex) ?? new Map();
        batch.set(position.recordIndex, {
          ...record,
          request: item.request,
          ...(isUndo
            ? { undoStatus: 'processing', undoRequest: item.request }
            : { status: 'processing' }),
        });
        changedRecords.set(position.batchIndex, batch);
      }

      for (const [batchIndex, updates] of changedRecords) {
        const nextBatch = [...(operation.batches.get(batchIndex) ?? [])];
        for (const [recordIndex, record] of updates) {
          nextBatch[recordIndex] = record;
        }
        batches.set(batchIndex, nextBatch);
      }
      set({
        bulkOperation: { ...operation, batches, counts, undoCounts },
      });
    }

    function markBulkNotProcessed(
      operationId: string,
      items: readonly BulkQueueItem[],
    ): void {
      const current = get();
      const operation = current.bulkOperation;
      if (!operation || operation.id !== operationId) return;
      const changedRecords = new Map<number, Map<number, BulkRecord>>();
      const pendingIntentions = new Map(current.pendingIntentions);
      const mutationStates = new Map(current.mutationStates);
      const operationMetadata = new Map(current.operationMetadata);
      let counts = operation.counts;
      let undoCounts = operation.undoCounts;

      for (const item of items) {
        const position = operation.recordPositions.get(item.dealId);
        const record = getBulkRecord(operation, item.dealId);
        if (!position || !record) continue;
        const isUndo = item.mode === 'bulk_undo';
        const status = isUndo
          ? (record.undoStatus ?? 'pending')
          : record.status;
        if (status !== 'pending') continue;
        const updatedRecord: BulkRecord = {
          ...record,
          reason: 'Not started because the bulk operation was stopped.',
          ...(isUndo
            ? { undoStatus: 'not_processed' }
            : { status: 'not_processed' }),
        };
        const batch = changedRecords.get(position.batchIndex) ?? new Map();
        batch.set(position.recordIndex, updatedRecord);
        changedRecords.set(position.batchIndex, batch);
        if (isUndo) {
          undoCounts = moveBulkCount(undoCounts, status, 'not_processed');
        } else {
          counts = moveBulkCount(counts, status, 'not_processed');
        }
        pendingIntentions.delete(item.dealId);
        mutationStates.delete(item.dealId);
        operationMetadata.delete(item.dealId);
      }

      const batches = new Map(operation.batches);
      for (const [batchIndex, updates] of changedRecords) {
        const nextBatch = [...(operation.batches.get(batchIndex) ?? [])];
        for (const [recordIndex, record] of updates) {
          nextBatch[recordIndex] = record;
        }
        batches.set(batchIndex, nextBatch);
      }
      set({
        bulkOperation: { ...operation, batches, counts, undoCounts },
        pendingIntentions,
        mutationStates,
        operationMetadata,
      });
    }

    async function runBulkQueue(
      operationId: string,
      items: readonly BulkQueueItem[],
      phase: BulkOperation['phase'],
    ): Promise<void> {
      if (bulkQueueRunning) return;
      if (items.length === 0) {
        const operation = get().bulkOperation;
        if (operation?.id === operationId) {
          set({
            bulkOperation: { ...operation, phase: 'complete' },
            bulkLockedIds: new Set(),
          });
        }
        return;
      }

      const lockIds = new Set(get().bulkLockedIds);
      items.forEach((item) => lockIds.add(item.dealId));
      const existing = get().bulkOperation;
      if (!existing || existing.id !== operationId) return;
      bulkQueueRunning = true;
      bulkStopRequested.delete(operationId);
      set({
        bulkOperation: { ...existing, phase, stoppingFrom: undefined },
        bulkLockedIds: lockIds,
      });

      try {
        const batches: BulkQueueItem[][] = [];
        for (let index = 0; index < items.length; index += BULK_BATCH_SIZE) {
          batches.push(items.slice(index, index + BULK_BATCH_SIZE));
        }
        let nextBatch = 0;
        const processNext = async (): Promise<void> => {
          while (nextBatch < batches.length) {
            if (bulkStopRequested.has(operationId)) return;
            const batchIndex = nextBatch;
            nextBatch += 1;
            const batch = batches[batchIndex];
            const operationState = get().bulkOperation;
            if (!operationState || operationState.id !== operationId) return;
            const processing = batch;
            markBulkProcessing(operationId, processing);
            const pendingIntentions = new Map(get().pendingIntentions);
            const mutationStates = new Map(get().mutationStates);
            const operationMetadata = new Map(get().operationMetadata);
            for (const item of processing) {
              pendingIntentions.set(item.dealId, item.request.targetStage);
              mutationStates.set(item.dealId, {
                status: 'saving',
                operationId: item.request.operationId,
                retryable: false,
              });
              operationMetadata.set(item.dealId, {
                request: item.request,
                mode: item.mode,
                previousStage: item.previousStage ?? item.request.targetStage,
                undoEntryId: operationId,
              });
            }
            set({ pendingIntentions, mutationStates, operationMetadata });

            let results: BatchStageUpdateResult[];
            try {
              results = await api.updateDealStages(
                processing.map((item) => item.request),
              );
            } catch (error) {
              const reason =
                error instanceof Error
                  ? error.message
                  : 'Unexpected batch error.';
              results = processing.map((item) => ({
                type: 'network_failure' as const,
                operationId: item.request.operationId,
                dealId: item.dealId,
                reason: 'simulated_failure',
                retryable: true as const,
              }));
              console.error('Bulk stage-update batch failed.', reason);
            }
            updateBulkRecords(operationId, processing, results);
          }
        };

        await Promise.all(
          Array.from(
            { length: Math.min(BULK_MAX_CONCURRENT_BATCHES, batches.length) },
            () => processNext(),
          ),
        );

        const finalState = get();
        const finalOperation = finalState.bulkOperation;
        if (!finalOperation || finalOperation.id !== operationId) return;
        const stopped = bulkStopRequested.has(operationId);
        if (stopped) {
          markBulkNotProcessed(operationId, batches.slice(nextBatch).flat());
        }
        const settledState = get();
        const settledOperation = settledState.bulkOperation;
        if (!settledOperation || settledOperation.id !== operationId) return;
        const remainingLocks = new Set(settledState.bulkLockedIds);
        items.forEach((item) => remainingLocks.delete(item.dealId));
        set({
          bulkOperation: {
            ...settledOperation,
            phase: stopped ? 'stopped' : 'complete',
            stoppingFrom: undefined,
          },
          bulkLockedIds: remainingLocks,
          displayOrderRevision: settledState.displayOrderRevision + 1,
        });
      } finally {
        bulkQueueRunning = false;
        bulkStopRequested.delete(operationId);
      }
    }

    function makeBulkQueueItems(
      operation: BulkOperation,
      ids: readonly string[],
      mode: 'bulk' | 'bulk_undo',
    ): BulkQueueItem[] {
      return ids.flatMap((dealId) => {
        const record = getBulkRecord(operation, dealId);
        if (!record) return [];
        const request =
          mode === 'bulk_undo' ? record.undoRequest : record.request;
        if (!request) return [];
        return [
          {
            dealId,
            request,
            previousStage:
              mode === 'bulk_undo'
                ? (record.undoPreviousStage ?? record.previousStage)
                : record.previousStage,
            mode,
          },
        ];
      });
    }

    return {
      committedBuckets: initial.buckets,
      dealIds: initial.dealIds,
      committedRevision: 0,
      displayOrderRevision: 0,
      connectionStatus: networkOffline ? 'offline' : 'online',
      lastSynchronizedAt: null,
      teammateChanges: new Map(),
      syncError: null,
      pendingIntentions: new Map(),
      mutationStates: new Map(),
      operationMetadata: new Map(),
      undoHistory: [],
      bulkOperation: null,
      bulkLockedIds: new Set(),
      actionFeedback: new Map(),
      connect,
      disconnect,
      reinitializeFromApi: () => {
        const reinitialized = createBuckets(api.getDeals());
        set({
          committedBuckets: reinitialized.buckets,
          dealIds: reinitialized.dealIds,
          committedRevision: get().committedRevision + 1,
          displayOrderRevision: get().displayOrderRevision + 1,
          pendingIntentions: new Map(),
          mutationStates: new Map(),
          operationMetadata: new Map(),
          undoHistory: [],
          bulkOperation: null,
          bulkLockedIds: new Set(),
        });
      },
      clearActionFeedback: (dealId) => {
        if (!get().actionFeedback.has(dealId)) return;
        const actionFeedback = new Map(get().actionFeedback);
        actionFeedback.delete(dealId);
        set({ actionFeedback });
      },
      restoreRecoveryState: (state) => {
        const pendingIntentions = new Map<string, DealStage>(
          Object.entries(state.pendingIntentions).map(([dealId, stage]) => [
            dealId,
            stage as DealStage,
          ]),
        );
        const mutationStates = new Map(
          Object.entries(state.mutationStates) as [string, DealMutationState][],
        );
        const operationMetadata = new Map(
          Object.entries(state.operationMetadata) as [
            string,
            MutationOperation,
          ][],
        );
        const undoHistory = state.undoHistory as readonly UndoEntry[];
        const serializedBulk = state.bulkOperation as
          | (Omit<BulkOperation, 'batches' | 'recordPositions'> & {
              batches: readonly (readonly [number, readonly BulkRecord[]])[];
              recordPositions: readonly (readonly [
                string,
                { batchIndex: number; recordIndex: number },
              ])[];
            })
          | null;
        const bulkOperationBase = serializedBulk
          ? {
              ...serializedBulk,
              batches: new Map(serializedBulk.batches),
              recordPositions: new Map(serializedBulk.recordPositions),
            }
          : null;
        let bulkOperation = bulkOperationBase;
        if (bulkOperation) {
          let interrupted = false;
          const reconciledBatches = new Map<number, readonly BulkRecord[]>();
          for (const [batchIndex, sourceBatch] of bulkOperation.batches) {
            const batch = sourceBatch.map((record) => {
              let reconciled = { ...record };
              if (
                record.status === 'pending' ||
                record.status === 'processing'
              ) {
                interrupted = true;
                const request = record.request;
                const authoritative = request
                  ? api.getDeal(request.dealId)
                  : undefined;
                if (
                  request &&
                  authoritative &&
                  authoritative.version > request.expectedVersion &&
                  authoritative.stage === request.targetStage
                ) {
                  reconciled = {
                    ...reconciled,
                    status: 'succeeded',
                    committedVersion: authoritative.version,
                    undoPreviousStage:
                      record.previousStage ?? record.undoPreviousStage,
                  };
                } else if (
                  request &&
                  authoritative &&
                  authoritative.version > request.expectedVersion
                ) {
                  reconciled = {
                    ...reconciled,
                    status: 'conflict',
                    latestVersion: authoritative.version,
                    reason:
                      'An interrupted request encountered a newer authoritative version.',
                  };
                } else {
                  reconciled = {
                    ...reconciled,
                    status: 'not_processed',
                    reason: 'Not reprocessed after page reload.',
                  };
                }
              }
              if (
                record.undoStatus === 'pending' ||
                record.undoStatus === 'processing'
              ) {
                interrupted = true;
                const undoRequest = record.undoRequest;
                const authoritative = undoRequest
                  ? api.getDeal(undoRequest.dealId)
                  : undefined;
                if (
                  undoRequest &&
                  record.committedVersion !== undefined &&
                  authoritative &&
                  authoritative.version > record.committedVersion &&
                  authoritative.stage === undoRequest.targetStage
                ) {
                  reconciled = {
                    ...reconciled,
                    undoStatus: 'succeeded',
                    reason: undefined,
                  };
                } else if (
                  undoRequest &&
                  record.committedVersion !== undefined &&
                  authoritative &&
                  authoritative.version > record.committedVersion
                ) {
                  reconciled = {
                    ...reconciled,
                    undoStatus: 'conflict',
                    latestVersion: authoritative.version,
                    reason:
                      'A teammate change superseded the interrupted Undo.',
                  };
                } else {
                  reconciled = {
                    ...reconciled,
                    undoStatus: 'not_processed',
                    reason: 'Undo not reprocessed after page reload.',
                  };
                }
              }
              return reconciled;
            });
            reconciledBatches.set(batchIndex, batch);
          }
          const counts = emptyBulkCounts();
          const undoCounts = emptyBulkCounts();
          const succeededIds: string[] = [];
          const failedIds: string[] = [];
          const conflictIds: string[] = [];
          const undoIds: string[] = [];
          for (const batch of reconciledBatches.values()) {
            for (const record of batch) {
              counts[record.status] += 1;
              if (record.status === 'succeeded')
                succeededIds.push(record.dealId);
              if (record.status === 'failed') failedIds.push(record.dealId);
              if (record.status === 'conflict') conflictIds.push(record.dealId);
              if (record.undoStatus) {
                undoCounts[record.undoStatus] += 1;
                if (
                  record.undoStatus === 'failed' ||
                  record.undoStatus === 'conflict'
                ) {
                  conflictIds.push(record.dealId);
                }
                if (
                  record.undoStatus === 'pending' ||
                  record.undoStatus === 'processing' ||
                  record.undoStatus === 'not_processed'
                ) {
                  undoIds.push(record.dealId);
                }
              }
            }
          }
          bulkOperation = {
            ...bulkOperation,
            phase: 'stopped',
            stoppingFrom: undefined,
            interrupted,
            undoInProgress: false,
            batches: reconciledBatches,
            counts,
            undoCounts,
            succeededIds: [...new Set(succeededIds)],
            failedIds: [...new Set(failedIds)],
            conflictIds: [...new Set(conflictIds)],
            undoIds: [...new Set(undoIds)],
          };
        }
        set({
          pendingIntentions,
          mutationStates,
          operationMetadata,
          undoHistory,
          bulkOperation,
          bulkLockedIds: new Set(),
          actionFeedback: new Map(),
        });
      },
      resynchronize: reconcileFromServer,
      clearTeammateChanges: () => {
        if (get().teammateChanges.size > 0) {
          set({ teammateChanges: new Map() });
        }
      },

      saveStage: (dealId, targetStage, expectedVersion) => {
        const current = get();
        const deal = getCommittedDeal(current, dealId);
        if (current.bulkLockedIds.has(dealId)) {
          const actionFeedback = new Map(current.actionFeedback);
          actionFeedback.set(
            dealId,
            'This deal is currently reserved by a bulk operation.',
          );
          set({ actionFeedback });
          return Promise.resolve(null);
        }
        if (current.mutationStates.has(dealId)) {
          const actionFeedback = new Map(current.actionFeedback);
          actionFeedback.set(
            dealId,
            'Another save or recovery action is already in progress.',
          );
          set({ actionFeedback });
          return Promise.resolve(null);
        }
        if (!deal || deal.stage === targetStage) {
          return Promise.resolve(null);
        }
        const operation: MutationOperation = {
          request: {
            operationId: idFactory(),
            dealId,
            targetStage,
            expectedVersion: expectedVersion ?? deal.version,
            actorId: CURRENT_USER_ID,
          },
          mode: 'stage',
          previousStage: deal.stage,
        };
        return startOperation(dealId, operation);
      },

      retry: (dealId) => {
        const current = get();
        const status = current.mutationStates.get(dealId);
        const operation = current.operationMetadata.get(dealId);
        const feedback = new Map(current.actionFeedback);
        if (current.bulkLockedIds.has(dealId)) {
          feedback.set(
            dealId,
            'This deal is currently reserved by a bulk operation.',
          );
          set({ actionFeedback: feedback });
          return Promise.resolve(null);
        }
        if (status?.status === 'saving') {
          feedback.set(dealId, 'Another save is already in progress.');
          set({ actionFeedback: feedback });
          return Promise.resolve(null);
        }
        if (api.getSimulatorControls().network.offline) {
          feedback.set(dealId, 'Reconnect before retrying this save.');
          set({ actionFeedback: feedback });
          return Promise.resolve(null);
        }
        if (
          (status?.status !== 'failed' && status?.status !== 'uncertain') ||
          !status.retryable ||
          !operation
        ) {
          feedback.set(
            dealId,
            'There is no eligible failed or uncertain save to retry.',
          );
          set({ actionFeedback: feedback });
          return Promise.resolve(null);
        }
        if (operation.mode === 'bulk' || operation.mode === 'bulk_undo') {
          return get()
            .retryBulkDeal(dealId)
            .then(() => null);
        }
        return startOperation(dealId, operation);
      },

      revert: (dealId) => {
        const current = get();
        if (current.mutationStates.get(dealId)?.status === 'uncertain') return;
        const operation = current.operationMetadata.get(dealId);
        if (operation?.mode === 'bulk' || operation?.mode === 'bulk_undo') {
          get().skipBulkDeal(dealId);
          return;
        }
        if (!current.pendingIntentions.has(dealId)) return;
        const pendingIntentions = new Map(current.pendingIntentions);
        pendingIntentions.delete(dealId);
        const mutationStates = new Map(current.mutationStates);
        mutationStates.delete(dealId);
        const operationMetadata = new Map(current.operationMetadata);
        operationMetadata.delete(dealId);
        set({ pendingIntentions, mutationStates, operationMetadata });
      },

      keepLatest: (dealId) => {
        const current = get();
        if (current.mutationStates.get(dealId)?.status !== 'conflict') return;
        const operation = current.operationMetadata.get(dealId);
        if (operation?.mode === 'bulk' || operation?.mode === 'bulk_undo') {
          void get().resolveBulkConflict(dealId, 'keep_latest');
          return;
        }
        const pendingIntentions = new Map(current.pendingIntentions);
        pendingIntentions.delete(dealId);
        const mutationStates = new Map(current.mutationStates);
        mutationStates.delete(dealId);
        const operationMetadata = new Map(current.operationMetadata);
        operationMetadata.delete(dealId);
        const undoHistory =
          operation?.mode === 'undo' && operation.undoEntryId
            ? current.undoHistory.filter(
                (entry) => entry.operationId !== operation.undoEntryId,
              )
            : current.undoHistory;
        set({
          pendingIntentions,
          mutationStates,
          operationMetadata,
          undoHistory,
        });
      },

      applyMyChange: (dealId) => {
        const current = get();
        const existingOperation = current.operationMetadata.get(dealId);
        if (
          existingOperation?.mode === 'bulk' ||
          existingOperation?.mode === 'bulk_undo'
        ) {
          return get()
            .resolveBulkConflict(dealId, 'apply_intended')
            .then(() => null);
        }
        const latest = getCommittedDeal(current, dealId);
        const targetStage = current.pendingIntentions.get(dealId);
        if (
          current.mutationStates.get(dealId)?.status !== 'conflict' ||
          !existingOperation ||
          !latest ||
          targetStage === undefined
        ) {
          return Promise.resolve(null);
        }
        if (latest.stage === targetStage) {
          get().keepLatest(dealId);
          return Promise.resolve(null);
        }
        const operation: MutationOperation = {
          ...existingOperation,
          request: {
            operationId: idFactory(),
            dealId,
            targetStage,
            expectedVersion: latest.version,
            actorId: CURRENT_USER_ID,
          },
          previousStage:
            existingOperation.mode === 'stage'
              ? latest.stage
              : existingOperation.previousStage,
        };
        return startOperation(dealId, operation);
      },

      undo: (operationId) => {
        const current = get();
        const entry = current.undoHistory.find(
          (item) => item.operationId === operationId,
        );
        const deal = entry && getCommittedDeal(current, entry.dealId);
        if (
          !entry ||
          !deal ||
          current.mutationStates.has(entry.dealId) ||
          current.bulkLockedIds.has(entry.dealId)
        ) {
          return Promise.resolve(null);
        }
        const operation: MutationOperation = {
          request: {
            operationId: idFactory(),
            dealId: entry.dealId,
            targetStage: entry.previousStage,
            expectedVersion: entry.expectedVersion,
            actorId: CURRENT_USER_ID,
          },
          mode: 'undo',
          previousStage: entry.committedStage,
          undoEntryId: entry.operationId,
        };
        return startOperation(entry.dealId, operation);
      },

      startBulk: async (dealIds, targetStage) => {
        const current = get();
        if (
          current.bulkOperation ||
          dealIds.length === 0 ||
          dealIds.length > MAX_BULK_RECORDS
        ) {
          return;
        }

        const bulkId = idFactory();
        const actorId = CURRENT_USER_ID;
        const records: BulkRecord[] = [];
        const recordPositions = new Map<
          string,
          { batchIndex: number; recordIndex: number }
        >();
        const counts = emptyBulkCounts();
        const queueItems: BulkQueueItem[] = [];

        for (const [index, dealId] of [...new Set(dealIds)].entries()) {
          const deal = getCommittedDeal(current, dealId);
          let record: BulkRecord;
          if (!deal) {
            record = {
              dealId,
              dealName: dealId,
              status: 'invalid',
              reason: 'This deal is no longer available.',
            };
          } else {
            const request: StageUpdateRequest = Object.freeze({
              operationId: `${bulkId}:record:${index}`,
              dealId,
              targetStage,
              expectedVersion: deal.version,
              actorId,
            });
            if (current.mutationStates.has(dealId)) {
              record = {
                dealId,
                dealName: deal.name,
                status: 'skipped',
                previousStage: deal.stage,
                reason: 'An unresolved single-deal save already exists.',
              };
            } else if (deal.stage === targetStage) {
              record = {
                dealId,
                dealName: deal.name,
                status: 'skipped',
                previousStage: deal.stage,
                reason: 'Already in the destination stage.',
              };
            } else {
              record = {
                dealId,
                dealName: deal.name,
                status: 'pending',
                request,
                snapshotRequest: request,
                previousStage: deal.stage,
              };
              queueItems.push({
                dealId,
                request,
                previousStage: deal.stage,
                mode: 'bulk',
              });
            }
          }
          counts[record.status] += 1;
          records.push(Object.freeze(record));
        }

        const batches = new Map<number, readonly BulkRecord[]>();
        for (let index = 0; index < records.length; index += BULK_BATCH_SIZE) {
          const batchIndex = Math.floor(index / BULK_BATCH_SIZE);
          const batch = records.slice(index, index + BULK_BATCH_SIZE);
          batches.set(batchIndex, batch);
          batch.forEach((record, recordIndex) => {
            recordPositions.set(record.dealId, { batchIndex, recordIndex });
          });
        }
        const bulkOperation: BulkOperation = {
          id: bulkId,
          targetStage,
          actorId,
          total: records.length,
          phase: 'moving',
          batches,
          recordPositions,
          counts,
          failedIds: [],
          conflictIds: [],
          succeededIds: [],
          undoCounts: emptyBulkCounts(),
          undoIds: [],
          undoInProgress: false,
        };
        set({
          bulkOperation,
          bulkLockedIds: new Set(queueItems.map((item) => item.dealId)),
        });
        await runBulkQueue(bulkId, queueItems, 'moving');
      },

      retryBulkFailures: async () => {
        const operation = get().bulkOperation;
        if (!operation || !isBulkOperationSettled(operation.phase)) return;
        const items = makeBulkQueueItems(
          operation,
          operation.failedIds,
          'bulk',
        ).filter(
          (item) => get().mutationStates.get(item.dealId)?.status === 'failed',
        );
        await runBulkQueue(operation.id, items, 'retrying');
      },

      retryBulkUncertain: async () => {
        const operation = get().bulkOperation;
        if (!operation || !isBulkOperationSettled(operation.phase)) return;
        const items: BulkQueueItem[] = [];
        for (const sourceBatch of operation.batches.values()) {
          for (const record of sourceBatch) {
            if (
              record.status === 'uncertain' &&
              record.request &&
              get().mutationStates.get(record.dealId)?.status === 'uncertain'
            ) {
              items.push({
                dealId: record.dealId,
                request: record.request,
                previousStage: record.previousStage,
                mode: 'bulk',
              });
            }
          }
        }
        await runBulkQueue(operation.id, items, 'retrying');
      },

      retryBulkDeal: async (dealId) => {
        const current = get();
        const operation = current.bulkOperation;
        const mutation = current.mutationStates.get(dealId);
        const metadata = current.operationMetadata.get(dealId);
        if (
          !operation ||
          !isBulkOperationSettled(operation.phase) ||
          (mutation?.status !== 'failed' && mutation?.status !== 'uncertain') ||
          !mutation.retryable ||
          !metadata ||
          (metadata.mode !== 'bulk' && metadata.mode !== 'bulk_undo')
        ) {
          return;
        }
        const mode = metadata.mode;
        const item: BulkQueueItem = {
          dealId,
          request: metadata.request,
          previousStage: metadata.previousStage,
          mode,
        };
        await runBulkQueue(
          operation.id,
          [item],
          mode === 'bulk' ? 'retrying' : 'retrying_undo',
        );
      },

      resolveBulkConflict: async (dealId, disposition) => {
        const current = get();
        const operation = current.bulkOperation;
        const record = operation && getBulkRecord(operation, dealId);
        const mutation = current.mutationStates.get(dealId);
        const metadata = current.operationMetadata.get(dealId);
        const latest = getCommittedDeal(current, dealId);
        if (
          !operation ||
          !record ||
          !isBulkOperationSettled(operation.phase) ||
          mutation?.status !== 'conflict' ||
          !metadata ||
          (metadata.mode !== 'bulk' && metadata.mode !== 'bulk_undo')
        ) {
          return;
        }
        const isUndo = metadata.mode === 'bulk_undo';
        if (disposition === 'keep_latest' || !latest) {
          const batches = new Map(operation.batches);
          const position = operation.recordPositions.get(dealId);
          if (!position) return;
          const nextBatch = [
            ...(operation.batches.get(position.batchIndex) ?? []),
          ];
          const previousStatus = isUndo
            ? (record.undoStatus ?? 'conflict')
            : record.status;
          const nextRecord = {
            ...record,
            reason: 'Kept the latest saved stage.',
            ...(isUndo
              ? { undoStatus: 'skipped' as const }
              : { status: 'skipped' as const }),
          };
          nextBatch[position.recordIndex] = nextRecord;
          batches.set(position.batchIndex, nextBatch);
          const conflictIds = operation.conflictIds.filter(
            (id) => id !== dealId,
          );
          const pendingIntentions = new Map(current.pendingIntentions);
          pendingIntentions.delete(dealId);
          const mutationStates = new Map(current.mutationStates);
          mutationStates.delete(dealId);
          const operationMetadata = new Map(current.operationMetadata);
          operationMetadata.delete(dealId);
          set({
            bulkOperation: {
              ...operation,
              batches,
              counts: isUndo
                ? operation.counts
                : moveBulkCount(operation.counts, previousStatus, 'skipped'),
              undoCounts: isUndo
                ? moveBulkCount(operation.undoCounts, previousStatus, 'skipped')
                : operation.undoCounts,
              conflictIds,
              undoIds: isUndo
                ? operation.undoIds.filter((id) => id !== dealId)
                : operation.undoIds,
            },
            pendingIntentions,
            mutationStates,
            operationMetadata,
          });
          return;
        }

        const intendedStage =
          current.pendingIntentions.get(dealId) ?? metadata.request.targetStage;
        if (latest.stage === intendedStage) {
          await get().resolveBulkConflict(dealId, 'keep_latest');
          return;
        }
        const request: StageUpdateRequest = Object.freeze({
          operationId: idFactory(),
          dealId,
          targetStage: intendedStage,
          expectedVersion: latest.version,
          actorId: operation.actorId,
        });
        const item: BulkQueueItem = {
          dealId,
          request,
          previousStage: isUndo
            ? (record.undoPreviousStage ?? record.previousStage)
            : latest.stage,
          mode: isUndo ? 'bulk_undo' : 'bulk',
        };
        await runBulkQueue(
          operation.id,
          [item],
          isUndo ? 'undoing' : 'resolving',
        );
      },

      undoBulk: async () => {
        const current = get();
        const operation = current.bulkOperation;
        if (
          !operation ||
          !isBulkOperationSettled(operation.phase) ||
          operation.succeededIds.length === 0 ||
          operation.undoInProgress
        ) {
          return;
        }
        const nextBatches = new Map(operation.batches);
        const undoItems: BulkQueueItem[] = [];
        const undoIds: string[] = [];
        for (const dealId of operation.succeededIds) {
          const record = getBulkRecord(operation, dealId);
          const position = operation.recordPositions.get(dealId);
          const deal = getCommittedDeal(current, dealId);
          if (
            !record ||
            !position ||
            !deal ||
            record.committedVersion === undefined ||
            !record.undoPreviousStage ||
            record.undoStatus !== undefined ||
            current.mutationStates.has(dealId)
          ) {
            continue;
          }
          const undoRequest: StageUpdateRequest = Object.freeze({
            operationId: idFactory(),
            dealId,
            targetStage: record.undoPreviousStage,
            expectedVersion: record.committedVersion,
            actorId: operation.actorId,
          });
          const batch = [...(nextBatches.get(position.batchIndex) ?? [])];
          batch[position.recordIndex] = {
            ...record,
            undoStatus: 'pending',
            undoRequest,
          };
          nextBatches.set(position.batchIndex, batch);
          undoIds.push(dealId);
          undoItems.push({
            dealId,
            request: undoRequest,
            previousStage: record.undoPreviousStage,
            mode: 'bulk_undo',
          });
        }
        if (undoItems.length === 0) return;
        const undoCounts = emptyBulkCounts();
        undoCounts.pending = undoItems.length;
        set({
          bulkOperation: {
            ...operation,
            batches: nextBatches,
            undoCounts,
            undoIds,
            undoInProgress: true,
          },
        });
        await runBulkQueue(operation.id, undoItems, 'undoing');
        const completed = get().bulkOperation;
        if (completed?.id === operation.id) {
          set({
            bulkOperation: { ...completed, undoInProgress: false },
          });
        }
      },

      retryBulkUndo: async () => {
        const operation = get().bulkOperation;
        if (!operation || !isBulkOperationSettled(operation.phase)) return;
        const items = operation.undoIds.flatMap((dealId) => {
          const record = getBulkRecord(operation, dealId);
          return record?.undoStatus === 'failed' && record.undoRequest
            ? [
                {
                  dealId,
                  request: record.undoRequest,
                  previousStage: record.undoPreviousStage,
                  mode: 'bulk_undo' as const,
                },
              ]
            : [];
        });
        if (items.length === 0) return;
        set({
          bulkOperation: { ...operation, undoInProgress: true },
        });
        await runBulkQueue(operation.id, items, 'retrying_undo');
        const completed = get().bulkOperation;
        if (completed?.id === operation.id) {
          set({
            bulkOperation: { ...completed, undoInProgress: false },
          });
        }
      },

      skipBulkDeal: (dealId) => {
        const current = get();
        const operation = current.bulkOperation;
        const record = operation && getBulkRecord(operation, dealId);
        const mutation = current.mutationStates.get(dealId);
        const metadata = current.operationMetadata.get(dealId);
        const position = operation?.recordPositions.get(dealId);
        if (
          !operation ||
          !isBulkOperationSettled(operation.phase) ||
          !record ||
          !position ||
          mutation?.status !== 'failed' ||
          (metadata?.mode !== 'bulk' && metadata?.mode !== 'bulk_undo')
        ) {
          return;
        }
        const isUndo = metadata.mode === 'bulk_undo';
        const status = isUndo ? (record.undoStatus ?? 'failed') : record.status;
        const batches = new Map(operation.batches);
        const nextBatch = [
          ...(operation.batches.get(position.batchIndex) ?? []),
        ];
        nextBatch[position.recordIndex] = {
          ...record,
          reason: 'Skipped by the user.',
          ...(isUndo ? { undoStatus: 'skipped' } : { status: 'skipped' }),
        };
        batches.set(position.batchIndex, nextBatch);
        const pendingIntentions = new Map(current.pendingIntentions);
        pendingIntentions.delete(dealId);
        const mutationStates = new Map(current.mutationStates);
        mutationStates.delete(dealId);
        const operationMetadata = new Map(current.operationMetadata);
        operationMetadata.delete(dealId);
        set({
          bulkOperation: {
            ...operation,
            batches,
            counts: isUndo
              ? operation.counts
              : moveBulkCount(operation.counts, status, 'skipped'),
            undoCounts: isUndo
              ? moveBulkCount(operation.undoCounts, status, 'skipped')
              : operation.undoCounts,
            failedIds: isUndo
              ? operation.failedIds
              : operation.failedIds.filter((id) => id !== dealId),
            undoIds: isUndo
              ? operation.undoIds.filter((id) => id !== dealId)
              : operation.undoIds,
          },
          pendingIntentions,
          mutationStates,
          operationMetadata,
        });
      },

      dismissBulk: () => {
        const operation = get().bulkOperation;
        if (
          !operation ||
          !isBulkOperationSettled(operation.phase) ||
          operation.counts.failed > 0 ||
          operation.counts.conflict > 0 ||
          operation.undoCounts.failed > 0 ||
          operation.undoCounts.conflict > 0 ||
          operation.undoInProgress
        ) {
          return;
        }
        set({ bulkOperation: null, bulkLockedIds: new Set() });
      },

      stopBulk: () => {
        const operation = get().bulkOperation;
        if (
          !bulkQueueRunning ||
          !operation ||
          !isBulkOperationActive(operation.phase)
        ) {
          return;
        }
        bulkStopRequested.add(operation.id);
        set({
          bulkOperation: {
            ...operation,
            phase: 'stopping',
            stoppingFrom: operation.phase,
          },
        });
      },

      resumeBulkRemaining: async () => {
        const operation = get().bulkOperation;
        if (
          !operation ||
          !isBulkOperationSettled(operation.phase) ||
          bulkQueueRunning
        ) {
          return;
        }
        const operationId = operation.id;

        const moveItems: BulkQueueItem[] = [];
        const undoItems: BulkQueueItem[] = [];
        for (const sourceBatch of operation.batches.values()) {
          for (const record of sourceBatch) {
            if (record.status === 'not_processed' && record.request) {
              moveItems.push({
                dealId: record.dealId,
                request: record.request,
                previousStage: record.previousStage,
                mode: 'bulk',
              });
            }
            if (record.undoStatus === 'not_processed' && record.undoRequest) {
              undoItems.push({
                dealId: record.dealId,
                request: record.undoRequest,
                previousStage: record.undoPreviousStage ?? record.previousStage,
                mode: 'bulk_undo',
              });
            }
          }
        }

        if (moveItems.length === 0 && undoItems.length === 0) return;

        function prepareItems(items: readonly BulkQueueItem[]): void {
          const currentOperation = get().bulkOperation;
          if (!currentOperation || currentOperation.id !== operationId) return;
          const nextBatches = new Map(currentOperation.batches);
          let counts = currentOperation.counts;
          let undoCounts = currentOperation.undoCounts;
          for (const item of items) {
            const position = currentOperation.recordPositions.get(item.dealId);
            const record = getBulkRecord(currentOperation, item.dealId);
            if (!position || !record) continue;
            const batch = [...(nextBatches.get(position.batchIndex) ?? [])];
            if (item.mode === 'bulk_undo') {
              if (record.undoStatus !== 'not_processed') continue;
              batch[position.recordIndex] = {
                ...record,
                undoStatus: 'pending',
                reason: undefined,
              };
              undoCounts = moveBulkCount(
                undoCounts,
                'not_processed',
                'pending',
              );
            } else {
              if (record.status !== 'not_processed') continue;
              batch[position.recordIndex] = {
                ...record,
                status: 'pending',
                reason: undefined,
              };
              counts = moveBulkCount(counts, 'not_processed', 'pending');
            }
            nextBatches.set(position.batchIndex, batch);
          }
          set({
            bulkOperation: {
              ...currentOperation,
              batches: nextBatches,
              counts,
              undoCounts,
              undoInProgress:
                items[0]?.mode === 'bulk_undo'
                  ? true
                  : currentOperation.undoInProgress,
            },
          });
        }

        if (undoItems.length > 0) {
          prepareItems(undoItems);
          await runBulkQueue(operationId, undoItems, 'undoing');
          const completedUndo = get().bulkOperation;
          if (completedUndo?.id === operationId) {
            set({
              bulkOperation: { ...completedUndo, undoInProgress: false },
            });
            if (completedUndo.phase === 'stopped') return;
          }
        }
        if (moveItems.length > 0) {
          prepareItems(moveItems);
          await runBulkQueue(operationId, moveItems, 'moving');
        }
      },
    };
  });

  return store;
}

export const pipelineStore = createPipelineStore();
