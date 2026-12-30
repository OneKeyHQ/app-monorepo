/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import {
  BaseNavigationContainer,
  StackRouter,
  createNavigatorFactory,
  useNavigation,
  useNavigationBuilder,
  useRoute,
} from '@react-navigation/core';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalReferFriendsRoutes } from '@onekeyhq/shared/src/routes/referFriends';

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
  const ListItem = ({
    title,
    onPress,
  }: {
    title: string;
    onPress?: () => void;
  }) => (
    <button type="button" data-testid="record" onClick={onPress}>
      {title}
    </button>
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
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => {
  const core = jest.requireActual(
    '@react-navigation/core',
  ) as typeof import('@react-navigation/core');
  function useAppNavigation() {
    const { navigate } = core.useNavigation();
    return { push: navigate };
  }
  return { __esModule: true, default: useAppNavigation };
});
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => {
  const { useIsFocused } = jest.requireActual(
    '@react-navigation/core',
  ) as typeof import('@react-navigation/core');
  return {
    useRouteIsFocused: useIsFocused,
    useRouteIsFocusedWhenEnabled: useIsFocused,
  };
});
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

// A real stack, so the history page stays mounted under the detail page.
const createStack = createNavigatorFactory(function Stack({
  children,
}: {
  children: ReactNode;
}) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(
    StackRouter,
    { children },
  );
  return (
    <NavigationContent>
      {state.routes.map(({ key }) => (
        <section key={key}>{descriptors[key].render()}</section>
      ))}
    </NavigationContent>
  );
});
const { Navigator, Screen } = createStack() as any;

function Detail() {
  const { record } = useRoute().params as { record: unknown };
  const { goBack } = useNavigation();
  return (
    <button type="button" data-testid="detail" onClick={goBack}>
      {JSON.stringify(record)}
    </button>
  );
}

const detail = () =>
  JSON.parse(screen.getByTestId('detail').textContent ?? '') as unknown;

async function open() {
  render(
    <BaseNavigationContainer>
      <Navigator>
        <Screen
          name={EModalReferFriendsRoutes.RedemptionHistory}
          component={RedemptionHistory}
        />
        <Screen
          name={EModalReferFriendsRoutes.PrizeClaimDetail}
          component={Detail}
        />
      </Navigator>
    </BaseNavigationContainer>,
  );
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

describe('a detail page opened while the history is still refreshing', () => {
  const SUBMITTED = { ...PRIZE_OK.data[0], code: 'OKG', status: 'submitted' };
  const OTHER = { ...SUBMITTED, claimId: 'q', prize: { name: 'other' } };

  async function openDetailDuringRefresh() {
    let finish: (result: unknown) => void = () => {};
    mockPrize
      .mockResolvedValueOnce({ success: true, data: [OTHER, SUBMITTED] })
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
    await open();
    fireEvent.click(screen.getByText('prize'));
    // Going back starts the refresh; the claim is opened again before it ends.
    await act(async () => {
      fireEvent.click(screen.getByTestId('detail'));
    });
    expect(mockPrize).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByText('prize'));
    expect(detail()).toEqual(SUBMITTED);
    return (result: unknown) =>
      act(async () => {
        finish(result);
      });
  }

  it.each([
    ['rejected', { rejectReason: 'Missing information' }],
    ['shipped', { shipping: { carrier: 'QA Express', trackingNo: '00012' } }],
  ])('shows the %s claim once the refresh is done', async (status, extra) => {
    const finish = await openDetailDuringRefresh();
    const updated = { ...SUBMITTED, status, ...extra };
    await finish({ success: true, data: [OTHER, updated] });
    expect(detail()).toEqual(updated);
  });

  it.each([
    ['fails', FAILED],
    ['no longer lists the claim', { success: true, data: [OTHER] }],
  ])('keeps the claim when the refresh %s', async (_name, result) => {
    const finish = await openDetailDuringRefresh();
    await finish(result);
    expect(detail()).toEqual(SUBMITTED);
  });
});

it('says so when nothing could be loaded', async () => {
  mockIsLoggedIn = false;
  mockBtc.mockResolvedValue(FAILED);
  mockPrize.mockResolvedValue(FAILED);
  await open();
  expect(screen.getByText(ALL_FAILED)).toBeTruthy();
  expect(mockLegacy).not.toHaveBeenCalled();
});
