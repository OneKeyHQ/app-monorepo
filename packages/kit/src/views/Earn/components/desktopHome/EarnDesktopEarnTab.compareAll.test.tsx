/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { EarnDesktopEarnTab } from './EarnDesktopEarnTab';

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    ref,
    testID,
    display,
    position,
  }: {
    children?: ReactNode;
    ref?: ComponentProps<'div'>['ref'];
    testID?: string;
    display?: string;
    position?: string;
  }) => (
    <div
      ref={ref}
      data-testid={testID}
      data-position={position}
      hidden={display === 'none'}
    >
      {children}
    </div>
  );
  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    View: Box,
    SizableText: Box,
    Icon: () => null,
    SearchBar: ({
      value,
      onChangeText,
    }: {
      value: string;
      onChangeText: (value: string) => void;
    }) => (
      <input
        value={value}
        onChange={(event) => onChangeText(event.target.value)}
      />
    ),
    useMedia: () => ({ gtMd: true }),
  };
});
// A row that opens on a press and says whether it is open
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({
    children,
    testID,
    onPress,
    'aria-expanded': expanded,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
    'aria-expanded'?: boolean;
  }) => (
    <div
      role="button"
      tabIndex={0}
      data-testid={testID}
      aria-expanded={expanded}
      onClick={onPress}
      onKeyDown={onPress}
    >
      {children}
    </div>
  ),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  isEarnDesktopDesignPlatform: () => true,
  useIsEarnDesktopDesign: () => true,
  useIsEarnWindowColumns: () => true,
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  Currency: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar/NetworkAvatar', () => ({
  NetworkAvatarGroup: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/components/NumberSizeableTextWrapper',
  () =>
    ({ children, testID }: { children?: ReactNode; testID?: string }) =>
      testID ? <span data-testid={testID}>{children}</span> : null,
);
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: {} }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
jest.mock('../../../Staking/components/ProtocolDetails/EarnText', () => ({
  EarnText: () => null,
}));
jest.mock('../../earnUtils', () => ({}));
jest.mock('../../hooks/useEarnAllProtocols', () => ({
  useEarnAllProtocols: () => ({ providers: [], isSettled: true }),
}));
jest.mock('../../pages/EarnRouter/useWarmOffersDeposit', () => ({
  useWarmOffersDeposit: () => () => undefined,
}));
jest.mock('../AprText', () => ({ AprText: () => null }));
jest.mock('../NetworkFilterControl', () => ({
  NetworkFilterControl: () => null,
}));
jest.mock('../EarnListEmptyState', () => ({
  EarnListEmptyState: () => null,
}));
jest.mock('./EarnAccountMarketsError', () => ({
  EarnAccountMarketsError: () => null,
}));
jest.mock('./EarnDesktopPillScroller', () => ({
  EarnDesktopPillScroller: jest.requireMock<{
    Stack: typeof import('@onekeyhq/components').Stack;
  }>('@onekeyhq/components').Stack,
}));
jest.mock('./EarnDesktopSortLabel', () => ({
  EarnDesktopSortLabel: () => null,
}));
jest.mock('./earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => undefined,
}));
jest.mock('./earnDesktopWarm', () => ({}));
jest.mock('./useEarnDesktopSurfaces', () => ({
  useEarnDesktopSurfaces: () => ({}),
}));
jest.mock('./useDesktopCatalog', () => ({
  useDesktopCatalog: () => ({ rows: [], isLoading: false, failed: false }),
}));
jest.mock('./useEarnPageAvailableAssets', () => ({
  useEarnStableAssetList: () => ({
    stableSymbols: new Set(['USDC']),
    isStableListIn: true,
  }),
}));
// An open row's offers, read and empty
jest.mock('./useTokenOfferProtocols', () => ({
  useTokenOfferProtocols: () => ({
    protocols: [],
    isLoading: false,
    hasError: false,
    run: async () => undefined,
  }),
}));

