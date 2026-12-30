/** @jest-environment jsdom */
// The pay input takes the focus when the page opens with no amount, and must
// not when an amount is on screen, including one that arrives just after
// mount (init params, the approving-success fill). The token selector names
// the token's network for screen readers. The pay side hands the XMR balance
// details entry to the amount input. On phones the percentage stages sit on
// the pay amount's keyboard, not in the card. Where the page provides the
// in-app keypad, the pay amount keeps the system keyboard down and the cards
// name themselves without their From / To row.

import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';

import { act, render } from '@testing-library/react';

import {
  SwapFromTokenHighlightContext,
  createSwapFromTokenHighlight,
} from '@onekeyhq/kit/src/components/SwapFromTokenHighlight';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import {
  ESwapDirectionType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import LimitRateInput from '../../components/LimitRateInput';

import {
  type ISwapKeypadSpacing,
  SwapAmountKeypadContext,
  SwapKeypadFormContext,
  createSwapAmountKeypadStore,
} from './SwapAmountKeypadContext';
import SwapInputContainer from './SwapInputContainer';

import type { IResolveVerifiedSwapBalanceParams } from '../../utils/swapBalanceOwnerUtils';
import type { GestureResponderEvent } from 'react-native';

const mockListen = jest.fn<{ remove: () => void }, [string, () => void]>();
jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  Keyboard: {
    addListener: (event: string, handler: () => void) =>
      mockListen(event, handler),
  },
}));

let mockKeypadEditor:
  | import('@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor').IAmountEditor
  | undefined;
let mockKeypadStagesDisabled: boolean | undefined;
let mockKeypadVisible: boolean | undefined;
let mockKeypadSelectStage: ((stage: number) => void) | undefined;
jest.mock('./SwapAmountKeypad', () => ({
  SwapAmountKeypad: ({
    editor,
    visible,
    onSelectStage,
    stagesDisabled,
  }: {
    editor?: typeof mockKeypadEditor;
    visible: boolean;
    onSelectStage?: typeof mockKeypadSelectStage;
    stagesDisabled?: boolean;
  }) => {
    mockKeypadEditor = editor;
    mockKeypadVisible = visible;
    mockKeypadSelectStage = onSelectStage;
    mockKeypadStagesDisabled = stagesDisabled;
    return null;
  },
}));
const mockFocus = jest.fn();
const mockBlur = jest.fn();
const mockSetSelection = jest.fn();
let mockMaxSnapshot: { displayAmount: string } | undefined;
let mockRouteFocused = true;
type IMockTokenState =
  | { status: 'empty' }
  | {
      status: 'ready';
      token: Pick<ISwapToken, 'symbol' | 'networkId'> &
        Partial<Pick<ISwapToken, 'isNative' | 'contractAddress' | 'logoURI'>>;
    };
let mockFromTokenState: IMockTokenState = { status: 'empty' };
let mockSwapNetworks: { networkId: string; name: string }[] = [];
let mockLocalNetworkName: string | undefined;
type IMockAddressInfo = {
  address: string;
  networkId?: string;
  accountInfo?: { account?: { id: string } };
  activeAccount: undefined;
  isAddressInfoReady: boolean;
  isImportedSourceAccountUnresolved?: boolean;
};
const mockDefaultAddressInfo: IMockAddressInfo = {
  address: '0xabc',
  accountInfo: undefined,
  activeAccount: undefined,
  isAddressInfoReady: true,
};
let mockAddressInfo = mockDefaultAddressInfo;
let mockVerifiedBalance: string | undefined;
let mockFromToken: ISwapToken | undefined;
let mockSwapType = ESwapTabSwitchType.SWAP;
let mockFromAmount = '';
let mockSourceLoading = false;
let mockFromBalance = '';
let mockFromBalanceOwnerAddress: string | undefined;
// The raw balance the row would read from the selected token, the display
// cache or the balance atom.
let mockRowRawBalance = '';
let mockMultiplierStatus: 'ready' | 'checking' | 'failed' = 'ready';
let mockFromMultiplierStatus: 'ready' | 'checking' | 'failed' = 'ready';
const mockBalanceDetailsPress = jest.fn();
type IMockBalanceDetailsParams = {
  enabled: boolean;
  accountId?: string;
  networkId?: string;
  balance?: string;
};
type IMockInputProps = {
  selection?: { start: number; end: number };
  onTouchStart?: (event: GestureResponderEvent) => void;
  onSelectionChange?: (event: {
    nativeEvent: { selection: { start: number; end: number } };
  }) => void;
  loading?: boolean;
  ref?: { current: unknown };
  inputAccessoryViewID?: string;
  showSoftInputOnFocus?: boolean;
  disableKeyboardShortcuts?: boolean;
  'aria-label'?: string;
  onFocus?: () => void;
  onBlur?: () => void;
};
let mockFieldEditor: typeof mockKeypadEditor;
let mockKeypadTouchStart: ((event: GestureResponderEvent) => void) | undefined;
let mockCardTouchStart: ((event: GestureResponderEvent) => void) | undefined;
let mockCardTouchCancel: ((event: GestureResponderEvent) => void) | undefined;
let mockCardPress: (() => void) | undefined;
let mockLastInputProps: IMockInputProps | undefined;
type IMockNotification = { swapPercentageInputStageShowForNative?: boolean };
const mockSetInAppNotification = jest.fn<
  void,
  [(value: IMockNotification) => IMockNotification]
>();
const mockLoadSwapSelectTokenDetail = jest.fn();
const mockUseXmrBalanceDetails = jest.fn((params: IMockBalanceDetailsParams) =>
  params.enabled ? { onPress: mockBalanceDetailsPress } : undefined,
);

jest.mock('@onekeyhq/components', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const Box = ({
    children,
    pt,
    pb,
    onPress,
    onTouchStart,
    onTouchCancel,
  }: {
    children?: ReactNode;
    pt?: string;
    pb?: string;
    onPress?: () => void;
    onTouchStart?: (event: GestureResponderEvent) => void;
    onTouchCancel?: (event: GestureResponderEvent) => void;
  }) => {
    if (onPress) mockCardPress = onPress;
    if (onTouchStart) mockCardTouchStart = onTouchStart;
    if (onTouchCancel) mockCardTouchCancel = onTouchCancel;
    return createElement('div', { 'data-pt': pt, 'data-pb': pb }, children);
  };
  return {
    XStack: Box,
    YStack: Box,
    SizableText: Box,
    Icon: () => null,
    Input: (props: IMockInputProps) => {
      mockLastInputProps = props;
      return null;
    },
    getFontSize: () => 20,
  };
});
// SwapHistoryTradeAgainContext imports the background API for its stock
// trade-again checks; this suite only reads its initial-selection context.
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
// The keypad's shake runs on Reanimated, which this web suite doesn't load
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountRejectShake: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('@onekeyhq/kit/src/components/AmountInput', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    AmountInput: ({
      balanceHelperProps,
      balanceLeading,
      balanceProps,
      hasError,
      keypad,
      inputProps,
      tokenSelectorTriggerProps,
      value,
    }: {
      balanceLeading?: ReactNode;
      balanceHelperProps?: { onPress?: () => void };
      balanceProps?: {
        loading?: boolean;
        onPress?: () => void;
        testID?: string;
        value?: string;
      };
      hasError?: boolean;
      keypad?: {
        editor: typeof mockKeypadEditor;
        onTouchStart?: (event: GestureResponderEvent) => void;
      };
      inputProps?: IMockInputProps;
      tokenSelectorTriggerProps?: {
        'aria-label'?: string;
        loading?: boolean;
        selectedTokenImageUri?: string;
        selectedTokenFallbackImageSource?: unknown;
      };
      value?: string;
    }) => {
      // Stand in for the real <Input ref>: expose focus() on the ref the
      // container passes through inputProps.
      mockFieldEditor = keypad?.editor;
      mockKeypadTouchStart = keypad?.onTouchStart;
      mockLastInputProps = inputProps;
      React.useLayoutEffect(() => {
        if (keypad?.editor)
          keypad.editor.fieldRef.current = {
            focus: mockFocus,
            blur: jest.fn(),
          };
        if (inputProps?.ref) {
          inputProps.ref.current = {
            focus: mockFocus,
            blur: mockBlur,
            setSelection: mockSetSelection,
          };
        }
      });
      return React.createElement(
        React.Fragment,
        null,
        React.createElement(
          'div',
          {
            'data-testid': 'amount',
            'data-has-error': Boolean(hasError),
            'data-balance': balanceProps?.value,
            'data-balance-loading': Boolean(balanceProps?.loading),
            'data-accessory-id': inputProps?.inputAccessoryViewID,
            'data-selector-label': tokenSelectorTriggerProps?.['aria-label'],
            'data-selector-loading': Boolean(
              tokenSelectorTriggerProps?.loading,
            ),
            'data-input-loading': Boolean(inputProps?.loading),
            'data-primary-image':
              tokenSelectorTriggerProps?.selectedTokenImageUri,
            'data-bundled-fallback': Boolean(
              tokenSelectorTriggerProps?.selectedTokenFallbackImageSource,
            ),
          },
          value,
        ),
        balanceLeading,
        balanceHelperProps
          ? React.createElement('button', {
              type: 'button',
              'data-testid': 'balance-helper',
              onClick: balanceHelperProps.onPress,
            })
          : null,
        balanceProps?.onPress
          ? React.createElement('button', {
              type: 'button',
              'data-testid': balanceProps.testID,
              onClick: balanceProps.onPress,
            })
          : null,
      );
    },
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useDebounce', () => ({
  useDebounce: (value: unknown) => value,
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockRouteFocused,
}));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useRateDifferenceAtom: () => [undefined],
  useSwapActions: () => ({
    current: { loadSwapSelectTokenDetail: mockLoadSwapSelectTokenDetail },
  }),
  useSwapAlertsAtom: () => [{ states: [] }],
  useSwapBalanceDisplayCacheAtom: () => [{}],
  useSwapFromTokenAmountAtom: () => [
    {
      value: mockFromAmount,
      isInput: false,
      maxAmountSnapshot: mockMaxSnapshot,
    },
  ],
  useSwapInitialSelectedTokensSyncedAtom: () => [true],
  useSwapNetworksIncludeAllNetworkAtom: () => [mockSwapNetworks],
  useSwapQuoteActionLockAtom: () => [{}],
  useSwapSelectFromTokenAtom: () => [mockFromToken],
  useSwapSelectToTokenAtom: () => [undefined],
  useSwapSelectedFromTokenBalanceAtom: () => [mockFromBalance],
  useSwapSelectedFromTokenMultiplierStatusAtom: () => [
    mockFromMultiplierStatus,
  ],
  useSwapSelectedTokenBalanceMetaAtom: () => [
    {
      from: {
        tokenKey: 'btc--0::native',
        accountAddress: mockFromBalanceOwnerAddress,
        unverified: false,
      },
    },
  ],
  useSwapSelectedTokenMultiplierStatusAtom: () => [mockMultiplierStatus],
  useSwapSelectedTokensColdStartContextAtom: () => [undefined],
  useSwapStockFundingSourceLoadingAtom: () => [mockSourceLoading],
  useSwapTypeSwitchAtom: () => [mockSwapType],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  useInAppNotificationAtom: () => [{}, mockSetInAppNotification],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd', symbol: '$' } }],
}));
jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: {
    isHdWallet: () => false,
    isHwWallet: () => false,
    isQrWallet: () => false,
  },
}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: {
    getLocalNetworkInfo: () =>
      mockLocalNetworkName ? { name: mockLocalNetworkName } : undefined,
  },
}));
jest.mock('@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils', () => ({
  buildSwapSelectedTokensColdStartAccountKey: () => 'k',
}));
jest.mock('@onekeyhq/shared/src/utils/tokenUtils', () => ({
  ...jest.requireActual<object>('@onekeyhq/shared/src/utils/tokenUtils'),
  checkWrappedTokenPair: () => false,
}));
jest.mock('../../components/SwapRateDifferenceText', () => ({
  SwapRateDifferenceText: () => null,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('../../components/PercentageStageOnKeyboard', () => ({
  PercentageStageOnKeyboard: () => null,
}));
// The iPhone keyboard bar has its own suite; here it shows what the pay card
// hands it.
jest.mock('../../components/SwapAmountKeyboardBar', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { SwapPercentageInputStageForNative } = jest.requireActual<
    typeof import('@onekeyhq/shared/types/swap/types')
  >('@onekeyhq/shared/types/swap/types');
  return {
    useSwapAmountKeyboardBarID: (enabled: boolean) =>
      enabled ? 'pay-amount-bar' : undefined,
    SwapAmountKeyboardBar: ({
      nativeID,
      disabled,
      onSelectPercentageStage,
      stageList = SwapPercentageInputStageForNative,
    }: {
      nativeID?: string;
      disabled?: boolean;
      onSelectPercentageStage?: (stage: number) => void;
      stageList?: number[];
    }) =>
      nativeID
        ? createElement('button', {
            type: 'button',
            'data-testid': 'keyboard-stages',
            'data-native-id': nativeID,
            'data-stages': stageList.join(','),
            'data-disabled': String(!!disabled),
            onClick: () => onSelectPercentageStage?.(50),
          })
        : null,
  };
});
jest.mock('../../hooks/swapStockChannelUtils', () => ({
  getTokenIdentityKey: (token?: ISwapToken) =>
    token?.isNative ? `${token.networkId}::native` : '',
}));
jest.mock('../../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => mockAddressInfo,
}));
jest.mock('../../hooks/useSwapColdStartDisplayTokens', () => ({
  getSwapBalanceDisplayEntryFromGlobalSnapshot: () => undefined,
  useSwapColdStartDisplayTokens: () => ({
    fromTokenState: mockFromTokenState,
    toTokenState: { status: 'empty' },
  }),
}));
jest.mock('../../hooks/useSwapTokens', () => ({
  useSwapSelectedTokenInfo: () => undefined,
}));
jest.mock('../../hooks/useSwapXmrBalanceDetails', () => ({
  useSwapXmrBalanceDetails: (params: IMockBalanceDetailsParams) =>
    mockUseXmrBalanceDetails(params),
}));
jest.mock('../../utils/swapBalanceDisplayCacheUtils', () => ({
  resolveSwapBalanceDisplayAccountKey: () => 'k',
  resolveSwapBalanceDisplayCacheEntry: () => undefined,
  resolveSwapInputDisplayBalance: () => mockRowRawBalance,
}));
jest.mock('../../utils/swapBalanceOwnerUtils', () => {
  const actual = jest.requireActual<
    typeof import('../../utils/swapBalanceOwnerUtils')
  >('../../utils/swapBalanceOwnerUtils');
  return {
    buildSwapBalanceAccountIdentity: () => undefined,
    isSwapBalanceScaleUnknown: actual.isSwapBalanceScaleUnknown,
    resolveVerifiedSwapBalance: (params: IResolveVerifiedSwapBalanceParams) =>
      params.isSourceAccountUnresolved === undefined
        ? mockVerifiedBalance
        : actual.resolveVerifiedSwapBalance(params),
  };
});
jest.mock('../../utils/swapDepositActionUtils', () => ({
  isSwapBalanceLoadedZero: () => false,
}));
jest.mock('../../utils/swapDisplayFiatValue', () => ({
  getSwapTokenDisplayFiatValue: () => '',
}));
jest.mock('./SwapAccountAddressContainer', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('./SwapInputActions', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: ({
      showActionBuy,
      showPercentageInput,
      percentageInputDisabled,
      isTwap,
    }: {
      showActionBuy: boolean;
      showPercentageInput?: boolean;
      percentageInputDisabled?: boolean;
      isTwap?: boolean;
    }) =>
      createElement(
        'div',
        null,
        showPercentageInput
          ? createElement('button', {
              'data-testid': 'percentage-actions',
              'data-disabled': String(Boolean(percentageInputDisabled)),
            })
          : null,
        showActionBuy
          ? createElement('button', {
              'data-testid': 'top-up',
              'data-twap': isTwap,
            })
          : null,
      ),
  };
});

