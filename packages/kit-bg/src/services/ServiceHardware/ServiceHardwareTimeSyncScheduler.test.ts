import { ServiceHardwareTimeSyncScheduler } from './ServiceHardwareTimeSyncScheduler';
import { HardwareTotpError } from './ServiceHardwareTotpManager';

describe('ServiceHardwareTimeSyncScheduler', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('runs initial debounced silent sync and periodic syncs for Protocol V2 devices, skipping when busy and stopping on disconnect', async () => {
    let busy = false;
    const syncSilent = jest.fn(async () => ({
      syncedTimestamp: 1_796_200_000,
      applied: true,
      mode: 'background_silent' as const,
    }));

    const scheduler = new ServiceHardwareTimeSyncScheduler({
      syncSilent,
      isInteractiveBusy: () => busy,
      initialDelayMs: 2000,
      intervalMs: 60_000,
    });

    // Ignores V1 devices
    scheduler.notifyConnected({ connectId: 'classic-1', protocol: 'V1' });
    expect(scheduler.getActiveConnectIds()).toEqual([]);

    // Schedules Pro 2 (V2)
    scheduler.notifyConnected({ connectId: 'pro2-ble', protocol: 'V2' });
    expect(scheduler.getActiveConnectIds()).toEqual(['pro2-ble']);

    // Initial debounced sync fires at 2s
    await jest.advanceTimersByTimeAsync(2000);
    expect(syncSilent).toHaveBeenCalledTimes(1);
    expect(syncSilent).toHaveBeenCalledWith({ connectId: 'pro2-ble' });

    // Busy during next interval -> skipped cleanly
    busy = true;
    await jest.advanceTimersByTimeAsync(60_000);
    expect(syncSilent).toHaveBeenCalledTimes(1);

    // Idle during following interval -> fires again
    busy = false;
    await jest.advanceTimersByTimeAsync(60_000);
    expect(syncSilent).toHaveBeenCalledTimes(2);

    // Disconnect stops timer permanently
    scheduler.notifyDisconnected({ connectId: 'pro2-ble' });
    expect(scheduler.getActiveConnectIds()).toEqual([]);
    await jest.advanceTimersByTimeAsync(120_000);
    expect(syncSilent).toHaveBeenCalledTimes(2);
  });

  it('stops polling for a device when firmware reports time sync unsupported', async () => {
    const syncSilent = jest.fn(async () => {
      throw new HardwareTotpError({
        kind: 'unsupported',
        message: 'Unsupported',
      });
    });

    const scheduler = new ServiceHardwareTimeSyncScheduler({
      syncSilent,
      initialDelayMs: 1000,
      intervalMs: 30_000,
    });

    scheduler.notifyConnected({ connectId: 'pro2-old', protocol: 'V2' });
    await jest.advanceTimersByTimeAsync(1000);
    expect(syncSilent).toHaveBeenCalledTimes(1);
    expect(scheduler.getActiveConnectIds()).toEqual([]);

    await jest.advanceTimersByTimeAsync(90_000);
    expect(syncSilent).toHaveBeenCalledTimes(1);
  });

  it('performs one bounded retry when initial connect tick hits transient BLE coprocessor busy', async () => {
    let attempts = 0;
    const syncSilent = jest.fn(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new HardwareTotpError({
          kind: 'busy',
          message: 'Time request unavailable',
        });
      }
      return {
        syncedTimestamp: 1_796_200_123,
        applied: true,
        mode: 'background_silent' as const,
      };
    });

    const scheduler = new ServiceHardwareTimeSyncScheduler({
      syncSilent,
      initialDelayMs: 1000,
      busyRetryDelayMs: 3000,
      intervalMs: 60_000,
    });

    scheduler.notifyConnected({ connectId: 'pro2-cold-boot', protocol: 'V2' });
    await jest.advanceTimersByTimeAsync(1000);
    expect(syncSilent).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(3000);
    expect(syncSilent).toHaveBeenCalledTimes(2);

    scheduler.dispose();
  });
});
