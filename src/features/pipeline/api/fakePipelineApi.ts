import { CURRENT_USER_ID, DEAL_STAGE_BY_ID, DEAL_STAGES } from '../constants';
import { OWNERS } from '../data/owners';
import type { Deal, Owner } from '../types';
import {
  DEFAULT_NETWORK_SETTINGS,
  validateNetworkSettings,
} from './simulationSettings';
import { MAX_STAGE_UPDATE_BATCH_SIZE } from './apiTypes';
import type {
  BatchStageUpdateResult,
  DealChangedEvent,
  InvalidRequestReason,
  NetworkFailureReason,
  NetworkSimulationSettings,
  SimulatorControlsSnapshot,
  StageUpdateRequest,
  StageUpdateResult,
  TeammateUpdate,
} from './apiTypes';
import type {
  PipelinePersistence,
  PersistedSession,
  PersistenceMetadata,
} from '../persistence/persistenceTypes';
import {
  DATASET_GENERATOR_VERSION,
  PERSISTENCE_SCHEMA_VERSION,
} from '../persistence/persistenceTypes';
import { generateDeals } from '../data/generateDeals';

type RandomSource = () => number;
type Clock = () => number;
type Sleep = (milliseconds: number) => Promise<void>;
type DealListener = (event: DealChangedEvent) => void;
type ControlsListener = (controls: SimulatorControlsSnapshot) => void;

interface ApiOptions {
  random?: RandomSource;
  now?: Clock;
  sleep?: Sleep;
  maxRememberedOperations?: number;
  onListenerError?: (error: unknown) => void;
  persistence?: PipelinePersistence;
}

interface OperationRecord {
  fingerprint: string;
  pending?: Promise<StageUpdateResult>;
  successfulResult?: Extract<StageUpdateResult, { type: 'success' }>;
  awaitingConfirmation?: boolean;
}

const DEFAULT_MAX_REMEMBERED_OPERATIONS = 50_000;

function defaultSleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function cloneDeal(deal: Deal): Deal {
  return { ...deal };
}

function payloadFingerprint(request: StageUpdateRequest): string {
  return JSON.stringify([
    request.dealId,
    request.targetStage,
    request.expectedVersion,
    request.actorId,
  ]);
}

export class FakePipelineApi {
  private readonly records = new Map<string, Deal>();
  private readonly dealIds: string[];
  private readonly ownersById: Map<string, Owner>;
  private readonly teammateOwners: Owner[];
  private readonly random: RandomSource;
  private readonly now: Clock;
  private readonly sleep: Sleep;
  private readonly maxRememberedOperations: number;
  private readonly onListenerError: (error: unknown) => void;
  private readonly listeners = new Set<DealListener>();
  private readonly controlsListeners = new Set<ControlsListener>();
  private readonly operations = new Map<string, OperationRecord>();
  private networkSettings: NetworkSimulationSettings = {
    ...DEFAULT_NETWORK_SETTINGS,
  };
  private failNextSaveArmed = false;
  private conflictNextSaveArmed = false;
  private dropNextSaveResponseArmed = false;
  private dropNextBulkResponseArmed = false;
  private dropResponseDiagnostic: string | null = null;
  private offlineEpoch = 0;
  private persistence: PipelinePersistence | undefined;
  private sessionGeneration = 1;
  private generationChanged = false;

  constructor(
    initialDeals: readonly Deal[],
    owners: readonly Owner[] = OWNERS,
    options: ApiOptions = {},
  ) {
    this.ownersById = new Map(owners.map((owner) => [owner.id, { ...owner }]));
    this.teammateOwners = owners
      .filter((owner) => owner.id !== CURRENT_USER_ID)
      .map((owner) => ({ ...owner }));
    this.random = options.random ?? Math.random;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? defaultSleep;
    this.persistence = options.persistence;
    this.maxRememberedOperations =
      options.maxRememberedOperations ?? DEFAULT_MAX_REMEMBERED_OPERATIONS;
    this.onListenerError =
      options.onListenerError ??
      ((error) => {
        console.error('Fake pipeline API listener failed.', error);
      });

    if (
      !Number.isInteger(this.maxRememberedOperations) ||
      this.maxRememberedOperations < 1
    ) {
      throw new RangeError('Operation history capacity must be positive.');
    }
    if (this.teammateOwners.length === 0) {
      throw new RangeError('At least one teammate owner is required.');
    }

    this.dealIds = [];
    for (const deal of initialDeals) {
      if (this.records.has(deal.id)) {
        throw new RangeError(`Duplicate deal ID: ${deal.id}`);
      }
      this.records.set(deal.id, cloneDeal(deal));
      this.dealIds.push(deal.id);
    }
  }

