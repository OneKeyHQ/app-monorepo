/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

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
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: jest.requireMock<{
    Stack: typeof import('@onekeyhq/components').Stack;
  }>('@onekeyhq/components').Stack,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: false,
    isWeb: true,
    isDesktop: false,
    isExtension: false,
  },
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
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => <span data-testid="token-logo" />,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector',
  () => ({}),
);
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
jest.mock('../../pages/EarnRouter/useWarmOffersDeposit', () => ({}));
jest.mock('../AprText', () => ({ AprText: () => null }));
jest.mock('../NetworkFilterControl', () => ({
  NetworkFilterControl: () => null,
}));
jest.mock('../EarnListEmptyState', () => ({
  EarnListEmptyState: ({
    isFiltered,
    ghost,
  }: {
    isFiltered?: boolean;
    ghost?: ReactNode;
  }) => (
    <div
      data-testid="earn-list-empty"
      data-filtered={String(Boolean(isFiltered))}
      data-ghost={ghost ? 'yes' : 'no'}
    />
  ),
}));
jest.mock('./EarnAccountMarketsError', () => ({
  EarnAccountMarketsError: ({
    testID,
    title,
    ghost,
    onRetry,
  }: {
    testID?: string;
    title?: string;
    ghost?: ReactNode;
    onRetry: () => Promise<void>;
  }) => (
    <button
      type="button"
      data-testid={testID}
      data-ghost={ghost ? 'yes' : 'no'}
      onClick={() => {
        void onRetry();
      }}
    >
      {title}
    </button>
  ),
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
jest.mock('./useTokenOfferProtocols', () => ({}));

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
const deposits = { ...props.deposits, byToken: new Map([['usdc', 10]]) };
const getRows = () => screen.getAllByTestId(/^earn-desktop-row-earn:/);

const animated: HTMLElement[] = [];
const originalAnimate = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'animate',
);

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    value(this: HTMLElement) {
      animated.push(this);
    },
  });
});
beforeEach(() => {
  animated.length = 0;
});
afterAll(() => {
  if (originalAnimate)
    Object.defineProperty(HTMLElement.prototype, 'animate', originalAnimate);
  else Reflect.deleteProperty(HTMLElement.prototype, 'animate');
});

it.each(['web', 'desktop', 'extension', 'native', 'no observer', 'no element'])(
  'keeps token text searchable and gates logos by DOM support on %s',
  (target) => {
    const previous = { ...platformEnv };
    const element = Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement');
    const original = Object.getOwnPropertyDescriptor(
      globalThis,
      'IntersectionObserver',
    );
    const callbacks: ((entries: { isIntersecting: boolean }[]) => void)[] = [];
    const disconnect = jest.fn();
    const observer = jest.fn((callback: (typeof callbacks)[number]) => {
      callbacks.push(callback);
      return { observe: jest.fn(), disconnect };
    });
    try {
      Object.assign(platformEnv, {
        isWeb:
          target === 'web' ||
          target === 'no observer' ||
          target === 'no element',
        isDesktop: target === 'desktop',
        isExtension: target === 'extension',
        isNative: target === 'native',
      });
      Object.defineProperty(globalThis, 'IntersectionObserver', {
        configurable: true,
        value: target === 'no observer' ? undefined : observer,
      });
      if (target === 'no element')
        Reflect.deleteProperty(globalThis, 'HTMLElement');
      const view = render(<EarnDesktopEarnTab {...props} />);
      expect(getRows()).toHaveLength(2);
      expect(getRows()[0].textContent).toContain('ETH');
      if (
        target === 'native' ||
        target === 'no observer' ||
        target === 'no element'
      ) {
        expect(screen.getAllByTestId('token-logo')).toHaveLength(2);
        expect(observer).not.toHaveBeenCalled();
        return;
      }
      expect(screen.queryByTestId('token-logo')).toBeNull();
      act(() => callbacks[0]([{ isIntersecting: false }]));
      expect(screen.queryByTestId('token-logo')).toBeNull();
      act(() => callbacks[0]([{ isIntersecting: true }]));
      expect(screen.getAllByTestId('token-logo')).toHaveLength(1);
      expect(disconnect).toHaveBeenCalledTimes(1);
      view.unmount();
      expect(disconnect).toHaveBeenCalledTimes(2);
    } finally {
      Object.assign(platformEnv, previous);
      if (element) Object.defineProperty(globalThis, 'HTMLElement', element);
      if (original)
        Object.defineProperty(globalThis, 'IntersectionObserver', original);
      else Reflect.deleteProperty(globalThis, 'IntersectionObserver');
    }
  },
);

it('keeps the catalog order until account ranking is ready', () => {
  const view = render(
    <EarnDesktopEarnTab {...props} accountRankReady={false} />,
  );
  const [eth, usdc] = getRows();
  view.rerender(
    <EarnDesktopEarnTab
      {...props}
      deposits={deposits}
      accountRankReady={false}
    />,
  );
  const rows = getRows();
  expect(rows).toHaveLength(2);
  expect(rows[0]).toBe(eth);
  expect(rows[1]).toBe(usdc);
});

