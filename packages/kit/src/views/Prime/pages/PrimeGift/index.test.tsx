/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import PrimeGiftPage from '@onekeyhq/kit/src/views/Prime/pages/PrimeGift';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import zhMessages from '@onekeyhq/shared/src/locale/json/zh_CN.json';
import type { ICheckWalletBindStatusResponse } from '@onekeyhq/shared/src/referralCode/type';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';

import {
  enterWalletAfterOnboarding,
  registerOnboardingCompletion,
} from '../../../Onboardingv2/utils/enterWalletAfterOnboarding';

import type { IShowOnboardingInviteCodeDialog } from '../../../Onboardingv2/components/OnboardingInviteCodeDialog';

const zhTranslations: Record<string, string> = zhMessages;
const mockNavigation = {
  pop: jest.fn(),
  popStack: jest.fn(),
  switchTabAsync: jest.fn(),
};
const mockClearTransport = jest.fn();
const mockFlushToast = jest.fn();
let mockSource: 'onboarding' | 'deviceDetails' | 'primeDashboard' =
  'onboarding';
let mockClaimState: 'success' | 'redeemed' = 'success';
let mockClaimOverride:
  | {
      isLoggedIn?: boolean;
      user?: { displayEmail?: string };
      code?: string;
      error?: string;
      isQuerying?: boolean;
      isSubmitting?: boolean;
      verification?: { hasCode: boolean; status: string };
      result?: { onekeyUserId: string; addedDays: number };
    }
  | undefined;
