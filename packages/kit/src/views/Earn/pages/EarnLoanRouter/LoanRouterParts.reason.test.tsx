/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { buildBorrowMarketKey } from '@onekeyhq/shared/src/utils/borrowMarketKey';
import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import {
  LoanPickNetwork,
  LoanRouteList,
  pickUsableLoanItem,
} from './LoanRouterParts';

import type {
  ILoanRoute,
  ILoanRouteBlock,
  ILoanRouteMetrics,
} from './loanRouter.utils';
import type { ILoanRouteItem } from './LoanRouterParts';

let mockDesktopDesign = true;
let mockThemeVariant: 'light' | 'dark' = 'light';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const View = ({
    children,
    testID,
    bg,
    borderColor,
    role,
    'aria-checked': isChecked,
    'aria-disabled': isDisabled,
  }: {
    children?: ReactNode;
    testID?: string;
    bg?: string;
    borderColor?: string;
    role?: string;
    'aria-checked'?: boolean;
    'aria-disabled'?: boolean;
  }) =>
    React.createElement(
      'div',
      {
        role,
        'aria-checked': isChecked,
        'aria-disabled': isDisabled,
        'data-testid': testID,
        'data-bg': bg,
        'data-border': borderColor,
      },
      children,
    );
  return {
    Button: ({
      children,
      testID,
      onPress,
    }: {
      children?: ReactNode;
      testID?: string;
      onPress?: () => void;
    }) =>
      React.createElement(
        'button',
        { type: 'button', 'data-testid': testID, onClick: onPress },
        children,
      ),
    HeightTransition: View,
    Icon: () => null,
    Image: () => null,
    SizableText: View,
    Skeleton: Object.assign(() => null, {
      BodyLg: () => null,
      BodySm: () => null,
      BodyMd: () => null,
    }),
    Spinner: () => null,
    Stack: View,
    XStack: View,
    YStack: View,
    Tooltip: ({
      renderTrigger,
      renderContent,
    }: {
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) =>
      React.createElement(
        'div',
        {
          'data-testid': 'loan-card-tooltip',
          'data-content': renderContent,
        },
        renderTrigger,
      ),
    useMedia: () => ({ gtMd: true, gtLg: true }),
    // The test setup maps the components' subpaths here too
    ANIMATE_ONLY_OPACITY: [],
  };
});
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: jest.requireMock<{
    YStack: typeof import('@onekeyhq/components').YStack;
  }>('@onekeyhq/components').YStack,
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatarBase: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => mockThemeVariant,
}));
jest.mock('../../../Staking/components/ProtocolDisplayShared', () => ({
  ProtocolImage: () => null,
}));
jest.mock('../../components/desktopHome/earnDesktopColorEase', () => ({
  ANIMATE_ONLY_BG_COLOR: [],
}));
jest.mock('../../components/desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({
    aYear: 'a year',
    loadFailed: 'Unable to load',
    loanNoAccount: (network: string) => `No account on ${network}`,
    loanDataUnavailable: 'Data unavailable',
    loanNotLent: () => 'Not available',
  }),
}));
// A row's color at rest: the pointer's are the hook's own to test
jest.mock('../../components/desktopHome/earnDesktopPressable', () => ({
  EarnDesktopSurfaceProvider: ({
    value,
    children,
  }: {
    value: string;
    children?: ReactNode;
  }) => <div data-surface={value}>{children}</div>,
  SurfaceToken: () => null,
  buildKeyboardPressProps: () => ({}),
  usePressableSurface: (
    _isPressable: boolean,
    ownSurfaces: { rest: string },
  ) => ({ surface: ownSurfaces.rest, handlers: undefined }),
}));
jest.mock('../../components/desktopHome/EarnDesktopPickRow', () => ({
  ...jest.requireActual<
    typeof import('../../components/desktopHome/EarnDesktopPickRow')
  >('../../components/desktopHome/EarnDesktopPickRow'),
  EarnPickCheck: ({ isPicked }: { isPicked: boolean }) =>
    isPicked ? <i data-testid="picked-check" /> : null,
  EarnProtocolLogo: ({ networkName }: { networkName?: string }) => (
    <i data-testid="network-on-logo">{networkName}</i>
  ),
}));
jest.mock('../../components/desktopHome/EarnHeaderNetworkMenu', () => ({
  EarnHeaderNetworkMenu: ({ showLabel = true }: { showLabel?: boolean }) => (
    <i data-testid="network-menu">{showLabel ? 'named' : 'unnamed'}</i>
  ),
}));
jest.mock('../../components/desktopHome/EarnHeaderPick', () => ({
  EarnHeaderPickArrow: () => null,
  EarnHeaderPickCell: () => null,
  EarnHeaderPickRow: () => null,
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  isEarnDesktopDesignPlatform: () => true,
  useIsEarnDesktopDesign: () => mockDesktopDesign,
}));
jest.mock('../EarnAssetSelect/earnAssetClassLabel', () => ({
  getEarnAssetClassLabel: () => '',
}));
jest.mock('../EarnAssetSelect/EarnAssetLogos', () => ({
  EarnAssetLogos: () => null,
}));
jest.mock('../EarnAssetSelect/earnAssetSelect.utils', () => ({
  sortAssetSelectTokens: <T,>(tokens: T[]) => tokens,
}));
jest.mock('../EarnAssetSelect/earnAssetSelectNetworkParents', () => ({
  warmSwapNetworkParents: () => undefined,
}));
jest.mock('../EarnRouter/EarnOfferOptionCard', () => ({
  OfferMark: ({ label }: { label: string }) => (
    <i data-testid="network-mark">{label}</i>
  ),
}));
jest.mock('./loanToneColors', () => ({
  useLoanToneColors: () => ({
    text: { success: '', caution: '', critical: '' },
    fill: { success: '', caution: '', critical: '' },
    note: '',
  }),
}));

