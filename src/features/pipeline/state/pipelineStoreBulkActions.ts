import { CURRENT_USER_ID } from '../constants';
import type { StageUpdateRequest } from '../api/apiTypes';
import type {
  BulkOperation,
  BulkQueueItem,
  BulkRecord,
  PipelineStoreGet,
  PipelineStoreSet,
  PipelineStoreState,
} from './pipelineStoreTypes';
import { BULK_BATCH_SIZE } from './pipelineStoreTypes';
import type { BulkQueueCoordinator } from './pipelineStoreBulkQueue';
import {
  emptyBulkCounts,
  getBulkRecord,
  getCommittedDeal,
  isBulkOperationSettled,
  moveBulkCount,
} from './pipelineStoreEntities';

const MAX_BULK_RECORDS = 50_000;

export function createBulkActions(
  get: PipelineStoreGet,
  set: PipelineStoreSet,
  idFactory: () => string,
  queue: BulkQueueCoordinator,
): Pick<
  PipelineStoreState,
  | 'startBulk'
  | 'retryBulkFailures'
  | 'retryBulkUncertain'
  | 'retryBulkDeal'
  | 'resolveBulkConflict'
  | 'undoBulk'
  | 'retryBulkUndo'
  | 'skipBulkDeal'
  | 'dismissBulk'
  | 'stopBulk'
  | 'resumeBulkRemaining'
> {
  const {
    runBulkQueue,
    makeBulkQueueItems,
    stop: stopBulkQueue,
    isRunning: isBulkQueueRunning,
  } = queue;
  return {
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
        const conflictIds = operation.conflictIds.filter((id) => id !== dealId);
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
      const nextBatch = [...(operation.batches.get(position.batchIndex) ?? [])];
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

    stopBulk: stopBulkQueue,

    resumeBulkRemaining: async () => {
      const operation = get().bulkOperation;
      if (
        !operation ||
        !isBulkOperationSettled(operation.phase) ||
        isBulkQueueRunning()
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
            undoCounts = moveBulkCount(undoCounts, 'not_processed', 'pending');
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
}
