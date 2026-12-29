/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { render, renderHook, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { projectCatalog } from '../../components/desktopHome/desktopCatalog';

import {
  OfferBadges,
  OfferMarks,
  getOfferMarkItems,
  getOfferName,
  getOfferSubtitle,
  getOfferTarget,
  getOfferTvl,
  getOfferWaitLabel,
  hasOfferBadges,
  hasOfferMarks,
  readOfferWithdrawal,
  useEarnRouterOffers,
} from './EarnRouterOffer';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';
import type { IntlShape } from 'react-intl';

const mockReadProtocols = jest.fn<Promise<unknown[]>, [unknown]>();
const mockReadMarkets = jest.fn();
const mockCatalogRows: ReturnType<typeof projectCatalog>[] = [];
let mockLoad: (() => Promise<unknown>) | undefined;

const mockFormatMessage = (
  { id }: { id: string },
  values?: { number?: number },
) => (values?.number === undefined ? id : `${id}:${values.number}`);

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: mockFormatMessage }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    'aria-label': label,
  }: {
    children?: ReactNode;
    testID?: string;
    'aria-label'?: string;
  }) => (
    <div data-testid={testID} aria-label={label}>
      {children}
    </div>
  );
  const Badge = Object.assign(
    ({ children }: { children?: ReactNode }) => (
      <span data-testid="earn-offer-badge">{children}</span>
    ),
    { Text: ({ children }: { children?: ReactNode }) => <>{children}</> },
  );
  return {
    Badge,
    useIsWebHorizontalLayout: () => true,
    Icon: ({ name, size }: { name: string; size: string }) => (
      <i data-icon={name} data-size={size} />
    ),
    Image: () => null,
    SizableText: Box,
    Stack: Box,
    Tooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) => (
      <>{renderTrigger}</>
    ),
    XStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getProtocolList: (params: unknown) => mockReadProtocols(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (load: () => Promise<unknown>) => {
    mockLoad = load;
    return { result: undefined };
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: {} }),
}));
jest.mock('../../../Staking/components/ProtocolDisplayShared', () => ({
  formatTvl: () => '',
}));
jest.mock('../../../Staking/components/UniversalStake', () => ({
  getProtocolAprDisplay: () => undefined,
}));
jest.mock('../../components/desktopHome/earnDesktopHome.utils', () => ({
  collectLendingOffers: () => [],
  collectNetworkOffers: () => [],
}));
jest.mock('../../components/desktopHome/useEarnDesktopHomeData', () => ({
  useEarnDesktopMarkets: (options: unknown) => {
    mockReadMarkets(options);
    return {};
  },
}));
jest.mock('../../components/desktopHome/useDesktopCatalog', () => ({
  useDesktopCatalog: ({ enabled }: { enabled: boolean }) => ({
    rows: enabled ? mockCatalogRows : [],
    isLoading: false,
    failed: false,
  }),
}));
jest.mock('../../components/EarnAprSuffixText', () => ({
  EarnAprSuffixText: () => null,
}));
jest.mock('./earnFirstFrameCache', () => ({
  buildOffersFirstFrameKey: () => '',
  keepFirstFrame: jest.fn(),
  readFirstFrame: () => undefined,
}));

const intl = { formatMessage: mockFormatMessage } as IntlShape;
intl.formatNumber = (value) => String(value);
const DAY = 24 * 60 * 60;

const protocolOffer = (
  // Any withdrawal, the ones the list may not state included
  provider: Omit<Partial<IStakeProtocolListItem['provider']>, 'withdrawal'> & {
    withdrawal?: unknown;
  },
  isFixedRate = false,
) =>
  ({
    kind: 'protocol',
    key: 'offer',
    apr: 4,
    isFixedRate,
    item: { provider },
  }) as IEarnDesktopHoldOffer;

const initialNative = platformEnv.isNative;
const initialDesktop = platformEnv.isDesktop;
afterEach(() => {
  platformEnv.isNative = initialNative;
  platformEnv.isDesktop = initialDesktop;
});

