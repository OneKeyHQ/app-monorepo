/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render, renderHook, screen } from '@testing-library/react';

import type { IPerpsActiveAccountAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { PerpsDepositGuard } from '../components/TradingGuardWrapper';

import {
  useShowDepositWithdrawModal,
  useShowUnifoldDepositTracker,
} from './useShowDepositWithdrawModal';

const { Active, RecoveryOnly, Retired } = EKeylessSunsetPhase;
let mockPhase = Active;
let mockDesktop = true;
let mockUnifold = false;
const keyless: IPerpsActiveAccountAtom = {
  accountId: 'hd-keyless-1--evm',
  accountAddress: '0x1111111111111111111111111111111111111111',
  indexedAccountId: 'hd-keyless-1--0',
  deriveType: 'default',
};
let mockAccount = keyless;
const mockToast = jest.fn<void, unknown[]>();
const mockPushModal = jest.fn();
const mockForm = jest.fn();
const mockTransfer = jest.fn();
const mockTracker = jest.fn();
type IMenu = { onAction: (action: 'transfer' | 'onekey') => Promise<void> };
const mockMenu = jest.fn<void, [IMenu]>();
const mockConfig = jest.fn(async () => ({
  perpConfigCommon: { unifoldDepositEnabled: mockUnifold },
}));

jest.mock(
  '../components/TradingPanel/modals/EnableTradingStepsDialog',
  () => ({}),
);
jest.mock('./useEnableTradingWithDepositFallback', () => ({}));
jest.mock('./usePerpsTradingUiMode', () => ({
  usePerpsTradingUiMode: () => 'pro',
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  useMedia: () => ({ gtMd: mockDesktop }),
  useInTabDialog: () => ({}),
  SizableText: ({ children }: { children: ReactNode }) => (
    <span>{children}</span>
  ),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  perpsActiveAccountAtom: { atom: () => 'perps' },
  perpsCommonConfigPersistAtom: { get: () => mockConfig() },
  usePerpsActiveAccountAtom: () => [mockAccount],
  usePerpsCommonConfigPersistAtom: () => [
    { perpConfigCommon: { unifoldDepositEnabled: mockUnifold } },
  ],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore', () => ({
  jotaiDefaultStore: { get: () => mockAccount },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSetting: {
      getEffectiveKeylessSunsetConfig: async () => ({ phase: mockPhase }),
    },
  },
}));
jest.mock(
  '@onekeyhq/kit/src/components/KeylessWallet/useKeylessSunset',
  () => ({
    useKeylessSunset: () => ({ isSunset: mockPhase !== Active }),
  }),
);
jest.mock('@onekeyhq/kit/src/utils/botWalletDisabledToast', () => ({
  showBotWalletDisabledToast: (...args: unknown[]) => mockToast(...args),
  getBotWalletDisabledMessage: (_scene: string, reason: string) => reason,
}));
jest.mock('../utils/preloadPerpsDepositWithdrawModal', () => ({
  loadPerpsDepositWithdrawModal: async () => ({
    showDepositWithdrawDialog: mockForm,
  }),
}));
jest.mock('../utils/preloadPerpsUnifoldDeposit', () => ({
  loadPerpsUnifoldDepositModals: async () => ({
    showPerpsUnifoldDepositMenuDialog: mockMenu,
    showUnifoldTrackerDialog: mockTracker,
    showUnifoldTransferDialog: mockTransfer,
  }),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    perp: {
      deposit: {
        perpDepositMethodPanelView: jest.fn(),
        perpDepositMethodSelect: jest.fn(),
      },
    },
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockAccount = keyless;
  mockPhase = Active;
  mockDesktop = true;
  mockUnifold = false;
});

describe.each([RecoveryOnly, Retired])('Perps in %s', (phase) => {
  beforeEach(() => {
    mockPhase = phase;
  });

  it.each([true, false])(
    'blocks deposits but keeps withdraw (desktop=%s)',
    async (desktop) => {
      mockDesktop = desktop;
      mockUnifold = true;
      const { result } = renderHook(() =>
        useShowDepositWithdrawModal('portfolio'),
      );
      await act(async () => result.current.showDepositWithdrawModal('deposit'));
      expect(mockToast).toHaveBeenCalledWith('addMoney', 'keylessSunset');
      expect(mockConfig).not.toHaveBeenCalled();
      expect(mockMenu).not.toHaveBeenCalled();
      expect(mockPushModal).not.toHaveBeenCalled();
      expect(mockForm).not.toHaveBeenCalled();

      await act(async () =>
        result.current.showDepositWithdrawModal('withdraw'),
      );
      if (desktop) {
        expect(mockForm).toHaveBeenCalledWith(
          { actionType: 'withdraw', tradingUiMode: 'pro' },
          expect.anything(),
          expect.anything(),
        );
      } else {
        expect(mockPushModal).toHaveBeenCalledWith(expect.anything(), {
          screen: EModalPerpRoutes.MobileDepositWithdrawModal,
          params: { actionType: 'withdraw', tradingUiMode: 'pro' },
        });
      }
      expect(mockToast).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps non-Keyless deposits and history viewing available', async () => {
    mockUnifold = true;
    const tracker = renderHook(() => useShowUnifoldDepositTracker());
    await act(async () => tracker.result.current.showUnifoldDepositTracker());
    expect(mockTracker).toHaveBeenCalledTimes(1);
    mockAccount = {
      ...keyless,
      accountId: 'hd-1--evm',
      indexedAccountId: 'hd-1--0',
    };
    const { result } = renderHook(() =>
      useShowDepositWithdrawModal('tradingPanel'),
    );
    await act(async () => result.current.showDepositWithdrawModal());
    await act(async () => mockMenu.mock.calls[0][0].onAction('transfer'));
    expect(mockTransfer).toHaveBeenCalledTimes(1);
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('does not mount or retain the form or QR session after sunset', () => {
    mockPhase = Active;
    const content = (
      <PerpsDepositGuard>
        <span>Deposit</span>
      </PerpsDepositGuard>
    );
    const view = render(content);
    expect(screen.getByText('Deposit')).toBeTruthy();
    mockPhase = phase;
    view.rerender(
      <PerpsDepositGuard>
        <span>Deposit</span>
      </PerpsDepositGuard>,
    );
    expect(screen.queryByText('Deposit')).toBeNull();
    expect(screen.getByText('keylessSunset')).toBeTruthy();
  });
});

it.each(['onekey', 'transfer'] as const)(
  'rechecks an open %s menu when the phase changes',
  async (action) => {
    mockUnifold = true;
    const { result } = renderHook(() =>
      useShowDepositWithdrawModal('enableTrading'),
    );
    await act(async () => result.current.showDepositWithdrawModal());
    expect(mockMenu).toHaveBeenCalledTimes(1);
    mockPhase = RecoveryOnly;
    await act(async () => mockMenu.mock.calls[0][0].onAction(action));
    expect(mockToast).toHaveBeenCalledWith('addMoney', 'keylessSunset');
    expect(mockTransfer).not.toHaveBeenCalled();
    expect(mockForm).not.toHaveBeenCalled();
  },
);

it('rechecks a direct deposit after waiting for persisted configuration', async () => {
  mockConfig.mockImplementationOnce(async () => {
    mockPhase = Retired;
    return { perpConfigCommon: { unifoldDepositEnabled: false } };
  });
  const { result } = renderHook(() =>
    useShowDepositWithdrawModal('tradingGuard'),
  );
  await act(async () => result.current.showDepositWithdrawModal());
  expect(mockToast).toHaveBeenCalledWith('addMoney', 'keylessSunset');
  expect(mockForm).not.toHaveBeenCalled();
});

it('opens the direct form normally for an active Keyless account', async () => {
  const { result } = renderHook(() => useShowDepositWithdrawModal('balance'));
  await act(async () => result.current.showDepositWithdrawModal());
  expect(mockForm).toHaveBeenCalledWith(
    { actionType: 'deposit', tradingUiMode: 'pro' },
    expect.anything(),
    expect.anything(),
  );
  expect(mockToast).not.toHaveBeenCalled();
});

it('drops the original deposit if the user changes wallets while loading configuration', async () => {
  mockConfig.mockImplementationOnce(async () => {
    mockAccount = {
      ...keyless,
      accountId: 'hd-1--evm',
      indexedAccountId: 'hd-1--0',
    };
    return { perpConfigCommon: { unifoldDepositEnabled: false } };
  });
  const { result } = renderHook(() => useShowDepositWithdrawModal('portfolio'));
  await act(async () => result.current.showDepositWithdrawModal());
  expect(mockForm).not.toHaveBeenCalled();
  expect(mockToast).not.toHaveBeenCalled();
});
