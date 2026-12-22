/** @jest-environment jsdom */
import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { getMarketWatchlistKey } from '@onekeyhq/shared/src/utils/marketWatchlistIdentity';
import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';

import { MarketTwoColumnContext } from '../../../MarketTabLayout/MarketTwoColumnContext';

import { MarketDetailHeader } from './MarketDetailHeader';

import type { IMarketDetailMotion } from '../../../MarketTabLayout/MarketTwoColumnContext';
import type { ShareButton } from '../TokenDetailHeader/ShareButton';

// An upright iPad mini, split evenly.
const uprightBesideList = {
  isListShown: true,
  isListPageOpen: false,
  setChartFullscreen: jest.fn(),
  detailMotion: {
    progress: { value: 0 } as IMarketDetailMotion['progress'],
    besideListWidth: 378,
    fullWidth: 756,
  },
};
const uprightFullscreen = {
  ...uprightBesideList,
  isListShown: false,
};

let mockWidth = 900;
let mockHeight = 800;
let mockContainerWidth: number | undefined;
let mockSafeAreaTop = 62;
let mockIsFoldableIPhone = false;
let mockIsOverlayPage = false;
let mockIsFocused = true;
const mockBackPress = jest.fn();
const mockStarPress = jest.fn();
const mockPageHeader = jest.fn(
  (_props: {
    headerShown?: boolean;
    unstable_headerLeftItems?: () => {
      accessibilityLabel?: string;
      icon?: { name: string };
      onPress?: () => void;
    }[];
    unstable_headerRightItems?: () => { element: ReactNode }[];
  }) => null,
);
const mockShareButton = jest.fn(
  (_props: ComponentProps<typeof ShareButton>) => undefined,
);
const mockShareText = jest.fn();
const mockToken = jest.fn(
  (_props: { tokenImageUri?: string; tokenImageUris?: string[] }) => undefined,
);
let mockTokenAddress: string | undefined;
let mockTokenLogoUrl: string | undefined;
let mockTokenLogoUrls: string[] | undefined;
let mockIsNative = true;
let mockStockId: string | undefined;
let mockNetworkId = 'evm--1';
let mockUseActualStar = false;
let mockWatchlist: IMarketWatchListItemV2[] = [];
const mockRemoveFavorite = jest.fn(
  async (chainId: string, contractAddress: string) => {
    mockWatchlist = mockWatchlist.filter(
      (item) =>
        getMarketWatchlistKey(item) !==
        getMarketWatchlistKey({ chainId, contractAddress }),
    );
    return true;
  },
);
const mockAddFavorite = jest.fn(async (items: IMarketWatchListItemV2[]) => {
  mockWatchlist = [...mockWatchlist, ...items];
  return true;
});

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/marketV2', () => ({
  useMarketWatchListV2Atom: () => [{ data: mockWatchlist, isMounted: true }],
  useWatchListV2Actions: () => ({
    current: {
      removeFromWatchListV2: mockRemoveFavorite,
      addIntoWatchListV2: mockAddFavorite,
    },
  }),
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => mockIsFocused,
}));
jest.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));
jest.mock('@onekeyhq/components', () => {
  const Frame = ({ children }: PropsWithChildren) => <>{children}</>;
  const HeaderFrame = ({
    children,
    testID,
    pt,
    pb,
    width,
  }: PropsWithChildren<{
    testID?: string;
    pt?: number;
    pb?: number;
    width?: number;
  }>) => (
    <div data-testid={testID} data-pt={pt} data-pb={pb} data-width={width}>
      {children}
    </div>
  );
  const ShareIconButton = ({
    icon,
    onPress,
    disabled,
    borderWidth,
    hitSlop,
  }: {
    icon: string;
    onPress?: () => void;
    disabled?: boolean;
    borderWidth?: number;
    hitSlop?: number;
  }) => (
    <button
      type="button"
      aria-label={icon}
      onClick={onPress}
      disabled={disabled}
      data-border-width={borderWidth}
      data-hit-slop={hitSlop}
    />
  );
  const NavButton = ({
    onPress,
    accessibilityLabel,
    borderWidth,
    hitSlop,
  }: {
    onPress?: () => void;
    accessibilityLabel?: string;
    borderWidth?: number;
    hitSlop?: number;
  }) => (
    <button
      type="button"
      aria-label={accessibilityLabel}
      onClick={onPress}
      data-border-width={borderWidth}
      data-hit-slop={hitSlop}
    />
  );
  return {
    useTabSceneWindow: () => ({ width: mockWidth, height: mockHeight }),
    Divider: Frame,
    GlassButtonCapsule: ({ children }: PropsWithChildren) => (
      <div data-testid="glass-capsule">{children}</div>
    ),
    HeaderIconButton: ShareIconButton,
    IconButton: ShareIconButton,
    Icon: Frame,
    InteractiveIcon: Frame,
    NavBackButton: NavButton,
    NavCloseButton: NavButton,
    Page: {
      Header: (props: Parameters<typeof mockPageHeader>[0]) => {
        mockPageHeader(props);
        const items = props.unstable_headerRightItems?.();
        return (
          <>
            {items?.[0]?.element}
            {items?.[1]?.element}
          </>
        );
      },
    },
    SizableText: Frame,
    Skeleton: { BodySm: Frame },
    XStack: HeaderFrame,
    YStack: Frame,
    glassBarItem: (element: ReactNode) => ({ element }),
    useClipboard: () => ({ copyText: jest.fn() }),
    useIsOverlayPage: () => mockIsOverlayPage,
    useMedia: () => ({
      md: mockWidth < 768,
      gtMd: mockWidth >= 768,
      gtLg: mockWidth >= 1024,
    }),
    useSafeAreaInsets: () => ({
      top: mockSafeAreaTop,
      left: 0,
      right: 0,
    }),
    useSettledSafeAreaInsets: () => ({
      top: mockSafeAreaTop,
      left: 0,
      right: 0,
    }),
    useShare: () => ({ shareText: mockShareText }),
    useTabContainerWidth: () => mockContainerWidth ?? mockWidth,
  };
});
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isDev: true,
    isWeb: true,
    isWebDappMode: true,
    isNative: false,
    isNativeIOS26Plus: false,
    isNativeIOSPad: false,
  },
}));
jest.mock(
  '@onekeyhq/shared/src/modules/DualScreenInfo/isFoldableIPhone',
  () => ({
    isFoldableIPhone: () => mockIsFoldableIPhone,
  }),
);
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorTriggerHome: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/TabPageHeader', () => ({
  TabPageHeader: () => <div data-testid="global-header" />,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: (props: { tokenImageUri?: string; tokenImageUris?: string[] }) => {
    mockToken(props);
    return null;
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useNetworkLogoUri', () => ({
  useNetworkLogoUri: () => undefined,
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    dex: {
      watchlist: {
        dexRemoveFromWatchlist: jest.fn(),
        dexAddToWatchlist: jest.fn(),
      },
    },
  },
}));
jest.mock('../../../components/MarketStarV2', () => {
  const actual = jest.requireActual<
    typeof import('../../../components/MarketStarV2')
  >('../../../components/MarketStarV2');
  return {
    MarketStarV2: () => null,
    useStarV2Checked: (props: Parameters<typeof actual.useStarV2Checked>[0]) =>
      mockUseActualStar
        ? actual.useStarV2Checked(props)
        : { checked: false, onPress: mockStarPress },
  };
});
jest.mock('../../../components/TokenTagsPopover', () => ({
  TokenTagsPopover: () => null,
}));
jest.mock(
  '../../../MarketHomeV2/components/MarketTokenList/hooks/useMarketTokenColumns/tokenAgeLabel',
  () => ({
    getTokenAgeLabel: () => undefined,
  }),
);
jest.mock('../../hooks/StockDetailContext', () => ({
  useStockDetail: () => ({
    isStockRoute: Boolean(mockStockId),
    stockPreview: mockStockId
      ? { symbol: mockStockId, name: 'Stock' }
      : undefined,
  }),
}));
jest.mock('../../hooks/useMarketDetailBackNavigation', () => ({
  useMarketDetailBackNavigation: () => ({ handleBackPress: mockBackPress }),
}));
jest.mock('../../hooks/useMarketDetailDisplayData', () => ({
  useMarketDetailHeaderDisplayData: () => ({
    networkId: mockNetworkId,
    tokenAddress: mockTokenAddress,
    isNative: mockIsNative,
    isStockToken: Boolean(mockStockId),
    tokenDetail: {
      symbol: 'ETH',
      name: 'Ethereum',
      address: mockTokenAddress,
      networkId: mockNetworkId,
      isNative: mockIsNative,
      logoUrl: mockTokenLogoUrl,
      logoUrls: mockTokenLogoUrls,
    },
  }),
}));
jest.mock('../../hooks/useMarketDetailWatchlistIdentity', () => ({
  useMarketDetailWatchlistIdentity: () => ({
    assetId: mockStockId || mockUseActualStar ? undefined : 'ethereum',
    stockId: mockStockId,
    watchlistContractAddress: mockUseActualStar ? 'native' : undefined,
  }),
}));
jest.mock('../TokenDetailHeader/ShareButton', () => {
  const { ShareButton: ActualShareButton } = jest.requireActual<
    typeof import('../TokenDetailHeader/ShareButton')
  >('../TokenDetailHeader/ShareButton');
  return {
    ShareButton: (props: ComponentProps<typeof ActualShareButton>) => {
      mockShareButton(props);
      return <ActualShareButton {...props} />;
    },
  };
});
jest.mock('../TokenDetailHeader/TokenLaunchpad', () => ({
  TokenLaunchpad: () => null,
}));
jest.mock('./TabPageHeaderContainer', () => {
  const { TabPageHeaderContainer: ActualContainer } = jest.requireActual<
    typeof import('./TabPageHeaderContainer')
  >('./TabPageHeaderContainer');
  return {
    TabPageHeaderContainer: (props: ComponentProps<typeof ActualContainer>) => (
      <div data-testid="compact-header">
        <ActualContainer {...props} />
      </div>
    ),
  };
});