const mockVerify = jest.fn();
const mockRedeem = jest.fn();
const mockConfirmLogout = jest.fn();
let mockLogoutReason = '';

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual('react') as typeof import('react');
  const Container = ({ children }: { children?: ReactNode }) =>
    React.createElement('div', null, children);
  return {
    Page: Object.assign(Container, {
      Header: ({
        headerShown,
        headerLeft,
      }: {
        headerShown?: boolean;
        headerLeft?: () => ReactNode;
      }) =>
        headerShown === false
          ? null
          : React.createElement(React.Fragment, null, headerLeft?.()),
      Body: Container,
    }),
    NavCloseButton: ({ onPress }: { onPress?: () => void }) =>
      React.createElement('button', {
        'data-testid': 'prime-gift-close',
        onClick: onPress,
        type: 'button',
      }),
    XStack: Container,
    useSafeAreaInsets: () => ({ top: 0 }),
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({
    params: {
      source: mockSource,
      onboardingRouteKey: 'completion',
      serialNo: 'SERIAL',
      device: {},
    },
  }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHardware: {
      clearForceTransportType: () => {
        mockClearTransport();
      },
    },
  },
}));
jest.mock('@onekeyhq/kit/src/utils/toastExistingWalletSwitch', () => ({
  flushPendingExistingWalletSwitchToast: () => {
    mockFlushToast();
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: false }),
}));
jest.mock('@onekeyhq/kit/src/utils/notificationPermissionUtils', () => ({
  isNotificationFullyEnabled: jest.fn(),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Setting/pages/Protection/usePrimeGiftKyt',
  () => ({ usePrimeGiftKyt: () => ({ isEnabled: false, isLoading: false }) }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useNotificationsAtom: () => [{}],
}));
jest.mock('../../hooks/usePrimeGiftClaim', () => ({
  usePrimeGiftClaim: () => {
    if (mockClaimOverride) {
      return {
        submit: mockVerify,
        claim: mockRedeem,
        login: jest.fn(),
        ...mockClaimOverride,
      };
    }
    return mockClaimState === 'redeemed'
      ? {
          isLoggedIn: true,
          verification: { hasCode: true, status: 'redeemed' },
          error: 'already claimed',
          submit: mockVerify,
          claim: mockRedeem,
        }
      : {
          result: { onekeyUserId: 'user', addedDays: 180 },
        };
  },
}));
let mockClaimSource: {
  isQuestionVisible: boolean;
  isAnswered: boolean;
  submitResult: { ok: true; discoveryChannel?: string } | { ok: false };
} = { isQuestionVisible: false, isAnswered: true, submitResult: { ok: true } };
const mockClaimSourceSubmit = jest.fn();
jest.mock('../../hooks/usePrimeGiftClaimSource', () => ({
  usePrimeGiftClaimSource: () => ({
    optionSet: 'zh-CN',
    options: ['friend', 'other'],
    isQuestionVisible: mockClaimSource.isQuestionVisible,
    isAnswered: mockClaimSource.isAnswered,
    selectedChannel: undefined,
    select: jest.fn(),
    hasStoredAnswer: false,
    submit: (trigger: string) => {
      mockClaimSourceSubmit(trigger);
      return mockClaimSource.submitResult;
    },
  }),
}));
jest.mock('../../hooks/usePrimeGiftMessages', () => ({
  usePrimeGiftReasonMessage: () => (message?: string) => message,
}));
jest.mock(
  '@onekeyhq/kit/src/components/OneKeyAuth/useConfirmOneKeyIdLogout',
  () => ({
    useConfirmOneKeyIdLogout: ({ reason }: { reason: string }) => {
      mockLogoutReason = reason;
      return mockConfirmLogout;
    },
  }),
);
jest.mock('../../components/PrimeGiftViews', () => {
  const React = jest.requireActual('react') as typeof import('react');
  return {
    PrimeGiftClaimView: ({
      error,
      hint,
      isPrimaryDisabled,
      isAccountReady,
      isProcessing,
      onLogout,
      onSubmit,
      primaryLabel,
      redemptionCode,
    }: {
      error?: string;
      hint?: string;
      isPrimaryDisabled?: boolean;
      isAccountReady?: boolean;
      isProcessing?: boolean;
      onLogout?: () => void;
      onSubmit: () => void;
      primaryLabel: string;
      redemptionCode?: string;
    }) =>
      React.createElement(
        'div',
        null,
        React.createElement(
          'button',
          {
            disabled: isPrimaryDisabled,
            onClick: isPrimaryDisabled ? undefined : onSubmit,
          },
          primaryLabel,
        ),
        hint
          ? React.createElement(
              'span',
              { 'data-testid': 'prime-gift-claim-hint' },
              hint,
            )
          : null,
        redemptionCode
          ? React.createElement(
              'span',
              { 'data-testid': 'prime-gift-redemption-code' },
              redemptionCode,
            )
          : null,
        error
          ? React.createElement(
              'span',
              { 'data-testid': 'prime-gift-error' },
              error,
            )
          : null,
        isAccountReady && onLogout
          ? React.createElement(
              'button',
              {
                'data-testid': 'prime-gift-logout',
                disabled: isProcessing,
                onClick: isProcessing ? undefined : onLogout,
                type: 'button',
              },
              zhTranslations['prime.log_out'],
            )
          : null,
      ),
    PrimeGiftSuccessView: ({
      onConfirm,
      confirmLabel,
    }: {
      onConfirm: () => void;
      confirmLabel: string;
    }) => React.createElement('button', { onClick: onConfirm }, confirmLabel),
  };
});

const wallet: IDBWallet = {
  id: 'hw--device-a',
  name: 'OneKey hardware wallet',
  type: 'hw',
  backuped: true,
  accounts: [],
  nextIds: {},
  walletNo: 1,
};
const showInvite = jest.fn<
  ReturnType<IShowOnboardingInviteCodeDialog>,
  Parameters<IShowOnboardingInviteCodeDialog>
>();
const closePage = jest.fn();
const openKeylessDapp = jest.fn<Promise<void>, []>();
const getCreatedWallet = jest.fn<IDBWallet | undefined, []>();
const getReferralCheck = jest.fn<
  Promise<ICheckWalletBindStatusResponse | undefined>,
  []
>();
let unregister: () => void;

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockSource = 'onboarding';
  mockClaimState = 'success';
  mockClaimOverride = undefined;
  mockClaimSource = {
    isQuestionVisible: false,
    isAnswered: true,
    submitResult: { ok: true },
  };
  mockLogoutReason = '';
  getCreatedWallet.mockReturnValue(wallet);
  getReferralCheck.mockResolvedValue({ data: false, bindable: true });
  unregister = registerOnboardingCompletion('completion', {
    getCreatedWallet,
    getReferralCheck,
    getInviteDialog: () => showInvite,
    isClosed: () => closePage.mock.calls.length > 0,
    closePage,
    openKeylessAutoConnectDappModal: openKeylessDapp,
  });
});

afterEach(() => {
  unregister();
  jest.clearAllTimers();
  jest.useRealTimers();
});

async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