// Mirrors the real page: the amount lives above the card and is filled by an
// effect of the parent (useSwapInit applies swapInitParams.fromAmount in a
// useEffect; the approving-success toast emits its fill 200ms after pushing
// the modal). `fillAfterMs === 0` fills it in the parent's mount effect.
function Page({ fillAfterMs }: { fillAfterMs: number | undefined }) {
  const [amount, setAmount] = useState('');
  useEffect(() => {
    if (fillAfterMs === undefined) return;
    if (fillAfterMs === 0) {
      setAmount('1.5');
      return;
    }
    const timer = setTimeout(() => setAmount('1.5'), fillAfterMs);
    return () => clearTimeout(timer);
  }, [fillAfterMs]);
  return (
    <SwapInputContainer
      autoFocusOnPageFocus
      direction={ESwapDirectionType.FROM}
      amountValue={amount}
      balance=""
      onSelectToken={jest.fn()}
    />
  );
}

beforeEach(() => {
  jest.useFakeTimers();
  mockListen.mockReset().mockReturnValue({ remove: jest.fn() });
  mockFocus.mockClear();
  mockBlur.mockClear();
  mockSetSelection.mockClear();
  mockMaxSnapshot = undefined;
  mockRouteFocused = true;
  mockFromTokenState = { status: 'empty' };
  mockSwapNetworks = [];
  mockLocalNetworkName = undefined;
  mockAddressInfo = mockDefaultAddressInfo;
  mockVerifiedBalance = undefined;
  mockFromToken = undefined;
  mockSwapType = ESwapTabSwitchType.SWAP;
  mockFromAmount = '';
  mockSourceLoading = false;
  mockFromBalance = '';
  mockFromBalanceOwnerAddress = undefined;
  mockRowRawBalance = '';
  mockMultiplierStatus = 'ready';
  mockFromMultiplierStatus = 'ready';
  mockKeypadStagesDisabled = undefined;
  mockBalanceDetailsPress.mockClear();
  mockUseXmrBalanceDetails.mockClear();
  mockLastInputProps = undefined;
  mockKeypadTouchStart = undefined;
  mockCardTouchStart = undefined;
  mockCardTouchCancel = undefined;
  mockCardPress = undefined;
  mockSetInAppNotification.mockClear();
  mockLoadSwapSelectTokenDetail.mockClear();
});
afterEach(() => {
  jest.useRealTimers();
});

it('keeps a static outline for 600ms when the moving edge is unavailable', () => {
  const token = {
    networkId: 'sol--101',
    contractAddress: '',
    isNative: true,
    symbol: 'SOL',
    decimals: 9,
  };
  const highlight = createSwapFromTokenHighlight(token);
  const view = render(<>{highlight(token, token, true)}</>);
  const ring = view.getByTestId('swap-from-token-highlight');
  const edge = view.getByTestId('swap-from-token-edge');
  const animate = jest.fn();
  Object.assign(ring, { animate });
  Object.assign(edge, { animate: undefined });
  act(() => {
    jest.advanceTimersByTime(130);
  });
  expect(ring.style.opacity).toBe('0.8');
  expect(edge.style.opacity).toBe('0');
  expect(animate).not.toHaveBeenCalled();
  act(() => {
    jest.advanceTimersByTime(600);
  });
  expect(ring.style.opacity).toBe('0');
});

describe('home From token highlight', () => {
  const token = {
    networkId: 'sol--101',
    contractAddress: 'Mint',
    symbol: 'USDC',
    decimals: 6,
  };

  it('softens the neutral outline when switching to dark mode', () => {
    const highlight = createSwapFromTokenHighlight(token);
    const view = render(<>{highlight(token, token)}</>);
    const ring = view.getByTestId('swap-from-token-highlight');
    expect(ring.style.boxShadow).toContain('var(--borderActive) 56%');
    view.rerender(<>{highlight(token, token, true)}</>);
    expect(ring.style.boxShadow).toContain('var(--borderActive) 44%');
  });

  function advance(ms: number) {
    act(() => {
      jest.advanceTimersByTime(ms);
    });
  }

  function renderFrom() {
    const highlight = createSwapFromTokenHighlight(token);
    const card = (intent = highlight) => (
      <SwapFromTokenHighlightContext.Provider value={intent}>
        <SwapInputContainer
          direction={ESwapDirectionType.FROM}
          token={mockFromToken}
          amountValue=""
          balance=""
          onSelectToken={jest.fn()}
        />
      </SwapFromTokenHighlightContext.Provider>
    );
    const view = render(card());
    const outline = () => view.queryByTestId('swap-from-token-highlight');
    const cancel = jest.fn();
    const animate = jest.fn(() => ({ cancel }));
    const cancelEdge = jest.fn();
    const moveEdge = jest.fn(() => ({ cancel: cancelEdge }));
    const attach = () => {
      const ring = view.getByTestId('swap-from-token-highlight');
      Object.assign(ring, { animate });
      Object.assign(view.getByTestId('swap-from-token-edge'), {
        animate: moveEdge,
      });
    };
    const update = (intent = highlight) => {
      view.rerender(card(intent));
      if (outline()) attach();
    };
    const match = () => {
      mockFromTokenState = { status: 'ready', token };
      mockFromToken = token;
      update();
    };
    return {
      view,
      update,
      match,
      outline,
      animate,
      moveEdge,
      cancel,
      cancelEdge,
    };
  }

  function expectNoInputSideEffects() {
    expect(mockFocus).not.toHaveBeenCalled();
    expect(mockLoadSwapSelectTokenDetail).not.toHaveBeenCalled();
  }

  it('waits for both selected and displayed tokens to match', () => {
    const { update, match, outline } = renderFrom();
    expect(outline()).toBeNull();
    mockFromTokenState = { status: 'ready', token };
    mockFromToken = { ...token, networkId: 'evm--1' };
    update();
    expect(outline()).toBeNull();
    mockFromToken = token;
    mockFromTokenState = {
      status: 'ready',
      token: { ...token, contractAddress: 'mint' },
    };
    update();
    expect(outline()).toBeNull();
    match();
    expect(outline()).not.toBeNull();
    expectNoInputSideEffects();
  });

  it('does not replay after reversing a pair before the outline starts', () => {
    const { match, update, animate, moveEdge } = renderFrom();
    match();
    advance(90);
    mockFromToken = undefined;
    update();
    advance(1000);
    mockFromToken = token;
    update();
    advance(200);
    expect(animate).not.toHaveBeenCalled();
    expect(moveEdge).not.toHaveBeenCalled();
    expectNoInputSideEffects();
  });

  it('coalesces pending handoffs into one outline and moving edge', () => {
    const { match, update, animate, moveEdge } = renderFrom();
    match();
    update(createSwapFromTokenHighlight(token));
    advance(200);
    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ offset: 0.15, opacity: 0.53 }),
        { offset: 1, opacity: 0 },
      ]),
      expect.objectContaining({ duration: 600 }),
    );
    expect(moveEdge).toHaveBeenCalledTimes(1);
    expect(moveEdge).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ offset: 0, maskPosition: '-162% 50%' }),
        expect.objectContaining({ offset: 0.54, maskPosition: '221% 50%' }),
        expect.objectContaining({ offset: 0.65, maskPosition: '221% 50%' }),
        expect.objectContaining({ offset: 1, opacity: 0 }),
      ]),
      expect.objectContaining({ duration: 600 }),
    );
    expectNoInputSideEffects();
  });

  it('preserves feedback across refreshes and replays only on a new press', () => {
    const { match, update, outline, animate, moveEdge, cancel, cancelEdge } =
      renderFrom();
    match();
    advance(200);
    mockFromToken = { ...token, price: '1' };
    update();
    advance(800);
    expect(cancel).not.toHaveBeenCalled();
    expect(cancelEdge).not.toHaveBeenCalled();
    expect(moveEdge).toHaveBeenCalledTimes(1);
    expect(animate).toHaveBeenCalledTimes(1);
    mockFromToken = undefined;
    update();
    expect(outline()).toBeNull();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancelEdge).toHaveBeenCalledTimes(1);
    mockFromToken = token;
    update();
    advance(200);
    expect(animate).toHaveBeenCalledTimes(1);
    update(createSwapFromTokenHighlight(token));
    advance(200);
    expect(animate).toHaveBeenCalledTimes(2);
    expect(moveEdge).toHaveBeenCalledTimes(2);
    expectNoInputSideEffects();
  });

  it('honors reduced motion even with animation support and clears the static timer on unmount', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
    Object.defineProperty(globalThis, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
      }),
    });
    try {
      const { view, match, animate, moveEdge } = renderFrom();
      match();
      const ring = view.getByTestId('swap-from-token-highlight');
      advance(130);
      expect(ring.style.opacity).toBe('0.8');
      expect(animate).not.toHaveBeenCalled();
      expect(moveEdge).not.toHaveBeenCalled();
      view.unmount();
      expect(ring.style.opacity).toBe('0');
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      if (original) Object.defineProperty(globalThis, 'matchMedia', original);
      else Reflect.deleteProperty(globalThis, 'matchMedia');
    }
    expectNoInputSideEffects();
  });
});

