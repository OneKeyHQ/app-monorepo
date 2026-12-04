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
  }: {
    children?: ReactNode;
    ref?: ComponentProps<'div'>['ref'];
    testID?: string;
    display?: string;
  }) => (
    <div ref={ref} data-testid={testID} hidden={display === 'none'}>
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
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  Currency: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar/NetworkAvatar', () => ({
  NetworkAvatarGroup: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/components/NumberSizeableTextWrapper',
  () => () => null,
);
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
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
jest.mock('../EarnListEmptyState', () => ({}));
jest.mock('./EarnAccountMarketsError', () => ({}));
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
  deposits: {
    byToken: new Map(),
    byPosition: new Map(),
    byProtocolToken: new Map(),
  },
  lendingOffers: new Map(),
  walletHoldings: new Map(),
  accountRankReady: true,
  showWalletColumn: false,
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
