/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, render, screen } from '@testing-library/react';
import { createStore } from 'jotai';

import {
  ProviderJotaiContextSwap,
  swapFromTokenAmountAtom,
  swapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap/atoms';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import { SwapTestIDs } from '../../testIDs';

import SwapActionsState from './SwapActionsState';
import {
  SwapAmountKeypadContext,
  SwapKeypadFormContext,
  createSwapAmountKeypadStore,
} from './SwapAmountKeypadContext';

import type { ISwapKeypadSpacing } from './SwapAmountKeypadContext';

const mockLayouts = new WeakMap<Element, (() => void) | undefined>();
let mockButtonBottom = 0;
let mockDesktopModal = false;
let mockRestricted = false;

jest.mock('@onekeyhq/components', () => {
  const measureInWindow = (
    report: (x: number, y: number, width: number, height: number) => void,
  ) => report(0, mockButtonBottom - 50, 353, 50);
  function Stack({
    children,
    gap,
    onLayout,
  }: PropsWithChildren<{
    gap?: string;
    onLayout?: () => void;
  }>) {
    return (
      <div
        data-gap={gap}
        ref={(node) => {
          if (node) mockLayouts.set(node, onLayout);
        }}
      >
        {children}
      </div>
    );
  }
  return {
    Stack,
    XStack: Stack,
    YStack: Stack,
    Button: ({
      testID,
      ref,
    }: {
      testID: string;
      ref?: (node: HTMLButtonElement | null) => void;
    }) => (
      <button
        type="button"
        aria-label={testID}
        data-testid={testID}
        ref={(node) => ref?.(node && Object.assign(node, { measureInWindow }))}
      />
    ),
    Switch: () => <input type="checkbox" />,
    Icon: () => null,
    Popover: () => null,
    Tooltip: () => null,
    Page: { Footer: Stack },
    ESwitchSize: { extraSmall: 'extraSmall' },
    BUTTON_DISABLED_COLORS: {},
    useIsOverlayPage: () => mockDesktopModal,
    useMedia: () => ({ md: !mockDesktopModal, gtMd: mockDesktopModal }),
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true, isNativeIOS: true },
}));
jest.mock(
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  () => ({}),
);
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms')
  >('@onekeyhq/kit-bg/src/states/jotai/atoms'),
  useSettingsAtom: () => [{ swapIncognitoMode: true }, jest.fn()],
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap/actions', () => ({
  useSwapActions: () => ({
    current: {
      cleanQuoteInterval: jest.fn(),
      closeQuoteEvent: jest.fn(),
      quoteAction: jest.fn(),
    },
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => false,
}));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('@onekeyhq/kit/src/hooks/usePrivacyRegionCheck', () => ({
  usePrivacyRegionCheck: () => ({
    status: mockRestricted ? 'restricted' : 'allowed',
    isBlocked: mockRestricted,
  }),
}));
jest.mock('@onekeyhq/kit/src/components/PrivacyRegionNotice', () => ({
  PrivacyRegionNotice: () => <div role="alert" />,
}));
jest.mock('../../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({ isAddressInfoReady: true }),
  useSwapRecipientAddressInfo: () => undefined,
}));
jest.mock('../../hooks/useSettledSwapRecipientRequired', () => ({
  useSettledSwapRecipientRequired: () => false,
}));
jest.mock('../../hooks/useSwapCreateAddress', () => ({
  useSwapCreateAddressPress: jest.fn(),
}));
jest.mock('../../hooks/useSwapDepositEntry', () => ({
  useSwapDepositEntryPress: jest.fn(),
}));
jest.mock('../../hooks/useSwapStockTopUp', () => ({
  useSwapStockTopUpRequest: jest.fn(),
  useSwapStockTopUpSourcePrewarm: jest.fn(),
}));
jest.mock('../../hooks/useSwapIncognitoRecipientInput', () => ({
  ...jest.requireActual<
    typeof import('../../hooks/useSwapIncognitoRecipientInput')
  >('../../hooks/useSwapIncognitoRecipientInput'),
  useSwapIncognitoRecipientInput: () => ({ inputText: '', queryResult: {} }),
}));
jest.mock('../../hooks/useSwapState', () => ({
  useSwapActionState: () => ({ label: 'Swap', disabled: false }),
  useSwapQuoteProgressState: () => ({ phase: 'HasQuote' }),
  useSwapSlippagePercentageModeInfo: () => ({
    slippageItem: { key: 'auto', value: '0.5' },
  }),
}));
jest.mock('./SwapIncognitoRecipientInput', () => ({
  SwapIncognitoRecipientInput: ({ visible }: { visible: boolean }) =>
    visible ? <input /> : null,
}));
jest.mock('./SwapRecipientRow', () => ({
  SwapRecipientRow: () => null,
  useSwapRecipientLabels: () => ({}),
}));
jest.mock('./SwapInputContainer', () => ({
  PercentageStageOnKeyboard: () => null,
}));
jest.mock('./SwapSavingsReveal', () => ({ SwapSavingsReveal: () => null }));
jest.mock('./SwapSmoothReveal', () => ({ SwapSmoothReveal: () => null }));
jest.mock('./SwapXmrPrivacyNotice', () => ({
  SwapXmrPrivacyNotice: () => null,
}));