describe('the wait to withdraw (G5.25)', () => {
  it('reads only a withdrawal the list states', () => {
    expect(readOfferWithdrawal(protocolOffer({}))).toBeUndefined();
    expect(
      readOfferWithdrawal(protocolOffer({ withdrawal: { kind: 'later' } })),
    ).toBeUndefined();
    expect(
      readOfferWithdrawal(protocolOffer({ withdrawal: 'queue' })),
    ).toBeUndefined();
    expect(
      readOfferWithdrawal(
        protocolOffer({ withdrawal: { kind: 'queue', waitSeconds: 3 * DAY } }),
      ),
    ).toEqual({ kind: 'queue', waitSeconds: 3 * DAY });
    expect(
      readOfferWithdrawal(
        protocolOffer({ withdrawal: { kind: 'unbonding', waitSeconds: -1 } }),
      ),
    ).toEqual({ kind: 'unbonding', waitSeconds: undefined });
  });

  it('labels a wait by its days, and nothing else', () => {
    expect(getOfferWaitLabel(undefined, intl)).toBeUndefined();
    expect(
      getOfferWaitLabel({ kind: 'instant', waitSeconds: DAY }, intl),
    ).toBeUndefined();
    expect(getOfferWaitLabel({ kind: 'queue' }, intl)).toBeUndefined();
    expect(
      getOfferWaitLabel({ kind: 'queue', waitSeconds: 3 * DAY }, intl),
    ).toBe('earn.up_to_number_days:3');
    expect(
      getOfferWaitLabel({ kind: 'unbonding', waitSeconds: 1.5 * DAY }, intl),
    ).toBe('earn.number_days:2');
  });
});

// The offer card keeps the small mark inside its circle. Only the list
// and home use the 16 px standalone icon (OK-69911, OK-69662).
function expectCardBonus() {
  const mark = screen.getByTestId('earn-offer-mark-bonus');
  expect(
    mark.querySelector('[data-icon="Ai2StarSolid"]')?.getAttribute('data-size'),
  ).toBe('$3.5');
}

describe("an offer row's marks (EARN-23, GLOBAL-10)", () => {
  const tagged = protocolOffer(
    {
      badges: [
        { tagKey: 'earn_bonus', badgeType: 'success', tag: 'Bonus' },
        { tagKey: 'hot', badgeType: 'info', tag: 'Hot' },
      ],
      withdrawal: { kind: 'queue', waitSeconds: 7 * DAY },
    },
    true,
  );

  it('draws marks on the desktop design, a star for the bonus tag alone', () => {
    platformEnv.isNative = false;
    render(<OfferBadges offer={tagged} />);
    expect(screen.getByTestId('earn-offer-marks')).toBeTruthy();
    expect(
      screen.getByTestId('earn-offer-mark-fixed').getAttribute('aria-label'),
    ).toBe('defi.fixed_rate');
    expect(
      screen.getByTestId('earn-offer-mark-bonus').getAttribute('aria-label'),
    ).toBe('Bonus');
    expect(
      screen.getByTestId('earn-offer-mark-wait').getAttribute('aria-label'),
    ).toBe('earn.up_to_number_days:7');
    expectCardBonus();
    expect(screen.queryByLabelText('Hot')).toBeNull();
    expect(screen.queryByTestId('earn-offer-badge')).toBeNull();
  });

  it('gives a tag no star by its words', () => {
    platformEnv.isNative = false;
    const named = protocolOffer({
      badges: [{ badgeType: 'success', tag: 'Bonus' }],
    });
    expect(hasOfferBadges(named)).toBe(false);
    const { container } = render(<OfferBadges offer={named} />);
    expect(container.innerHTML).toBe('');
  });

  it('keeps the words on the phone until its offer card (P phase 1)', () => {
    platformEnv.isNative = true;
    render(<OfferBadges offer={tagged} />);
    expect(
      screen
        .getAllByTestId('earn-offer-badge')
        .map((badge) => badge.textContent),
    ).toEqual(['defi.fixed_rate', 'Bonus', 'Hot']);
    expect(screen.queryByTestId('earn-offer-marks')).toBeNull();
  });
});

describe("the marks' words, listed by a tap on the phone (P417, P494)", () => {
  const marked = protocolOffer(
    {
      badges: [{ tagKey: 'earn_bonus', badgeType: 'success', tag: 'Bonus' }],
      withdrawal: { kind: 'queue', waitSeconds: 7 * DAY },
    },
    true,
  );

  it('lists the lock, the bonus and the hourglass in the order drawn', () => {
    expect(
      getOfferMarkItems(marked, intl, true).map(({ key, label, icon }) => [
        key,
        label,
        icon,
      ]),
    ).toEqual([
      ['fixed', 'defi.fixed_rate', 'LockOutline'],
      ['bonus', 'Bonus', 'Ai2StarSolid'],
      ['wait', 'earn.up_to_number_days:7', 'HourglassOutline'],
    ]);
  });

  it('leaves the hourglass to the designs that draw it', () => {
    platformEnv.isNative = true;
    expect(getOfferMarkItems(marked, intl).map((item) => item.key)).toEqual([
      'fixed',
      'bonus',
    ]);
    const waiting = protocolOffer({
      withdrawal: { kind: 'unbonding', waitSeconds: DAY },
    });
    expect(hasOfferMarks(waiting)).toBe(false);
    // The phone design's Offers page draws it (P493)
    expect(hasOfferMarks(waiting, true)).toBe(true);
  });
});