// Only what a card reads of its market
const route = {
  key: 'aave',
  marketLabel: 'Aave Core',
  market: {
    networkId: 'evm--1',
    provider: 'aave',
    logoURI: '',
    network: { name: 'Ethereum', logoURI: '' },
  },
  collateral: { symbol: 'WETH', logoURI: '', supplyApy: 0.02 },
  borrow: { symbol: 'USDC', logoURI: '', borrowApy: 0.05 },
} as unknown as ILoanRoute;

const renderCard = (block?: ILoanRouteBlock) => {
  const item: ILoanRouteItem = {
    route,
    metrics: { block } as ILoanRouteMetrics,
  };
  return render(
    <LoanRouteList
      items={[item]}
      isLoading={false}
      isSettled
      currency="usd"
      emptyText=""
      onSelect={jest.fn()}
    />,
  );
};

beforeEach(() => {
  mockDesktopDesign = true;
  mockThemeVariant = 'light';
});

it('shows the account reason without hovering and omits the unusable limit', () => {
  renderCard({ kind: 'account' });
  expect(screen.queryByTestId('loan-card-tooltip')).toBeNull();
  expect(screen.getByTestId('earn-loan-route-block-aave').textContent).toBe(
    'No account on Ethereum',
  );
  expect(screen.queryByText(ETranslations.defi_max_ltv)).toBeNull();
  expect(screen.getByText(ETranslations.defi_supply_apy)).toBeTruthy();
  expect(screen.getByText(ETranslations.defi_borrow_apy)).toBeTruthy();
});

it('keeps other desktop market reasons on hover (G5.19)', () => {
  renderCard({ kind: 'dataUnavailable' });
  expect(
    screen.getByTestId('loan-card-tooltip').getAttribute('data-content'),
  ).toBe('Data unavailable');
  expect(screen.getByText(ETranslations.defi_max_ltv)).toBeTruthy();
  expect(screen.queryByTestId('earn-loan-route-block-aave')).toBeNull();
});

it('says why on a line of the card in the phone design (G5.19)', () => {
  mockDesktopDesign = false;
  renderCard({ kind: 'account' });
  expect(screen.queryByTestId('loan-card-tooltip')).toBeNull();
  expect(screen.getByTestId('earn-loan-route-block-aave').textContent).toBe(
    'No account on Ethereum',
  );
});

it('gives a market that can take the loan no reason anywhere', () => {
  renderCard();
  expect(screen.queryByTestId('loan-card-tooltip')).toBeNull();
  expect(screen.queryByTestId('earn-loan-route-block-aave')).toBeNull();
});

// Named where it is pointed at on the desktop, as in every list there
it('puts the network on the logo on the desktop, after the name on the phone', () => {
  const view = renderCard();
  expect(screen.getByTestId('network-on-logo').textContent).toBe('Ethereum');
  expect(screen.queryByTestId('network-mark')).toBeNull();
  view.unmount();
  mockDesktopDesign = false;
  renderCard();
  expect(screen.queryByTestId('network-on-logo')).toBeNull();
  expect(screen.getByTestId('network-mark').textContent).toBe('Ethereum');
});