describe('Market detail global navigation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWidth = 900;
    mockHeight = 800;
    mockContainerWidth = undefined;
    mockSafeAreaTop = 62;
    mockIsFoldableIPhone = false;
    mockIsOverlayPage = false;
    mockIsFocused = true;
    mockTokenAddress = undefined;
    mockTokenLogoUrl = undefined;
    mockTokenLogoUrls = undefined;
    mockIsNative = true;
    mockStockId = undefined;
    mockNetworkId = 'evm--1';
    mockUseActualStar = false;
    mockWatchlist = [];
    jest.replaceProperty(platformEnv, 'isWebDappMode', true);
    jest.replaceProperty(platformEnv, 'isWeb', true);
    jest.replaceProperty(platformEnv, 'isNative', false);
    jest.replaceProperty(platformEnv, 'isNativeIOS26Plus', false);
    jest.replaceProperty(platformEnv, 'isNativeIOSPad', false);
  });

  it.each(['in-page', 'native-bar'])(
    'removes and re-adds the stored BTC alias from the iOS 26 %s star',
    async (header) => {
      mockWidth = header === 'in-page' ? 402 : 600;
      mockHeight = header === 'in-page' ? 874 : 400;
      jest.replaceProperty(platformEnv, 'isWeb', false);
      jest.replaceProperty(platformEnv, 'isNative', true);
      jest.replaceProperty(platformEnv, 'isNativeIOS26Plus', true);
      mockUseActualStar = true;
      mockNetworkId = 'btc--0';
      mockTokenAddress = '';
      mockWatchlist = [{ chainId: 'btc--0', contractAddress: 'native' }];
      render(<MarketDetailHeader />);
      fireEvent.click(screen.getByRole('button', { name: 'StarSolid' }));
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: 'StarOutline' }),
        ).toBeTruthy(),
      );
      expect(mockWatchlist).toEqual([]);
      expect(mockRemoveFavorite).toHaveBeenCalledWith('btc--0', 'native', {
        assetId: undefined,
        stockId: undefined,
      });
      fireEvent.click(screen.getByRole('button', { name: 'StarOutline' }));
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'StarSolid' })).toBeTruthy(),
      );
      expect(mockWatchlist).toEqual([
        expect.objectContaining({
          chainId: 'btc--0',
          contractAddress: 'native',
        }),
      ]);
    },
  );

  it.each([768, 900, 1023, 1024])(
    'retains the DappHeader entry at %spx when the sidebar is hidden',
    (width) => {
      mockWidth = width;
      render(<MarketDetailHeader marketTokenCategory="top_coins" />);
      expect(screen.getByTestId('global-header')).toBeTruthy();
      expect(
        mockPageHeader.mock.calls.some(
          ([props]) => props.headerShown === false,
        ),
      ).toBe(false);
      if (width < 1024) {
        expect(screen.getByTestId('compact-header')).toBeTruthy();
        expect(screen.getByTestId('compact-header').textContent).toContain(
          'ETH',
        );
      } else {
        expect(screen.queryByTestId('compact-header')).toBeNull();
      }
    },
  );

  it('keeps stock identity visible in a compact desktop detail', () => {
    jest.replaceProperty(platformEnv, 'isWeb', false);
    jest.replaceProperty(platformEnv, 'isWebDappMode', false);
    mockStockId = 'AAPL';
    render(<MarketDetailHeader />);
    expect(screen.getByTestId('compact-header').textContent).toContain('AAPL');
  });

  it('keeps the compact detail header on phones', () => {
    mockWidth = 767;
    render(<MarketDetailHeader marketTokenCategory="top_coins" />);
    expect(screen.getByTestId('compact-header')).toBeTruthy();
    expect(screen.queryByTestId('global-header')).toBeNull();
    expect(
      mockPageHeader.mock.calls.some(([props]) => props.headerShown === false),
    ).toBe(true);
  });

  it('draws the regular iOS 26 phone header inside the page with two glass capsules', () => {
    mockWidth = 402;
    mockHeight = 874;
    jest.replaceProperty(platformEnv, 'isWeb', false);
    jest.replaceProperty(platformEnv, 'isNative', true);
    jest.replaceProperty(platformEnv, 'isNativeIOS26Plus', true);

    render(<MarketDetailHeader marketTokenCategory="top_coins" />);

    expect(screen.getByTestId('market-detail-in-page-header')).toBeTruthy();
    expect(screen.getAllByTestId('glass-capsule')).toHaveLength(2);
    expect(screen.getByTestId('market-detail-in-page-header').dataset.pt).toBe(
      '62',
    );
    expect(
      screen.getByTestId('market-detail-in-page-header').dataset.width,
    ).toBe('402');
    expect(screen.getByTestId('market-detail-in-page-header').dataset.pb).toBe(
      '10',
    );
    expect(
      screen.getByTestId('market-detail-native-header-title').dataset.width,
    ).toBe('186');
    expect(mockPageHeader).toHaveBeenLastCalledWith({ headerShown: false });
    for (const name of ['global.back', 'StarOutline', 'ShareOutline']) {
      expect(screen.getByRole('button', { name }).dataset.borderWidth).toBe(
        '0',
      );
      expect(screen.getByRole('button', { name }).dataset.hitSlop).toBe('4');
    }
    fireEvent.click(screen.getByRole('button', { name: 'global.back' }));
    fireEvent.click(screen.getByRole('button', { name: 'StarOutline' }));
    fireEvent.click(screen.getByRole('button', { name: 'ShareOutline' }));
    expect(mockBackPress).toHaveBeenCalledTimes(1);
    expect(mockStarPress).toHaveBeenCalledTimes(1);
    expect(mockShareText).toHaveBeenCalledTimes(1);
  });

  it('keeps the portrait header geometry while fullscreen rotates the phone', () => {
    mockWidth = 402;
    mockHeight = 874;
    jest.replaceProperty(platformEnv, 'isWeb', false);
    jest.replaceProperty(platformEnv, 'isNative', true);
    jest.replaceProperty(platformEnv, 'isNativeIOS26Plus', true);
    const view = render(<MarketDetailHeader />);

    mockWidth = 874;
    mockHeight = 402;
    mockSafeAreaTop = 0;
    view.rerender(<MarketDetailHeader />);

    expect(screen.getByTestId('market-detail-in-page-header').dataset.pt).toBe(
      '62',
    );
    expect(
      screen.getByTestId('market-detail-in-page-header').dataset.width,
    ).toBe('402');
    expect(
      screen.getByTestId('market-detail-native-header-title').dataset.width,
    ).toBe('186');
  });

  it('refreshes focused portrait insets but holds them while the page is unfocused', () => {
    mockWidth = 402;
    mockHeight = 874;
    jest.replaceProperty(platformEnv, 'isWeb', false);
    jest.replaceProperty(platformEnv, 'isNative', true);
    jest.replaceProperty(platformEnv, 'isNativeIOS26Plus', true);
    const view = render(<MarketDetailHeader />);

    mockIsFocused = false;
    mockSafeAreaTop = 0;
    view.rerender(<MarketDetailHeader />);
    expect(screen.getByTestId('market-detail-in-page-header').dataset.pt).toBe(
      '62',
    );

    mockIsFocused = true;
    mockSafeAreaTop = 59;
    view.rerender(<MarketDetailHeader />);
    expect(screen.getByTestId('market-detail-in-page-header').dataset.pt).toBe(
      '59',
    );
  });

  it('keeps the native header when the first compact render is landscape', () => {
    mockWidth = 600;
    mockHeight = 400;
    jest.replaceProperty(platformEnv, 'isWeb', false);
    jest.replaceProperty(platformEnv, 'isNative', true);
    jest.replaceProperty(platformEnv, 'isNativeIOS26Plus', true);

    render(<MarketDetailHeader />);

    expect(screen.queryByTestId('market-detail-in-page-header')).toBeNull();
    expect(mockPageHeader).toHaveBeenLastCalledWith(
      expect.objectContaining({ headerShown: true }),
    );
  });

  it.each(['iPad', 'foldable', 'overlay'])(
    'keeps the existing native header on %s',
    (platform) => {
      mockWidth = 402;
      mockHeight = 874;
      jest.replaceProperty(platformEnv, 'isWeb', false);
      jest.replaceProperty(platformEnv, 'isNative', true);
      jest.replaceProperty(platformEnv, 'isNativeIOS26Plus', true);
      jest.replaceProperty(platformEnv, 'isNativeIOSPad', platform === 'iPad');
      mockIsFoldableIPhone = platform === 'foldable';
      mockIsOverlayPage = platform === 'overlay';

      render(<MarketDetailHeader />);

      expect(screen.queryByTestId('market-detail-in-page-header')).toBeNull();
      expect(mockPageHeader).toHaveBeenLastCalledWith(
        expect.objectContaining({ headerShown: true }),
      );
    },
  );

  it('sizes the iOS 26 iPad modal title to the modal, not the window', () => {
    // An iPad landscape window holds a narrower centered modal page.
    mockWidth = 700;
    mockHeight = 1000;
    mockContainerWidth = 540;
    jest.replaceProperty(platformEnv, 'isWeb', false);
    jest.replaceProperty(platformEnv, 'isNative', true);
    jest.replaceProperty(platformEnv, 'isNativeIOS26Plus', true);
    jest.replaceProperty(platformEnv, 'isNativeIOSPad', true);
    mockIsOverlayPage = true;

    render(<MarketDetailHeader />);

    const headerProps = mockPageHeader.mock.calls.at(-1)?.[0] as {
      headerTitle?: () => ReactNode;
    };
    render(<>{headerProps.headerTitle?.()}</>);
    // 540 - margins(40) - back(44) - star and share(100) - gaps(32); the
    // 700pt window would have given 484 and pushed the title under the back.
    expect(
      screen.getByTestId('market-detail-native-header-title').dataset.width,
    ).toBe('324');
  });

  it.each([
    { where: 'an iPad column', context: uprightBesideList, itemCount: 1 },
    { where: 'a page without columns', context: undefined, itemCount: 2 },
  ])('gives the bar $itemCount button item(s) on $where', (testCase) => {
    const { context, itemCount } = testCase;
    mockWidth = 756;
    mockHeight = 1158;
    jest.replaceProperty(platformEnv, 'isWeb', false);
    jest.replaceProperty(platformEnv, 'isNative', true);
    jest.replaceProperty(platformEnv, 'isNativeIOS26Plus', true);
    jest.replaceProperty(platformEnv, 'isNativeIOSPad', true);

    render(
      context ? (
        <MarketTwoColumnContext.Provider value={context}>
          <MarketDetailHeader />
        </MarketTwoColumnContext.Provider>
      ) : (
        <MarketDetailHeader />
      ),
    );

    const headerProps = mockPageHeader.mock.calls.at(-1)?.[0];
    expect(headerProps?.unstable_headerRightItems?.()).toHaveLength(itemCount);
    ['StarOutline', 'ShareOutline'].forEach((icon) =>
      expect(screen.getByRole('button', { name: icon })).toBeTruthy(),
    );
  });

  it.each([
    // 378 - margins(40) - back(44) - full screen, star and share(112) -
    // gaps(12); the 756pt window would have given 528.
    { isListShown: true, titleWidth: '170' },
    // Full screen: 756 - margins(40) - back(44) - buttons(112) - gaps(32).
    { isListShown: false, titleWidth: '528' },
  ])(
    'sizes the iPad title to its column when isListShown=$isListShown',
    ({ isListShown, titleWidth }) => {
      mockWidth = 756;
      mockHeight = 1158;
      jest.replaceProperty(platformEnv, 'isWeb', false);
      jest.replaceProperty(platformEnv, 'isNative', true);
      jest.replaceProperty(platformEnv, 'isNativeIOS26Plus', true);
      jest.replaceProperty(platformEnv, 'isNativeIOSPad', true);

      render(
        <MarketTwoColumnContext.Provider
          value={isListShown ? uprightBesideList : uprightFullscreen}
        >
          <MarketDetailHeader />
        </MarketTwoColumnContext.Provider>,
      );

      const headerProps = mockPageHeader.mock.calls.at(-1)?.[0] as {
        headerTitle?: () => ReactNode;
      };
      render(<>{headerProps.headerTitle?.()}</>);
      expect(
        screen.getByTestId('market-detail-native-header-title').dataset.width,
      ).toBe(titleWidth);
    },
  );

  it.each([
    {
      where: 'beside the list',
      context: uprightBesideList,
      icon: 'xmark',
      label: 'global.close',
    },
    {
      where: 'in full screen',
      context: uprightFullscreen,
      icon: 'xmark',
      label: 'global.close',
    },
    {
      where: 'in one column',
      context: undefined,
      icon: 'chevron.backward',
      label: 'global.back',
    },
  ])('leaves an iPad detail $where by $label', (testCase) => {
    const { context, icon, label } = testCase;
    mockWidth = 756;
    mockHeight = 1158;
    jest.replaceProperty(platformEnv, 'isWeb', false);
    jest.replaceProperty(platformEnv, 'isWebDappMode', false);
    jest.replaceProperty(platformEnv, 'isNative', true);
    jest.replaceProperty(platformEnv, 'isNativeIOSPad', true);
    const header = context ? (
      <MarketTwoColumnContext.Provider value={context}>
        <MarketDetailHeader />
      </MarketTwoColumnContext.Provider>
    ) : (
      <MarketDetailHeader />
    );

    // iPadOS 26 draws the button itself, earlier ones have ours.
    jest.replaceProperty(platformEnv, 'isNativeIOS26Plus', true);
    const view = render(header);
    const [button] =
      mockPageHeader.mock.calls.at(-1)?.[0].unstable_headerLeftItems?.() ?? [];
    expect(button).toMatchObject({
      accessibilityLabel: label,
      icon: { name: icon },
    });
    button.onPress?.();
    expect(mockBackPress).toHaveBeenCalledTimes(1);
    view.unmount();

    jest.replaceProperty(platformEnv, 'isNativeIOS26Plus', false);
    render(header);
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(mockBackPress).toHaveBeenCalledTimes(2);
  });

  it('shares the active contract address even while detail is loading', () => {
    mockWidth = 767;
    mockIsNative = false;
    mockTokenAddress = '0xactive';
    render(<MarketDetailHeader />);
    expect(mockShareButton).toHaveBeenCalledWith(
      expect.objectContaining({ address: '0xactive' }),
    );
  });

  it.each(['ios26', 'native', 'web'])(
    'hides the native preview alias in the %s detail header',
    (platform) => {
      mockWidth = 402;
      mockHeight = 874;
      mockNetworkId = 'btc--0';
      mockTokenAddress = 'native';
      jest.replaceProperty(platformEnv, 'isWeb', platform === 'web');
      jest.replaceProperty(platformEnv, 'isNative', platform !== 'web');
      jest.replaceProperty(
        platformEnv,
        'isNativeIOS26Plus',
        platform === 'ios26',
      );
      const view = render(<MarketDetailHeader />);
      expect(screen.queryByText('native')).toBeNull();

      mockIsNative = false;
      mockNetworkId = 'evm--1';
      mockTokenAddress = '0x1234';
      view.rerender(<MarketDetailHeader />);
      expect(screen.getByText('0x1234')).toBeTruthy();
    },
  );

  it('does not share an incomplete contract identity', () => {
    mockWidth = 767;
    mockIsNative = false;
    render(<MarketDetailHeader />);
    expect(mockShareButton).not.toHaveBeenCalled();
  });

  it.each(['ios26', 'native', 'web'])(
    'shares the stock listing before and after token resolution on %s',
    (platform) => {
      mockWidth = 767;
      mockStockId = 'AAPL';
      mockNetworkId = '';
      mockIsNative = false;
      jest.replaceProperty(platformEnv, 'isWeb', platform === 'web');
      jest.replaceProperty(platformEnv, 'isNative', platform !== 'web');
      jest.replaceProperty(
        platformEnv,
        'isNativeIOS26Plus',
        platform === 'ios26',
      );
      const view = render(<MarketDetailHeader showFavoriteButton={false} />);

      fireEvent.click(screen.getByRole('button', { name: 'ShareOutline' }));
      expect(mockShareText).toHaveBeenLastCalledWith(
        'https://app.onekey.so/market/stock/AAPL',
      );

      mockNetworkId = 'evm--56';
      mockTokenAddress = '0x390a684ef9cade28a7ad0dfa61ab1eb3842618c4';
      view.rerender(<MarketDetailHeader showFavoriteButton={false} />);
      fireEvent.click(screen.getByRole('button', { name: 'ShareOutline' }));
      expect(mockShareText).toHaveBeenLastCalledWith(
        'https://app.onekey.so/market/stock/AAPL',
      );
    },
  );

  it.each([false, true])(
    'preserves token sharing with iOS 26=%s',
    (isIOS26) => {
      mockWidth = 767;
      mockIsNative = false;
      mockTokenAddress = '0xactive';
      jest.replaceProperty(platformEnv, 'isWeb', false);
      jest.replaceProperty(platformEnv, 'isNative', true);
      jest.replaceProperty(platformEnv, 'isNativeIOS26Plus', isIOS26);
      render(<MarketDetailHeader showFavoriteButton={false} />);
      fireEvent.click(screen.getByRole('button', { name: 'ShareOutline' }));
      expect(mockShareText).toHaveBeenCalledWith(
        'https://app.onekey.so/market/token/eth/0xactive',
      );
    },
  );

  it('preserves the compact tablet header outside DApp mode', () => {
    jest.replaceProperty(platformEnv, 'isWebDappMode', false);
    render(<MarketDetailHeader marketTokenCategory="top_coins" />);
    expect(screen.getByTestId('compact-header')).toBeTruthy();
    expect(screen.queryByTestId('global-header')).toBeNull();
  });

  it('merges matching routeTokenPreview logo fallbacks behind stableLogoUrls without leaking other tokens', () => {
    mockWidth = 767;
    mockIsNative = false;
    mockNetworkId = 'evm--4663';
    mockTokenAddress = '0x06e64ed98daf37bf1c552baa77cecbcfe6c90d41';
    mockTokenLogoUrl = 'https://broken.example.com/detail.png';
    mockTokenLogoUrls = ['https://broken.example.com/detail.png'];

    const view = render(
      <MarketDetailHeader
        routeTokenPreview={{
          address: mockTokenAddress,
          networkId: mockNetworkId,
          name: 'butthole',
          symbol: 'butthole',
          decimals: 18,
          tokenImageUri: 'https://working.example.com/list.png',
          selectedAt: 1,
        }}
      />,
    );

    expect(mockToken).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tokenImageUri: 'https://broken.example.com/detail.png',
        tokenImageUris: [
          'https://broken.example.com/detail.png',
          'https://working.example.com/list.png',
        ],
      }),
    );

    view.rerender(
      <MarketDetailHeader
        routeTokenPreview={{
          address: '0xother',
          networkId: mockNetworkId,
          name: 'Other',
          symbol: 'OTHER',
          decimals: 18,
          tokenImageUri: 'https://other.example.com/list.png',
          selectedAt: 2,
        }}
      />,
    );

    expect(mockToken).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tokenImageUri: 'https://broken.example.com/detail.png',
        tokenImageUris: ['https://broken.example.com/detail.png'],
      }),
    );
  });
});
