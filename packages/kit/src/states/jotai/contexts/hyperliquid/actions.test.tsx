/** @jest-environment jsdom */

import type { ReactElement, ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react';
import { Provider, createStore } from 'jotai';
import { AppState, type AppStateStatus } from 'react-native';

import { Toast } from '@onekeyhq/components';
import {
  createPerpsTestExchange,
  perpsTestSdk,
} from '@onekeyhq/kit/src/views/Perp/__fixtures__/perpsTestExchange';
import { showCloseAllPositionsDialog } from '@onekeyhq/kit/src/views/Perp/components/OrderInfoPanel/CloseAllPositionsModal';
import { showEnableTradingStepsDialog } from '@onekeyhq/kit/src/views/Perp/components/TradingPanel/modals/EnableTradingStepsDialog';
import { useFirstDepositAction } from '@onekeyhq/kit/src/views/Perp/hooks/useEnableTradingWithDepositFallback';
import { usePerpsAccountScopedPositionsState } from '@onekeyhq/kit/src/views/Perp/hooks/usePerpsAccountScopedActivePositions';
import { usePerpsResumeSnapshot } from '@onekeyhq/kit/src/views/Perp/hooks/usePerpsResumeSnapshot';
import { PerpsRootProvider } from '@onekeyhq/kit/src/views/Perp/PerpsProvider';
import {
  perpsActiveAccountAtom,
  perpsActiveAccountStatusAtom,
  perpsActiveAccountStatusInfoAtom,
  perpsActiveAssetAtom,
  perpsActiveAssetCtxAtom,
  perpsActiveAssetCtxDisplayAtom,
  perpsActiveAssetDataAtom,
  perpsActiveOrderBookOptionsAtom,
  perpsCommonConfigPersistAtom,
  perpsTradingPreferencesAtom,
  spotActiveAssetAtom,
  spotActiveAssetCtxAtom,
  spotActiveOpenOrdersAtom,
  spotAssetCtxsMapAtom,
  spotBalancesAtom,
  tradingModeAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type {
  IPerpsActiveAccountAtom,
  IPerpsActiveAccountStatusAtom,
  IPerpsActiveAssetAtom,
  IPerpsActiveOrderBookOptionsAtom,
  ISpotActiveAssetAtom,
  ISpotActiveAssetCtxAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import { CONTEXT_ATOM_COLD_START_CACHE_KEYS } from '@onekeyhq/shared/src/consts/jotaiConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  formatAssetCtx,
  formatPriceToSignificantDigits,
  formatSpotAssetCtx,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type {
  IPerpsUniverse,
  IPlaceTwapOrderParams,
} from '@onekeyhq/shared/types/hyperliquid';
import type * as HL from '@onekeyhq/shared/types/hyperliquid/sdk';
import {
  EPerpsSizeInputMode,
  ETriggerOrderType,
  type IPerpsPositionSession,
} from '@onekeyhq/shared/types/hyperliquid/types';

import { useHyperliquidActions } from './actions';
import {
  ProviderJotaiContextHyperliquid,
  activeTradeInstrumentAtom,
  effectiveOrderBookTickOptionsAtom,
  getPerpsPositionSession,
  l2BookAtom,
  orderBookTickOptionsAtom,
  perpsActiveOpenOrdersAtom,
  perpsActivePositionAtom,
  perpsActiveTwapOrdersAtom,
  perpsAllMidsAtom,
  perpsLedgerUpdatesAtom,
  tradeRouteViewStateAtom,
  tradingFormAtom,
  tradingFormEnvAtom,
} from './atoms';

type IDialogOptions = {
  onClose?: () => void;
  renderContent?: ReactNode;
};

type IDialogMockInstance = {
  close: jest.Mock<Promise<void>, []>;
  getForm: () => undefined;
  isExist: () => boolean;
};

const mockPositionStore = createStore();
jest.mock(
  '@onekeyhq/kit/src/states/jotai/utils/useJotaiContextRootStore',
  () => ({ useJotaiContextRootStore: () => mockPositionStore }),
);
const mockAcknowledgePositionSnapshot = jest
  .fn<Promise<void>, [string]>()
  .mockResolvedValue(undefined);
const mockRequestPositionSnapshot = jest.fn<
  Promise<void>,
  [IPerpsPositionSession]
>();
const mockPlaceOrderByCoin = jest.fn<
  Promise<unknown>,
  Parameters<ReturnType<typeof createPerpsTestExchange>['placeOrderByCoin']>
>();
const mockOrdersClose = jest.fn<
  Promise<unknown>,
  Parameters<ReturnType<typeof createPerpsTestExchange>['ordersClose']>
>();
const mockGetSymbolsMetaMap = jest.fn(async (_params: { coins: string[] }) => ({
  BTC: { assetId: 0 },
  ETH: { assetId: 1 },
}));
const mockGetMarketOrderReferencePrice = jest.fn(
  async (_coin: string) => '100',
);
const mockGetScopedAccountAddress = jest.fn<string | null, []>();
const mockDialogClose = jest.fn<Promise<void>, []>(async () => undefined);
const mockDialogShow = jest.fn<IDialogMockInstance, [IDialogOptions]>();
const mockRefreshHyperLiquidAgentPasswordStatus = jest.fn<
  Promise<{
    isPasswordSet: boolean;
    requiresPasswordSetupOrVerify: boolean;
  }>,
  []
>();
const mockCheckPerpsAccountStatus = jest.fn<Promise<void>, []>();
const mockSetAccountMode = jest.fn<Promise<void>, []>();
const mockLoadLedger = jest.fn<Promise<HL.IUserNonFundingLedgerUpdate[]>, []>();
const mockRefreshAccountMode = jest.fn<Promise<void>, []>();
const mockChangeActivePerpsAccount = jest.fn<
  Promise<IPerpsActiveAccountAtom>,
  []
>();
const mockPromptHyperLiquidAgentPasswordSetupOrVerify = jest.fn<
  Promise<void>,
  []
>();
const mockShowDepositWithdrawModal = jest.fn<Promise<void>, []>();
const mockShowHyperliquidTermsDialog = jest.fn<Promise<boolean>, []>();
const mockEnableTrading = jest.fn<
  Promise<IPerpsActiveAccountStatusAtom | undefined>,
  [unknown]
>();
const mockGetTwapStates = jest.fn<
  Promise<Pick<HL.IWsWebData2, 'user' | 'twapStates'> | undefined>,
  [HL.IEventWebData2Parameters]
>();
const mockAmendOrderPriceByOid = jest.fn<
  Promise<HL.IModifyResponse>,
  unknown[]
>();
const mockCancelOrder = jest.fn<Promise<unknown>, unknown[]>();
const mockGetSymbolMeta = jest.fn<
  Promise<{ assetId: number } | undefined>,
  [{ coin: string }]
>();
const mockGetTwapHistory = jest.fn<Promise<HL.ITwapHistoryRecord[]>, []>();
const mockGetTwapSliceFills = jest.fn<Promise<HL.ITwapSliceFill[]>, []>();
const mockSubmitSizedOrder = jest.fn<Promise<unknown>, [params?: unknown]>();
const mockPlaceTwapOrder = jest.fn<Promise<unknown>, [IPlaceTwapOrderParams]>();
const mockChangeActiveAsset = jest.fn<
  Promise<unknown>,
  [{ coin: string; requestId?: number; isRestoration?: boolean }]
>();
// The service's request ids, shared by the switches of every page.
let mockAssetChangeRequestId = 0;
// Rejects to make a request for one fail, as when the service cannot be
// reached.
const mockReachAssetChangeService = jest.fn<
  Promise<void> | undefined,
  [params?: { requestId: number }]
>();
// The perp asset the service holds once it is back on the last one loaded.
const mockLoadedPerpAsset = jest.fn<
  Promise<IPerpsActiveAssetAtom | undefined>,
  []
>();
type IMockRestoreParams = {
  requestId: number;
  spotAsset?: ISpotActiveAssetAtom;
  unsettledRequestIds?: readonly number[];
};
const mockRestoreActiveAssetAfterFailedChange = jest.fn<
  Promise<{
    restored: boolean;
    perpAsset: IPerpsActiveAssetAtom | undefined;
  }>,
  [IMockRestoreParams]
>();
const mockSetTradingModeForActiveAssetChange = jest.fn<
  Promise<boolean>,
  [IMockRestoreParams]
>();
type IMockClearCtxParams = {
  requestId: number;
  spotAssetCtx?: ISpotActiveAssetCtxAtom;
};
const mockClearActiveAssetCtxForActiveAssetChange = jest.fn<
  Promise<boolean>,
  [IMockClearCtxParams]
>();
type IMockOrderBookOptionsParams = {
  requestId?: number;
  options: NonNullable<IPerpsActiveOrderBookOptionsAtom>;
};
const mockSetActiveOrderBookOptions = jest.fn<
  Promise<boolean>,
  [IMockOrderBookOptionsParams]
>();
const mockGetSpotMeta = jest.fn<
  Promise<{ tokens: unknown[]; universes: HL.ISpotUniverse[] }>,
  []
>();
jest.mock('@onekeyhq/kit/src/views/Perp/hooks/usePerpsTradingUiMode', () => ({
  usePerpsTradingUiMode: () => 'simple',
}));

jest.mock('@onekeyhq/kit/src/views/Perp/PerpsProviderMirror', () => ({
  PerpsProviderMirror: ({ children }: { children: ReactNode }) => children,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Perp/PerpsAccountSelectorProviderMirror',
  () => ({
    PerpsAccountSelectorProviderMirror: ({
      children,
    }: {
      children: ReactNode;
    }) => children,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Perp/hooks/usePerpsAccountScopedCacheAddress',
  () => ({
    usePerpsAccountScopedCacheAddress: () => mockGetScopedAccountAddress(),
    useIsPerpsAccountSelectionResolved: () => true,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Perp/components/TradingGuardWrapper',
  () => ({
    TradingGuardWrapper: ({ children }: { children: ReactNode }) => children,
  }),
);

jest.mock(
  '@nktkas/hyperliquid',
  () =>
    jest.requireActual<
      typeof import('../../../../views/Perp/__fixtures__/perpsTestExchange')
    >('../../../../views/Perp/__fixtures__/perpsTestExchange')
      .perpsTestSdkModule,
);
jest.mock(
  '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/hyperLiquidApiClients',
  () => ({ hyperLiquidApiClients: {} }),
);
jest.mock('ethersV6', () => ({ ethers: {} }));

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => {
  const actual = jest.requireActual(
    '@onekeyhq/shared/src/locale/appLocale',
  ) as typeof import('@onekeyhq/shared/src/locale/appLocale');
  const appLocale = Object.create(actual.appLocale) as typeof actual.appLocale;
  appLocale.intl = {
    ...actual.appLocale.intl,
    formatMessage: ({ id }: { id?: string }) => id ?? '',
  };

  return {
    ...actual,
    appLocale,
  };
});

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual('react') as typeof import('react');

  function Container({
    children,
    onPress,
    testID,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    testID?: string;
  }) {
    return React.createElement(
      'div',
      {
        'data-testid': testID,
        onClick: onPress,
      },
      children,
    );
  }

  function Button({
    children,
    disabled,
    onPress,
    testID,
  }: {
    children?: ReactNode;
    disabled?: boolean;
    onPress?: () => void;
    testID?: string;
  }) {
    return React.createElement(
      'button',
      {
        'data-testid': testID,
        disabled,
        onClick: onPress,
        type: 'button',
      },
      children,
    );
  }

  return {
    Button,
    Checkbox: Container,
    Dialog: {
      Header: Container,
      Title: Container,
      show: (options: IDialogOptions) => mockDialogShow(options),
    },
    Icon: Container,
    SizableText: Container,
    Toast: {
      success: jest.fn(),
      loading: jest.fn(() => ({ close: jest.fn(), settle: jest.fn() })),
      error: jest.fn(),
    },
    useMedia: () => ({ md: false }),
    XStack: Container,
    YStack: Container,
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquidExchange: {
      setAbstractionWithUserWallet: () => mockSetAccountMode(),
      placeOrderByCoin: (...args: Parameters<typeof mockPlaceOrderByCoin>) =>
        mockPlaceOrderByCoin(...args),
      ordersClose: (...args: Parameters<typeof mockOrdersClose>) =>
        mockOrdersClose(...args),
      amendOrderPriceByOid: (...args: unknown[]) =>
        mockAmendOrderPriceByOid(...args),
      cancelOrder: (...args: unknown[]) => mockCancelOrder(...args),
      placeOrder: () => mockSubmitSizedOrder(),
      orderOpen: (params: unknown) => mockSubmitSizedOrder(params),
      orderTrigger: (params: unknown) => mockSubmitSizedOrder(params),
      placeSpotOrder: (params: unknown) => mockSubmitSizedOrder(params),
      placeScaleOrder: (params: unknown) => mockSubmitSizedOrder(params),
      placeTwapOrder: (params: IPlaceTwapOrderParams) =>
        mockPlaceTwapOrder(params),
    },
    serviceHyperliquid: {
      getUserNonFundingLedgerUpdates: () => mockLoadLedger(),
      refreshUserAbstractionMode: () => mockRefreshAccountMode(),
      changeActivePerpsAccount: () => mockChangeActivePerpsAccount(),
      getSymbolMeta: (params: { coin: string }) => mockGetSymbolMeta(params),
      getSymbolsMetaMap: (params: { coins: string[] }) =>
        mockGetSymbolsMetaMap(params),
      getMarketOrderReferencePrice: (coin: string) =>
        mockGetMarketOrderReferencePrice(coin),
      cancelPendingActiveAssetChange: async (params?: {
        requestId: number;
      }) => {
        await mockReachAssetChangeService(params);
        if (!params) mockAssetChangeRequestId += 1;
        return mockAssetChangeRequestId;
      },
      changeActiveAsset: (params: { coin: string; requestId?: number }) =>
        mockChangeActiveAsset(params),
      getSpotMeta: () => mockGetSpotMeta(),
      restoreActiveAssetAfterFailedChange: (params: IMockRestoreParams) =>
        mockRestoreActiveAssetAfterFailedChange(params),
      setTradingModeForActiveAssetChange: (params: IMockRestoreParams) =>
        mockSetTradingModeForActiveAssetChange(params),
      clearActiveAssetCtxForActiveAssetChange: (params: IMockClearCtxParams) =>
        mockClearActiveAssetCtxForActiveAssetChange(params),
      setActiveOrderBookOptions: (params: IMockOrderBookOptionsParams) =>
        mockSetActiveOrderBookOptions(params),
      checkPerpsAccountStatus: () => mockCheckPerpsAccountStatus(),
      enableTrading: (signing: unknown) => mockEnableTrading(signing),
      getTwapStates: (params: HL.IEventWebData2Parameters) =>
        mockGetTwapStates(params),
      getTwapHistory: () => mockGetTwapHistory(),
      getUserTwapSliceFills: () => mockGetTwapSliceFills(),
    },
    servicePassword: {
      promptHyperLiquidAgentPasswordSetupOrVerify: () =>
        mockPromptHyperLiquidAgentPasswordSetupOrVerify(),
      refreshHyperLiquidAgentPasswordStatus: () =>
        mockRefreshHyperLiquidAgentPasswordStatus(),
    },
    simpleDb: {
      perp: {
        getOrderBookTickOptions: async () => ({}),
        getPerpData: async () => ({}),
      },
    },
    serviceHyperliquidSubscription: {
      acknowledgePositionSnapshot: (confirmation: string) =>
        mockAcknowledgePositionSnapshot(confirmation),
      requestPositionSnapshot: (session: IPerpsPositionSession) =>
        mockRequestPositionSnapshot(session),
      updateSubscriptions: async () => undefined,
      recoverSubscriptionsAfterLivenessProof: async () => true,
    },
  },
}));

jest.mock('@onekeyhq/shared/src/errors/utils/errorToastUtils', () => ({
  __esModule: true,
  default: {
    toastIfError: jest.fn(),
    withErrorAutoToast: (callback: () => Promise<unknown>) => callback(),
  },
}));

jest.mock('@onekeyhq/kit/src/views/Perp/components/HyperliquidTerms', () => ({
  showHyperliquidTermsDialog: () => mockShowHyperliquidTermsDialog(),
}));

jest.mock(
  '@onekeyhq/kit/src/views/Perp/hooks/useShowDepositWithdrawModal',
  () => ({
    useShowDepositWithdrawModal: () => ({
      showDepositWithdrawModal: mockShowDepositWithdrawModal,
    }),
  }),
);

jest.mock(
  '@onekeyhq/kit/src/views/Perp/components/Guide/perpGuideData',
  () => ({
    CONTEXTUAL_ARTICLE_IDS: {
      enableTrading: 'enable-trading',
    },
    buildHelpUrl: (path: string) => path,
    openGuideUrl: jest.fn(),
  }),
);

function buildPerpsAccountStatus(
  canTrade: boolean,
): IPerpsActiveAccountStatusAtom {
  return {
    canTrade,
    canCreateAddress: false,
    accountNotSupport: false,
    accountAddress: '0xabc',
    details: {
      activatedOk: true,
      signingMode: 'agent',
      agentOk: canTrade,
      referralCodeOk: true,
      builderFeeOk: true,
      internalRebateBoundOk: true,
      abstractionOk: true,
    },
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
}

function createWrapper(store = createStore()) {
  return function Wrapper({ children }: { children?: ReactNode }) {
    return (
      <ProviderJotaiContextHyperliquid store={store}>
        {children}
      </ProviderJotaiContextHyperliquid>
    );
  };
}

beforeEach(() => {
  jest
    .spyOn(perpsCommonConfigPersistAtom, 'get')
    .mockResolvedValue({ perpConfigCommon: {} });
});

describe('account history recovery', () => {
  const user = '0xabc';
  const account = {
    accountId: null,
    indexedAccountId: null,
    deriveType: 'default',
    accountAddress: user,
  } satisfies IPerpsActiveAccountAtom;
  function setup() {
    const store = createStore();
    const active = jest
      .spyOn(perpsActiveAccountAtom, 'get')
      .mockResolvedValue(account);
    const { result } = renderHook(useHyperliquidActions, {
      wrapper: createWrapper(store),
    });
    const actions = result.current.current;
    return {
      active,
      actions,
      store,
      state: () => store.get(perpsLedgerUpdatesAtom()),
      load: () => actions.loadLedgerUpdatesByRest(),
      receive: (isSnapshot: boolean) =>
        actions.updateLedgerUpdates({
          user,
          isSnapshot: isSnapshot ? true : undefined,
          nonFundingLedgerUpdates: [],
        }),
    };
  }
  afterEach(() => {
    jest.restoreAllMocks();
    mockLoadLedger.mockReset();
    mockChangeActivePerpsAccount.mockReset();
  });

  it.each(['retry', 'snapshot'])(
    'keeps a timeout distinct from empty history until a successful %s',
    async (recovery) => {
      const { state, load, receive } = setup();
      mockLoadLedger
        .mockRejectedValueOnce(new Error('timeout'))
        .mockResolvedValue([]);
      await load();
      expect(state()).toMatchObject({ isError: true, isLoaded: false });
      await receive(false);
      expect(state()).toMatchObject({ isError: true, isLoaded: false });
      if (recovery === 'retry') {
        await Promise.all([load(), load()]);
        expect(mockLoadLedger).toHaveBeenCalledTimes(2);
      } else {
        await receive(true);
      }
      expect(state().isError).toBeFalsy();
      expect(state()).toMatchObject({ isLoaded: true, updates: [] });
    },
  );

  it('keeps a successful snapshot when an earlier request fails', async () => {
    const { state, load, receive } = setup();
    const response = Promise.withResolvers<HL.IUserNonFundingLedgerUpdate[]>();
    mockLoadLedger.mockReturnValueOnce(response.promise);
    const pending = load();
    await waitFor(() => expect(mockLoadLedger).toHaveBeenCalled());
    await receive(true);
    response.reject(new Error('timeout'));
    await pending;
    expect(state().isError).toBeFalsy();
    expect(state().isLoaded).toBe(true);
  });

  it('allows a fresh request after returning to the account that finished off screen', async () => {
    const { state, active, load } = setup();
    const response = Promise.withResolvers<HL.IUserNonFundingLedgerUpdate[]>();
    mockLoadLedger.mockReturnValueOnce(response.promise).mockResolvedValue([]);
    const pending = load();
    await waitFor(() => expect(mockLoadLedger).toHaveBeenCalled());
    active.mockResolvedValue({ ...account, accountAddress: '0xdef' });
    response.resolve([]);
    await pending;
    active.mockResolvedValue(account);
    await load();
    expect(mockLoadLedger).toHaveBeenCalledTimes(2);
    expect(state().isLoaded).toBe(true);
  });

  it.each([false, true])(
    'preserves a new account request across selection cleanup (positions cached=%s)',
    async (cached) => {
      const { state, active, actions, store, load } = setup();
      const selected = Promise.withResolvers<IPerpsActiveAccountAtom>();
      const response =
        Promise.withResolvers<HL.IUserNonFundingLedgerUpdate[]>();
      active.mockResolvedValue({ ...account, accountAddress: '0xdef' });
      jest.spyOn(spotActiveOpenOrdersAtom, 'get').mockResolvedValue({
        accountAddress: undefined,
        openOrders: [],
      });
      jest.spyOn(spotBalancesAtom, 'set').mockResolvedValue(undefined);
      jest.spyOn(spotActiveOpenOrdersAtom, 'set').mockResolvedValue(undefined);
      jest.spyOn(perpsActiveAssetDataAtom, 'set').mockResolvedValue(undefined);
      mockGetTwapStates.mockResolvedValue(undefined);
      mockChangeActivePerpsAccount.mockReturnValueOnce(selected.promise);
      mockLoadLedger.mockReturnValueOnce(response.promise);
      const selection = actions.changeActivePerpsAccount({
        accountId: null,
        walletId: null,
        indexedAccountId: null,
        deriveType: 'default',
      });
      await waitFor(() =>
        expect(mockChangeActivePerpsAccount).toHaveBeenCalled(),
      );
      // The background publishes the selected account before its call returns.
      active.mockResolvedValue(account);
      if (cached) {
        store.set(perpsActivePositionAtom(), {
          accountAddress: user,
          activePositions: [],
        });
      }
      const pending = load();
      await waitFor(() => expect(mockLoadLedger).toHaveBeenCalled());
      expect(state().accountAddress).toBe(user);
      selected.resolve(account);
      await selection;
      if (cached) response.reject(new Error('timeout'));
      else response.resolve([]);
      await pending;
      expect(state()).toMatchObject({
        accountAddress: user,
        isLoaded: !cached,
      });
      expect(Boolean(state().isError)).toBe(cached);
    },
  );

  it('ignores a timeout from the previous account', async () => {
    const { state, active, load } = setup();
    const response = Promise.withResolvers<HL.IUserNonFundingLedgerUpdate[]>();
    mockLoadLedger.mockReturnValueOnce(response.promise).mockResolvedValue([]);
    const pending = load();
    await waitFor(() => expect(mockLoadLedger).toHaveBeenCalled());
    active.mockResolvedValue({ ...account, accountAddress: '0xdef' });
    await load();
    response.reject(new Error('timeout'));
    await pending;
    expect(state().isError).toBeFalsy();
    expect(state()).toMatchObject({ accountAddress: '0xdef', isLoaded: true });
  });
});

describe('useHyperliquidActions.updateAccountAbstractionMode', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it.each(['external--60--test', 'hw-1--0'])(
    'uses the background signing deadline only for external wallets (%s)',
    async (userAccountId) => {
      jest.useFakeTimers();
      const signature = createDeferred<void>();
      mockSetAccountMode.mockReturnValueOnce(signature.promise);
      mockRefreshAccountMode.mockClear();
      const { result } = renderHook(() => useHyperliquidActions(), {
        wrapper: createWrapper(),
      });
      const update = result.current.current.updateAccountAbstractionMode({
        userAccountId,
        userAddress: '0x1111111111111111111111111111111111111111',
        abstraction: 'unifiedAccount',
      });
      if (userAccountId === 'hw-1--0') {
        await Promise.all([
          expect(update).rejects.toThrow('Wallet did not respond'),
          jest.advanceTimersByTimeAsync(61_000),
        ]);
        signature.resolve();
        expect(mockRefreshAccountMode).not.toHaveBeenCalled();
      } else {
        await jest.advanceTimersByTimeAsync(61_000);
        signature.resolve();
        await update;
        expect(mockRefreshAccountMode).toHaveBeenCalledTimes(1);
      }
    },
  );
});

describe('useHyperliquidActions.setTokenSelectorOpen', () => {
  it('keeps the selector subscriptions on while any picker is open', () => {
    const store = createStore();
    const { result } = renderHook(() => useHyperliquidActions(), {
      wrapper: createWrapper(store),
    });
    const report = (owner: string, open: boolean) =>
      act(() => result.current.current.setTokenSelectorOpen({ owner, open }));
    const isOpen = () => store.get(tradeRouteViewStateAtom()).tokenSelectorOpen;

    report('chart', true);
    report('ticker', true);
    expect(isOpen()).toBe(true);
    report('chart', false);
    expect(isOpen()).toBe(true);
    // A picker closing twice cannot release another picker's hold.
    report('chart', false);
    expect(isOpen()).toBe(true);
    report('ticker', false);
    expect(isOpen()).toBe(false);
  });
});

describe('useHyperliquidActions.switchTradeInstrument', () => {
  const btc: IPerpsActiveAssetAtom = {
    coin: 'BTC',
    assetId: 0,
    universe: {
      assetId: 0,
      name: 'BTC',
      szDecimals: 5,
      maxLeverage: 40,
    } as IPerpsUniverse,
    margin: undefined,
  };
  const spot: ISpotActiveAssetAtom = {
    coin: '@107',
    assetId: 10_107,
    universe: undefined,
  };

  beforeEach(() => {
    jest.restoreAllMocks();
    mockChangeActiveAsset.mockReset();
    // The service is back on its last loaded perp asset after a failure.
    mockLoadedPerpAsset.mockReset().mockResolvedValue(btc);
    // The requests the service saw write a mode or the contexts since the
    // market was last on a token for good.
    let marketWrites = new Set<number>();
    // Sets the mode, with the spot token for spot, only while the switch
    // holds the market.
    const setModeWhileCurrent = async ({
      requestId,
      spotAsset,
    }: IMockRestoreParams) => {
      const isCurrent = () => requestId === mockAssetChangeRequestId;
      marketWrites.add(requestId);
      if (spotAsset) {
        await spotActiveAssetAtom.set(spotAsset);
        if (!isCurrent()) return false;
      }
      await tradingModeAtom.set(spotAsset ? 'spot' : 'perp');
      if (!isCurrent()) return false;
      // A spot token with its mode is all of a spot market.
      if (spotAsset) marketWrites = new Set([requestId]);
      return true;
    };
    mockSetTradingModeForActiveAssetChange
      .mockReset()
      .mockImplementation(async (params) =>
        params.requestId === mockAssetChangeRequestId
          ? setModeWhileCurrent(params)
          : false,
      );
    // Clears the contexts only while the switch holds the market.
    mockClearActiveAssetCtxForActiveAssetChange
      .mockReset()
      .mockImplementation(async ({ requestId, spotAssetCtx }) => {
        const isCurrent = () => requestId === mockAssetChangeRequestId;
        if (!isCurrent()) return false;
        marketWrites.add(requestId);
        await perpsActiveAssetCtxAtom.set(undefined);
        if (!isCurrent()) return false;
        await perpsActiveAssetCtxDisplayAtom.set(undefined);
        await perpsActiveAssetDataAtom.set(undefined);
        if (!isCurrent()) return false;
        await spotActiveAssetCtxAtom.set(spotAssetCtx);
        return isCurrent();
      });
    // Takes the order book target from the switch that holds the market, or
    // for the token the market is on.
    let replacedTarget:
      | { requestId: number; options: IPerpsActiveOrderBookOptionsAtom }
      | undefined;
    mockSetActiveOrderBookOptions
      .mockReset()
      .mockImplementation(async ({ requestId, options }) => {
        if (requestId !== mockAssetChangeRequestId) {
          const marketCoin =
            (await tradingModeAtom.get()) === 'spot'
              ? (await spotActiveAssetAtom.get())?.coin
              : (await perpsActiveAssetAtom.get())?.coin;
          if (!marketCoin || marketCoin !== options.coin) return false;
        } else if (replacedTarget?.requestId !== requestId) {
          replacedTarget = {
            requestId,
            options: await perpsActiveOrderBookOptionsAtom.get(),
          };
        }
        await perpsActiveOrderBookOptionsAtom.set(options);
        return true;
      });
    // Puts the market back only while the failed switch holds it. Of a
    // market the page's switches left untouched, only the order book target
    // goes back, and the request ends.
    mockRestoreActiveAssetAfterFailedChange
      .mockReset()
      .mockImplementation(async (params) => {
        const notRestored = { restored: false, perpAsset: undefined };
        const isCurrent = () => params.requestId === mockAssetChangeRequestId;
        if (!isCurrent()) return notRestored;
        const wroteMarket = [
          params.requestId,
          ...(params.unsettledRequestIds ?? []),
        ].some((requestId) => marketWrites.has(requestId));
        if (!wroteMarket) {
          mockAssetChangeRequestId += 1;
          if (replacedTarget?.requestId === params.requestId) {
            await perpsActiveOrderBookOptionsAtom.set(replacedTarget.options);
          }
          return notRestored;
        }
        const perpAsset = await mockLoadedPerpAsset();
        if (!isCurrent()) return notRestored;
        if (!(await setModeWhileCurrent(params))) return notRestored;
        return { restored: true, perpAsset };
      });
    mockGetSpotMeta
      .mockReset()
      .mockResolvedValue({ tokens: [], universes: [] });
    // The service rolls its own active asset back when a change fails.
    jest.spyOn(perpsActiveAssetAtom, 'get').mockResolvedValue(btc);
    for (const atom of [
      perpsActiveAssetCtxAtom,
      perpsActiveAssetCtxDisplayAtom,
      perpsActiveAssetDataAtom,
      spotActiveAssetCtxAtom,
    ]) {
      jest.spyOn(atom, 'set').mockResolvedValue(undefined);
    }
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function setup(mode: 'perp' | 'spot') {
    let currentMode = mode;
    let spotAsset = spot;
    let orderBookOptions: IPerpsActiveOrderBookOptionsAtom;
    jest
      .spyOn(tradingModeAtom, 'get')
      .mockImplementation(async () => currentMode);
    jest.spyOn(tradingModeAtom, 'set').mockImplementation(async (next) => {
      currentMode = next as typeof currentMode;
    });
    jest
      .spyOn(spotActiveAssetAtom, 'get')
      .mockImplementation(async () => spotAsset);
    jest.spyOn(spotActiveAssetAtom, 'set').mockImplementation(async (next) => {
      spotAsset = next as ISpotActiveAssetAtom;
    });
    // What the order book subscription is for.
    jest
      .spyOn(perpsActiveOrderBookOptionsAtom, 'get')
      .mockImplementation(async () => orderBookOptions);
    jest
      .spyOn(perpsActiveOrderBookOptionsAtom, 'set')
      .mockImplementation(async (update) => {
        orderBookOptions =
          typeof update === 'function'
            ? (
                update as (
                  prev: IPerpsActiveOrderBookOptionsAtom,
                ) => IPerpsActiveOrderBookOptionsAtom
              )(orderBookOptions)
            : (update as IPerpsActiveOrderBookOptionsAtom);
      });
    const store = createStore();
    store.set(
      activeTradeInstrumentAtom(),
      mode === 'perp'
        ? {
            mode: 'perp',
            coin: btc.coin,
            assetId: btc.assetId,
            universe: btc.universe,
          }
        : {
            mode: 'spot',
            coin: spot.coin,
            assetId: spot.assetId,
            universe: spot.universe,
          },
    );
    const { result } = renderHook(() => useHyperliquidActions(), {
      wrapper: createWrapper(store),
    });
    return {
      store,
      result,
      getMode: () => currentMode,
      getSpotAsset: () => spotAsset,
      getOrderBookCoin: () => orderBookOptions?.coin,
    };
  }

  it.each(['perp', 'spot'] as const)(
    'goes back to the %s token it showed when the background fails a perp switch',
    async (mode) => {
      const { store, result, getMode } = setup(mode);
      mockChangeActiveAsset.mockRejectedValue(
        new OneKeyLocalError('Network error'),
      );

      await act(async () => {
        await expect(
          result.current.current.switchTradeInstrument({
            mode: 'perp',
            coin: 'ETH',
          }),
        ).rejects.toThrow('Network error');
      });

      // The page showed ETH at once; it must not stay there.
      expect(getMode()).toBe(mode);
      expect(store.get(activeTradeInstrumentAtom())).toMatchObject(
        mode === 'perp'
          ? { mode: 'perp', coin: 'BTC', assetId: 0 }
          : { mode: 'spot', coin: '@107', assetId: 10_107 },
      );
    },
  );

  it('goes back to the confirmed spot market when the last of two perp switches fails', async () => {
    const { store, result, getMode } = setup('spot');
    mockChangeActiveAsset
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockRejectedValueOnce(new OneKeyLocalError('Network error'));

    // The first switch sets perp mode while the background is still loading,
    // and the second supersedes it.
    await act(async () => {
      void result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'ETH',
      });
    });
    await act(async () => {
      await expect(
        result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'SOL',
        }),
      ).rejects.toThrow('Network error');
    });

    expect(getMode()).toBe('spot');
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'spot',
      coin: '@107',
    });
  });

  it('loads a perp token whose loading a superseded switch left unfinished', async () => {
    const { store, result } = setup('perp');
    // The service names the coin before its metadata has loaded.
    jest.spyOn(perpsActiveAssetAtom, 'get').mockResolvedValue({
      coin: 'ETH',
      assetId: undefined,
      universe: undefined,
      margin: undefined,
    });
    const eth = {
      assetId: 1,
      name: 'ETH',
      szDecimals: 4,
      maxLeverage: 25,
    } as IPerpsUniverse;
    mockChangeActiveAsset.mockResolvedValue({
      coin: 'ETH',
      assetId: 1,
      universe: eth,
      margin: undefined,
    });

    await act(async () => {
      await result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'ETH',
      });
    });

    expect(mockChangeActiveAsset).toHaveBeenCalledWith(
      expect.objectContaining({ coin: 'ETH' }),
    );
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      coin: 'ETH',
      assetId: 1,
      universe: eth,
    });
  });

  it('leaves the trade token and mode to a newer switch when an older one fails', async () => {
    const { store, result, getMode } = setup('spot');
    let fail: (error: Error) => void = () => {};
    mockChangeActiveAsset
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            fail = reject;
          }),
      )
      .mockImplementationOnce(() => new Promise(() => {}));

    let older: Promise<boolean> | undefined;
    await act(async () => {
      older = result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'ETH',
      });
    });
    await act(async () => {
      void result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'SOL',
      });
    });
    await act(async () => {
      fail(new OneKeyLocalError('Network error'));
      await expect(older).rejects.toThrow('Network error');
    });

    expect(store.get(activeTradeInstrumentAtom()).coin).toBe('SOL');
    expect(getMode()).toBe('perp');
  });

  it('points the background back at the spot token when a failed perp switch interrupted a spot one', async () => {
    const { store, result, getMode, getSpotAsset, getOrderBookCoin } =
      setup('spot');
    // The spot switch is still seeding its quotes when the perp switch
    // supersedes it.
    jest
      .spyOn(spotAssetCtxsMapAtom, 'get')
      .mockImplementation(() => new Promise(() => {}));
    mockChangeActiveAsset.mockRejectedValue(
      new OneKeyLocalError('Network error'),
    );

    await act(async () => {
      void result.current.current.switchTradeInstrument({
        mode: 'spot',
        coin: '@150',
        spotUniverse: { name: '@150', assetId: 10_150 } as HL.ISpotUniverse,
      });
    });
    expect(getSpotAsset().coin).toBe('@150');
    await act(async () => {
      await expect(
        result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'ETH',
        }),
      ).rejects.toThrow('Network error');
    });

    // The subscriptions follow the background's spot token, which goes back
    // with the page.
    expect(getMode()).toBe('spot');
    expect(getSpotAsset()).toMatchObject({ coin: '@107', assetId: 10_107 });
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'spot',
      coin: '@107',
    });
    await waitFor(() => expect(getOrderBookCoin()).toBe('@107'));
  });

  it("writes the spot token back while the UI's copy of the spot asset lags behind", async () => {
    const { store, result, getSpotAsset } = setup('spot');
    // The UI's copy still shows the confirmed spot token, while bg already
    // took the token of a spot switch cut short.
    jest.spyOn(spotActiveAssetAtom, 'get').mockResolvedValue(spot);
    await act(async () => {
      await spotActiveAssetAtom.set({
        coin: '@150',
        assetId: 10_150,
        universe: undefined,
      });
    });
    mockChangeActiveAsset.mockRejectedValue(
      new OneKeyLocalError('Network error'),
    );

    await act(async () => {
      await expect(
        result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'ETH',
        }),
      ).rejects.toThrow('Network error');
    });

    expect(getSpotAsset()).toMatchObject({ coin: '@107', assetId: 10_107 });
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'spot',
      coin: '@107',
    });
  });

  it('follows the perp token the service rolled back to when a perp switch fails', async () => {
    const { store, result, getOrderBookCoin } = setup('perp');
    // The last token the service loaded, e.g. for a switch the page dropped
    // before it heard back.
    const sol: IPerpsActiveAssetAtom = {
      coin: 'SOL',
      assetId: 5,
      universe: {
        assetId: 5,
        name: 'SOL',
        szDecimals: 2,
        maxLeverage: 20,
      } as IPerpsUniverse,
      margin: undefined,
    };
    mockLoadedPerpAsset.mockResolvedValue(sol);
    mockChangeActiveAsset.mockRejectedValue(
      new OneKeyLocalError('Network error'),
    );

    await act(async () => {
      await expect(
        result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'ETH',
        }),
      ).rejects.toThrow('Network error');
    });

    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'perp',
      coin: 'SOL',
      assetId: 5,
    });
    await waitFor(() => expect(getOrderBookCoin()).toBe('SOL'));
  });

  it('leaves the page to a newer switch made while a failed one goes back', async () => {
    const { store, result } = setup('perp');
    mockChangeActiveAsset
      .mockRejectedValueOnce(new OneKeyLocalError('Network error'))
      .mockImplementationOnce(() => new Promise(() => {}));
    // On a split runtime the way back waits for bg to take the mode.
    const modeWrite = createDeferred<void>();
    jest
      .mocked(tradingModeAtom.set)
      .mockImplementationOnce(async () => undefined)
      .mockImplementationOnce(() => modeWrite.promise);

    let failed: Promise<boolean> | undefined;
    await act(async () => {
      failed = result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'ETH',
      });
    });
    await act(async () => {
      void result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'SOL',
      });
    });
    await act(async () => {
      modeWrite.resolve();
      await expect(failed).rejects.toThrow('Network error');
    });

    expect(store.get(activeTradeInstrumentAtom()).coin).toBe('SOL');
  });

  it.each(['perp', 'spot'] as const)(
    'goes back to the %s token before a perp token the service could not load',
    async (mode) => {
      const { store, result, getMode } = setup(mode);
      // No longer listed: the service names it without its metadata.
      mockChangeActiveAsset
        .mockResolvedValueOnce({
          coin: 'XYZ',
          assetId: undefined,
          universe: undefined,
          margin: undefined,
        })
        .mockRejectedValueOnce(new OneKeyLocalError('Network error'));
      const before =
        mode === 'perp'
          ? { mode: 'perp', coin: 'BTC', assetId: 0 }
          : { mode: 'spot', coin: '@107', assetId: 10_107 };

      let switched: boolean | undefined;
      await act(async () => {
        switched = await result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'XYZ',
        });
      });
      // No switch: the page goes back at once.
      expect(switched).toBe(false);
      expect(getMode()).toBe(mode);
      expect(store.get(activeTradeInstrumentAtom())).toMatchObject(before);

      // A later failure goes back there as well.
      await act(async () => {
        await expect(
          result.current.current.switchTradeInstrument({
            mode: 'perp',
            coin: 'ETH',
          }),
        ).rejects.toThrow('Network error');
      });
      expect(getMode()).toBe(mode);
      expect(store.get(activeTradeInstrumentAtom())).toMatchObject(before);
    },
  );

  it("puts back the perp token the service holds, not the UI's copy of it", async () => {
    const { store, result, getOrderBookCoin } = setup('perp');
    // The UI's copy still names the failed coin: the broadcast of the
    // service's rollback is still on its way.
    jest.spyOn(perpsActiveAssetAtom, 'get').mockResolvedValue({
      coin: 'ETH',
      assetId: undefined,
      universe: undefined,
      margin: undefined,
    });
    mockChangeActiveAsset.mockRejectedValue(
      new OneKeyLocalError('Network error'),
    );

    await act(async () => {
      await expect(
        result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'ETH',
        }),
      ).rejects.toThrow('Network error');
    });

    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'perp',
      coin: 'BTC',
      assetId: 0,
    });
    await waitFor(() => expect(getOrderBookCoin()).toBe('BTC'));
  });

  it('keeps the order begun after a newer switch while a failed one still clears up', async () => {
    const { store, result } = setup('perp');
    const sol: IPerpsActiveAssetAtom = {
      coin: 'SOL',
      assetId: 5,
      universe: {
        assetId: 5,
        name: 'SOL',
        szDecimals: 2,
        maxLeverage: 20,
      } as IPerpsUniverse,
      margin: undefined,
    };
    mockChangeActiveAsset
      .mockRejectedValueOnce(new OneKeyLocalError('Network error'))
      .mockResolvedValueOnce(sol);
    // On a split runtime the way back waits for bg to clear the quotes.
    const ctxWrite = createDeferred<void>();
    jest
      .mocked(perpsActiveAssetCtxAtom.set)
      .mockImplementationOnce(async () => undefined)
      .mockImplementationOnce(() => ctxWrite.promise);

    let failed: Promise<boolean> | undefined;
    await act(async () => {
      failed = result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'ETH',
      });
    });
    // SOL lands meanwhile, and an order is begun for it.
    await act(async () => {
      await result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'SOL',
      });
    });
    act(() =>
      store.set(tradingFormAtom(), {
        ...store.get(tradingFormAtom()),
        size: '2',
      }),
    );
    await act(async () => {
      ctxWrite.resolve();
      await expect(failed).rejects.toThrow('Network error');
    });

    expect(store.get(activeTradeInstrumentAtom()).coin).toBe('SOL');
    expect(store.get(tradingFormAtom()).size).toBe('2');
  });

  it('leaves the page where it is for a spot token the loaded spot markets do not list', async () => {
    const { store, result, getMode, getSpotAsset } = setup('perp');
    mockGetSpotMeta.mockResolvedValue({
      tokens: [],
      universes: [{ name: '@1', assetId: 10_001 } as HL.ISpotUniverse],
    });

    let switched: boolean | undefined;
    await act(async () => {
      switched = await result.current.current.switchTradeInstrument({
        mode: 'spot',
        coin: '@999',
      });
    });

    expect(switched).toBe(false);
    expect(getMode()).toBe('perp');
    expect(getSpotAsset().coin).toBe('@107');
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'perp',
      coin: 'BTC',
    });
  });

  it('reports a spot switch as not done while the spot markets have not loaded', async () => {
    const { store, result } = setup('perp');
    jest.spyOn(spotAssetCtxsMapAtom, 'get').mockResolvedValue({});
    jest
      .spyOn(perpsTradingPreferencesAtom, 'get')
      .mockResolvedValue({ sizeInputUnit: 'usd' } as Awaited<
        ReturnType<typeof perpsTradingPreferencesAtom.get>
      >);

    let switched: boolean | undefined;
    await act(async () => {
      switched = await result.current.current.switchTradeInstrument({
        mode: 'spot',
        coin: '@999',
      });
    });

    // Shown without its metadata until the markets load.
    expect(switched).toBe(false);
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'spot',
      coin: '@999',
    });
  });

  it('lets a perp switch on its way land when a spot pick is turned down on lookup', async () => {
    const { store, result } = setup('perp');
    const eth: IPerpsActiveAssetAtom = {
      coin: 'ETH',
      assetId: 1,
      universe: {
        assetId: 1,
        name: 'ETH',
        szDecimals: 4,
        maxLeverage: 25,
      } as IPerpsUniverse,
      margin: undefined,
    };
    const ethLoad = createDeferred<IPerpsActiveAssetAtom>();
    mockChangeActiveAsset.mockImplementationOnce(() => ethLoad.promise);
    mockGetSpotMeta.mockResolvedValue({
      tokens: [],
      universes: [{ name: '@1', assetId: 10_001 } as HL.ISpotUniverse],
    });

    let perpSwitch: Promise<boolean> | undefined;
    await act(async () => {
      perpSwitch = result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'ETH',
      });
    });
    let spotSwitched: boolean | undefined;
    await act(async () => {
      spotSwitched = await result.current.current.switchTradeInstrument({
        mode: 'spot',
        coin: '@999',
      });
    });
    let perpSwitched: boolean | undefined;
    await act(async () => {
      ethLoad.resolve(eth);
      perpSwitched = await perpSwitch;
    });

    expect(spotSwitched).toBe(false);
    // ETH lands with its trading metadata, so orders can be placed.
    expect(perpSwitched).toBe(true);
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'perp',
      coin: 'ETH',
      assetId: 1,
      universe: eth.universe,
    });
  });

  it('drops a spot pick still looking up its token for a switch asked after it', async () => {
    const { store, result, getMode } = setup('perp');
    const spotMeta = createDeferred<{
      tokens: unknown[];
      universes: HL.ISpotUniverse[];
    }>();
    mockGetSpotMeta.mockImplementationOnce(() => spotMeta.promise);
    mockChangeActiveAsset.mockResolvedValue({
      coin: 'ETH',
      assetId: 1,
      universe: {
        assetId: 1,
        name: 'ETH',
        szDecimals: 4,
        maxLeverage: 25,
      } as IPerpsUniverse,
      margin: undefined,
    });

    let spotSwitch: Promise<boolean> | undefined;
    await act(async () => {
      spotSwitch = result.current.current.switchTradeInstrument({
        mode: 'spot',
        coin: '@150',
      });
    });
    await act(async () => {
      await result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'ETH',
      });
    });
    let spotSwitched: boolean | undefined;
    await act(async () => {
      spotMeta.resolve({
        tokens: [],
        universes: [{ name: '@150', assetId: 10_150 } as HL.ISpotUniverse],
      });
      spotSwitched = await spotSwitch;
    });

    expect(spotSwitched).toBe(false);
    expect(getMode()).toBe('perp');
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'perp',
      coin: 'ETH',
      assetId: 1,
    });
  });

  it.each([
    ['fails', 'reject'],
    ['is superseded', 'superseded'],
  ] as const)(
    'leaves the market to a switch begun on another page when a perp switch %s',
    async (_label, outcome) => {
      const { store, result, getMode, getOrderBookCoin } = setup('spot');
      mockChangeActiveAsset.mockImplementationOnce(async ({ coin }) => {
        // Another extension tab begins a perp switch meanwhile.
        mockAssetChangeRequestId += 1;
        await tradingModeAtom.set('perp');
        if (outcome === 'reject') {
          throw new OneKeyLocalError('Network error');
        }
        // What the service answers a request a newer one superseded.
        return {
          coin,
          assetId: undefined,
          universe: undefined,
          margin: undefined,
        };
      });

      let switchError: unknown;
      let switched: boolean | undefined;
      await act(async () => {
        try {
          switched = await result.current.current.switchTradeInstrument({
            mode: 'perp',
            coin: 'XYZ',
          });
        } catch (error) {
          switchError = error;
        }
      });

      if (outcome === 'reject') {
        expect(switchError).toBeInstanceOf(OneKeyLocalError);
      } else {
        expect(switched).toBe(false);
      }
      // The other tab's switch keeps the mode, assets and order book target.
      expect(getMode()).toBe('perp');
      expect(spotActiveAssetAtom.set).not.toHaveBeenCalled();
      expect(getOrderBookCoin()).toBeUndefined();
      // The page alone goes back to the spot token, and what it publishes for
      // that token is turned down.
      expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
        mode: 'spot',
        coin: '@107',
        assetId: 10_107,
      });
      await expect(
        result.current.current.publishOrderBookOptions({
          coin: '@107',
          assetId: 10_107,
          nSigFigs: null,
          mantissa: null,
        }),
      ).resolves.toBe(false);
      expect(getOrderBookCoin()).toBeUndefined();
    },
  );

  it('leaves the mode to a switch begun on another page before a perp switch sets it', async () => {
    const { store, result, getMode, getOrderBookCoin } = setup('perp');
    jest.mocked(perpsActiveAssetAtom.get).mockImplementationOnce(async () => {
      // Another extension tab begins a spot switch meanwhile.
      mockAssetChangeRequestId += 1;
      await tradingModeAtom.set('spot');
      return btc;
    });

    let switched: boolean | undefined;
    await act(async () => {
      switched = await result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'ETH',
      });
    });

    expect(switched).toBe(false);
    // The spot mode stays with the order book target the other tab sets.
    expect(getMode()).toBe('spot');
    expect(mockChangeActiveAsset).not.toHaveBeenCalled();
    expect(getOrderBookCoin()).toBeUndefined();
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'perp',
      coin: 'BTC',
      assetId: 0,
    });
    // What the page publishes for the token it went back to is turned down.
    await expect(
      result.current.current.publishOrderBookOptions({
        coin: 'BTC',
        assetId: 0,
        nSigFigs: null,
        mantissa: null,
      }),
    ).resolves.toBe(false);
    expect(getOrderBookCoin()).toBeUndefined();

    // The next switch takes the market back, target and all.
    const sol: IPerpsActiveAssetAtom = {
      coin: 'SOL',
      assetId: 5,
      universe: {
        assetId: 5,
        name: 'SOL',
        szDecimals: 2,
        maxLeverage: 20,
      } as IPerpsUniverse,
      margin: undefined,
    };
    mockChangeActiveAsset.mockResolvedValueOnce(sol);
    await act(async () => {
      switched = await result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'SOL',
      });
    });
    expect(switched).toBe(true);
    expect(getMode()).toBe('perp');
    await waitFor(() => expect(getOrderBookCoin()).toBe('SOL'));
  });

  it('leaves the mode and spot token to a switch begun on another page before a spot switch sets them', async () => {
    const { store, result, getMode, getSpotAsset, getOrderBookCoin } =
      setup('perp');
    jest.mocked(spotActiveAssetAtom.get).mockImplementationOnce(async () => {
      // Another extension tab begins a perp switch meanwhile.
      mockAssetChangeRequestId += 1;
      await tradingModeAtom.set('perp');
      return spot;
    });

    let switched: boolean | undefined;
    await act(async () => {
      switched = await result.current.current.switchTradeInstrument({
        mode: 'spot',
        coin: '@150',
        spotUniverse: { name: '@150', assetId: 10_150 } as HL.ISpotUniverse,
      });
    });

    expect(switched).toBe(false);
    expect(getMode()).toBe('perp');
    expect(getSpotAsset()).toEqual(spot);
    expect(spotActiveAssetAtom.set).not.toHaveBeenCalled();
    expect(getOrderBookCoin()).toBeUndefined();
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'perp',
      coin: 'BTC',
      assetId: 0,
    });
  });

  it('leaves the contexts and the order book target to a switch another page finishes while a failed one goes back', async () => {
    const { store, result, getOrderBookCoin } = setup('perp');
    const sol: IPerpsActiveAssetAtom = {
      coin: 'SOL',
      assetId: 5,
      universe: {
        assetId: 5,
        name: 'SOL',
        szDecimals: 2,
        maxLeverage: 20,
      } as IPerpsUniverse,
      margin: undefined,
    };
    mockChangeActiveAsset.mockRejectedValueOnce(
      new OneKeyLocalError('Network error'),
    );
    // The first clearing of the contexts is the switch's own. During the
    // second, on the way back, another extension tab switches to SOL.
    jest
      .mocked(perpsActiveAssetCtxAtom.set)
      .mockImplementationOnce(async () => undefined)
      .mockImplementationOnce(async () => {
        mockAssetChangeRequestId += 1;
        jest.mocked(perpsActiveAssetAtom.get).mockResolvedValue(sol);
        await perpsActiveOrderBookOptionsAtom.set({
          coin: 'SOL',
          assetId: 5,
          nSigFigs: null,
          mantissa: null,
        });
      });

    await act(async () => {
      await expect(
        result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'ETH',
        }),
      ).rejects.toThrow('Network error');
    });
    // The page asks for BTC's target on its way back, and is turned down.
    await waitFor(() =>
      expect(mockSetActiveOrderBookOptions).toHaveBeenCalledWith(
        expect.objectContaining({
          options: expect.objectContaining({ coin: 'BTC' }),
        }),
      ),
    );

    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'perp',
      coin: 'BTC',
    });
    // SOL's contexts and order book target stay as the other tab set them.
    expect(perpsActiveAssetDataAtom.set).toHaveBeenCalledTimes(1);
    expect(getOrderBookCoin()).toBe('SOL');
  });

  it('publishes the token of a switch on its way under that switch', async () => {
    const { result } = setup('perp');
    mockChangeActiveAsset.mockImplementationOnce(() => new Promise(() => {}));

    await act(async () => {
      void result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'ETH',
      });
      // As the page does once it shows the token, before the service has
      // answered with the switch's request id.
      await result.current.current.publishOrderBookOptions({
        coin: 'ETH',
        assetId: undefined,
        nSigFigs: null,
        mantissa: null,
      });
    });

    expect(mockSetActiveOrderBookOptions).toHaveBeenCalledWith({
      requestId: mockAssetChangeRequestId,
      options: expect.objectContaining({ coin: 'ETH' }),
    });
  });

  it.each([
    ['perp', false],
    ['perp', true],
    ['spot', false],
  ] as const)(
    'drops the prices typed for a token whose switch from %s did not land (market taken elsewhere: %s)',
    async (mode, isTakenElsewhere) => {
      const { store, result } = setup(mode);
      store.set(perpsAllMidsAtom(), {
        mids: { BTC: '60000' },
      } as unknown as HL.IWsAllMids);
      let failChange: (error: Error) => void = () => {};
      mockChangeActiveAsset.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            failChange = reject;
          }),
      );
      store.set(tradingFormAtom(), {
        ...store.get(tradingFormAtom()),
        type: 'limit',
        price: '59000',
      });

      let failed: Promise<boolean> | undefined;
      await act(async () => {
        failed = result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'ETH',
        });
      });
      // Typed for ETH while it loads.
      act(() => {
        store.set(tradingFormAtom(), {
          ...store.get(tradingFormAtom()),
          size: '2',
          price: '1700',
          tpType: 'price',
          tpValue: '1800',
          slType: 'percentage',
          slValue: '10',
          triggerPrice: '1710',
          executionPrice: '1705',
          scaleLowerPrice: '1600',
          scaleUpperPrice: '1800',
          twapTriggerPrice: '1690',
          twapStopPrice: '1500',
        });
      });
      await act(async () => {
        if (isTakenElsewhere) mockAssetChangeRequestId += 1;
        failChange(new OneKeyLocalError('Network error'));
        await expect(failed).rejects.toThrow('Network error');
      });

      expect(store.get(activeTradeInstrumentAtom()).mode).toBe(mode);
      expect(store.get(tradingFormAtom())).toMatchObject({
        size: '',
        // A perp limit order starts from its own token's mid again.
        price: mode === 'perp' ? formatPriceToSignificantDigits('60000') : '',
        tpValue: '',
        // ETH's as well: the order the page had on its own token had none.
        slValue: '',
        triggerPrice: '',
        executionPrice: '',
        scaleLowerPrice: '',
        scaleUpperPrice: '',
        twapTriggerPrice: '',
        twapStopPrice: '',
      });
    },
  );

  it('loads a spot token picked again after it was named without its metadata', async () => {
    const { store, result, getMode, getSpotAsset } = setup('perp');
    jest.spyOn(spotAssetCtxsMapAtom, 'get').mockResolvedValue({});
    jest
      .spyOn(perpsTradingPreferencesAtom, 'get')
      .mockResolvedValue({ sizeInputUnit: 'usd' } as Awaited<
        ReturnType<typeof perpsTradingPreferencesAtom.get>
      >);

    // The spot markets have not loaded for the first pick.
    let switched: boolean | undefined;
    await act(async () => {
      switched = await result.current.current.switchTradeInstrument({
        mode: 'spot',
        coin: '@150',
      });
    });
    expect(switched).toBe(false);
    expect(getMode()).toBe('spot');
    expect(getSpotAsset()).toMatchObject({ coin: '@150', universe: undefined });

    // They have for the second, which must not pass for done on the name.
    const universe = { name: '@150', assetId: 10_150 } as HL.ISpotUniverse;
    mockGetSpotMeta.mockResolvedValue({ tokens: [], universes: [universe] });
    await act(async () => {
      switched = await result.current.current.switchTradeInstrument({
        mode: 'spot',
        coin: '@150',
      });
    });
    expect(switched).toBe(true);
    expect(getSpotAsset()).toEqual({
      coin: '@150',
      assetId: 10_150,
      universe,
    });
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'spot',
      coin: '@150',
      assetId: 10_150,
    });
  });

  it('switches a page onto a perp market another page moved the background to like any other, with its order reset', async () => {
    const { store, result } = setup('perp');
    const eth: IPerpsActiveAssetAtom = {
      coin: 'ETH',
      assetId: 1,
      universe: {
        assetId: 1,
        name: 'ETH',
        szDecimals: 4,
        maxLeverage: 25,
      } as IPerpsUniverse,
      margin: undefined,
    };
    store.set(perpsAllMidsAtom(), {
      mids: { ETH: '1700' },
    } as unknown as HL.IWsAllMids);
    // A limit order begun on BTC, and the price range of a scale order.
    store.set(tradingFormAtom(), {
      ...store.get(tradingFormAtom()),
      type: 'limit',
      price: '59000',
      size: '2',
      scaleLowerPrice: '58000',
      scaleUpperPrice: '60000',
    });
    // Another extension tab has switched the background to ETH.
    jest.mocked(perpsActiveAssetAtom.get).mockResolvedValue(eth);
    mockChangeActiveAsset.mockResolvedValueOnce(eth);

    let switched: boolean | undefined;
    await act(async () => {
      switched = await result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'ETH',
      });
    });

    expect(switched).toBe(true);
    expect(mockChangeActiveAsset).toHaveBeenCalledWith(
      expect.objectContaining({ coin: 'ETH' }),
    );
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'perp',
      coin: 'ETH',
      assetId: 1,
    });
    // BTC's size and prices are not ETH's.
    expect(store.get(tradingFormAtom())).toMatchObject({
      size: '',
      price: formatPriceToSignificantDigits('1700'),
      scaleLowerPrice: '',
      scaleUpperPrice: '',
    });
  });

  it('switches a page onto a spot market another page moved the background to like any other, with its order reset', async () => {
    const { store, result, getSpotAsset } = setup('spot');
    jest.spyOn(spotAssetCtxsMapAtom, 'get').mockResolvedValue({});
    jest
      .spyOn(perpsTradingPreferencesAtom, 'get')
      .mockResolvedValue({ sizeInputUnit: 'usd' } as Awaited<
        ReturnType<typeof perpsTradingPreferencesAtom.get>
      >);
    const universe = { name: '@150', assetId: 10_150 } as HL.ISpotUniverse;
    // A limit order begun on @107, and a price range left from a scale order.
    store.set(tradingFormAtom(), {
      ...store.get(tradingFormAtom()),
      type: 'limit',
      price: '62',
      size: '2',
      scaleLowerPrice: '60',
      scaleUpperPrice: '64',
    });
    // Another extension tab has switched the background to @150.
    await spotActiveAssetAtom.set({
      coin: '@150',
      assetId: 10_150,
      universe,
    });
    jest.mocked(spotActiveAssetAtom.set).mockClear();

    let switched: boolean | undefined;
    await act(async () => {
      switched = await result.current.current.switchTradeInstrument({
        mode: 'spot',
        coin: '@150',
        spotUniverse: universe,
      });
    });

    expect(switched).toBe(true);
    // The whole switch, not only the page.
    expect(mockSetTradingModeForActiveAssetChange).toHaveBeenCalled();
    expect(getSpotAsset()).toMatchObject({ coin: '@150', assetId: 10_150 });
    expect(store.get(tradingFormAtom())).toMatchObject({
      size: '',
      price: '',
      type: 'market',
      scaleLowerPrice: '',
      scaleUpperPrice: '',
    });
  });

  it.each([
    ['keeps the order begun on it', false],
    ['begins a new order when forced', true],
  ] as const)(
    'takes the market back for the token the page is on and %s',
    async (_label, force) => {
      const { store, result } = setup('perp');
      const eth = {
        coin: 'ETH',
        assetId: 1,
        universe: { assetId: 1, name: 'ETH', szDecimals: 4, maxLeverage: 25 },
        margin: undefined,
      } as IPerpsActiveAssetAtom;
      store.set(perpsAllMidsAtom(), {
        mids: { BTC: '61000' },
      } as unknown as HL.IWsAllMids);
      const draft = {
        type: 'limit',
        price: '59000',
        size: '2',
        scaleLowerPrice: '58000',
        scaleUpperPrice: '60000',
      } as const;
      store.set(tradingFormAtom(), {
        ...store.get(tradingFormAtom()),
        ...draft,
      });
      // Another extension tab moved the background to ETH; the page still
      // shows BTC, and BTC is picked again on it.
      jest.mocked(perpsActiveAssetAtom.get).mockResolvedValue(eth);
      mockChangeActiveAsset.mockResolvedValueOnce(btc);

      let switched: boolean | undefined;
      await act(async () => {
        switched = await result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'BTC',
          force,
        });
      });

      expect(switched).toBe(true);
      // The whole switch, as the market was elsewhere.
      expect(mockChangeActiveAsset).toHaveBeenCalledWith(
        expect.objectContaining({ coin: 'BTC' }),
      );
      expect(store.get(tradingFormAtom())).toMatchObject(
        force
          ? {
              size: '',
              price: formatPriceToSignificantDigits('61000'),
              scaleLowerPrice: '',
              scaleUpperPrice: '',
            }
          : draft,
      );
    },
  );

  it('keeps the order begun on its token when asking for that token again fails before the switch begins', async () => {
    const { store, result } = setup('perp');
    const draft = { type: 'limit', price: '59000', size: '2' } as const;
    store.set(tradingFormAtom(), { ...store.get(tradingFormAtom()), ...draft });
    const error = new OneKeyLocalError('Bridge error');
    mockReachAssetChangeService.mockRejectedValueOnce(error);

    await act(async () => {
      await expect(
        result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'BTC',
        }),
      ).rejects.toBe(error);
    });

    // The page never left BTC, so the order begun there is still BTC's.
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'perp',
      coin: 'BTC',
    });
    expect(store.get(tradingFormAtom())).toMatchObject(draft);
  });

  it.each(['perp', 'spot'] as const)(
    'has nothing to switch for the %s token the page is on already',
    async (mode) => {
      const { store, result } = setup(mode);
      const universe = { name: '@107', assetId: 10_107 } as HL.ISpotUniverse;
      if (mode === 'spot') {
        await spotActiveAssetAtom.set({ ...spot, universe });
        store.set(activeTradeInstrumentAtom(), {
          mode: 'spot',
          coin: spot.coin,
          assetId: spot.assetId,
          universe,
        });
      }
      store.set(tradingFormAtom(), {
        ...store.get(tradingFormAtom()),
        size: '2',
      });

      let switched: boolean | undefined;
      await act(async () => {
        switched = await result.current.current.switchTradeInstrument(
          mode === 'perp'
            ? { mode, coin: 'BTC' }
            : { mode, coin: spot.coin, spotUniverse: universe },
        );
      });

      expect(switched).toBe(true);
      expect(mockChangeActiveAsset).not.toHaveBeenCalled();
      expect(mockSetTradingModeForActiveAssetChange).not.toHaveBeenCalled();
      expect(store.get(tradingFormAtom()).size).toBe('2');
    },
  );

  it('keeps the order begun after a newer switch while an older one still clears the contexts', async () => {
    const { store, result } = setup('perp');
    const sol: IPerpsActiveAssetAtom = {
      coin: 'SOL',
      assetId: 5,
      universe: {
        assetId: 5,
        name: 'SOL',
        szDecimals: 2,
        maxLeverage: 20,
      } as IPerpsUniverse,
      margin: undefined,
    };
    mockChangeActiveAsset.mockResolvedValueOnce(sol);
    // On a split runtime the service's answer takes its time.
    const ctxClear = createDeferred<boolean>();
    mockClearActiveAssetCtxForActiveAssetChange.mockImplementationOnce(
      () => ctxClear.promise,
    );

    let first: Promise<boolean> | undefined;
    await act(async () => {
      first = result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'ETH',
      });
    });
    await act(async () => {
      await result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'SOL',
      });
    });
    act(() => {
      store.set(tradingFormAtom(), {
        ...store.get(tradingFormAtom()),
        size: '2',
      });
    });
    await act(async () => {
      ctxClear.resolve(false);
      await expect(first).resolves.toBe(false);
    });

    expect(store.get(activeTradeInstrumentAtom()).coin).toBe('SOL');
    expect(store.get(tradingFormAtom()).size).toBe('2');
  });

  it.each([
    ['its request for the market', 'request'],
    ['setting the mode', 'mode'],
    ['clearing the contexts', 'contexts'],
    [
      'clearing the contexts, and then putting the market back',
      'contexts and restore',
    ],
  ] as const)(
    'goes back to the token it showed when the service fails a perp switch at %s',
    async (_label, failing) => {
      const { store, result, getMode } = setup('spot');
      const error = new OneKeyLocalError('Bridge error');
      if (failing === 'request') {
        mockReachAssetChangeService.mockRejectedValueOnce(error);
      } else if (failing === 'mode') {
        mockSetTradingModeForActiveAssetChange.mockRejectedValueOnce(error);
      } else {
        mockClearActiveAssetCtxForActiveAssetChange.mockRejectedValueOnce(
          error,
        );
      }
      if (failing === 'contexts and restore') {
        mockRestoreActiveAssetAfterFailedChange.mockRejectedValueOnce(error);
      }

      await act(async () => {
        await expect(
          result.current.current.switchTradeInstrument({
            mode: 'perp',
            coin: 'ETH',
          }),
        ).rejects.toThrow('Bridge error');
      });

      // The page showed ETH at once; it must not stay there.
      expect(mockChangeActiveAsset).not.toHaveBeenCalled();
      expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
        mode: 'spot',
        coin: '@107',
        assetId: 10_107,
      });
      // The service puts the market back once the switch has written a mode
      // or an asset to it, and while it can be reached. Before that the
      // market stays as the switch found it.
      if (failing !== 'contexts and restore') expect(getMode()).toBe('spot');
      if (failing === 'request') {
        expect(mockRestoreActiveAssetAfterFailedChange).not.toHaveBeenCalled();
      } else {
        // It hears of every request the page has made since its last
        // switch landed, and knows which of them wrote.
        expect(mockRestoreActiveAssetAfterFailedChange).toHaveBeenCalledTimes(
          1,
        );
        const [restore] = mockRestoreActiveAssetAfterFailedChange.mock.calls[0];
        expect(restore.unsettledRequestIds).toEqual([restore.requestId]);
      }
    },
  );

  it('leaves the market another page holds as it is when a switch fails before its first write', async () => {
    const { store, result, getMode, getSpotAsset, getOrderBookCoin } =
      setup('perp');
    // Another extension tab holds the market, on a spot token.
    await spotActiveAssetAtom.set({
      coin: '@150',
      assetId: 10_150,
      universe: { name: '@150', assetId: 10_150 } as HL.ISpotUniverse,
    });
    await tradingModeAtom.set('spot');
    await perpsActiveOrderBookOptionsAtom.set({
      coin: '@150',
      assetId: 10_150,
      nSigFigs: null,
      mantissa: null,
    });
    // The switch's first write to the market fails once it is let go.
    const modeCall = createDeferred<void>();
    mockSetTradingModeForActiveAssetChange.mockImplementationOnce(async () => {
      await modeCall.promise;
      throw new OneKeyLocalError('Bridge error');
    });

    let failed: Promise<boolean> | undefined;
    await act(async () => {
      failed = result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'ETH',
      });
      // As the page does once it shows the token, under the switch's request.
      await result.current.current.publishOrderBookOptions({
        coin: 'ETH',
        assetId: undefined,
        nSigFigs: null,
        mantissa: null,
      });
    });
    expect(getOrderBookCoin()).toBe('ETH');
    await act(async () => {
      modeCall.resolve();
      await expect(failed).rejects.toThrow('Bridge error');
    });

    // The page is back on its own token, and the market is not moved there.
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'perp',
      coin: 'BTC',
    });
    expect(mockRestoreActiveAssetAfterFailedChange).toHaveBeenCalledTimes(1);
    expect(getMode()).toBe('spot');
    expect(getSpotAsset()).toMatchObject({ coin: '@150' });
    // The order book target the page published for ETH is the other tab's
    // again, and the page's own token is not taken in its place.
    expect(getOrderBookCoin()).toBe('@150');
    await act(async () => {
      await result.current.current.publishOrderBookOptions({
        coin: 'BTC',
        assetId: 0,
        nSigFigs: null,
        mantissa: null,
      });
    });
    expect(getOrderBookCoin()).toBe('@150');
  });

  it('gives its request up when the service cannot be reached to end it either', async () => {
    const { result, getMode, getOrderBookCoin } = setup('perp');
    await spotActiveAssetAtom.set({
      coin: '@150',
      assetId: 10_150,
      universe: { name: '@150', assetId: 10_150 } as HL.ISpotUniverse,
    });
    await tradingModeAtom.set('spot');
    await perpsActiveOrderBookOptionsAtom.set({
      coin: '@150',
      assetId: 10_150,
      nSigFigs: null,
      mantissa: null,
    });
    const error = new OneKeyLocalError('Bridge error');
    mockSetTradingModeForActiveAssetChange.mockRejectedValueOnce(error);
    mockRestoreActiveAssetAfterFailedChange.mockRejectedValueOnce(error);

    await act(async () => {
      await expect(
        result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'ETH',
        }),
      ).rejects.toThrow('Bridge error');
    });

    // The request is still the service's current one, but no longer the
    // page's: its token is not taken as the order book target.
    await act(async () => {
      await result.current.current.publishOrderBookOptions({
        coin: 'BTC',
        assetId: 0,
        nSigFigs: null,
        mantissa: null,
      });
    });
    expect(mockSetActiveOrderBookOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ requestId: undefined }),
    );
    expect(getOrderBookCoin()).toBe('@150');
    expect(getMode()).toBe('spot');
  });

  it('puts the market back when a switch fails before its first write after an earlier one of the page had written', async () => {
    const { store, result, getMode } = setup('spot');
    // The first switch sets the perp mode and is still clearing the
    // contexts when the next one begins.
    mockClearActiveAssetCtxForActiveAssetChange.mockImplementationOnce(
      () => new Promise(() => {}),
    );
    await act(async () => {
      void result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'ETH',
      });
    });
    expect(getMode()).toBe('perp');
    mockSetTradingModeForActiveAssetChange.mockRejectedValueOnce(
      new OneKeyLocalError('Bridge error'),
    );

    await act(async () => {
      await expect(
        result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'SOL',
        }),
      ).rejects.toThrow('Bridge error');
    });

    // The mode the first switch left behind goes back with the page.
    expect(mockRestoreActiveAssetAfterFailedChange).toHaveBeenCalledTimes(1);
    expect(getMode()).toBe('spot');
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'spot',
      coin: '@107',
    });
  });

  it('puts the market back when the service had the mode in before its call failed', async () => {
    const { store, result, getMode } = setup('spot');
    // The mode takes effect in the service, whose write to storage fails.
    mockSetTradingModeForActiveAssetChange.mockImplementationOnce(
      async ({ requestId }) => {
        await mockSetTradingModeForActiveAssetChange.getMockImplementation()?.({
          requestId,
        });
        throw new OneKeyLocalError('Storage error');
      },
    );

    await act(async () => {
      await expect(
        result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'ETH',
        }),
      ).rejects.toThrow('Storage error');
    });

    // The page cannot tell, but the service knows the switch wrote.
    expect(getMode()).toBe('spot');
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'spot',
      coin: '@107',
    });
  });

  it.each([
    ['fails', 'fails'],
    ['lands', 'lands'],
    ['finds the service on that token already', 'shortcut'],
  ] as const)(
    'drops the price typed for a token the page showed meanwhile when asking for its own token again %s',
    async (_label, outcome) => {
      const { store, result } = setup('perp');
      store.set(perpsAllMidsAtom(), {
        mids: { BTC: '61000' },
      } as unknown as HL.IWsAllMids);
      store.set(tradingFormAtom(), {
        ...store.get(tradingFormAtom()),
        type: 'limit',
        price: '60000',
      });
      // ETH is still loading when a limit price is typed for it.
      mockChangeActiveAsset
        .mockImplementationOnce(() => new Promise(() => {}))
        .mockResolvedValueOnce(btc);
      await act(async () => {
        void result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'ETH',
        });
      });
      expect(store.get(activeTradeInstrumentAtom()).coin).toBe('ETH');
      store.set(tradingFormAtom(), {
        ...store.get(tradingFormAtom()),
        price: '1700',
        hasTpsl: true,
        slType: 'price',
        slValue: '1500',
        tpType: 'percentage',
        tpValue: '10',
      });
      // BTC is picked again, and shows at once.
      if (outcome === 'fails') {
        mockClearActiveAssetCtxForActiveAssetChange.mockRejectedValueOnce(
          new OneKeyLocalError('Bridge error'),
        );
      }
      if (outcome === 'shortcut') {
        // That switch is still clearing the contexts when BTC is picked
        // once more, which has nothing left to switch.
        mockClearActiveAssetCtxForActiveAssetChange.mockImplementationOnce(
          () => new Promise(() => {}),
        );
        await act(async () => {
          void result.current.current.switchTradeInstrument({
            mode: 'perp',
            coin: 'BTC',
          });
        });
      }

      await act(async () => {
        const again = result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'BTC',
        });
        if (outcome === 'fails') {
          await expect(again).rejects.toThrow('Bridge error');
        } else {
          await expect(again).resolves.toBe(true);
        }
      });

      // BTC shows either way, with an order of its own again: none of what
      // was given for ETH, a price or a gain, is BTC's.
      expect(store.get(activeTradeInstrumentAtom()).coin).toBe('BTC');
      expect(store.get(tradingFormAtom())).toMatchObject({
        price: formatPriceToSignificantDigits('61000'),
        hasTpsl: false,
        slValue: '',
        tpValue: '',
      });
    },
  );

  it('keeps what is typed for a token while it loads when its switch lands', async () => {
    const { store, result } = setup('perp');
    store.set(perpsAllMidsAtom(), {
      mids: { ETH: '1700' },
    } as unknown as HL.IWsAllMids);
    store.set(tradingFormAtom(), {
      ...store.get(tradingFormAtom()),
      type: 'limit',
      price: '60000',
      hasTpsl: true,
      slType: 'price',
      slValue: '58000',
    });
    const eth = createDeferred<IPerpsActiveAssetAtom>();
    mockChangeActiveAsset.mockImplementationOnce(() => eth.promise);
    let landing: Promise<boolean> | undefined;
    await act(async () => {
      landing = result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'ETH',
      });
    });
    // ETH shows: BTC's prices are gone, and the limit price is ETH's mid.
    expect(store.get(tradingFormAtom())).toMatchObject({
      price: formatPriceToSignificantDigits('1700'),
      slValue: '',
    });
    // An order is begun for ETH before its switch has landed.
    const typed = { price: '1650', size: '3', slValue: '1500' } as const;
    store.set(tradingFormAtom(), { ...store.get(tradingFormAtom()), ...typed });

    await act(async () => {
      eth.resolve({
        coin: 'ETH',
        assetId: 1,
        universe: { assetId: 1, name: 'ETH', szDecimals: 4, maxLeverage: 25 },
        margin: undefined,
      } as IPerpsActiveAssetAtom);
      await expect(landing).resolves.toBe(true);
    });

    // It is ETH's, and still there to be confirmed with its stop loss.
    expect(store.get(tradingFormAtom())).toMatchObject({
      ...typed,
      hasTpsl: true,
    });
  });

  it('keeps the order begun on its spot token, with its type, when the page takes the market back for it', async () => {
    const { store, result, getMode, getSpotAsset } = setup('spot');
    jest.spyOn(spotAssetCtxsMapAtom, 'get').mockResolvedValue({});
    jest
      .spyOn(perpsTradingPreferencesAtom, 'get')
      .mockResolvedValue({ sizeInputUnit: 'usd' } as Awaited<
        ReturnType<typeof perpsTradingPreferencesAtom.get>
      >);
    const universe = { name: '@107', assetId: 10_107 } as HL.ISpotUniverse;
    store.set(activeTradeInstrumentAtom(), {
      mode: 'spot',
      coin: '@107',
      assetId: 10_107,
      universe,
    });
    // A limit order begun on the pair.
    const draft = { type: 'limit', price: '62', size: '2' } as const;
    store.set(tradingFormAtom(), { ...store.get(tradingFormAtom()), ...draft });
    // Another extension tab moved the market to a perp token.
    await tradingModeAtom.set('perp');

    let switched: boolean | undefined;
    await act(async () => {
      switched = await result.current.current.switchTradeInstrument({
        mode: 'spot',
        coin: '@107',
        spotUniverse: universe,
      });
    });

    // The whole switch, and still a limit order at the price given: a
    // market order of that size would not be what was asked for.
    expect(switched).toBe(true);
    expect(getMode()).toBe('spot');
    expect(getSpotAsset()).toMatchObject({ coin: '@107' });
    expect(store.get(tradingFormAtom())).toMatchObject(draft);
  });

  it('begins a spot order as a standard market order when the page shows a spot token', async () => {
    const { store, result } = setup('perp');
    jest.spyOn(spotAssetCtxsMapAtom, 'get').mockResolvedValue({});
    store.set(tradingFormAtom(), {
      ...store.get(tradingFormAtom()),
      type: 'limit',
      price: '60000',
      size: '2',
      hasTpsl: true,
      orderMode: 'scale',
    });
    // The switch is still clearing the contexts.
    mockClearActiveAssetCtxForActiveAssetChange.mockImplementationOnce(
      () => new Promise(() => {}),
    );

    await act(async () => {
      void result.current.current.switchTradeInstrument({
        mode: 'spot',
        coin: '@150',
        spotUniverse: { name: '@150', assetId: 10_150 } as HL.ISpotUniverse,
      });
    });

    expect(store.get(activeTradeInstrumentAtom()).coin).toBe('@150');
    expect(store.get(tradingFormAtom())).toMatchObject({
      type: 'market',
      orderMode: 'standard',
      hasTpsl: false,
      price: '',
      size: '',
    });
  });

  // A market that takes one decimal in a price: HL allows 6 minus the size
  // decimals.
  const lowPrecision: IPerpsActiveAssetAtom = {
    coin: 'ETH',
    assetId: 1,
    universe: {
      assetId: 1,
      name: 'ETH',
      szDecimals: 5,
      maxLeverage: 25,
    } as IPerpsUniverse,
    margin: undefined,
  };

  it.each([
    ['left it blank', undefined, formatPriceToSignificantDigits('1.25', 5)],
    ['typed a price', '1.3', '1.3'],
    ['cleared it', '', ''],
  ] as const)(
    'starts a limit price from a mid that came in while the token loaded, unless the user %s',
    async (_label, edit, expected) => {
      const { store, result } = setup('perp');
      store.set(tradingFormAtom(), {
        ...store.get(tradingFormAtom()),
        type: 'limit',
        price: '60000',
      });
      const eth = createDeferred<IPerpsActiveAssetAtom>();
      mockChangeActiveAsset.mockImplementationOnce(() => eth.promise);
      let landing: Promise<boolean> | undefined;
      await act(async () => {
        landing = result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'ETH',
        });
      });
      // No mid for ETH yet: BTC's price is gone and nothing takes its place.
      expect(store.get(tradingFormAtom()).price).toBe('');
      act(() => {
        store.set(perpsAllMidsAtom(), {
          mids: { ETH: '1.25' },
        } as unknown as HL.IWsAllMids);
        if (edit !== undefined) {
          result.current.current.updateTradingForm({ price: '1' });
          result.current.current.updateTradingForm({ price: edit });
        }
      });

      await act(async () => {
        eth.resolve(lowPrecision);
        await expect(landing).resolves.toBe(true);
      });

      // At the precision of the loaded market, which an order is cut to.
      expect(expected).not.toBe('1.25');
      expect(store.get(tradingFormAtom()).price).toBe(expected);
    },
  );

  it('sets a limit price begun from the mid again at the precision of the loaded market', async () => {
    const { store, result } = setup('perp');
    store.set(perpsAllMidsAtom(), {
      mids: { ETH: '1.25' },
    } as unknown as HL.IWsAllMids);
    store.set(tradingFormAtom(), {
      ...store.get(tradingFormAtom()),
      type: 'limit',
      price: '60000',
    });
    const eth = createDeferred<IPerpsActiveAssetAtom>();
    mockChangeActiveAsset.mockImplementationOnce(() => eth.promise);
    let landing: Promise<boolean> | undefined;
    await act(async () => {
      landing = result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'ETH',
      });
    });
    // Shown before the market has loaded, without its precision.
    expect(store.get(tradingFormAtom()).price).toBe('1.25');

    await act(async () => {
      eth.resolve(lowPrecision);
      await expect(landing).resolves.toBe(true);
    });

    expect(store.get(tradingFormAtom()).price).toBe(
      formatPriceToSignificantDigits('1.25', 5),
    );
  });

  it.each([
    ['fails', 'fails'],
    ['is left for that token again', 'returns'],
  ] as const)(
    'gives an order the settings the one on its token had when a spot switch %s',
    async (_label, outcome) => {
      const { store, result } = setup('perp');
      jest.spyOn(spotAssetCtxsMapAtom, 'get').mockResolvedValue({});
      store.set(perpsAllMidsAtom(), {
        mids: { BTC: '61000' },
      } as unknown as HL.IWsAllMids);
      const settings = {
        type: 'limit',
        orderMode: 'scale',
        hasTpsl: true,
      } as const;
      store.set(tradingFormAtom(), {
        ...store.get(tradingFormAtom()),
        ...settings,
        price: '60000',
        size: '2',
      });
      if (outcome === 'fails') {
        mockClearActiveAssetCtxForActiveAssetChange.mockRejectedValueOnce(
          new OneKeyLocalError('Bridge error'),
        );
      } else {
        mockClearActiveAssetCtxForActiveAssetChange.mockImplementationOnce(
          () => new Promise(() => {}),
        );
        mockChangeActiveAsset.mockResolvedValueOnce(btc);
      }

      await act(async () => {
        const toSpot = result.current.current.switchTradeInstrument({
          mode: 'spot',
          coin: '@150',
          spotUniverse: { name: '@150', assetId: 10_150 } as HL.ISpotUniverse,
        });
        if (outcome === 'fails') {
          await expect(toSpot).rejects.toThrow('Bridge error');
        } else {
          void toSpot;
        }
      });
      if (outcome === 'returns') {
        // The spot pair shows with an order of its own kind.
        expect(store.get(tradingFormAtom())).toMatchObject({
          type: 'market',
          hasTpsl: false,
        });
        await act(async () => {
          await expect(
            result.current.current.switchTradeInstrument({
              mode: 'perp',
              coin: 'BTC',
            }),
          ).resolves.toBe(true);
        });
      }

      // Back on BTC: a new order, of the kind the one there was, and not a
      // market order without the TP/SL that had been chosen.
      expect(store.get(activeTradeInstrumentAtom()).coin).toBe('BTC');
      expect(store.get(tradingFormAtom())).toMatchObject({
        ...settings,
        size: '',
        price: formatPriceToSignificantDigits('61000'),
      });
    },
  );

  it('gives a trigger order its kind and reduce-only choice back when the switch after it fails', async () => {
    const { store, result } = setup('perp');
    const ticket = {
      orderMode: 'trigger',
      triggerOrderType: ETriggerOrderType.TRIGGER_LIMIT,
      triggerReduceOnly: true,
      side: 'short',
    } as const;
    store.set(tradingFormAtom(), {
      ...store.get(tradingFormAtom()),
      ...ticket,
    });
    let failChange: (error: Error) => void = () => {};
    mockChangeActiveAsset.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          failChange = reject;
        }),
    );
    let failed: Promise<boolean> | undefined;
    await act(async () => {
      failed = result.current.current.switchTradeInstrument({
        mode: 'perp',
        coin: 'ETH',
      });
    });
    // Chosen for ETH while it loads.
    act(() => {
      result.current.current.updateTradingForm({
        triggerOrderType: ETriggerOrderType.TRIGGER_MARKET,
        triggerReduceOnly: false,
        side: 'long',
      });
    });

    await act(async () => {
      failChange(new OneKeyLocalError('Network error'));
      await expect(failed).rejects.toThrow('Network error');
    });

    // A trigger market order that may add to a position was ETH's choice.
    expect(store.get(activeTradeInstrumentAtom()).coin).toBe('BTC');
    expect(store.get(tradingFormAtom())).toMatchObject(ticket);
  });

  it('begins no order sized by a share of the balance when the page comes back to its spot pair', async () => {
    const { store, result } = setup('spot');
    store.set(tradingFormAtom(), {
      ...store.get(tradingFormAtom()),
      type: 'market',
      sizeInputMode: EPerpsSizeInputMode.SLIDER,
      sizePercent: 50,
    });
    mockClearActiveAssetCtxForActiveAssetChange.mockRejectedValueOnce(
      new OneKeyLocalError('Bridge error'),
    );

    await act(async () => {
      await expect(
        result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'ETH',
        }),
      ).rejects.toThrow('Bridge error');
    });

    // Half of the balance was the size of the order that went.
    expect(store.get(activeTradeInstrumentAtom()).mode).toBe('spot');
    expect(store.get(tradingFormAtom())).toMatchObject({
      sizeInputMode: EPerpsSizeInputMode.MANUAL,
      sizePercent: 0,
      size: '',
    });
  });

  it('starts the limit price of the token the page goes back to at the precision of its market', async () => {
    // BTC here takes one decimal in a price: HL allows 6 minus the size
    // decimals, which are 5.
    const { store, result } = setup('perp');
    jest.spyOn(spotAssetCtxsMapAtom, 'get').mockResolvedValue({});
    store.set(perpsAllMidsAtom(), {
      mids: { BTC: '1.25' },
    } as unknown as HL.IWsAllMids);
    store.set(tradingFormAtom(), {
      ...store.get(tradingFormAtom()),
      type: 'limit',
      price: '1.2',
    });
    mockClearActiveAssetCtxForActiveAssetChange.mockRejectedValueOnce(
      new OneKeyLocalError('Bridge error'),
    );

    await act(async () => {
      await expect(
        result.current.current.switchTradeInstrument({
          mode: 'spot',
          coin: '@150',
          spotUniverse: { name: '@150', assetId: 10_150 } as HL.ISpotUniverse,
        }),
      ).rejects.toThrow('Bridge error');
    });

    const price = formatPriceToSignificantDigits('1.25', 5);
    expect(price).not.toBe('1.25');
    expect(store.get(tradingFormAtom())).toMatchObject({
      type: 'limit',
      price,
    });
  });

  it('clears a TP/SL given as a price for the token before when a switch lands', async () => {
    const { store, result } = setup('perp');
    store.set(tradingFormAtom(), {
      ...store.get(tradingFormAtom()),
      hasTpsl: true,
      tpType: 'price',
      tpValue: '65000',
      slType: 'percentage',
      slValue: '5',
    });
    mockChangeActiveAsset.mockResolvedValueOnce({
      coin: 'ETH',
      assetId: 1,
      universe: { assetId: 1, name: 'ETH', szDecimals: 4, maxLeverage: 25 },
      margin: undefined,
    });

    await act(async () => {
      await expect(
        result.current.current.switchTradeInstrument({
          mode: 'perp',
          coin: 'ETH',
        }),
      ).resolves.toBe(true);
    });

    // BTC's take profit price is none for ETH; a loss holds for any token.
    expect(store.get(tradingFormAtom())).toMatchObject({
      tpValue: '',
      slValue: '5',
    });
  });

  it('goes back to the token it showed when the service fails a spot switch at setting the mode', async () => {
    const { store, result, getMode } = setup('perp');
    mockSetTradingModeForActiveAssetChange.mockRejectedValueOnce(
      new OneKeyLocalError('Bridge error'),
    );

    await act(async () => {
      await expect(
        result.current.current.switchTradeInstrument({
          mode: 'spot',
          coin: '@150',
          spotUniverse: { name: '@150', assetId: 10_150 } as HL.ISpotUniverse,
        }),
      ).rejects.toThrow('Bridge error');
    });

    expect(getMode()).toBe('perp');
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'perp',
      coin: 'BTC',
      assetId: 0,
    });
  });

  it('leaves the page where it is for a spot token whose markets have not loaded when its caller needs the metadata', async () => {
    const { store, result, getMode } = setup('perp');

    let switched: boolean | undefined;
    await act(async () => {
      switched = await result.current.current.switchTradeInstrument({
        mode: 'spot',
        coin: '@999',
        // As a chart panel asks, which returns its selection otherwise.
        requireSpotMetadata: true,
      });
    });

    expect(switched).toBe(false);
    expect(getMode()).toBe('perp');
    expect(spotActiveAssetAtom.set).not.toHaveBeenCalled();
    expect(store.get(activeTradeInstrumentAtom())).toMatchObject({
      mode: 'perp',
      coin: 'BTC',
    });
  });
});

