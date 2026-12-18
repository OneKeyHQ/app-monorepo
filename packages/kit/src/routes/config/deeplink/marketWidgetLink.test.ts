import { StackActions, StackRouter } from '@react-navigation/native';

import { Toast } from '@onekeyhq/components';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { MARKET_TOP_COINS_CATEGORY_ID } from '@onekeyhq/shared/src/consts/marketConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EMarketHomeEntrySource,
  resetMarketHomeEntryState,
  takeMarketHomeEntry,
} from '@onekeyhq/shared/src/logger/scopes/market/marketHomeEntry';
import marketWidget from '@onekeyhq/shared/src/modules/MarketWidget';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  ERootRoutes,
  ETabMarketRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { EFullScreenPushRoutes } from '@onekeyhq/shared/src/routes/fullScreenPush';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';

import { whenAppUnlocked } from '../../../utils/passwordUtils';
import { preloadMarketDetailV2Page } from '../../../views/Market/MarketDetailV2/utils/marketDetailPagePreload';
import { EModalMarketRoutes } from '../../../views/Market/router/types';

import { handleMarketWidgetLink } from './marketWidgetLink';

import type { NavigationState } from '@react-navigation/native';

type IStackAction = Parameters<
  ReturnType<typeof StackRouter>['getStateForAction']
>[1];

const mockGetRootState = jest.fn<NavigationState | undefined, []>();
const mockRootDispatch = jest.fn<void, [IStackAction]>();

jest.mock('@react-navigation/native', () =>
  jest.requireActual<typeof import('@react-navigation/routers')>(
    '@react-navigation/routers',
  ),
);
jest.mock('@onekeyhq/components', () => ({
  Toast: { error: jest.fn() },
  rootNavigationRef: {
    current: {
      getRootState: () => mockGetRootState(),
      dispatch: (action: IStackAction) => mockRootDispatch(action),
    },
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeAndroid: true },
}));
jest.mock('@onekeyhq/shared/src/modules/MarketWidget', () => ({
  __esModule: true,
  default: {
    supportsSettingsEditing: jest.fn(() => true),
    getEditorState: jest.fn(async () => ({ privacyMasked: false })),
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { app: { error: { log: jest.fn() } } },
}));
jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { formatMessage: () => 'An error occurred' } },
}));
jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: { isMaskingDataSync: jest.fn(() => false) },
}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: {
    getNetworkShortCode: ({ networkId }: { networkId: string }) => networkId,
  },
}));
jest.mock('../../../utils/passwordUtils', () => ({
  whenAppUnlocked: jest.fn(async () => undefined),
}));
jest.mock('../../../views/Market/utils/marketDetailNavigation', () => ({
  prepareMarketDetailTabBarTransition: jest.fn(),
}));
jest.mock(
  '../../../views/Market/MarketDetailV2/utils/marketDetailPagePreload',
  () => ({
    preloadMarketDetailV2Page: jest.fn(async () => undefined),
  }),
);

