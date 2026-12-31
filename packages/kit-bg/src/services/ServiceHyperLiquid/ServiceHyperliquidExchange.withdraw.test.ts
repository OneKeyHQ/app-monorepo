import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IWithdrawParams } from '@onekeyhq/shared/types/hyperliquid/types';

import { clearUsdcWithdrawFeeCacheForTest } from './cctpWithdraw';
import ServiceHyperliquidExchange from './ServiceHyperliquidExchange';
import {
  getLiveUsdcWithdrawRoute,
  getUsdcWithdrawRoute,
} from './usdcWithdrawRoute';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';

const policy: { withdrawChannel?: 'cctp' | 'legacy' } = {};
let lastDestination = 'optimism';
const address = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const mockActiveAccount = { accountId: 'wallet-a', accountAddress: address };
let mockWithdrawable: string;
let mockUsdc: string | null | undefined;
let mockPartialUsdc: string | undefined;
let mockMainDexUsdc: string | undefined;
let mockMode: string | undefined;
let mockModeSource: 'live' | 'cache';
let mockModeAddress = address;
let mockDisplayCache: 'spot' | 'perp' | undefined;
let mockValuationLoading = false;
let signingGuard: (() => void) | undefined;
const withdraw3 = jest.fn();
const sendAsset = jest.fn();
const sendToEvmWithData = jest.fn();
const getAddress = jest.fn();
const proxyRPCCall = jest.fn();
const refreshConfig = jest.fn();
const fetchUserAbstraction = jest.fn<Promise<string | undefined>, [string]>();
const preTransferCheck = jest.fn();

jest.mock('@nktkas/hyperliquid', () => ({
  HttpTransport: jest.fn(),
  HttpRequestError: class extends Error {},
  ExchangeClient: jest.fn().mockImplementation(() => ({
    withdraw3,
    sendAsset,
    sendToEvmWithData,
  })),
}));
jest.mock('./usdcWithdrawRoute', () => ({
  getUsdcWithdrawRoute: jest.fn(),
  getLiveUsdcWithdrawRoute: jest.fn(),
}));
jest.mock('./hyperLiquidApiClients', () => ({
  hyperLiquidApiClients: {
    get infoClient() {
      return { preTransferCheck };
    },
  },
}));
jest.mock('../../states/jotai/utils/jotaiDefaultStore', () => ({
  jotaiDefaultStore: { get: (value: unknown) => value },
}));
jest.mock('../../states/jotai/atoms', () => ({
  perpsCustomSettingsAtom: {
    get: async () => ({ lastUsdcWithdrawDestinationId: lastDestination }),
  },
  perpsCommonConfigPersistAtom: {
    get: async () => ({ perpConfigCommon: { ...policy } }),
  },
  perpsActiveAccountAtom: {
    get: async () => mockActiveAccount,
    atom: () => mockActiveAccount,
  },
  perpsSpotBalancesAtom: {
    atom: () => ({ isDisplayCache: mockDisplayCache === 'spot' }),
  },
  perpsActiveAccountSummaryAtom: {
    atom: () => ({ isDisplayCache: mockDisplayCache === 'perp' }),
  },
  perpsComputedAccountValueAtom: {
    atom: () => ({
      withdrawable: mockWithdrawable,
      availableUsdc:
        mockUsdc === undefined ? mockWithdrawable : (mockUsdc ?? undefined),
      partialUsdcWithdrawable: mockPartialUsdc,
      mainDexWithdrawable: mockMainDexUsdc,
      isLoading: mockValuationLoading,
    }),
  },
  perpsAbstractionModeAtom: {
    atom: () => ({
      accountAddress: mockModeAddress,
      mode: mockMode,
      source: mockModeSource,
    }),
    get: async () => ({ accountAddress: address, mode: mockMode }),
  },
}));
jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: {
    intl: { formatMessage: ({ id }: { id: string }) => id },
    getLocale: () => 'en-US',
    onLocaleChange: () => () => {},
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    perp: { hyperliquid: new Proxy({}, { get: () => jest.fn() }) },
  },
}));