describe('useHyperliquidActions.ensureTradingEnabled', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDialogShow.mockReturnValue({
      close: mockDialogClose,
      getForm: () => undefined,
      isExist: () => true,
    });
    jest.spyOn(perpsActiveAccountAtom, 'get').mockResolvedValue({
      accountId: 'hd-1',
      accountAddress: '0xabc',
      indexedAccountId: null,
      deriveType: 'default',
    });
    mockRefreshHyperLiquidAgentPasswordStatus.mockResolvedValue({
      isPasswordSet: true,
      requiresPasswordSetupOrVerify: true,
    });
    mockCheckPerpsAccountStatus.mockResolvedValue(undefined);
    mockShowDepositWithdrawModal.mockResolvedValue(undefined);
    mockShowHyperliquidTermsDialog.mockResolvedValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([undefined, 'agent'] as const)(
    'rejects a stale enable dialog before password or authorization (%s)',
    async (signingMode) => {
      const accountStatus = buildPerpsAccountStatus(false);
      if (accountStatus.details) accountStatus.details.signingMode = 'main';
      const live = jest.spyOn(perpsActiveAccountStatusAtom, 'get');
      live.mockResolvedValue(accountStatus);
      const onConfirm = jest.fn();
      void showEnableTradingStepsDialog({
        accountStatus,
        signingMode,
        onConfirm,
      });
      await waitFor(() => expect(mockDialogShow).toHaveBeenCalledTimes(1));
      const dialog = render(
        mockDialogShow.mock.calls[0][0].renderContent as ReactElement,
      );
      live.mockResolvedValue({ ...accountStatus, accountAddress: '0xdef' });
      fireEvent.click(dialog.getByTestId('perp-enable-trading-steps-continue'));
      await waitFor(() => expect(mockDialogClose).toHaveBeenCalled());
      expect(onConfirm).not.toHaveBeenCalled();
      expect(
        mockPromptHyperLiquidAgentPasswordSetupOrVerify,
      ).not.toHaveBeenCalled();
    },
  );

  it('uses the fresh, password- and terms-gated enable-trading flow', async () => {
    const passwordDeferred = createDeferred<void>();
    const enabledStatus = buildPerpsAccountStatus(true);
    const callOrder: string[] = [];
    jest
      .spyOn(perpsActiveAccountStatusAtom, 'get')
      .mockResolvedValue(buildPerpsAccountStatus(false));
    mockCheckPerpsAccountStatus.mockImplementation(async () => {
      callOrder.push('checkStatus');
    });
    mockPromptHyperLiquidAgentPasswordSetupOrVerify.mockImplementation(
      async () => {
        callOrder.push('password');
        await passwordDeferred.promise;
      },
    );
    mockShowHyperliquidTermsDialog.mockImplementation(async () => {
      callOrder.push('terms');
      return true;
    });
    mockEnableTrading.mockImplementation(async () => {
      callOrder.push('enableTrading');
      return enabledStatus;
    });

    const { result } = renderHook(
      () => ({
        actions: useHyperliquidActions(),
        firstDepositAction: useFirstDepositAction(),
      }),
      {
        wrapper: createWrapper(),
      },
    );

    const ensureTradingPromise =
      result.current.actions.current.ensureTradingEnabled(
        result.current.firstDepositAction,
      );
    const ensureTradingErrorPromise = ensureTradingPromise.catch(
      (error: unknown) => error,
    );
    await waitFor(() => expect(mockDialogShow).toHaveBeenCalledTimes(1));
    expect(callOrder).toEqual(['checkStatus']);

    const dialogOptions = mockDialogShow.mock.calls[0]?.[0];
    const dialogContent = dialogOptions?.renderContent;
    expect(dialogContent).toBeTruthy();
    const dialog = render(dialogContent as ReactElement);

    fireEvent.click(dialog.getByTestId('perp-enable-trading-steps-continue'));

    await waitFor(() =>
      expect(
        mockPromptHyperLiquidAgentPasswordSetupOrVerify,
      ).toHaveBeenCalledTimes(1),
    );
    expect(mockEnableTrading).not.toHaveBeenCalled();
    expect(mockShowHyperliquidTermsDialog).not.toHaveBeenCalled();
    expect(callOrder).toEqual(['checkStatus', 'password']);

    await act(async () => {
      passwordDeferred.resolve();
      await passwordDeferred.promise;
    });

    await waitFor(() => expect(mockEnableTrading).toHaveBeenCalledTimes(1));
    expect(mockEnableTrading).toHaveBeenCalledWith({
      accountId: 'hd-1',
      accountAddress: '0xabc',
      mode: 'agent',
      requireCurrentMode: true,
    });
    expect(await ensureTradingErrorPromise).toBeInstanceOf(Error);
    expect(callOrder).toEqual([
      'checkStatus',
      'password',
      'terms',
      'enableTrading',
    ]);
  });
});

