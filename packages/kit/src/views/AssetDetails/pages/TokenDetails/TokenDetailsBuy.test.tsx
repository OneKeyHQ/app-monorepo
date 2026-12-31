/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import { EModalFiatCryptoRoutes } from '@onekeyhq/shared/src/routes/fiatCrypto';
import type { IFiatCryptoToken } from '@onekeyhq/shared/types/fiatCrypto';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';
import type { IAccountToken } from '@onekeyhq/shared/types/token';

import ActionBuy from './ActionBuy';
import TokenDetailsHeader from './TokenDetailsHeader';
import TokenDetailsOverview from './TokenDetailsOverview';

const { Active, RecoveryOnly, Retired } = EKeylessSunsetPhase;
let mockPhase = Active;
let mockSellSupported = false;
const mockToast = jest.fn<void, [unknown, string?]>();
const mockPushModal = jest.fn();
const mockCanUseHeadless = jest.fn(() => false);
const mockGetHeadlessBuyToken = jest.fn<
  Promise<IFiatCryptoToken | undefined>,
  [unknown]
>();
const mockNavigate = jest.fn<void, [unknown, unknown]>();
const mockGenerateWidgetUrl = jest.fn(async (_params: unknown) => ({
  url: 'https://example.com/checkout',
}));
const mockOpenUrl = jest.fn<void, [string]>();
const mockSupport = jest.fn(async () => true);

