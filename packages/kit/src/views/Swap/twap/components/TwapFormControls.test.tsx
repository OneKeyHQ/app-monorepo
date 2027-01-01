/** @jest-environment jsdom */
import { useState } from 'react';
import type { PropsWithChildren } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import mockMessages from '@onekeyhq/shared/src/locale/json/zh_CN.json';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ESwapTwapFormError,
  getSwapTwapProtectionTier,
  parseSwapTwapQuote,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type { ISwapTwapQuoteResult } from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  COMPACT_RATE_MIN_FONT_SIZE,
  resolveCompactRateFontSize,
} from '../../components/LimitRateInput';
import {
  SwapAmountKeypadContext,
  createSwapAmountKeypadStore,
} from '../../pages/components/SwapAmountKeypadContext';
import { useTwapProtectionInput } from '../hooks/useTwapProtectionInput';
import { createTwapVisit } from '../utils/twapAnalytics';

import {
  TwapActionSection,
  TwapPriceProtectionCard,
  TwapRateProviderRow,
  TwapScheduleControls,
} from './TwapFormControls';

jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  Keyboard: { addListener: () => ({ remove: jest.fn() }) },
}));

jest.mock('@onekeyhq/components', () => {
  const { forwardRef, useState: useMockState } =
    jest.requireActual<typeof import('react')>('react');
  function MockBox({
    children,
    onPress,
    onLayout,
    testID,
    bg,
    accessibilityLabel,
    borderColor,
    borderBottomColor,
    hitSlop,
    flexWrap,
    width,
  }: PropsWithChildren<{
    onPress?: (event?: { stopPropagation?: () => void }) => void;
    onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void;
    testID?: string;
    bg?: string;
    accessibilityLabel?: string;
    borderColor?: string;
    borderBottomColor?: string;
    width?: number;
    flexWrap?: string;
    hitSlop?: { top?: number; bottom?: number; left?: number; right?: number };
  }>) {
    const sharedProps = {
      'data-testid': testID,
      'data-bg': bg,
      'aria-label': accessibilityLabel,
      'data-border-color': borderColor,
      'data-border-bottom-color': borderBottomColor,
      'data-width': width,
      'data-wrap': flexWrap,
      'data-hit-slop': hitSlop ? JSON.stringify(hitSlop) : undefined,
      'data-has-onlayout': onLayout ? 'true' : undefined,
      onDoubleClick: onLayout
        ? (event: React.MouseEvent<HTMLDivElement>) => {
            const layoutWidth = Number(
              event.currentTarget.getAttribute('data-layout-width') ?? '0',
            );
            onLayout({ nativeEvent: { layout: { width: layoutWidth } } });
          }
        : undefined,
    };
    return onPress ? (
      <div
        role="presentation"
        {...sharedProps}
        onClick={(event) => onPress(event)}
      >
        {children}
      </div>
    ) : (
      <div {...sharedProps}>{children}</div>
    );
  }
  function MockText({
    children,
    testID,
    color,
    maxFontSizeMultiplier,
  }: PropsWithChildren<{
    testID?: string;
    color?: string;
    maxFontSizeMultiplier?: number;
  }>) {
    return (
      <span
        data-testid={testID}
        data-color={color}
        data-max-font-scale={maxFontSizeMultiplier}
      >
        {children}
      </span>
    );
  }
  const MockInput = forwardRef<
    HTMLInputElement,
    {
      testID?: string;
      accessibilityLabel?: string;
      value?: string;
      placeholder?: string;
      editable?: boolean;
      fontSize?: number;
      color?: string;
      maxFontSizeMultiplier?: number;
      onChangeText?: (text: string) => void;
      onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void;
      onKeyPress?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
      onPaste?: () => void;
      onFocus?: () => void;
      onBlur?: () => void;
    }
  >(function MockInput(
    {
      testID,
      accessibilityLabel,
      value,
      placeholder,
      editable,
      fontSize,
      color,
      maxFontSizeMultiplier,
      onChangeText,
      onChange,
      onKeyPress,
      onPaste,
      onFocus,
      onBlur,
    },
    ref,
  ) {
    return (
      <input
        ref={ref}
        data-testid={testID}
        aria-label={accessibilityLabel}
        data-font-size={fontSize}
        data-color={color}
        data-max-font-scale={maxFontSizeMultiplier}
        value={value ?? ''}
        placeholder={placeholder}
        readOnly={editable === false}
        onFocus={() => onFocus?.()}
        onKeyDown={onKeyPress}
        onPaste={onPaste}
        onChange={(event) => {
          onChange?.(event);
          onChangeText?.(event.target.value);
        }}
        onBlur={() => onBlur?.()}
      />
    );
  });
  function MockDashText({
    children,
    tooltip,
    tabIndex,
  }: PropsWithChildren<{ tooltip: string; tabIndex: number }>) {
    const [open, setOpen] = useMockState(false);
    return (
      <>
        <span
          tabIndex={tabIndex}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
        >
          {children}
        </span>
        {open ? tooltip : null}
      </>
    );
  }
  function MockSelect({
    testID,
    renderTrigger,
  }: {
    testID?: string;
    renderTrigger?: () => JSX.Element;
  }) {
    return <div data-testid={testID}>{renderTrigger?.()}</div>;
  }
  return {
    Button: MockBox,
    ButtonFrame: ({
      children,
      onPress,
      testID,
      accessibilityLabel,
      hitSlop,
    }: Parameters<typeof MockBox>[0]) => (
      <button
        type="button"
        data-testid={testID}
        aria-label={accessibilityLabel}
        data-hit-slop={hitSlop ? JSON.stringify(hitSlop) : undefined}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    Checkbox: MockBox,
    Icon: ({ name }: { name?: string }) => (
      <span data-testid={name ? `icon-${name}` : undefined} />
    ),
    Spinner: () => <span role="progressbar" />,
    Image: () => null,
    Input: MockInput,
    Notice: ({
      type,
      title,
      description,
    }: {
      type: string;
      title: string;
      description?: string;
    }) => (
      <div role="alert" data-type={type}>
        <span>{title}</span>
        <span>{description}</span>
      </div>
    ),
    DashText: MockDashText,
    getFontSize: (token?: string) => (token === '$headingLg' ? 18 : 20),
    Select: MockSelect,
    AnimatePresence: MockBox,
    Badge: MockBox,
    SizableText: MockText,
    Stack: MockBox,
    XStack: MockBox,
    YStack: MockBox,
    resetToRoute: jest.fn(),
  };
});

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));

jest.mock('react-intl', () => {
  const { createIntl } =
    jest.requireActual<typeof import('react-intl')>('react-intl');
  const messages = jest.requireActual<
    typeof import('@onekeyhq/shared/src/locale/json/en_US.json')
  >('@onekeyhq/shared/src/locale/json/en_US.json');
  const intl = createIntl({ locale: 'en-US', messages });
  return {
    useIntl: () => ({
      locale: intl.locale,
      formatMessage: (
        { id }: { id: ETranslations },
        values?: Record<string, number | string>,
      ) => {
        if (id === 'swap_twap_price_protection__title') return mockMessages[id];
        if (
          id === ETranslations.swap_fee_save_zero_onekey__msg ||
          id === ETranslations.swap_fee_save ||
          id === ETranslations.provider_ios_popover_onekey_fee ||
          id === ETranslations.global_switch ||
          id === ETranslations.provider_min_amount_required ||
          id === ETranslations.swap_twap_min_sell_per_part__desc ||
          id === ETranslations.swap_twap_min_sell_size__title ||
          id === 'swap_twap_price_protection_high__desc' ||
          id === 'swap_twap_min_rate_protection__msg' ||
          id === 'swap_twap_max_rate_protection__msg' ||
          id === 'swap_twap_lower_rate_max_protection__msg' ||
          id === 'swap_twap_raise_rate_max_protection__msg' ||
          id === 'swap_twap_lower_rate__msg' ||
          id === 'form.must_greater_then_value' ||
          id === 'swap_twap_raise_rate__msg'
        ) {
          return intl.formatMessage({ id }, values);
        }
        return id;
      },
      formatNumber: (value: number) => String(value),
    }),
  };
});

jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorCreateAddress',
  () => ({
    useAccountSelectorCreateAddress: () => ({ createAccount: jest.fn() }),
  }),
);

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: jest.fn() }),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: { wallet: { id: 'wallet-1' } },
  }),
}));

const mockRecipientSetting = jest.fn(() => [false]);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => {
  const { useState: useMockState } =
    jest.requireActual<typeof import('react')>('react');
  return {
    useSwapRecipientAddressSetting: () => mockRecipientSetting(),
    useSwapTwapProtectionDraftAtom: () => useMockState(undefined),
    useSwapTwapRateInvertedAtom: () => useMockState(false),
  };
});

jest.mock('../../components/SwapRefreshButton', () => ({
  SwapRefreshButtonBase: () => null,
}));

const mockRecipientInfo = jest.fn<
  { showAddress: string; isExtAccount: boolean } | undefined,
  []
>(() => undefined);
jest.mock('../../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({ address: '0x1234' }),
  useSwapRecipientAddressInfo: () => mockRecipientInfo(),
}));

function ControlledTwapSchedule({
  initialParts = 2,
  onPartsChangeSpy,
}: {
  initialParts?: number;
  onPartsChangeSpy: (parts: number) => void;
}) {
  const [parts, setParts] = useState(initialParts);
  return (
    <TwapScheduleControls
      visitId="visit"
      intervalSeconds={3600}
      onIntervalChange={jest.fn()}
      numberOfParts={parts}
      onPartsChange={(next) => {
        onPartsChangeSpy(next);
        setParts(next);
      }}
    />
  );
}

describe('TwapScheduleControls parts input', () => {
  it.each(['30', ''])(
    'reports the effective parts on blur with draft "%s"',
    (draft) => {
      const track = jest.spyOn(
        defaultLogger.swap.swapTwap,
        'swapTwapInteraction',
      );
      render(
        <ControlledTwapSchedule
          initialParts={2}
          onPartsChangeSpy={jest.fn()}
        />,
      );
      const input = screen.getByTestId('swap-twap-parts-input');
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: '3' } });
      fireEvent.change(input, { target: { value: draft } });
      expect(track).not.toHaveBeenCalled();
      fireEvent.blur(input);
      expect(track).toHaveBeenCalledTimes(1);
      expect(track).toHaveBeenCalledWith({
        visitId: 'visit',
        action: 'partsChange',
        numberOfParts: draft ? 30 : 3,
      });
      track.mockRestore();
    },
  );

  it('commits 3 parts once on change and preserves 3 on blur without reverting to 2', () => {
    const onPartsChange = jest.fn();
    render(
      <ControlledTwapSchedule
        initialParts={2}
        onPartsChangeSpy={onPartsChange}
      />,
    );

    const input = screen.getByTestId(
      'swap-twap-parts-input',
    ) as HTMLInputElement;
    expect(input.value).toBe('2');

    fireEvent.change(input, { target: { value: '3' } });
    expect(input.value).toBe('3');
    expect(onPartsChange).toHaveBeenCalledTimes(1);
    expect(onPartsChange).toHaveBeenCalledWith(3);

    fireEvent.blur(input);
    expect(input.value).toBe('3');
    expect(onPartsChange).toHaveBeenCalledTimes(1);
  });

  it('allows empty and single-digit intermediate drafts when typing multi-digit parts like 12', () => {
    const onPartsChange = jest.fn();
    render(
      <ControlledTwapSchedule
        initialParts={6}
        onPartsChangeSpy={onPartsChange}
      />,
    );

    const input = screen.getByTestId(
      'swap-twap-parts-input',
    ) as HTMLInputElement;

    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
    expect(onPartsChange).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '1' } });
    expect(input.value).toBe('1');
    expect(onPartsChange).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '12' } });
    expect(input.value).toBe('12');
    expect(onPartsChange).toHaveBeenCalledTimes(1);
    expect(onPartsChange).toHaveBeenCalledWith(12);

    fireEvent.blur(input);
    expect(input.value).toBe('12');
    expect(onPartsChange).toHaveBeenCalledTimes(1);
  });

  it('restores the previous valid part count when blurred empty without firing an extra update', () => {
    const onPartsChange = jest.fn();
    render(
      <ControlledTwapSchedule
        initialParts={6}
        onPartsChangeSpy={onPartsChange}
      />,
    );

    const input = screen.getByTestId(
      'swap-twap-parts-input',
    ) as HTMLInputElement;

    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');

    fireEvent.blur(input);
    expect(input.value).toBe('6');
    expect(onPartsChange).not.toHaveBeenCalled();
  });

  it('clamps drafts below minimum (0 or 1) to 2 on blur', () => {
    const onPartsChange = jest.fn();
    render(
      <ControlledTwapSchedule
        initialParts={6}
        onPartsChangeSpy={onPartsChange}
      />,
    );

    const input = screen.getByTestId(
      'swap-twap-parts-input',
    ) as HTMLInputElement;

    fireEvent.change(input, { target: { value: '1' } });
    expect(input.value).toBe('1');
    expect(onPartsChange).not.toHaveBeenCalled();

    fireEvent.blur(input);
    expect(input.value).toBe('2');
    expect(onPartsChange).toHaveBeenCalledTimes(1);
    expect(onPartsChange).toHaveBeenCalledWith(2);
  });

  it('caps drafts above protocol maximum (100) once on change without re-firing on blur', () => {
    const onPartsChange = jest.fn();
    render(
      <ControlledTwapSchedule
        initialParts={6}
        onPartsChangeSpy={onPartsChange}
      />,
    );

    const input = screen.getByTestId(
      'swap-twap-parts-input',
    ) as HTMLInputElement;

    fireEvent.change(input, { target: { value: '120' } });
    expect(input.value).toBe('100');
    expect(onPartsChange).toHaveBeenCalledTimes(1);
    expect(onPartsChange).toHaveBeenCalledWith(100);

    fireEvent.blur(input);
    expect(input.value).toBe('100');
    expect(onPartsChange).toHaveBeenCalledTimes(1);
  });

  it('syncs displayed value when numberOfParts changes externally (e.g. Trade Again prefill)', () => {
    const onPartsChange = jest.fn();
    const { rerender } = render(
      <TwapScheduleControls
        intervalSeconds={3600}
        onIntervalChange={jest.fn()}
        numberOfParts={6}
        onPartsChange={onPartsChange}
      />,
    );

    const input = screen.getByTestId(
      'swap-twap-parts-input',
    ) as HTMLInputElement;
    expect(input.value).toBe('6');

    rerender(
      <TwapScheduleControls
        intervalSeconds={3600}
        onIntervalChange={jest.fn()}
        numberOfParts={4}
        onPartsChange={onPartsChange}
      />,
    );
    expect(input.value).toBe('4');
  });
});