const pageSigner = { accountId: 'wallet-a', mode: 'agent' } as const;

function setPageSigner() {
  const accountAddress = '0xabcd';
  jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
    accountId: pageSigner.accountId,
    accountAddress,
    indexedAccountId: null,
    deriveType: 'default',
  });
  const { details } = buildPerpsAccountStatus(true);
  if (details) {
    jotaiDefaultStore.set(perpsActiveAccountStatusInfoAtom.atom(), {
      accountAddress,
      details,
    });
  }
}

const positions: HL.IPerpsAssetPosition[] = [
  ['BTC', '0.1'],
  ['ETH', '-2'],
].map(([coin, szi]) => ({
  type: 'oneWay',
  position: {
    coin,
    szi,
    leverage: { type: 'cross', value: 2 },
    entryPx: '100',
    positionValue: '10',
    unrealizedPnl: '0',
    returnOnEquity: '0',
    marginUsed: '5',
    liquidationPx: null,
    maxLeverage: 20,
    cumFunding: { allTime: '0', sinceOpen: '0', sinceChange: '0' },
  },
}));

describe('useHyperliquidActions.loadTwapData', () => {
  const accountAddress = '0xabcd';
  const state: HL.ITwapState = {
    coin: 'BTC',
    executedNtl: '0',
    trigger: null,
    stopPx: null,
    executedSz: '0',
    minutes: 5,
    randomize: false,
    reduceOnly: false,
    side: 'B',
    sz: '1',
    timestamp: 1,
    user: accountAddress,
  };

  const activeAccount = {
    accountId: null,
    indexedAccountId: null,
    deriveType: 'default' as const,
    accountAddress,
  } satisfies IPerpsActiveAccountAtom;

  beforeEach(() => {
    setPageSigner();
    mockChangeActivePerpsAccount.mockReset();
    mockGetTwapStates.mockReset();
    mockGetTwapHistory.mockReset().mockResolvedValue([]);
    mockGetTwapSliceFills.mockReset().mockResolvedValue([]);
    jest.spyOn(perpsActiveAccountAtom, 'get').mockResolvedValue(activeAccount);
  });

  afterEach(() => jest.restoreAllMocks());

  const setup = () => {
    const store = createStore();
    const existingOrders = [
      { twapId: 1, state, dex: '' },
      { twapId: 2, state: { ...state, coin: 'xyz:BTC' }, dex: 'xyz' },
    ];
    store.set(perpsActiveTwapOrdersAtom(), {
      accountAddress,
      twapOrders: existingOrders,
      twapOrdersByCoin: {},
    });
    const { result } = renderHook(() => useHyperliquidActions(), {
      wrapper: createWrapper(store),
    });
    return { store, result, existingOrders };
  };

  it.each([
    ['standard', 'slider', 'pro', false, '1'],
    ['scale', 'slider', 'pro', false, '1'],
    ['twap', 'slider', 'pro', false, '1'],
    ['standard', 'manual', 'pro', false, '1.5'],
    ['standard', 'slider', 'simple', false, '2'],
    ['standard', 'slider', 'pro', true, '2'],
  ] as const)(
    'keeps reviewed size only for opening perpetual sliders: %s %s %s reduce=%s',
    async (orderMode, input, tradingUiMode, reduceOnly, expectedSize) => {
      const asset = { coin: 'BTC', assetId: 0, universe: undefined };
      jest.spyOn(tradingModeAtom, 'get').mockResolvedValue('perp');
      jest.spyOn(spotActiveAssetAtom, 'get').mockResolvedValue({
        coin: '',
        assetId: undefined,
        universe: undefined,
      });
      jest.spyOn(spotActiveAssetCtxAtom, 'get').mockResolvedValue(undefined);
      jest.spyOn(perpsActiveAssetAtom, 'get').mockResolvedValue({
        ...asset,
        margin: undefined,
      });
      jest.spyOn(perpsActiveAssetCtxAtom, 'get').mockResolvedValue({
        ...asset,
        ctx: { ...formatAssetCtx(null), markPrice: '100', midPrice: '100' },
      });
      jest.spyOn(perpsActiveAssetDataAtom, 'get').mockResolvedValue({
        assetId: 0,
        coin: 'BTC',
        accountAddress,
        // A later account mark must not change sizing on unrelated paths.
        markPx: '101',
        leverage: { type: 'cross', value: 10 },
        maxTradeSzs: ['4', '6'],
        availableToTrade: ['40', '60'],
      });
      mockGetTwapStates.mockResolvedValue(undefined);
      const { store, result } = setup();
      store.set(activeTradeInstrumentAtom(), { mode: 'perp', ...asset });
      const send =
        orderMode === 'twap' ? mockPlaceTwapOrder : mockSubmitSizedOrder;
      send.mockClear().mockResolvedValue({ status: 'ok' });
      const formData = {
        ...store.get(tradingFormAtom()),
        orderMode,
        sizeInputMode:
          input === 'slider'
            ? EPerpsSizeInputMode.SLIDER
            : EPerpsSizeInputMode.MANUAL,
        size: '1.5',
        sizePercent: 50,
        reviewedSize: tradingUiMode === 'pro' && !reduceOnly ? '1' : undefined,
        reduceOnly,
        scaleLowerPrice: '90',
        scaleUpperPrice: '110',
        scaleOrderCount: '2',
        twapDurationMinutes: '5',
      };
      await act(async () => {
        await result.current.current.submitOrder({
          assetId: 0,
          expectedAccountAddress: accountAddress,
          expectedSigner: pageSigner,
          price: '100',
          tradingUiMode,
          formData,
        });
      });
      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ size: expectedSize }),
      );
      if (expectedSize === '1') {
        expect(send.mock.calls[0][0]).toHaveProperty('fromPerpSlider', true);
      } else {
        expect(send.mock.calls[0][0]).not.toHaveProperty('fromPerpSlider');
      }
    },
  );

  const setupSlider = (owner: string) => {
    mockGetTwapStates.mockResolvedValue(undefined);
    const { store, result } = setup();
    const asset = { coin: 'BTC', assetId: 0, universe: undefined };
    store.set(activeTradeInstrumentAtom(), { ...asset, mode: 'perp' });
    jest.spyOn(perpsActiveAssetAtom, 'get').mockResolvedValue({
      ...asset,
      margin: undefined,
    });
    jest.spyOn(perpsActiveAssetCtxAtom, 'get').mockResolvedValue({
      ...asset,
      ctx: { ...formatAssetCtx(null), markPrice: '100', midPrice: '100' },
    });
    jest.spyOn(perpsActiveAssetDataAtom, 'get').mockResolvedValue({
      coin: asset.coin,
      assetId: asset.assetId,
      accountAddress: owner,
      leverage: { type: 'cross', value: 2 },
      markPx: '100',
      maxTradeSzs: ['2', '2'],
      availableToTrade: ['100', '100'],
    });
    mockSubmitSizedOrder.mockClear().mockResolvedValue({ status: 'ok' });
    mockPlaceTwapOrder.mockReset().mockResolvedValue({ status: 'ok' });
    const params = {
      assetId: asset.assetId,
      price: '100',
      expectedAccountAddress: accountAddress,
      formData: {
        ...store.get(tradingFormAtom()),
        sizeInputMode: EPerpsSizeInputMode.SLIDER,
        sizePercent: 50,
        triggerPrice: '105',
        scaleLowerPrice: '80',
        scaleUpperPrice: '120',
        twapDurationMinutes: '5',
      },
    };
    return { actions: result.current.current, params, store };
  };

  it.each([
    'placeOrder',
    'orderOpen',
    'triggerOrder',
    'placeScaleOrder',
    'placeTwapOrder',
  ] as const)(
    'rejects sizing data from another account for %s',
    async (name) => {
      const { actions, params } = setupSlider('0x1234');
      const submit: (order: typeof params) => Promise<unknown> = actions[name];
      await act(async () => {
        await expect(submit(params)).rejects.toThrow(
          ETranslations.active_trading_account_changed__msg,
        );
      });
      expect(mockSubmitSizedOrder).not.toHaveBeenCalled();
      expect(mockPlaceTwapOrder).not.toHaveBeenCalled();
    },
  );

  it('does not use a reduce-only trigger after the position owner changes', async () => {
    const { actions, params, store } = setupSlider(accountAddress);
    store.set(perpsActivePositionAtom(), {
      accountAddress: '0x1234',
      activePositions: [],
    });
    await act(async () => {
      await expect(
        actions.triggerOrder({
          ...params,
          formData: {
            ...params.formData,
            triggerReduceOnly: true,
            reviewedSize: '1',
          },
        }),
      ).rejects.toThrow(ETranslations.target_market_data_changed__msg);
    });
    expect(mockSubmitSizedOrder).not.toHaveBeenCalled();
  });

  it('keeps a full trigger limit size when only the market mark moves', async () => {
    const { actions, params } = setupSlider(accountAddress);
    jest.mocked(perpsActiveAssetCtxAtom.get).mockResolvedValue({
      coin: 'BTC',
      assetId: 0,
      ctx: { ...formatAssetCtx(null), markPrice: '100.2', midPrice: '100' },
    });
    // 100 margin at 2x / 80 limit = 2.5, even when the two marks differ.
    await act(async () => {
      await actions.triggerOrder({
        ...params,
        formData: {
          ...params.formData,
          triggerOrderType: ETriggerOrderType.TRIGGER_LIMIT,
          triggerPrice: '85',
          executionPrice: '80',
          sizePercent: 100,
          reviewedSize: '2.5',
        },
      });
    });
    expect(mockSubmitSizedOrder).toHaveBeenCalledWith(
      expect.objectContaining({ size: '2.5' }),
    );
  });

  it('keeps reduce-only and the confirmed size when opening capacity changes', async () => {
    const { actions, params } = setupSlider(accountAddress);
    await act(async () => {
      await actions.orderOpen({
        ...params,
        formData: {
          ...params.formData,
          reviewedSize: '2.01',
          reduceOnly: true,
        },
      });
    });
    expect(mockSubmitSizedOrder).toHaveBeenCalledTimes(1);
    expect(mockSubmitSizedOrder).toHaveBeenCalledWith(
      expect.objectContaining({ size: '2.01', reduceOnly: true }),
    );
    expect(mockSubmitSizedOrder.mock.calls[0][0]).not.toHaveProperty(
      'fromPerpSlider',
    );
  });

  it.each([EPerpsSizeInputMode.SLIDER, EPerpsSizeInputMode.MANUAL])(
    'keeps the live TWAP minimum for a reviewed %s order',
    async (sizeInputMode) => {
      const { actions, params } = setupSlider(accountAddress);
      jest.mocked(perpsActiveAssetCtxAtom.get).mockResolvedValue({
        coin: 'BTC',
        assetId: 0,
        ctx: { ...formatAssetCtx(null), markPrice: '99.99', midPrice: '99.99' },
      });
      await act(async () => {
        await expect(
          actions.placeTwapOrder({
            ...params,
            formData: {
              ...params.formData,
              sizeInputMode,
              size: '1',
              orderMode: 'twap',
              reviewedSize: '1',
            },
          }),
        ).rejects.toThrow();
      });
      expect(mockPlaceTwapOrder).not.toHaveBeenCalled();
    },
  );

  it('retains the TWAP slider capacity check', async () => {
    const { actions, params } = setupSlider(accountAddress);
    const submit = (reviewedSize: string) =>
      actions.placeTwapOrder({
        ...params,
        formData: { ...params.formData, orderMode: 'twap', reviewedSize },
      });
    await act(async () => {
      await submit('2');
      await expect(submit('2.01')).rejects.toThrow(
        ETranslations.target_market_data_changed__msg,
      );
    });
    expect(mockPlaceTwapOrder).toHaveBeenCalledTimes(1);
    expect(mockPlaceTwapOrder).toHaveBeenCalledWith(
      expect.objectContaining({ size: '2' }),
    );
  });

  it.each(['standard', 'trigger', 'scale'] as const)(
    'keeps the reviewed slider quantity when estimates move for %s',
    async (orderMode) => {
      const { actions, params } = setupSlider(accountAddress);
      jest.spyOn(tradingModeAtom, 'get').mockResolvedValue('perp');
      jest.spyOn(spotActiveAssetAtom, 'get').mockResolvedValue({
        coin: '',
        assetId: undefined,
        universe: undefined,
      });
      jest.spyOn(spotActiveAssetCtxAtom, 'get').mockResolvedValue(undefined);
      jest.mocked(perpsActiveAssetCtxAtom.get).mockResolvedValue({
        coin: 'BTC',
        assetId: 0,
        ctx: {
          ...formatAssetCtx(null),
          markPrice: orderMode === 'trigger' ? '101' : '99.99',
          midPrice: '100',
        },
      });
      const submit = (reviewedSize: string) =>
        actions.submitOrder({
          ...params,
          expectedSigner: pageSigner,
          formData: {
            ...params.formData,
            orderMode,
            triggerReduceOnly: false,
            reviewedSize,
          },
        });
      await act(async () => {
        await submit('2');
        await submit('2.01');
      });
      expect(mockSubmitSizedOrder).toHaveBeenCalledTimes(2);
      expect(mockSubmitSizedOrder).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ size: '2' }),
      );
      expect(mockSubmitSizedOrder).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ size: '2.01' }),
      );
    },
  );

  it.each([
    ['short', 'BTC', '100', '51'],
    ['long', 'USDC', '1200', '601'],
  ] as const)(
    'preserves the reviewed spot %s size across a balance update',
    async (side, coin, total, hold) => {
      const { actions, params, store } = setupSlider(accountAddress);
      store.set(activeTradeInstrumentAtom(), {
        mode: 'spot',
        coin: '@1',
        assetId: 10_001,
        universe: {
          baseName: 'BTC',
          quoteName: 'USDC',
          baseSzDecimals: 2,
        } as HL.ISpotUniverse,
      });
      store.set(tradingFormEnvAtom(), {
        markPrice: '10',
        maxTradeSzs: ['100', '100'],
        szDecimals: 2,
      });
      const setBalance = (reserved: string) =>
        jotaiDefaultStore.set(spotBalancesAtom.atom(), {
          isLoaded: true,
          balances: [{ coin, token: 1, entryNtl: '0', total, hold: reserved }],
        });
      const order = {
        ...params,
        assetId: 10_001,
        price: '12',
        formData: {
          ...params.formData,
          side,
          type: 'limit' as const,
          reviewedSize: '50',
        },
      };
      const previous = jotaiDefaultStore.get(spotBalancesAtom.atom());
      try {
        await act(async () => {
          setBalance('0');
          await actions.placeSpotOrder(order);
          expect(mockSubmitSizedOrder).toHaveBeenCalledWith(
            expect.objectContaining({ sz: '50' }),
          );
          setBalance(hold);
          await actions.placeSpotOrder(order);
        });
        expect(mockSubmitSizedOrder).toHaveBeenCalledTimes(2);
        expect(mockSubmitSizedOrder).toHaveBeenLastCalledWith(
          expect.objectContaining({ sz: '50' }),
        );
      } finally {
        jotaiDefaultStore.set(spotBalancesAtom.atom(), previous);
      }
    },
  );

  it.each([
    [EPerpsSizeInputMode.MANUAL, false, '0.07'],
    [EPerpsSizeInputMode.SLIDER, true, '0.05'],
  ] as const)(
    'sizes %s scale orders without relying on trading capacity (reduce-only: %s)',
    async (sizeInputMode, scaleReduceOnly, size) => {
      const { actions, params, store } = setupSlider('0x1234');
      store.set(perpsActivePositionAtom(), {
        accountAddress,
        activePositions: positions,
      });
      const order = {
        ...params,
        formData: {
          ...params.formData,
          side: 'short' as const,
          sizeInputMode,
          scaleReduceOnly,
          size: '0.07',
        },
      };
      jest
        .mocked(perpsActiveAssetDataAtom.get)
        .mockResolvedValueOnce(undefined);
      await act(async () => {
        await actions.placeScaleOrder(order);
        await actions.placeScaleOrder(order);
      });
      expect(mockSubmitSizedOrder.mock.calls).toEqual([
        [expect.objectContaining({ size })],
        [expect.objectContaining({ size })],
      ]);
    },
  );

  it('sizes only for the confirmed account regardless of address casing', async () => {
    const { actions, params } = setupSlider('0xAbCd');
    await act(async () => {
      await expect(
        actions.placeTwapOrder({ ...params, expectedAccountAddress: '0x1234' }),
      ).rejects.toThrow(ETranslations.active_trading_account_changed__msg);
      jest
        .mocked(perpsActiveAssetDataAtom.get)
        .mockResolvedValueOnce(undefined);
      await expect(actions.placeTwapOrder(params)).rejects.toThrow(
        ETranslations.target_market_data_changed__msg,
      );
      await actions.placeTwapOrder(params);
    });
    expect(mockPlaceTwapOrder).toHaveBeenCalledTimes(1);
    expect(mockPlaceTwapOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        size: '1',
        expectedAccountAddress: accountAddress,
      }),
    );
  });

  it.each(['long', 'short'] as const)(
    'keeps the reviewed spot limit across a hold update (%s)',
    async (side) => {
      const { store, result } = setup();
      store.set(activeTradeInstrumentAtom(), {
        mode: 'spot',
        assetId: 10_001,
        coin: '@1',
        universe: {
          baseName: 'BTC',
          quoteName: 'USDC',
          baseSzDecimals: 5,
        } as HL.ISpotUniverse,
      });
      store.set(tradingFormEnvAtom(), {
        markPrice: '49200',
        szDecimals: 5,
        maxTradeSzs: ['0.00493', '0.00492'],
      });
      mockSubmitSizedOrder.mockClear().mockResolvedValue({ status: 'ok' });
      const previous = jotaiDefaultStore.get(spotBalancesAtom.atom());
      const funds = (hold: string) =>
        jotaiDefaultStore.set(spotBalancesAtom.atom(), {
          isLoaded: true,
          balances:
            side === 'long'
              ? [
                  {
                    token: 0,
                    coin: 'USDC',
                    total: '147.9861',
                    hold,
                    entryNtl: '0',
                  },
                ]
              : [
                  {
                    token: 1,
                    coin: 'BTC',
                    total: '0.00492',
                    hold,
                    entryNtl: '0',
                  },
                ],
        });
      const submit = () =>
        result.current.current.placeSpotOrder({
          assetId: 10_001,
          expectedAccountAddress: accountAddress,
          price: '30000',
          formData: {
            ...store.get(tradingFormAtom()),
            type: 'limit',
            side,
            sizeInputMode: EPerpsSizeInputMode.SLIDER,
            sizePercent: 50,
            reviewedSize: '0.00246',
          },
        });
      try {
        await act(async () => {
          funds('0');
          await submit();
          funds(side === 'long' ? '74.1961' : '0.00247');
          await submit();
        });
        expect(mockSubmitSizedOrder).toHaveBeenCalledTimes(2);
        expect(mockSubmitSizedOrder).toHaveBeenLastCalledWith(
          expect.objectContaining({ sz: '0.00246', fromSpotSlider: true }),
        );
      } finally {
        jotaiDefaultStore.set(spotBalancesAtom.atom(), previous);
      }
    },
  );

  it('keeps the confirmed market size and slippage reference when only the mid moves', async () => {
    const asset = { assetId: 0, coin: 'BTC', universe: undefined };
    jest
      .spyOn(perpsActiveAssetAtom, 'get')
      .mockResolvedValue({ ...asset, margin: undefined });
    jest.spyOn(perpsActiveAssetCtxAtom, 'get').mockResolvedValue({
      ...asset,
      ctx: { ...formatAssetCtx(null), markPrice: '110', midPrice: '110' },
    });
    const capacity = {
      assetId: 0,
      coin: 'BTC',
      accountAddress,
      leverage: { type: 'cross' as const, value: 10 },
      markPx: '110',
      availableToTrade: ['10', '10'] as [string, string],
    };
    const read = jest.spyOn(perpsActiveAssetDataAtom, 'get');
    read.mockResolvedValue({
      ...capacity,
      markPx: '100',
      maxTradeSzs: ['1', '2'],
    });
    const { store, result } = setup();
    store.set(activeTradeInstrumentAtom(), { mode: 'perp', ...asset });
    mockSubmitSizedOrder.mockClear().mockResolvedValue({ status: 'ok' });
    const submit = () =>
      result.current.current.orderOpen({
        assetId: 0,
        expectedAccountAddress: accountAddress,
        expectedSigner: pageSigner,
        price: '100',
        formData: {
          ...store.get(tradingFormAtom()),
          type: 'market',
          side: 'long',
          sizeInputMode: EPerpsSizeInputMode.SLIDER,
          sizePercent: 50,
          reviewedSize: '1',
        },
      });
    await act(async () => {
      await submit();
    });
    expect(mockSubmitSizedOrder).toHaveBeenCalledTimes(1);
    expect(mockSubmitSizedOrder).toHaveBeenCalledWith(
      expect.objectContaining({ price: '100', size: '1' }),
    );
  });

  it.each([false, true])(
    'forwards plain/advanced TWAP parameters to background: %s',
    async (advanced) => {
      jest.spyOn(perpsActiveAssetAtom, 'get').mockResolvedValue({
        coin: 'BTC',
        assetId: 0,
        universe: undefined,
        margin: undefined,
      });
      jest.spyOn(perpsActiveAssetCtxAtom, 'get').mockResolvedValue(undefined);
      jest.spyOn(perpsActiveAssetDataAtom, 'get').mockResolvedValue(undefined);
      mockGetTwapStates.mockResolvedValue(undefined);
      const { store, result } = setup();
      store.set(activeTradeInstrumentAtom(), {
        mode: 'perp',
        coin: 'BTC',
        assetId: 0,
        universe: undefined,
      });
      store.set(tradingFormEnvAtom(), { markPrice: '100', szDecimals: 3 });
      const triggerPrice = advanced ? '110' : '';
      const stopPrice = advanced ? '120' : '';
      mockPlaceTwapOrder.mockClear().mockResolvedValue({ status: 'ok' });
      await act(async () =>
        result.current.current.placeTwapOrder({
          assetId: 0,
          triggerAbove: advanced ? true : undefined,
          formData: {
            ...store.get(tradingFormAtom()),
            orderMode: 'twap',
            size: '1',
            twapDurationMinutes: '5',
            twapTriggerPrice: triggerPrice,
            twapStopPrice: stopPrice,
          },
        }),
      );
      expect(mockPlaceTwapOrder).toHaveBeenCalledWith({
        assetId: 0,
        isBuy: true,
        size: '1',
        reduceOnly: false,
        minutes: 5,
        randomize: true,
        triggerPrice,
        triggerAbove: advanced ? true : undefined,
        stopPrice,
        referencePrice: '100',
        markPrice: '100',
        szDecimals: 3,
      });
    },
  );

  it.each([
    ['its own token', 'BTC', true],
    ['another token', 'SOL', false],
  ] as const)(
    'submits an order only while the market the background holds is on %s',
    async (_label, marketCoin, isSubmitted) => {
      // As after another extension tab took the market: the page still shows
      // BTC, while the price and sizes in the shared atoms are SOL's.
      jest.spyOn(tradingModeAtom, 'get').mockResolvedValue('perp');
      jest.spyOn(perpsActiveAssetAtom, 'get').mockResolvedValue({
        coin: marketCoin,
        assetId: marketCoin === 'BTC' ? 0 : 5,
        universe: undefined,
        margin: undefined,
      });
      jest.spyOn(perpsActiveAssetCtxAtom, 'get').mockResolvedValue(undefined);
      jest.spyOn(perpsActiveAssetDataAtom, 'get').mockResolvedValue(undefined);
      jest.spyOn(spotActiveAssetAtom, 'get').mockResolvedValue({
        coin: '',
        assetId: undefined,
        universe: undefined,
      });
      jest.spyOn(spotActiveAssetCtxAtom, 'get').mockResolvedValue(undefined);
      mockGetTwapStates.mockResolvedValue(undefined);
      const { store, result } = setup();
      store.set(activeTradeInstrumentAtom(), {
        mode: 'perp',
        coin: 'BTC',
        assetId: 0,
        universe: undefined,
      });
      store.set(tradingFormEnvAtom(), { markPrice: '100', szDecimals: 3 });
      mockPlaceTwapOrder.mockClear().mockResolvedValue({ status: 'ok' });

      let failure: unknown;
      await act(async () => {
        try {
          await result.current.current.submitOrder({
            assetId: 0,
            expectedAccountAddress: accountAddress,
            expectedSigner: result.current.current.getOrderSigner(),
            price: '100',
            formData: {
              ...store.get(tradingFormAtom()),
              orderMode: 'twap',
              size: '1',
              twapDurationMinutes: '5',
            },
          });
        } catch (error) {
          failure = error;
        }
      });

      expect(mockPlaceTwapOrder).toHaveBeenCalledTimes(isSubmitted ? 1 : 0);
      if (isSubmitted) {
        expect(mockPlaceTwapOrder).toHaveBeenCalledWith(
          expect.objectContaining({
            expectedAccountAddress: accountAddress,
            expectedSigner: pageSigner,
          }),
        );
      }
      expect(failure === undefined).toBe(isSubmitted);
    },
  );

  it.each([
    ['long', ETriggerOrderType.TRIGGER_MARKET, '49995', '50005', undefined],
    ['short', ETriggerOrderType.TRIGGER_LIMIT, '49995', '50005', undefined],
    ['short', ETriggerOrderType.TRIGGER_MARKET, '50005', '49995', undefined],
    ['long', ETriggerOrderType.TRIGGER_LIMIT, '50005', '49995', undefined],
    ['long', ETriggerOrderType.TRIGGER_MARKET, '49995', '49997', 'sl'],
    ['short', ETriggerOrderType.TRIGGER_LIMIT, '50005', '50004', 'sl'],
  ] as const)(
    'preserves the reviewed trigger direction for %s %s when mid moves %s to %s',
    async (side, triggerOrderType, reviewedMid, midPrice, tpsl) => {
      const asset = { coin: 'BTC', assetId: 0, universe: undefined };
      jest.spyOn(tradingModeAtom, 'get').mockResolvedValue('perp');
      jest.spyOn(spotActiveAssetAtom, 'get').mockResolvedValue({
        coin: '',
        assetId: undefined,
        universe: undefined,
      });
      jest.spyOn(spotActiveAssetCtxAtom, 'get').mockResolvedValue(undefined);
      jest
        .spyOn(perpsActiveAssetAtom, 'get')
        .mockResolvedValue({ ...asset, margin: undefined });
      jest.spyOn(perpsActiveAssetCtxAtom, 'get').mockResolvedValue({
        ...asset,
        ctx: { ...formatAssetCtx(null), midPrice, markPrice: '50000' },
      });
      jest.spyOn(perpsActiveAssetDataAtom, 'get').mockResolvedValue(undefined);
      const { store, result } = setup();
      store.set(activeTradeInstrumentAtom(), { mode: 'perp', ...asset });
      mockSubmitSizedOrder.mockClear().mockResolvedValue({ status: 'ok' });
      await act(async () => {
        const pending = result.current.current.submitOrder({
          assetId: 0,
          expectedAccountAddress: accountAddress,
          expectedSigner: pageSigner,
          price: reviewedMid,
          formData: {
            ...store.get(tradingFormAtom()),
            orderMode: 'trigger',
            side,
            triggerOrderType,
            sizeInputMode: EPerpsSizeInputMode.MANUAL,
            size: '0.002',
            triggerPrice: '50000',
            executionPrice: '50001',
            triggerReduceOnly: false,
          },
        });
        if (!tpsl) {
          await expect(pending).rejects.toThrow();
          expect(mockSubmitSizedOrder).not.toHaveBeenCalled();
          return;
        }
        await pending;
        expect(mockSubmitSizedOrder).toHaveBeenCalledWith(
          expect.objectContaining({
            tpsl,
            isBuy: side === 'long',
            size: '0.002',
          }),
        );
      });
    },
  );

  it('turns an order down when the market moves on before its sizes are read', async () => {
    const asset = (coin: string, assetId: number) => ({
      coin,
      assetId,
      universe: undefined,
      margin: undefined,
    });
    jest.spyOn(tradingModeAtom, 'get').mockResolvedValue('perp');
    // BTC when the order is confirmed; another extension tab has the market
    // on SOL by the time the order reads what its size is computed from.
    jest
      .spyOn(perpsActiveAssetAtom, 'get')
      .mockResolvedValueOnce(asset('BTC', 0))
      .mockResolvedValue(asset('SOL', 5));
    jest.spyOn(perpsActiveAssetCtxAtom, 'get').mockResolvedValue(undefined);
    jest.spyOn(perpsActiveAssetDataAtom, 'get').mockResolvedValue(undefined);
    jest.spyOn(spotActiveAssetAtom, 'get').mockResolvedValue({
      coin: '',
      assetId: undefined,
      universe: undefined,
    });
    jest.spyOn(spotActiveAssetCtxAtom, 'get').mockResolvedValue(undefined);
    mockGetTwapStates.mockResolvedValue(undefined);
    const { store, result } = setup();
    store.set(activeTradeInstrumentAtom(), {
      mode: 'perp',
      coin: 'BTC',
      assetId: 0,
      universe: undefined,
    });
    store.set(tradingFormEnvAtom(), { markPrice: '100', szDecimals: 3 });
    mockPlaceTwapOrder.mockClear().mockResolvedValue({ status: 'ok' });

    let failure: unknown;
    await act(async () => {
      try {
        await result.current.current.submitOrder({
          assetId: 0,
          expectedAccountAddress: accountAddress,
          expectedSigner: result.current.current.getOrderSigner(),
          price: '100',
          formData: {
            ...store.get(tradingFormAtom()),
            orderMode: 'twap',
            size: '1',
            twapDurationMinutes: '5',
          },
        });
      } catch (error) {
        failure = error;
      }
    });

    expect(failure).toBeDefined();
    expect(mockPlaceTwapOrder).not.toHaveBeenCalled();
  });

  it.each(['102', undefined])(
    'keeps spot sizing at mid and forwards the current mark: %s',
    async (markPrice) => {
      jest.spyOn(perpsActiveAssetAtom, 'get').mockResolvedValue({
        coin: 'BTC',
        assetId: 0,
        universe: undefined,
        margin: undefined,
      });
      jest.spyOn(perpsActiveAssetCtxAtom, 'get').mockResolvedValue(undefined);
      jest.spyOn(perpsActiveAssetDataAtom, 'get').mockResolvedValue(undefined);
      jest.spyOn(spotActiveAssetCtxAtom, 'get').mockResolvedValue({
        coin: '@1',
        assetId: 10_001,
        ctx: {
          ...formatSpotAssetCtx(null),
          midPrice: '100',
          markPrice: markPrice ?? '0',
        },
      });
      const { store, result } = setup();
      store.set(activeTradeInstrumentAtom(), {
        mode: 'spot',
        coin: '@1',
        assetId: 10_001,
        universe: undefined,
      });
      store.set(tradingFormEnvAtom(), {
        markPrice: '100',
        szDecimals: 2,
        maxTradeSzs: ['2', '2'],
      });
      mockGetTwapStates.mockResolvedValue(undefined);
      mockPlaceTwapOrder.mockClear().mockResolvedValue({ status: 'ok' });
      await act(async () =>
        result.current.current.placeTwapOrder({
          assetId: 10_001,
          price: '100',
          formData: {
            ...store.get(tradingFormAtom()),
            orderMode: 'twap',
            sizeInputMode: EPerpsSizeInputMode.SLIDER,
            sizePercent: 50,
            twapDurationMinutes: '5',
          },
        }),
      );
      expect(mockPlaceTwapOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          size: '1',
          referencePrice: '100',
          markPrice: markPrice ?? '0',
        }),
      );
    },
  );

  const switchParams = {
    accountId: 'wallet-b',
    indexedAccountId: null,
    walletId: null,
    deriveType: 'default' as const,
  };
  const nextAccount = {
    ...activeAccount,
    accountId: switchParams.accountId,
    accountAddress: '0x1234' as const,
  };

  it('clears stale local data after Home already bound the next account', async () => {
    const { result, store } = setup();
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), nextAccount);
    jest.mocked(perpsActiveAccountAtom.get).mockResolvedValue(nextAccount);
    mockChangeActivePerpsAccount.mockResolvedValue(nextAccount);
    mockGetTwapStates.mockResolvedValue(undefined);
    store.set(perpsLedgerUpdatesAtom(), {
      accountAddress,
      updates: [
        { time: 1, hash: '0x12', delta: { type: 'deposit', usdc: '5' } },
      ],
      isLoaded: true,
    });
    store.set(perpsActiveOpenOrdersAtom(), {
      accountAddress,
      openOrders: [],
      openOrdersByCoin: {},
    });
    const freshPositions = {
      accountAddress: nextAccount.accountAddress,
      activePositions: [],
    };
    store.set(perpsActivePositionAtom(), freshPositions);

    await act(async () => {
      await result.current.current.changeActivePerpsAccount(switchParams);
    });

    expect(store.get(perpsLedgerUpdatesAtom())).toEqual({
      accountAddress: undefined,
      updates: [],
      isLoaded: false,
    });
    expect(
      store.get(perpsActiveOpenOrdersAtom()).accountAddress,
    ).toBeUndefined();
    expect(store.get(perpsActivePositionAtom())).toBe(freshPositions);
  });

  it('leaves shared asset and spot state to the background on account change', async () => {
    mockGetTwapStates.mockResolvedValue(undefined);
    mockChangeActivePerpsAccount.mockResolvedValue(nextAccount);
    const { result, store } = setup();
    const freshLedger = {
      accountAddress: nextAccount.accountAddress,
      updates: [],
      isLoaded: true,
    };
    store.set(perpsLedgerUpdatesAtom(), freshLedger);
    const clearAsset = jest.spyOn(perpsActiveAssetDataAtom, 'set');
    const clearOrders = jest.spyOn(spotActiveOpenOrdersAtom, 'set');
    const clearBalances = jest.spyOn(spotBalancesAtom, 'set');
    await act(async () => {
      await result.current.current.changeActivePerpsAccount(switchParams);
    });
    expect(store.get(perpsActiveTwapOrdersAtom()).twapOrders).toEqual([]);
    expect(store.get(perpsLedgerUpdatesAtom())).toBe(freshLedger);
    expect(clearAsset).not.toHaveBeenCalled();
    expect(clearBalances).not.toHaveBeenCalled();
    expect(clearOrders).not.toHaveBeenCalled();
  });

  it('ignores a late switch reply after returning to the original account', async () => {
    const pending = createDeferred<IPerpsActiveAccountAtom>();
    mockGetTwapStates.mockResolvedValue(undefined);
    mockChangeActivePerpsAccount
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue(activeAccount);
    const { result, store, existingOrders } = setup();
    await act(async () => {
      const first =
        result.current.current.changeActivePerpsAccount(switchParams);
      await result.current.current.changeActivePerpsAccount({
        ...switchParams,
        accountId: pageSigner.accountId,
      });
      pending.resolve(nextAccount);
      await expect(first).resolves.toBeUndefined();
    });
    expect(store.get(perpsActiveTwapOrdersAtom()).twapOrders).toEqual(
      existingOrders,
    );
  });

  it('returns the selected account while TWAP orders are still loading', async () => {
    const pending =
      createDeferred<Pick<HL.IWsWebData2, 'user' | 'twapStates'>>();
    mockChangeActivePerpsAccount.mockResolvedValue(activeAccount);
    mockGetTwapStates.mockReturnValue(pending.promise);
    const { store, result } = setup();

    const onSelected = jest.fn();
    await act(async () => {
      void result.current.current
        .changeActivePerpsAccount({
          accountId: null,
          indexedAccountId: null,
          walletId: null,
          deriveType: 'default',
        })
        .then(onSelected);
    });
    expect(mockGetTwapStates).toHaveBeenCalledTimes(1);
    expect(onSelected).toHaveBeenCalledWith(activeAccount);

    pending.resolve({ user: accountAddress, twapStates: [[3, state]] });
    await waitFor(() =>
      expect(store.get(perpsActiveTwapOrdersAtom()).twapOrders[0].twapId).toBe(
        3,
      ),
    );
  });

  it('accepts checksum-cased identity and preserves other-dex orders', async () => {
    mockGetTwapStates.mockResolvedValue({
      user: '0xAbCd',
      twapStates: [[3, state]],
    });
    const { store, result } = setup();
    await act(async () => result.current.current.loadTwapData());
    const orders = store.get(perpsActiveTwapOrdersAtom());
    expect(orders.accountAddress).toBe(accountAddress);
    expect(orders.twapOrders.map((order) => order.twapId)).toEqual([3, 2]);
    expect(mockGetTwapStates).toHaveBeenCalledWith({ user: accountAddress });
  });

  it('removes default-dex orders for a successful empty response', async () => {
    mockGetTwapStates.mockResolvedValue({
      user: accountAddress,
      twapStates: [],
    });
    const { store, result } = setup();
    await act(async () => result.current.current.loadTwapData());
    expect(store.get(perpsActiveTwapOrdersAtom()).twapOrders).toEqual([
      { twapId: 2, state: { ...state, coin: 'xyz:BTC' }, dex: 'xyz' },
    ]);
  });

  it('preserves current-account orders on request failure', async () => {
    mockGetTwapStates.mockRejectedValue(
      new OneKeyLocalError('TWAP unavailable'),
    );
    const { store, result, existingOrders } = setup();
    await act(async () => result.current.current.loadTwapData());
    expect(store.get(perpsActiveTwapOrdersAtom()).twapOrders).toEqual(
      existingOrders,
    );
  });

  it('does not apply a response after the active account changes', async () => {
    const pending =
      createDeferred<Pick<HL.IWsWebData2, 'user' | 'twapStates'>>();
    mockGetTwapStates.mockReturnValue(pending.promise);
    const { store, result, existingOrders } = setup();
    const loading = result.current.current.loadTwapData();
    await waitFor(() => expect(mockGetTwapStates).toHaveBeenCalledTimes(1));
    jest.spyOn(perpsActiveAccountAtom, 'get').mockResolvedValue({
      ...activeAccount,
      accountAddress: '0xdef0',
    });
    await act(async () => {
      pending.resolve({ user: accountAddress, twapStates: [[3, state]] });
      await loading;
    });
    expect(store.get(perpsActiveTwapOrdersAtom()).twapOrders).toEqual(
      existingOrders,
    );
  });
});

