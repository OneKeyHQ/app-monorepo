/** @jest-environment jsdom */

import { createContext, useContext } from 'react';
import type { PropsWithChildren, ReactNode } from 'react';

import { act, render } from '@testing-library/react';
import BigNumber from 'bignumber.js';
import { atom, createStore } from 'jotai';
import { createIntl } from 'react-intl';

import type { ITradingFormData } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { EPerpsSizeInputMode } from '@onekeyhq/shared/types/hyperliquid';

const accountAddress = '0x1111111111111111111111111111111111111111';
const AccountAddress = createContext(accountAddress);
const submitOrder = jest.fn().mockResolvedValue(undefined);
const getReferencePrice = jest.fn<Promise<string | undefined>, [string]>();
const close = jest.fn();
const toastError = jest.fn();
let marketReady = true;
let dialogContent: ReactNode;
let startClosing: (() => void) | undefined;
let confirm: () => Promise<void>;
const intl = createIntl({ locale: 'en', onError: () => {} });
const formData: ITradingFormData = {
  side: 'long',
  type: 'market',
  orderMode: 'standard',
  price: '100',
  size: '1',
  leverage: 10,
  sizeInputMode: EPerpsSizeInputMode.MANUAL,
  sizePercent: 0,
  hasTpsl: false,
  tpTriggerPx: '',
  tpGainPercent: '',
  slTriggerPx: '',
  slLossPercent: '',
};
const Container = ({ children }: PropsWithChildren) => <>{children}</>;
const Empty = () => null;
const mocks = {
  '@onekeyhq/components': {
    Badge: Container,
    Checkbox: Empty,
    DashText: Container,
    SizableText: Container,
    XStack: Container,
    YStack: Container,
    Toast: { error: toastError, success: jest.fn() },
    Button: ({
      onPress,
      disabled,
      children,
    }: PropsWithChildren<{
      onPress: () => Promise<void>;
      disabled: boolean;
    }>) => {
      confirm = onPress;
      return (
        <button type="button" disabled={disabled}>
          {children}
        </button>
      );
    },
    Dialog: {
      show: (params: {
        renderContent: ReactNode;
        onCloseStart?: () => void;
      }) => {
        dialogContent = params.renderContent;
        startClosing = params.onCloseStart;
        return { close };
      },
    },
    useMedia: () => ({ md: false }),
  },
  '@onekeyfe/react-native-native-overlay': {
    OverlayPageHostScope: Container,
    OverlayPageOwnerScope: Container,
  },
  'react-intl': { useIntl: () => intl },
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy': {
    __esModule: true,
    default: {
      simpleDb: { perp: { getExpectMaxBuilderFee: async () => 0 } },
      serviceHyperliquid: { getMarketOrderReferencePrice: getReferencePrice },
    },
  },
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid': {
    useHyperliquidActions: () => ({ current: { submitOrder } }),
    useTradingFormAtom: () => [formData],
    useActiveTradeInstrumentAtom: () => [
      { mode: 'perp', coin: 'BTC', assetId: 0 },
    ],
  },
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/atoms': {
    useActiveAccount: () => ({ activeAccount: { ready: true } }),
  },
  '@onekeyhq/kit/src/states/jotai/utils/jotaiContextStore': {
    jotaiContextStore: { getStore: () => createStore() },
  },
  '@onekeyhq/kit-bg/src/states/jotai/atoms': {
    EJotaiContextStoreNames: { perps: 'perps' },
    perpsActiveAssetDataAtom: {
      atom: () =>
        atom({
          coin: 'BTC',
          accountAddress,
          leverage: { value: 10, type: 'cross' },
          markPx: '100',
          maxTradeSzs: ['10', '10'],
        }),
    },
    usePerpsAccountLoadingInfoAtom: () => [{ selectAccountLoading: false }],
    perpsActiveAccountAtom: { get: async () => ({ accountAddress }) },
    usePerpsActiveAccountAtom: () => [
      { accountAddress: useContext(AccountAddress) },
    ],
    usePerpsCustomSettingsAtom: () => [{}, jest.fn()],
  },
  '../../../hooks': {
    useOrderConfirm: () => ({ isSubmitting: false, handleConfirm: jest.fn() }),
    useTradingCalculationsForSide: () => ({
      computedSizeForSide: new BigNumber(1),
      orderValue: new BigNumber(100),
    }),
  },
  '../../../hooks/useActiveTradeDisplay': {
    useActiveTradeDisplay: () => ({ baseName: 'BTC' }),
  },
  '../../../hooks/useTradingPrice': {
    useTradingPrice: () => ({ midPriceBN: new BigNumber(100) }),
  },
  '../../../hooks/usePerpsMarketDataFreshness': {
    getCurrentPerpsMarketDataFreshness: () => ({ isReady: marketReady }),
  },
  '../../../PerpsAccountSelectorProviderMirror': {
    PerpsAccountSelectorProviderMirror: Container,
  },
  '../../../PerpsProviderMirror': { PerpsProviderMirror: Container },
  '../../TradingGuardWrapper': { TradingGuardWrapper: Container },
  '../components/LiquidationPriceDisplay': { LiquidationPriceDisplay: Empty },
  './AggressiveLimitPriceWarning': { AggressiveLimitPriceWarning: Empty },
};
Object.entries(mocks).forEach(([path, mock]) => jest.doMock(path, () => mock));
const { showOrderConfirmDialog } =
  require('./OrderConfirmModal') as typeof import('./OrderConfirmModal');