it('dismisses gift success before referral binding, then completes the original onboarding cleanup once', async () => {
  render(
    <IntlProvider locale="zh-CN" messages={zhTranslations}>
      <PrimeGiftPage />
    </IntlProvider>,
  );
  fireEvent.click(screen.getByText(zhTranslations.enter_wallet));
  expect(mockNavigation.pop).toHaveBeenCalledTimes(1);
  expect(showInvite).not.toHaveBeenCalled();
  expect(closePage).not.toHaveBeenCalled();
  await advance(600);
  expect(showInvite).toHaveBeenCalledTimes(1);
  expect(showInvite.mock.calls[0][0].wallet).toEqual(wallet);
  expect(closePage).not.toHaveBeenCalled();
  await enterWalletAfterOnboarding('completion');
  expect(showInvite).toHaveBeenCalledTimes(1);
  showInvite.mock.calls[0][0].onDone();
  showInvite.mock.calls[0][0].onDone();
  expect(closePage).toHaveBeenCalledTimes(1);
  expect(mockFlushToast).toHaveBeenCalledTimes(1);
  await advance(600);
  expect(openKeylessDapp).toHaveBeenCalledTimes(1);
  expect(mockNavigation.switchTabAsync).not.toHaveBeenCalled();
});

it.each([
  { data: true, bindable: false },
  { data: false, bindable: false, reason: 'already_bound' },
  { data: false, bindable: false, reason: 'exceeded_bind_window' },
  undefined,
])('enters without a dialog for referral status %j', async (status) => {
  getReferralCheck.mockResolvedValue(status);
  await enterWalletAfterOnboarding('completion');
  expect(closePage).toHaveBeenCalledTimes(1);
  expect(showInvite).not.toHaveBeenCalled();
});

it('keeps re-imported wallets outside the new-wallet referral prompt', async () => {
  getCreatedWallet.mockReturnValue(undefined);
  await enterWalletAfterOnboarding('completion');
  expect(getReferralCheck).not.toHaveBeenCalled();
  expect(closePage).toHaveBeenCalledTimes(1);
});

it('still enters when the referral check rejects', async () => {
  getReferralCheck.mockRejectedValue(new Error('offline'));
  await enterWalletAfterOnboarding('completion');
  expect(closePage).toHaveBeenCalledTimes(1);
  expect(showInvite).not.toHaveBeenCalled();
});

it('limits the referral wait to 1.5 seconds after the gift modal closes', async () => {
  getReferralCheck.mockImplementation(() => new Promise(() => {}));
  render(
    <IntlProvider locale="zh-CN" messages={zhTranslations}>
      <PrimeGiftPage />
    </IntlProvider>,
  );
  fireEvent.click(screen.getByText(zhTranslations.enter_wallet));
  await advance(2099);
  expect(closePage).not.toHaveBeenCalled();
  await advance(1);
  expect(closePage).toHaveBeenCalledTimes(1);
  expect(showInvite).not.toHaveBeenCalled();
});

it('does not run a stale completion if its owner unmounts during modal dismissal', async () => {
  render(
    <IntlProvider locale="zh-CN" messages={zhTranslations}>
      <PrimeGiftPage />
    </IntlProvider>,
  );
  fireEvent.click(screen.getByText(zhTranslations.enter_wallet));
  unregister();
  await advance(600);
  expect(getReferralCheck).not.toHaveBeenCalled();
  expect(closePage).not.toHaveBeenCalled();
  expect(mockNavigation.switchTabAsync).not.toHaveBeenCalled();
});

it('closes an already redeemed claim with Done and does not verify or redeem', () => {
  mockClaimState = 'redeemed';
  render(
    <IntlProvider locale="zh-CN" messages={zhTranslations}>
      <PrimeGiftPage />
    </IntlProvider>,
  );
  expect(screen.queryByText(zhTranslations.enter_wallet)).toBeNull();
  // The verify step states the reason; no duplicate alert.
  expect(screen.queryByTestId('prime-gift-error')).toBeNull();
  fireEvent.click(screen.getByText(zhTranslations['global.done']));
  expect(mockNavigation.pop).toHaveBeenCalledTimes(1);
  expect(mockNavigation.switchTabAsync).not.toHaveBeenCalled();
  expect(mockVerify).not.toHaveBeenCalled();
  expect(mockRedeem).not.toHaveBeenCalled();
});

it('returns a Prime-page claim to the dashboard', () => {
  mockSource = 'primeDashboard';
  const view = render(
    <IntlProvider locale="zh-CN" messages={zhTranslations}>
      <PrimeGiftPage />
    </IntlProvider>,
  );
  fireEvent.click(screen.getByText(zhTranslations['global.done']));
  expect(mockNavigation.popStack).toHaveBeenCalledTimes(1);
  expect(mockNavigation.pop).not.toHaveBeenCalled();

  mockClaimState = 'redeemed';
  view.rerender(
    <IntlProvider locale="zh-CN" messages={zhTranslations}>
      <PrimeGiftPage />
    </IntlProvider>,
  );
  fireEvent.click(screen.getByTestId('prime-gift-close'));
  expect(mockNavigation.popStack).toHaveBeenCalledTimes(2);
  expect(mockNavigation.pop).not.toHaveBeenCalled();
});