// The desktop lists the markets as flat rows, as the token list: the picked
// one has a fill and a check, and the others nothing, so none of them reads
// as switched off (OK-68932). The phone keeps cards: white inside the app's
// active line in the light theme, a step up in the dark one
describe('the picked market', () => {
  const spark = { ...route, key: 'spark' } as ILoanRoute;
  const renderPicked = ({
    isSettled = true,
    block,
  }: { isSettled?: boolean; block?: ILoanRouteBlock } = {}) =>
    render(
      <LoanRouteList
        items={[
          { route, metrics: { block } as ILoanRouteMetrics },
          { route: spark, metrics: {} as ILoanRouteMetrics },
        ]}
        selectedKey="aave"
        isLoading={false}
        isSettled={isSettled}
        currency="usd"
        emptyText=""
        onSelect={jest.fn()}
      />,
    );
  const lookOf = (key: string) => {
    const card = screen.getByTestId(`earn-loan-route-${key}`);
    return {
      bg: card.getAttribute('data-bg'),
      border: card.getAttribute('data-border'),
    };
  };
  const hasCheck = (key: string) =>
    Boolean(
      within(screen.getByTestId(`earn-loan-route-${key}`)).queryByTestId(
        'picked-check',
      ),
    );

  describe('as a row on the desktop', () => {
    const PICKED = { bg: '$bgActive', border: null };
    const FLAT = { bg: null, border: null };

    it('has a fill and a check, the others neither', () => {
      renderPicked();
      expect(lookOf('aave')).toEqual(PICKED);
      expect(hasCheck('aave')).toBe(true);
      expect(lookOf('spark')).toEqual(FLAT);
      expect(hasCheck('spark')).toBe(false);
    });

    it('waits for the figures, and stays flat where the market lends nothing', () => {
      const view = renderPicked({ isSettled: false });
      expect(lookOf('aave')).toEqual(FLAT);
      expect(hasCheck('aave')).toBe(false);
      view.unmount();
      renderPicked({ block: { kind: 'borrowable' } });
      expect(lookOf('aave')).toEqual(FLAT);
      expect(hasCheck('aave')).toBe(false);
    });

    it('stays picked while it needs a different account', () => {
      renderPicked({ block: { kind: 'account' } });
      expect(lookOf('aave')).toEqual(PICKED);
      expect(hasCheck('aave')).toBe(true);
    });

    // Read out as it looks, and the window's list opens on the one checked
    it.each([
      { text: 'can take the loan', checked: 'true', disabled: null },
      {
        text: 'needs a different account',
        block: { kind: 'account' },
        checked: 'true',
        disabled: 'true',
      },
      {
        text: 'lends nothing',
        block: { kind: 'borrowable' },
        checked: 'false',
        disabled: 'true',
      },
    ] as const)(
      'is a choice that says it has its check where it $text',
      ({ checked, disabled, ...rest }) => {
        renderPicked({ block: 'block' in rest ? rest.block : undefined });
        const row = screen.getByTestId('earn-loan-route-aave');
        expect(row.getAttribute('role')).toBe('radio');
        expect(row.getAttribute('aria-checked')).toBe(checked);
        expect(row.getAttribute('aria-disabled')).toBe(disabled);
      },
    );
  });

  describe('as a card on the phone', () => {
    const UNLIT = { bg: '$bgSubdued', border: '$transparent' };
    beforeEach(() => {
      mockDesktopDesign = false;
    });

    it.each([
      { theme: 'light', fill: '$bg' },
      { theme: 'dark', fill: '$bgActive' },
    ] as const)(
      'fills it $fill inside the active line in the $theme theme',
      ({ theme, fill }) => {
        mockThemeVariant = theme;
        renderPicked();
        expect(lookOf('aave')).toEqual({ bg: fill, border: '$borderActive' });
        expect(lookOf('spark')).toEqual(UNLIT);
      },
    );

    it.each(['light', 'dark'] as const)(
      'leaves it unlit while the figures load, or where the market lends nothing (%s)',
      (theme) => {
        mockThemeVariant = theme;
        const view = renderPicked({ isSettled: false });
        expect(lookOf('aave')).toEqual(UNLIT);
        view.unmount();
        renderPicked({ block: { kind: 'borrowable' } });
        expect(lookOf('aave')).toEqual(UNLIT);
      },
    );

    it('keeps the chosen market selected while it needs a different account', () => {
      renderPicked({ block: { kind: 'account' } });
      expect(lookOf('aave')).toEqual({
        bg: '$bgActive',
        border: '$borderActive',
      });
      expect(lookOf('spark')).toEqual(UNLIT);
    });
  });
});

const failedMarket = {
  networkId: 'evm--10',
  provider: 'aave',
  name: 'Aave Optimism Market',
  marketAddress: '0xmarket',
  logoURI: '',
  network: { networkId: 'evm--10', name: 'Optimism', logoURI: '' },
} as IBorrowMarketItem;
const failedCardTestID = `earn-loan-route-failed-${buildBorrowMarketKey(
  failedMarket,
)}`;

