import { createStore, type StoreApi } from 'zustand/vanilla';
import { CURRENT_USER_ID } from '../constants';
import { fakePipelineApi } from '../api/pipelineSimulation';
import type { StageUpdateRequest, StageUpdateResult } from '../api/apiTypes';
import type { Deal, DealStage } from '../types';

const ENTITY_BUCKET_COUNT = 256;
const DEFAULT_UNDO_LIMIT = 20;

export type MutationStatus = 'saving' | 'failed' | 'conflict';
export type MutationMode = 'stage' | 'undo';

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

export interface PipelineStoreState {
  committedBuckets: ReadonlyMap<number, ReadonlyMap<string, Deal>>;
  dealIds: readonly string[];
  committedRevision: number;
  pendingIntentions: ReadonlyMap<string, DealStage>;
  mutationStates: ReadonlyMap<string, DealMutationState>;
  operationMetadata: ReadonlyMap<string, MutationOperation>;
  undoHistory: readonly UndoEntry[];
  saveStage: (
    dealId: string,
    targetStage: DealStage,
  ) => Promise<StageUpdateResult | null>;
  retry: (dealId: string) => Promise<StageUpdateResult | null>;
  revert: (dealId: string) => void;
  keepLatest: (dealId: string) => void;
  applyMyChange: (dealId: string) => Promise<StageUpdateResult | null>;
  undo: (operationId: string) => Promise<StageUpdateResult | null>;
}

export interface PipelineStoreOptions {
  createOperationId?: () => string;
  undoLimit?: number;
}

export type PipelineStore = StoreApi<PipelineStoreState>;

type PipelineApi = Pick<
  typeof fakePipelineApi,
  'getDeals' | 'getDeal' | 'updateDealStage'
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
  }
}

export function createPipelineStore(
  api: PipelineApi = fakePipelineApi,
  options: PipelineStoreOptions = {},
): PipelineStore {
  const initial = createBuckets(api.getDeals());
  const idFactory = options.createOperationId ?? createOperationId;
  const undoLimit = options.undoLimit ?? DEFAULT_UNDO_LIMIT;
  if (!Number.isInteger(undoLimit) || undoLimit < 1) {
    throw new RangeError('Undo history capacity must be positive.');
  }

  const store = createStore<PipelineStoreState>()((set, get) => {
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
          result.deal.version > currentDeal.version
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
          pendingIntentions,
          mutationStates,
          operationMetadata,
          undoHistory,
        });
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
      beginOperation(dealId, operation);
      return runOperation(dealId, operation);
    }

    return {
      committedBuckets: initial.buckets,
      dealIds: initial.dealIds,
      committedRevision: 0,
      pendingIntentions: new Map(),
      mutationStates: new Map(),
      operationMetadata: new Map(),
      undoHistory: [],

      saveStage: (dealId, targetStage) => {
        const current = get();
        const deal = getCommittedDeal(current, dealId);
        if (
          !deal ||
          current.mutationStates.has(dealId) ||
          deal.stage === targetStage
        ) {
          return Promise.resolve(null);
        }
        const operation: MutationOperation = {
          request: {
            operationId: idFactory(),
            dealId,
            targetStage,
            expectedVersion: deal.version,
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
        if (status?.status !== 'failed' || !status.retryable || !operation) {
          return Promise.resolve(null);
        }
        return startOperation(dealId, operation);
      },

      revert: (dealId) => {
        const current = get();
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
        if (!entry || !deal || current.mutationStates.has(entry.dealId)) {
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
    };
  });

  return store;
}

export const pipelineStore = createPipelineStore();