describe('TwapPriceProtectionCard', () => {
  const weth = {
    networkId: 'evm--1',
    symbol: 'WETH',
    price: '2000',
    decimals: 18,
  } as ISwapToken;
  const usdc = {
    networkId: 'evm--1',
    symbol: 'USDC',
    price: '1',
    decimals: 6,
  } as ISwapToken;

  function ControlledProtection({
    fromAmount = '',
    fromToken = weth,
    quote,
    onOpenRateChart,
  }: {
    fromAmount?: string;
    fromToken?: ISwapToken;
    quote?: ISwapTwapQuoteResult;
    onOpenRateChart?: () => void;
  }) {
    const [percent, setPercent] = useState(5);
    const [protectionRate, setProtectionRate] = useState<{
      rate: string;
      toIsBase: boolean;
    }>();
    const input = useTwapProtectionInput({
      fromToken,
      toToken: usdc,
      fromAmount,
      quote,
      priceProtectionPercent: percent,
      protectionRate,
      onPriceProtectionChange: (next, _edited, target) => {
        setPercent(next);
        setProtectionRate(target);
      },
    });
    return (
      <>
        <TwapPriceProtectionCard
          fromToken={fromToken}
          toToken={usdc}
          input={input}
          priceProtectionPercent={percent}
          protectionTier={getSwapTwapProtectionTier(6 * 3600)}
          priceProtectionConfirmed={false}
          onPriceProtectionConfirmedChange={jest.fn()}
          onOpenRateChart={onOpenRateChart}
        />
        <span data-testid="chart-bound">{input.protection?.price}</span>
      </>
    );
  }

  const rate = () =>
    screen.getByTestId<HTMLInputElement>('swap-currency-input');
  const percent = () =>
    screen.getByTestId<HTMLInputElement>('swap-twap-protection-input');
  const bound = () => screen.getByTestId('chart-bound').textContent;
  const change = (element: HTMLInputElement, value: string) =>
    fireEvent.change(element, { target: { value } });

  it('keeps the explanation on the focusable title and focuses the percentage from its suffix', async () => {
    const user = userEvent.setup();
    render(<ControlledProtection />);
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByText(mockMessages.swap_twap_price_protection__title),
    );
    expect(screen.getByText('swap_twap_price_protection__desc')).toBeTruthy();
    fireEvent.click(screen.getByText('%'));
    expect(document.activeElement).toBe(percent());
  });

  it('names the protection fields separately and follows the selected direction', () => {
    render(<ControlledProtection />);
    const title = mockMessages.swap_twap_price_protection__title;
    expect(screen.getByLabelText(`${title} (%)`)).toBe(percent());
    expect(screen.getByLabelText(`${title} (WETH/USDC)`)).toBe(rate());
    fireEvent.click(screen.getByText('USDC'));
    expect(screen.getByLabelText(`${title} (USDC/WETH)`)).toBe(rate());
  });

  it('switches the rate direction with the keyboard and announces the destination pair', async () => {
    const user = userEvent.setup();
    render(<ControlledProtection />);
    await user.click(rate());
    await user.tab();
    const button = screen.getByRole('button', { name: 'Switch USDC/WETH' });
    expect(document.activeElement).toBe(button);
    await user.keyboard('{Enter}');
    expect(button.getAttribute('aria-label')).toBe('Switch WETH/USDC');
    expect(Number(rate().value)).toBeCloseTo(1 / 1900, 10);
    await user.keyboard(' ');
    expect(rate().value).toBe('1900');
  });

  it('rejects ambiguous pasted grouping without losing decimal-comma input', () => {
    render(<ControlledProtection />);
    change(rate(), '1,755');
    fireEvent.blur(rate());
    expect(rate().value).toBe('1900');
    expect(percent().value).toBe('5');
    expect(bound()).toBe('1900');
    change(rate(), '1755,25');
    expect(rate().value).toBe('1755.25');
    expect(bound()).toBe('1755.25');
    change(rate(), '30,12');
    fireEvent.keyDown(rate(), { key: '3' });
    change(rate(), '30,123');
    expect(rate().value).toBe('30.123');
    expect(bound()).toBe('30.123');
  });

  it('rejects a grouped paste over a matching decimal prefix and still allows typing', async () => {
    const user = userEvent.setup();
    render(<ControlledProtection />);
    change(rate(), '30.12');
    await user.click(rate());
    await user.keyboard('{Control>}a{/Control}');
    await user.paste('30,123');
    expect(rate().value).toBe('30.12');
    expect(bound()).toBe('30.12');
    fireEvent.input(rate(), {
      inputType: 'insertText',
      data: '3',
      target: { value: '30,123' },
    });
    expect(bound()).toBe('30.123');
    fireEvent.input(rate(), {
      inputType: 'insertFromPaste',
      target: { value: '30,999' },
    });
    expect(bound()).toBe('30.123');
  });

  it('waits for matching fiat units before estimating the protection line', () => {
    const view = render(
      <ControlledProtection
        fromToken={{ ...weth, price: '14000', currency: 'cny' }}
      />,
    );
    expect(rate().value).toBe('');
    expect(rate().readOnly).toBe(true);
    expect(bound()).toBe('');
    view.rerender(
      <ControlledProtection fromToken={{ ...weth, currency: 'usd' }} />,
    );
    expect(rate().value).toBe('1900');
    expect(bound()).toBe('1900');
  });

  it.each([
    ['0.01', '1949805000'],
    ['15', '1657500000'],
    ['99.99', '195000'],
  ])(
    'keeps the exact %s%% terms on reentry of the rounded inverse',
    (value, minPartLimit) => {
      const quote = {
        toAmount: '3900',
        quoteResultCtx: {
          cowTwap: {
            numberOfParts: 2,
            partSellAmount: '1000000000000000000',
            minPartLimit,
          },
        },
      } as ISwapTwapQuoteResult;
      render(<ControlledProtection fromAmount="2" quote={quote} />);
      change(percent(), value);
      fireEvent.blur(percent());
      fireEvent.click(screen.getByText('USDC'));
      const text = rate().value;
      const original = bound();
      expect(original).toBeTruthy();
      change(rate(), '');
      change(rate(), `${text}0`);
      expect(rate().value).toBe(`${text}0`);
      fireEvent.blur(rate());
      expect(percent().value).toBe(value);
      expect(rate().value).toBe(text);
      expect(bound()).toBe(original);
    },
  );

  it('updates the other field and chart immediately in either direction', () => {
    render(<ControlledProtection />);
    expect(rate().value).toBe('1900');
    change(percent(), '12,34');
    expect(percent().value).toBe('12.34');
    expect(rate().value).toBe('1753.2');
    expect(bound()).toBe('1753.2');
    change(rate(), '1920');
    expect(percent().value).toBe('4');
    expect(bound()).toBe('1920');
    fireEvent.click(screen.getByText('USDC'));
    expect(percent().value).toBe('4');
    expect(Number(rate().value)).toBeCloseTo(1 / 1920, 10);
    change(rate(), '0.000625');
    expect(percent().value).toBe('20');
    expect(bound()).toBe('0.000625');
    fireEvent.click(screen.getByText('WETH'));
    expect(rate().value).toBe('1600');
  });

  it.each([
    ['0.01', '1552.616122', false],
    ['99.99', '1552.616122', false],
    ['0.01', '1561.5985', true],
    ['99.99', '1561.5985', true],
  ] as const)(
    'accepts its own estimate at %s%% for price %s (inverse: %s)',
    (value, price, inverse) => {
      render(<ControlledProtection fromToken={{ ...weth, price }} />);
      change(percent(), value);
      fireEvent.blur(percent());
      if (inverse) fireEvent.click(screen.getByText('USDC'));
      const estimate = rate().value;
      change(rate(), '');
      change(rate(), estimate);
      fireEvent.blur(rate());
      expect(screen.queryByTestId('swap-twap-protection-rate-hint')).toBeNull();
      expect(rate().value).toBe(estimate);
      expect(bound()).toBe(estimate);
    },
  );

  it('locks a re-entered market estimate when the market price changes', () => {
    const view = render(<ControlledProtection />);
    const initial = rate().value;
    expect(initial).toBe('1900');
    change(rate(), '');
    change(rate(), initial);
    fireEvent.blur(rate());
    view.rerender(
      <ControlledProtection fromToken={{ ...weth, price: '2500' }} />,
    );
    expect(rate().value).toBe(initial);
    expect(bound()).toBe(initial);
  });

  it('keeps the entered rate across blur and inversion without a percent round trip', () => {
    render(
      <ControlledProtection fromToken={{ ...weth, price: '1561.5985' }} />,
    );
    change(rate(), '1500.');
    expect(rate().value).toBe('1500.');
    expect(percent().value).toBe('3.95');
    expect(bound()).toBe('1500');
    fireEvent.blur(rate());
    expect(rate().value).toBe('1500');
    fireEvent.click(screen.getByText('USDC'));
    expect(Number(rate().value)).toBeCloseTo(1 / 1500, 10);
    fireEvent.click(screen.getByText('WETH'));
    expect(rate().value).toBe('1500');
    change(percent(), '5');
    fireEvent.blur(percent());
    expect(rate().value).toBe('1483.5186');
  });

  it('requires risk confirmation above 15% and keeps the protection line through 99.99%', () => {
    render(<ControlledProtection />);
    const checkbox = 'swap-twap-protection-confirm-checkbox';
    change(percent(), '15');
    expect(screen.queryByTestId(checkbox)).toBeNull();
    change(percent(), '15.01');
    expect(screen.getByTestId(checkbox)).toBeTruthy();
    expect(
      screen.getByText('Only continue if you know the risks.'),
    ).toBeTruthy();
    change(percent(), '99.99');
    fireEvent.blur(percent());
    expect(rate().value).toBe('0.2');
    expect(bound()).toBe('0.2');
    expect(screen.getByTestId(checkbox)).toBeTruthy();
    change(rate(), '140');
    expect(percent().value).toBe('93');
    expect(bound()).toBe('140');
    change(rate(), '0.2');
    expect(percent().value).toBe('99.99');
    expect(bound()).toBe('0.2');
    change(percent(), '100');
    fireEvent.blur(percent());
    expect(screen.queryByTestId(checkbox)).toBeNull();
    expect(screen.queryByText('0.01% – 99.99%')).toBeNull();
    expect(bound()).toBe('');
  });

  const triggerLayoutWidth = (testID: string, width: number) => {
    const node = screen.getByTestId(testID);
    node.setAttribute('data-layout-width', String(width));
    fireEvent.doubleClick(node);
  };

  const inlineError = () =>
    screen.queryByTestId('swap-twap-protection-rate-hint');

  it('ignores a third decimal without restarting the conversion or changing a fixed rate', async () => {
    const user = userEvent.setup();
    render(<ControlledProtection />);
    change(percent(), '5.25');
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
    await user.type(percent(), '9');
    expect(percent().value).toBe('5.25');
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(inlineError()).toBeNull();
    expect(rate().value).toBe('1895');
    expect(bound()).toBe('1895');

    change(rate(), '1895.123456789');
    fireEvent.blur(rate());
    expect(percent().value).toBe('5.25');
    change(percent(), '5.254');
    expect(rate().value).toBe('1895.123456789');
    expect(bound()).toBe('1895.123456789');
  });

  it.each([
    ['5.000', '5.00', '1900'],
    ['12,349', '12.34', '1753.2'],
    ['15.009', '15.00', '1700'],
    ['99.999', '99.99', '0.2'],
  ])(
    'truncates pasted %s before conversion and risk checks',
    async (raw, text, price) => {
      const user = userEvent.setup();
      render(<ControlledProtection />);
      await user.clear(percent());
      await user.paste(raw);
      expect(percent().value).toBe(text);
      expect(bound()).toBe(price);
      fireEvent.blur(percent());
      expect(inlineError()).toBeNull();
      expect(rate().value).toBe(price);
      expect(
        !!screen.queryByTestId('swap-twap-protection-confirm-checkbox'),
      ).toBe(Number(text) > 15);
    },
  );

  it.each([
    ['100', 'Reduce rate protection to 99.99% or less.'],
    ['525.25', 'Reduce rate protection to 99.99% or less.'],
    ['-5', 'Increase rate protection to at least 0.01%.'],
    ['0', 'Increase rate protection to at least 0.01%.'],
  ])(
    'explains %s below the inputs after a pause and clears on correction',
    async (value, message) => {
      render(<ControlledProtection />);
      change(percent(), value);
      expect(inlineError()).toBeNull();
      expect(bound()).toBe('');
      await waitFor(() =>
        expect(inlineError()?.textContent).toContain(message),
      );
      expect(screen.queryByRole('progressbar')).toBeNull();
      expect(percent().compareDocumentPosition(inlineError()!)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      fireEvent.blur(percent());
      expect(percent().value).toBe(value);
      expect(rate().placeholder).toBe('--');
      expect(rate().value).toBe('');
      expect(inlineError()?.textContent).toContain(message);
      change(percent(), '99.99');
      expect(inlineError()).toBeNull();
      expect(bound()).toBe('0.2');
    },
  );

  it('gives long units and very narrow cards room without reflowing during input', () => {
    const view = render(<ControlledProtection />);
    const prefix = screen.getByTestId('swap-twap-protection-rate');
    triggerLayoutWidth('swap-twap-protection-card', 280);
    expect(prefix.getAttribute('data-wrap')).toBe('wrap');
    triggerLayoutWidth('swap-twap-protection-card', 335);
    expect(prefix.getAttribute('data-wrap')).toBeNull();
    view.rerender(
      <ControlledProtection fromToken={{ ...weth, symbol: 'wstETH' }} />,
    );
    expect(prefix.getAttribute('data-wrap')).toBe('wrap');
    change(rate(), '1467.12345678900012345');
    expect(prefix.getAttribute('data-wrap')).toBe('wrap');
    expect(screen.getByText('1 wstETH =')).toBeTruthy();
  });

  it('holds the divider in place across long edits and ignores a late blur from the other field', () => {
    render(<ControlledProtection />);
    triggerLayoutWidth('swap-twap-protection-card', 335);
    const field = screen.getByTestId('swap-twap-protection-percent-field');
    const width = field.getAttribute('data-width');
    expect(Number(width)).toBeGreaterThanOrEqual(80);
    for (const value of ['5.', '52.2', '525.254', '525.254987654321']) {
      change(percent(), value);
      expect(field.getAttribute('data-width')).toBe(width);
    }
    fireEvent.blur(rate());
    expect(screen.getByTestId('swap-twap-rate-loading')).toBeTruthy();
    fireEvent.blur(percent());
    expect(inlineError()?.textContent).toContain('99.99%');
    const precise = '1500.123456789012345678901234';
    change(rate(), precise);
    fireEvent.blur(rate());
    fireEvent.focus(rate());
    expect(rate().value).toBe(precise);
    expect(inlineError()).toBeNull();
    expect(field.getAttribute('data-width')).toBe(width);
  });

  it('does not restore a previous limit when reversing or changing the amount during an invalid edit', () => {
    const view = render(<ControlledProtection />);
    change(percent(), '525.254');
    fireEvent.blur(percent());
    fireEvent.click(screen.getByText('USDC'));
    view.rerender(<ControlledProtection fromAmount="2" />);
    expect(percent().value).toBe('525.25');
    expect(inlineError()?.textContent).toContain('99.99%');
    expect(bound()).toBe('');
    expect(rate().readOnly).toBe(true);
    view.rerender(<ControlledProtection />);
    change(percent(), '5');
    change(rate(), '0.00049');
    fireEvent.blur(rate());
    fireEvent.click(screen.getByText('WETH'));
    expect(Number(rate().value)).toBeCloseTo(1 / 0.000_49, 4);
    expect(inlineError()?.textContent).toContain('Lower');
    expect(bound()).toBe('');
    fireEvent.click(screen.getByText('USDC'));
    expect(rate().value).toBe('0.00049');
    change(rate(), '0.000625');
    expect(inlineError()).toBeNull();
    expect(bound()).toBe('0.000625');
  });

  it('rejects malformed pastes as a whole and waits for a complete reference quote', () => {
    const view = render(<ControlledProtection />);
    for (const invalid of [
      '--5',
      '1e3',
      '1,500.25',
      '5.0.2',
      '5.259x',
      '99%',
    ]) {
      change(percent(), invalid);
      change(rate(), invalid);
      expect(percent().value).toBe('5');
      expect(rate().value).toBe('1900');
    }
    change(rate(), '.');
    expect(bound()).toBe('');
    fireEvent.blur(rate());
    expect(bound()).toBe('1900');
    view.rerender(
      <ControlledProtection
        fromAmount="2"
        quote={{ toAmount: '1' } as ISwapTwapQuoteResult}
      />,
    );
    expect(rate().readOnly).toBe(true);
    expect(rate().placeholder).toBe('--');
    expect(bound()).toBe('');
  });

  it('keeps a minus sign when typing and blocks negative pasted values in both fields', async () => {
    const user = userEvent.setup();
    render(<ControlledProtection />);
    await user.clear(percent());
    await user.type(percent(), '-5');
    expect(percent().value).toBe('-5');
    expect(bound()).toBe('');
    fireEvent.blur(percent());
    expect(inlineError()?.textContent).toContain('0.01%');
    expect(rate().value).toBe('');
    change(percent(), '0.01');
    expect(bound()).toBe('1999.8');
    expect(inlineError()).toBeNull();

    await user.clear(rate());
    await user.paste('−5.125');
    fireEvent.blur(rate());
    expect(rate().value).toBe('-5.125');
    expect(percent().value).toBe('');
    expect(inlineError()?.textContent).toBe('Must be greater than 0');
    expect(bound()).toBe('');
    change(rate(), '1999.8');
    expect(percent().value).toBe('0.01');
    expect(inlineError()).toBeNull();
  });

  it('keeps a negative rate visible and invalid when reversing the pair', () => {
    render(<ControlledProtection />);
    change(rate(), '-2');
    fireEvent.blur(rate());
    fireEvent.click(screen.getByText('USDC'));
    expect(rate().value).toBe('-0.5');
    expect(inlineError()?.textContent).toBe('Must be greater than 0');
    expect(bound()).toBe('');
    fireEvent.click(screen.getByText('WETH'));
    expect(rate().value).toBe('-2');
  });

  it('keeps the out-of-range percentage through inversion without showing a protection line', () => {
    render(<ControlledProtection />);
    change(rate(), '0.19999999999');
    fireEvent.blur(rate());
    expect(rate().value).toBe('0.19999999999');
    expect(Number(percent().value)).toBeGreaterThan(99.99);
    expect(inlineError()?.textContent).toBe(
      'Raise the rate to keep protection at or below 99.99%.',
    );
    expect(bound()).toBe('');
    const preview = percent().value;
    fireEvent.click(screen.getByText('USDC'));
    expect(percent().value).toBe(preview);
    expect(Number(rate().value)).toBeGreaterThan(5);
    expect(inlineError()?.textContent).toBe(
      'Lower the rate to keep protection at or below 99.99%.',
    );
    expect(bound()).toBe('');
    change(rate(), '5.01');
    fireEvent.blur(rate());
    expect(rate().value).toBe('5.01');
    expect(inlineError()?.textContent).toBe(
      'Lower the rate to keep protection at or below 99.99%.',
    );
    expect(Number(percent().value)).toBeGreaterThan(99.99);
    expect(bound()).toBe('');
    change(rate(), '5');
    expect(percent().value).toBe('99.99');
    expect(inlineError()).toBeNull();
    expect(bound()).toBe('5');
  });

  it('rechecks an invalid rate on price changes without using the previous limit', () => {
    const view = render(<ControlledProtection />);
    change(rate(), '2100');
    fireEvent.blur(rate());
    expect(percent().value).toBe('-5');
    expect(bound()).toBe('');
    const refresh = (price: string) =>
      view.rerender(<ControlledProtection fromToken={{ ...weth, price }} />);
    refresh('1750');
    expect(percent().value).toBe('-20');
    expect(bound()).toBe('');
    refresh('2200');
    expect(inlineError()).toBeNull();
    expect(percent().value).toBe('4.55');
    expect(rate().value).toBe('2100');
    expect(bound()).toBe('2100');
    refresh('2000');
    expect(percent().value).toBe('-5');
    expect(bound()).toBe('');
  });

  it('shows the calculated percentage after a pause and lets the user correct it directly', async () => {
    render(<ControlledProtection />);
    change(rate(), '0.1');
    expect(screen.getByTestId('swap-twap-percent-loading')).toBeTruthy();
    await waitFor(() => expect(inlineError()).toBeTruthy());
    expect(rate().value).toBe('0.1');
    expect(percent().value).toBe('99.995');
    expect(bound()).toBe('');
    expect(
      screen.queryByTestId('swap-twap-protection-confirm-checkbox'),
    ).toBeNull();
    fireEvent.blur(rate());
    expect(percent().value).toBe('99.995');
    change(percent(), '2');
    expect(rate().value).toBe('1960');
    expect(bound()).toBe('1960');
    expect(inlineError()).toBeNull();
  });

  it.each(['rate', 'percent'])(
    'restores the last valid pair on malformed %s input following a numeric error',
    (field) => {
      render(<ControlledProtection />);
      change(rate(), '1500.123456');
      fireEvent.blur(rate());
      const previous = percent().value;
      const input = field === 'rate' ? rate : percent;
      change(input(), field === 'rate' ? '2100' : '-5');
      fireEvent.blur(input());
      expect(percent().value).toBe('-5');
      expect(inlineError()).toBeTruthy();
      expect(bound()).toBe('');
      change(input(), field === 'rate' ? '2100a' : '-5%');
      expect(inlineError()).toBeNull();
      expect(percent().value).toBe(previous);
      expect(rate().value).toBe('1500.123456');
      expect(bound()).toBe('1500.123456');
    },
  );

  it('keeps an invalid percentage editable and explains the minimum on blur', () => {
    render(<ControlledProtection />);
    change(percent(), '0.001');
    expect(screen.getByTestId('swap-twap-rate-loading')).toBeTruthy();
    expect(screen.queryByText('0.01% – 99.99%')).toBeNull();
    fireEvent.blur(percent());
    expect(percent().value).toBe('0.00');
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText('0.01% – 99.99%')).toBeNull();
    expect(inlineError()?.textContent).toContain(
      'Increase rate protection to at least 0.01%.',
    );
    expect(bound()).toBe('');
    change(percent(), '0.01');
    fireEvent.blur(percent());
    expect(bound()).toBe('1999.8');
  });

  it('only loads the other field while typing and explains extreme rates below the row', async () => {
    render(<ControlledProtection />);
    change(rate(), '0.19');
    expect(screen.getByTestId('swap-twap-percent-loading')).toBeTruthy();
    expect(screen.queryByTestId('swap-twap-rate-loading')).toBeNull();
    expect(screen.queryByText('0.01% – 99.99%')).toBeNull();
    fireEvent.blur(rate());
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText('0.01% – 99.99%')).toBeNull();
    expect(inlineError()?.textContent).toBe(
      'Raise the rate to keep protection at or below 99.99%.',
    );
    change(rate(), '0');
    fireEvent.blur(rate());
    expect(inlineError()?.textContent).toBe('Must be greater than 0');
    change(percent(), '0.');
    expect(screen.getByTestId('swap-twap-rate-loading')).toBeTruthy();
    expect(screen.queryByText('0.01% – 99.99%')).toBeNull();
    change(percent(), '0.5');
    expect(bound()).toBe('1990');
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
    expect(rate().value).toBe('1990');
  });

  it.each([
    ['2100', '1998', 'Lower', '-5'],
    ['2000', '1998', 'Lower', '0'],
    ['1999.9', '1999.8', 'Lower', '0.005'],
    ['0.00049', '0.000625', 'Raise', '-2.04'],
  ])(
    'shows how to correct a rate of %s below the input only after blur',
    (value, corrected, action, preview) => {
      render(<ControlledProtection />);
      if (action === 'Raise') fireEvent.click(screen.getByText('USDC'));
      const hint = `${action} the rate to get at least 0.01% protection.`;
      change(rate(), value);
      expect(screen.getByTestId('swap-twap-percent-loading')).toBeTruthy();
      expect(screen.queryByText(hint)).toBeNull();
      fireEvent.blur(rate());
      expect(screen.queryByRole('progressbar')).toBeNull();
      expect(rate().value).toBe(value);
      expect(percent().value).toBe(preview);
      expect(bound()).toBe('');
      expect(screen.queryByText('0.01% – 99.99%')).toBeNull();
      expect(rate().compareDocumentPosition(screen.getByText(hint))).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      change(rate(), corrected);
      fireEvent.blur(rate());
      expect(screen.queryByText(hint)).toBeNull();
      expect(bound()).toBe(corrected);
    },
  );

  it('hides the bound until an invalid or incomplete edit is resolved', () => {
    render(<ControlledProtection />);
    change(percent(), '100');
    expect(bound()).toBe('');
    change(percent(), '0.');
    expect(percent().value).toBe('0.');
    expect(bound()).toBe('');
    change(percent(), '0.1');
    expect(bound()).toBe('1998');
    change(percent(), '');
    expect(bound()).toBe('');
    fireEvent.blur(percent());
    expect(percent().value).toBe('0.1');
    expect(bound()).toBe('1998');
  });

  it('only enables the rate for the current quote once an amount is entered', () => {
    const view = render(<ControlledProtection fromAmount="2" />);
    expect(rate().readOnly).toBe(true);
    expect(bound()).toBe('');
    const quote = {
      toAmount: '3600',
      quoteResultCtx: {
        cowTwap: {
          numberOfParts: 2,
          partSellAmount: '1000000000000000000',
          minPartLimit: '1710000000',
        },
      },
    } as ISwapTwapQuoteResult;
    view.rerender(<ControlledProtection fromAmount="2" quote={quote} />);
    expect(rate().readOnly).toBe(false);
    expect(rate().value).toBe('1710');
    change(rate(), '1620');
    expect(percent().value).toBe('10');
    fireEvent.blur(rate());
    view.rerender(
      <ControlledProtection
        fromAmount="2"
        quote={{ ...quote, toAmount: '3200' }}
      />,
    );
    expect(rate().value).toBe('1620');
    expect(percent().value).toBe('-1.25');
    expect(bound()).toBe('');
    expect(
      screen.getByText('Lower the rate to get at least 0.01% protection.'),
    ).toBeTruthy();
    view.rerender(<ControlledProtection fromAmount="3" />);
    expect(rate().readOnly).toBe(true);
    expect(rate().value).toBe('1620');
    expect(percent().value).toBe('');
    expect(bound()).toBe('');
  });

  it('keeps single-row iPad structure on narrow cards with non-overlapping horizontal targets and neutral input text colors', () => {
    render(<ControlledProtection />);
    triggerLayoutWidth('swap-twap-protection-card', 335);

    const percentField = screen.getByTestId(
      'swap-twap-protection-percent-field',
    );
    expect(percentField.getAttribute('data-hit-slop')).toBe(
      JSON.stringify({ top: 6, bottom: 6, left: 4, right: 4 }),
    );
    expect(
      screen
        .getByTestId('swap-twap-protection-rate-reverse')
        .getAttribute('data-hit-slop'),
    ).toBe(JSON.stringify({ top: 6, bottom: 6, left: 4, right: 4 }));

    // The percentage column keeps the same size across the warning threshold.
    change(percent(), '15');
    expect(percent().getAttribute('data-color')).toBeNull();
    expect(percent().getAttribute('data-font-size')).toBe('18');
    change(percent(), '15.01');
    expect(percent().getAttribute('data-color')).toBeNull();
    expect(percent().getAttribute('data-font-size')).toBe('18');
    change(percent(), '99.99');
    expect(percent().getAttribute('data-color')).toBeNull();

    // Only the hint uses the critical color.
    change(rate(), '2100');
    fireEvent.blur(rate());
    expect(percent().getAttribute('data-color')).toBeNull();
    expect(rate().getAttribute('data-color')).toBeNull();
    expect(percent().value).toBe('-5');
    expect(percentField.textContent).toContain('%');
    expect(
      screen
        .getByText('Lower the rate to get at least 0.01% protection.')
        .getAttribute('data-color'),
    ).toBe('$textCritical');
  });

  it('dynamically shrinks narrow single-row rate font by available width down to the 13pt floor and caps Dynamic Type', () => {
    expect(
      resolveCompactRateFontSize({
        text: '1650.7359',
        availableWidth: 166,
        defaultFontSize: 20,
      }),
    ).toBe(20);
    expect(
      resolveCompactRateFontSize({
        text: '0.00067589259',
        availableWidth: 120,
        defaultFontSize: 20,
      }),
    ).toBe(14);
    expect(
      resolveCompactRateFontSize({
        text: '0.00067589259123456',
        availableWidth: 95,
        defaultFontSize: 20,
      }),
    ).toBe(COMPACT_RATE_MIN_FONT_SIZE);

    render(<ControlledProtection />);
    triggerLayoutWidth('swap-twap-protection-card', 335);
    triggerLayoutWidth('swap-twap-protection-rate-input-box', 120);
    expect(rate().getAttribute('data-font-size')).toBe('20');
    expect(rate().getAttribute('data-max-font-scale')).toBe('1.2');
    expect(percent().getAttribute('data-max-font-scale')).toBe('1.2');

    change(rate(), '0.00067589259');
    expect(rate().getAttribute('data-font-size')).toBe('14');

    // Beyond the 13pt floor, clamps at 13pt so native TextInput scrolls horizontally
    change(rate(), '0.00067589259123456');
    expect(rate().getAttribute('data-font-size')).toBe(
      String(COMPACT_RATE_MIN_FONT_SIZE),
    );
  });

  it('renders the TradingViewLineOutline rate chart trigger beside the title only when onOpenRateChart is provided', () => {
    const onOpenRateChart = jest.fn();
    const view = render(<ControlledProtection />);
    expect(screen.queryByTestId('swap-twap-protection-chart-btn')).toBeNull();

    view.rerender(<ControlledProtection onOpenRateChart={onOpenRateChart} />);
    const btn = screen.getByTestId('swap-twap-protection-chart-btn');
    expect(btn.getAttribute('aria-label')).toContain(
      ETranslations.market_chart,
    );
    expect(screen.getByTestId('icon-TradingViewLineOutline')).toBeTruthy();
    expect(btn.getAttribute('data-hit-slop')).toBe(
      JSON.stringify({ top: 10, bottom: 10, left: 4, right: 10 }),
    );

    fireEvent.click(btn);
    expect(onOpenRateChart).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('swap_twap_price_protection__desc')).toBeNull();
  });

  it('hides native Android inputs beneath the display and loading overlays with a non-zero 0-alpha color and restores text color while focused (OK-70180)', () => {
    const toAndroidColorInt = (rawColor: string | null) => {
      if (rawColor === 'transparent' || rawColor === 'rgba(0, 0, 0, 0)') {
        return 0;
      }
      const match =
        /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)$/.exec(
          rawColor ?? '',
        );
      if (!match) return null;
      const [, r, g, b, a] = match;
      return (
        ((Math.round(Number(a) * 255) & 0xff) << 24) |
        ((Number(r) & 0xff) << 16) |
        ((Number(g) & 0xff) << 8) |
        (Number(b) & 0xff)
      );
    };

    const prevIsNative = platformEnv.isNative;
    const prevIsAndroid = platformEnv.isNativeAndroid;
    const prevIsIOS = platformEnv.isNativeIOS;
    try {
      platformEnv.isNative = true;
      platformEnv.isNativeAndroid = true;
      platformEnv.isNativeIOS = false;
      const store = createSwapAmountKeypadStore();
      const view = render(<ControlledProtection />, {
        wrapper: ({ children }) => (
          <SwapAmountKeypadContext.Provider value={store}>
            {children}
          </SwapAmountKeypadContext.Provider>
        ),
      });

      // Idle blurred state on Android: both rate and percent inputs carry a
      // non-zero Android int32 color (distinct from UndefinedColor === 0) with 0 alpha,
      // and suppress placeholder '--' while the overlay owns display (preventing a
      // 1-frame '--' flash during BaseInput's initial empty-value Android mount).
      for (const field of [rate(), percent()]) {
        const colorAttr = field.getAttribute('data-color');
        const androidInt = toAndroidColorInt(colorAttr);
        expect(androidInt).not.toBeNull();
        expect(androidInt).not.toBe(0);
        expect(((androidInt ?? 0) >>> 24) & 0xff).toBe(0);
        expect(field.placeholder).toBe('');
      }

      // Focusing restores normal editable text color; blurring hides it again.
      act(() => rate().focus());
      expect(rate().getAttribute('data-color')).toBeNull();
      change(rate(), '1444.5375');
      // While rate is focused and typing, percent is busy (loading) and stays hidden on Android.
      expect(screen.getByTestId('swap-twap-percent-loading')).toBeTruthy();
      expect(toAndroidColorInt(percent().getAttribute('data-color'))).not.toBe(
        0,
      );

      act(() => {
        expect(store.lower()).toBe(true);
      });
      expect(store.lower()).toBe(false);
      expect(toAndroidColorInt(rate().getAttribute('data-color'))).not.toBe(0);
      expect(rate().placeholder).toBe('');

      // iOS keeps 'transparent' when blurred and null when focused.
      platformEnv.isNativeAndroid = false;
      platformEnv.isNativeIOS = true;
      fireEvent.focus(rate());
      expect(rate().getAttribute('data-color')).toBeNull();
      fireEvent.blur(rate());
      expect(rate().getAttribute('data-color')).toBe('transparent');

      // Blurred empty state (awaiting quote with no rate yet) keeps '--' placeholder
      // visible without applying the hidden text color.
      platformEnv.isNativeAndroid = true;
      platformEnv.isNativeIOS = false;
      view.rerender(<ControlledProtection fromAmount="2" />);
      expect(percent().value).toBe('');
      expect(percent().placeholder).toBe('--');
      expect(percent().getAttribute('data-color')).toBeNull();
    } finally {
      platformEnv.isNative = prevIsNative;
      platformEnv.isNativeAndroid = prevIsAndroid;
      platformEnv.isNativeIOS = prevIsIOS;
    }
  });
});