it('keeps a named card with its Retry for a market that failed, after the pickable ones (GLOBAL-08)', async () => {
  const onRetryFailed = jest.fn(async () => undefined);
  render(
    <LoanRouteList
      items={[{ route, metrics: {} as ILoanRouteMetrics }]}
      isLoading={false}
      isSettled
      currency="usd"
      emptyText="No market"
      onSelect={jest.fn()}
      failedMarkets={[failedMarket]}
      onRetryFailed={onRetryFailed}
    />,
  );
  const card = screen.getByTestId(failedCardTestID);
  expect(card.textContent).toContain('Aave Optimism');
  expect(card.textContent).toContain('Unable to load');
  // It can't be picked, so it stands outside the cards' radio group
  expect(screen.getByTestId('earn-loan-routes').contains(card)).toBe(false);
  await act(async () => {
    fireEvent.click(screen.getByTestId('earn-loan-router-reserves-retry'));
  });
  expect(onRetryFailed).toHaveBeenCalledTimes(1);
});

// The ring around its network takes the color of the row, a flat one
it('draws the logo of a market that failed on the window, as a row at rest', () => {
  render(
    <LoanRouteList
      items={[]}
      isLoading={false}
      isSettled
      currency="usd"
      emptyText="No market"
      onSelect={jest.fn()}
      failedMarkets={[failedMarket]}
      onRetryFailed={jest.fn(async () => undefined)}
    />,
  );
  expect(
    screen
      .getByTestId('network-on-logo')
      .closest('[data-surface]')
      ?.getAttribute('data-surface'),
  ).toBe('$bgApp');
});

it('shows the failed cards in place of "no market" when no market loaded the pair', () => {
  render(
    <LoanRouteList
      items={[]}
      isLoading={false}
      isSettled
      currency="usd"
      emptyText="No market"
      onSelect={jest.fn()}
      failedMarkets={[failedMarket]}
      onRetryFailed={jest.fn(async () => undefined)}
    />,
  );
  expect(screen.getByTestId(failedCardTestID)).toBeTruthy();
  expect(screen.queryByTestId('earn-loan-routes-empty')).toBeNull();
  expect(screen.queryByText('No market')).toBeNull();
});

// Unnamed in the desktop window's header, as in the deposit window (OK-70467);
// alone over the cards of the phone's Markets page, it says what it is
it.each([
  { isDesktop: true, text: 'unnamed' },
  { isDesktop: false, text: 'named' },
])(
  'leaves the network field $text (desktop=$isDesktop)',
  ({ isDesktop, text }) => {
    mockDesktopDesign = isDesktop;
    render(<LoanPickNetwork networks={[]} onSelect={jest.fn()} />);
    expect(screen.getByTestId('network-menu').textContent).toBe(text);
  },
);

describe('the route checked before any pick', () => {
  const at = (
    key: string,
    marketAddress: string,
    block?: ILoanRouteBlock,
  ): ILoanRouteItem => ({
    route: {
      ...route,
      key,
      market: { ...route.market, marketAddress },
    } as ILoanRoute,
    metrics: { block } as ILoanRouteMetrics,
  });
  const keyOf = (item: ILoanRouteItem) =>
    buildBorrowMarketKey(item.route.market);
  const stopsPlan = (block?: ILoanRouteBlock) => Boolean(block);

  it('starts on the market a reserve page named, else the best one (P293)', () => {
    const best = at('best', '0xa');
    const named = at('named', '0xb');
    const options = { paysDirectly: () => false, stopsPlan };
    expect(pickUsableLoanItem([best, named], options)).toBe(best);
    expect(
      pickUsableLoanItem([best, named], {
        ...options,
        marketKey: keyOf(named),
      }),
    ).toBe(named);
  });

  it("prefers that market's route Pay with pays directly", () => {
    const first = at('first', '0xb');
    const direct = at('direct', '0xb');
    expect(
      pickUsableLoanItem([first, direct], {
        paysDirectly: (item) => item.route.key === 'direct',
        stopsPlan,
        marketKey: keyOf(first),
      }),
    ).toBe(direct);
  });

  it('leaves a named market that cannot take the plan to the best one', () => {
    const closed = at('closed', '0xc', { kind: 'account' });
    expect(
      pickUsableLoanItem([at('best', '0xa'), closed], {
        paysDirectly: () => false,
        stopsPlan,
        marketKey: keyOf(closed),
      }),
    ).toBeUndefined();
  });
});