describe('useHyperliquidActions open orders', () => {
  const accountAddress = '0xabcd';

  beforeEach(setPageSigner);
  afterEach(() => jest.restoreAllMocks());

  function setup(overrides: Partial<HL.IPerpsFrontendOrder> = {}) {
    jest.spyOn(perpsActiveAccountAtom, 'get').mockResolvedValue({
      accountId: null,
      indexedAccountId: null,
      deriveType: 'default',
      accountAddress,
    });
    const order: HL.IPerpsFrontendOrder = {
      coin: 'BTC',
      oid: 1,
      orderType: 'Limit',
      tif: 'Alo',
      side: 'B',
      limitPx: '100',
      sz: '0.25',
      origSz: '1',
      reduceOnly: false,
      isTrigger: false,
      isPositionTpsl: false,
      triggerCondition: '',
      triggerPx: '0',
      timestamp: 1,
      cloid: null,
      children: [],
      ...overrides,
    };
    const store = createStore();
    store.set(perpsActiveOpenOrdersAtom(), {
      accountAddress,
      openOrders: [order],
      openOrdersByCoin: { BTC: [order] },
    });
    mockAmendOrderPriceByOid.mockReset().mockResolvedValue({
      status: 'ok',
      response: { type: 'default' },
    });
    jest.mocked(Toast.success).mockClear();
    jest.mocked(Toast.error).mockClear();
    const { result } = renderHook(() => useHyperliquidActions(), {
      wrapper: createWrapper(store),
    });
    return { result, order, store };
  }

  it('forwards the original Main signer for an add or reverse order after switching to Agent', async () => {
    const { result, order } = setup();
    mockPlaceOrderByCoin.mockResolvedValueOnce({ status: 'ok' });
    const params = {
      coin: order.coin,
      expectedAccountAddress: accountAddress,
      expectedSigner: { ...pageSigner, mode: 'main' },
      isBuy: true,
      size: order.sz,
      price: order.limitPx,
      orderType: 'market',
    } as const;
    await result.current.current.placeOrderByCoin(params);
    expect(mockPlaceOrderByCoin).toHaveBeenCalledWith(params);
  });

  it('keeps current DEX orders when a previous account sends a late frame', async () => {
    const { result, order, store } = setup();
    jest.spyOn(spotActiveOpenOrdersAtom, 'set').mockResolvedValue(undefined);
    const update = result.current.current.updateOpenOrders;
    const dexOrder = { ...order, coin: 'xyz:BTC', oid: 2 };
    await update({ user: accountAddress, dex: '', orders: [order] });
    await update({ user: accountAddress, dex: 'xyz', orders: [dexOrder] });
    await update({ user: '0xdef0', dex: '', orders: [] });
    await update({ user: accountAddress, dex: '', orders: [] });
    expect(store.get(perpsActiveOpenOrdersAtom()).openOrders).toEqual([
      dexOrder,
    ]);

    jest.mocked(perpsActiveAccountAtom.get).mockResolvedValue({
      accountId: null,
      indexedAccountId: null,
      deriveType: 'default',
      accountAddress: '0xdef0',
    });
    await update({ user: accountAddress, dex: 'xyz', orders: [dexOrder] });
    expect(store.get(perpsActiveOpenOrdersAtom())).toMatchObject({
      accountAddress: '0xdef0',
      openOrders: [],
      openOrdersByCoin: {},
    });
  });

  it.each([
    ['Alo', '100.00', false],
    ['Gtc', '100.00', true],
    ['Alo', '101', true],
  ] as const)(
    'chases %s at %s only when price or TIF changes',
    async (tif, newPrice, shouldAmend) => {
      const { result, order } = setup({ tif });
      const expectedSigner = { ...pageSigner, mode: 'main' } as const;
      await act(async () => {
        await result.current.current.chaseOrder({
          coin: order.coin,
          oid: order.oid,
          expiresAfter: Date.now() + 30_000,
          newPrice,
          expectedAccountAddress: accountAddress,
          expectedSigner,
        });
      });

      expect(mockAmendOrderPriceByOid).toHaveBeenCalledTimes(
        shouldAmend ? 1 : 0,
      );
      expect(Toast.success).toHaveBeenCalledTimes(shouldAmend ? 1 : 0);
      if (shouldAmend) {
        expect(mockAmendOrderPriceByOid).toHaveBeenCalledWith(
          expect.objectContaining({
            newPrice,
            expectedSigner,
            amendKind: { kind: 'limit', tif: 'Alo' },
          }),
        );
      }
    },
  );

  it.each(['ineligible order', 'changed account', 'lookup failure'])(
    'reports %s even when an ALO order has the target price',
    async (scenario) => {
      const { result, order } = setup(
        scenario === 'ineligible order' ? { sz: '0' } : {},
      );
      if (scenario === 'lookup failure') {
        jest
          .mocked(perpsActiveAccountAtom.get)
          .mockRejectedValueOnce(new OneKeyLocalError('Order lookup failed'));
      }
      await expect(
        result.current.current.chaseOrder({
          coin: order.coin,
          oid: order.oid,
          expiresAfter: Date.now() + 30_000,
          newPrice: '100.00',
          expectedSigner: pageSigner,
          expectedAccountAddress:
            scenario === 'changed account' ? '0xdef0' : accountAddress,
        }),
      ).rejects.toThrow();

      await waitFor(() => expect(Toast.error).toHaveBeenCalledTimes(1));
      expect(Toast.success).not.toHaveBeenCalled();
      expect(mockAmendOrderPriceByOid).not.toHaveBeenCalled();
    },
  );
});

