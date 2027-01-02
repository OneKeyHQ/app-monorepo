/** @jest-environment jsdom */
/* eslint-disable import/first */
// Closes the deposit form while a deposit is on its way and opens it again. The
// form and the hooks that build and send the deposit are the real ones; the
// background, the navigation and the look of the page are stand-ins.
import type { ComponentProps, ReactElement, ReactNode } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';

import type { AutoSizeAmountInput } from '@onekeyhq/kit/src/components/AmountInput/AutoSizeAmountInput';
import type {
  IPerpsDepositSending,
  IPerpsDepositToken,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  OneKeyError,
  OneKeyLocalError,
  PasswordPromptDialogCancel,
  UserCancelFromOutside,
} from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  HYPERLIQUID_DEPOSIT_ADDRESS,
  USDC_TOKEN_INFO,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import { ESwapFetchCancelCause } from '@onekeyhq/shared/types/swap/types';

type ITx = {
  uuid: string;
  encodedTx: object;
  perpsDepositInfo?: { orderId?: string };
};

const PROCESSING = ETranslations.perp_unifold_deposit_processing__title;
const ACCOUNT_1 = {
  accountId: "hd-1--m/44'/60'/0'/0/0",
  indexedAccountId: 'hd-1--0',
  accountAddress: '0xaaaa000000000000000000000000000000000001',
};
const ACCOUNT_2 = {
  accountId: "hd-1--m/44'/60'/0'/0/1",
  indexedAccountId: 'hd-1--1',
  accountAddress: '0xbbbb000000000000000000000000000000000002',
};
const ARB_USDC: IPerpsDepositToken = {
  networkId: 'evm--42161',
  contractAddress: USDC_TOKEN_INFO.address,
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 6,
  networkLogoURI: '',
  balanceParsed: '1000',
  price: '1',
  fiatValue: '1000',
};
const ETH: IPerpsDepositToken = {
  networkId: 'evm--1',
  contractAddress: '',
  symbol: 'ETH',
  name: 'Ethereum',
  decimals: 18,
  networkLogoURI: '',
  isNative: true,
  balanceParsed: '10',
  price: '2000',
  fiatValue: '20000',
};

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

function mockStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  const set = (next: T | ((prev: T) => T)) => {
    value = next instanceof Function ? next(value) : next;
    listeners.forEach((listener) => listener());
  };
  return {
    get: () => value,
    set,
    use: () => {
      const { useSyncExternalStore } =
        jest.requireActual<typeof import('react')>('react');
      const current = useSyncExternalStore(
        (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        () => value,
      );
      return [current, set] as const;
    },
  };
}

// A name that is not listed answers with the fallback.
function mockWithFallback(listed: object, fallback: unknown): object {
  return new Proxy(listed, {
    get: (target, name) => (Reflect.get(target, name) as unknown) ?? fallback,
  });
}
const mockService = (methods: object = {}) =>
  mockWithFallback(methods, async () => undefined);

const mockAccount = mockStore(ACCOUNT_1);
const mockWithdraw = jest.fn();
let mockWithdrawReady = false;
let mockPressKey: (key: string) => void;
let mockAmountInput: ComponentProps<typeof AutoSizeAmountInput>;
const mockFetchMode = jest.fn<Promise<string | undefined>, [string]>();
const mockModeError = jest.fn<void, [string]>();
const mockTokens = mockStore<object>({ tokens: {} });
// What the background notes while it sends a deposit.
const mockSending = mockStore<IPerpsDepositSending[]>([]);
const mockGoBack = jest.fn();
const mockIsFocused = jest.fn();
const mockPushModal = jest.fn();
const mockPrepareTx = jest.fn<Promise<ITx>, [Partial<ITx>]>();
const mockSetFee = jest.fn(
  async (params: { unsignedTx: ITx; feeInfo: object }) => params.unsignedTx,
);
const mockSend = jest.fn<Promise<{ txid: string }>, [{ unsignedTx: ITx }]>();
let mockRouteParams = { actionType: 'deposit' };

const mockQuoteTx = {
  to: '0x3333333333333333333333333333333333333333',
  value: '50000000000000000',
  data: '0xabcd',
};
const quote = (orderId: string) => ({
  orderId,
  tx: mockQuoteTx,
  result: {
    fromTokenInfo: ETH,
    toTokenInfo: ARB_USDC,
    fromAmount: '0.05',
    toAmount: '100',
  },
});
const mockFetchQuote = jest.fn(async () => quote('order-1'));
const mockDepositButton = jest.fn<void, [string | null, boolean]>();
const mockCancelQuote = jest.fn<Promise<void>, []>();
const mockSaveHistory = jest.fn(async () => undefined);
const sentOrderIds = () =>
  mockSend.mock.calls.map(
    ([{ unsignedTx }]) => unsignedTx.perpsDepositInfo?.orderId,
  );