it('control: with no amount the pay input is focused 350ms after the page gains focus', () => {
  render(<Page fillAfterMs={undefined} />);
  act(() => {
    jest.advanceTimersByTime(400);
  });
  expect(mockFocus).toHaveBeenCalledTimes(1);
});

it('control: an amount present at first render suppresses the auto focus', () => {
  render(
    <SwapInputContainer
      autoFocusOnPageFocus
      direction={ESwapDirectionType.FROM}
      amountValue="1.5"
      balance=""
      onSelectToken={jest.fn()}
    />,
  );
  act(() => {
    jest.advanceTimersByTime(400);
  });
  expect(mockFocus).not.toHaveBeenCalled();
});

it('amount applied by the parent mount effect (swapInitParams.fromAmount) must not raise the keyboard', () => {
  const view = render(<Page fillAfterMs={0} />);
  expect(view.getByTestId('amount').textContent).toBe('1.5');
  act(() => {
    jest.advanceTimersByTime(400);
  });
  expect(mockFocus).not.toHaveBeenCalled();
});

it('amount filled 200ms after the modal opens (approving-success flow) must not raise the keyboard', () => {
  const view = render(<Page fillAfterMs={200} />);
  act(() => {
    jest.advanceTimersByTime(250);
  });
  expect(view.getByTestId('amount').textContent).toBe('1.5');
  act(() => {
    jest.advanceTimersByTime(200);
  });
  expect(mockFocus).not.toHaveBeenCalled();
});

it('a field the user focuses during the delay keeps the caret', () => {
  const otherInput = document.createElement('input');
  document.body.appendChild(otherInput);
  render(<Page fillAfterMs={undefined} />);
  act(() => {
    jest.advanceTimersByTime(200);
  });
  otherInput.focus();
  act(() => {
    jest.advanceTimersByTime(200);
  });
  expect(mockFocus).not.toHaveBeenCalled();
  otherInput.remove();
});

it('control: a field focused before the page gained focus does not block the auto focus', () => {
  const staleInput = document.createElement('input');
  document.body.appendChild(staleInput);
  staleInput.focus();
  render(<Page fillAfterMs={undefined} />);
  act(() => {
    jest.advanceTimersByTime(400);
  });
  expect(mockFocus).toHaveBeenCalledTimes(1);
  staleInput.remove();
});

it('the token selector label names the network of the selected token', () => {
  mockFromTokenState = {
    status: 'ready',
    token: { symbol: 'USDC', networkId: 'evm--137' },
  };
  mockSwapNetworks = [
    { networkId: 'evm--1', name: 'Ethereum' },
    { networkId: 'evm--137', name: 'Polygon' },
  ];
  const view = render(<Page fillAfterMs={undefined} />);
  expect(view.getByTestId('amount').getAttribute('data-selector-label')).toBe(
    'USDC, Polygon',
  );
});

it('the token selector label falls back to the local network name', () => {
  mockFromTokenState = {
    status: 'ready',
    token: { symbol: 'USDC', networkId: 'evm--137' },
  };
  mockLocalNetworkName = 'Polygon';
  const view = render(<Page fillAfterMs={undefined} />);
  expect(view.getByTestId('amount').getAttribute('data-selector-label')).toBe(
    'USDC, Polygon',
  );
});

it('the token selector keeps its own text when the network name is unknown', () => {
  mockFromTokenState = {
    status: 'ready',
    token: { symbol: 'USDC', networkId: 'evm--137' },
  };
  const view = render(<Page fillAfterMs={undefined} />);
  expect(
    view.getByTestId('amount').getAttribute('data-selector-label'),
  ).toBeNull();
});

const xmrToken: ISwapToken = {
  networkId: 'xmr--0',
  contractAddress: '',
  symbol: 'XMR',
  decimals: 12,
  isNative: true,
};

it.each([undefined, 'https://example.com/xmr.png'])(
  'provides the bundled Monero fallback with primary URI %s',
  (logoURI) => {
    mockFromTokenState = { status: 'ready', token: { ...xmrToken, logoURI } };
    const view = render(<Page fillAfterMs={undefined} />);
    const row = view.getByTestId('amount');
    expect(row.getAttribute('data-bundled-fallback')).toBe('true');
    expect(row.getAttribute('data-primary-image')).toBe(logoURI ?? null);
  },
);

it('does not use the Monero fallback for a similarly named token on another network', () => {
  mockFromTokenState = {
    status: 'ready',
    token: { ...xmrToken, networkId: 'evm--1' },
  };
  const view = render(<Page fillAfterMs={undefined} />);
  expect(view.getByTestId('amount').getAttribute('data-bundled-fallback')).toBe(
    'false',
  );
});

const xmrAddressInfo: IMockAddressInfo = {
  address: 'monero-address',
  networkId: 'xmr--0',
  accountInfo: { account: { id: 'xmr-account' } },
  activeAccount: undefined,
  isAddressInfoReady: true,
};

function renderBalanceRow({
  direction = ESwapDirectionType.FROM,
  token = xmrToken,
  onBalanceMaxPress,
}: {
  direction?: ESwapDirectionType;
  token?: ISwapToken;
  onBalanceMaxPress?: () => void;
} = {}) {
  return render(
    <SwapInputContainer
      direction={direction}
      token={token}
      amountValue=""
      balance="0.2354"
      onSelectToken={jest.fn()}
      onBalanceMaxPress={onBalanceMaxPress}
    />,
  );
}

it('the pay side offers the XMR balance details beside a shown balance', () => {
  mockAddressInfo = xmrAddressInfo;
  mockVerifiedBalance = '0.2354';
  const view = renderBalanceRow();

  expect(mockUseXmrBalanceDetails).toHaveBeenLastCalledWith({
    enabled: true,
    accountId: 'xmr-account',
    networkId: 'xmr--0',
    balance: '0.2354',
  });
  view.getByTestId('balance-helper').click();
  expect(mockBalanceDetailsPress).toHaveBeenCalledTimes(1);
});

it('the XMR balance details stay off until the balance is shown', () => {
  mockAddressInfo = xmrAddressInfo;
  const view = renderBalanceRow();

  expect(mockUseXmrBalanceDetails).toHaveBeenLastCalledWith(
    expect.objectContaining({ enabled: false }),
  );
  expect(view.queryByTestId('balance-helper')).toBeNull();
});

it('the receive side and other networks get no balance details', () => {
  mockAddressInfo = xmrAddressInfo;
  mockVerifiedBalance = '0.2354';
  const receive = renderBalanceRow({ direction: ESwapDirectionType.TO });
  expect(receive.queryByTestId('balance-helper')).toBeNull();
  receive.unmount();

  mockAddressInfo = { ...xmrAddressInfo, networkId: 'evm--1' };
  const otherNetwork = renderBalanceRow({
    token: { ...xmrToken, networkId: 'evm--1', symbol: 'ETH', decimals: 18 },
  });
  expect(otherNetwork.queryByTestId('balance-helper')).toBeNull();
});

function renderAmount(direction: ESwapDirectionType) {
  const onSelectPercentageStage = jest.fn();
  const view = render(
    <SwapInputContainer
      direction={direction}
      amountValue=""
      balance=""
      onSelectToken={jest.fn()}
      onSelectPercentageStage={onSelectPercentageStage}
    />,
  );
  return { view, onSelectPercentageStage };
}

it('the pay amount keyboard carries the percentage bar', () => {
  const { view, onSelectPercentageStage } = renderAmount(
    ESwapDirectionType.FROM,
  );

  expect(view.getByTestId('amount').getAttribute('data-accessory-id')).toBe(
    'pay-amount-bar',
  );
  const stages = view.getByTestId('keyboard-stages');
  expect(stages.getAttribute('data-native-id')).toBe('pay-amount-bar');
  stages.click();
  expect(onSelectPercentageStage).toHaveBeenCalledWith(50);
});

it('the receive amount gets no keyboard bar', () => {
  const { view } = renderAmount(ESwapDirectionType.TO);

  expect(view.queryByTestId('keyboard-stages')).toBeNull();
  expect(
    view.getByTestId('amount').getAttribute('data-accessory-id'),
  ).toBeNull();
});

it('XMR can use Max from the balance row and 100% from the keyboard', () => {
  mockAddressInfo = xmrAddressInfo;
  mockVerifiedBalance = '0.2354';
  const onBalanceMaxPress = jest.fn();
  const view = renderBalanceRow({ onBalanceMaxPress });

  const stages = view
    .getByTestId('keyboard-stages')
    .getAttribute('data-stages')
    ?.split(',');
  expect(stages).toContain('50');
  expect(stages).toContain('100');
  view.getByTestId('swap-max-button').click();
  expect(onBalanceMaxPress).toHaveBeenCalledTimes(1);
});

