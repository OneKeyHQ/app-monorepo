/** @jest-environment jsdom */

import type { PropsWithChildren, ReactElement } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import enMessages from '@onekeyhq/shared/src/locale/json/en_US.json';
import {
  COMPOSABLE_COW_POLLER_ADDRESS,
  type ISwapTwapPreparedPlan,
  SWAP_TWAP_PROVIDER,
} from '@onekeyhq/shared/types/swap/twapTypes';

import { showTwapReviewDialog } from './TwapReviewDialog';

jest.mock('@onekeyhq/components', () => {
  const Stack = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Dialog: {
      show: ({ renderContent }: { renderContent: ReactElement }) =>
        render(
          <IntlProvider locale="en" messages={enMessages}>
            <>{renderContent}</>
          </IntlProvider>,
        ),
    },
    // Let clicks through so the test exercises the execution guard as well.
    Button: ({
      children,
      loading,
      disabled,
      onPress,
    }: PropsWithChildren<{
      loading: boolean;
      disabled: boolean;
      onPress: () => void;
    }>) => (
      <button
        type="button"
        aria-busy={loading}
        aria-disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    XStack: Stack,
    YStack: Stack,
    SizableText: Stack,
    Image: Object.assign(() => null, { Fallback: Stack }),
    Toast: { error: jest.fn() },
    Skeleton: () => <div role="progressbar" />,
    Divider: () => null,
  };
});
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: PropsWithChildren) => children,
}));
jest.mock('../../pages/SwapProviderMirror', () => ({
  SwapProviderMirror: ({ children }: PropsWithChildren) => children,
}));
jest.mock('../../components/PreSwapTokenItem', () => () => null);
jest.mock('expo-linking', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { swap: 'swap' },
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
const mockPrepare = jest.fn<Promise<ISwapTwapPreparedPlan>, []>();
const mockRegister = jest.fn<Promise<never>, []>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceSwap: {
    prepareTwapReviewPlan: () => mockPrepare(),
    prepareTwapCreateRegistration: () => mockRegister(),
    discardPendingTwapRegistration: jest.fn(),
    fetchSwapNativeTokenConfig: async () => ({ reserveGas: '0.01' }),
  },
  serviceSend: {
    prepareSendConfirmUnsignedTx: jest
      .fn()
      .mockRejectedValue(new Error('Estimate unavailable')),
  },
  serviceToken: {
    fetchTokensDetails: async () => [{ balanceParsed: '1' }],
  },
}));

const fromToken = {
  networkId: 'evm--1',
  symbol: 'USDC',
  decimals: 6,
  contractAddress: '0x01',
};
const toToken = { ...fromToken, symbol: 'USDT', contractAddress: '0x02' };

function openReview() {
  showTwapReviewDialog({
    title: 'Review',
    onOrderCreated: jest.fn(),
    snapshot: {
      accountId: 'hd-1--evm--1',
      userAddress: '0x03',
      storeName: EJotaiContextStoreNames.swap,
      fromToken,
      toToken,
      fromAmount: '10',
      numberOfParts: 2,
      intervalSeconds: 300,
      priceProtectionPercent: 5,
      quote: {
        provider: SWAP_TWAP_PROVIDER,
        fromTokenInfo: fromToken,
        toTokenInfo: toToken,
        toAmount: '9.98',
        raw: {},
      },
    },
  });
  return screen.getByRole('button');
}

beforeEach(() => {
  jest.clearAllMocks();
});

it('suppresses a late build error from a closed review', async () => {
  const stale = Promise.withResolvers<ISwapTwapPreparedPlan>();
  mockPrepare.mockReturnValueOnce(stale.promise);
  openReview();
  cleanup();

  const error = Object.assign(new Error('Build failed'), { autoToast: true });
  await act(async () => {
    stale.reject(error);
  });
  expect(error.autoToast).toBe(false);
  expect(Toast.error).not.toHaveBeenCalled();
});

it('keeps an automatically reported build failure blocked without a second toast', async () => {
  mockPrepare.mockRejectedValueOnce(
    Object.assign(new Error('Build failed'), { autoToast: true }),
  );
  const button = openReview();
  await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
  expect(Toast.error).not.toHaveBeenCalled();
  expect(button.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(button);
  expect(mockRegister).not.toHaveBeenCalled();
});

it('blocks creation after preparation fails and allows it after a successful reopen', async () => {
  const first = Promise.withResolvers<ISwapTwapPreparedPlan>();
  mockPrepare.mockReturnValueOnce(first.promise).mockResolvedValueOnce({
    effectiveSellToken: fromToken,
    allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
    requiredApproveAmount: '10',
    needsApprove: false,
    shouldResetApprove: false,
    preBuiltCreate: {
      tx: { to: '0x04', data: '0x', value: '0' },
      twapSalt: '0x05',
      twapStaticInput: '0x06',
      singleOrderHash: '0x07',
      orderId: 'order-id',
    },
  });
  mockRegister.mockRejectedValue(new Error('User rejected'));

  const button = openReview();
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(button.getAttribute('aria-busy')).toBe('false');
  expect(screen.getByRole('progressbar')).toBeTruthy();
  fireEvent.click(button);
  expect(mockRegister).not.toHaveBeenCalled();

  await act(async () => {
    first.reject(new Error('Preparation failed'));
  });
  expect(Toast.error).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(button.getAttribute('aria-busy')).toBe('false');
  expect(button.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(button);
  expect(mockRegister).not.toHaveBeenCalled();

  cleanup();
  const reopened = openReview();
  await waitFor(() =>
    expect(reopened.getAttribute('aria-disabled')).toBe('false'),
  );
  await act(async () => {
    fireEvent.click(reopened);
  });
  expect(mockRegister).toHaveBeenCalledTimes(1);
});