// OK-70460
it('uses the desktop spelling only for catalog offers and preserves other aliases', () => {
  const { offers } = projectCatalog(
    {
      assetId: 'eth',
      symbol: 'ETH',
      category: 'eth',
      productType: 'flexible',
      logoURI: '',
      rateRange: null,
      tvlFiatValue: null,
      offers: [
        ['etherfi', 'EtherFi'],
        ['EtherFi', 'ether.fi'],
        ['other', 'Custom name'],
      ].map(([provider, providerName]) => ({
        kind: 'protocol',
        provider,
        providerName,
        symbol: 'ETH',
        networkId: 'evm--1',
        offerId: provider,
        logoURI: '',
        rate: null,
        token: { address: '', decimals: 18 },
        tvlFiatValue: null,
        actions: ['deposit'],
        withdrawal: [],
      })),
    },
    new Map(),
    'usd',
  );
  expect(offers.map(getOfferName)).toEqual([
    'ether.fi',
    'ether.fi',
    'Custom name',
  ]);
  expect(getOfferName(protocolOffer({ name: 'etherfi' }))).toBe('EtherFi');
});

it("names a market's offer after its protocol, a Morpho market's pair under it", () => {
  const { offers } = projectCatalog(
    {
      assetId: 'usdc',
      symbol: 'USDC',
      category: 'stable',
      productType: 'flexible',
      logoURI: '',
      rateRange: null,
      tvlFiatValue: null,
      offers: [
        ['morpho-market', 'WETH / USDC · 86%'],
        ['aave', 'Aave Core Instance'],
      ].map(([provider, marketName]) => ({
        kind: 'lending',
        provider,
        marketName,
        networkId: 'evm--1',
        marketAddress: '0x1',
        reserveAddress: '0x2',
        offerId: provider,
        logoURI: '',
        rate: null,
        token: { address: '0x2', decimals: 6 },
        tvlFiatValue: null,
        actions: ['supply'],
        withdrawal: [],
      })),
    },
    new Map(),
    'usd',
  );
  expect(
    offers.map((offer) => [
      getOfferName(offer),
      getOfferSubtitle(offer, intl),
      getOfferTarget(offer),
    ]),
  ).toEqual([
    ['Morpho', 'WETH / USDC 86%', 'Morpho WETH / USDC 86%'],
    ['Aave Core', undefined, 'Aave Core'],
  ]);
  // The deposit form still uses these labels for transaction metadata.
  expect(
    offers.map((o) => o.kind === 'lending' && o.offer.marketLabel),
  ).toEqual(['WETH / USDC · 86%', 'Aave Core Instance']);
});

it('uses the desktop catalog for the requested network, including its currency and queued wait beside instant withdrawal', async () => {
  platformEnv.isDesktop = true;
  mockCatalogRows.push(
    projectCatalog(
      {
        assetId: 'u',
        symbol: 'U',
        category: 'stable',
        productType: 'flexible',
        logoURI: '',
        rateRange: null,
        tvlFiatValue: null,
        offers: ['evm--1', 'evm--56'].map((networkId) => ({
          kind: 'protocol',
          provider: 'Unitas',
          networkId,
          offerId: networkId,
          symbol: 'U',
          logoURI: '',
          bonusLabel: 'Bonus',
          rate: { kind: 'apr', value: '4.1' },
          token: { address: '0xAb', decimals: 6 },
          tvlFiatValue: '12.5',
          actions: ['deposit'],
          actionType: 'deposit',
          withdrawal: [
            { kind: 'instant' },
            { kind: 'queue', waitSeconds: DAY + 1 },
          ],
        })),
      },
      new Map(),
      'eur',
    ),
  );
  const { result } = renderHook(() =>
    useEarnRouterOffers({ networkId: 'evm--1', symbol: 'U' }),
  );
  expect(mockLoad).toBeDefined();
  await mockLoad?.();
  expect(mockReadProtocols).not.toHaveBeenCalled();
  expect(mockReadMarkets).toHaveBeenCalledWith({
    isActive: false,
    enabled: false,
  });
  expect(result.current.offers.map((row) => row.key)).toEqual(['evm--1']);
  const [offer] = result.current.offers;
  render(<OfferMarks offer={offer} withWait />);
  expectCardBonus();
  expect(getOfferTvl(offer, intl)).toBe('12.5 EUR');
  expect(
    getOfferMarkItems(offer, intl, true).map((item) => item.label),
  ).toEqual(['Bonus', 'earn.up_to_number_days:2']);
});
