import type { Deal, DealStage } from '../types';

export interface StageUpdateRequest {
  operationId: string;
  dealId: string;
  targetStage: DealStage;
  expectedVersion: number;
  actorId: string;
}

export const MAX_STAGE_UPDATE_BATCH_SIZE = 200;

export type NetworkFailureReason =
  | 'offline'
  | 'offline_during_request'
  | 'simulated_failure'
  | 'random_failure'
  | 'storage_failure';

export type InvalidRequestReason =
  | 'missing_operation_id'
  | 'unknown_deal'
  | 'invalid_stage'
  | 'invalid_actor'
  | 'invalid_expected_version'
  | 'operation_id_reused';

export type StageUpdateResult =
  | {
      type: 'success';
      operationId: string;
      deal: Deal;
      changed: boolean;
    }
  | {
      type: 'uncertain_outcome';
      operationId: string;
      dealId: string;
      retryable: true;
    }
  | {
      type: 'network_failure';
      operationId: string;
      dealId: string;
      reason: NetworkFailureReason;
      retryable: true;
    }
  | {
      type: 'conflict';
      operationId: string;
      dealId: string;
      latestDeal: Deal;
      expectedVersion: number;
      actualVersion: number;
    }
  | {
      type: 'invalid_request';
      operationId: string;
      dealId: string;
      reason: InvalidRequestReason;
    };

export type BatchStageUpdateResult =
  | Exclude<StageUpdateResult, { type: 'uncertain_outcome' }>
  | {
      type: 'uncertain_outcome';
      operationId: string;
      dealId: string;
      retryable: true;
    };

export type DealChangeSource = 'local-user' | 'teammate';

export interface DealChangedEvent {
  type: 'deal_changed';
  dealId: string;
  deal: Deal;
  actorId: string;
  operationId: string | null;
  source: DealChangeSource;
  previousVersion: number;
  version: number;
}

export interface NetworkSimulationSettings {
  minimumLatencyMs: number;
  maximumLatencyMs: number;
  failureProbability: number;
  offline: boolean;
}

export interface SimulatorControlsSnapshot {
  network: NetworkSimulationSettings;
  failNextSaveArmed: boolean;
  conflictNextSaveArmed: boolean;
  dropNextSaveResponseArmed: boolean;
  dropNextBulkResponseArmed: boolean;
  dropResponseDiagnostic: string | null;
}

export interface TeammateUpdate {
  deal: Deal;
  event: DealChangedEvent;
  previousStage: DealStage;
  previousVersion: number;
}