const params: IWithdrawParams = {
  userAccountId: 'wallet-a',
  userAddress: address,
  destinationId: 'arbitrum',
  amount: '10',
  expectedRoute: 'bridge',
  expectedReserve: '0.01',
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const flush = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

describe('USDC withdrawal emergency policy', () => {
  let service: ServiceHyperliquidExchange;
  const previousScope = globalThis.$onekeyIsInBackground;
  beforeEach(() => {
    globalThis.$onekeyIsInBackground = true;
    jest.clearAllMocks();
    clearUsdcWithdrawFeeCacheForTest();
    Object.assign(mockActiveAccount, {
      accountId: 'wallet-a',
      accountAddress: address,
    });
    mockWithdrawable = '10.01';
    mockDisplayCache = undefined;
    mockModeAddress = address;
    mockUsdc = undefined;
    mockPartialUsdc = undefined;
    mockMainDexUsdc = undefined;
    mockModeSource = 'live';
    mockMode = 'unifiedAccount';
    fetchUserAbstraction.mockReset().mockResolvedValue(undefined);
    mockValuationLoading = false;
    signingGuard = undefined;
    lastDestination = 'optimism';
    [
      withdraw3,
      sendAsset,
      sendToEvmWithData,
      getAddress,
      proxyRPCCall,
      refreshConfig,
    ].forEach((mock) => mock.mockReset());
    preTransferCheck
      .mockReset()
      .mockResolvedValue({ fee: '0', isSanctioned: false });
    refreshConfig.mockResolvedValue({ data: { referrerConfig: {} } });
    policy.withdrawChannel = undefined;
    getAddress.mockResolvedValue(address);
    proxyRPCCall.mockResolvedValue(['0x30d40']);
    withdraw3.mockResolvedValue({
      status: 'ok',
      response: { type: 'default' },
    });
    sendAsset.mockResolvedValue({
      status: 'ok',
      response: { type: 'default' },
    });
    sendToEvmWithData.mockResolvedValue({
      status: 'ok',
      response: { type: 'default' },
    });
    jest.mocked(getUsdcWithdrawRoute).mockResolvedValue('cctp');
    jest.mocked(getLiveUsdcWithdrawRoute).mockResolvedValue('cctp');
    service = new ServiceHyperliquidExchange({
      backgroundApi: {
        serviceHyperliquid: {
          updatePerpsConfigByServerSilently: refreshConfig,
          fetchUserAbstraction,
        },
        serviceHyperliquidWallet: {
          getOnekeyWallet: async ({
            assertBeforeSign,
          }: {
            assertBeforeSign?: () => void;
          }) => {
            signingGuard = assertBeforeSign;
            return { getAddress };
          },
        },
        serviceDApp: { proxyRPCCall },
      } as unknown as IBackgroundApi,
    });
  });
  afterEach(() => {
    globalThis.$onekeyIsInBackground = previousScope;
  });

  it('stops before sending when the active account changes during a live check', async () => {
    const reserve = deferred<{ fee: string; isSanctioned: boolean }>();
    preTransferCheck.mockReturnValueOnce(reserve.promise);
    const pending = service.withdraw({ ...params, destinationId: 'hyperevm' });
    await flush();
    expect(preTransferCheck).toHaveBeenCalledTimes(1);
    mockActiveAccount.accountId = 'wallet-b';
    reserve.resolve({ fee: '0', isSanctioned: false });
    await expect(pending).rejects.toThrow();
    expect(sendAsset).not.toHaveBeenCalled();
  });

  describe.each(['hyperevm', 'arbitrum'] as const)(
    '%s withdrawal balance',
    (destinationId) => {
      const request: IWithdrawParams = {
        ...params,
        destinationId,
        expectedRoute: destinationId === 'arbitrum' ? 'cctp' : undefined,
        expectedCctpFee: destinationId === 'arbitrum' ? '0.2' : undefined,
      };
      const send = destinationId === 'hyperevm' ? sendAsset : sendToEvmWithData;

      it('rechecks the balance after preflight and allows a retry at the new limit', async () => {
        const reserve = deferred<{ fee: string; isSanctioned: boolean }>();
        preTransferCheck.mockReturnValueOnce(reserve.promise);
        const pending = service.withdraw(request);
        await flush();
        expect(preTransferCheck).toHaveBeenCalledTimes(1);
        mockWithdrawable = '3.01';
        reserve.resolve({ fee: '0.01', isSanctioned: false });
        await expect(pending).rejects.toThrow();
        await expect(
          service.withdraw({ ...request, amount: '3.000001' }),
        ).rejects.toThrow();
        expect(sendAsset).not.toHaveBeenCalled();
        expect(sendToEvmWithData).not.toHaveBeenCalled();
        expect(withdraw3).not.toHaveBeenCalled();

        await service.withdraw({ ...request, amount: '3' });
        expect(send).toHaveBeenCalledTimes(1);
        expect(send).toHaveBeenCalledWith(
          expect.objectContaining({ amount: '3', sourceDex: 'spot' }),
        );
        expect(signingGuard).toBeDefined();
        expect(() => signingGuard?.()).not.toThrow();
      });

      it('allows a known withdrawable amount while other assets are still being valued', async () => {
        mockValuationLoading = true;
        await service.withdraw(request);
        expect(send).toHaveBeenCalledTimes(1);
      });

      it.each([
        ['unifiedAccount', 'spot'],
        ['portfolioMargin', 'spot'],
        ['disabled', 'perp'],
        ['dexAbstraction', 'perp'],
      ] as const)(
        'requires a live balance for %s even after a mode refresh',
        async (mode, source) => {
          mockMode = mode;
          mockDisplayCache = source;
          await expect(service.withdraw(request)).rejects.toThrow();
          expect(send).not.toHaveBeenCalled();
          mockDisplayCache = source === 'spot' ? 'perp' : 'spot';
          mockWithdrawable = '3.01';
          mockMainDexUsdc = mode === 'disabled' ? '3.01' : '0';
          await expect(service.withdraw(request)).rejects.toThrow();
          await service.withdraw({ ...request, amount: '3' });
          expect(send).toHaveBeenCalledTimes(1);
          mockDisplayCache = source;
          expect(() => signingGuard?.()).toThrow();
        },
      );

      it('refreshes a live mode belonging to a different address', async () => {
        mockModeAddress = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
        fetchUserAbstraction.mockImplementationOnce(async () => {
          mockModeAddress = address;
          return mockMode;
        });
        await service.withdraw(request);
        expect(fetchUserAbstraction).toHaveBeenCalledWith(address);
        expect(send).toHaveBeenCalledTimes(1);
      });

      it('recovers a missing source mode before preparing the wallet', async () => {
        mockMode = undefined;
        fetchUserAbstraction.mockImplementationOnce(async () => {
          mockMode = 'unifiedAccount';
          return mockMode;
        });
        await service.withdraw(request);
        expect(fetchUserAbstraction).toHaveBeenCalledWith(address);
        expect(send).toHaveBeenCalledTimes(1);
      });

      it('withdraws only confirmed USDC across collateral types, including at signing', async () => {
        mockMode = 'disabled';
        mockUsdc = null;
        await expect(service.withdraw(request)).rejects.toThrow();
        mockUsdc = '3.01';
        mockMainDexUsdc = '3.01';
        await expect(service.withdraw(request)).rejects.toThrow();
        expect(send).not.toHaveBeenCalled();
        await service.withdraw({ ...request, amount: '3' });
        expect(send).toHaveBeenCalledTimes(1);
        expect(signingGuard).toBeDefined();
        expect(() => signingGuard?.()).not.toThrow();
        mockUsdc = '3';
        mockMainDexUsdc = '3';
        expect(() => signingGuard?.()).toThrow();
      });

      it('keeps the main DEX limit when metadata completes during signing', async () => {
        mockMode = 'disabled';
        mockUsdc = null;
        mockPartialUsdc = '100';
        mockMainDexUsdc = '100';
        await service.withdraw(request);
        expect(signingGuard).toBeDefined();
        expect(() => signingGuard?.()).not.toThrow();

        mockPartialUsdc = undefined;
        mockUsdc = '20';
        mockMainDexUsdc = '0';
        expect(() => signingGuard?.()).toThrow(
          ETranslations.earn_insufficient_balance,
        );
        await expect(service.withdraw(request)).rejects.toThrow(
          ETranslations.earn_insufficient_balance,
        );
        expect(send).toHaveBeenCalledTimes(1);
        mockMainDexUsdc = '10.01';
        mockUsdc = '30.01';
        await service.withdraw(request);
        expect(send).toHaveBeenCalledTimes(2);
      });

      it('reserves the fee against only the confirmed USDC in a partial summary', async () => {
        mockMode = 'disabled';
        mockUsdc = null;
        mockPartialUsdc = '0';
        mockMainDexUsdc = '0';
        mockWithdrawable = '23';
        await expect(service.withdraw(request)).rejects.toThrow(
          ETranslations.earn_insufficient_balance,
        );
        mockPartialUsdc = '100';
        mockMainDexUsdc = '100';
        mockWithdrawable = '120';
        mockDisplayCache = 'perp';
        await expect(service.withdraw(request)).rejects.toThrow(
          ETranslations.global_unknown_error_retry_message,
        );
        mockDisplayCache = undefined;
        await expect(
          service.withdraw({ ...request, amount: '99.990001' }),
        ).rejects.toThrow(ETranslations.earn_insufficient_balance);
        expect(send).not.toHaveBeenCalled();
        await service.withdraw(request);
        expect(send).toHaveBeenCalledWith(
          expect.objectContaining({ amount: '10', sourceDex: '' }),
        );
        mockPartialUsdc = '10.01';
        mockMainDexUsdc = '10.01';
        expect(() => signingGuard?.()).not.toThrow();
        mockPartialUsdc = '10';
        mockMainDexUsdc = '10';
        expect(() => signingGuard?.()).toThrow(
          ETranslations.earn_insufficient_balance,
        );
      });

      it('retries an unconfirmed mode even if the previous attempt restored cached data', async () => {
        mockMode = undefined;
        fetchUserAbstraction.mockImplementationOnce(async () => {
          mockMode = 'disabled';
          mockModeSource = 'cache';
          return undefined;
        });
        await expect(service.withdraw(request)).rejects.toThrow();
        await expect(service.withdraw(request)).rejects.toThrow();
        expect(getAddress).not.toHaveBeenCalled();
        fetchUserAbstraction.mockImplementationOnce(async () => {
          mockMode = 'unifiedAccount';
          mockModeSource = 'live';
          return mockMode;
        });
        await service.withdraw(request);
        expect(fetchUserAbstraction).toHaveBeenCalledTimes(3);
        expect(send).toHaveBeenCalledTimes(1);
        mockModeSource = 'cache';
        expect(() => signingGuard?.()).toThrow(
          ETranslations.global_unknown_error_retry_message,
        );
        mockActiveAccount.accountId = 'wallet-b';
        expect(() => signingGuard?.()).toThrow(
          ETranslations.active_trading_account_changed__msg,
        );
      });

      it('asks for a retry when the same mode falls back to cache during the live check', async () => {
        preTransferCheck.mockImplementationOnce(async () => {
          mockModeSource = 'cache';
          return { fee: '0', isSanctioned: false };
        });
        await expect(service.withdraw(request)).rejects.toThrow(
          ETranslations.global_unknown_error_retry_message,
        );
        expect(send).not.toHaveBeenCalled();
      });

      it('rejects an unknown or changed source mode before signing', async () => {
        mockMode = undefined;
        await expect(service.withdraw(request)).rejects.toThrow();
        expect(send).not.toHaveBeenCalled();
        mockMode = 'unifiedAccount';
        send.mockImplementationOnce(async () => {
          mockMode = 'disabled';
          signingGuard?.();
        });
        await expect(service.withdraw(request)).rejects.toThrow(
          ETranslations.active_trading_account_changed__msg,
        );
      });

      it('stops signing if the balance drops after dispatch', async () => {
        send.mockImplementationOnce(async () => {
          mockWithdrawable = '3.01';
          signingGuard?.();
          return { status: 'ok', response: { type: 'default' } };
        });
        await expect(service.withdraw(request)).rejects.toThrow();
        expect(send).toHaveBeenCalledTimes(1);
        expect(withdraw3).not.toHaveBeenCalled();
      });
    },
  );

  it.each([false, true])(
    'preserves the complete bridge balance (forced: %s)',
    async (forced) => {
      if (forced) policy.withdrawChannel = 'legacy';
      jest.mocked(getLiveUsdcWithdrawRoute).mockResolvedValue('bridge');
      mockMode = 'disabled';
      mockUsdc = '20';
      mockMainDexUsdc = '0';
      await service.withdraw(params);
      expect(withdraw3).toHaveBeenCalledTimes(1);
      expect(() => signingGuard?.()).not.toThrow();
    },
  );

  it('uses the confirmed partial balance without a gas reserve on the bridge', async () => {
    policy.withdrawChannel = 'legacy';
    mockMode = 'disabled';
    mockUsdc = null;
    mockPartialUsdc = '10';
    await service.withdraw(params);
    expect(withdraw3).toHaveBeenCalledWith({
      amount: '10',
      destination: address,
    });
    mockPartialUsdc = '9.99';
    expect(() => signingGuard?.()).toThrow(
      ETranslations.earn_insufficient_balance,
    );
  });

  it('waits for the same account mode on the legacy bridge and rechecks its balance', async () => {
    policy.withdrawChannel = 'legacy';
    mockMode = undefined;
    const mode = deferred<string>();
    fetchUserAbstraction.mockReturnValueOnce(mode.promise);
    const pending = service.withdraw(params);
    await flush();
    expect(fetchUserAbstraction).toHaveBeenCalledWith(address);
    expect(getAddress).not.toHaveBeenCalled();
    mockMode = 'disabled';
    mockWithdrawable = '3';
    mode.resolve(mockMode);
    await expect(pending).rejects.toThrow();
    expect(withdraw3).not.toHaveBeenCalled();

    mockMode = undefined;
    fetchUserAbstraction.mockImplementationOnce(async () => {
      mockMode = 'disabled';
      return mockMode;
    });
    await service.withdraw({ ...params, amount: '3' });
    expect(withdraw3).toHaveBeenCalledTimes(1);
    expect(withdraw3).toHaveBeenCalledWith({
      destination: address,
      amount: '3',
    });
    expect(preTransferCheck).not.toHaveBeenCalled();
    mockMode = 'unifiedAccount';
    expect(() => signingGuard?.()).toThrow();
  });

  it.each(['unknown', 'switch', 'cache'])(
    'does not prepare the wallet for a failed legacy mode check: %s',
    async (reason) => {
      policy.withdrawChannel = 'legacy';
      mockMode = undefined;
      fetchUserAbstraction.mockImplementationOnce(async () => {
        if (reason === 'switch') mockActiveAccount.accountId = 'wallet-b';
        if (reason !== 'unknown') mockMode = 'disabled';
        return reason === 'switch' ? mockMode : undefined;
      });
      await expect(service.withdraw(params)).rejects.toThrow();
      expect(fetchUserAbstraction).toHaveBeenCalledTimes(1);
      expect(getAddress).not.toHaveBeenCalled();
      expect(withdraw3).not.toHaveBeenCalled();
    },
  );

  it('rejects a stale bridge form and checks the active address across signing', async () => {
    policy.withdrawChannel = 'legacy';
    mockActiveAccount.accountId = 'wallet-b';
    await expect(service.withdraw(params)).rejects.toThrow();
    expect(withdraw3).not.toHaveBeenCalled();
    mockActiveAccount.accountId = 'wallet-a';
    await service.withdraw(params);
    expect(signingGuard).toBeDefined();
    expect(() => signingGuard?.()).not.toThrow();
    mockActiveAccount.accountAddress = `0x${'b'.repeat(40)}`;
    expect(() => signingGuard?.()).toThrow();
  });

  it('overlaps live checks but waits for the verified wallet before checking its reserve', async () => {
    const config = deferred<object>();
    const route = deferred<'cctp'>();
    const quote = deferred<string[]>();
    const signer = deferred<string>();
    const reserve = deferred<{ fee: string; isSanctioned: boolean }>();
    refreshConfig.mockReturnValueOnce(config.promise);
    jest.mocked(getLiveUsdcWithdrawRoute).mockReturnValueOnce(route.promise);
    proxyRPCCall.mockReturnValueOnce(quote.promise);
    getAddress.mockReturnValueOnce(signer.promise);
    preTransferCheck.mockReturnValueOnce(reserve.promise);
    const pending = service.withdraw({
      ...params,
      expectedRoute: 'cctp',
      expectedCctpFee: '0.2',
    });
    await flush();
    expect(refreshConfig).toHaveBeenCalledWith({ ignoreCache: true });
    expect(getLiveUsdcWithdrawRoute).toHaveBeenCalledTimes(1);
    expect(proxyRPCCall).toHaveBeenCalledTimes(1);
    expect(getAddress).toHaveBeenCalledTimes(1);
    expect(preTransferCheck).not.toHaveBeenCalled();
    signer.resolve(address);
    await flush();
    expect(preTransferCheck).toHaveBeenCalledWith(
      expect.objectContaining({ source: address }),
    );
    quote.resolve(['0x30d40']);
    route.resolve('cctp');
    reserve.resolve({ fee: '0', isSanctioned: false });
    await flush();
    expect(sendToEvmWithData).not.toHaveBeenCalled();
    config.resolve({});
    await pending;
    expect(sendToEvmWithData).toHaveBeenCalledTimes(1);
    expect(withdraw3).not.toHaveBeenCalled();
  });

  it('blocks a late emergency policy even when all CCTP checks have succeeded', async () => {
    const config = deferred<object>();
    refreshConfig.mockReturnValueOnce(config.promise);
    const pending = service.withdraw({
      ...params,
      destinationId: 'optimism',
      expectedRoute: 'cctp',
      expectedCctpFee: '0.2',
    });
    await flush();
    expect(proxyRPCCall).toHaveBeenCalledTimes(1);
    expect(preTransferCheck).toHaveBeenCalledTimes(1);
    policy.withdrawChannel = 'legacy';
    config.resolve({});
    await expect(pending).rejects.toThrow('Withdrawal route changed');
    expect(sendToEvmWithData).not.toHaveBeenCalled();
    expect(withdraw3).not.toHaveBeenCalled();
  });

  it('does not send an unexpected wallet address to preTransferCheck', async () => {
    getAddress.mockResolvedValueOnce(
      '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    );
    await expect(
      service.withdraw({
        ...params,
        destinationId: 'base',
        expectedRoute: 'cctp',
        expectedCctpFee: '0.2',
      }),
    ).rejects.toThrow();
    expect(preTransferCheck).not.toHaveBeenCalled();
    expect(sendToEvmWithData).not.toHaveBeenCalled();
  });

  it('rejects a changed or unavailable live fee after the other checks pass', async () => {
    const request = {
      ...params,
      expectedRoute: 'cctp' as const,
      expectedCctpFee: '0.2',
    };
    proxyRPCCall.mockResolvedValueOnce(['0x61a80']);
    await expect(service.withdraw(request)).rejects.toThrow(
      'Withdrawal fee changed',
    );
    proxyRPCCall.mockRejectedValueOnce(new Error('fee unavailable'));
    await expect(service.withdraw(request)).rejects.toThrow('fee unavailable');
    expect(sendToEvmWithData).not.toHaveBeenCalled();
    expect(withdraw3).not.toHaveBeenCalled();
  });

  it('reports an Arbitrum route failure before a speculative fee failure', async () => {
    jest
      .mocked(getLiveUsdcWithdrawRoute)
      .mockRejectedValueOnce(new Error('route unavailable'));
    proxyRPCCall.mockRejectedValueOnce(new Error('fee unavailable'));
    await expect(
      service.withdraw({
        ...params,
        expectedRoute: 'cctp',
        expectedCctpFee: '0.2',
      }),
    ).rejects.toThrow('route unavailable');
    expect(sendToEvmWithData).not.toHaveBeenCalled();
    expect(withdraw3).not.toHaveBeenCalled();
  });

  it('runs only the reserve and policy checks for HyperEVM', async () => {
    const reserve = deferred<{ fee: string; isSanctioned: boolean }>();
    preTransferCheck.mockReturnValueOnce(reserve.promise);
    const pending = service.withdraw({
      ...params,
      destinationId: 'hyperevm',
      expectedRoute: undefined,
    });
    await flush();
    expect(refreshConfig).toHaveBeenCalledTimes(1);
    expect(preTransferCheck).toHaveBeenCalledTimes(1);
    expect(getLiveUsdcWithdrawRoute).not.toHaveBeenCalled();
    expect(proxyRPCCall).not.toHaveBeenCalled();
    expect(sendAsset).not.toHaveBeenCalled();
    reserve.resolve({ fee: '0', isSanctioned: false });
    await pending;
    expect(sendAsset).toHaveBeenCalledTimes(1);
  });

  it('shares the last network quote and account reserve but checks both live before signing', async () => {
    await service.preloadUsdcWithdrawal({ accountAddress: address });
    expect(proxyRPCCall).toHaveBeenCalledTimes(1);
    expect(preTransferCheck).toHaveBeenCalledTimes(1);
    expect(getAddress).not.toHaveBeenCalled();
    await service.getUsdcWithdrawReserve({ userAccountId: 'wallet-a' });
    expect(preTransferCheck).toHaveBeenCalledTimes(1);
    await service.getUsdcWithdrawFee({ destinationId: 'optimism' });
    expect(proxyRPCCall).toHaveBeenCalledTimes(1);
    await service.withdraw({
      ...params,
      destinationId: 'optimism',
      expectedRoute: 'cctp',
      expectedCctpFee: '0.2',
    });
    expect(refreshConfig).toHaveBeenLastCalledWith({ ignoreCache: true });
    expect(getLiveUsdcWithdrawRoute).not.toHaveBeenCalled();
    expect(proxyRPCCall).toHaveBeenCalledTimes(2);
    expect(preTransferCheck).toHaveBeenCalledTimes(2);
    expect(sendToEvmWithData).toHaveBeenCalledTimes(1);
  });

  it('drops a warm preview on live rejection and after a completed transfer', async () => {
    lastDestination = 'hyperevm';
    await service.preloadUsdcWithdrawal({ accountAddress: address });
    const request = { ...params, destinationId: 'hyperevm' as const };
    preTransferCheck.mockResolvedValueOnce({ fee: '0', isSanctioned: true });
    await expect(service.withdraw(request)).rejects.toThrow();
    expect(sendAsset).not.toHaveBeenCalled();
    await service.getUsdcWithdrawReserve({ userAccountId: 'wallet-a' });
    expect(preTransferCheck).toHaveBeenCalledTimes(3);
    await service.withdraw(request);
    expect(sendAsset).toHaveBeenCalledTimes(1);
    await service.getUsdcWithdrawReserve({ userAccountId: 'wallet-a' });
    expect(preTransferCheck).toHaveBeenCalledTimes(5);
  });

  it('shares pending previews, but a live fee change supersedes a late preload', async () => {
    const pending = deferred<{ fee: string; isSanctioned: boolean }>();
    preTransferCheck.mockReturnValueOnce(pending.promise);
    const preload = service.preloadUsdcWithdrawal({ accountAddress: address });
    await flush();
    expect(proxyRPCCall).toHaveBeenCalledTimes(1);
    expect(preTransferCheck).toHaveBeenCalledTimes(1);
    const read = () =>
      service.getUsdcWithdrawReserve({ userAccountId: 'wallet-a' });
    const preview = read();
    await flush();
    expect(preTransferCheck).toHaveBeenCalledTimes(1);
    preTransferCheck.mockResolvedValueOnce({ fee: '1', isSanctioned: false });
    await expect(
      service.withdraw({ ...params, destinationId: 'hyperevm' }),
    ).rejects.toThrow('Withdrawal fee changed');
    expect(sendAsset).not.toHaveBeenCalled();
    pending.resolve({ fee: '0', isSanctioned: false });
    await Promise.all([preload, preview]);
    await expect(read()).resolves.toMatchObject({ reserve: '1' });
    expect(preTransferCheck).toHaveBeenCalledTimes(2);
  });

  it('skips stale account preloads and warms only the reserve for HyperEVM', async () => {
    lastDestination = 'hyperevm';
    await service.preloadUsdcWithdrawal({
      accountAddress: `0x${'b'.repeat(40)}`,
    });
    expect(preTransferCheck).not.toHaveBeenCalled();
    await service.preloadUsdcWithdrawal({ accountAddress: address });
    expect(preTransferCheck).toHaveBeenCalledTimes(1);
    expect(proxyRPCCall).not.toHaveBeenCalled();
    expect(getUsdcWithdrawRoute).not.toHaveBeenCalled();
  });

  it('skips fee and reserve prefetch under legacy, bridge and unknown route', async () => {
    lastDestination = 'arbitrum';
    policy.withdrawChannel = 'legacy';
    await service.preloadUsdcWithdrawal({ accountAddress: address });
    expect(getUsdcWithdrawRoute).not.toHaveBeenCalled();
    policy.withdrawChannel = undefined;
    jest
      .mocked(getUsdcWithdrawRoute)
      .mockResolvedValueOnce('bridge')
      .mockResolvedValueOnce(undefined);
    await service.preloadUsdcWithdrawal({ accountAddress: address });
    await service.preloadUsdcWithdrawal({ accountAddress: address });
    expect(proxyRPCCall).not.toHaveBeenCalled();
    expect(preTransferCheck).not.toHaveBeenCalled();
  });

  it.each([
    ['optimism', 2],
    ['base', 6],
    ['ethereum', 0],
    ['avalanche', 1],
  ] as const)(
    'keeps %s on CCTP during preload, preview and signing even if HL prefers the bridge',
    async (destinationId, domain) => {
      lastDestination = destinationId;
      jest.mocked(getUsdcWithdrawRoute).mockResolvedValue('bridge');
      jest.mocked(getLiveUsdcWithdrawRoute).mockResolvedValue('bridge');
      await service.preloadUsdcWithdrawal();
      expect(proxyRPCCall).toHaveBeenCalledTimes(1);
      await expect(
        service.getUsdcWithdrawRoute({ destinationId }),
      ).resolves.toBe('cctp');
      expect(refreshConfig).toHaveBeenCalledWith({ ignoreCache: false });
      await service.withdraw({
        ...params,
        destinationId,
        expectedRoute: 'cctp',
        expectedCctpFee: '0.2',
      });
      expect(sendToEvmWithData).toHaveBeenCalledWith(
        expect.objectContaining({ destinationChainId: domain }),
      );
      expect(withdraw3).not.toHaveBeenCalled();
      expect(getUsdcWithdrawRoute).not.toHaveBeenCalled();
      expect(getLiveUsdcWithdrawRoute).not.toHaveBeenCalled();
      expect(proxyRPCCall).toHaveBeenCalledTimes(2);
      expect(preTransferCheck).toHaveBeenCalledTimes(1);
      await expect(
        service.withdraw({ ...params, destinationId }),
      ).rejects.toThrow('Withdrawal route changed');
      expect(withdraw3).not.toHaveBeenCalled();
      expect(sendToEvmWithData).toHaveBeenCalledTimes(1);
    },
  );

  it('uses the live Arbitrum bridge and rejects a stale CCTP confirmation', async () => {
    jest.mocked(getLiveUsdcWithdrawRoute).mockResolvedValue('bridge');
    await expect(
      service.withdraw({
        ...params,
        expectedRoute: 'cctp',
        expectedCctpFee: '0.2',
      }),
    ).rejects.toThrow('Withdrawal route changed');
    expect(withdraw3).not.toHaveBeenCalled();
    // The stale CCTP form started its read-only checks alongside the route.
    expect(proxyRPCCall).toHaveBeenCalledTimes(1);
    expect(preTransferCheck).toHaveBeenCalledTimes(1);
    proxyRPCCall.mockClear();
    preTransferCheck.mockClear();
    await service.withdraw(params);
    expect(getLiveUsdcWithdrawRoute).toHaveBeenCalledTimes(2);
    expect(withdraw3).toHaveBeenCalledTimes(1);
    expect(sendToEvmWithData).not.toHaveBeenCalled();
    expect(proxyRPCCall).not.toHaveBeenCalled();
    expect(preTransferCheck).not.toHaveBeenCalled();
  });

  it('starts the normal route lookup while policy is pending and honors an emergency switch', async () => {
    let finish!: (value: object) => void;
    refreshConfig.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const pending = service.getUsdcWithdrawRoute({ forceRefresh: false });
    await flush();
    expect(refreshConfig).toHaveBeenCalledWith({ ignoreCache: false });
    expect(getUsdcWithdrawRoute).toHaveBeenCalledWith(
      expect.objectContaining({ requireConfirmed: true, forceRefresh: false }),
    );
    policy.withdrawChannel = 'legacy';
    finish({});
    await expect(pending).resolves.toBe('bridge');
  });

  it.each([undefined, 'cctp'] as const)(
    'follows Hyperliquid when the switch is %s',
    async (value) => {
      policy.withdrawChannel = value;
      await expect(
        service.getUsdcWithdrawRoute({ forceRefresh: true }),
      ).resolves.toBe('cctp');
      expect(refreshConfig).toHaveBeenCalledWith({ ignoreCache: true });
    },
  );

  it.each(['cctp', 'legacy'] as const)(
    'blocks signing when refreshing the cached %s policy fails',
    async (withdrawChannel) => {
      policy.withdrawChannel = withdrawChannel;
      refreshConfig.mockResolvedValue(undefined);
      await expect(
        service.withdraw({
          ...params,
          expectedRoute: withdrawChannel === 'legacy' ? 'bridge' : 'cctp',
          expectedCctpFee: '0.2',
        }),
      ).rejects.toThrow('Unable to refresh withdrawal configuration');
      expect(getAddress).toHaveBeenCalledTimes(1);
      expect(withdraw3).not.toHaveBeenCalled();
      expect(sendAsset).not.toHaveBeenCalled();
      expect(sendToEvmWithData).not.toHaveBeenCalled();
    },
  );

  it('displays and submits the bridge without any CCTP dependency', async () => {
    policy.withdrawChannel = 'legacy';
    await expect(
      service.getUsdcWithdrawRoute({ forceRefresh: true }),
    ).resolves.toBe('bridge');
    await service.withdraw(params);
    expect(withdraw3).toHaveBeenCalledWith({
      amount: '10',
      destination: address,
    });
    expect(getUsdcWithdrawRoute).not.toHaveBeenCalled();
    expect(getLiveUsdcWithdrawRoute).not.toHaveBeenCalled();
    expect(proxyRPCCall).not.toHaveBeenCalled();
    expect(preTransferCheck).not.toHaveBeenCalled();
    expect(sendAsset).not.toHaveBeenCalled();
    expect(sendToEvmWithData).not.toHaveBeenCalled();
  });

  it.each(['base', 'ethereum', 'optimism', 'avalanche', 'hyperevm'] as const)(
    'rejects a stale %s form under the override',
    async (destinationId) => {
      policy.withdrawChannel = 'legacy';
      await expect(
        service.withdraw({
          ...params,
          destinationId,
          expectedRoute: destinationId === 'hyperevm' ? undefined : 'cctp',
          expectedCctpFee: '0.2',
        }),
      ).rejects.toThrow('Withdrawal route changed');
      expect(withdraw3).not.toHaveBeenCalled();
      expect(sendAsset).not.toHaveBeenCalled();
      expect(sendToEvmWithData).not.toHaveBeenCalled();
    },
  );

  it('does not charge the bridge fee against a CCTP confirmation', async () => {
    policy.withdrawChannel = 'legacy';
    await expect(
      service.withdraw({ ...params, expectedRoute: 'cctp' }),
    ).rejects.toThrow('Withdrawal route changed');
    expect(withdraw3).not.toHaveBeenCalled();
  });

  it('restores live CCTP routing and fee checks after the override is removed', async () => {
    policy.withdrawChannel = 'cctp';
    await expect(service.withdraw(params)).rejects.toThrow(
      'Withdrawal route changed',
    );
    await service.withdraw({
      ...params,
      expectedRoute: 'cctp',
      expectedCctpFee: '0.2',
    });
    expect(preTransferCheck).toHaveBeenCalledWith(
      expect.objectContaining({ source: address }),
    );
    expect(proxyRPCCall).toHaveBeenCalled();
    expect(sendToEvmWithData).toHaveBeenCalledWith(
      expect.objectContaining({ amount: '10', sourceDex: 'spot' }),
    );
    expect(withdraw3).not.toHaveBeenCalled();
  });

  it.each(['hyperevm', 'arbitrum'] as const)(
    'validates the current reserve before signing for %s',
    async (destinationId) => {
      const request = {
        ...params,
        destinationId,
        expectedRoute: 'cctp' as const,
        expectedCctpFee: '0.2',
      };
      for (const response of [
        { fee: '0', isSanctioned: true },
        { fee: 'invalid', isSanctioned: false },
      ]) {
        preTransferCheck.mockResolvedValueOnce(response);
        await expect(service.withdraw(request)).rejects.toThrow();
      }
      preTransferCheck.mockResolvedValueOnce({ fee: '1', isSanctioned: false });
      await expect(service.withdraw(request)).rejects.toThrow(
        'Withdrawal fee changed',
      );
      preTransferCheck.mockRejectedValueOnce(new Error('offline'));
      await expect(service.withdraw(request)).rejects.toThrow();
      expect(sendToEvmWithData).not.toHaveBeenCalled();
      expect(sendAsset).not.toHaveBeenCalled();
      expect(preTransferCheck).toHaveBeenCalledTimes(4);
      await service.withdraw({ ...request, expectedReserve: '1' });
      expect(
        destinationId === 'hyperevm' ? sendAsset : sendToEvmWithData,
      ).toHaveBeenCalledTimes(1);
    },
  );

  it('rejects a policy change during fee preparation before signing', async () => {
    proxyRPCCall.mockImplementation(async () => {
      policy.withdrawChannel = 'legacy';
      return ['0x30d40'];
    });
    await expect(
      service.withdraw({
        ...params,
        expectedRoute: 'cctp',
        expectedCctpFee: '0.2',
      }),
    ).rejects.toThrow('Withdrawal route changed');
    expect(sendToEvmWithData).not.toHaveBeenCalled();
    expect(withdraw3).not.toHaveBeenCalled();
  });

  it('rejects removal of the override during wallet preparation', async () => {
    policy.withdrawChannel = 'legacy';
    getAddress.mockImplementation(async () => {
      policy.withdrawChannel = 'cctp';
      return address;
    });
    await expect(service.withdraw(params)).rejects.toThrow(
      'Withdrawal route changed',
    );
    expect(withdraw3).not.toHaveBeenCalled();
  });

  it('does not confirm a preview if refreshing the policy fails', async () => {
    refreshConfig.mockResolvedValueOnce(undefined);
    await expect(
      service.getUsdcWithdrawRoute({ forceRefresh: true }),
    ).resolves.toBeUndefined();
    expect(getUsdcWithdrawRoute).not.toHaveBeenCalled();
  });

  it('does not let a late normal route lookup override the emergency policy', async () => {
    jest.mocked(getUsdcWithdrawRoute).mockImplementation(async () => {
      policy.withdrawChannel = 'legacy';
      return 'cctp';
    });
    await expect(service.getUsdcWithdrawRoute()).resolves.toBe('bridge');
  });

  it('does not resubmit a failed signed action on another rail', async () => {
    policy.withdrawChannel = 'legacy';
    withdraw3.mockRejectedValueOnce(new Error('network timeout'));
    await expect(service.withdraw(params)).rejects.toThrow();
    expect(withdraw3).toHaveBeenCalledTimes(1);
    expect(sendToEvmWithData).not.toHaveBeenCalled();
  });
});
