import type { Deal } from '../types';
import { FakePipelineApi } from './fakePipelineApi';
import {
  DEFAULT_TEAMMATE_INTERVAL_MS,
  validateTeammateInterval,
} from './simulationSettings';
import type {
  NetworkSimulationSettings,
  SimulatorControlsSnapshot,
  TeammateUpdate,
} from './apiTypes';
import { pipelinePersistence } from '../persistence/pipelineRepository';

export interface PipelineSimulatorSnapshot extends SimulatorControlsSnapshot {
  automaticTeammateActivityEnabled: boolean;
  teammateIntervalMs: number;
  lastTeammateUpdate: {
    dealId: string;
    actorId: string;
    version: number;
    previousStage?: Deal['stage'];
    newStage?: Deal['stage'];
    previousVersion?: number;
  } | null;
}

type SimulatorListener = (snapshot: PipelineSimulatorSnapshot) => void;

export class TeammateSimulator {
  private readonly listeners = new Set<SimulatorListener>();
  private unsubscribeControls: (() => void) | undefined;
  private enabled = true;
  private intervalMs = DEFAULT_TEAMMATE_INTERVAL_MS;
  private started = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private lastTeammateUpdate: PipelineSimulatorSnapshot['lastTeammateUpdate'] =
    null;
  private snapshot: PipelineSimulatorSnapshot;

  constructor(private readonly api: FakePipelineApi) {
    this.snapshot = this.buildSnapshot();
  }

  getSnapshot = (): PipelineSimulatorSnapshot => this.snapshot;

  subscribe = (listener: SimulatorListener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  start(): void {
    if (this.started) return;
    this.started = true;
    this.unsubscribeControls = this.api.subscribeSimulatorControls(() => {
      this.publish();
    });
    this.publish();
    this.syncTimer();
  }

  stop(): void {
    this.started = false;
    this.clearTimer();
    this.unsubscribeControls?.();
    this.unsubscribeControls = undefined;
  }

  dispose(): void {
    this.stop();
    this.listeners.clear();
  }

  setNetworkSettings(settings: NetworkSimulationSettings): void {
    this.api.setNetworkSettings(settings);
    void this.persistSettings();
  }

  setAutomaticTeammateActivityEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.syncTimer();
    this.publish();
    void this.persistSettings();
  }

  setTeammateInterval(intervalMs: number): void {
    this.intervalMs = validateTeammateInterval(intervalMs);
    this.syncTimer();
    this.publish();
    void this.persistSettings();
  }

  restoreSettings(settings: {
    network: NetworkSimulationSettings;
    automaticTeammateActivityEnabled: boolean;
    teammateIntervalMs: number;
  }): void {
    this.api.setNetworkSettings({ ...settings.network, offline: false });
    this.enabled = settings.automaticTeammateActivityEnabled;
    this.intervalMs = validateTeammateInterval(settings.teammateIntervalMs);
    this.syncTimer();
    this.publish();
  }

  armFailNextSave(): void {
    this.api.armFailNextSave();
  }

  armConflictNextSave(): void {
    this.api.armConflictNextSave();
  }

  armDropNextSaveResponse(): void {
    this.api.armDropNextSaveResponse();
  }

  armDropNextBulkResponse(): void {
    this.api.armDropNextBulkResponse();
  }

  triggerTeammateUpdate(dealId?: string): Deal {
    return this.recordTeammateUpdate(this.api.simulateTeammateUpdate(dealId));
  }

  resetDefaults(): void {
    this.api.resetSimulationControls();
    this.enabled = true;
    this.intervalMs = DEFAULT_TEAMMATE_INTERVAL_MS;
    this.lastTeammateUpdate = null;
    this.syncTimer();
    this.publish();
    this.persistSettings();
  }

  private syncTimer(): void {
    this.clearTimer();
    if (this.started && this.enabled) {
      this.timer = setInterval(() => {
        this.recordTeammateUpdate(this.api.simulateTeammateUpdate());
      }, this.intervalMs);
    }
  }

  private clearTimer(): void {
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private recordTeammateUpdate(update: TeammateUpdate): Deal {
    this.lastTeammateUpdate = {
      dealId: update.deal.id,
      actorId: update.event.actorId,
      version: update.deal.version,
      previousStage: update.previousStage,
      newStage: update.deal.stage,
      previousVersion: update.previousVersion,
    };
    this.publish();
    return { ...update.deal };
  }

  private persistSettings(): void {
    void pipelinePersistence
      .persistSimulatorSettings({
        network: this.api.getSimulatorControls().network,
        automaticTeammateActivityEnabled: this.enabled,
        teammateIntervalMs: this.intervalMs,
      })
      .catch(() => undefined);
  }

  private buildSnapshot(): PipelineSimulatorSnapshot {
    return {
      ...this.api.getSimulatorControls(),
      automaticTeammateActivityEnabled: this.enabled,
      teammateIntervalMs: this.intervalMs,
      lastTeammateUpdate: this.lastTeammateUpdate
        ? { ...this.lastTeammateUpdate }
        : null,
    };
  }

  private publish(): void {
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) listener(this.snapshot);
  }
}