describe('useHyperliquidActions.amendChartOrder', () => {
  const accountAddress = '0xabcd';
  const order: HL.IPerpsFrontendOrder = {
    coin: 'BTC',
    oid: 1,
    orderType: 'Limit',
    tif: 'Gtc',
    side: 'B',
    limitPx: '100',
    sz: '0.25',
    origSz: '1',
    reduceOnly: false,
    isTrigger: false,
    isPositionTpsl: false,
    triggerCondition: '',
    triggerPx: '0',
    timestamp: 1,
    cloid: null,
    children: [],
  };

  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['the approved order', {}, true],
    ['a partly filled order', { sz: '0.2' }, false],
    ['a reduce-only order', { reduceOnly: true }, false],
    ['an order of another type', { orderType: 'Stop Limit' }, false],
  ] as const)('amends %s: %s', async (_name, change, shouldAmend) => {
    jest.spyOn(perpsActiveAccountAtom, 'get').mockResolvedValue({
      accountId: null,
      indexedAccountId: null,
      deriveType: 'default',
      accountAddress,
    });
    const live = { ...order, ...change };
    const store = createStore();
    store.set(perpsActiveOpenOrdersAtom(), {
      accountAddress,
      openOrders: [live],
      openOrdersByCoin: { BTC: [live] },
    });
    mockAmendOrderPriceByOid.mockReset().mockResolvedValue({
      status: 'ok',
      response: { type: 'default' },
    });
    const { result } = renderHook(() => useHyperliquidActions(), {
      wrapper: createWrapper(store),
    });

    const amend = result.current.current.amendChartOrder({
      coin: 'BTC',
      oid: 1,
      newPrice: '101',
      expectedAccountAddress: accountAddress,
      expectedOrder: order,
    });
    if (shouldAmend) {
      await act(async () => {
        await amend;
      });
    } else {
      await expect(amend).rejects.toThrow();
    }

    expect(mockAmendOrderPriceByOid).toHaveBeenCalledTimes(shouldAmend ? 1 : 0);
  });
});

