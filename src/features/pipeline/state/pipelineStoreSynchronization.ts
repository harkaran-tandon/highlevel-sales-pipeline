import { CURRENT_USER_ID } from '../constants';
import type { DealChangedEvent } from '../api/apiTypes';
import type { Deal } from '../types';
import type {
  PipelineApi,
  PipelineStoreGet,
  PipelineStoreSet,
  UndoEntry,
} from './pipelineStoreTypes';
import {
  getCommittedDeal,
  updateCommittedBucketsBatch,
} from './pipelineStoreEntities';

export interface PipelineSynchronization {
  connect: () => void;
  disconnect: () => void;
  resynchronize: () => Promise<void>;
  clearTeammateChanges: () => void;
  initialConnectionStatus: 'online' | 'offline';
}

export function createPipelineSynchronization(
  api: PipelineApi,
  get: PipelineStoreGet,
  set: PipelineStoreSet,
  now: () => number,
  undoLimit: number,
): PipelineSynchronization {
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
        if (previousDeal && event.version > operation.request.expectedVersion) {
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
      if (!connected || networkOffline || sequence !== reconciliationSequence) {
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
    unsubscribeControls = api.subscribeSimulatorControls(handleControlsChanged);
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

  return {
    connect,
    disconnect,
    resynchronize: reconcileFromServer,
    clearTeammateChanges: () => {
      if (get().teammateChanges.size > 0) {
        set({ teammateChanges: new Map() });
      }
    },
    initialConnectionStatus: networkOffline ? 'offline' : 'online',
  };
}
