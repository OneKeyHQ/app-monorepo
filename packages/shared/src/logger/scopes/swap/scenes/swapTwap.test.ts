import { Analytics } from '@onekeyhq/shared/src/analytics';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger.web-only';
import { loggerConfig } from '@onekeyhq/shared/src/logger/loggerConfig';

describe('Swap TWAP server events', () => {
  afterEach(() => {
    appGlobals.$analytics = undefined;
    jest.useRealTimers();
  });

  it('registers only the intended fields at the analytics transport', async () => {
    jest.useFakeTimers();
    const analytics = new Analytics();
    appGlobals.$analytics = analytics;
    loggerConfig.updateRuntimeConfig({
      enabled: {},
      colorfulLog: false,
      highlightDurationGt: '100',
    });
    const track = jest.spyOn(analytics, 'trackEvent').mockImplementation();
    const scene = defaultLogger.swap.swapTwap;
    const extra = {
      orderId: 'private-order',
      contextKey: 'private-context',
      termsKey: 'private-terms',
      accountId: 'private-account',
      userAddress: 'private-address',
      raw: {},
      message: 'private-error',
    };
    const entry = {
      visitId: 'v',
      source: 'tab',
      layout: 'compact',
      isPrefilled: false,
    } as const;
    const form = { visitId: 'v', state: 'ready' } as const;
    const result = {
      reviewSessionId: 's',
      attempt: 2,
      stage: 'persist',
      status: 'recorded',
      durationMs: 42,
      hasTxId: true,
      protectionRange: 50.25,
      protectionMode: 'percent',
      highProtectionConfirmed: true,
      highProtectionConfirmedAtMs: 1_700_000_000_000,
    } as const;
    const action = {
      action: 'warning',
      reason: 'insufficient balance',
      networkId: 'evm--1',
    } as const;
    const interaction = {
      visitId: 'v',
      action: 'protectionConfirm',
      checked: true,
      changedAtMs: 1_700_000_000_000,
      protectionRange: 50.25,
    } as const;
    const uncheck = {
      ...interaction,
      action: 'protectionUncheck',
      checked: false,
      changedAtMs: 1_700_000_001_000,
    } as const;
    const topUp = {
      source: 'swap',
      networkId: 'evm--1',
      tokenSymbol: 'ETH',
      tokenAddress: '',
      walletType: 'hd',
    } as const;
    const formTopUp = { ...topUp, swapType: 'twap', entry: 'form' } as const;
    const detailTopUp = { ...formTopUp, entry: 'orderDetail' } as const;
    scene.enterSwapTwap({ ...entry, ...extra });
    scene.swapTwapForm({ ...form, ...extra });
    scene.swapTwapSubmitResult({ ...result, ...extra });
    scene.swapTwapOrderAction({ ...action, ...extra });
    scene.swapTwapInteraction({ ...interaction, ...extra });
    scene.swapTwapInteraction({ ...uncheck, ...extra });
    for (const params of [topUp, formTopUp, detailTopUp]) {
      defaultLogger.wallet.walletActions.buyOnLowBalance({
        ...params,
        ...extra,
      });
    }
    await jest.runOnlyPendingTimersAsync();
    await jest.runOnlyPendingTimersAsync();
    expect(track.mock.calls).toEqual([
      ['enterSwapTwap', entry],
      ['swapTwapForm', form],
      ['swapTwapSubmitResult', result],
      ['swapTwapOrderAction', action],
      ['swapTwapInteraction', interaction],
      ['swapTwapInteraction', uncheck],
      ['buyOnLowBalance', topUp],
      ['buyOnLowBalance', formTopUp],
      ['buyOnLowBalance', detailTopUp],
    ]);
  });
});
