import { OTA_BOOT_TIMEOUT_MS, createOtaBootWatchdog } from './otaBootWatchdog';

describe('OTA document boot watchdog', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('excludes the time spent waiting for a reset decision from the boot budget', () => {
    const onTimeout = jest.fn();
    const boot = createOtaBootWatchdog({ enabled: true, onTimeout });
    boot.beginDocument();
    const document = boot.connectDocument();
    jest.advanceTimersByTime(20_000);
    boot.setResetPromptWaiting(document, true);
    jest.advanceTimersByTime(OTA_BOOT_TIMEOUT_MS * 2);
    expect(onTimeout).not.toHaveBeenCalled();

    boot.setResetPromptWaiting(document, false);
    jest.advanceTimersByTime(99_999);
    expect(onTimeout).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('ignores stale document signals and tracks boot success for each reload', () => {
    const onTimeout = jest.fn();
    const boot = createOtaBootWatchdog({ enabled: true, onTimeout });
    boot.beginDocument();
    const initial = boot.connectDocument();
    expect(boot.markSucceeded(initial)).toBe(true);
    jest.advanceTimersByTime(OTA_BOOT_TIMEOUT_MS);
    expect(onTimeout).not.toHaveBeenCalled();

    boot.stop();
    boot.beginDocument();
    const replacement = boot.connectDocument();
    expect(replacement).not.toBe(initial);
    expect(boot.hasSucceeded()).toBe(false);
    boot.setResetPromptWaiting(initial, true);
    boot.setResetPromptWaiting(replacement, 'true');
    expect(boot.markSucceeded(initial)).toBe(false);
    jest.advanceTimersByTime(OTA_BOOT_TIMEOUT_MS);
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('cancels the old timer when the current document is replaced or stopped', () => {
    const onTimeout = jest.fn();
    const boot = createOtaBootWatchdog({ enabled: true, onTimeout });
    boot.beginDocument();
    jest.advanceTimersByTime(OTA_BOOT_TIMEOUT_MS - 1);
    boot.beginDocument();
    jest.advanceTimersByTime(1);
    expect(onTimeout).not.toHaveBeenCalled();
    boot.stop();
    jest.advanceTimersByTime(OTA_BOOT_TIMEOUT_MS);
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('records built-in boot success without starting the OTA timer', () => {
    const onTimeout = jest.fn();
    const boot = createOtaBootWatchdog({ enabled: false, onTimeout });
    boot.beginDocument();
    const document = boot.connectDocument();
    jest.advanceTimersByTime(OTA_BOOT_TIMEOUT_MS);
    expect(onTimeout).not.toHaveBeenCalled();
    expect(boot.markSucceeded(document)).toBe(true);
  });
});