function setup(tab = ESwapTabSwitchType.SWAP) {
  const swap = createStore();
  swap.set(swapTypeSwitchAtom(), tab);
  swap.set(swapFromTokenAmountAtom(), { value: '10', isInput: true });
  const keypad = createSwapAmountKeypadStore();
  const page = (spacing?: ISwapKeypadSpacing, withKeypad = true) => (
    <ProviderJotaiContextSwap store={swap}>
      <SwapAmountKeypadContext.Provider value={withKeypad ? keypad : undefined}>
        <SwapKeypadFormContext.Provider value={spacing}>
          <SwapActionsState
            onPreSwap={jest.fn()}
            onOpenRecipientAddress={jest.fn()}
          />
        </SwapKeypadFormContext.Provider>
      </SwapAmountKeypadContext.Provider>
    </ProviderJotaiContextSwap>
  );
  return { keypad, page };
}

beforeEach(() => {
  mockDesktopModal = false;
  mockRestricted = false;
  mockButtonBottom = 378;
});

test.each([false, true])(
  'only the gap above the action shrinks (restricted=%s)',
  (restricted) => {
    mockRestricted = restricted;
    const { page, keypad } = setup();
    const { container, rerender } = render(page('normal'));
    for (const [spacing, gap] of [
      ['normal', '$4'],
      ['compact', '$2'],
      ['short', '$1'],
    ] as const) {
      rerender(page(spacing));
      // A separate notice at form level would add a second shrinking gap.
      expect(container.childElementCount).toBe(1);
      const group = container.firstElementChild;
      expect(group?.getAttribute('data-gap')).toBe('$5');
      expect(group && mockLayouts.get(group)).toBeUndefined();
      expect(Boolean(screen.queryByRole('alert'))).toBe(restricted);
      const actions = group?.lastElementChild;
      expect(actions?.getAttribute('data-gap')).toBe(gap);
      expect(actions?.childElementCount).toBe(2);
      const meta = actions?.firstElementChild;
      expect(meta?.getAttribute('data-gap')).toBe('$4');
      expect(meta?.contains(screen.getByRole('checkbox'))).toBe(true);
      expect(meta?.contains(screen.getByRole('textbox'))).toBe(true);
      const button = screen.getByTestId(SwapTestIDs.swapButton);
      expect(actions?.lastElementChild?.contains(button)).toBe(true);
      expect(keypad.formButtonRef.current).toBe(button);
    }
  },
);

test('preserves the focused recipient and button across region and form changes', () => {
  const { page } = setup();
  const { rerender } = render(page('normal'));
  const input = screen.getByRole('textbox');
  const button = screen.getByTestId(SwapTestIDs.swapButton);
  input.focus();
  for (const [restricted, spacing] of [
    [true, 'normal'],
    [false, 'normal'],
    [false, undefined],
    [false, 'normal'],
  ] as const) {
    mockRestricted = restricted;
    rerender(page(spacing));
    expect(Boolean(screen.queryByRole('alert'))).toBe(restricted);
    expect(screen.getByRole('textbox')).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(screen.getByTestId(SwapTestIDs.swapButton)).toBe(button);
  }
});

test('keeps the region notice visible without a keypad, including desktop modals', () => {
  mockRestricted = true;
  const { page } = setup();
  const { rerender } = render(page(undefined, false));
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(screen.getByTestId(SwapTestIDs.swapButton)).toBeTruthy();
  mockDesktopModal = true;
  rerender(page(undefined, false));
  expect(screen.getByRole('alert')).toBeTruthy();
});

test('Stocks remeasures the action when only the outer stack moves by 32pt', () => {
  const { keypad, page } = setup(ESwapTabSwitchType.STOCK);
  const { container } = render(page());
  const outer = container.firstElementChild;
  const onLayout = outer ? mockLayouts.get(outer) : undefined;
  expect(onLayout).toBeDefined();
  expect(keypad.getState().slotWanted).toBe(true);
  expect(keypad.getState().actionBottom).toBe(378);
  for (const bottom of [410, 378]) {
    mockButtonBottom = bottom;
    act(() => onLayout?.());
    expect(keypad.getState().actionBottom).toBe(bottom);
  }
});
