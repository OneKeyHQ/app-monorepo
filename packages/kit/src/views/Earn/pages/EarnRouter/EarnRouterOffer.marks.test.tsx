/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import {
  OfferBadges,
  getOfferMarkItems,
  getOfferWaitLabel,
  hasOfferBadges,
  hasOfferMarks,
  readOfferWithdrawal,
} from './EarnRouterOffer';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';
import type { IntlShape } from 'react-intl';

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
    Icon: ({ name }: { name: string }) => <i data-icon={name} />,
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
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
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
  useEarnDesktopMarkets: () => ({}),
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
afterEach(() => {
  platformEnv.isNative = initialNative;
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

  it('lists the lock, the star and the hourglass in the order drawn', () => {
    expect(
      getOfferMarkItems(marked, intl, true).map(({ key, label, icon }) => [
        key,
        label,
        icon,
      ]),
    ).toEqual([
      ['fixed', 'defi.fixed_rate', 'LockOutline'],
      ['bonus', 'Bonus', 'StarSolid'],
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