const mockGas = { gasPrice: '1', gasLimit: '21000' };
const mockIntl = { formatMessage: ({ id }: { id: string }) => id };
const mockNavigation = {
  goBack: () => void mockGoBack(),
  isFocused: () => mockIsFocused() as boolean,
  pushModal: (...args: unknown[]) => void mockPushModal(...args),
  push: () => undefined,
};
const mockBackground = mockWithFallback(
  {
    serviceHyperliquid: mockService({ fetchUserAbstraction: mockFetchMode }),
    serviceAccount: mockService({
      getNetworkAccount: async (params: { indexedAccountId?: string }) => {
        const account = [ACCOUNT_1, ACCOUNT_2].find(
          (item) => item.indexedAccountId === params.indexedAccountId,
        );
        return {
          id: account?.accountId,
          addressDetail: { address: account?.accountAddress },
        };
      },
    }),
    serviceNetwork: mockService({
      getGlobalDeriveTypeOfNetwork: async () => 'default',
      getVaultSettings: async () => ({}),
    }),
    serviceSwap: mockService({
      fetchPerpDepositQuote: mockFetchQuote,
      cancelFetchPerpDepositQuote: mockCancelQuote,
      fetchSwapNativeTokenConfig: async () => ({
        networkId: ETH.networkId,
        reserveGas: '0.0001',
      }),
    }),
    serviceWebviewPerp: mockService({
      fetchPerpsDepositTokensFromWalletTokenList: async () => ({ tokens: [] }),
    }),
    serviceHistory: mockService({ saveSendConfirmHistoryTxs: mockSaveHistory }),
    serviceGas: mockService({
      buildEstimateFeeParams: async (params: ITx) => params,
      estimateFee: async () => ({
        common: { feeDecimals: 9, nativeDecimals: 18, nativeSymbol: 'ETH' },
        gas: [mockGas],
      }),
    }),
    serviceSend: mockService({
      prepareSendConfirmUnsignedTx: (params: Partial<ITx>) =>
        mockPrepareTx(params),
      updateUnsignedTx: (params: { unsignedTx: ITx; feeInfo: object }) =>
        mockSetFee(params),
      signAndSendTransaction: (params: { unsignedTx: ITx }) => mockSend(params),
      buildDecodedTx: async () => ({}),
    }),
  },
  mockService(),
);