describe('TwapRateProviderRow', () => {
  const weth = { networkId: 'evm--1', symbol: 'WETH', price: '1' };
  const usdc = { networkId: 'evm--1', symbol: 'USDC', price: '1' };
  const row = (quote?: Partial<ISwapTwapQuoteResult>) => (
    <TwapRateProviderRow
      fromToken={weth as ISwapToken}
      toToken={usdc as ISwapToken}
      quote={quote as ISwapTwapQuoteResult | undefined}
      quoteLoading={false}
      autoRefreshActive={false}
      refreshAction={jest.fn()}
    />
  );

  it('shows the quoted rate and the provider once there is a price, and nothing before', () => {
    const { rerender } = render(row());
    expect(screen.queryByText('Cow Swap')).toBeNull();
    // Token prices alone are not a quote.
    expect(screen.queryByText(/^1 WETH =/)).toBeNull();

    rerender(row({ fromAmount: '2', toAmount: '2800' }));
    expect(screen.queryByText('Cow Swap')).not.toBeNull();
    expect(screen.getByText(/^1 WETH =/).textContent).toBe(
      '1 WETH = 1,400 USDC',
    );

    rerender(row());
    expect(screen.queryByText('Cow Swap')).toBeNull();

    // A zero amount is not a price either.
    rerender(row({ fromAmount: '2', toAmount: '0' }));
    expect(screen.queryByText('Cow Swap')).toBeNull();
  });

  it('switches the rate direction on press', () => {
    render(row({ fromAmount: '2', toAmount: '2800' }));
    fireEvent.click(screen.getByText(/^1 WETH =/));
    expect(screen.getByText(/^1 USDC =/)).toBeTruthy();
    fireEvent.click(screen.getByText(/^1 USDC =/));
    expect(screen.getByText(/^1 WETH =/)).toBeTruthy();
  });
});

