import { createStore } from 'zustand/vanilla';
import { CURRENT_USER_ID } from '../constants';
import { fakePipelineApi } from '../api/pipelineSimulation';
import type { StageUpdateResult } from '../api/apiTypes';
import {
  createBuckets,
  createOperationId,
  describeFailure,
  getCommittedDeal,
  updateCommittedBuckets,
} from './pipelineStoreEntities';
import { createBulkActions } from './pipelineStoreBulkActions';
import { createBulkQueueCoordinator } from './pipelineStoreBulkQueue';
import { createRecoveryActions } from './pipelineStoreRecovery';
import { createPipelineSynchronization } from './pipelineStoreSynchronization';
import type {
  MutationOperation,
  PipelineApi,
  PipelineStore,
  PipelineStoreOptions,
  PipelineStoreState,
  UndoEntry,
} from './pipelineStoreTypes';

export {
  BULK_BATCH_SIZE,
  BULK_MAX_CONCURRENT_BATCHES,
  LARGE_BULK_CONFIRMATION_THRESHOLD,
} from './pipelineStoreTypes';
export type {
  BulkCounts,
  BulkDisposition,
  BulkOperation,
  BulkRecord,
  BulkRecordStatus,
  DealMutationState,
  MutationMode,
  MutationOperation,
  MutationStatus,
  PipelineStore,
  PipelineStoreOptions,
  PipelineStoreState,
  TeammateDealChange,
  UndoEntry,
} from './pipelineStoreTypes';
export {
  getBulkRecord,
  getCommittedDeal,
  getCommittedDeals,
} from './pipelineStoreEntities';

const DEFAULT_UNDO_LIMIT = 20;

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
    const synchronization = createPipelineSynchronization(
      api,
      get,
      set,
      now,
      undoLimit,
    );
    const bulkQueue = createBulkQueueCoordinator(api, get, set);
    const bulkActions = createBulkActions(get, set, idFactory, bulkQueue);
    const recoveryActions = createRecoveryActions(api, set);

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

    return {
      committedBuckets: initial.buckets,
      dealIds: initial.dealIds,
      committedRevision: 0,
      displayOrderRevision: 0,
      connectionStatus: synchronization.initialConnectionStatus,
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
      connect: synchronization.connect,
      disconnect: synchronization.disconnect,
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
      ...recoveryActions,
      resynchronize: synchronization.resynchronize,
      clearTeammateChanges: synchronization.clearTeammateChanges,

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

      ...bulkActions,
    };
  });

  return store;
}

export const pipelineStore = createPipelineStore();