  getDeals(): Deal[] {
    return [...this.records.values()].map(cloneDeal);
  }

  getDeal(dealId: string): Deal | undefined {
    const deal = this.records.get(dealId);
    return deal ? cloneDeal(deal) : undefined;
  }

  async initializePersistence(
    _baselineDeals: readonly Deal[],
    metadata: PersistenceMetadata,
  ): Promise<PersistedSession | null> {
    if (!this.persistence) return null;
    let stored: PersistedSession | null;
    try {
      stored = await this.persistence.load();
    } catch (error) {
      throw new Error(
        error instanceof Error
          ? `Persistent storage could not be opened: ${error.message}`
          : 'Persistent storage could not be opened.',
        { cause: error },
      );
    }

    if (!stored) {
      await this.persistence.initialize(metadata);
      return null;
    }

    if (
      stored.metadata.schemaVersion !== PERSISTENCE_SCHEMA_VERSION ||
      stored.metadata.generatorVersion !== DATASET_GENERATOR_VERSION ||
      stored.metadata.seed !== metadata.seed ||
      stored.metadata.datasetSize !== metadata.datasetSize
    ) {
      throw new Error(
        'The stored demo session uses an incompatible or unsupported dataset. Reset Demo Data is required.',
      );
    }

    const restoredBaseline = generateDeals({
      size: stored.metadata.datasetSize,
      seed: stored.metadata.seed,
      referenceTimestamp: stored.metadata.referenceTimestamp,
    });
    this.records.clear();
    this.dealIds.splice(0, this.dealIds.length);
    for (const baseline of restoredBaseline) {
      this.records.set(baseline.id, cloneDeal(baseline));
      this.dealIds.push(baseline.id);
    }
    for (const changed of stored.changedDeals) {
      if (!this.records.has(changed.id)) continue;
      this.records.set(changed.id, cloneDeal(changed));
    }
    this.sessionGeneration = stored.metadata.sessionGeneration;
    for (const operation of stored.operations) {
      if (operation.result) {
        this.operations.set(operation.operationId, {
          fingerprint: operation.fingerprint,
          successfulResult:
            operation.result.type === 'success'
              ? this.cloneSuccess(operation.result)
              : undefined,
          awaitingConfirmation: operation.awaitingConfirmation,
        });
      }
    }
    return stored;
  }

  async resetPersistentDemo(
    baselineDeals: readonly Deal[],
    metadata: PersistenceMetadata,
  ): Promise<void> {
    if (!this.persistence) return;
    this.records.clear();
    this.dealIds.splice(0, this.dealIds.length);
    for (const deal of baselineDeals) {
      this.records.set(deal.id, cloneDeal(deal));
      this.dealIds.push(deal.id);
    }
    this.operations.clear();
    this.offlineEpoch += 1;
    this.resetSimulationControls();
    await this.persistence.clear();
    await this.persistence.initialize({
      ...metadata,
      sessionGeneration: metadata.sessionGeneration + 1,
    });
  }

  disablePersistence(): void {
    this.persistence = undefined;
  }

