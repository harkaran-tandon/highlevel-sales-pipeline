import type { NetworkSimulationSettings } from './apiTypes';

export const DEFAULT_NETWORK_SETTINGS: Readonly<NetworkSimulationSettings> = {
  minimumLatencyMs: 300,
  maximumLatencyMs: 1500,
  failureProbability: 0.1,
  offline: false,
};

export const DEFAULT_TEAMMATE_INTERVAL_MS = 10_000;
export const MIN_TEAMMATE_INTERVAL_MS = 1000;
export const MAX_TEAMMATE_INTERVAL_MS = 60_000;

export function validateNetworkSettings(
  settings: NetworkSimulationSettings,
): NetworkSimulationSettings {
  const { minimumLatencyMs, maximumLatencyMs, failureProbability, offline } =
    settings;

  if (
    !Number.isInteger(minimumLatencyMs) ||
    !Number.isInteger(maximumLatencyMs) ||
    minimumLatencyMs < 0 ||
    maximumLatencyMs < 0
  ) {
    throw new RangeError('Latency values must be non-negative integers.');
  }
  if (minimumLatencyMs > maximumLatencyMs) {
    throw new RangeError('Minimum latency cannot exceed maximum latency.');
  }
  if (
    !Number.isFinite(failureProbability) ||
    failureProbability < 0 ||
    failureProbability > 1
  ) {
    throw new RangeError('Failure probability must be between 0 and 1.');
  }
  if (typeof offline !== 'boolean') {
    throw new TypeError('Offline mode must be a boolean.');
  }

  return {
    minimumLatencyMs,
    maximumLatencyMs,
    failureProbability,
    offline,
  };
}

export function validateTeammateInterval(intervalMs: number): number {
  if (
    !Number.isInteger(intervalMs) ||
    intervalMs < MIN_TEAMMATE_INTERVAL_MS ||
    intervalMs > MAX_TEAMMATE_INTERVAL_MS
  ) {
    throw new RangeError(
      `Teammate interval must be an integer from ${MIN_TEAMMATE_INTERVAL_MS} to ${MAX_TEAMMATE_INTERVAL_MS} milliseconds.`,
    );
  }
  return intervalMs;
}
