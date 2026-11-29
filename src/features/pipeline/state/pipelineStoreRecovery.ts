import type {
  BulkOperation,
  BulkRecord,
  DealMutationState,
  MutationOperation,
  PipelineApi,
  PipelineStoreSet,
  PipelineStoreState,
  UndoEntry,
} from './pipelineStoreTypes';
import type { DealStage } from '../types';
import { emptyBulkCounts } from './pipelineStoreEntities';

export function createRecoveryActions(
  api: PipelineApi,
  set: PipelineStoreSet,
): Pick<PipelineStoreState, 'restoreRecoveryState'> {
  return {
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
            if (record.status === 'pending' || record.status === 'processing') {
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
                  reason: 'A teammate change superseded the interrupted Undo.',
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
            if (record.status === 'succeeded') succeededIds.push(record.dealId);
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
  };
}