describe('market widget destination mapping', () => {
  const navigate = jest.fn();
  const pushModal = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    platformEnv.isNativeAndroid = true;
    platformEnv.isNativeIOS = false;
    jest.mocked(travelModeManager.isMaskingDataSync).mockReturnValue(false);
    jest.mocked(whenAppUnlocked).mockReset().mockResolvedValue(undefined);
    mockGetRootState.mockReset();
    mockRootDispatch.mockReset();
    jest.mocked(marketWidget.supportsSettingsEditing).mockReturnValue(true);
    appGlobals.$rootAppNavigation = {
      navigate,
      pushModal,
    } as unknown as typeof appGlobals.$rootAppNavigation;
    appGlobals.$navigationRef = {
      current: { isReady: () => true },
    } as typeof appGlobals.$navigationRef;
  });

  function setRootStack(
    overlays: Array<{
      name: ERootRoutes;
      screen?: EFullScreenPushRoutes | EModalRoutes;
    }>,
  ) {
    const router = StackRouter({ initialRouteName: ERootRoutes.Main });
    const options = {
      routeNames: [
        ERootRoutes.Main,
        ERootRoutes.FullScreenPush,
        ERootRoutes.Modal,
        ERootRoutes.Onboarding,
      ],
      routeParamList: {},
      routeGetIdList: {},
    };
    let state = router.getInitialState(options);
    for (const overlay of overlays) {
      const next = router.getStateForAction(
        state,
        StackActions.push(overlay.name, { screen: overlay.screen }),
        options,
      );
      if (!next) {
        throw new OneKeyLocalError(
          'Unable to prepare the root navigation stack',
        );
      }
      state = router.getRehydratedState(next, options);
    }
    mockGetRootState.mockImplementation(() => state);
    mockRootDispatch.mockImplementation((action) => {
      const next = router.getStateForAction(state, action, options);
      if (!next) {
        throw new OneKeyLocalError(
          'Unable to handle the root navigation action',
        );
      }
      state = router.getRehydratedState(next, options);
    });
    return { getState: () => state };
  }

  it('marks a widget link that opens the Market home as a deep link entry', async () => {
    resetMarketHomeEntryState();
    await handleMarketWidgetLink({
      target: { kind: 'home' },
      shouldContinue: () => true,
    });
    expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
      screen: ETabRoutes.Market,
      params: { screen: ETabMarketRoutes.TabMarket },
    });
    expect(takeMarketHomeEntry()).toBe(EMarketHomeEntrySource.Deeplink);
  });

  it.each([
    [
      'the Market home is focused',
      ETabMarketRoutes.TabMarket,
      undefined,
      false,
    ],
    [
      'a Market detail is on top of the home',
      ETabMarketRoutes.MarketDetailV2,
      undefined,
      true,
    ],
    [
      'a modal covers the Market home',
      ETabMarketRoutes.TabMarket,
      ERootRoutes.Modal,
      true,
    ],
  ] as const)(
    'marks a home widget link only when it changes focus: %s',
    async (_, marketRouteName, overlayName, shouldMark) => {
      resetMarketHomeEntryState();
      const mainRoute = {
        key: 'main',
        name: ERootRoutes.Main,
        state: {
          index: 1,
          routes: [
            { key: 'home', name: ETabRoutes.Home },
            {
              key: 'market',
              name: ETabRoutes.Market,
              state: {
                index: 1,
                routes: [
                  { key: 'list', name: ETabMarketRoutes.TabMarket },
                  { key: 'top', name: marketRouteName },
                ],
              },
            },
          ],
        },
      };
      mockGetRootState.mockReturnValue({
        index: overlayName ? 1 : 0,
        routes: overlayName
          ? [mainRoute, { key: 'overlay', name: overlayName }]
          : [mainRoute],
      } as unknown as NavigationState);
      await handleMarketWidgetLink({
        target: { kind: 'home' },
        shouldContinue: () => true,
      });
      expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
        screen: ETabRoutes.Market,
        params: { screen: ETabMarketRoutes.TabMarket },
      });
      expect(takeMarketHomeEntry()).toBe(
        shouldMark ? EMarketHomeEntrySource.Deeplink : undefined,
      );
    },
  );

  it('does not mark a home entry for a widget link that opens a detail', async () => {
    resetMarketHomeEntryState();
    await handleMarketWidgetLink({
      target: { kind: 'stock', stockId: 'NVDA' },
      shouldContinue: () => true,
    });
    expect(takeMarketHomeEntry()).toBeUndefined();
  });

  it('opens the underlying stock detail without substituting a chain token', async () => {
    await handleMarketWidgetLink({
      target: { kind: 'stock', stockId: 'NVDA' },
      shouldContinue: () => true,
    });
    expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
      screen: ETabRoutes.Market,
      params: {
        screen: ETabMarketRoutes.MarketStockDetail,
        params: { stockId: 'NVDA' },
      },
    });
    expect(preloadMarketDetailV2Page).toHaveBeenCalledWith({
      includeBodyModules: true,
      includeHeavyModules: true,
      isStockRoute: true,
      layout: 'mobile',
    });
  });

  it('dismisses Android More from the root stack before opening widget detail', async () => {
    const { getState } = setRootStack([
      {
        name: ERootRoutes.FullScreenPush,
        screen: EFullScreenPushRoutes.ActionCenter,
      },
    ]);
    const mainKey = getState().routes[0].key;
    await handleMarketWidgetLink({
      target: {
        kind: 'token',
        chainId: 'evm--1',
        contractAddress: '',
        isNative: true,
      },
      shouldContinue: () => true,
    });
    expect(getState().routes.map(({ name }) => name)).toEqual([
      ERootRoutes.Main,
    ]);
    expect(getState().routes[0].key).toBe(mainKey);
    expect(mockRootDispatch).toHaveBeenCalledTimes(1);
    expect(mockRootDispatch.mock.invocationCallOrder[0]).toBeLessThan(
      navigate.mock.invocationCallOrder[0],
    );
  });

  it('marks a home link from Android More before dismissing it reveals the home', async () => {
    resetMarketHomeEntryState();
    const { getState } = setRootStack([
      {
        name: ERootRoutes.FullScreenPush,
        screen: EFullScreenPushRoutes.ActionCenter,
      },
    ]);
    // The Market home sits under More, focused once More is gone.
    (getState().routes[0] as { state?: unknown }).state = {
      index: 0,
      routes: [
        {
          key: 'market',
          name: ETabRoutes.Market,
          state: {
            index: 0,
            routes: [{ key: 'list', name: ETabMarketRoutes.TabMarket }],
          },
        },
      ],
    };
    await handleMarketWidgetLink({
      target: { kind: 'home' },
      shouldContinue: () => true,
    });
    expect(getState().routes.map(({ name }) => name)).toEqual([
      ERootRoutes.Main,
    ]);
    expect(takeMarketHomeEntry()).toBe(EMarketHomeEntrySource.Deeplink);
  });

  it('preserves other root flows when only the top More page is dismissed', async () => {
    const { getState } = setRootStack([
      { name: ERootRoutes.Modal, screen: EModalRoutes.SendModal },
      {
        name: ERootRoutes.FullScreenPush,
        screen: EFullScreenPushRoutes.ActionCenter,
      },
    ]);
    const preserved = getState().routes.slice(0, 2);
    await handleMarketWidgetLink({
      target: { kind: 'home' },
      shouldContinue: () => true,
    });
    expect(getState().routes).toEqual(preserved);
  });

  it.each([ERootRoutes.Modal, ERootRoutes.Onboarding])(
    'does not dismiss a focused %s flow over More',
    async (name) => {
      const { getState } = setRootStack([
        {
          name: ERootRoutes.FullScreenPush,
          screen: EFullScreenPushRoutes.ActionCenter,
        },
        { name },
      ]);
      const before = getState();
      await handleMarketWidgetLink({
        target: { kind: 'home' },
        shouldContinue: () => true,
      });
      expect(mockRootDispatch).not.toHaveBeenCalled();
      expect(getState()).toBe(before);
    },
  );

  it('does not dismiss More before unlock or for a superseded or masked link', async () => {
    setRootStack([
      {
        name: ERootRoutes.FullScreenPush,
        screen: EFullScreenPushRoutes.ActionCenter,
      },
    ]);
    let unlock: () => void = () => undefined;
    jest.mocked(whenAppUnlocked).mockReturnValueOnce(
      new Promise<void>((resolve) => {
        unlock = resolve;
      }),
    );
    let current = true;
    const pending = handleMarketWidgetLink({
      target: { kind: 'home' },
      shouldContinue: () => current,
    });
    await Promise.resolve();
    expect(mockRootDispatch).not.toHaveBeenCalled();
    current = false;
    unlock();
    await pending;
    expect(mockRootDispatch).not.toHaveBeenCalled();
    jest.mocked(travelModeManager.isMaskingDataSync).mockReturnValue(true);
    await handleMarketWidgetLink({
      target: { kind: 'home' },
      shouldContinue: () => true,
    });
    expect(mockRootDispatch).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('keeps iOS and editor links on their existing navigation path', async () => {
    setRootStack([
      {
        name: ERootRoutes.FullScreenPush,
        screen: EFullScreenPushRoutes.ActionCenter,
      },
    ]);
    platformEnv.isNativeAndroid = false;
    await handleMarketWidgetLink({
      target: { kind: 'home' },
      shouldContinue: () => true,
    });
    expect(mockRootDispatch).not.toHaveBeenCalled();
    platformEnv.isNativeAndroid = false;
    await handleMarketWidgetLink({
      target: { kind: 'editor', widgetKind: 'single' },
      shouldContinue: () => true,
    });
    expect(mockRootDispatch).not.toHaveBeenCalled();
    expect(pushModal).toHaveBeenCalledTimes(1);
  });

  it('opens the bound profile editor without resolving market data', async () => {
    platformEnv.isNativeAndroid = false;
    platformEnv.isNativeIOS = true;
    const profileId = '4bdfeb88-a55d-4a91-bedb-df13acfaea39';
    await handleMarketWidgetLink({
      target: { kind: 'editor', profileId },
      shouldContinue: () => true,
    });
    expect(pushModal).toHaveBeenCalledWith(EModalRoutes.MarketModal, {
      screen: EModalMarketRoutes.MarketWidgetEditor,
      params: { profileId },
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(preloadMarketDetailV2Page).not.toHaveBeenCalled();
  });

  it('switches the focused iOS editor to the requested widget and deduplicates reopening it', async () => {
    platformEnv.isNativeAndroid = false;
    platformEnv.isNativeIOS = true;
    const firstProfileId = '4bdfeb88-a55d-4a91-bedb-df13acfaea39';
    const nextProfileId = '7c78d1d4-adba-455c-8024-f1fbcc831653';
    const router = StackRouter({
      initialRouteName: EModalMarketRoutes.MarketWidgetList,
    });
    const options = {
      routeNames: [
        EModalMarketRoutes.MarketWidgetList,
        EModalMarketRoutes.MarketWidgetEditor,
      ],
      routeParamList: {},
      routeGetIdList: {},
    };
    let editorStack = router.getRehydratedState(
      {
        routes: [
          { name: EModalMarketRoutes.MarketWidgetList },
          {
            name: EModalMarketRoutes.MarketWidgetEditor,
            params: { profileId: firstProfileId, kind: 'single' },
          },
        ],
      },
      options,
    );
    const [listRoute, editorRoute] = editorStack.routes;
    const { getState } = setRootStack([
      { name: ERootRoutes.Modal, screen: EModalRoutes.MarketModal },
    ]);
    const root = getState();
    mockGetRootState.mockImplementation(() => ({
      ...root,
      routes: [
        root.routes[0],
        {
          ...root.routes[1],
          state: {
            key: 'modal-stack',
            type: 'stack',
            stale: false,
            index: 0,
            routeNames: [EModalRoutes.MarketModal],
            routes: [
              {
                key: 'market-modal',
                name: EModalRoutes.MarketModal,
                state: editorStack,
              },
            ],
          },
        },
      ],
    }));
    mockRootDispatch.mockImplementation((action) => {
      if (action.target === editorStack.key) {
        const next = router.getStateForAction(editorStack, action, options);
        if (next) editorStack = router.getRehydratedState(next, options);
      }
    });

    const link = {
      target: {
        kind: 'editor',
        profileId: nextProfileId,
        widgetKind: 'single',
      },
      shouldContinue: () => true,
    } as const;
    await handleMarketWidgetLink(link);

    expect(editorStack.routes).toEqual([
      listRoute,
      expect.objectContaining({
        key: editorRoute.key,
        params: expect.objectContaining({
          profileId: nextProfileId,
          kind: 'single',
        }),
      }),
    ]);

    const updatedStack = editorStack;
    await handleMarketWidgetLink(link);

    expect(editorStack).toBe(updatedStack);
    expect(pushModal).not.toHaveBeenCalled();
  });

  it.each(['single', 'list'] as const)(
    'opens %s settings directly without creating or binding a profile',
    async (kind) => {
      platformEnv.isNativeAndroid = false;
      await handleMarketWidgetLink({
        target: { kind: 'editor', widgetKind: kind },
        shouldContinue: () => true,
      });
      expect(pushModal).toHaveBeenCalledWith(EModalRoutes.MarketModal, {
        screen: EModalMarketRoutes.MarketWidgetEditor,
        params: { kind },
      });
    },
  );

  it('validates an Android session before opening the shared editor', async () => {
    const editorSession = '4bdfeb88-a55d-4a91-bedb-df13acfaea39';
    await handleMarketWidgetLink({
      target: { kind: 'editor', editorSession },
      shouldContinue: () => true,
    });
    expect(marketWidget.getEditorState).toHaveBeenCalledWith(editorSession);
    expect(pushModal).toHaveBeenCalledWith(EModalRoutes.MarketModal, {
      screen: EModalMarketRoutes.MarketWidgetEditor,
      params: { editorSession },
    });
  });

  it('opens editable settings for an unbound widget with a legacy setup link', async () => {
    platformEnv.isNativeAndroid = false;
    platformEnv.isNativeIOS = true;
    await handleMarketWidgetLink({
      target: { kind: 'editor' },
      shouldContinue: () => true,
    });
    expect(pushModal).toHaveBeenCalledWith(EModalRoutes.MarketModal, {
      screen: EModalMarketRoutes.MarketWidgetList,
    });
  });

  it('rejects Android editor links without a session and invalid native sessions', async () => {
    await handleMarketWidgetLink({
      target: { kind: 'editor', widgetKind: 'list' },
      shouldContinue: () => true,
    });
    jest
      .mocked(marketWidget.getEditorState)
      .mockRejectedValueOnce(new OneKeyLocalError('Expired session'));
    await handleMarketWidgetLink({
      target: {
        kind: 'editor',
        editorSession: '4bdfeb88-a55d-4a91-bedb-df13acfaea39',
      },
      shouldContinue: () => true,
    });
    expect(pushModal).not.toHaveBeenCalled();
    expect(Toast.error).toHaveBeenCalledTimes(2);
  });

  it('does not open the editor on an older native binary', async () => {
    jest.mocked(marketWidget.supportsSettingsEditing).mockReturnValue(false);
    await handleMarketWidgetLink({
      target: { kind: 'editor' },
      shouldContinue: () => true,
    });
    expect(pushModal).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(Toast.error).toHaveBeenCalledTimes(1);
  });

  it.each(['btc--0', 'evm--1', 'sol--101'])(
    'allows the current %s detail to resolve the native asset',
    async (chainId) => {
      platformEnv.isNativeIOS = true;
      await handleMarketWidgetLink({
        target: {
          kind: 'token',
          chainId,
          contractAddress: '',
          isNative: true,
        },
        shouldContinue: () => true,
      });
      expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
        screen: ETabRoutes.Market,
        params: {
          screen: ETabMarketRoutes.MarketDetailV2,
          params: expect.objectContaining({
            network: chainId,
            isNative: true,
            marketWidgetToken: {
              networkId: chainId,
              tokenAddress: '',
              isNative: true,
            },
          }),
        },
      });
      expect(navigate.mock.calls[0]?.[1]?.params.params).not.toHaveProperty(
        'preserveTokenQuote',
      );
      expect(preloadMarketDetailV2Page).toHaveBeenCalledWith({
        includeBodyModules: true,
        includeHeavyModules: true,
        isStockRoute: false,
        layout: 'mobile',
      });
    },
  );

  it('keeps an iOS stock token on its chain quote', async () => {
    platformEnv.isNativeIOS = true;
    await handleMarketWidgetLink({
      target: {
        kind: 'token',
        chainId: 'sol--101',
        contractAddress: 'aaplx-mint',
        isNative: false,
      },
      shouldContinue: () => true,
    });
    expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
      screen: ETabRoutes.Market,
      params: {
        screen: ETabMarketRoutes.MarketDetailV2,
        params: expect.objectContaining({
          network: 'sol--101',
          tokenAddress: 'aaplx-mint',
          isNative: false,
          preserveTokenQuote: true,
        }),
      },
    });
  });

  it('preserves the native Move type tag when opening SUI detail', async () => {
    await handleMarketWidgetLink({
      target: {
        kind: 'token',
        chainId: 'sui--mainnet',
        contractAddress: '0x2::sui::SUI',
        isNative: true,
      },
      shouldContinue: () => true,
    });
    expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
      screen: ETabRoutes.Market,
      params: {
        screen: ETabMarketRoutes.MarketDetailV2,
        params: expect.objectContaining({
          tokenAddress: '0x2::sui::SUI',
          isNative: true,
        }),
      },
    });
  });

  it.each([
    ['btc', 'BTC'],
    ['eth', 'ETH'],
    ['sol', 'SOL'],
  ])(
    'opens %s detail immediately with a pendingMarketAsset for in-page resolution',
    async (assetId, symbol) => {
      await handleMarketWidgetLink({
        target: { kind: 'asset', assetId },
        shouldContinue: () => true,
      });
      expect(preloadMarketDetailV2Page).toHaveBeenCalledWith({
        includeBodyModules: false,
        includeHeavyModules: true,
        isStockRoute: false,
        layout: 'mobile',
      });
      expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
        screen: ETabRoutes.Market,
        params: {
          screen: ETabMarketRoutes.MarketDetailV2,
          params: {
            network: '',
            tokenAddress: '',
            marketTokenId: assetId,
            marketTokenCategory: MARKET_TOP_COINS_CATEGORY_ID,
            pendingMarketAsset: { symbol },
            showFavoriteButton: true,
          },
        },
      });
    },
  );

  it('does not preload detail modules before unlock or while travel mode is active', async () => {
    let unlock: () => void = () => undefined;
    jest.mocked(whenAppUnlocked).mockReturnValueOnce(
      new Promise<void>((resolve) => {
        unlock = resolve;
      }),
    );
    let current = true;
    const pending = handleMarketWidgetLink({
      target: { kind: 'asset', assetId: 'eth' },
      shouldContinue: () => current,
    });
    await Promise.resolve();
    expect(preloadMarketDetailV2Page).not.toHaveBeenCalled();
    current = false;
    unlock();
    await pending;
    expect(preloadMarketDetailV2Page).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();

    jest.mocked(travelModeManager.isMaskingDataSync).mockReturnValue(true);
    await handleMarketWidgetLink({
      target: { kind: 'asset', assetId: 'eth' },
      shouldContinue: () => true,
    });
    expect(preloadMarketDetailV2Page).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