it.each([false, true])(
  'identifies a TWAP form top up with keypad=%s',
  (keypad) => {
    mockSwapType = ESwapTabSwitchType.TWAP;
    mockFromToken = {
      networkId: 'evm--1',
      contractAddress: '',
      symbol: 'ETH',
      decimals: 18,
      isNative: true,
    };
    mockAddressInfo = {
      ...mockDefaultAddressInfo,
      networkId: 'evm--1',
      accountInfo: { account: { id: 'account' } },
    };
    mockFromAmount = '2';
    mockFromBalance = '1';
    mockFromBalanceOwnerAddress = mockAddressInfo.address;
    const keypadStore = keypad ? createSwapAmountKeypadStore() : undefined;
    const view = render(
      <SwapAmountKeypadContext.Provider value={keypadStore}>
        <SwapInputContainer
          direction={ESwapDirectionType.FROM}
          token={mockFromToken}
          amountValue={mockFromAmount}
          balance={mockFromBalance}
          onSelectToken={jest.fn()}
        />
      </SwapAmountKeypadContext.Provider>,
    );
    expect(view.getByTestId('top-up').getAttribute('data-twap')).toBe('true');
  },
);

it('uses the selected BTC address for the balance, Top up and percentage controls', () => {
  mockFromToken = {
    networkId: 'btc--0',
    contractAddress: '',
    symbol: 'BTC',
    decimals: 8,
    isNative: true,
  };
  mockFromAmount = '0.02';
  mockFromBalance = '0.01';
  mockFromBalanceOwnerAddress = 'segwit-address';
  mockAddressInfo = {
    address: 'segwit-address',
    networkId: 'btc--0',
    accountInfo: { account: { id: 'btc-segwit-account' } },
    activeAccount: undefined,
    isAddressInfoReady: true,
    isImportedSourceAccountUnresolved: false,
  };
  const onBalanceMaxPress = jest.fn();
  const renderRow = () => (
    <SwapInputContainer
      direction={ESwapDirectionType.FROM}
      token={mockFromToken}
      amountValue={mockFromAmount}
      balance="0.01"
      onSelectToken={jest.fn()}
      onBalanceMaxPress={onBalanceMaxPress}
    />
  );
  const view = render(renderRow());
  const amount = view.getByTestId('amount');
  expect(amount.getAttribute('data-balance')).toBe('0.01');
  expect(amount.getAttribute('data-has-error')).toBe('true');
  expect(view.getByTestId('top-up')).toBeTruthy();

  mockAddressInfo = {
    ...mockAddressInfo,
    address: 'legacy-address',
    accountInfo: { account: { id: 'btc-legacy-account' } },
  };
  view.rerender(renderRow());
  expect(amount.getAttribute('data-balance')).toBe('--');
  expect(amount.getAttribute('data-has-error')).toBe('false');
  expect(view.queryByTestId('top-up')).toBeNull();
  expect(view.queryByTestId('swap-max-button')).toBeNull();
  view.getByTestId('swap-balance-refresh-button').click();
  expect(mockLoadSwapSelectTokenDetail).toHaveBeenCalledWith(
    ESwapDirectionType.FROM,
    mockAddressInfo,
    true,
  );
  expect(
    view.getByTestId('keyboard-stages').getAttribute('data-disabled'),
  ).toBe('true');

  mockFromBalance = '0.04';
  mockFromBalanceOwnerAddress = mockAddressInfo.address;
  view.rerender(renderRow());
  expect(amount.getAttribute('data-balance')).toBe('0.04');
  expect(
    view.getByTestId('keyboard-stages').getAttribute('data-disabled'),
  ).toBe('false');
  view.getByTestId('swap-max-button').click();
  expect(onBalanceMaxPress).toHaveBeenCalledTimes(1);
  expect(view.queryByTestId('swap-balance-refresh-button')).toBeNull();
});

describe('a Solana token picked from the selector', () => {
  // The selector item: a balance, and no multiplier to read it with.
  const pickedToken: ISwapToken = {
    networkId: 'sol--101',
    contractAddress: 'scaled-mint',
    symbol: 'AAPLx',
    decimals: 8,
  };
  const onBalanceMaxPress = jest.fn();
  const renderRow = (token: ISwapToken, amountValue = '1') => (
    <SwapInputContainer
      direction={ESwapDirectionType.FROM}
      token={token}
      amountValue={amountValue}
      balance=""
      onSelectToken={jest.fn()}
      onBalanceMaxPress={onBalanceMaxPress}
    />
  );
  beforeEach(() => {
    onBalanceMaxPress.mockClear();
    mockFromToken = pickedToken;
    mockRowRawBalance = '15';
    mockMultiplierStatus = 'checking';
    mockFromMultiplierStatus = 'checking';
  });

  it('shows no balance number, Max, or active percentage stages until Wallet answers, then enables all at once even while TO is still checking', () => {
    const view = render(renderRow(pickedToken));
    const amount = view.getByTestId('amount');
    expect(amount.getAttribute('data-balance')).toBeNull();
    expect(amount.getAttribute('data-balance-loading')).toBe('true');
    expect(view.queryByTestId('swap-max-button')).toBeNull();
    expect(
      view.getByTestId('percentage-actions').getAttribute('data-disabled'),
    ).toBe('true');
    expect(
      view.getByTestId('keyboard-stages').getAttribute('data-disabled'),
    ).toBe('true');

    // Wallet's answer lands as one step: raw balance and multiplier. Even if
    // the receiving token's multiplier check is still 'checking', FROM Max and
    // percentage stages are immediately enabled.
    mockRowRawBalance = '10';
    mockFromMultiplierStatus = 'ready';
    const confirmedFrom = { ...pickedToken, balanceMultiplier: '1.5' };
    mockFromToken = confirmedFrom;
    view.rerender(renderRow(confirmedFrom));
    expect(amount.getAttribute('data-balance')).toBe('15');
    expect(amount.getAttribute('data-balance-loading')).toBe('false');
    expect(
      view.getByTestId('percentage-actions').getAttribute('data-disabled'),
    ).toBe('false');
    expect(
      view.getByTestId('keyboard-stages').getAttribute('data-disabled'),
    ).toBe('false');
    view.getByTestId('swap-max-button').click();
    expect(onBalanceMaxPress).toHaveBeenCalledTimes(1);
  });

  it('enables keypad percentage stages (mobile 100% Max) once FROM multiplier is ready while pair status is checking', () => {
    const store = createSwapAmountKeypadStore();
    const view = render(
      <SwapAmountKeypadContext.Provider value={store}>
        <SwapInputContainer
          direction={ESwapDirectionType.FROM}
          token={pickedToken}
          amountValue=""
          balance=""
          onSelectToken={jest.fn()}
        />
      </SwapAmountKeypadContext.Provider>,
    );
    expect(mockKeypadStagesDisabled).toBe(true);

    const confirmedFrom = { ...pickedToken, balanceMultiplier: '1' };
    mockFromToken = confirmedFrom;
    mockFromMultiplierStatus = 'ready';
    view.rerender(
      <SwapAmountKeypadContext.Provider value={store}>
        <SwapInputContainer
          direction={ESwapDirectionType.FROM}
          token={confirmedFrom}
          amountValue=""
          balance=""
          onSelectToken={jest.fn()}
        />
      </SwapAmountKeypadContext.Provider>,
    );
    expect(mockKeypadStagesDisabled).toBe(false);
  });

  it('blocks non-snapshotted percentage stages while FROM itself is re-verifying an old multiplier, while keeping Max intact', () => {
    const confirmedFrom = { ...pickedToken, balanceMultiplier: '1.5' };
    mockFromToken = confirmedFrom;
    mockFromMultiplierStatus = 'checking';
    const view = render(renderRow(confirmedFrom));
    const amount = view.getByTestId('amount');
    expect(amount.getAttribute('data-balance')).toBe('22.5');
    expect(amount.getAttribute('data-balance-loading')).toBe('false');
    expect(view.getByTestId('swap-max-button')).toBeTruthy();
    expect(
      view.getByTestId('percentage-actions').getAttribute('data-disabled'),
    ).toBe('true');

    mockFromMultiplierStatus = 'ready';
    view.rerender(renderRow(confirmedFrom));
    expect(
      view.getByTestId('percentage-actions').getAttribute('data-disabled'),
    ).toBe('false');
  });

  it('offers a retry instead of a number once the FROM lookup has failed', () => {
    mockMultiplierStatus = 'failed';
    mockFromMultiplierStatus = 'failed';
    const view = render(renderRow(pickedToken));
    const amount = view.getByTestId('amount');
    expect(amount.getAttribute('data-balance')).toBe('--');
    expect(amount.getAttribute('data-balance-loading')).toBe('false');
    expect(view.queryByTestId('swap-max-button')).toBeNull();
    view.getByTestId('swap-balance-refresh-button').click();
    expect(mockLoadSwapSelectTokenDetail).toHaveBeenCalledWith(
      ESwapDirectionType.FROM,
      mockAddressInfo,
      true,
    );
  });

  it('control: the To row, which has no Max, keeps its number during the check', () => {
    const view = render(
      <SwapInputContainer
        direction={ESwapDirectionType.TO}
        token={pickedToken}
        amountValue=""
        balance=""
        onSelectToken={jest.fn()}
      />,
    );
    const amount = view.getByTestId('amount');
    expect(amount.getAttribute('data-balance')).toBe('15');
    expect(amount.getAttribute('data-balance-loading')).toBe('false');
  });

  it('control: an EVM token shows the selector balance and Max at once', () => {
    const evmPicked = { ...pickedToken, networkId: 'evm--1', symbol: 'USDC' };
    mockFromToken = evmPicked;
    mockFromMultiplierStatus = 'ready';
    const view = render(renderRow(evmPicked));
    expect(view.getByTestId('amount').getAttribute('data-balance')).toBe('15');
    expect(
      view.getByTestId('percentage-actions').getAttribute('data-disabled'),
    ).toBe('false');
    view.getByTestId('swap-max-button').click();
    expect(onBalanceMaxPress).toHaveBeenCalledTimes(1);
  });
});

it('focusing the pay amount raises the Android percentage bar and blur lowers it', () => {
  renderAmount(ESwapDirectionType.FROM);
  const lastFlag = () =>
    mockSetInAppNotification.mock.calls.at(-1)?.[0]({})
      .swapPercentageInputStageShowForNative;

  act(() => mockLastInputProps?.onFocus?.());
  expect(lastFlag()).toBe(true);
  act(() => mockLastInputProps?.onBlur?.());
  expect(lastFlag()).toBe(false);
});

it('the XMR balance details wait for the account lookup to settle', () => {
  mockAddressInfo = { ...xmrAddressInfo, isAddressInfoReady: false };
  mockVerifiedBalance = '0.2354';
  const view = renderBalanceRow();

  expect(mockUseXmrBalanceDetails).toHaveBeenLastCalledWith(
    expect.objectContaining({ enabled: false }),
  );
  expect(view.queryByTestId('balance-helper')).toBeNull();
});