type IMenuItem = {
  label: string;
  disabled?: boolean;
  allowPressWhenDisabled?: boolean;
  onPress: () => Promise<void>;
};
type IMenuProps = { sections: { items: IMenuItem[] }[] };
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    onPress,
    disabled,
    trackID,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    disabled?: boolean;
    trackID?: string;
  }) =>
    onPress ? (
      <button
        type="button"
        data-testid={trackID}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ) : (
      <div>{children}</div>
    );
  return {
    Button: Box,
    DebugRenderTracker: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    SizableText: Box,
    Divider: () => null,
    Icon: () => null,
    ActionList: ({ sections }: IMenuProps) =>
      sections[0].items.map((item) => (
        <button
          type="button"
          key={item.label}
          disabled={item.disabled && !item.allowPressWhenDisabled}
          onClick={item.onPress}
        >
          {item.label}
        </button>
      )),
    useTabIsRefreshingFocused: () => ({ isFocused: true }),
    useTheme: () => new Proxy({}, { get: () => ({ val: '#000000' }) }),
    useClipboard: () => ({}),
    Toast: { error: (params: unknown) => mockToast(params) },
  };
});
jest.mock('@onekeyfe/react-native-native-list', () => ({
  NativeList: ({ listHeader }: { listHeader: ReactNode }) => listHeader,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: { checkIsWalletNotBackedUp: async () => false },
    serviceSetting: {
      getEffectiveKeylessSunsetConfig: async () => ({ phase: mockPhase }),
    },
    serviceFiatCrypto: {
      isTokenSupported: () => mockSupport(),
      getHeadlessBuyToken: (params: unknown) => mockGetHeadlessBuyToken(params),
      generateWidgetUrl: (params: unknown) => mockGenerateWidgetUrl(params),
    },
  },
}));
jest.mock(
  '@onekeyhq/shared/src/modules3rdParty/onramper/canUseHeadless',
  () => ({
    canUseHeadless: () => mockCanUseHeadless(),
  }),
);
jest.mock('@onekeyhq/shared/src/appGlobals', () => ({
  __esModule: true,
  default: {
    $navigationRef: {
      current: {
        navigate: (name: unknown, params: unknown) =>
          mockNavigate(name, params),
      },
    },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: (url: string) => mockOpenUrl(url),
  openFiatCryptoUrl: (url: string) => mockOpenUrl(url),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    fiatCrypto: { onramper: { entryDecided: jest.fn() } },
    wallet: {
      walletActions: {
        actionBuy: jest.fn(),
        buyStarted: jest.fn(),
        actionSell: jest.fn(),
      },
    },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [
    { currencyInfo: { id: 'usd' }, keylessSunsetConfig: { phase: mockPhase } },
  ],
  useDevSettingsPersistAtom: () => [undefined],
  useSettingsValuePersistAtom: () => [{}],
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
}));
jest.mock('@onekeyhq/kit/src/components/AppPager/AppPagerContent', () => ({
  AppPagerContent: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('@onekeyhq/kit/src/components/AppPager/useAppPagerPage', () => ({
  useAppPagerPage: () => ({ isFocused: true }),
}));
jest.mock('@onekeyhq/kit/src/components/ReviewControl', () => ({
  ReviewControl: ({ children }: { children: ReactNode }) => children,
}));
jest.mock(
  '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard',
  () => ({
    useWalletLocalSecretEnvelopeIssue: () => undefined,
  }),
);
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (
    _request: unknown,
    _deps: unknown[],
    options: { initResult?: unknown; checkIsFocused?: boolean },
  ) => ({
    isLoading: false,
    result: options.initResult
      ? { buy: true, sell: mockSellSupported, resolved: true }
      : options.checkIsFocused === false || undefined,
    run: jest.fn(),
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => ({
  useAccountData: ({ walletId }: { walletId: string }) => ({
    wallet: { type: 'hd', id: walletId },
    vaultSettings: {},
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useReceiveToken', () => ({
  useReceiveToken: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useCopyAccountAddress', () => ({
  useCopyAccountAddress: () => jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/hooks/useDisplayAccountAddress', () => ({
  useDisplayAccountAddress: () => ({ hideAccountAddress: true }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useUserWalletProfile', () => ({
  useUserWalletProfile: () => ({ isSoftwareWalletOnlyUser: true }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/privacyChainPool', () => ({
  usePrivacyChainPoolDisplayAtom: () => [undefined],
  privacyChainPoolOwnerKey: () => '',
  withPrivacyChainPoolProvider: (component: unknown) => component,
}));
jest.mock('./useLocalWalletPool', () => ({
  resolveSelectedPoolId: () => undefined,
  useLocalWalletPool: () => ({}),
}));
jest.mock('./TokenPrivacyStatus', () => ({
  useTokenPrivacyStatus: () => ({}),
}));
jest.mock('./LocalWalletPoolStatus', () => ({
  LocalWalletPoolStatus: () => null,
}));
jest.mock('./StarknetPrivacyBlock', () => ({}));
jest.mock('./TokenPrivacyPanel', () => ({}));
jest.mock('./TokenDetailsDeFiBlock', () => ({
  TokenDetailsDeFiBlock: () => null,
}));
jest.mock('./TokenDetailsBalanceHero', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('./TokenDetailsContext', () => ({
  useTokenDetailsContext: () => ({ tokenDetails: {} }),
}));
jest.mock('./useAggregateTokenDetails', () => {
  const aggregate = { rows: [], hasBalanceData: true };
  return { useAggregateTokenDetails: () => aggregate };
});
jest.mock('@onekeyhq/kit/src/utils/botWalletDisabledToast', () => ({
  showBotWalletDisabledToast: (scene: string, reason: string) =>
    mockToast(scene, reason),
}));

function renderBuy(page: 'header' | 'overview', walletId: string) {
  const accountId = `${walletId}--evm`;
  const networkId = 'evm--1';
  const token: IAccountToken = {
    $key: 'eth',
    name: 'Ethereum',
    decimals: 18,
    isNative: true,
    address: '',
    symbol: 'ETH',
    networkId,
    accountId,
  };
  const props = { walletId, accountId, networkId, tokenInfo: token };
  const view = render(
    page === 'header' ? (
      <TokenDetailsHeader {...props} isTabView />
    ) : (
      <TokenDetailsOverview
        {...props}
        tokens={[token]}
        onSelectToken={jest.fn()}
      />
    ),
  );
  const pressBuy = () =>
    act(async () => {
      const id =
        page === 'header'
          ? 'wallet-token-details-buy'
          : 'wallet-token-details-overview-buy';
      fireEvent.click(view.getAllByTestId(id)[0]);
    });
  const selectNetwork = async () => {
    const { params } = mockPushModal.mock.calls[0][1] as {
      params: { onSelect: (member: IAccountToken) => Promise<void> };
    };
    await act(async () => params.onSelect(token));
  };
  return { ...view, pressBuy, selectNetwork };
}

function expectBlocked() {
  expect(mockToast).toHaveBeenCalledWith('addMoney', 'keylessSunset');
  expect(mockCanUseHeadless).not.toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(mockGenerateWidgetUrl).not.toHaveBeenCalled();
  expect(mockOpenUrl).not.toHaveBeenCalled();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCanUseHeadless.mockReturnValue(false);
  mockPhase = Active;
  mockSellSupported = false;
});

describe.each(['header', 'overview'] as const)('Token details %s', (page) => {
  it.each([RecoveryOnly, Retired])(
    'blocks Keyless Buy in %s',
    async (phase) => {
      mockPhase = phase;
      const view = renderBuy(page, 'hd-keyless-1');
      await view.pressBuy();
      expectBlocked();
      expect(mockPushModal).not.toHaveBeenCalled();
    },
  );

  it.each([
    [Active, 'hd-keyless-1'],
    [RecoveryOnly, 'hd-1'],
    [Retired, 'hd-1'],
    [Retired, 'hd-bot--hd-keyless-1--0'],
  ] as const)('preserves Buy in %s for %s', async (phase, walletId) => {
    mockPhase = phase;
    const view = renderBuy(page, walletId);
    await view.pressBuy();
    if (page === 'overview') await view.selectNetwork();
    expect(mockCanUseHeadless).toHaveBeenCalledTimes(1);
    expect(mockGenerateWidgetUrl).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'buy' }),
    );
    expect(mockOpenUrl).toHaveBeenCalledTimes(1);
    expect(mockToast).not.toHaveBeenCalled();
  });
});

describe('iOS Headless Buy after token lookup', () => {
  const supportedToken: IFiatCryptoToken = {
    networkId: 'evm--1',
    address: '',
    symbol: 'ETH',
    name: 'Ethereum',
    icon: '',
    headlessSupported: true,
    onramperNetworkCode: 'ethereum',
  };

  beforeEach(() => {
    mockCanUseHeadless.mockReturnValue(true);
  });

  it.each([RecoveryOnly, Retired])(
    'stops both checkout paths when Keyless changes to %s during lookup',
    async (phase) => {
      const lookup = Promise.withResolvers<IFiatCryptoToken>();
      mockGetHeadlessBuyToken.mockReturnValueOnce(lookup.promise);
      const view = renderBuy('header', 'hd-keyless-1');
      await view.pressBuy();
      expect(mockGetHeadlessBuyToken).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: 'hd-keyless-1--evm' }),
      );
      mockPhase = phase;
      await act(async () => {
        lookup.resolve(supportedToken);
        await lookup.promise;
      });
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockGenerateWidgetUrl).not.toHaveBeenCalled();
      expect(mockOpenUrl).not.toHaveBeenCalled();
      expect(mockToast).toHaveBeenCalledTimes(1);
      expect(mockToast).toHaveBeenCalledWith('addMoney', 'keylessSunset');
    },
  );

  it.each([
    [Active, 'hd-keyless-1'],
    [Retired, 'hd-1'],
  ] as const)('keeps native checkout for %s / %s', async (phase, walletId) => {
    mockPhase = phase;
    mockGetHeadlessBuyToken.mockResolvedValueOnce(supportedToken);
    const view = renderBuy('header', walletId);
    await view.pressBuy();
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        params: expect.objectContaining({
          screen: EModalFiatCryptoRoutes.HeadlessBuy,
        }),
      }),
    );
    expect(mockGenerateWidgetUrl).not.toHaveBeenCalled();
    expect(mockToast).not.toHaveBeenCalled();
  });

  it.each([Active, Retired])(
    'checks %s before falling back from an empty Overview lookup',
    async (phase) => {
      mockGetHeadlessBuyToken.mockImplementationOnce(async () => {
        mockPhase = phase;
        return undefined;
      });
      const view = renderBuy('overview', 'hd-keyless-1');
      await view.pressBuy();
      await view.selectNetwork();
      expect(mockGetHeadlessBuyToken).toHaveBeenCalledTimes(1);
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockGenerateWidgetUrl).toHaveBeenCalledTimes(
        phase === Active ? 1 : 0,
      );
      expect(mockOpenUrl).toHaveBeenCalledTimes(phase === Active ? 1 : 0);
      if (phase === Retired) {
        expect(mockToast).toHaveBeenCalledWith('addMoney', 'keylessSunset');
      } else {
        expect(mockToast).not.toHaveBeenCalled();
      }
    },
  );
});