describe('TwapActionSection', () => {
  const usdc = {
    networkId: 'evm--1',
    contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    symbol: 'USDC',
    decimals: 6,
  } as ISwapToken;
  const eth = {
    networkId: 'evm--1',
    contractAddress: '',
    symbol: 'ETH',
    decimals: 18,
    isNative: true,
  } as ISwapToken;
  const recipient = { showAddress: '0xd8da...a96045', isExtAccount: true };

  it('shows only the current TWAP quote savings below the action', () => {
    const quote = {
      provider: 'TwapCow',
      fromTokenInfo: usdc,
      toTokenInfo: eth,
      fromAmount: '10.00',
      toAmount: '0.003',
      quoteResultCtx: {
        cowSwapFeeAmount: '66646',
        cowTwap: {
          numberOfParts: 2,
          timeBetweenParts: 3600,
          partSellAmount: '5000000',
          totalSellAmount: '10000000',
          minPartLimit: '1',
          appDataHash: '',
          fullAppData: '',
        },
      },
      raw: { fee: { percentageFee: 0, costSavings: '1.23' } },
    };
    const props = {
      fromToken: usdc,
      toToken: eth,
      fromAmount: '10',
      quote,
      quoteLoading: false,
      quoteFeeStatus: 'ready' as const,
      formError: ESwapTwapFormError.NONE,
      onReviewPress: jest.fn(),
    };
    const view = render(<TwapActionSection {...props} />);
    const text = '0 OneKey fee · Estimated savings on this trade: $1.23';
    expect(screen.getByText(text)).toBeTruthy();
    for (const change of [
      { fromAmount: '' },
      { fromAmount: '11' },
      { toToken: usdc },
      { quoteExpired: true },
      { quoteLoading: true },
      { quoteFeeStatus: 'refreshing' as const },
      { quoteFeeStatus: undefined },
      { formError: ESwapTwapFormError.PROTECTION_INVALID },
      { formError: ESwapTwapFormError.PARTS_INVALID },
      { formError: ESwapTwapFormError.INTERVAL_INVALID },
      { quoteError: 'Network error' },
      { quote: { ...quote, toAmount: '0' } },
      { quote: { ...quote, toAmount: 'Infinity' } },
      { quote: { ...quote, fromAmount: '0xa' } },
      { quote: { ...quote, provider: 'SwapCow' } },
      {
        quote: {
          ...quote,
          raw: { fee: { percentageFee: 0.85, costSavings: '0' } },
        },
      },
      { quote: { ...quote, errorMessage: 'failed' } },
      { quote: { ...quote, quoteResultCtx: undefined } },
      { quote: { ...quote, raw: {} } },
      { quote: { ...quote, raw: { fee: { costSavings: '1.23' } } } },
    ]) {
      view.rerender(<TwapActionSection {...props} {...change} />);
      expect(screen.queryByText(/Estimated savings|OneKey fee/)).toBeNull();
    }
    view.rerender(
      <TwapActionSection
        {...props}
        toToken={{ ...eth, isNative: undefined }}
      />,
    );
    expect(screen.getByText(text)).toBeTruthy();
    for (const costSavings of ['0', undefined]) {
      const noSavings = { fee: { percentageFee: 0, costSavings } };
      view.rerender(
        <TwapActionSection {...props} quote={{ ...quote, raw: noSavings }} />,
      );
      expect(screen.getByText('OneKey fee 0%')).toBeTruthy();
      expect(screen.queryByText(/Estimated savings/)).toBeNull();
    }
    for (const raw of [
      { fee: { percentageFee: 0.2, costSavings: '1.23' } },
      { ...quote.raw, oneKeyFeeExtraInfo: { oneKeyFeeAmount: '1' } },
    ]) {
      view.rerender(<TwapActionSection {...props} quote={{ ...quote, raw }} />);
      expect(
        screen.getByText('Estimated savings on this trade: $1.23'),
      ).toBeTruthy();
    }
  });

  it('waits for both tokens before counting an unsupported pair', () => {
    jest.useFakeTimers();
    const track = jest.spyOn(defaultLogger.swap.swapTwap, 'swapTwapForm');
    try {
      const visit = createTwapVisit();
      visit.enter('tab', 'compact', false);
      const props = {
        visit,
        fromToken: usdc,
        fromAmount: '10',
        quoteLoading: false,
        formError: ESwapTwapFormError.NONE,
        onReviewPress: jest.fn(),
      };
      const view = render(<TwapActionSection {...props} toToken={undefined} />);
      act(() => {
        jest.advanceTimersByTime(600);
      });
      expect(track.mock.calls.map(([item]) => item.state)).toEqual(['start']);
      view.rerender(
        <TwapActionSection
          {...props}
          toToken={{ ...eth, networkId: 'evm--10' }}
        />,
      );
      act(() => {
        jest.advanceTimersByTime(500);
      });
      expect(track.mock.calls.map(([item]) => item.state)).toEqual([
        'start',
        'unsupportedPair',
      ]);
    } finally {
      track.mockRestore();
      jest.useRealTimers();
    }
  });

  it('counts stable blockers and actionable quotes once per visit across remounts', () => {
    jest.useFakeTimers();
    const track = jest.spyOn(defaultLogger.swap.swapTwap, 'swapTwapForm');
    try {
      const visit = createTwapVisit();
      visit.enter('route', 'tablet', false);
      const props = {
        visit,
        fromToken: usdc,
        toToken: eth,
        fromAmount: '10',
        quoteLoading: false,
        onReviewPress: jest.fn(),
        formError: ESwapTwapFormError.NONE,
        quote: {
          provider: 'TwapCow',
          fromTokenInfo: usdc,
          toTokenInfo: eth,
          toAmount: '1',
          raw: {},
          quoteResultCtx: {
            cowTwap: {
              numberOfParts: 2,
              timeBetweenParts: 3600,
              partSellAmount: '5000000',
              totalSellAmount: '10000000',
              minPartLimit: '1',
              appDataHash: '',
              fullAppData: '',
            },
          },
        },
      };
      const view = render(
        <TwapActionSection
          {...props}
          quote={undefined}
          quoteLoading
          awaitingQuote
          formError={ESwapTwapFormError.PROTECTION_NOT_CONFIRMED}
        />,
      );
      act(() => {
        jest.advanceTimersByTime(550);
      });
      expect(track.mock.calls.map(([item]) => item.state)).toEqual(['start']);
      view.rerender(
        <TwapActionSection
          {...props}
          formError={ESwapTwapFormError.PROTECTION_INVALID}
        />,
      );
      view.rerender(
        <TwapActionSection
          {...props}
          formError={ESwapTwapFormError.INSUFFICIENT_BALANCE}
        />,
      );
      act(() => {
        jest.advanceTimersByTime(550);
      });
      view.rerender(<TwapActionSection {...props} />);
      view.unmount();
      render(<TwapActionSection {...props} />);
      expect(track.mock.calls.map(([item]) => item.state)).toEqual([
        'start',
        'insufficient_balance',
        'ready',
      ]);
    } finally {
      track.mockRestore();
      jest.useRealTimers();
    }
  });

  it('waits for a fresh quote before counting a visit as ready', () => {
    jest.useFakeTimers();
    const track = jest.spyOn(defaultLogger.swap.swapTwap, 'swapTwapForm');
    const validQuote = {
      provider: 'TwapCow',
      fromTokenInfo: usdc,
      toTokenInfo: eth,
      toAmount: '1',
      raw: {},
      quoteResultCtx: {
        cowTwap: {
          numberOfParts: 2,
          timeBetweenParts: 3600,
          partSellAmount: '5000000',
          totalSellAmount: '10000000',
          minPartLimit: '1',
          appDataHash: '',
          fullAppData: '',
        },
      },
    };
    try {
      const failedRefreshVisit = createTwapVisit();
      failedRefreshVisit.enter('default', 'compact', true);
      const baseProps = {
        fromToken: usdc,
        toToken: eth,
        fromAmount: '10',
        quote: validQuote,
        quoteLoading: false,
        onReviewPress: jest.fn(),
        formError: ESwapTwapFormError.NONE,
      };
      const firstView = render(
        <TwapActionSection
          {...baseProps}
          visit={failedRefreshVisit}
          quoteExpired
        />,
      );
      act(() => {
        jest.advanceTimersByTime(550);
      });
      expect(track.mock.calls.map(([item]) => item.state)).toEqual(['start']);
      firstView.rerender(
        <TwapActionSection
          {...baseProps}
          visit={failedRefreshVisit}
          quote={undefined}
          quoteExpired={false}
          quoteError="Network error"
        />,
      );
      act(() => {
        jest.advanceTimersByTime(550);
      });
      expect(track.mock.calls.map(([item]) => item.state)).toEqual([
        'start',
        'quoteError',
      ]);
      firstView.unmount();

      track.mockClear();
      const refreshedVisit = createTwapVisit();
      refreshedVisit.enter('default', 'compact', true);
      const secondView = render(
        <TwapActionSection
          {...baseProps}
          visit={refreshedVisit}
          quoteExpired
        />,
      );
      expect(track.mock.calls.map(([item]) => item.state)).toEqual(['start']);
      secondView.rerender(
        <TwapActionSection
          {...baseProps}
          visit={refreshedVisit}
          quoteExpired={false}
        />,
      );
      expect(track.mock.calls.map(([item]) => item.state)).toEqual([
        'start',
        'ready',
      ]);
    } finally {
      track.mockRestore();
      jest.useRealTimers();
    }
  });

  it('keeps the minimum-size warning when the amount also exceeds the balance', () => {
    const message = '最低金额要求 1.000194 USDC';
    const quote = parseSwapTwapQuote({
      info: { provider: 'TwapCow' },
      fromTokenInfo: usdc,
      toTokenInfo: eth,
      errorMessage: message,
    });
    const props = {
      fromToken: usdc,
      toToken: eth,
      fromAmount: '10',
      quoteLoading: false,
      onReviewPress: jest.fn(),
    };
    const overBalance = {
      ...props,
      formError: ESwapTwapFormError.INSUFFICIENT_BALANCE,
    };
    const { rerender } = render(
      <TwapActionSection
        {...props}
        quote={quote}
        formError={ESwapTwapFormError.PART_TOO_SMALL}
      />,
    );
    expect(screen.getByRole('alert').dataset.type).toBe('warning');
    expect(screen.getByText('swap_twap_part_too_small__action')).toBeTruthy();

    rerender(<TwapActionSection {...overBalance} quote={quote} />);
    expect(screen.getByRole('alert').dataset.type).toBe('warning');
    expect(screen.getByText('Sell amount too low')).toBeTruthy();
    expect(
      screen.getByText('Sell at least 1.000194 USDC per part.'),
    ).toBeTruthy();
    expect(screen.queryByText(message)).toBeNull();
    expect(
      screen.getByText('swap_page.button_insufficient_balance'),
    ).toBeTruthy();
    expect(
      screen.queryByText('swap_page.provider.rate_unavailable'),
    ).toBeNull();

    rerender(
      <TwapActionSection {...overBalance} quoteError="Pair not supported" />,
    );
    expect(screen.getByRole('alert').dataset.type).toBe('critical');
    expect(
      screen.getByText('swap_page.provider.rate_unavailable'),
    ).toBeTruthy();
    expect(screen.queryByText('Sell amount too low')).toBeNull();
    expect(screen.queryByText(/per part/)).toBeNull();
  });

  it.each([
    'Min amount requires 0 USDC',
    'Min amount requires 1.07 USDT',
    'Min amount requires 1,000 USDC',
    'Sell amount does not cover fee (2 USDC)',
  ])(
    'preserves the warning without guessing a minimum for %s',
    (errorMessage) => {
      render(
        <TwapActionSection
          fromToken={usdc}
          toToken={eth}
          fromAmount="6"
          quote={parseSwapTwapQuote({
            info: { provider: 'TwapCow' },
            fromTokenInfo: usdc,
            toTokenInfo: eth,
            errorMessage,
          })}
          quoteLoading={false}
          formError={ESwapTwapFormError.PART_TOO_SMALL}
          onReviewPress={jest.fn()}
        />,
      );
      expect(screen.getByRole('alert').dataset.type).toBe('warning');
      expect(screen.getByText(errorMessage)).toBeTruthy();
      expect(screen.queryByText(/per part/)).toBeNull();
    },
  );

  const renderRow = (
    settingOn: boolean,
    info: typeof recipient | undefined,
  ) => {
    mockRecipientSetting.mockReturnValue([settingOn]);
    mockRecipientInfo.mockReturnValue(info);
    render(
      <TwapActionSection
        fromToken={usdc}
        toToken={eth}
        fromAmount="6"
        quoteLoading={false}
        formError={ESwapTwapFormError.NONE}
        onOpenRecipientAddress={jest.fn()}
        onReviewPress={jest.fn()}
      />,
    );
  };

  it('shows the chosen recipient', () => {
    renderRow(true, recipient);

    expect(screen.getByText('0xd8da...a96045')).toBeTruthy();
    expect(
      screen.getByText('(swap_page.recipient_external_account'),
    ).toBeTruthy();
  });

  it('offers to add one while none is chosen', () => {
    renderRow(true, undefined);

    expect(screen.getByText('swap_page.recipient_add')).toBeTruthy();
  });

  it('still shows a recipient the order would go to while the setting is off', () => {
    renderRow(false, recipient);

    expect(screen.getByText('0xd8da...a96045')).toBeTruthy();
  });

  it('is hidden while the setting is off and none is chosen', () => {
    renderRow(false, undefined);

    expect(screen.queryByText('swap_page.recipient_send_to')).toBeNull();
  });
});