it('a pay amount that unmounts while focused lowers the Android percentage bar', () => {
  const { view } = renderAmount(ESwapDirectionType.FROM);
  act(() => mockLastInputProps?.onFocus?.());
  mockSetInAppNotification.mockClear();

  view.unmount();

  expect(
    mockSetInAppNotification.mock.calls.at(-1)?.[0]({})
      .swapPercentageInputStageShowForNative,
  ).toBe(false);
});

it('a pay amount that unmounts unfocused leaves the percentage bar flag alone', () => {
  const { view } = renderAmount(ESwapDirectionType.FROM);

  view.unmount();

  expect(mockSetInAppNotification).not.toHaveBeenCalled();
});

it('edits the pay amount at the selection reported by the native input', () => {
  renderWithKeypad(ESwapDirectionType.FROM, '12345');
  act(() => mockLastInputProps?.onFocus?.());
  expect(mockFieldEditor).toBe(mockKeypadEditor);
  act(() => mockFieldEditor?.onSelection({ value: '12345', start: 2, end: 3 }));
  let result;
  act(() => {
    result = mockKeypadEditor?.applyKey('12345', '9');
  });
  expect(result).toEqual({ status: 'accepted', value: '12945' });
});

function renderWithKeypad(direction: ESwapDirectionType, value = '') {
  const store = createSwapAmountKeypadStore();
  const onBalanceMaxPress = jest.fn();
  const onSelectPercentageStage = jest.fn();
  const field = (amount: string) => (
    <SwapAmountKeypadContext.Provider value={store}>
      <SwapInputContainer
        direction={direction}
        amountValue={amount}
        balance=""
        onBalanceMaxPress={onBalanceMaxPress}
        onSelectPercentageStage={onSelectPercentageStage}
        onSelectToken={jest.fn()}
      />
    </SwapAmountKeypadContext.Provider>
  );
  const view = render(field(value));
  return {
    ...view,
    store,
    onBalanceMaxPress,
    onSelectPercentageStage,
    setAmount: (amount: string) => view.rerender(field(amount)),
  };
}

