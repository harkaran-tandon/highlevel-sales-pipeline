import type { BatchStageUpdateResult } from '../api/apiTypes';
import type { Deal } from '../types';
import type {
  BulkOperation,
  BulkQueueItem,
  BulkRecord,
  BulkRecordStatus,
  PipelineApi,
  PipelineStoreGet,
  PipelineStoreSet,
} from './pipelineStoreTypes';
import {
  BULK_BATCH_SIZE,
  BULK_MAX_CONCURRENT_BATCHES,
} from './pipelineStoreTypes';
import {
  describeFailure,
  getBulkRecord,
  getCommittedDeal,
  isBulkOperationActive,
  moveBulkCount,
  updateCommittedBucketsBatch,
} from './pipelineStoreEntities';

export interface BulkQueueCoordinator {
  runBulkQueue: (
    operationId: string,
    items: readonly BulkQueueItem[],
    phase: BulkOperation['phase'],
  ) => Promise<void>;
  makeBulkQueueItems: (
    operation: BulkOperation,
    ids: readonly string[],
    mode: BulkQueueItem['mode'],
  ) => BulkQueueItem[];
  isRunning: () => boolean;
  stop: () => void;
}

export function createBulkQueueCoordinator(
  api: PipelineApi,
  get: PipelineStoreGet,
  set: PipelineStoreSet,
): BulkQueueCoordinator {
  let bulkQueueRunning = false;
  const bulkStopRequested = new Set<string>();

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
      const status = isUndo ? (record.undoStatus ?? 'pending') : record.status;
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

  function stop(): void {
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
  }

  return {
    runBulkQueue,
    makeBulkQueueItems,
    isRunning: () => bulkQueueRunning,
    stop,
  };
}