jest.mock('react-intl', () => ({
  createIntl:
    jest.requireActual<typeof import('react-intl')>('react-intl').createIntl,
  useIntl: () => mockIntl,
}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual<object>('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: mockRouteParams }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('@onekeyhq/components', () => {
  const { createElement, useMemo } =
    jest.requireActual<typeof import('react')>('react');
  const Box = ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children);
  const Button = (props: {
    testID?: string;
    disabled?: boolean;
    loading?: boolean;
    onPress?: () => unknown;
    children?: ReactNode;
  }) =>
    createElement(
      'button',
      {
        type: 'button',
        'data-testid': props.testID,
        // Record each commit, including states replaced by a passive effect.
        ref: (node: HTMLButtonElement | null) => {
          if (
            node &&
            (props.testID === 'perp-btn' ||
              props.testID === 'perp-native-amount-cta')
          ) {
            mockDepositButton(node.textContent, node.disabled);
          }
        },
        // As the real button: a loading one takes no press.
        disabled: Boolean(props.disabled || props.loading),
        // The app reports a press that fails.
        onClick: () => {
          void Promise.resolve(props.onPress?.()).catch(() => undefined);
        },
      },
      props.children,
    );
  return mockWithFallback(
    {
      Button,
      IconButton: Button,
      Haptics: { warning: jest.fn() },
      PageHeader: ({ headerRight }: { headerRight: () => ReactNode }) =>
        headerRight(),
      Dialog: {
        Header: Box,
        Footer: (props: { extraContent: ReactNode }) => props.extraContent,
      },
      Page: Object.assign(
        ({ children }: { children?: ReactNode }) => children,
        {
          Body: Box,
        },
      ),
      Toast: { success: jest.fn(), error: jest.fn(), message: jest.fn() },
      useMedia: () => ({ gtMd: false, md: true }),
      useSafeAreaInsets: () => ({ bottom: 0 }),
      isNativeTablet: () => false,
      rootNavigationRef: { current: null },
      getCurrentVisibilityState: () => true,
      onVisibilityStateChange: () => () => undefined,
      useNetInfo: () => ({ isRawInternetReachable: true }),
      useDeferredPromise: () =>
        useMemo(
          () => ({
            promise: Promise.resolve(),
            resolve: () => undefined,
            reset: () => undefined,
          }),
          [],
        ),
    },
    Box,
  );
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  get default() {
    return mockBackground;
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  perpsActiveAccountAtom: { get: async () => mockAccount.get() },
  usePerpsActiveAccountAtom: () => mockAccount.use(),
  usePerpsAbstractionModeAtom: () => [
    mockWithdrawReady
      ? {
          accountAddress: mockAccount.get().accountAddress,
          mode: 'disabled',
          source: 'live',
        }
      : undefined,
  ],
  usePerpsDepositTokensAtom: () => mockTokens.use(),
  usePerpsDepositSendingAtom: () => mockSending.use(),
  usePerpsDepositOrderAtom: () => [{ orders: [] }, jest.fn()],
  usePerpsComputedAccountValueAtom: () => [{ availableUsdc: '500' }],
  usePerpsAccountLoadingInfoAtom: () => [{ selectAccountLoading: false }],
  usePerpsCustomSettingsAtom: () => [{}, jest.fn()],
  useDevSettingsPersistAtom: () => [{ enabled: false, settings: {} }],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd' } }],
  getDevSettingsNewConfirmLayout: () => false,
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock(
  '@onekeyhq/kit/src/components/AmountInput/AutoSizeAmountInput',
  () => {
    const { createElement } =
      jest.requireActual<typeof import('react')>('react');
    return {
      AutoSizeAmountInput: (props: typeof mockAmountInput) => {
        mockAmountInput = props;
        const input = createElement('input', {
          'data-testid': 'amount',
          value: props.value,
          disabled: !props.inputProps?.editable,
          onChange: (event: { target: { value: string } }) =>
            props.onChange?.(event.target.value),
        });
        return (
          <>
            {input}
            {props.extraContent}
          </>
        );
      },
    };
  },
);
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountKeypadKeys: (props: { onKeyPress: typeof mockPressKey }) => {
    mockPressKey = props.onKeyPress;
    return null;
  },
  AmountKeypadShortcut: jest.requireMock<typeof import('@onekeyhq/components')>(
    '@onekeyhq/components',
  ).Button,
  AmountKeypadPanel: (props: {
    showAction: boolean;
    action: ReactNode;
    shortcuts: ReactNode;
    children: ReactNode;
  }) => (
    <>
      {props.children}
      {props.showAction ? props.action : props.shortcuts}
    </>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions',
  () => ({
    useHyperliquidActions: () => ({ current: { withdraw: mockWithdraw } }),
  }),
);
jest.mock('@onekeyhq/kit/src/views/Earn/earnWindowReturn', () => ({
  captureEarnWindowReturnOnSend: () => undefined,
}));
jest.mock('@onekeyhq/shared/src/keyboard', () => ({
  dismissKeyboardWithDelay: async () => undefined,
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { error: { log: (message: string) => mockModeError(message) } },
    perp: { deposit: { perpDepositInitiate: () => undefined } },
  },
}));
jest.mock('../../../PerpsAccountSelectorProviderMirror', () => ({
  PerpsAccountSelectorProviderMirror: (props: { children: ReactNode }) =>
    props.children,
}));
jest.mock('../../../PerpsProviderMirror', () => ({
  PerpsProviderMirror: (props: { children: ReactNode }) => props.children,
}));
jest.mock('../../../utils/preloadPerpsDepositSelectTokenModal', () => ({
  preloadPerpsDepositSelectTokenModal: async () => undefined,
}));
jest.mock('../inputs/TradingFormInput', () => ({}));
jest.mock('./DepositTokenSelectionContent', () => ({}));
jest.mock('./useUsdcWithdrawRouting', () => ({
  useUsdcWithdrawRouting: () => ({
    withdrawRoute: 'bridge',
    isWithdrawRouteReady: mockWithdrawReady,
    withdrawDestinationId: 'arbitrum',
    withdrawDestinations: [],
    refreshWithdrawRoute: () => undefined,
    retryWithdrawRoute: async () => true,
  }),
}));

import usePerpDeposit from '../../../hooks/usePerpDeposit';

import MobileDepositWithdrawModal, {
  showDepositWithdrawDialog,
} from './DepositWithdrawModal';

// Long enough for the quote and every awaited step.
async function settle(ms = 1000) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

async function openForm(entry: 'page' | 'dialog' = 'page') {
  let element = <MobileDepositWithdrawModal />;
  if (entry === 'dialog') {
    const show = (dialog: { renderContent: ReactElement }) => {
      element = dialog.renderContent;
      return { close: async () => undefined };
    };
    await showDepositWithdrawDialog(
      { actionType: 'deposit' },
      { show } as unknown as Parameters<typeof showDepositWithdrawDialog>[1],
      mockIntl as unknown as Parameters<typeof showDepositWithdrawDialog>[2],
    );
  }
  const form = render(element);
  await settle();
  // The page and the dialog on a computer, or the keypad on a phone.
  const button = () =>
    (form.queryByTestId('perp-btn') ??
      form.queryByTestId('perp-native-amount-cta')) as HTMLButtonElement | null;
  const press = async () => {
    const deposit = button();
    if (deposit) fireEvent.click(deposit);
    await settle(0);
  };
  const enterAmount = async (value: string) => {
    fireEvent.change(form.getByTestId('amount'), { target: { value } });
    await settle();
  };
  return {
    text: () => button()?.textContent,
    fillPercent: async (percent: number) => {
      fireEvent.click(form.getByTestId(`perp-dw-shortcut-${percent}`));
      await settle();
    },
    amount: () => (form.getByTestId('amount') as HTMLInputElement).value,
    openHistory: () => {
      fireEvent.click(form.getByTestId('perp-deposit-withdraw-history'));
      expect(mockPushModal).toHaveBeenCalledTimes(1);
      mockIsFocused.mockReturnValue(false);
    },
    press,
    enterAmount,
    deposit: async () => {
      await enterAmount('100');
      await press();
    },
    close: async () => {
      form.unmount();
      await settle(0);
    },
  };
}

const useToken = (token: IPerpsDepositToken) =>
  mockTokens.set({
    tokens: { [token.networkId]: [token] },
    defaultTokens: [token],
    currentPerpsDepositSelectedToken: token,
  });

const refreshSelectedToken = (token: IPerpsDepositToken) =>
  act(() =>
    mockTokens.set((prev) => ({
      ...prev,
      currentPerpsDepositSelectedToken: token,
    })),
  );

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  // The form logs a deposit that fails.
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockRouteParams = { actionType: 'deposit' };
  mockWithdrawReady = false;
  mockAccount.set(ACCOUNT_1);
  mockFetchMode.mockReset().mockResolvedValue(undefined);
  mockSending.set([]);
  mockIsFocused.mockReturnValue(true);
  mockCancelQuote.mockReset().mockResolvedValue(undefined);
  mockPrepareTx.mockReset().mockImplementation(async (params) => ({
    uuid: 'tx',
    encodedTx: { value: '0x1', data: '0x' },
    perpsDepositInfo: params.perpsDepositInfo,
  }));
  mockSend.mockReset().mockResolvedValue({ txid: '0x1' });
});
afterEach(() => {
  cleanup();
  platformEnv.isNative = false;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it.each([
  ['address', { ...ACCOUNT_1, accountAddress: ACCOUNT_2.accountAddress }],
  ['account ID', { ...ACCOUNT_2, accountAddress: ACCOUNT_1.accountAddress }],
] as const)(
  'starts a new withdrawal amount when the %s changes',
  async (_, next) => {
    platformEnv.isNative = true;
    mockRouteParams = { actionType: 'withdraw' };
    mockWithdrawReady = true;
    const form = await openForm();
    await form.enterAmount('37');
    act(() =>
      mockAccount.set({
        ...ACCOUNT_1,
        accountAddress: ACCOUNT_1.accountAddress.toUpperCase(),
      }),
    );
    await settle();
    expect(form.amount()).toBe('37');

    act(() => mockAccount.set(next));
    await settle();
    expect(form.amount()).toBe('');
    await form.press();
    expect(mockWithdraw).not.toHaveBeenCalled();

    await form.enterAmount('16');
    await form.press();
    expect(mockWithdraw).toHaveBeenCalledTimes(1);
    expect(mockWithdraw).toHaveBeenCalledWith(
      expect.objectContaining({
        userAccountId: next.accountId,
        userAddress: next.accountAddress,
        amount: '16',
      }),
    );
  },
);

it('discards pending withdrawal keys when the account changes in the same render', async () => {
  platformEnv.isNative = true;
  mockRouteParams = { actionType: 'withdraw' };
  mockWithdrawReady = true;
  const form = await openForm();
  const pressForFirstAccount = mockPressKey;
  act(() => {
    pressForFirstAccount('3');
    mockAccount.set(ACCOUNT_2);
  });
  await settle();
  expect(form.amount()).toBe('');
  act(() => {
    pressForFirstAccount('7');
    mockPressKey('1');
    mockPressKey('6');
  });
  expect(form.amount()).toBe('16');
  await form.press();
  expect(mockWithdraw).toHaveBeenCalledWith(
    expect.objectContaining({
      userAccountId: ACCOUNT_2.accountId,
      amount: '16',
    }),
  );
});

it('logs a failed withdrawal mode refresh without the account and lets the user retry', async () => {
  mockRouteParams = { actionType: 'withdraw' };
  mockFetchMode.mockRejectedValueOnce(new TypeError(ACCOUNT_1.accountAddress));
  const form = await openForm();
  expect(mockModeError.mock.calls).toEqual([
    ['Perps withdrawal mode refresh failed (TypeError)'],
  ]);
  expect(form.text()).toBe(ETranslations.global_retry);
  await form.press();
  expect(mockFetchMode).toHaveBeenCalledTimes(2);
  expect(mockModeError).toHaveBeenCalledTimes(1);
  expect(mockSend).not.toHaveBeenCalled();
});

describe('a deposit through a swap', () => {
  beforeEach(() => useToken(ETH));

  it('fits long native deposit amounts and keeps the token suffix and keypad', async () => {
    platformEnv.isNative = true;
    useToken({ ...ETH, price: '1999.87' });
    const form = await openForm();
    await form.enterAmount('200');
    act(() => mockAmountInput.valueProps?.onPress?.());
    expect(form.amount()).toBe('0.100006500422527464');
    expect(mockAmountInput).toMatchObject({
      autoSize: true,
      maxFontSize: 48,
      tokenSymbol: 'ETH',
    });
    act(() => mockPressKey('backspace'));
    expect(form.amount()).toBe('0.10000650042252746');
  });

  it('still reserves gas and rounds down in USD for swap shortcuts', async () => {
    platformEnv.isNative = true;
    useToken({ ...ETH, price: '1999.87', balanceParsed: '0.01' });
    const form = await openForm();
    await form.fillPercent(50);
    expect(form.amount()).toBe('9.89');
  });

  it.each([false, true])(
    'keeps the button fetching from debounce to response and allows retry (native: %s)',
    async (isNative) => {
      platformEnv.isNative = isNative;
      const form = await openForm();
      const pending = createDeferred<ReturnType<typeof quote>>();
      mockFetchQuote.mockReturnValueOnce(pending.promise);
      mockDepositButton.mockClear();

      await form.enterAmount('100');
      expect(mockFetchQuote).toHaveBeenCalledTimes(1);
      expect(mockDepositButton).toHaveBeenCalled();
      for (const state of mockDepositButton.mock.calls) {
        expect(state).toEqual([
          ETranslations.swap_page_button_fetching_quotes,
          true,
        ]);
      }

      pending.reject(
        new OneKeyError({
          message: 'perp deposit quote cancel',
          data: { cause: ESwapFetchCancelCause.SWAP_PERP_DEPOSIT_QUOTE_CANCEL },
        }),
      );
      await settle();
      expect(form.text()).toBe(ETranslations.swap_page_button_refresh_quotes);
      await form.press();
      expect(mockFetchQuote).toHaveBeenCalledTimes(2);
      expect(mockSend).not.toHaveBeenCalled();
      await form.press();
      expect(sentOrderIds()).toEqual(['order-1']);
    },
  );

  it.each([
    ['built', 'page'],
    ['sent', 'page'],
    ['sent', 'dialog'],
  ] as const)(
    'takes no second one while the first is being %s (%s)',
    async (stage, entry) => {
      const build = createDeferred<ITx>();
      const send = createDeferred<{ txid: string }>();
      const first = await openForm(entry);
      if (stage === 'built') mockPrepareTx.mockReturnValueOnce(build.promise);
      mockSend.mockReturnValueOnce(send.promise);
      await first.deposit();
      expect(mockSend).toHaveBeenCalledTimes(stage === 'sent' ? 1 : 0);
      await first.close();

      const second = await openForm(entry);
      expect(second.text()).toBe(PROCESSING);
      await second.deposit();
      build.resolve({ uuid: 'tx', encodedTx: {} });
      send.resolve({ txid: '0x1' });
      await settle();
      expect(mockSend).toHaveBeenCalledTimes(1);

      expect(second.text()).not.toBe(PROCESSING);
      await second.deposit();
      expect(mockSend).toHaveBeenCalledTimes(2);
    },
  );

  it.each([
    ['cannot be built', new OneKeyLocalError('no fee')],
    ['is rejected in the app', new PasswordPromptDialogCancel()],
    ['is rejected on the device', new UserCancelFromOutside()],
    ['times out', new OneKeyLocalError('timeout of 10000ms exceeded')],
  ])('takes the next one at once when the first %s', async (end, error) => {
    const failing = createDeferred<never>();
    const failsToBuild = end === 'cannot be built';
    const first = await openForm();
    (failsToBuild ? mockPrepareTx : mockSend).mockReturnValueOnce(
      failing.promise,
    );
    await first.deposit();
    await first.close();

    const second = await openForm();
    expect(second.text()).toBe(PROCESSING);
    failing.reject(error);
    await settle();
    expect(second.text()).not.toBe(PROCESSING);
    await second.deposit();
    expect(mockSend).toHaveBeenCalledTimes(failsToBuild ? 1 : 2);
  });

  // Closing is a stand-in here, so the form never gets to unmount.
  it.each(['page', 'dialog'] as const)(
    'takes no other press while its form closes (%s)',
    async (entry) => {
      const form = await openForm(entry);
      await form.deposit();
      for (let count = 0; count < 5; count += 1) {
        await form.press();
        await settle();
      }
      expect(mockSend).toHaveBeenCalledTimes(1);
    },
  );

  async function openHistoryDuringSend() {
    const send = createDeferred<{ txid: string }>();
    mockSend.mockReturnValueOnce(send.promise);
    const form = await openForm();
    await form.deposit();
    expect(form.amount()).toBe('100');
    expect(sentOrderIds()).toEqual(['order-1']);
    form.openHistory();
    return { form, send };
  }

  it('preserves the pending quote in another window when a deposit succeeds under History', async () => {
    const { send } = await openHistoryDuringSend();
    const pending = createDeferred<ReturnType<typeof quote>>();
    mockFetchQuote.mockImplementationOnce(() => {
      // ServiceSwap has one controller for the latest request across windows.
      mockCancelQuote.mockImplementationOnce(async () => {
        pending.reject(
          new OneKeyError({
            message: 'perp deposit quote cancel',
            data: {
              cause: ESwapFetchCancelCause.SWAP_PERP_DEPOSIT_QUOTE_CANCEL,
            },
          }),
        );
      });
      return pending.promise;
    });
    const other = renderHook(() =>
      usePerpDeposit(
        '0.05',
        'deposit',
        ACCOUNT_2.indexedAccountId,
        ACCOUNT_2.accountId,
        ETH,
        true,
      ),
    );
    await settle();
    expect(mockFetchQuote).toHaveBeenLastCalledWith(
      expect.objectContaining({
        receivingAddress: ACCOUNT_2.accountAddress,
      }),
    );
    expect(other.result.current.perpDepositQuoteLoading).toBe(true);
    mockCancelQuote.mockClear();

    send.resolve({ txid: '0x1' });
    await settle();
    pending.resolve(quote('window-b'));
    await settle();
    expect(other.result.current).toMatchObject({
      checkRefreshQuote: false,
      perpDepositQuote: { orderId: 'window-b' },
      perpDepositQuoteLoading: false,
    });
    expect(mockCancelQuote).not.toHaveBeenCalled();
  });

  it('ignores a late refresh from before the History reset', async () => {
    const { form, send } = await openHistoryDuringSend();
    const late = createDeferred<ReturnType<typeof quote>>();
    mockFetchQuote.mockReturnValueOnce(late.promise);
    act(() => useToken({ ...ETH }));
    await settle();
    expect(mockFetchQuote).toHaveBeenCalledTimes(2);

    send.resolve({ txid: '0x1' });
    await settle();
    mockIsFocused.mockReturnValue(true);
    expect(form.amount()).toBe('');
    await form.press();
    expect(sentOrderIds()).toEqual(['order-1']);

    mockFetchQuote.mockResolvedValueOnce(quote('new-order'));
    await form.enterAmount('100');
    late.resolve(quote('late-order'));
    await settle();
    await form.press();
    expect(sentOrderIds()).toEqual(['order-1', 'new-order']);
  });

  it('still cancels a new request when the user clears the amount after History', async () => {
    const { form, send } = await openHistoryDuringSend();
    send.resolve({ txid: '0x1' });
    await settle();
    mockIsFocused.mockReturnValue(true);
    const pending = createDeferred<ReturnType<typeof quote>>();
    mockFetchQuote.mockReturnValueOnce(pending.promise);
    await form.enterAmount('100');
    expect(mockFetchQuote).toHaveBeenCalledTimes(2);
    mockCancelQuote.mockClear();
    await form.enterAmount('');
    expect(mockCancelQuote).toHaveBeenCalledTimes(1);
    pending.resolve(quote('cancelled-order'));
    await settle();
    mockFetchQuote.mockResolvedValueOnce(quote('order-2'));
    await form.deposit();
    expect(sentOrderIds()).toEqual(['order-1', 'order-2']);
  });

  it.each([false, true])(
    'requires a new quote after a deposit succeeds under History (native: %s)',
    async (isNative) => {
      platformEnv.isNative = isNative;
      const { form, send } = await openHistoryDuringSend();
      send.resolve({ txid: '0x1' });
      await settle();
      expect(mockGoBack).not.toHaveBeenCalled();

      mockIsFocused.mockReturnValue(true);
      await form.press();
      expect(mockFetchQuote).toHaveBeenCalledTimes(1);
      expect(sentOrderIds()).toEqual(['order-1']);
      expect(form.amount()).toBe('');

      mockFetchQuote.mockResolvedValueOnce(quote('order-2'));
      await form.deposit();
      expect(sentOrderIds()).toEqual(['order-1', 'order-2']);
    },
  );

  it.each([
    ['send fails', new OneKeyLocalError('send failed')],
    ['user cancels', new PasswordPromptDialogCancel()],
    ['device rejects', new UserCancelFromOutside()],
  ] as const)(
    'keeps the amount for retry when the %s under History',
    async (_, error) => {
      const { form, send } = await openHistoryDuringSend();
      send.reject(error);
      await settle();

      mockIsFocused.mockReturnValue(true);
      expect(form.amount()).toBe('100');
      await form.press();
      expect(sentOrderIds()).toEqual(['order-1', 'order-1']);
      expect(mockSaveHistory).toHaveBeenCalledTimes(1);
    },
  );

  it('discards a repeated order even if saving the sent transaction failed', async () => {
    const { form, send } = await openHistoryDuringSend();
    mockSaveHistory.mockRejectedValueOnce(new OneKeyLocalError('save failed'));
    send.resolve({ txid: '0x1' });
    await settle();
    mockIsFocused.mockReturnValue(true);
    expect(form.amount()).toBe('');
    // Re-entering the same amount gets the same order back from the service.
    await form.deposit();
    expect(form.text()).toBe(ETranslations.swap_page_button_refresh_quotes);
    expect(sentOrderIds()).toEqual(['order-1']);
  });

  it('does not clear the next account when the first deposit finishes', async () => {
    const { form, send } = await openHistoryDuringSend();
    mockFetchQuote.mockResolvedValueOnce(quote('order-2'));
    act(() => mockAccount.set(ACCOUNT_2));
    await settle();
    expect(form.amount()).toBe('100');
    send.resolve({ txid: '0x1' });
    await settle();
    mockIsFocused.mockReturnValue(true);
    expect(form.amount()).toBe('100');
    await form.press();
    expect(sentOrderIds()).toEqual(['order-1', 'order-2']);
    expect(
      mockSend.mock.lastCall?.[0].unsignedTx.perpsDepositInfo,
    ).toMatchObject({
      receiverAddress: ACCOUNT_2.accountAddress,
    });
  });

  it('locks neither another account nor a withdrawal', async () => {
    const send = createDeferred<{ txid: string }>();
    mockSend.mockReturnValueOnce(send.promise);
    const first = await openForm();
    await first.deposit();
    await first.close();

    mockRouteParams = { actionType: 'withdraw' };
    const withdrawal = await openForm();
    expect(withdrawal.text()).toBeDefined();
    expect(withdrawal.text()).not.toBe(PROCESSING);
    await withdrawal.close();

    mockRouteParams = { actionType: 'deposit' };
    mockAccount.set(ACCOUNT_2);
    const other = await openForm();
    await other.deposit();
    expect(mockSend).toHaveBeenCalledTimes(2);
    send.resolve({ txid: '0x1' });
    await settle();
  });

  it('goes to the background with what its order and message need', async () => {
    const form = await openForm();
    await form.deposit();
    expect(mockSend.mock.calls[0][0].unsignedTx.perpsDepositInfo).toEqual(
      expect.objectContaining({
        receiverAddress: ACCOUNT_1.accountAddress,
        accountId: ACCOUNT_1.accountId,
        indexedAccountId: ACCOUNT_1.indexedAccountId,
        token: expect.objectContaining({ symbol: 'ETH' }),
        fromAmount: '0.05',
        amount: '100',
        orderId: 'order-1',
        isArbUSDCOrder: false,
      }),
    );
  });

  // Holds without the notes too, as its counterpart for USDC below: what is
  // sent is not theirs to change.
  it('sends the transaction and the fee of its quote once', async () => {
    const form = await openForm();
    await form.deposit();
    const from = { accountId: ACCOUNT_1.accountId, networkId: 'evm--1' };
    expect(mockPrepareTx).toHaveBeenLastCalledWith(
      expect.objectContaining({
        ...from,
        encodedTx: {
          ...mockQuoteTx,
          value: '0xb1a2bc2ec50000',
          from: ACCOUNT_1.accountAddress,
        },
      }),
    );
    const unsignedTx = await mockPrepareTx.mock.results.at(-1)?.value;
    expect(mockSetFee.mock.lastCall?.[0]).toMatchObject({
      ...from,
      unsignedTx,
      feeInfo: { gas: mockGas },
    });
    expect(mockSend.mock.calls).toEqual([
      [{ ...from, unsignedTx, signOnly: false }],
    ]);
  });

  it('closes its own form when it is sent, and no other page', async () => {
    const send = createDeferred<{ txid: string }>();
    mockSend.mockReturnValueOnce(send.promise);
    const first = await openForm();
    await first.deposit();
    await first.close();
    mockIsFocused.mockReturnValue(false);
    send.resolve({ txid: '0x1' });
    await settle();
    expect(mockGoBack).not.toHaveBeenCalled();

    mockIsFocused.mockReturnValue(true);
    const second = await openForm();
    await second.deposit();
    await settle();
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });
});

describe('a direct USDC deposit', () => {
  beforeEach(() => useToken(ARB_USDC));

  it('checks the transferable USDC balance after typing USD and switching units', async () => {
    platformEnv.isNative = true;
    const token = { ...ARB_USDC, balanceParsed: '5.000530', price: '0.999894' };
    useToken(token);
    const form = await openForm();
    act(() => mockPressKey('5'));
    expect(mockAmountInput.valueProps?.value).toBe('5.00053');
    expect(form.text()).toBe(ETranslations.perp_trade_deposit);

    act(() => mockAmountInput.valueProps?.onPress?.());
    expect(form.amount()).toBe('5.00053');
    expect(form.text()).toBe(ETranslations.perp_trade_deposit);
    act(() => mockAmountInput.valueProps?.onPress?.());

    refreshSelectedToken({ ...token, balanceParsed: '5.000529' });
    await form.press();
    expect(mockPrepareTx).not.toHaveBeenCalled();

    refreshSelectedToken(token);
    await form.press();
    expect(mockPrepareTx).toHaveBeenCalledWith(
      expect.objectContaining({
        transfersInfo: [expect.objectContaining({ amount: '5.00053' })],
        perpsDepositInfo: expect.objectContaining({
          fromAmount: '5.00053',
          amount: '5.00053',
        }),
      }),
    );
  });

  it.each([
    [25, '20', '0.999'],
    [50, '10', '1.001'],
    [50, '10.000001', '0.999894'],
    [100, '5', '0.999'],
  ] as const)(
    'previews and confirms 5 USDC for %i%% of %s at $%s',
    async (percent, balanceParsed, price) => {
      platformEnv.isNative = true;
      const token = { ...ARB_USDC, balanceParsed, price };
      useToken(token);
      const form = await openForm();
      await form.fillPercent(percent);
      expect(mockAmountInput.valueProps?.value).toBe('5');
      refreshSelectedToken({ ...token, price: '1.003' });
      expect(form.amount()).toBe('5.02');
      act(() => mockAmountInput.valueProps?.onPress?.());
      expect(form.amount()).toBe('5');
      await form.press();
      expect(mockPrepareTx).toHaveBeenCalledWith(
        expect.objectContaining({
          transfersInfo: [expect.objectContaining({ amount: '5' })],
          perpsDepositInfo: expect.objectContaining({
            fromAmount: '5',
            amount: '5',
          }),
        }),
      );
      expect(mockSend).not.toHaveBeenCalled();
    },
  );

  it.each([
    [25, '20', '5', '.', '5.5'],
    [50, '10.2', '5.1', '', '5.15'],
  ] as const)(
    'keeps the USD keypad editable after %i%% of %s USDC',
    async (percent, balanceParsed, draft, decimal, edited) => {
      platformEnv.isNative = true;
      useToken({ ...ARB_USDC, balanceParsed });
      const form = await openForm();
      await form.fillPercent(percent);
      expect(form.amount()).toBe(draft);
      if (decimal) act(() => mockPressKey(decimal));
      act(() => mockPressKey('5'));
      expect(form.amount()).toBe(edited);
      expect(mockAmountInput.valueProps?.value).toBe(edited);
      act(() => mockPressKey('backspace'));
      expect(form.amount()).toBe(draft + decimal);
    },
  );

  it('confirms the exact unedited balance after USD Max loses its price', async () => {
    platformEnv.isNative = true;
    const token = { ...ARB_USDC, balanceParsed: '10.246912', price: '1.003' };
    useToken(token);
    const form = await openForm();
    await form.fillPercent(100);
    expect(form.amount()).toBe('10.28');

    refreshSelectedToken({ ...token, price: '1.005' });
    expect(form.amount()).toBe('10.30');
    refreshSelectedToken({
      ...token,
      balanceParsed: '0',
      fiatValue: '0',
      price: undefined,
    });
    expect(form.amount()).toBe('10.30');
    refreshSelectedToken(token);
    expect(mockAmountInput.valueProps?.value).toBe(token.balanceParsed);

    refreshSelectedToken({ ...token, price: undefined });
    expect(form.amount()).toBe('10.28');
    await form.press();
    expect(mockPrepareTx).not.toHaveBeenCalled();

    refreshSelectedToken(token);
    await form.press();
    expect(mockPrepareTx).toHaveBeenCalledWith(
      expect.objectContaining({
        transfersInfo: [
          expect.objectContaining({ amount: token.balanceParsed }),
        ],
      }),
    );
  });

  it.each([
    ['10.246912', '10.28', '10.2', undefined, '10.169491'],
    ['100.246912', '100.55', '100.5', '0', '100.199401'],
  ] as const)(
    'waits for a price after editing native USD Max for %s USDC',
    async (balanceParsed, max, edited, missingPrice, amount) => {
      platformEnv.isNative = true;
      const token = { ...ARB_USDC, balanceParsed, price: '1.003' };
      useToken(token);
      const form = await openForm();
      await form.fillPercent(100);
      expect(form.amount()).toBe(max);

      refreshSelectedToken({ ...token, price: missingPrice });
      expect(form.amount()).toBe(max);
      act(() => mockPressKey('backspace'));
      expect(form.amount()).toBe(edited);
      expect(screen.queryByTestId('perp-btn-buy')).toBeNull();
      expect(screen.queryByTestId('perp-deposit-insufficient')).toBeNull();
      expect(screen.getByText('--')).toBeTruthy();
      await form.press();
      expect(mockPrepareTx).not.toHaveBeenCalled();

      refreshSelectedToken(token);
      expect(form.amount()).toBe(edited);
      expect(mockAmountInput.valueProps?.value).toBe(amount);
      await form.press();
      expect(mockPrepareTx).toHaveBeenCalledWith(
        expect.objectContaining({
          transfersInfo: [expect.objectContaining({ amount })],
          perpsDepositInfo: expect.objectContaining({
            fromAmount: amount,
            amount,
          }),
        }),
      );
    },
  );

  it.each(['page', 'dialog'] as const)(
    'keeps USD Max editable on the web and desktop %s while the price is missing',
    async (entry) => {
      const token = { ...ARB_USDC, balanceParsed: '10.246912', price: '1.003' };
      useToken(token);
      const form = await openForm(entry);
      fireEvent.click(screen.getByTestId('perp-deposit-token-max'));
      expect(form.amount()).toBe('10.28');
      refreshSelectedToken({ ...token, price: undefined });
      expect(form.amount()).toBe('10.28');
      // Repeating Max while price is unavailable must keep the existing USD draft.
      fireEvent.click(screen.getByTestId('perp-deposit-token-max'));
      expect(form.amount()).toBe('10.28');
      await form.enterAmount('10.2');
      expect(form.amount()).toBe('10.2');
      expect(screen.getByTestId('perp-btn')).toHaveProperty('disabled', true);

      refreshSelectedToken(token);
      expect(mockAmountInput.valueProps?.value).toBe('10.169491');
      expect(screen.getByTestId('perp-btn')).toHaveProperty('disabled', false);
    },
  );

  it('ignores USD direct deposit shortcuts while token price is unavailable', async () => {
    platformEnv.isNative = true;
    const token = { ...ARB_USDC, balanceParsed: '10.246912', price: '1.003' };
    useToken({ ...token, price: undefined });
    const form = await openForm();
    await form.fillPercent(100);
    expect(form.amount()).toBe('');
    expect(mockAmountInput.valueProps?.value).toBe('0.00');

    refreshSelectedToken(token);
    expect(form.amount()).toBe('');
    expect(mockAmountInput.valueProps?.value).toBe('0.00');
  });

  it('keeps the last USD display after switching from a typed token amount', async () => {
    const token = { ...ARB_USDC, price: '1.003' };
    useToken(token);
    const form = await openForm();
    act(() => mockAmountInput.valueProps?.onPress?.());
    await form.enterAmount('5.123456');
    act(() => mockAmountInput.valueProps?.onPress?.());
    expect(form.amount()).toBe('5.14');
    refreshSelectedToken({ ...token, price: undefined });
    expect(form.amount()).toBe('5.14');
    expect(mockAmountInput.reversible).toBe(false);
    expect(mockAmountInput.valueProps?.onPress).toBeUndefined();
    expect(mockAmountInput.valueProps?.value).toBe('0.00');

    refreshSelectedToken(token);
    expect(mockAmountInput.valueProps?.value).toBe('5.123456');
  });

  it('keeps a USD share editable when its price disappears', async () => {
    platformEnv.isNative = true;
    const token = { ...ARB_USDC, balanceParsed: '10.246912' };
    useToken(token);
    const form = await openForm();
    await form.fillPercent(50);
    expect(form.amount()).toBe('5.12');

    refreshSelectedToken({ ...token, price: undefined });
    expect(mockAmountInput.reversible).toBe(false);
    await form.press();
    expect(mockPrepareTx).not.toHaveBeenCalled();
    act(() => mockPressKey('backspace'));
    expect(form.amount()).toBe('5.1');

    refreshSelectedToken(token);
    expect(mockAmountInput.valueProps?.value).toBe('5.1');
  });

  it('keeps the last USD display and recovers the exact unedited share', async () => {
    platformEnv.isNative = true;
    const token = { ...ARB_USDC, balanceParsed: '10.246912' };
    useToken(token);
    const form = await openForm();
    await form.fillPercent(50);
    refreshSelectedToken({ ...token, price: '1.003' });
    expect(form.amount()).toBe('5.14');
    refreshSelectedToken({ ...token, price: undefined });
    expect(form.amount()).toBe('5.14');
    refreshSelectedToken(token);
    expect(form.amount()).toBe('5.12');
    expect(mockAmountInput.valueProps?.value).toBe('5.123456');
  });

  it('keeps a share under the direct minimum ineligible even when it displays $5', async () => {
    platformEnv.isNative = true;
    useToken({ ...ARB_USDC, balanceParsed: '9.999999' });
    const form = await openForm();
    await form.fillPercent(50);
    expect(form.amount()).toBe('5');
    expect(mockAmountInput.valueProps?.value).toBe('4.999999');
    await form.press();
    expect(mockPrepareTx).not.toHaveBeenCalled();
  });

  it('rechecks the balance after a shortcut and accepts a new USD edit', async () => {
    platformEnv.isNative = true;
    const token = { ...ARB_USDC, balanceParsed: '100', price: '0.999' };
    useToken(token);
    const form = await openForm();
    await form.fillPercent(25);
    expect(mockAmountInput.valueProps?.value).toBe('25');
    refreshSelectedToken({ ...token, balanceParsed: '24.999999' });
    await form.press();
    expect(mockPrepareTx).not.toHaveBeenCalled();
    await form.enterAmount('4.99');
    expect(mockAmountInput.valueProps?.value).toBe('4.994994');
    await form.press();
    expect(mockPrepareTx).not.toHaveBeenCalled();
  });

  it('leaves nothing behind when its confirm page is left unconfirmed', async () => {
    const form = await openForm();
    await form.deposit();
    expect(mockPushModal).toHaveBeenCalledTimes(1);
    expect(form.text()).not.toBe(PROCESSING);
    await form.deposit();
    expect(mockPushModal).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['computer', false],
    ['phone', true],
  ])(
    'takes no second one while the first is being sent (%s)',
    async (_name, isNative) => {
      platformEnv.isNative = isNative;
      const first = await openForm();
      act(() =>
        mockSending.set([
          {
            id: '1',
            receiverAddress: ACCOUNT_1.accountAddress,
            startedAt: Date.now(),
          },
        ]),
      );
      expect(first.text()).toBe(PROCESSING);
      await first.deposit();
      await first.close();

      const second = await openForm();
      expect(second.text()).toBe(PROCESSING);
      await second.deposit();
      expect(mockPushModal).not.toHaveBeenCalled();
      act(() => mockSending.set([]));
      await second.deposit();
      expect(mockPushModal).toHaveBeenCalledTimes(1);
    },
  );

  it('asks to confirm a transfer of the amount to the bridge', async () => {
    const form = await openForm();
    await form.deposit();
    expect(mockPrepareTx).toHaveBeenLastCalledWith(
      expect.objectContaining({
        accountId: ACCOUNT_1.accountId,
        networkId: 'evm--42161',
        transfersInfo: [
          {
            from: ACCOUNT_1.accountAddress,
            to: HYPERLIQUID_DEPOSIT_ADDRESS,
            amount: '100',
            tokenInfo: USDC_TOKEN_INFO,
          },
        ],
      }),
    );
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('goes to the confirm page with what its order and message need', async () => {
    const form = await openForm();
    await form.deposit();
    const [, { params }] = mockPushModal.mock.calls[0] as [
      string,
      { params: { unsignedTxs: ITx[] } },
    ];
    expect(params.unsignedTxs[0].perpsDepositInfo).toEqual(
      expect.objectContaining({
        receiverAddress: ACCOUNT_1.accountAddress,
        accountId: ACCOUNT_1.accountId,
        indexedAccountId: ACCOUNT_1.indexedAccountId,
        token: expect.objectContaining({ symbol: 'USDC' }),
        fromAmount: '100',
        amount: '100',
        isArbUSDCOrder: true,
      }),
    );
  });
});