describe('Android trade amounts', () => {
  const value = '1.332284673677352793';
  const focus = () => act(() => mockLastInputProps?.onFocus?.());
  const blur = () => act(() => mockLastInputProps?.onBlur?.());
  const touch = (timestamp: number) =>
    ({ nativeEvent: { timestamp } }) as GestureResponderEvent;
  const touchField = (timestamp: number) => {
    const event = touch(timestamp);
    mockKeypadTouchStart?.(event);
    mockCardTouchStart?.(event);
  };
  const focusCard = (timestamp = 1) =>
    act(() => {
      mockCardTouchStart?.(touch(timestamp));
      mockCardPress?.();
      mockLastInputProps?.onFocus?.();
    });

  const native = platformEnv.isNative;
  const android = platformEnv.isNativeAndroid;
  beforeEach(() => {
    platformEnv.isNative = true;
    platformEnv.isNativeAndroid = true;
  });
  afterEach(() => {
    platformEnv.isNative = native;
    platformEnv.isNativeAndroid = android;
  });

  it.each([
    [ESwapTabSwitchType.SWAP, '1.234585487845484454', '4'],
    [ESwapTabSwitchType.BRIDGE, '1.234585487845484454', '4'],
    [ESwapTabSwitchType.TWAP, '1.21145543325441112', '2'],
  ] as const)(
    'shows the leading digits after typing and a quote refresh (%s)',
    (tab, typed, lastKey) => {
      mockSwapType = tab;
      const partial = typed.slice(0, -1);
      const view = renderWithKeypad(ESwapDirectionType.FROM, partial);
      focusCard(1);
      act(() => {
        const edit = mockKeypadEditor?.applyKey(partial, lastKey, {
          maxDecimals: 18,
        });
        expect(edit).toEqual({ status: 'accepted', value: typed });
      });
      view.setAmount(typed);
      expect(mockFieldEditor?.caret).toBe(typed.length);
      blur();
      expect(mockFieldEditor?.caret).toBe(0);
      view.setAmount(typed);
      expect(mockFieldEditor?.caret).toBe(0);
      focusCard(2);
      expect(mockFieldEditor?.caret).toBe(typed.length);
    },
  );

  it('shows an unfocused fill from the start until editing', () => {
    const view = renderWithKeypad(ESwapDirectionType.FROM);
    view.setAmount(value);
    expect(mockFieldEditor?.caret).toBe(0);
    focusCard(1);
    expect(mockFieldEditor?.caret).toBe(value.length);
    blur();
    expect(mockFieldEditor?.caret).toBe(0);
  });

  it('reveals the cursor when moving across an unchanged long amount', () => {
    const view = renderWithKeypad(ESwapDirectionType.FROM, value);
    const move = (at: number) =>
      mockFieldEditor?.onSelection({ value, start: at, end: at });
    act(() => {
      mockLastInputProps?.onFocus?.();
      move(5);
    });
    act(() => move(value.length));
    expect(mockFieldEditor?.caret).toBe(value.length);
    act(() => move(3));
    expect(mockFieldEditor?.caret).toBe(3);
    act(() => {
      expect(mockKeypadEditor?.applyKey(value, 'backspace')).toEqual({
        status: 'accepted',
        value: '1.32284673677352793',
      });
    });
    view.setAmount('1.32284673677352793');
    expect(mockFieldEditor?.caret).toBe(2);
    blur();
    expect(mockFieldEditor?.caret).toBe(0);
  });

  it('edits the end only after a confirmed new or repeated Max/100% snapshot and preserves manual selection on failed/pending taps', () => {
    mockSwapType = ESwapTabSwitchType.BRIDGE;
    const view = renderWithKeypad(ESwapDirectionType.FROM, '0.1');
    focus();
    const beforeFillRevision = mockFieldEditor?.revision ?? 0;
    mockMaxSnapshot = { displayAmount: value };
    view.setAmount(value);
    // New value already resets once inside useAmountEditor; no double reset.
    expect(mockFieldEditor?.revision).toBe(beforeFillRevision + 1);
    expect(mockFieldEditor?.caret).toBe(value.length);
    act(() => mockFieldEditor?.onSelection({ value, start: 4, end: 4 }));
    const manualRevision = mockFieldEditor?.revision;
    // Failed/pending Max or 100% (including XMR payment check retry) commits no
    // new snapshot and must leave the manual selection intact.
    act(() => mockKeypadSelectStage?.(100));
    expect(view.onSelectPercentageStage).toHaveBeenCalledWith(100);
    act(() => view.getByTestId('swap-max-button').click());
    expect(view.onBalanceMaxPress).toHaveBeenCalledTimes(1);
    // Same-value unrelated rerender with identical snapshot or mismatched
    // snapshot must not reset either.
    view.setAmount(value);
    const prevSnapshot = mockMaxSnapshot;
    mockMaxSnapshot = { displayAmount: '999' };
    view.setAmount(value);
    mockMaxSnapshot = prevSnapshot;
    view.setAmount(value);
    expect(mockFieldEditor?.revision).toBe(manualRevision);
    expect(mockFieldEditor?.caret).toBe(4);
    act(() => {
      expect(mockKeypadEditor?.applyKey(value, '9')).toEqual({
        status: 'accepted',
        value: '1.3392284673677352793',
      });
    });
    // Confirmed repeated same-value Max commits a fresh snapshot identity.
    act(() => {
      mockKeypadEditor?.applyKey('1.3392284673677352793', 'backspace');
    });
    act(() => mockFieldEditor?.onSelection({ value, start: 4, end: 4 }));
    const beforeConfirmedMax = mockFieldEditor?.revision;
    act(() => mockKeypadSelectStage?.(100));
    mockMaxSnapshot = { displayAmount: value };
    view.setAmount(value);
    expect(mockFieldEditor?.revision).not.toBe(beforeConfirmedMax);
    expect(mockFieldEditor?.caret).toBe(value.length);
    const shortened = value.slice(0, -1);
    act(() => {
      const edit = mockKeypadEditor?.applyKey(value, 'backspace');
      expect(edit).toEqual({ status: 'accepted', value: shortened });
    });
    mockMaxSnapshot = undefined;
    view.setAmount(shortened);
    blur();
    expect(mockFieldEditor?.caret).toBe(0);
  });

  it('resets the selection when a balance Max tap commits the same value from manual input, leaving 50% alone', () => {
    const view = renderWithKeypad(ESwapDirectionType.FROM, value);
    focus();
    act(() => mockFieldEditor?.onSelection({ value, start: 4, end: 4 }));
    const revision = mockFieldEditor?.revision;
    act(() => mockKeypadSelectStage?.(50));
    expect(view.onSelectPercentageStage).toHaveBeenCalledWith(50);
    expect(mockFieldEditor?.revision).toBe(revision);
    act(() => view.getByTestId('swap-max-button').click());
    expect(view.onBalanceMaxPress).toHaveBeenCalledTimes(1);
    // Still untouched before Max commits a snapshot.
    expect(mockFieldEditor?.revision).toBe(revision);
    expect(mockFieldEditor?.caret).toBe(4);
    mockMaxSnapshot = { displayAmount: value };
    view.setAmount(value);
    expect(mockFieldEditor?.revision).not.toBe(revision);
    expect(mockFieldEditor?.caret).toBe(value.length);
  });

  it('keeps a tap between digits when focus and selection arrive together', () => {
    const text = '12345';
    renderWithKeypad(ESwapDirectionType.FROM, text);
    const before = mockFieldEditor?.caret;
    act(() => {
      mockLastInputProps?.onFocus?.();
      mockFieldEditor?.onSelection({ value: text, start: 2, end: 2 });
    });
    // Android echoes a changed caret back to the editor for the same text.
    expect(mockFieldEditor?.caret).toBe(before);
    act(() => {
      expect(mockKeypadEditor?.applyKey(text, 'backspace')).toEqual({
        status: 'accepted',
        value: '1345',
      });
    });
  });

  it('keeps a non-Max tap before the first digit while ignoring blur echoes and Max prefix taps', () => {
    const text = '12345';
    const view = renderWithKeypad(ESwapDirectionType.FROM, text);
    const before = mockFieldEditor?.caret;
    act(() => {
      mockLastInputProps?.onFocus?.();
      mockFieldEditor?.onSelection({ value: text, start: 0, end: 0 });
    });
    expect(mockFieldEditor?.caret).toBe(before);
    act(() => {
      expect(mockKeypadEditor?.applyKey(text, '9')).toEqual({
        status: 'accepted',
        value: '912345',
      });
    });
    view.setAmount('912345');
    expect(mockFieldEditor?.caret).toBe(1);
    blur();
    expect(mockFieldEditor?.caret).toBe(0);
    // Android echoes (0, 0) for the same text after blur; a card-blank refocus
    // must still open at the end.
    act(() =>
      mockFieldEditor?.onSelection({ value: '912345', start: 0, end: 0 }),
    );
    focusCard(1);
    expect(mockFieldEditor?.caret).toBe('912345'.length);
    act(() => {
      expect(mockKeypadEditor?.applyKey('912345', '8')).toEqual({
        status: 'accepted',
        value: '9123458',
      });
    });
    view.setAmount('9123458');
    blur();
    // Focus, tap before the first digit, and a batched key in the same tick.
    act(() => {
      mockLastInputProps?.onFocus?.();
      mockFieldEditor?.onSelection({ value: '9123458', start: 0, end: 0 });
      expect(mockKeypadEditor?.applyKey('9123458', '7')).toEqual({
        status: 'accepted',
        value: '79123458',
      });
    });
    view.setAmount('79123458');
    expect(mockFieldEditor?.caret).toBe(1);
    blur();
    mockMaxSnapshot = { displayAmount: value };
    view.setAmount(value);
    act(() => {
      mockLastInputProps?.onFocus?.();
      mockFieldEditor?.onSelection({ value, start: 4, end: 7 });
      mockFieldEditor?.onSelection({ value, start: 0, end: 0 });
    });
    expect(mockFieldEditor?.caret).toBe(value.length);
    blur();
    act(() => {
      mockLastInputProps?.onFocus?.();
      mockFieldEditor?.onSelection({ value, start: 4, end: 4 });
      mockFieldEditor?.onSelection({ value, start: 4, end: 7 });
    });
    expect(mockFieldEditor?.caret).toBe(0);
    act(() => {
      expect(mockKeypadEditor?.applyKey(value, '9')).toEqual({
        status: 'accepted',
        value: '1.3394673677352793',
      });
    });
  });

  it('inserts at index 0 on direct non-Max field taps when Android omits onSelectionChanged across bridge orders', () => {
    const view = renderWithKeypad(ESwapDirectionType.FROM, '12345');
    expect(mockFieldEditor?.caret).toBe(0);
    // Order 1: Fabric onTouchStart arrives before Nitro onFocus (no selection event).
    act(() => {
      mockKeypadTouchStart?.(touch(1));
      mockCardTouchStart?.(touch(1));
      mockLastInputProps?.onFocus?.();
    });
    expect(mockFieldEditor?.caret).toBe(0);
    act(() => {
      expect(mockKeypadEditor?.applyKey('12345', '9')).toEqual({
        status: 'accepted',
        value: '912345',
      });
    });
    view.setAmount('912345');
    expect(mockFieldEditor?.caret).toBe(1);
    blur();
    // Blur echo while unfocused must not leak into focus state.
    act(() =>
      mockFieldEditor?.onSelection({ value: '912345', start: 0, end: 0 }),
    );
    // Order 2: Nitro onFocus arrives right before Fabric onTouchStart in the same batch.
    act(() => {
      mockLastInputProps?.onFocus?.();
      mockKeypadTouchStart?.(touch(2));
      mockCardTouchStart?.(touch(2));
    });
    expect(mockFieldEditor?.caret).toBe(0);
    act(() => {
      expect(mockKeypadEditor?.applyKey('912345', '8')).toEqual({
        status: 'accepted',
        value: '8912345',
      });
    });
    view.setAmount('8912345');
    expect(mockFieldEditor?.caret).toBe(1);
    blur();
    // Order 3: Nitro onFocus commits before Fabric flushes onTouchStart.
    // No speculative end write occurs, so caret stays 0 without waiting on an echo.
    focus();
    expect(mockFieldEditor?.caret).toBe(0);
    act(() => {
      mockKeypadTouchStart?.(touch(3));
      mockCardTouchStart?.(touch(3));
    });
    expect(mockFieldEditor?.caret).toBe(0);
    act(() => {
      expect(mockKeypadEditor?.applyKey('8912345', '7')).toEqual({
        status: 'accepted',
        value: '78912345',
      });
    });
    view.setAmount('78912345');
    expect(mockFieldEditor?.caret).toBe(1);
    blur();
    // Order 4: Parent card press firing on the same direct field gesture must
    // not override index 0 to the end.
    act(() => {
      mockKeypadTouchStart?.(touch(4));
      mockCardTouchStart?.(touch(4));
      mockCardPress?.();
      mockLastInputProps?.onFocus?.();
    });
    expect(mockFieldEditor?.caret).toBe(0);
    act(() => {
      expect(mockKeypadEditor?.applyKey('78912345', '6')).toEqual({
        status: 'accepted',
        value: '678912345',
      });
    });
  });

  it('preserves a single genuine end tap when focus commits before the field touch with no separate echo', () => {
    const view = renderWithKeypad(ESwapDirectionType.FROM, '12345');
    expect(mockFieldEditor?.caret).toBe(0);
    // Order A: Nitro onFocus commits alone -> Fabric touch -> single native (5, 5).
    focus();
    expect(mockFieldEditor?.caret).toBe(0);
    act(() => {
      mockKeypadTouchStart?.(touch(6));
      mockCardTouchStart?.(touch(6));
    });
    act(() => {
      mockFieldEditor?.onSelection({ value: '12345', start: 5, end: 5 });
    });
    expect(mockFieldEditor?.caret).toBe(5);
    act(() => {
      expect(mockKeypadEditor?.applyKey('12345', '6')).toEqual({
        status: 'accepted',
        value: '123456',
      });
    });
    view.setAmount('123456');
    expect(mockFieldEditor?.caret).toBe(6);
    blur();
    // Order B: Nitro onFocus commits -> single native end tap -> late Fabric touch.
    focus();
    act(() => {
      mockFieldEditor?.onSelection({ value: '123456', start: 6, end: 6 });
    });
    act(() => {
      mockKeypadTouchStart?.(touch(7));
      mockCardTouchStart?.(touch(7));
    });
    expect(mockFieldEditor?.caret).toBe(6);
    act(() => {
      expect(mockKeypadEditor?.applyKey('123456', '7')).toEqual({
        status: 'accepted',
        value: '1234567',
      });
    });
    view.setAmount('1234567');
    blur();
    // Order C: Focus commits first, then batched (4, 4) -> (4, 7) range must not collapse.
    focus();
    expect(mockFieldEditor?.caret).toBe(0);
    act(() => {
      mockFieldEditor?.onSelection({ value: '1234567', start: 4, end: 4 });
      mockFieldEditor?.onSelection({ value: '1234567', start: 4, end: 7 });
    });
    expect(mockFieldEditor?.caret).toBe(0);
    act(() => {
      expect(mockKeypadEditor?.applyKey('1234567', '9')).toEqual({
        status: 'accepted',
        value: '12349',
      });
    });
  });

  it.each<
    [string, string, [number, number][], '6' | '9' | 'backspace', string]
  >([
    ['end', '12345', [[5, 5]], '6', '123456'],
    ['middle', '12345', [[2, 2]], 'backspace', '1345'],
    ['start without a callback', '12345', [], '9', '912345'],
    ['start', '12345', [[0, 0]], '9', '912345'],
    ['range', '12345', [[1, 4]], '9', '195'],
    [
      'two-step range',
      '1234567',
      [
        [4, 4],
        [4, 7],
      ],
      '9',
      '12349',
    ],
  ])(
    'edits the native %s across focus and touch orders',
    (_, text, selections, key, expected) => {
      const select = ([start, end]: [number, number]) =>
        mockFieldEditor?.onSelection({ value: text, start, end });
      const selection = () => selections.forEach(select);
      const fieldFocus = () => mockLastInputProps?.onFocus?.();
      const fieldTouch = () => touchField(10);
      const cardPress = () => mockCardPress?.();
      const batch = (...events: (() => void)[]) =>
        act(() => events.forEach((emit) => emit()));
      const check = (
        order: string,
        gesture: (view: ReturnType<typeof renderWithKeypad>) => void,
        caret = 0,
      ) => {
        const view = renderWithKeypad(ESwapDirectionType.FROM, text);
        if (mockMaxSnapshot) {
          focus();
          blur();
        }
        // A blur echo and a callback for an old value cannot affect the next tap.
        act(() => {
          select([0, 0]);
          mockFieldEditor?.onSelection({ value: '99999', start: 3, end: 3 });
        });
        expect(mockFieldEditor?.caret).toBe(0);
        gesture(view);
        expect({ order, caret: mockFieldEditor?.caret }).toEqual({
          order,
          caret,
        });
        act(() => {
          expect({
            order,
            edit: mockKeypadEditor?.applyKey(text, key),
          }).toEqual({
            order,
            edit: { status: 'accepted', value: expected },
          });
        });
        view.unmount();
      };

      // Android can send a single selection before focus, with no later callback.
      check('selection before focus', () => batch(selection, fieldFocus));
      check('render before focus', (view) => {
        batch(selection);
        expect(mockFieldEditor?.caret).toBe(0);
        view.setAmount(text);
        expect(mockFieldEditor?.caret).toBe(0);
        focus();
      });
      check('touch first', () => batch(fieldTouch, selection, fieldFocus));
      check('touch before focus', () =>
        batch(selection, fieldTouch, fieldFocus),
      );
      check('touch after focus', () => {
        batch(selection, fieldFocus);
        batch(fieldTouch);
      });
      check('focus first in batch', () => batch(fieldFocus, selection));
      // Only a collapsed caret arriving after focus commits can move the
      // rendered caret. A write over a native range would collapse it.
      const last = selections.at(-1);
      check(
        'focus commits first',
        () => {
          focus();
          batch(selection);
        },
        last && last[0] === last[1] ? last[1] : 0,
      );
      if (selections.length === 2) {
        check('range spans focus', () => {
          batch(() => select(selections[0]), fieldFocus);
          batch(() => select(selections[1]));
        });
      }
      // A Max field touch also bubbles to the card. Its press must preserve
      // the native range even if the card requests focus before Nitro reports it.
      if (!last || last[0] === last[1]) return;
      mockMaxSnapshot = { displayAmount: text };
      check('Max range before card press', () =>
        batch(fieldTouch, selection, cardPress, fieldFocus),
      );
      check('Max range across renders', (view) => {
        batch(fieldTouch);
        view.setAmount(text);
        batch(selection);
        view.setAmount(text);
        batch(cardPress, fieldFocus);
      });
      check('Max range before touch', () =>
        batch(selection, fieldTouch, cardPress, fieldFocus),
      );
      check('Max range before touch across renders', (view) => {
        batch(selection);
        view.setAmount(text);
        batch(fieldTouch, cardPress, fieldFocus);
      });
      check('Max range after card press', () =>
        batch(fieldTouch, cardPress, selection, fieldFocus),
      );
      check('Max range after focus', () =>
        batch(fieldTouch, cardPress, fieldFocus, selection),
      );
      if (selections.length === 2) {
        check('Max range spans card press and focus', () =>
          batch(
            fieldTouch,
            () => select(selections[0]),
            cardPress,
            fieldFocus,
            () => select(selections[1]),
          ),
        );
      }
    },
  );

  it.each([
    [true, 'field tap', '123459'],
    [true, 'card press', '123459'],
    [false, 'field tap', '912345'],
    [false, 'card touch without press', '912345'],
  ] as const)(
    'discards a cancelled range (Max=%s) before a new %s',
    (max, next, expected) => {
      const text = '12345';
      if (max) mockMaxSnapshot = { displayAmount: text };
      renderWithKeypad(ESwapDirectionType.FROM, text);
      act(() => {
        touchField(1);
        mockFieldEditor?.onSelection({ value: text, start: 1, end: 4 });
        if (next === 'field tap') {
          expect(mockCardTouchCancel).toBeDefined();
          mockCardTouchCancel?.(touch(10));
        }
      });
      act(() => {
        if (next === 'field tap') touchField(2);
        else mockCardTouchStart?.(touch(2));
        if (next !== 'card touch without press') mockCardPress?.();
        mockLastInputProps?.onFocus?.();
      });
      expect(mockFieldEditor?.caret).toBe(max ? text.length : 0);
      act(() => {
        expect(mockKeypadEditor?.applyKey(text, '9')).toEqual({
          status: 'accepted',
          value: expected,
        });
      });
    },
  );

  it('keeps an early selection after a prior abandoned touch and clears stale points or ranges on cancel', () => {
    const text = '12345';
    type IPrior = 'abandoned' | 'cancelled-point' | 'cancelled-range';
    type INext = {
      label: string;
      selection?: [number, number];
      cardPress?: boolean;
      cardBlank?: boolean;
      expected: (max: boolean) => { caret: number; value: string };
    };
    const priors: IPrior[] = [
      'abandoned',
      'cancelled-point',
      'cancelled-range',
    ];
    const nextCases: INext[] = [
      {
        label: 'early point without card press',
        selection: [2, 2],
        expected: (max) => ({
          caret: max ? text.length : 0,
          value: max ? '123459' : '129345',
        }),
      },
      {
        label: 'early point with card press',
        selection: [2, 2],
        cardPress: true,
        expected: (max) => ({
          caret: max ? text.length : 0,
          value: max ? '123459' : '129345',
        }),
      },
      {
        label: 'early end',
        selection: [5, 5],
        cardPress: true,
        expected: (max) => ({
          caret: max ? text.length : 0,
          value: '123459',
        }),
      },
      {
        label: 'early range with card press',
        selection: [1, 3],
        cardPress: true,
        expected: () => ({ caret: 0, value: '1945' }),
      },
      {
        label: 'start tap without callback',
        cardPress: true,
        expected: (max) => ({
          caret: max ? text.length : 0,
          value: max ? '123459' : '912345',
        }),
      },
      {
        label: 'card-blank press',
        cardBlank: true,
        expected: () => ({ caret: text.length, value: '123459' }),
      },
    ];

    const runCase = (max: boolean, prior: IPrior, next: INext) => {
      mockMaxSnapshot = max ? { displayAmount: text } : undefined;
      const view = renderWithKeypad(ESwapDirectionType.FROM, text);
      act(() => {
        touchField(1);
        if (prior === 'cancelled-point') {
          mockFieldEditor?.onSelection({ value: text, start: 4, end: 4 });
          expect(mockCardTouchCancel).toBeDefined();
          mockCardTouchCancel?.(touch(10));
        } else if (prior === 'cancelled-range') {
          mockFieldEditor?.onSelection({ value: text, start: 1, end: 4 });
          expect(mockCardTouchCancel).toBeDefined();
          mockCardTouchCancel?.(touch(10));
        }
      });
      if (next.cardBlank) {
        focusCard(2);
      } else {
        act(() => {
          if (next.selection) {
            mockFieldEditor?.onSelection({
              value: text,
              start: next.selection[0],
              end: next.selection[1],
            });
          }
          touchField(2);
          if (next.cardPress) mockCardPress?.();
          mockLastInputProps?.onFocus?.();
        });
      }
      const expected = next.expected(max);
      expect({
        max,
        prior,
        next: next.label,
        caret: mockFieldEditor?.caret,
      }).toEqual({
        max,
        prior,
        next: next.label,
        caret: expected.caret,
      });
      // A cancel arriving while focused leaves the live edit untouched.
      act(() => mockCardTouchCancel?.(touch(20)));
      act(() => {
        expect({
          max,
          prior,
          next: next.label,
          edit: mockKeypadEditor?.applyKey(text, '9'),
        }).toEqual({
          max,
          prior,
          next: next.label,
          edit: { status: 'accepted', value: expected.value },
        });
      });
      // Blur always restores the leading prefix and drops gesture state.
      blur();
      expect(mockFieldEditor?.caret).toBe(0);
      view.unmount();
    };

    for (const max of [false, true]) {
      for (const prior of priors) {
        for (const next of nextCases) runCase(max, prior, next);
      }
    }
  });

  it('drops stale post-blur/old-revision selections and keeps pre-focus Max and card-blank rules', () => {
    const view = renderWithKeypad(ESwapDirectionType.FROM, '12345');
    focus();
    const stalePreBlurOnSelection = mockFieldEditor?.onSelection;
    // Post-blur pre-commit stale non-zero selection in the same tick as blur.
    act(() => {
      mockLastInputProps?.onBlur?.();
      mockFieldEditor?.onSelection({ value: '12345', start: 3, end: 3 });
    });
    // Old-revision callback arriving after blur commit must also be ignored.
    act(() => {
      stalePreBlurOnSelection?.({ value: '12345', start: 4, end: 4 });
    });
    // Next direct index-0 tap (no selection event) must still edit at 0.
    focus();
    act(() => {
      expect(mockKeypadEditor?.applyKey('12345', '9')).toEqual({
        status: 'accepted',
        value: '912345',
      });
    });
    view.setAmount('912345');
    blur();
    // Pre-focus selection abandoned by a value change must not leak into focus.
    act(() => {
      mockFieldEditor?.onSelection({ value: '912345', start: 5, end: 5 });
    });
    view.setAmount('54321');
    view.setAmount('912345');
    focus();
    act(() => {
      expect(mockKeypadEditor?.applyKey('912345', '8')).toEqual({
        status: 'accepted',
        value: '8912345',
      });
    });
    view.setAmount('8912345');
    blur();
    // Blurred Max with pre-focus point tap still opens at end, while pre-focus
    // deliberate range is preserved without collapsing.
    mockMaxSnapshot = { displayAmount: value };
    view.setAmount(value);
    act(() => {
      mockFieldEditor?.onSelection({ value, start: 4, end: 4 });
      mockLastInputProps?.onFocus?.();
    });
    expect(mockFieldEditor?.caret).toBe(value.length);
    blur();
    act(() => {
      mockFieldEditor?.onSelection({ value, start: 4, end: 7 });
      mockFieldEditor?.onSelection({ value, start: 0, end: 0 });
      mockLastInputProps?.onFocus?.();
    });
    expect(mockFieldEditor?.caret).toBe(value.length);
    blur();
    act(() => {
      mockFieldEditor?.onSelection({ value, start: 4, end: 7 });
      mockLastInputProps?.onFocus?.();
    });
    expect(mockFieldEditor?.caret).toBe(0);
    act(() => {
      expect(mockKeypadEditor?.applyKey(value, '9')).toEqual({
        status: 'accepted',
        value: '1.3394673677352793',
      });
    });
  });

  it('lets real native selections override seeded 0 and opens at the end for card-blank, cancelled, and Max touches', () => {
    const view = renderWithKeypad(ESwapDirectionType.FROM, '12345');
    // Unrelated rerender between touch and focus keeps the direct touch valid.
    act(() => {
      mockKeypadTouchStart?.(touch(10));
      mockCardTouchStart?.(touch(10));
    });
    view.setAmount('12345');
    focus();
    expect(mockFieldEditor?.caret).toBe(0);
    // Subsequent middle selection overrides the seeded 0.
    act(() => {
      mockFieldEditor?.onSelection({ value: '12345', start: 2, end: 2 });
    });
    expect(mockFieldEditor?.caret).toBe(2);
    act(() => {
      expect(mockKeypadEditor?.applyKey('12345', 'backspace')).toEqual({
        status: 'accepted',
        value: '1345',
      });
    });
    view.setAmount('1345');
    blur();
    // Direct tap right of digits: native emits selection at end, overriding seeded 0.
    act(() => {
      mockKeypadTouchStart?.(touch(11));
      mockCardTouchStart?.(touch(11));
      mockLastInputProps?.onFocus?.();
    });
    expect(mockFieldEditor?.caret).toBe(0);
    act(() => {
      mockFieldEditor?.onSelection({ value: '1345', start: 4, end: 4 });
    });
    expect(mockFieldEditor?.caret).toBe(4);
    act(() => {
      expect(mockKeypadEditor?.applyKey('1345', '6')).toEqual({
        status: 'accepted',
        value: '13456',
      });
    });
    view.setAmount('13456');
    blur();
    // Cancelled field touch (no focus) followed by a card-blank press opens at end.
    act(() => {
      touchField(12);
      mockFieldEditor?.onSelection({ value: '13456', start: 1, end: 4 });
    });
    mockFocus.mockClear();
    focusCard(13);
    expect(mockFocus).toHaveBeenCalledTimes(1);
    expect(mockFieldEditor?.caret).toBe('13456'.length);
    act(() => {
      expect(mockKeypadEditor?.applyKey('13456', '7')).toEqual({
        status: 'accepted',
        value: '134567',
      });
    });
    view.setAmount('134567');
    blur();
    // Direct tap on a blurred Max amount still opens at the end.
    mockMaxSnapshot = { displayAmount: value };
    view.setAmount(value);
    act(() => {
      touchField(14);
      mockFieldEditor?.onSelection({ value, start: 2, end: 2 });
      mockCardPress?.();
      mockLastInputProps?.onFocus?.();
    });
    expect(mockFieldEditor?.caret).toBe(value.length);
    act(() => {
      expect(mockKeypadEditor?.applyKey(value, 'backspace')).toEqual({
        status: 'accepted',
        value: value.slice(0, -1),
      });
    });
  });

  it('preserves a live range when Android batches a caret move and selection while focused', () => {
    const view = renderWithKeypad(ESwapDirectionType.FROM, value);
    focus();
    const initial = mockFieldEditor?.caret;
    act(() => {
      mockFieldEditor?.onSelection({ value, start: 4, end: 4 });
      mockFieldEditor?.onSelection({ value, start: 4, end: 7 });
    });
    expect(mockFieldEditor?.caret).toBe(initial);
    const stale = mockFieldEditor?.onSelection;
    act(() => {
      expect(mockKeypadEditor?.applyKey(value, '9')).toEqual({
        status: 'accepted',
        value: '1.3394673677352793',
      });
    });
    const edited = '1.3394673677352793';
    view.setAmount(edited);
    expect(mockFieldEditor?.caret).toBe(5);
    act(() => stale?.({ value, start: 2, end: 2 }));
    expect(mockFieldEditor?.caret).toBe(5);
    act(() =>
      mockFieldEditor?.onSelection({ value: edited, start: 10, end: 10 }),
    );
    expect(mockFieldEditor?.caret).toBe(10);
    act(() => {
      mockFieldEditor?.onSelection({ value: edited, start: 4, end: 4 });
      mockFieldEditor?.onSelection({ value: edited, start: 4, end: 7 });
    });
    expect(mockFieldEditor?.caret).toBe(10);
    act(() => {
      mockFieldEditor?.onSelection({ value: edited, start: 4, end: 7 });
      mockFieldEditor?.onSelection({ value: edited, start: 12, end: 12 });
    });
    expect(mockFieldEditor?.caret).toBe(12);
    act(() => {
      mockFieldEditor?.onSelection({ value: edited, start: 4, end: 4 });
      mockFieldEditor?.onSelection({ value: edited, start: 4, end: 7 });
    });
    expect(mockFieldEditor?.caret).toBe(12);
    act(() => {
      expect(mockKeypadEditor?.applyKey(edited, '0')).toEqual({
        status: 'accepted',
        value: '1.33073677352793',
      });
    });
  });

  it('does not transfer focus when the Limit field is replaced without a blur', () => {
    mockSwapType = ESwapTabSwitchType.LIMIT;
    const view = renderWithKeypad(ESwapDirectionType.FROM, value);
    focus();
    mockSwapType = ESwapTabSwitchType.SWAP;
    view.setAmount('');
    expect(mockKeypadVisible).toBe(false);
    expect(view.store.lower()).toBe(false);
    mockSwapType = ESwapTabSwitchType.LIMIT;
    view.setAmount(value);
    expect(view.store.lower()).toBe(false);
  });

  it('keeps the manual edit position when replacing a selected digit with itself', () => {
    renderWithKeypad(ESwapDirectionType.FROM, value);
    act(() => {
      mockLastInputProps?.onFocus?.();
      mockFieldEditor?.onSelection({ value, start: 6, end: 7 });
    });
    // Sending a different caret here would collapse Android's live range.
    expect(mockFieldEditor?.caret).toBe(0);
    act(() => {
      mockKeypadEditor?.applyKey(value, '8');
    });
    expect(mockFieldEditor?.caret).toBe(7);
    blur();
    expect(mockFieldEditor?.caret).toBe(0);
  });

  it.each([
    [ESwapDirectionType.FROM, 'keyboard'],
    [ESwapDirectionType.TO, 'keyboard'],
    [ESwapDirectionType.FROM, 'outside tap'],
    [ESwapDirectionType.TO, 'outside tap'],
  ] as const)(
    'ends a Limit %s edit on %s dismissal',
    (direction, dismissal) => {
      mockSwapType = ESwapTabSwitchType.LIMIT;
      const remove = jest.fn();
      mockListen.mockReturnValue({ remove });
      const { store } = renderWithKeypad(direction, '1.2145454556477');
      expect(mockFieldEditor).toBeUndefined();
      expect(mockListen).not.toHaveBeenCalled();
      focus();
      mockSetSelection.mockClear();
      if (dismissal === 'keyboard') {
        const [event, hide] = mockListen.mock.calls[0];
        expect(event).toBe('keyboardDidHide');
        act(hide);
      } else {
        // A tap in the text must only reposition the caret.
        mockLastInputProps?.onTouchStart?.(touch(1));
        store.handlePageTouchStart(touch(1));
        expect(mockBlur).not.toHaveBeenCalled();
        store.handlePageTouchStart(touch(2));
      }
      expect(mockBlur).toHaveBeenCalledTimes(1);
      blur();
      expect(mockSetSelection).toHaveBeenLastCalledWith(0, 0);
      expect(remove).toHaveBeenCalledTimes(1);
      store.handlePageTouchStart(touch(3));
      expect(mockBlur).toHaveBeenCalledTimes(1);
    },
  );

  it('shows the start and releases Back when reversing a focused Limit price', () => {
    const store = createSwapAmountKeypadStore();
    const token = { networkId: 'evm--1', contractAddress: '', decimals: 18 };
    const price = (reverse: boolean) => (
      <SwapAmountKeypadContext.Provider value={store}>
        <LimitRateInput
          fromTokenInfo={{ ...token, symbol: 'WETH' }}
          toTokenInfo={{ ...token, symbol: 'USDC', decimals: 6 }}
          inputRate={reverse ? '0.00063091029983861321' : '1585.011372'}
          reverse={reverse}
          onChangeText={jest.fn()}
          onReverseChange={jest.fn()}
        />
      </SwapAmountKeypadContext.Provider>
    );
    const view = render(price(false));
    focus();
    expect(mockLastInputProps?.selection).toBeUndefined();
    view.rerender(price(true));
    expect(mockLastInputProps?.selection).toEqual({ start: 0, end: 0 });
    expect(store.lower()).toBe(false);
  });

  it('moves the system caret to a new or repeated Limit Max but not on manual edits', () => {
    mockSwapType = ESwapTabSwitchType.LIMIT;
    const view = renderWithKeypad(ESwapDirectionType.FROM, '1');
    focus();
    mockSetSelection.mockClear();
    view.setAmount('12');
    expect(mockSetSelection).not.toHaveBeenCalled();
    for (const index of [1, 2]) {
      mockMaxSnapshot = { displayAmount: value };
      view.setAmount(value);
      expect(mockSetSelection).toHaveBeenCalledTimes(index);
      expect(mockSetSelection).toHaveBeenLastCalledWith(
        value.length,
        value.length,
      );
    }
  });

  it('leaves other platforms at their usual caret', () => {
    platformEnv.isNativeAndroid = false;
    const text = '12345';
    const view = renderWithKeypad(ESwapDirectionType.FROM, text);
    expect(mockCardTouchCancel).toBeUndefined();
    expect(mockFieldEditor?.caret).toBe(text.length);
    focus();
    act(() => mockFieldEditor?.onSelection({ value: text, start: 2, end: 3 }));
    mockMaxSnapshot = { displayAmount: text };
    view.setAmount(text);
    act(() => {
      expect(mockKeypadEditor?.applyKey(text, '9')).toEqual({
        status: 'accepted',
        value: '12945',
      });
    });
  });
});

