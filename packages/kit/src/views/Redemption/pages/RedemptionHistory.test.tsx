/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import RedemptionHistory from './RedemptionHistory';

const mockLegacy = jest.fn();
const mockBtc = jest.fn();
const mockPrize = jest.fn();
let mockIsLoggedIn = true;

jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const Page = Object.assign(Box, { Header: () => null, Body: Box });
  const action = (label: string, onPress: () => void) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  );
  // Stable, as the hook depends on its identity.
  const deferred = { resolve: () => {}, reset: () => {}, promise: null };
  return {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
    useDeferredPromise: () => deferred,
    useNetInfo: () => ({ isInternetReachable: true }),
    Empty: ({ title, buttonProps }: any) => (
      <div>
        {title}
        {action(buttonProps.children, buttonProps.onPress)}
      </div>
    ),
    Notice: ({ title, action: a }: any) => (
      <div>
        {title}
        {action(a.primary, a.onPrimaryPress)}
      </div>
    ),
    Icon: () => null,
    IconButton: () => null,
    Page,
    SizableText: Box,
    Spinner: () => <div>loading</div>,
    Stack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/components/ListItem', () => {
  const ListItem = ({ title }: { title: string }) => (
    <div data-testid="record">{title}</div>
  );
  ListItem.DrillIn = () => null;
  return { ListItem };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceReferralCode: {
      getRedemptionRecords: () => mockLegacy() as unknown,
      btcRewardHistory: () => mockBtc() as unknown,
      getPrizeClaims: () => mockPrize() as unknown,
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth', () => ({
  useOneKeyAuth: () => ({ isLoggedIn: mockIsLoggedIn }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ push: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('../prize/components/PrizeCard', () => ({ PrizeImage: () => null }));
jest.mock('../prize/status', () => ({ getPrizeStatusConfig: () => ({}) }));
jest.mock('../utils', () => ({
  formatUsd: (value: number) => `$${value}`,
  getBtcRewardStatusConfig: () => ({ wait: {} }),
  isBtcRewardSnapshotStatus: () => false,
}));

const LEGACY_OK = {
  items: [{ _id: 'l', title: 'legacy', redeemedAt: '2026-12-01T00:00:00Z' }],
};
const BTC_OK = {
  success: true,
  data: {
    data: [
      { code: 'b', rewardUsd: 20, status: 'wait', submittedAt: '2026-12-02' },
    ],
  },
};
const PRIZE_OK = {
  success: true,
  data: [{ claimId: 'p', prize: { name: 'prize' }, submittedAt: '2026-12-03' }],
};
const FAILED = { success: false, error: { code: -1, message: 'timeout' } };
const NO_BTC = { success: true, data: { data: [] } };
const NO_PRIZE = { success: true, data: [] };

const EMPTY = ETranslations.redemption_no_redemptions_yet;
const SOME_FAILED = ETranslations.subsidy_records_partial__msg;
const PRIZE_FAILED = ETranslations.redemption_prize_history_load_failed__msg;
const ALL_FAILED = ETranslations.referral_perks_load_failed__msg;

const records = () =>
  screen.queryAllByTestId('record').map((node) => node.textContent);

async function open() {
  render(<RedemptionHistory />);
  await waitFor(() => expect(screen.queryByText('loading')).toBeNull());
}

beforeEach(() => {
  jest.clearAllMocks();
  mockIsLoggedIn = true;
  mockLegacy.mockResolvedValue(LEGACY_OK);
  mockBtc.mockResolvedValue(BTC_OK);
  mockPrize.mockResolvedValue(PRIZE_OK);
});

it('shows the empty state only when every source loaded', async () => {
  mockLegacy.mockResolvedValue({ items: [] });
  mockBtc.mockResolvedValue(NO_BTC);
  mockPrize.mockResolvedValue(NO_PRIZE);
  await open();
  expect(screen.getByText(EMPTY)).toBeTruthy();
});

it.each([
  ['BTC', () => mockBtc.mockResolvedValue(FAILED), SOME_FAILED],
  [
    'legacy',
    () => mockLegacy.mockRejectedValue(new Error('timeout')),
    SOME_FAILED,
  ],
  ['prize', () => mockPrize.mockResolvedValue(FAILED), PRIZE_FAILED],
])(
  'does not read a failed %s load as no records',
  async (_name, fail, message) => {
    mockLegacy.mockResolvedValue({ items: [] });
    mockBtc.mockResolvedValue(NO_BTC);
    mockPrize.mockResolvedValue(NO_PRIZE);
    fail();
    await open();
    expect(screen.queryByText(EMPTY)).toBeNull();
    expect(screen.getByText(message)).toBeTruthy();
  },
);

it('keeps loaded records and retries only the failed sources', async () => {
  mockLegacy.mockRejectedValueOnce(new Error('timeout'));
  mockBtc.mockResolvedValueOnce(FAILED);
  await open();
  expect(records()).toEqual(['prize']);
  expect(screen.getByText(SOME_FAILED)).toBeTruthy();

  fireEvent.click(screen.getByText(ETranslations.global_retry));
  await waitFor(() => expect(records()).toEqual(['prize', '$20', 'legacy']));
  expect(screen.queryByText(SOME_FAILED)).toBeNull();
  expect(mockPrize).toHaveBeenCalledTimes(1);
});

it('still reports the source that fails again on retry', async () => {
  mockBtc.mockResolvedValue(FAILED);
  mockPrize.mockResolvedValueOnce(FAILED);
  await open();
  fireEvent.click(screen.getByText(ETranslations.global_retry));
  await waitFor(() => expect(records()).toEqual(['prize', 'legacy']));
  expect(screen.getByText(SOME_FAILED)).toBeTruthy();
});

it('says so when nothing could be loaded', async () => {
  mockIsLoggedIn = false;
  mockBtc.mockResolvedValue(FAILED);
  mockPrize.mockResolvedValue(FAILED);
  await open();
  expect(screen.getByText(ALL_FAILED)).toBeTruthy();
  expect(mockLegacy).not.toHaveBeenCalled();
});