describe('useHyperliquidActions.cancelChartOrder', () => {
  const accountAddress = '0xabcd';
  const order = { coin: 'BTC', oid: 1 } as unknown as HL.IPerpsFrontendOrder;
  // The lookup's own text names the coin; the log must not hold it.
  const lookupMessage = 'Asset id not found for coin: BTC';

  afterEach(() => jest.restoreAllMocks());

  it.each([
    {
      name: 'fails',
      lookup: () => Promise.reject(new OneKeyLocalError(lookupMessage)),
      logged: [
        [
          '[HyperliquidActions.cancelChartOrder] failed at loadSymbolMeta: {"className":"OneKeyLocalError","code":-99999,"name":"OneKeyLocalError"}',
        ],
      ],
    },
    { name: 'finds nothing', lookup: async () => undefined, logged: [] },
  ])(
    'shows an error and sends no cancel when the symbol lookup $name',
    async ({ lookup, logged }) => {
      jest.spyOn(perpsActiveAccountAtom, 'get').mockResolvedValue({
        accountId: null,
        indexedAccountId: null,
        deriveType: 'default',
        accountAddress,
      });
      const logError = jest
        .spyOn(defaultLogger.app.error, 'log')
        .mockImplementation((errorMessage) => ({
          errorMessage,
          stacktrace: '',
        }));
      const store = createStore();
      store.set(perpsActiveOpenOrdersAtom(), {
        accountAddress,
        openOrders: [order],
        openOrdersByCoin: { BTC: [order] },
      });
      mockGetSymbolMeta.mockReset().mockImplementation(lookup);
      mockCancelOrder.mockReset();
      jest.mocked(Toast.error).mockClear();
      const { result } = renderHook(() => useHyperliquidActions(), {
        wrapper: createWrapper(store),
      });

      await expect(
        result.current.current.cancelChartOrder({
          oid: 1,
          coin: 'BTC',
          expectedAccountAddress: accountAddress,
        }),
      ).resolves.toBeUndefined();

      expect(jest.mocked(Toast.error).mock.calls).toEqual([
        [{ title: ETranslations.perp_token_info_not_found__msg }],
      ]);
      expect(logError.mock.calls).toEqual(logged);
      expect(mockCancelOrder).not.toHaveBeenCalled();
    },
  );
});