it('switches asset categories without fading the entire list', () => {
  const view = render(<EarnDesktopEarnTab {...props} />);
  const [eth, usdc] = getRows();
  view.rerender(
    <EarnDesktopEarnTab
      {...props}
      categoryRequest={{ category: 'stable', at: 1 }}
    />,
  );
  expect(eth.closest('[hidden]')).toBeTruthy();
  expect(usdc.closest('[hidden]')).toBeNull();
  view.rerender(
    <EarnDesktopEarnTab
      {...props}
      categoryRequest={{ category: 'all', at: 2 }}
    />,
  );
  expect(eth.closest('[hidden]')).toBeNull();
  expect(animated).toHaveLength(0);
});

it('keeps painted rows through a background ranking change and fades a user search', () => {
  const view = render(<EarnDesktopEarnTab {...props} />);
  const [eth, usdc] = getRows();
  expect(eth.dataset.testid).toBe('earn-desktop-row-earn:ETH');
  expect(usdc.dataset.testid).toBe('earn-desktop-row-earn:USDC');
  view.rerender(<EarnDesktopEarnTab {...props} deposits={deposits} />);
  const ranked = getRows();
  expect(ranked).toHaveLength(2);
  expect(ranked[0]).toBe(usdc);
  expect(ranked[1]).toBe(eth);
  expect(animated).toHaveLength(0);
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'USDC' },
  });
  expect(eth.closest('[hidden]')).toBeTruthy();
  expect(usdc.closest('[hidden]')).toBeNull();
  expect(animated).toHaveLength(1);
  expect(animated[0].contains(usdc)).toBe(true);
});

it('pins its header, with no label over the tokens (D100)', () => {
  render(<EarnDesktopEarnTab {...props} />);
  const header = screen.getByTestId('earn-desktop-earn-header');
  // Sticks to the top of the page once scrolled past (HOME-21)
  expect(header.dataset.position).toBe('sticky');
  // The token column has no label: the symbols name themselves (HOME-17)
  expect(header.textContent).toContain('global.network');
  expect(header.textContent).not.toContain('global.asset');
});

it('keeps the header over an empty list, the empty state where the rows go', () => {
  render(
    <EarnDesktopEarnTab {...props} trendingAssets={[]} fixedRateAssets={[]} />,
  );
  expect(screen.getByTestId('earn-desktop-earn-header')).toBeTruthy();
  const empty = screen.getByTestId('earn-list-empty');
  expect(empty.dataset.ghost).toBe('yes');
  expect(empty.dataset.filtered).toBe('false');
});

it('says a token list that could not be read under its header, with Retry', () => {
  const onRetryCatalog = jest.fn(async () => undefined);
  render(
    <EarnDesktopEarnTab
      {...props}
      trendingAssets={[]}
      fixedRateAssets={[]}
      catalogStates={{
        all: 'unavailable',
        trending: 'unavailable',
        fixedIncome: 'unavailable',
      }}
      onRetryCatalog={onRetryCatalog}
    />,
  );
  expect(screen.getByTestId('earn-desktop-earn-header')).toBeTruthy();
  const retry = screen.getByTestId('earn-tokens-retry');
  expect(retry.dataset.ghost).toBe('yes');
  expect(retry.textContent).toBe(ETranslations.referral_perks_load_failed__msg);
  // An error is no empty list
  expect(screen.queryByTestId('earn-list-empty')).toBeNull();
  fireEvent.click(retry);
  expect(onRetryCatalog).toHaveBeenCalledTimes(1);
});

// QA 069: rows with a balance beside rows without one read as a list half
// loaded; a wallet with none on a network, as a column that never came
it('says none of a token as a quiet 0 once the balances are read, and nothing before', () => {
  const { rerender } = render(
    <EarnDesktopEarnTab {...props} showWalletColumn isWalletKnown={false} />,
  );
  expect(screen.queryAllByTestId('earn-desktop-wallet-none')).toHaveLength(0);
  rerender(<EarnDesktopEarnTab {...props} showWalletColumn isWalletKnown />);
  expect(
    screen
      .getAllByTestId('earn-desktop-wallet-none')
      .map((node) => node.textContent),
  ).toEqual(['0', '0']);
  // A token the wallet holds shows its balance, not the 0
  rerender(
    <EarnDesktopEarnTab
      {...props}
      showWalletColumn
      isWalletKnown
      walletHoldings={
        new Map([
          ['usdc', { amount: '12', fiatValueUsd: '12' }],
        ]) as typeof props.walletHoldings
      }
    />,
  );
  expect(screen.getAllByTestId('earn-desktop-wallet-none')).toHaveLength(1);
});
