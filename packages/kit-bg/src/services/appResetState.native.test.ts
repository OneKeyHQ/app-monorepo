import * as browserState from './appResetState';
import * as nativeState from './appResetState.native';

describe('native app reset state', () => {
  it('matches the reset state exports used by the background services', () => {
    const state: typeof browserState = nativeState;
    expect(Object.keys(state).toSorted()).toEqual(
      Object.keys(browserState).toSorted(),
    );
  });

  it('exposes safe no-ops for browser reset summaries', async () => {
    expect(() => {
      nativeState.beginAppResetSummary()('walletDatabase', 'start');
      nativeState.getAppResetSummaryRecorder()('walletDatabase', 'failed', 10);
    }).not.toThrow();
    await expect(
      nativeState.saveAppResetSummary('reset-failed'),
    ).resolves.toBeUndefined();
    await expect(nativeState.getAppResetSummaryLog()).resolves.toBe('');
  });

  it('persists durable boolean install attribution reset suppression until OS data removal', async () => {
    await expect(
      nativeState.hasInstallAttributionResetSuppression(),
    ).resolves.toBe(false);

    await nativeState.markInstallAttributionSuppressedAfterReset();

    // Durable across repeated checks (never deleted before OS uninstall).
    await expect(
      nativeState.hasInstallAttributionResetSuppression(),
    ).resolves.toBe(true);
    await expect(
      nativeState.hasInstallAttributionResetSuppression(),
    ).resolves.toBe(true);
  });
});
