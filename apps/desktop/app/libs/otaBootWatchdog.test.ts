import { OTA_BOOT_TIMEOUT_MS, createOtaBootWatchdog } from './otaBootWatchdog';

describe('OTA document boot watchdog', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('excludes the time spent waiting for a reset decision from the boot budget', () => {
    const onTimeout = jest.fn();
    const boot = createOtaBootWatchdog({ enabled: true, onTimeout });
    boot.beginDocument();
    const document = boot.connectDocument();
    jest.advanceTimersByTime(OTA_BOOT_TIMEOUT_MS - 5);
    boot.setResetPromptWaiting(document, true);
    jest.advanceTimersByTime(OTA_BOOT_TIMEOUT_MS * 2);
    expect(onTimeout).not.toHaveBeenCalled();

    boot.setResetPromptWaiting(document, false);
    jest.advanceTimersByTime(4);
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

  it('counts time across repeated reloads and duplicate navigation starts', () => {
    const onTimeout = jest.fn();
    const boot = createOtaBootWatchdog({ enabled: true, onTimeout });
    boot.beginDocument();
    for (let reload = 0; reload < 3; reload += 1) {
      jest.advanceTimersByTime(30_000);
      boot.invalidateDocument();
      boot.beginDocument();
      boot.beginDocument();
    }
    jest.advanceTimersByTime(29_999);
    expect(onTimeout).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);
    boot.beginDocument();
    jest.advanceTimersByTime(OTA_BOOT_TIMEOUT_MS);
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('resumes the remaining budget when a paused document is replaced', () => {
    const onTimeout = jest.fn();
    const boot = createOtaBootWatchdog({ enabled: true, onTimeout });
    boot.beginDocument();
    const first = boot.connectDocument();
    jest.advanceTimersByTime(20_000);
    boot.setResetPromptWaiting(first, true);
    jest.advanceTimersByTime(OTA_BOOT_TIMEOUT_MS);
    boot.beginDocument();
    expect(boot.connectDocument()).not.toBe(first);
    boot.setResetPromptWaiting(first, true);
    expect(boot.markSucceeded(first)).toBe(false);
    jest.advanceTimersByTime(99_999);
    expect(onTimeout).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('gives the next document the full budget after success while paused', () => {
    const onTimeout = jest.fn();
    const boot = createOtaBootWatchdog({ enabled: true, onTimeout });
    boot.beginDocument();
    const first = boot.connectDocument();
    jest.advanceTimersByTime(OTA_BOOT_TIMEOUT_MS - 5);
    boot.setResetPromptWaiting(first, true);
    expect(boot.markSucceeded(first)).toBe(true);
    boot.invalidateDocument();
    jest.advanceTimersByTime(10);
    expect(onTimeout).not.toHaveBeenCalled();
    boot.beginDocument();
    expect(boot.connectDocument()).not.toBe(first);
    jest.advanceTimersByTime(OTA_BOOT_TIMEOUT_MS - 1);
    expect(onTimeout).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('cancels a pending boot when its window is retired', () => {
    const onTimeout = jest.fn();
    const boot = createOtaBootWatchdog({ enabled: true, onTimeout });
    boot.beginDocument();
    const first = boot.connectDocument();
    boot.stop();
    boot.beginDocument();
    expect(boot.markSucceeded(first)).toBe(false);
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
