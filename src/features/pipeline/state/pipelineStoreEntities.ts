import type { StageUpdateResult } from '../api/apiTypes';
import type { Deal } from '../types';
import type {
  BulkCounts,
  BulkOperation,
  BulkRecord,
  BulkRecordStatus,
  PipelineStoreState,
  RunningBulkPhase,
} from './pipelineStoreTypes';

const ENTITY_BUCKET_COUNT = 256;

let operationSequence = 0;

export function createOperationId(): string {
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

export function createBuckets(deals: readonly Deal[]): {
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

export function updateCommittedBuckets(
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

export function updateCommittedBucketsBatch(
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

export function emptyBulkCounts(): BulkCounts {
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

export function moveBulkCount(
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

export function isBulkOperationSettled(phase: BulkOperation['phase']): boolean {
  return phase === 'complete' || phase === 'stopped';
}

export function isBulkOperationActive(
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

export function describeFailure(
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
