import { HardwareTotpError } from './ServiceHardwareTotpManager';

import type { IDeviceTimeSyncResult } from './ServiceHardwareTotpManager';

export const DEFAULT_PERIODIC_TIME_SYNC_INTERVAL_MS = 15 * 60 * 1000;
export const DEFAULT_INITIAL_TIME_SYNC_DELAY_MS = 2000;
// Short bounded retry when BLE coprocessor UART is busy right after connection
// (coprocessor_manager rejects DeviceTimeSync with "Time request unavailable" while
// polling battery/device-sn).
export const DEFAULT_BUSY_RETRY_DELAY_MS = 3000;

export type ITimeSyncSchedulerDeps = {
  syncSilent: (params: { connectId: string }) => Promise<IDeviceTimeSyncResult>;
  isInteractiveBusy?: () => boolean;
  isDeviceConnected?: (connectId: string) => boolean | Promise<boolean>;
  initialDelayMs?: number;
  intervalMs?: number;
  busyRetryDelayMs?: number;
};

type IDeviceSyncEntry = {
  connectId: string;
  initialTimer?: ReturnType<typeof setTimeout>;
  retryTimer?: ReturnType<typeof setTimeout>;
  intervalTimer?: ReturnType<typeof setInterval>;
  inFlight: boolean;
  unsupported: boolean;
  lastSyncedAt?: number;
};

/**
 * Periodically synchronizes RTC time silently while a Protocol V2 (Pro 2) device remains
 * connected, ensuring offline TOTP verification codes stay accurate without interrupting
 * active user interactions.
 */
export class ServiceHardwareTimeSyncScheduler {
  private readonly entries = new Map<string, IDeviceSyncEntry>();

  private readonly initialDelayMs: number;

  private readonly intervalMs: number;

  private readonly busyRetryDelayMs: number;

  constructor(private readonly deps: ITimeSyncSchedulerDeps) {
    this.initialDelayMs =
      deps.initialDelayMs ?? DEFAULT_INITIAL_TIME_SYNC_DELAY_MS;
    this.intervalMs = deps.intervalMs ?? DEFAULT_PERIODIC_TIME_SYNC_INTERVAL_MS;
    this.busyRetryDelayMs =
      deps.busyRetryDelayMs ?? DEFAULT_BUSY_RETRY_DELAY_MS;
  }

  notifyConnected({
    connectId,
    protocol,
  }: {
    connectId?: string;
    protocol?: string;
  }): void {
    const normalizedId = connectId?.trim();
    if (!normalizedId || protocol !== 'V2') {
      return;
    }

    if (this.entries.has(normalizedId)) {
      return;
    }

    const entry: IDeviceSyncEntry = {
      connectId: normalizedId,
      inFlight: false,
      unsupported: false,
    };

    entry.initialTimer = setTimeout(() => {
      entry.initialTimer = undefined;
      void this.runSilentTick(normalizedId);
    }, this.initialDelayMs);

    entry.intervalTimer = setInterval(() => {
      void this.runSilentTick(normalizedId);
    }, this.intervalMs);

    this.entries.set(normalizedId, entry);
  }

  notifyDisconnected({ connectId }: { connectId?: string }): void {
    const normalizedId = connectId?.trim();
    if (!normalizedId) return;
    this.clearEntry(normalizedId);
  }

  dispose(): void {
    for (const connectId of Array.from(this.entries.keys())) {
      this.clearEntry(connectId);
    }
  }

  getActiveConnectIds(): string[] {
    return Array.from(this.entries.keys());
  }

  private clearEntry(connectId: string): void {
    const entry = this.entries.get(connectId);
    if (!entry) return;
    if (entry.initialTimer) {
      clearTimeout(entry.initialTimer);
      entry.initialTimer = undefined;
    }
    if (entry.retryTimer) {
      clearTimeout(entry.retryTimer);
      entry.retryTimer = undefined;
    }
    if (entry.intervalTimer) {
      clearInterval(entry.intervalTimer);
      entry.intervalTimer = undefined;
    }
    this.entries.delete(connectId);
  }

  private async runSilentTick(
    connectId: string,
    allowBusyRetry = true,
  ): Promise<void> {
    const entry = this.entries.get(connectId);
    if (!entry || entry.inFlight || entry.unsupported) {
      return;
    }

    if (this.deps.isDeviceConnected) {
      const connected = await this.deps.isDeviceConnected(connectId);
      if (!connected) {
        this.clearEntry(connectId);
        return;
      }
    }

    if (this.deps.isInteractiveBusy?.()) {
      // Never interrupt an active user confirmation / signing / import-export flow.
      return;
    }

    entry.inFlight = true;
    try {
      await this.deps.syncSilent({ connectId });
      entry.lastSyncedAt = Date.now();
    } catch (error) {
      if (error instanceof HardwareTotpError) {
        if (error.info.kind === 'unsupported') {
          entry.unsupported = true;
          this.clearEntry(connectId);
        } else if (error.info.kind === 'disconnected') {
          this.clearEntry(connectId);
        } else if (
          error.info.kind === 'busy' &&
          allowBusyRetry &&
          !entry.retryTimer &&
          this.entries.has(connectId)
        ) {
          // Single bounded retry when BLE coprocessor UART was transiently busy.
          entry.retryTimer = setTimeout(() => {
            entry.retryTimer = undefined;
            void this.runSilentTick(connectId, false);
          }, this.busyRetryDelayMs);
        }
      }
      // All other transient errors (not_initialized, timeout, etc.) wait for the next tick.
    } finally {
      entry.inFlight = false;
    }
  }
}