it('reclaims 18pt from card padding only on the short phone form', () => {
  const store = createSwapAmountKeypadStore();
  const cards = (mode: ISwapKeypadSpacing) => (
    <SwapAmountKeypadContext.Provider value={store}>
      <SwapKeypadFormContext.Provider value={mode}>
        {[ESwapDirectionType.FROM, ESwapDirectionType.TO].map((direction) => (
          <SwapInputContainer
            key={direction}
            direction={direction}
            amountValue=""
            balance=""
            onSelectToken={jest.fn()}
          />
        ))}
      </SwapKeypadFormContext.Provider>
    </SwapAmountKeypadContext.Provider>
  );
  const { container, rerender } = render(cards('normal'));
  const padding = () =>
    Array.from(container.children, (node) => [
      node.getAttribute('data-pt'),
      node.getAttribute('data-pb'),
    ]);
  for (const mode of ['normal', 'compact'] as const) {
    rerender(cards(mode));
    expect(padding()).toEqual([
      ['$2', '$3.5'],
      ['$2', '$1.5'],
    ]);
  }
  rerender(cards('short'));
  expect(padding()).toEqual([
    [null, '$2.5'],
    ['$2', '$0'],
  ]);
});

it('with the in-app keypad the pay amount keeps the system keyboard and its bar down', () => {
  const view = renderWithKeypad(ESwapDirectionType.FROM);

  expect(mockFieldEditor).toBeDefined();
  expect(mockFieldEditor).toBe(mockKeypadEditor);
  expect(view.queryByTestId('keyboard-stages')).toBeNull();
  expect(
    view.getByTestId('amount').getAttribute('data-accessory-id'),
  ).toBeNull();
});