describe('position owner and foreground session', () => {
  const owner = '0xAbCd';
  const initialAccount = {
    accountId: null,
    indexedAccountId: null,
    deriveType: 'default',
    accountAddress: owner,
  } satisfies IPerpsActiveAccountAtom;
  beforeEach(() => {
    jest.clearAllMocks();
    setPageSigner();
    mockGetScopedAccountAddress.mockReturnValue(owner);
    jest
      .spyOn(perpsActiveAccountStatusAtom, 'get')
      .mockResolvedValue(buildPerpsAccountStatus(true));
    mockDialogShow.mockReturnValue({
      close: mockDialogClose,
      getForm: () => undefined,
      isExist: () => true,
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function openDialog(filterByCoin?: string) {
    const store = createStore();
    store.set(perpsActiveAccountAtom.atom(), initialAccount);
    store.set(perpsActivePositionAtom(), {
      accountAddress: owner.toLowerCase(),
      activePositions: positions,
    });
    showCloseAllPositionsDialog(filterByCoin, owner);
    const view = render(
      <Provider store={store}>
        {mockDialogShow.mock.calls[0][0].renderContent}
      </Provider>,
      { wrapper: createWrapper(store) },
    );
    return {
      store,
      confirm: () => fireEvent.click(view.getByTestId('perp-btn')),
    };
  }

  function restorePositionCache(snapshot: {
    accountAddress?: string;
    activePositions: HL.IPerpsAssetPosition[];
    positionSession?: unknown;
  }) {
    const globals = globalThis as {
      __ONEKEY_CTX_ATOM_SNAPSHOT__?: Record<string, unknown>;
    };
    const original = globals.__ONEKEY_CTX_ATOM_SNAPSHOT__;
    const scope = 'store:perps';
    globals.__ONEKEY_CTX_ATOM_SNAPSHOT__ = {
      [`${scope}::${CONTEXT_ATOM_COLD_START_CACHE_KEYS.perpsActivePositionAtom}`]:
        snapshot,
    };
    try {
      const restored = Object.assign(createStore(), {
        __ONEKEY_JOTAI_COLD_START_SCOPE_KEY__: scope,
      });
      // Read in the child's very first render, before any root lifecycle effect.
      const { result } = renderHook(usePerpsAccountScopedPositionsState, {
        wrapper: createWrapper(restored),
      });
      return result.current;
    } finally {
      globals.__ONEKEY_CTX_ATOM_SNAPSHOT__ = original;
    }
  }

  it('hides persisted same-owner positions on the first native render of a new main runtime', () => {
    const native = platformEnv.isNative;
    platformEnv.isNative = true;
    try {
      const legacy = { accountAddress: owner, activePositions: positions };
      for (const snapshot of [
        legacy,
        {
          ...legacy,
          positionSession: { runtimeId: 'previous-main', revision: 42 },
        },
      ]) {
        expect(restorePositionCache(snapshot).activePositions).toEqual([]);
      }
    } finally {
      platformEnv.isNative = native;
    }
  });

  it('keeps a backgrounded position hidden until its owner sends a new foreground snapshot', async () => {
    const native = platformEnv.isNative;
    const store = mockPositionStore;
    store.set(perpsActiveAccountAtom.atom(), initialAccount);
    const listeners = new Set<(state: AppStateStatus) => void>();
    const appState = (state: AppStateStatus) =>
      act(() => listeners.forEach((fn) => fn(state)));
    const account = jest
      .spyOn(perpsActiveAccountAtom, 'get')
      .mockResolvedValue(initialAccount);
    const previousListener = Object.getOwnPropertyDescriptor(
      AppState,
      'addEventListener',
    );
    const onChange: typeof AppState.addEventListener<'change'> = (
      _event,
      fn,
    ) => {
      listeners.add(fn);
      return { remove: () => listeners.delete(fn) };
    };
    Object.defineProperty(AppState, 'addEventListener', {
      configurable: true,
      value: onChange,
    });
    const summary = {
      accountValue: '20',
      totalNtlPos: '10',
      totalRawUsd: '20',
      totalMarginUsed: '5',
    };
    const frame = (
      user: HL.IHex,
      size?: string,
    ): HL.IWsAllDexsClearinghouseState => ({
      user,
      clearinghouseStates: [
        [
          '',
          {
            marginSummary: summary,
            crossMarginSummary: summary,
            crossMaintenanceMarginUsed: '0',
            withdrawable: '15',
            time: 1000,
            assetPositions: size
              ? [
                  {
                    ...positions[0],
                    position: { ...positions[0].position, szi: size },
                  },
                ]
              : [],
          },
        ],
      ],
    });
    const old = frame(owner, '0.1');
    platformEnv.isNative = true;
    try {
      const { result } = renderHook(
        () => ({
          actions: useHyperliquidActions(),
          position: usePerpsAccountScopedPositionsState(),
          preview: usePerpsResumeSnapshot(),
        }),
        {
          wrapper: ({ children }) => (
            <>
              <PerpsRootProvider />
              <Provider store={store}>
                <ProviderJotaiContextHyperliquid store={store}>
                  {children}
                </ProviderJotaiContextHyperliquid>
              </Provider>
            </>
          ),
        },
      );
      const publish = (
        snapshot: HL.IWsAllDexsClearinghouseState,
        session?: IPerpsPositionSession,
        confirmation?: string,
      ) =>
        act(() =>
          result.current.actions.current.updateAllDexsClearinghouseState(
            snapshot,
            session,
            confirmation,
          ),
        );
      const visible = () =>
        result.current.position.activePositions.map((p) => p.position.szi);
      const firstSession = mockRequestPositionSnapshot.mock.calls.at(-1)?.[0];
      expect(firstSession).toMatchObject({
        runtimeId: expect.any(String),
        revision: 1,
      });
      await publish(old);
      expect(visible()).toEqual([]);
      await publish(old, firstSession);
      expect(visible()).toEqual(['0.1']);
      const cached = store.get(perpsActivePositionAtom());
      const price = createDeferred<string>();
      mockGetMarketOrderReferencePrice.mockReturnValueOnce(price.promise);
      const close = () =>
        result.current.actions.current.closeAllPositions(
          'market',
          'BTC',
          owner,
        );
      const pendingClose = close();
      await waitFor(() =>
        expect(mockGetMarketOrderReferencePrice).toHaveBeenCalledWith('BTC'),
      );

      appState('background');
      // The desktop closes the position while the mobile account stream is suspended.
      appState('inactive');
      appState('active');
      expect(visible()).toEqual([]);
      expect(result.current.position.accountAddress).toBeUndefined();
      const session = mockRequestPositionSnapshot.mock.calls.at(-1)?.[0];
      expect(session).toEqual({
        runtimeId: firstSession?.runtimeId,
        revision: 2,
      });
      await publish(old, firstSession);
      expect(visible()).toEqual([]);

      expect(result.current.preview?.activePositions).toBe(
        cached.activePositions,
      );
      expect(restorePositionCache(cached).activePositions).toEqual([]);
      await publish(old);
      await act(() =>
        result.current.actions.current.updateWebData2({
          user: owner,
          clearinghouseState: old.clearinghouseStates[0][1],
          leadingVaults: [],
          totalVaultEquity: '0',
          openOrders: [],
          agentAddress: null,
          agentValidUntil: null,
          cumLedger: '0',
          meta: { universe: [], marginTables: [], collateralToken: 0 },
          assetCtxs: [],
          serverTime: 1000,
          isVault: false,
          twapStates: [],
          spotAssetCtxs: [],
        }),
      );
      for (let i = 0; i < 50; i += 1) {
        act(() =>
          result.current.actions.current.updateAllMids({
            mids: { BTC: String(100 + i) },
          }),
        );
        expect(visible()).toEqual([]);
      }
      await publish(frame('0xbeef', '2'), session, 'wrong-user');
      expect(mockAcknowledgePositionSnapshot).not.toHaveBeenCalled();
      expect(visible()).toEqual([]);
      await publish({ user: owner, clearinghouseStates: [] }, session, 'fresh');
      expect(mockAcknowledgePositionSnapshot).toHaveBeenCalledWith('fresh');
      expect(result.current.preview).toBeUndefined();
      expect(result.current.position.accountAddress).toBe(owner.toLowerCase());
      expect(visible()).toEqual([]);
      await publish(old);
      expect(visible()).toEqual([]);
      await publish(frame(owner, '1.25'), session);
      expect(visible()).toEqual(['1.25']);
      price.resolve('100');
      await act(async () => {
        await expect(pendingClose).rejects.toThrow(
          ETranslations.position_or_account_changed__msg,
        );
      });
      expect(Toast.error).toHaveBeenCalledWith({
        title: ETranslations.position_or_account_changed__msg,
      });
      expect(mockOrdersClose).not.toHaveBeenCalled();
      await act(close);
      expect(mockOrdersClose).toHaveBeenCalledWith(
        [{ assetId: 0, isBuy: true, size: '1.25', midPx: '100' }],
        { expectedAccountAddress: owner, expectedSigner: pageSigner },
      );

      account.mockResolvedValue({
        ...initialAccount,
        accountAddress: '0xbeef',
      });
      mockGetScopedAccountAddress.mockReturnValue('0xbeef');
      await publish(frame('0xbeef', '-2'), session);
      await publish(old, session);
      expect(visible()).toEqual(['-2']);
      const select = (accountAddress: HL.IHex) =>
        act(() => {
          store.set(perpsActiveAccountAtom.atom(), {
            ...initialAccount,
            accountAddress,
          });
        });
      select('0xbeef');
      appState('background');
      appState('active');
      expect(result.current.preview?.activePositions[0].position.szi).toBe(
        '-2',
      );
      select(owner);
      expect(result.current.preview).toBeUndefined();
      select('0xbeef');
      expect(result.current.preview).toBeUndefined();

      jest.useFakeTimers();
      const resumeAccount = async (away = 3000) => {
        await publish(frame('0xbeef', '-2'), getPerpsPositionSession());
        appState('background');
        jest.advanceTimersByTime(away);
        appState('active');
      };
      await resumeAccount(10_001);
      expect(result.current.preview).toBeUndefined();
      await resumeAccount(10_000);
      act(() => {
        jest.advanceTimersByTime(1999);
      });
      expect(result.current.preview?.accountAddress).toBe('0xbeef');
      act(() => {
        jest.advanceTimersByTime(1);
      });
      expect(result.current.preview).toBeUndefined();
      await resumeAccount();
      expect(result.current.preview?.accountAddress).toBe('0xbeef');
      appState('background');
      appState('active');
      expect(result.current.preview).toBeUndefined();
    } finally {
      jest.useRealTimers();
      if (previousListener) {
        Object.defineProperty(AppState, 'addEventListener', previousListener);
      } else {
        Reflect.deleteProperty(AppState, 'addEventListener');
      }
      platformEnv.isNative = native;
    }
  });

  it('preserves the confirmed owner through an account switch during pricing', async () => {
    const previousScope = globalThis.$onekeyIsInBackground;
    globalThis.$onekeyIsInBackground = true;
    try {
      jest
        .spyOn(perpsActiveAccountAtom, 'get')
        .mockResolvedValue({ ...initialAccount, accountAddress: '0xbeef' });
      jest.spyOn(perpsActiveAccountStatusAtom, 'get').mockResolvedValue({
        canTrade: true,
        details: { signingMode: 'main', agentOk: false },
      } as IPerpsActiveAccountStatusAtom);
      const exchange = createPerpsTestExchange();
      await exchange.setup({
        userAddress: '0xbeef',
        userAccountId: 'other-wallet',
      });
      mockOrdersClose.mockImplementationOnce(
        exchange.ordersClose.bind(exchange),
      );
      const price = createDeferred<string>();
      mockGetMarketOrderReferencePrice.mockReturnValueOnce(price.promise);
      const { store, confirm } = openDialog('BTC');
      confirm();
      await waitFor(() =>
        expect(mockGetMarketOrderReferencePrice).toHaveBeenCalledWith('BTC'),
      );
      await act(async () => {
        store.set(perpsActiveAccountAtom.atom(), {
          ...initialAccount,
          accountAddress: '0xbeef',
        });
        store.set(perpsActivePositionAtom(), {
          accountAddress: '0xbeef',
          activePositions: [],
        });
        price.resolve('100');
      });
      const dispatched = mockOrdersClose.mock.results[0]?.value;
      await expect(dispatched).rejects.toThrow(
        'active_trading_account_changed__msg',
      );
      expect(perpsTestSdk.order).not.toHaveBeenCalled();
    } finally {
      globalThis.$onekeyIsInBackground = previousScope;
    }
  });
  it('keeps the account lists as they are when a push repeats them', async () => {
    jest.spyOn(perpsActiveAccountAtom, 'get').mockResolvedValue(initialAccount);
    jest.spyOn(spotActiveOpenOrdersAtom, 'set').mockResolvedValue(undefined);
    const order: HL.IPerpsFrontendOrder = {
      coin: 'BTC',
      oid: 1,
      orderType: 'Limit',
      tif: 'Gtc',
      side: 'B',
      limitPx: '100',
      sz: '1',
      origSz: '1',
      reduceOnly: false,
      isTrigger: false,
      isPositionTpsl: false,
      triggerCondition: '',
      triggerPx: '0',
      timestamp: 1,
      cloid: null,
      children: [],
    };
    const store = createStore();
    const { result } = renderHook(() => useHyperliquidActions(), {
      wrapper: createWrapper(store),
    });
    const pushOrders = (orders: HL.IPerpsFrontendOrder[]) =>
      act(() =>
        result.current.current.updateOpenOrders({
          user: owner,
          dex: '',
          orders,
        }),
      );

    await pushOrders([order]);
    const first = store.get(perpsActiveOpenOrdersAtom());
    expect(first.openOrders).toEqual([order]);

    await pushOrders([{ ...order }]);
    expect(store.get(perpsActiveOpenOrdersAtom())).toBe(first);

    await pushOrders([{ ...order, sz: '0.5' }]);
    const changed = store.get(perpsActiveOpenOrdersAtom());
    expect(changed).not.toBe(first);
    expect(changed.openOrders[0].sz).toBe('0.5');

    const pushPositions = (assetPositions: HL.IPerpsAssetPosition[]) =>
      act(() =>
        result.current.current.updateAllDexsClearinghouseState({
          user: owner,
          clearinghouseStates: [
            [
              '',
              {
                marginSummary: {
                  accountValue: '20',
                  totalNtlPos: '10',
                  totalRawUsd: '20',
                  totalMarginUsed: '5',
                },
                crossMarginSummary: {
                  accountValue: '20',
                  totalNtlPos: '10',
                  totalRawUsd: '20',
                  totalMarginUsed: '5',
                },
                crossMaintenanceMarginUsed: '0',
                withdrawable: '15',
                time: 1000,
                assetPositions,
              },
            ],
          ],
        }),
      );
    await pushPositions(positions);
    const firstPositions = store.get(perpsActivePositionAtom());
    expect(firstPositions.activePositions).toHaveLength(2);
    await pushPositions(structuredClone(positions));
    expect(store.get(perpsActivePositionAtom())).toBe(firstPositions);
    await pushPositions([
      {
        ...positions[0],
        position: { ...positions[0].position, unrealizedPnl: '1' },
      },
      positions[1],
    ]);
    expect(store.get(perpsActivePositionAtom())).not.toBe(firstPositions);
  });
  it('keeps the positions as they are when a native push repeats them under the same session', async () => {
    jest.spyOn(perpsActiveAccountAtom, 'get').mockResolvedValue(initialAccount);
    const native = platformEnv.isNative;
    platformEnv.isNative = true;
    try {
      const store = createStore();
      const { result } = renderHook(() => useHyperliquidActions(), {
        wrapper: createWrapper(store),
      });
      const session = getPerpsPositionSession();
      expect(session).toBeDefined();
      const summary = {
        accountValue: '20',
        totalNtlPos: '10',
        totalRawUsd: '20',
        totalMarginUsed: '5',
      };
      // Each bridge frame deserializes a new session object.
      const push = (assetPositions: HL.IPerpsAssetPosition[]) =>
        act(() =>
          result.current.current.updateAllDexsClearinghouseState(
            {
              user: owner,
              clearinghouseStates: [
                [
                  '',
                  {
                    marginSummary: summary,
                    crossMarginSummary: summary,
                    crossMaintenanceMarginUsed: '0',
                    withdrawable: '15',
                    time: 1000,
                    assetPositions,
                  },
                ],
              ],
            },
            structuredClone(session),
          ),
        );
      await push(positions);
      const first = store.get(perpsActivePositionAtom());
      expect(first.activePositions).toHaveLength(2);
      await push(structuredClone(positions));
      expect(store.get(perpsActivePositionAtom())).toBe(first);
      await push([positions[0]]);
      expect(store.get(perpsActivePositionAtom())).not.toBe(first);
    } finally {
      platformEnv.isNative = native;
    }
  });
});

it.each([
  {
    before: '101000',
    after: '99010',
    sameBand: '99000',
    value: '100',
    expected: 3,
  },
  {
    before: '99000',
    after: '101000',
    sameBand: '102000',
    value: '10',
    expected: 5,
  },
])(
  'resolves the subscription for a saved $value tick across $before to $after without changing the preference',
  ({ before, after, sameBand, value, expected }) => {
    const store = createStore();
    store.set(activeTradeInstrumentAtom(), {
      coin: 'BTC',
      mode: 'perp',
      assetId: 0,
      universe: {
        name: 'BTC',
        assetId: 0,
        szDecimals: 5,
        maxLeverage: 40,
        marginTableId: 0,
      },
    });
    const saved = { BTC: { value, nSigFigs: 4, mantissa: null } } as const;
    store.set(orderBookTickOptionsAtom(), saved);
    const updatePrice = (price: string) => {
      store.set(perpsAllMidsAtom(), {
        mids: { BTC: price },
      } as unknown as HL.IWsAllMids);
      return store.get(effectiveOrderBookTickOptionsAtom());
    };
    expect(updatePrice(before)).toBe(saved);
    const book = {
      coin: 'BTC',
      time: Date.now(),
      nSigFigs: 4,
      mantissa: null,
      levels: [[{ px: after, n: 1, sz: '1' }], []],
    } satisfies HL.IBook;
    store.set(l2BookAtom(), { ...book, isCachedSnapshot: true });
    expect(store.get(effectiveOrderBookTickOptionsAtom())).toBe(saved);
    store.set(l2BookAtom(), book);
    expect(store.get(effectiveOrderBookTickOptionsAtom()).BTC).toEqual({
      value,
      nSigFigs: expected,
      mantissa: null,
    });
    store.set(l2BookAtom(), { ...book, time: 1 });
    expect(store.get(effectiveOrderBookTickOptionsAtom())).toBe(saved);
    const crossed = updatePrice(after);
    store.set(l2BookAtom(), null);
    expect(crossed.BTC).toEqual({ value, nSigFigs: expected, mantissa: null });
    expect(updatePrice(sameBand)).toBe(crossed);
    expect(store.get(orderBookTickOptionsAtom())).toBe(saved);
    expect(updatePrice(before)).toBe(saved);
    store.set(perpsAllMidsAtom(), { mids: {} });
    store.set(l2BookAtom(), { ...book, time: 1, isCachedSnapshot: true });
    expect(store.get(effectiveOrderBookTickOptionsAtom())).toBe(saved);
    store.set(l2BookAtom(), { ...book, time: 1 });
    expect(store.get(effectiveOrderBookTickOptionsAtom()).BTC).toEqual(
      crossed.BTC,
    );
  },
);

it('keeps a live price crossing when the fallback precision returns an old snapshot', async () => {
  const store = createStore();
  const { result } = renderHook(() => useHyperliquidActions(), {
    wrapper: createWrapper(store),
  });
  store.set(activeTradeInstrumentAtom(), {
    coin: 'BTC',
    mode: 'perp',
    assetId: 0,
    universe: {
      name: 'BTC',
      assetId: 0,
      szDecimals: 5,
      maxLeverage: 40,
      marginTableId: 0,
    },
  });
  const saved = { BTC: { value: '20', nSigFigs: 5, mantissa: 2 } } as const;
  store.set(orderBookTickOptionsAtom(), saved);
  store.set(perpsAllMidsAtom(), { mids: { BTC: '101000' } });
  const push = (book: HL.IBook & { isCachedSnapshot?: boolean }) =>
    act(() => result.current.current.updateL2Book(book));
  const cached = {
    coin: 'BTC',
    time: Date.now() - 100,
    nSigFigs: null,
    mantissa: null,
    isCachedSnapshot: true,
    levels: [[{ px: '101000', n: 1, sz: '1' }], []],
  } satisfies HL.IBook & { isCachedSnapshot: boolean };
  const live = {
    coin: 'BTC',
    time: Date.now(),
    nSigFigs: 5,
    mantissa: 2,
    levels: [[{ px: '99010', n: 1, sz: '1' }], []],
  } satisfies HL.IBook;
  const current = () => store.get(effectiveOrderBookTickOptionsAtom()).BTC;
  await push(cached);
  expect(store.get(l2BookAtom())?.isCachedSnapshot).toBe(true);
  await push(live);
  const fallback = { value: '1', nSigFigs: null, mantissa: null };
  expect(current()).toEqual(fallback);
  await push(cached);
  expect(current()).toEqual(fallback);
  await push({ ...live, nSigFigs: null, mantissa: null });
  expect(current()).toEqual(fallback);
  await push({
    ...live,
    levels: cached.levels,
    nSigFigs: null,
    mantissa: null,
  });
  expect(current()).toEqual(saved.BTC);
  expect(store.get(orderBookTickOptionsAtom())).toBe(saved);
  // Once the mid agrees, another precision can hydrate as usual.
  await push({ ...cached, nSigFigs: 5, mantissa: 2 });
  expect(store.get(l2BookAtom())?.isCachedSnapshot).toBe(true);
});

describe('useHyperliquidActions.triggerOrder', () => {
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['short', '50000', '50000', '100', '0.01', '0.01', true, '0.005'],
    ['short', '50000', '50000', '40', '0.01', '0.01', true, '0.02'],
    ['short', '50000', '50000', '40', '0.03', '0.03', true, '0.02'],
    ['short', '50000', '50000', '40', '0.03', '0.03', true, undefined],
    ['short', '50000', '50000', '49.99', '0.01', '0.01', true, '0.005'],
    ['short', '50000', '50000', '0.01', '0.03', '0.03', true, undefined],
    ['long', '49900', '50000', '100', undefined, '0.01', false, undefined],
    ['long', '50000', '50000', '100', undefined, '0.01', false, undefined],
    ['long', '50100', '50000', '100', undefined, '0.01', false, undefined],
    ['long', undefined, undefined, '100', '0.01', '0.01', false, undefined],
    ['short', undefined, undefined, '100', '0.01', '0.01', false, undefined],
    ['long', '50000', '50050', '100', '0.01', '0.01', false, undefined],
    ['short', '50000', '50000', '50', '0.01', '0.01', false, undefined],
    ['long', '50000', '50000', '49.99', '0.01', '0.01', false, undefined],
    ['short', '50000', '50000', '0', '0.01', '0.01', false, undefined],
    ['short', '50000', '50050', '100', '0.01', '0.01', true, undefined],
    ['long', '50000', '49950', '100', '0.01', '0.01', true, undefined],
    ['long', '49999', '50000', '0', '0.02', '0.02', true, undefined],
    ['short', '49900', '50050', '0', '0.02', '0.02', true, undefined],
  ] as const)(
    'checks %s trigger size with mark %s, mid %s, balance %s, review %s, expected %s reduction %s and position %s',
    async (
      side,
      markPrice,
      midPrice,
      balance,
      reviewedSize,
      expected,
      reduceOnly,
      positionSize,
    ) => {
      const store = createStore();
      setPageSigner();
      const asset = { coin: 'BTC', assetId: 0 };
      jest.spyOn(perpsActiveAssetAtom, 'get').mockResolvedValue({
        ...asset,
        universe: {
          assetId: asset.assetId,
          name: 'BTC',
          szDecimals: 5,
          maxLeverage: 40,
          marginTableId: 0,
        },
        margin: undefined,
      });
      store.set(perpsAllMidsAtom(), { mids: { BTC: '50000' } });
      jest.spyOn(perpsActiveAssetCtxAtom, 'get').mockResolvedValue(
        markPrice && midPrice
          ? {
              ...asset,
              ctx: { ...formatAssetCtx(null), midPrice, markPrice },
            }
          : undefined,
      );
      jest.spyOn(perpsActiveAssetDataAtom, 'get').mockResolvedValue({
        ...asset,
        accountAddress: '0xabcd',
        markPx: '50000',
        leverage: { type: 'cross', value: 10 },
        maxTradeSzs: ['0.04', '0.04'],
        availableToTrade: side === 'long' ? [balance, '1'] : ['1', balance],
      });
      if (positionSize) {
        store.set(perpsActivePositionAtom(), {
          accountAddress: '0xabcd',
          activePositions: [
            {
              type: 'oneWay',
              position: {
                coin: 'BTC',
                szi: positionSize,
                leverage: { type: 'cross', value: 10 },
                entryPx: '50000',
                positionValue: '1000',
                unrealizedPnl: '0',
                returnOnEquity: '0',
                marginUsed: '100',
                liquidationPx: null,
                maxLeverage: 40,
                cumFunding: { allTime: '0', sinceOpen: '0', sinceChange: '0' },
              },
            },
          ],
        });
      }
      const { result } = renderHook(useHyperliquidActions, {
        wrapper: createWrapper(store),
      });
      mockSubmitSizedOrder.mockClear().mockResolvedValue({ status: 'ok' });
      await act(async () => {
        const order = result.current.current.triggerOrder({
          assetId: 0,
          expectedAccountAddress: '0xabcd',
          formData: {
            ...store.get(tradingFormAtom()),
            orderMode: 'trigger',
            side,
            reviewedSize,
            price: '50000',
            sizeInputMode: EPerpsSizeInputMode.SLIDER,
            sizePercent: 50,
            triggerOrderType: ETriggerOrderType.TRIGGER_MARKET,
            triggerPrice: '49000',
            triggerReduceOnly: reduceOnly,
          },
        });
        if (!expected) {
          await expect(order).rejects.toThrow();
          expect(mockSubmitSizedOrder).not.toHaveBeenCalled();
          return;
        }
        await order;
        expect(mockSubmitSizedOrder).toHaveBeenCalledTimes(1);
        expect(mockSubmitSizedOrder).toHaveBeenCalledWith(
          expect.objectContaining({
            size: expected,
            reduceOnly,
            triggerPx: '49000',
            tpsl: side === 'long' ? 'tp' : 'sl',
          }),
        );
      });
    },
  );

  it.each([
    ['short', ETriggerOrderType.TRIGGER_MARKET, '0', '50000', 'sl'],
    ['long', ETriggerOrderType.TRIGGER_MARKET, '0', '50000', 'tp'],
    ['short', ETriggerOrderType.TRIGGER_LIMIT, '0', '50000', 'sl'],
    ['long', ETriggerOrderType.TRIGGER_LIMIT, '0', '50000', 'tp'],
    ['short', ETriggerOrderType.TRIGGER_MARKET, '50000', '48000', 'sl'],
    ['short', ETriggerOrderType.TRIGGER_MARKET, '0', '0', undefined],
    ['short', ETriggerOrderType.TRIGGER_LIMIT, '0', '49000', undefined],
  ] as const)(
    'checks %s %s direction against BTC mid %s with allMids %s',
    async (side, triggerOrderType, midPrice, btcMid, tpsl) => {
      const store = createStore();
      const asset = { coin: 'BTC', assetId: 0, universe: undefined };
      jest.spyOn(perpsActiveAssetAtom, 'get').mockResolvedValue({
        ...asset,
        margin: undefined,
      });
      jest.spyOn(perpsActiveAssetCtxAtom, 'get').mockResolvedValue({
        ...asset,
        ctx: { ...formatAssetCtx(null), midPrice, markPrice: '48000' },
      });
      jest.spyOn(perpsActiveAssetDataAtom, 'get').mockResolvedValue(undefined);
      store.set(perpsAllMidsAtom(), {
        mids: { BTC: btcMid, 'xyz:BTC': '48000' },
      });
      const { result } = renderHook(useHyperliquidActions, {
        wrapper: createWrapper(store),
      });
      mockSubmitSizedOrder.mockClear().mockResolvedValue({ status: 'ok' });
      await act(async () => {
        const order = result.current.current.triggerOrder({
          assetId: 0,
          formData: {
            ...store.get(tradingFormAtom()),
            orderMode: 'trigger',
            side,
            sizeInputMode: EPerpsSizeInputMode.MANUAL,
            size: '0.002',
            triggerOrderType,
            triggerPrice: '49000',
            executionPrice: '49000',
            triggerReduceOnly: false,
          },
        });
        if (!tpsl) {
          await expect(order).rejects.toThrow();
          expect(mockSubmitSizedOrder).not.toHaveBeenCalled();
          return;
        }
        await order;
        expect(mockSubmitSizedOrder).toHaveBeenCalledWith(
          expect.objectContaining({ tpsl, isBuy: side === 'long' }),
        );
      });
    },
  );
});