it('closes device-details success back to the caller', () => {
  mockSource = 'deviceDetails';
  render(
    <IntlProvider locale="zh-CN" messages={zhTranslations}>
      <PrimeGiftPage />
    </IntlProvider>,
  );
  fireEvent.click(screen.getByText(zhTranslations['global.done']));
  expect(mockNavigation.pop).toHaveBeenCalledTimes(1);
  expect(mockNavigation.switchTabAsync).not.toHaveBeenCalled();
  expect(getReferralCheck).not.toHaveBeenCalled();
});

it('can exit if the originating onboarding page is no longer mounted', async () => {
  unregister();
  render(
    <IntlProvider locale="zh-CN" messages={zhTranslations}>
      <PrimeGiftPage />
    </IntlProvider>,
  );
  await act(async () => {
    fireEvent.click(screen.getByText(zhTranslations.enter_wallet));
  });
  expect(mockNavigation.switchTabAsync).toHaveBeenCalledWith(ETabRoutes.Home);
  expect(mockClearTransport).toHaveBeenCalledTimes(1);
});

it('returns to sign in after logout and drops the previous account code', () => {
  mockClaimOverride = {
    isLoggedIn: true,
    user: { displayEmail: 'ada@example.com' },
    code: 'OKP-OLD',
    error: 'previous account error',
    isQuerying: false,
    isSubmitting: false,
    verification: { hasCode: true, status: 'available' },
  };
  const view = render(
    <IntlProvider locale="zh-CN" messages={zhTranslations}>
      <PrimeGiftPage />
    </IntlProvider>,
  );

  expect(screen.getByTestId('prime-gift-redemption-code').textContent).toBe(
    'OKP-OLD',
  );
  expect(screen.getByTestId('prime-gift-error').textContent).toBe(
    'previous account error',
  );
  expect(screen.getByText(zhTranslations['global.retry'])).toBeTruthy();
  expect(mockLogoutReason).toBe('PrimeGift Logout Button');

  fireEvent.click(screen.getByTestId('prime-gift-logout'));
  expect(mockConfirmLogout).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('prime-gift-redemption-code').textContent).toBe(
    'OKP-OLD',
  );

  mockClaimOverride = {
    isLoggedIn: false,
    isQuerying: false,
    isSubmitting: false,
  };
  view.rerender(
    <IntlProvider locale="zh-CN" messages={zhTranslations}>
      <PrimeGiftPage />
    </IntlProvider>,
  );

  expect(screen.getByText(zhTranslations.global_sign_in)).toBeTruthy();
  expect(screen.queryByTestId('prime-gift-redemption-code')).toBeNull();
  expect(screen.queryByTestId('prime-gift-error')).toBeNull();
  expect(screen.queryByTestId('prime-gift-logout')).toBeNull();
});

it('disables claiming until a source is chosen and attaches the answer to the claim', () => {
  mockSource = 'deviceDetails';
  mockClaimOverride = {
    isLoggedIn: true,
    user: { displayEmail: 'ada@example.com' },
    code: 'OKP-NEW',
    isQuerying: false,
    isSubmitting: false,
    verification: { hasCode: true, status: 'available' },
  };
  mockClaimSource = {
    isQuestionVisible: true,
    isAnswered: false,
    submitResult: { ok: false },
  };
  const view = render(
    <IntlProvider locale="zh-CN" messages={zhTranslations}>
      <PrimeGiftPage />
    </IntlProvider>,
  );
  expect(screen.getByTestId('prime-gift-claim-hint').textContent).toBe(
    zhTranslations.prime_gift_claim_source_required__msg,
  );
  const primaryButton = screen.getByText(
    zhTranslations.prime_gift__title,
  ) as HTMLButtonElement;
  expect(primaryButton.disabled).toBe(true);
  fireEvent.click(primaryButton);
  expect(mockRedeem).not.toHaveBeenCalled();

  mockClaimSource = {
    isQuestionVisible: true,
    isAnswered: true,
    submitResult: { ok: true, discoveryChannel: 'friend' },
  };
  view.rerender(
    <IntlProvider locale="zh-CN" messages={zhTranslations}>
      <PrimeGiftPage />
    </IntlProvider>,
  );
  expect(screen.queryByTestId('prime-gift-claim-hint')).toBeNull();
  fireEvent.click(screen.getByText(zhTranslations.prime_gift__title));
  expect(mockRedeem).toHaveBeenCalledWith({ discoveryChannel: 'friend' });
  expect(mockClaimSourceSubmit).toHaveBeenCalledTimes(1);
  expect(mockClaimSourceSubmit).toHaveBeenCalledWith('claim');
});
