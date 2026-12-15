/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import InAppNotificationWithAccount from '.';

import { act, render } from '@testing-library/react';

import { Toast } from '@onekeyhq/components';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { ENotificationPushTopicTypes } from '@onekeyhq/shared/types/notification';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';

const mockSwitchTab = jest.fn();
const mockNavigation = { switchTab: mockSwitchTab };
const mockOpenEarnInExpandTab = jest.fn();
const mockPushToBorrowHome = jest.fn();
const mockPopToEarnHome = jest.fn();
let mockHandsEarnPages = false;
let mockLoansPhase = false;
let mockLabel: EEarnLabels | undefined;

jest.mock('@onekeyhq/components', () => ({
  Button: () => null,
  SizableText: () => null,
  Toast: {
    success: jest.fn(),
    error: jest.fn(),
    notification: jest.fn(() => ({ close: jest.fn() })),
  },
  isIconName: (name: unknown) => name === 'ArrowBottomOutline',
  rootNavigationRef: { current: null },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    notification: { common: { pushBadgeIconSelected: jest.fn() } },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/InAppNotification', () => ({
  useInAppNotificationAtom: () => [
    { swapHistoryPendingList: [], swapApprovingLoading: false },
    jest.fn(),
  ],
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/utils/notificationsUtils', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  serviceSwap: {
    swapHistoryStatusFetchLoop: jest.fn(),
    approvingStateAction: jest.fn(),
    cleanApprovingInterval: jest.fn(),
    cleanSpeedSwapApprovingInterval: jest.fn(),
  },
  simpleDb: {
    localHistory: {
      getLocalHistoryTxById: async () =>
        mockLabel ? { stakingInfo: { label: mockLabel } } : undefined,
    },
  },
}));
jest.mock(
  '../../../components/AccountSelector/AccountSelectorProvider',
  () => ({
    AccountSelectorProviderMirror: ({ children }: { children: ReactNode }) =>
      children,
  }),
);
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('../../../hooks/useDebounce', () => ({
  useDebouncedCallback: (callback: () => void) => callback,
}));
jest.mock('../../../hooks/useRunAfterTokensDone', () => ({
  runAfterTokensDone: () => undefined,
}));
jest.mock('../../../states/jotai/contexts/accountSelector/atoms', () => ({
  useActiveAccount: () => ({}),
}));
jest.mock('../../../utils/passwordUtils', () => ({
  whenAppUnlocked: jest.fn(),
}));
jest.mock('../../../views/Borrow/borrowUtils', () => ({
  BorrowNavigation: {
    pushToBorrowHome: (...args: unknown[]): unknown =>
      mockPushToBorrowHome(...args),
  },
}));
jest.mock('../../../views/Earn/earnPhoneRollout', () => ({
  useEarnPhonePhase: (phase: string) => phase === 'loans' && mockLoansPhase,
}));
jest.mock('../../../views/Earn/earnUtils', () => ({
  EarnNavigation: {
    popToEarnHome: (...args: unknown[]): unknown => mockPopToEarnHome(...args),
  },
}));
jest.mock('../../../views/Earn/openExtensionEarnHomeInExpandTab', () => ({
  shouldHandEarnPagesToExpandTab: () => mockHandsEarnPages,
  openExtensionEarnInExpandTab: (...args: unknown[]): unknown =>
    mockOpenEarnInExpandTab(...args),
}));

const pushImageUri = 'https://example.com/thumbnail.png';

async function showTransactionPush(label: EEarnLabels, icon?: string) {
  mockLabel = label;
  render(<InAppNotificationWithAccount />);
  await act(async () => {
    appEventBus.emit(EAppEventBusNames.ShowInAppPushNotification, {
      notificationId: 'notification-1',
      title: 'Confirmed',
      description: 'Your transaction is confirmed',
      icon: pushImageUri,
      remotePushMessageInfo: {
        title: 'Confirmed',
        content: 'Your transaction is confirmed',
        extras: {
          msgId: 'notification-1',
          topic: ENotificationPushTopicTypes.accountActivity,
          image: pushImageUri,
          icon,
          params: {
            msgId: 'notification-1',
            accountId: 'account-1',
            transactionHash: '0xhash',
            networkId: 'evm--1',
            accountAddress: '0xowner',
          },
        },
      },
    });
    for (let index = 0; index < 10; index += 1) await Promise.resolve();
  });
  const action = jest.mocked(Toast.notification).mock.lastCall?.[0].actions;
  if (!action || Array.isArray(action)) {
    throw new OneKeyLocalError('Missing Earn toast action');
  }
  return action;
}