  subscribe(listener: DealListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSimulatorControls(): SimulatorControlsSnapshot {
    return {
      network: { ...this.networkSettings },
      failNextSaveArmed: this.failNextSaveArmed,
      conflictNextSaveArmed: this.conflictNextSaveArmed,
      dropNextSaveResponseArmed: this.dropNextSaveResponseArmed,
      dropNextBulkResponseArmed: this.dropNextBulkResponseArmed,
      dropResponseDiagnostic: this.dropResponseDiagnostic,
    };
  }

  subscribeSimulatorControls(listener: ControlsListener): () => void {
    this.controlsListeners.add(listener);
    return () => this.controlsListeners.delete(listener);
  }

  setNetworkSettings(settings: NetworkSimulationSettings): void {
    const validated = validateNetworkSettings(settings);
    if (!this.networkSettings.offline && validated.offline) {
      this.offlineEpoch += 1;
    }
    this.networkSettings = validated;
    this.emitControlsChanged();
  }

  armFailNextSave(): void {
    this.failNextSaveArmed = true;
    this.emitControlsChanged();
  }

  armConflictNextSave(): void {
    this.conflictNextSaveArmed = true;
    this.emitControlsChanged();
  }

  armDropNextSaveResponse(): void {
    this.dropNextSaveResponseArmed = true;
    this.dropResponseDiagnostic =
      'Drop-next-save is armed; it applies only to one successful individual stage change.';
    this.emitControlsChanged();
  }

  armDropNextBulkResponse(): void {
    this.dropNextBulkResponseArmed = true;
    this.dropResponseDiagnostic =
      'Drop-next-bulk is armed; it applies to the next successful batch response.';
    this.emitControlsChanged();
  }

  acknowledgeOperation(operationId: string): void {
    const operation = this.operations.get(operationId);
    if (!operation || !operation.awaitingConfirmation) return;
    operation.awaitingConfirmation = false;
    this.dropResponseDiagnostic = `Dropped response reconciled through authoritative event: ${operationId}.`;
    this.touchOperation(operationId, operation);
    this.pruneOperations();
  }

  resetSimulationControls(): void {
    this.networkSettings = { ...DEFAULT_NETWORK_SETTINGS };
    this.failNextSaveArmed = false;
    this.conflictNextSaveArmed = false;
    this.dropNextSaveResponseArmed = false;
    this.dropNextBulkResponseArmed = false;
    this.dropResponseDiagnostic = null;
    this.emitControlsChanged();
  }

  updateDealStage(request: StageUpdateRequest): Promise<StageUpdateResult> {
    const requestSnapshot = { ...request };
    const invalidReason = this.validateRequest(requestSnapshot);
    if (invalidReason) {
      return Promise.resolve(
        this.invalidResult(requestSnapshot, invalidReason),
      );
    }

    const fingerprint = payloadFingerprint(requestSnapshot);
    const remembered = this.operations.get(requestSnapshot.operationId);
    if (remembered) {
      this.touchOperation(requestSnapshot.operationId, remembered);
      if (remembered.fingerprint !== fingerprint) {
        return Promise.resolve(
          this.invalidResult(requestSnapshot, 'operation_id_reused'),
        );
      }
      if (remembered.successfulResult) {
        remembered.awaitingConfirmation = false;
        this.pruneOperations();
        return Promise.resolve(this.cloneSuccess(remembered.successfulResult));
      }
      if (remembered.pending) return remembered.pending;
    }

    const operation: OperationRecord = remembered ?? { fingerprint };
    this.operations.set(requestSnapshot.operationId, operation);

    if (this.networkSettings.offline) {
      this.pruneOperations();
      return Promise.resolve(this.networkFailure(requestSnapshot, 'offline'));
    }

    const settingsAtStart = { ...this.networkSettings };
    const offlineEpochAtStart = this.offlineEpoch;
    let deterministicFailure = false;
    let deterministicConflict = false;
    if (this.failNextSaveArmed) {
      deterministicFailure = true;
      this.failNextSaveArmed = false;
    } else if (this.conflictNextSaveArmed) {
      deterministicConflict = true;
      this.conflictNextSaveArmed = false;
    }
    this.emitControlsChanged();

    const pending = this.performStageUpdate(
      requestSnapshot,
      settingsAtStart,
      offlineEpochAtStart,
      deterministicFailure,
      deterministicConflict,
    ).then((result) => {
      if (result.type === 'success') {
        operation.successfulResult = this.cloneSuccess(result);
        if (this.dropNextSaveResponseArmed) {
          this.dropNextSaveResponseArmed = false;
          operation.awaitingConfirmation = true;
          this.dropResponseDiagnostic = `Save response dropped for ${requestSnapshot.dealId}; confirmation pending or visible through the authoritative event.`;
          this.emitControlsChanged();
          const uncertainResult: Extract<
            StageUpdateResult,
            { type: 'uncertain_outcome' }
          > = {
            type: 'uncertain_outcome',
            operationId: requestSnapshot.operationId,
            dealId: requestSnapshot.dealId,
            retryable: true,
          };
          return uncertainResult;
        }
      }
      return result;
    });
    operation.pending = pending;
    this.pruneOperations();
    const clearPending = () => {
      delete operation.pending;
      this.pruneOperations();
    };
    void pending.then(clearPending, clearPending);
    return pending;
  }

  updateDealStages(
    requests: readonly StageUpdateRequest[],
  ): Promise<BatchStageUpdateResult[]> {
    if (requests.length > MAX_STAGE_UPDATE_BATCH_SIZE) {
      return Promise.reject(
        new RangeError(
          `A stage-update batch cannot exceed ${MAX_STAGE_UPDATE_BATCH_SIZE} records.`,
        ),
      );
    }

    const snapshots = requests.map((request) => ({ ...request }));
    const results: Array<Promise<BatchStageUpdateResult> | undefined> = Array(
      snapshots.length,
    );
    const fresh: Array<{
      index: number;
      request: StageUpdateRequest;
      operation: OperationRecord;
      resolve: (result: BatchStageUpdateResult) => void;
      pending: Promise<BatchStageUpdateResult>;
    }> = [];
    const freshByOperationId = new Map<string, (typeof fresh)[number]>();

    for (const [index, request] of snapshots.entries()) {
      const invalidReason = this.validateRequest(request);
      if (invalidReason) {
        results[index] = Promise.resolve(
          this.invalidResult(request, invalidReason),
        );
        continue;
      }

      const fingerprint = payloadFingerprint(request);
      const remembered = this.operations.get(request.operationId);
      if (remembered) {
        this.touchOperation(request.operationId, remembered);
        if (remembered.fingerprint !== fingerprint) {
          results[index] = Promise.resolve(
            this.invalidResult(request, 'operation_id_reused'),
          );
        } else if (remembered.successfulResult) {
          remembered.awaitingConfirmation = false;
          this.pruneOperations();
          results[index] = Promise.resolve(
            this.cloneSuccess(remembered.successfulResult),
          );
        } else if (remembered.pending) {
          results[index] = remembered.pending.then(
            (result): BatchStageUpdateResult => {
              if (result.type !== 'uncertain_outcome') return result;
              if (!remembered.successfulResult) {
                throw new Error(
                  'A dropped response did not retain its successful result.',
                );
              }
              remembered.awaitingConfirmation = false;
              this.pruneOperations();
              return this.cloneSuccess(remembered.successfulResult);
            },
          );
        }
      }

      if (results[index]) continue;
      const duplicate = freshByOperationId.get(request.operationId);
      if (duplicate) {
        results[index] =
          duplicate.operation.fingerprint === fingerprint
            ? duplicate.pending
            : Promise.resolve(
                this.invalidResult(request, 'operation_id_reused'),
              );
        continue;
      }

      const operation = remembered ?? { fingerprint };
      this.operations.set(request.operationId, operation);
      let resolve!: (result: BatchStageUpdateResult) => void;
      const pending = new Promise<BatchStageUpdateResult>((resolvePromise) => {
        resolve = resolvePromise;
      });
      operation.pending = pending;
      results[index] = pending;
      const entry = { index, request, operation, resolve, pending };
      fresh.push(entry);
      freshByOperationId.set(request.operationId, entry);
    }

    if (fresh.length === 0) {
      return Promise.all(
        results.map(
          (result) =>
            result ??
            Promise.resolve(
              this.invalidResult(
                snapshots[0] ?? {
                  operationId: '',
                  dealId: '',
                  targetStage: 'new_lead',
                  expectedVersion: 0,
                  actorId: '',
                },
                'missing_operation_id',
              ),
            ),
        ),
      );
    }

    if (this.networkSettings.offline) {
      for (const entry of fresh) {
        entry.resolve(this.networkFailure(entry.request, 'offline'));
        delete entry.operation.pending;
      }
      this.pruneOperations();
      return Promise.all(results as Promise<BatchStageUpdateResult>[]);
    }

    const settingsAtStart = { ...this.networkSettings };
    const offlineEpochAtStart = this.offlineEpoch;
    const deterministicFailureIndex = this.failNextSaveArmed ? 0 : -1;
    const deterministicConflictIndex =
      deterministicFailureIndex === -1 && this.conflictNextSaveArmed ? 0 : -1;
    if (deterministicFailureIndex !== -1) this.failNextSaveArmed = false;
    if (deterministicConflictIndex !== -1) this.conflictNextSaveArmed = false;
    if (deterministicFailureIndex !== -1 || deterministicConflictIndex !== -1) {
      this.emitControlsChanged();
    }

    const batchWork = async () => {
      const latencyRange =
        settingsAtStart.maximumLatencyMs - settingsAtStart.minimumLatencyMs;
      let latency = settingsAtStart.minimumLatencyMs;
      try {
        latency += Math.floor(this.sampleRandom() * (latencyRange + 1));
        await this.sleep(latency);
      } catch {
        for (const entry of fresh) {
          entry.resolve(
            this.networkFailure(entry.request, 'simulated_failure'),
          );
        }
        return;
      }

      let dropResponse = false;
      if (this.dropNextBulkResponseArmed) {
        this.dropNextBulkResponseArmed = false;
        dropResponse = true;
        this.emitControlsChanged();
      }

      for (const [freshIndex, entry] of fresh.entries()) {
        let result: BatchStageUpdateResult;
        try {
          if (
            this.networkSettings.offline ||
            this.offlineEpoch !== offlineEpochAtStart
          ) {
            result = this.networkFailure(
              entry.request,
              'offline_during_request',
            );
          } else if (freshIndex === deterministicFailureIndex) {
            result = this.networkFailure(entry.request, 'simulated_failure');
          } else {
            const forceConflict = freshIndex === deterministicConflictIndex;
            if (
              !forceConflict &&
              this.sampleRandom() < settingsAtStart.failureProbability
            ) {
              result = this.networkFailure(entry.request, 'random_failure');
            } else {
              if (forceConflict) {
                this.simulateTeammateUpdate(entry.request.dealId);
              }
              const latest = this.records.get(entry.request.dealId);
              if (!latest) {
                result = this.invalidResult(entry.request, 'unknown_deal');
              } else if (latest.version !== entry.request.expectedVersion) {
                result = {
                  type: 'conflict',
                  operationId: entry.request.operationId,
                  dealId: entry.request.dealId,
                  latestDeal: cloneDeal(latest),
                  expectedVersion: entry.request.expectedVersion,
                  actualVersion: latest.version,
                };
              } else if (latest.stage === entry.request.targetStage) {
                result = {
                  type: 'success',
                  operationId: entry.request.operationId,
                  deal: cloneDeal(latest),
                  changed: false,
                };
              } else {
                const committed = await this.durableCommitStageChange(
                  latest,
                  entry.request.targetStage,
                  entry.request.actorId,
                  'local-user',
                  entry.request.operationId,
                );
                if ('type' in committed) {
                  result = this.networkFailure(
                    entry.request,
                    'storage_failure',
                  );
                } else {
                  result = {
                    type: 'success',
                    operationId: entry.request.operationId,
                    deal: cloneDeal(committed.deal),
                    changed: true,
                  };
                }
              }
            }
          }
        } catch (error) {
          this.reportListenerError(error);
          result = this.networkFailure(entry.request, 'simulated_failure');
        }

        if (result.type === 'success') {
          entry.operation.successfulResult = this.cloneSuccess(result);
          if (dropResponse) {
            entry.operation.awaitingConfirmation = true;
            result = {
              type: 'uncertain_outcome',
              operationId: result.operationId,
              dealId: result.deal.id,
              retryable: true,
            };
          }
        }
        entry.resolve(result);
      }
    };

    void batchWork().finally(() => {
      for (const entry of fresh) {
        delete entry.operation.pending;
      }
      this.pruneOperations();
    });
    this.pruneOperations();
    return Promise.all(results as Promise<BatchStageUpdateResult>[]);
  }

  simulateTeammateUpdate(dealId?: string): TeammateUpdate {
    if (this.dealIds.length === 0) {
      throw new RangeError('Cannot simulate a teammate update without deals.');
    }
    const selectedId =
      dealId ?? this.dealIds[this.randomIndex(this.dealIds.length)];
    const current = this.records.get(selectedId);
    if (!current) throw new RangeError(`Unknown deal ID: ${selectedId}`);

    const otherStages = DEAL_STAGES.filter(({ id }) => id !== current.stage);
    const targetStage = otherStages[this.randomIndex(otherStages.length)].id;
    const actor =
      this.teammateOwners[this.randomIndex(this.teammateOwners.length)];
    const committed = this.commitStageChange(
      current,
      targetStage,
      actor.id,
      'teammate',
      null,
    );

    return {
      deal: cloneDeal(committed.deal),
      event: this.cloneEvent(committed.event),
      previousStage: current.stage,
      previousVersion: current.version,
    };
  }

  private async performStageUpdate(
    request: StageUpdateRequest,
    settingsAtStart: NetworkSimulationSettings,
    offlineEpochAtStart: number,
    deterministicFailure: boolean,
    deterministicConflict: boolean,
  ): Promise<StageUpdateResult> {
    const latencyRange =
      settingsAtStart.maximumLatencyMs - settingsAtStart.minimumLatencyMs;
    const latency =
      settingsAtStart.minimumLatencyMs +
      Math.floor(this.sampleRandom() * (latencyRange + 1));
    await this.sleep(latency);

    if (
      this.networkSettings.offline ||
      this.offlineEpoch !== offlineEpochAtStart
    ) {
      return this.networkFailure(request, 'offline_during_request');
    }
    if (deterministicFailure) {
      return this.networkFailure(request, 'simulated_failure');
    }

    if (
      !deterministicConflict &&
      this.sampleRandom() < settingsAtStart.failureProbability
    ) {
      return this.networkFailure(request, 'random_failure');
    }

    if (deterministicConflict) this.simulateTeammateUpdate(request.dealId);

    const latest = this.records.get(request.dealId);
    if (!latest) return this.invalidResult(request, 'unknown_deal');
    if (latest.version !== request.expectedVersion) {
      return {
        type: 'conflict',
        operationId: request.operationId,
        dealId: request.dealId,
        latestDeal: cloneDeal(latest),
        expectedVersion: request.expectedVersion,
        actualVersion: latest.version,
      };
    }

    if (latest.stage === request.targetStage) {
      return {
        type: 'success',
        operationId: request.operationId,
        deal: cloneDeal(latest),
        changed: false,
      };
    }

    const committed = await this.durableCommitStageChange(
      latest,
      request.targetStage,
      request.actorId,
      'local-user',
      request.operationId,
    );
    if ('type' in committed) {
      return this.networkFailure(request, 'storage_failure');
    }
    return {
      type: 'success',
      operationId: request.operationId,
      deal: cloneDeal(committed.deal),
      changed: true,
    };
  }

  private async durableCommitStageChange(
    current: Deal,
    targetStage: Deal['stage'],
    actorId: string,
    source: DealChangedEvent['source'],
    operationId: string | null,
  ): Promise<
    { deal: Deal; event: DealChangedEvent } | { type: 'storage_failure' }
  > {
    const updatedDeal: Deal = {
      ...current,
      stage: targetStage,
      updatedAt: this.now(),
      updatedBy: actorId,
      version: current.version + 1,
    };
    if (this.persistence) {
      try {
        const operation = operationId
          ? {
              operationId,
              fingerprint: payloadFingerprint({
                operationId,
                dealId: current.id,
                targetStage,
                expectedVersion: current.version,
                actorId,
              }),
              request: {
                operationId,
                dealId: current.id,
                targetStage,
                expectedVersion: current.version,
                actorId,
              },
              result: {
                type: 'success' as const,
                operationId,
                deal: cloneDeal(updatedDeal),
                changed: true,
              },
              awaitingConfirmation: false,
              updatedAt: updatedDeal.updatedAt,
            }
          : null;
        await this.persistence.persistDeals(
          [updatedDeal],
          operation ? [operation] : [],
        );
      } catch {
        return { type: 'storage_failure' };
      }
    }
    const committed = this.commitStageChange(
      current,
      targetStage,
      actorId,
      source,
      operationId,
    );
    return committed;
  }

  private commitStageChange(
    current: Deal,
    targetStage: Deal['stage'],
    actorId: string,
    source: DealChangedEvent['source'],
    operationId: string | null,
  ): { deal: Deal; event: DealChangedEvent } {
    const updatedDeal: Deal = {
      ...current,
      stage: targetStage,
      updatedAt: this.now(),
      updatedBy: actorId,
      version: current.version + 1,
    };
    this.records.set(current.id, updatedDeal);
    const event: DealChangedEvent = {
      type: 'deal_changed',
      dealId: updatedDeal.id,
      deal: cloneDeal(updatedDeal),
      actorId,
      operationId,
      source,
      previousVersion: current.version,
      version: updatedDeal.version,
    };
    this.emit(event);
    if (this.persistence) {
      void this.persistence.persistDeals([updatedDeal], []).catch((error) => {
        this.reportListenerError(error);
      });
    }
    return { deal: updatedDeal, event };
  }

  private validateRequest(
    request: StageUpdateRequest,
  ): InvalidRequestReason | undefined {
    if (
      typeof request.operationId !== 'string' ||
      request.operationId.trim() === ''
    ) {
      return 'missing_operation_id';
    }
    if (!this.records.has(request.dealId)) return 'unknown_deal';
    if (
      typeof request.targetStage !== 'string' ||
      !DEAL_STAGE_BY_ID.has(request.targetStage)
    ) {
      return 'invalid_stage';
    }
    if (!this.ownersById.has(request.actorId)) return 'invalid_actor';
    if (
      !Number.isSafeInteger(request.expectedVersion) ||
      request.expectedVersion < 1
    ) {
      return 'invalid_expected_version';
    }
  }

  private invalidResult(
    request: StageUpdateRequest,
    reason: InvalidRequestReason,
  ): Extract<StageUpdateResult, { type: 'invalid_request' }> {
    return {
      type: 'invalid_request',
      operationId:
        typeof request.operationId === 'string' ? request.operationId : '',
      dealId: typeof request.dealId === 'string' ? request.dealId : '',
      reason,
    };
  }

  private networkFailure(
    request: StageUpdateRequest,
    reason: NetworkFailureReason,
  ): Extract<StageUpdateResult, { type: 'network_failure' }> {
    return {
      type: 'network_failure',
      operationId: request.operationId,
      dealId: request.dealId,
      reason,
      retryable: true,
    };
  }

  private randomIndex(length: number): number {
    return Math.floor(this.sampleRandom() * length);
  }

  private sampleRandom(): number {
    const value = this.random();
    if (!Number.isFinite(value) || value < 0 || value >= 1) {
      throw new RangeError('Random source must return a value in [0, 1).');
    }
    return value;
  }

  private emit(event: DealChangedEvent): void {
    if (this.networkSettings.offline) return;
    for (const listener of this.listeners) {
      try {
        listener(this.cloneEvent(event));
      } catch (error) {
        this.reportListenerError(error);
      }
    }
  }

  private emitControlsChanged(): void {
    const snapshot = this.getSimulatorControls();
    for (const listener of this.controlsListeners) {
      try {
        listener({
          ...snapshot,
          network: { ...snapshot.network },
        });
      } catch (error) {
        this.reportListenerError(error);
      }
    }
  }

  private reportListenerError(error: unknown): void {
    try {
      this.onListenerError(error);
    } catch (reportingError) {
      console.error(
        'Fake pipeline API listener-error handler failed.',
        reportingError,
      );
    }
  }

  private cloneEvent(event: DealChangedEvent): DealChangedEvent {
    return { ...event, deal: cloneDeal(event.deal) };
  }

  private cloneSuccess(
    result: Extract<StageUpdateResult, { type: 'success' }>,
  ): Extract<StageUpdateResult, { type: 'success' }> {
    return { ...result, deal: cloneDeal(result.deal) };
  }

  private touchOperation(id: string, operation: OperationRecord): void {
    this.operations.delete(id);
    this.operations.set(id, operation);
  }

  private pruneOperations(): void {
    while (this.operations.size > this.maxRememberedOperations) {
      const oldestSettled = [...this.operations].find(
        ([, operation]) =>
          !operation.pending && !operation.awaitingConfirmation,
      );
      if (!oldestSettled) return;
      this.operations.delete(oldestSettled[0]);
    }
  }
}