async function openDialog(reviewedForm = formData) {
  showOrderConfirmDialog({
    intl,
    sourcePage: { hostKey: 'test-host', ownerKey: 'test-owner' },
    formData: reviewedForm,
    tradingUiMode: 'simple',
    expectedCoin: 'BTC',
    expectedAccountAddress: accountAddress,
  });
  const view = render(
    <AccountAddress.Provider value={accountAddress}>
      {dialogContent}
    </AccountAddress.Provider>,
  );
  await act(async () => {});
  return view;
}

beforeEach(() => {
  jest.clearAllMocks();
  marketReady = true;
  getReferencePrice.mockResolvedValue('100');
});

it('locks before fetching the quote so rapid confirmations submit only once', async () => {
  const quote = Promise.withResolvers<string>();
  getReferencePrice.mockReturnValueOnce(quote.promise);
  const { getByRole } = await openDialog();
  let pending!: Promise<void>;
  act(() => {
    pending = confirm();
    void confirm();
  });
  expect(getByRole('button').hasAttribute('disabled')).toBe(true);
  expect(submitOrder).not.toHaveBeenCalled();
  await act(async () => {
    quote.resolve('100');
    await pending;
  });
  expect(submitOrder).toHaveBeenCalledTimes(1);
  expect(submitOrder).toHaveBeenCalledWith(
    expect.objectContaining({
      assetId: 0,
      expectedAccountAddress: accountAddress,
      formData,
    }),
  );
});

it('does not submit after the dialog unmounts during quote preparation', async () => {
  const quote = Promise.withResolvers<string>();
  getReferencePrice.mockReturnValueOnce(quote.promise);
  const { unmount } = await openDialog();
  let pending!: Promise<void>;
  act(() => {
    pending = confirm();
  });
  unmount();
  await act(async () => {
    quote.resolve('100');
    await pending;
  });
  expect(submitOrder).not.toHaveBeenCalled();
});

it('does not submit after an account change closes the pending dialog', async () => {
  const quote = Promise.withResolvers<string>();
  getReferencePrice.mockReturnValueOnce(quote.promise);
  const { rerender } = await openDialog();
  let pending!: Promise<void>;
  act(() => {
    pending = confirm();
  });
  rerender(
    <AccountAddress.Provider value="0x2222222222222222222222222222222222222222">
      {dialogContent}
    </AccountAddress.Provider>,
  );
  expect(close).toHaveBeenCalled();
  await act(async () => {
    quote.resolve('100');
    await pending;
  });
  expect(submitOrder).not.toHaveBeenCalled();
});

it('releases the lock after an offline check so the user can retry', async () => {
  const { getByRole } = await openDialog();
  marketReady = false;
  await act(async () => {
    await confirm();
  });
  expect(submitOrder).not.toHaveBeenCalled();
  expect(toastError).toHaveBeenCalledTimes(1);
  expect(getByRole('button').hasAttribute('disabled')).toBe(false);
  marketReady = true;
  await act(async () => {
    await confirm();
  });
  expect(submitOrder).toHaveBeenCalledTimes(1);
});

it('discards a quote received during the exit animation while the dialog is still mounted', async () => {
  const quote = Promise.withResolvers<string>();
  getReferencePrice.mockReturnValueOnce(quote.promise);
  const view = await openDialog();
  let pending!: Promise<void>;
  act(() => {
    pending = confirm();
  });
  startClosing?.();
  expect(view.getByRole('button')).toBeTruthy();
  await act(async () => {
    quote.resolve('85');
    await pending;
  });
  expect(submitOrder).not.toHaveBeenCalled();
});

it.each(['missing', 'failed'])(
  'keeps the dialog open when the current quote is %s',
  async (condition) => {
    await openDialog();
    if (condition === 'missing') getReferencePrice.mockResolvedValue(undefined);
    else getReferencePrice.mockRejectedValue(new Error('Quote unavailable'));
    await act(async () => confirm());
    expect(submitOrder).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledTimes(1);
    getReferencePrice.mockResolvedValue('90');
    await act(async () => confirm());
    expect(submitOrder).toHaveBeenCalledTimes(1);
  },
);