it('with the in-app keypad focusing the pay amount leaves the Android percentage bar down', () => {
  renderWithKeypad(ESwapDirectionType.FROM);

  act(() => mockLastInputProps?.onFocus?.());

  expect(mockSetInAppNotification).not.toHaveBeenCalled();
});

it('reveals the scrolled phone form once on keypad focus and not on quote refresh or Limit', () => {
  const store = createSwapAmountKeypadStore();
  const reveal = jest.fn();
  store.registerFormRevealer(reveal);
  const renderPay = (value: string, inputLoading = false) => (
    <SwapAmountKeypadContext.Provider value={store}>
      <SwapInputContainer
        direction={ESwapDirectionType.FROM}
        amountValue={value}
        inputLoading={inputLoading}
        balance=""
        onSelectToken={jest.fn()}
      />
    </SwapAmountKeypadContext.Provider>
  );

  const view = render(renderPay('10'));
  act(() => mockLastInputProps?.onFocus?.());
  expect(reveal).toHaveBeenCalledTimes(1);

  // Quote refresh and redundant focus while already open do not scroll again.
  view.rerender(renderPay('10', true));
  view.rerender(renderPay('10', false));
  act(() => mockLastInputProps?.onFocus?.());
  expect(reveal).toHaveBeenCalledTimes(1);

  // After blur, focusing again reveals once more.
  act(() => mockLastInputProps?.onBlur?.());
  act(() => mockLastInputProps?.onFocus?.());
  expect(reveal).toHaveBeenCalledTimes(2);
  view.unmount();

  // Limit uses the system keyboard instead of the in-app keypad.
  mockSwapType = ESwapTabSwitchType.LIMIT;
  try {
    render(renderPay('10'));
    act(() => mockLastInputProps?.onFocus?.());
    expect(reveal).toHaveBeenCalledTimes(2);
  } finally {
    mockSwapType = ESwapTabSwitchType.SWAP;
  }
});

it('with the in-app keypad each card names its amount for screen readers', () => {
  const pay = renderWithKeypad(ESwapDirectionType.FROM);
  expect(mockLastInputProps?.['aria-label']).toBe('swap_page.from');
  pay.unmount();

  renderWithKeypad(ESwapDirectionType.TO);
  expect(mockLastInputProps?.['aria-label']).toBe('swap_page.to');
  expect(mockLastInputProps?.showSoftInputOnFocus).toBeUndefined();
  expect(mockLastInputProps?.disableKeyboardShortcuts).toBeUndefined();
});

describe('funding entry looking up its pay token', () => {
  const renderSide = (direction = ESwapDirectionType.FROM) => {
    const element = () => (
      <SwapInputContainer
        autoFocusOnPageFocus
        direction={direction}
        amountValue=""
        balance=""
        onSelectToken={jest.fn()}
      />
    );
    const view = render(element());
    return { ...view, rerenderSide: () => view.rerender(element()) };
  };

  it('keeps the selector and amount as skeletons instead of an empty selector', () => {
    mockSourceLoading = true;
    const view = renderSide();
    const amount = view.getByTestId('amount');
    expect(amount.dataset.selectorLoading).toBe('true');
    expect(amount.dataset.inputLoading).toBe('true');
  });

  it('falls back to the empty selector once the lookup settles with nothing', () => {
    mockSourceLoading = true;
    const view = renderSide();
    mockSourceLoading = false;
    view.rerenderSide();
    const amount = view.getByTestId('amount');
    expect(amount.dataset.selectorLoading).toBe('false');
    expect(amount.dataset.inputLoading).toBe('false');
  });

  it('shows a token already on the pay side, and leaves the receive side alone', () => {
    mockSourceLoading = true;
    mockFromTokenState = {
      status: 'ready',
      token: { symbol: 'USDT', networkId: 'evm--1' },
    };
    const payView = renderSide();
    const pay = payView.getByTestId('amount');
    expect(pay.dataset.selectorLoading).toBe('false');
    expect(pay.dataset.inputLoading).toBe('false');
    payView.unmount();

    const receive = renderSide(ESwapDirectionType.TO).getByTestId('amount');
    expect(receive.dataset.inputLoading).toBe('false');
  });

  it('focuses the pay amount only after the lookup settles', () => {
    mockSourceLoading = true;
    const view = renderSide();
    act(() => {
      jest.advanceTimersByTime(400);
    });
    expect(mockFocus).not.toHaveBeenCalled();
    mockSourceLoading = false;
    view.rerenderSide();
    act(() => {
      jest.advanceTimersByTime(400);
    });
    expect(mockFocus).toHaveBeenCalledTimes(1);
  });
});