describe('Earn toast button', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockHandsEarnPages = false;
    mockLabel = undefined;
  });

  it.each([
    ['ArrowBottomOutline', 'ArrowBottomOutline', 'server', 'none'],
    ['IconFromANewerServer', 'SwitchHorOutline', 'topic', 'unknownIcon'],
    [
      'https://example.com/icon.png',
      'SwitchHorOutline',
      'topic',
      'invalidFormat',
    ],
    [undefined, 'SwitchHorOutline', 'topic', 'missing'],
  ])(
    'logs only the badge diagnostics once before showing the toast for icon %p',
    async (icon, expectedIcon, source, fallbackReason) => {
      const log = jest.spyOn(
        defaultLogger.notification.common,
        'pushBadgeIconSelected',
      );
      await showTransactionPush(EEarnLabels.Borrow, icon);
      const showToast = jest.mocked(Toast.notification);

      expect(log.mock.calls).toEqual([[{ source, fallbackReason }]]);
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(log.mock.invocationCallOrder[0]).toBeLessThan(
        showToast.mock.invocationCallOrder[0],
      );
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({
          icon: expectedIcon,
          imageUri: pushImageUri,
          actions: expect.objectContaining({
            label: ETranslations.global_borrow,
            testID: 'provider-is-borrow-transaction-btn',
            onPress: expect.any(Function),
          }),
          onPress: expect.any(Function),
        }),
      );
    },
  );

  it.each([
    [EEarnLabels.Borrow, 'borrow'],
    [EEarnLabels.Repay, 'borrow'],
    [EEarnLabels.Stake, 'earn'],
  ])(
    'opens the %s home in the expand tab where the extension shows no tab bar',
    async (label, mode) => {
      mockHandsEarnPages = true;
      const action = await showTransactionPush(label);

      await act(async () => {
        await action.onPress?.();
      });
      expect(mockOpenEarnInExpandTab).toHaveBeenCalledWith({
        kind: 'home',
        mode,
      });
      expect(mockSwitchTab).not.toHaveBeenCalled();
    },
  );

  it('switches to the Earn tab elsewhere', async () => {
    jest.useFakeTimers();
    const emit = jest.spyOn(appEventBus, 'emit');
    const action = await showTransactionPush(EEarnLabels.Borrow);

    await act(async () => {
      const pressing = action.onPress?.();
      await jest.advanceTimersByTimeAsync(50);
      await pressing;
    });
    expect(mockSwitchTab).toHaveBeenCalledWith(ETabRoutes.Earn);
    expect(emit).toHaveBeenCalledWith(EAppEventBusNames.SwitchEarnMode, {
      mode: 'borrow',
    });
    expect(mockOpenEarnInExpandTab).not.toHaveBeenCalled();
    emit.mockRestore();
    jest.useRealTimers();
  });

  describe('in the phone apps', () => {
    const { isNative } = platformEnv;
    beforeEach(() => {
      platformEnv.isNative = true;
      mockLoansPhase = false;
    });
    afterEach(() => {
      platformEnv.isNative = isNative;
    });

    it("opens Borrow's own page for a loan before the Loans phase", async () => {
      const action = await showTransactionPush(EEarnLabels.Borrow);

      await act(async () => {
        await action.onPress?.();
      });
      expect(mockPushToBorrowHome).toHaveBeenCalledWith(mockNavigation);
      expect(mockPopToEarnHome).not.toHaveBeenCalled();
      expect(mockSwitchTab).not.toHaveBeenCalled();
    });

    it.each([
      [EEarnLabels.Borrow, 'borrow', true],
      [EEarnLabels.Stake, 'earn', true],
      [EEarnLabels.Stake, 'earn', false],
    ])(
      'opens the home in Discovery with the %s mode (Loans phase on: %s)',
      async (label, mode, isLoansPhase) => {
        mockLoansPhase = isLoansPhase;
        const action = await showTransactionPush(label);

        await act(async () => {
          await action.onPress?.();
        });
        expect(mockPopToEarnHome).toHaveBeenCalledWith(mockNavigation, {
          mode,
        });
        expect(mockPushToBorrowHome).not.toHaveBeenCalled();
        expect(mockSwitchTab).not.toHaveBeenCalled();
      },
    );
  });
});