it('rechecks Keyless after the aggregate network selector opens', async () => {
  const view = renderBuy('overview', 'hd-keyless-1');
  await view.pressBuy();
  mockPhase = Retired;
  mockSupport.mockClear();
  await view.selectNetwork();
  expect(mockSupport).not.toHaveBeenCalled();
  expectBlocked();
});

it('uses the Keyless reason if sunset starts during the Overview support check', async () => {
  const view = renderBuy('overview', 'hd-keyless-1');
  await view.pressBuy();
  mockSupport.mockImplementationOnce(async () => {
    mockPhase = RecoveryOnly;
    return false;
  });
  await view.selectNetwork();
  expectBlocked();
});

it('does not open a checkout URL that arrives after recovery retires', async () => {
  mockGenerateWidgetUrl.mockImplementationOnce(async () => {
    mockPhase = Retired;
    return { url: 'https://example.com/late-checkout' };
  });
  const view = renderBuy('header', 'hd-keyless-1');
  await view.pressBuy();
  expect(mockGenerateWidgetUrl).toHaveBeenCalledTimes(1);
  expect(mockOpenUrl).not.toHaveBeenCalled();
  expect(mockToast).toHaveBeenCalledWith('addMoney', 'keylessSunset');
});

it('blocks the Buy menu item and still allows cash out', async () => {
  mockPhase = RecoveryOnly;
  mockSellSupported = true;
  const view = renderBuy('header', 'hd-keyless-1');
  await act(async () => {
    fireEvent.click(view.getByText('global.buy'));
  });
  expectBlocked();
  await act(async () => {
    fireEvent.click(view.getByText('global.cash_out'));
  });
  expect(mockGenerateWidgetUrl).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'sell' }),
  );
  expect(mockOpenUrl).toHaveBeenCalledTimes(1);
});

describe.each(['earn', 'homePage', 'swap'] as const)(
  'ActionBuy from %s',
  (source) => {
    it.each([RecoveryOnly, Retired])(
      'infers a Keyless destination in %s with no explicit flag',
      async (phase) => {
        mockPhase = phase;
        const view = render(
          <ActionBuy
            accountId="hd-keyless-1--evm"
            walletId=""
            walletType="hd"
            source={source}
            networkId="evm--1"
            tokenAddress=""
            tokenSymbol="ETH"
            showButtonStyle
            trackID="earn-buy"
          />,
        );
        await act(async () => {
          fireEvent.click(view.getByTestId('earn-buy'));
        });
        expectBlocked();
      },
    );
  },
);