const props: ComponentProps<typeof EarnDesktopEarnTab> = {
  trendingAssets: ['ETH', 'USDC'].map((symbol) => ({
    symbol,
    name: symbol,
    logoURI: '',
    apr: '1',
    aprWithoutFee: '1',
    tags: [],
    rewardUnit: '',
    protocols: [],
  })),
  fixedRateAssets: [],
  catalogStates: { all: 'ready', trending: 'ready', fixedIncome: 'ready' },
  onRetryCatalog: jest.fn(async () => undefined),
  isRetryingCatalog: false,
  deposits: {
    byToken: new Map(),
    byPosition: new Map(),
    byProtocolToken: new Map(),
  },
  lendingOffers: new Map(),
  walletHoldings: new Map(),
  accountRankReady: true,
  showWalletColumn: false,
  isWalletKnown: false,
};
const getRows = () => screen.getAllByTestId(/^earn-desktop-row-earn:/);
const isOpen = (row: HTMLElement) =>
  row.getAttribute('aria-expanded') === 'true';

// Where the page has the rows: on screen, or scrolled above it
const placeRows = (top: number) =>
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    top,
    bottom: top + 56,
    height: 56,
    left: 0,
    right: 800,
    width: 800,
    x: 0,
    y: top,
    toJSON: () => ({}),
  });

beforeAll(() => {
  // The list's fade-in, which jsdom has no Web Animations for
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    value: () => undefined,
  });
});
afterEach(() => {
  jest.restoreAllMocks();
});

// OK-69081: Compare all, pressed in the window an open row's offer opened,
// came back to the list with that row folded, the list jumping as it folded
describe('Compare all back on the list', () => {
  it('keeps the row it came from open where it is, in the kind asked for', () => {
    placeRows(300);
    const onShowList = jest.fn();
    const view = render(
      <EarnDesktopEarnTab {...props} onShowList={onShowList} />,
    );
    const [eth, usdc] = getRows();
    fireEvent.click(usdc);
    expect(isOpen(usdc)).toBe(true);

    view.rerender(
      <EarnDesktopEarnTab
        {...props}
        onShowList={onShowList}
        categoryRequest={{ category: 'stable', at: 1, keepsPlace: true }}
      />,
    );
    expect(isOpen(usdc)).toBe(true);
    expect(eth.closest('[hidden]')).toBeTruthy();
    expect(usdc.closest('[hidden]')).toBeNull();
    expect(onShowList).not.toHaveBeenCalled();
  });

  it('shows the list when the open row is of another kind', () => {
    placeRows(300);
    const onShowList = jest.fn();
    const view = render(
      <EarnDesktopEarnTab {...props} onShowList={onShowList} />,
    );
    const [eth] = getRows();
    fireEvent.click(eth);
    view.rerender(
      <EarnDesktopEarnTab
        {...props}
        onShowList={onShowList}
        categoryRequest={{ category: 'stable', at: 1, keepsPlace: true }}
      />,
    );
    expect(isOpen(eth)).toBe(false);
    expect(onShowList).toHaveBeenCalledTimes(1);
  });

  it('shows the list when the open row was scrolled out of view', () => {
    placeRows(-400);
    const onShowList = jest.fn();
    const view = render(
      <EarnDesktopEarnTab {...props} onShowList={onShowList} />,
    );
    const [, usdc] = getRows();
    fireEvent.click(usdc);
    view.rerender(
      <EarnDesktopEarnTab
        {...props}
        onShowList={onShowList}
        categoryRequest={{ category: 'stable', at: 1, keepsPlace: true }}
      />,
    );
    expect(isOpen(usdc)).toBe(false);
    expect(onShowList).toHaveBeenCalledTimes(1);
  });

  it("leaves a card title's request as it was: the open row folds, the home scrolls", () => {
    placeRows(300);
    const onShowList = jest.fn();
    const view = render(
      <EarnDesktopEarnTab {...props} onShowList={onShowList} />,
    );
    const [, usdc] = getRows();
    fireEvent.click(usdc);
    view.rerender(
      <EarnDesktopEarnTab
        {...props}
        onShowList={onShowList}
        categoryRequest={{ category: 'stable', at: 1 }}
      />,
    );
    expect(isOpen(usdc)).toBe(false);
    expect(onShowList).not.toHaveBeenCalled();
  });
});
