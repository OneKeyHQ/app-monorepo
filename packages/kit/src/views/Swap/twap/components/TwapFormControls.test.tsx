/** @jest-environment jsdom */
import { useState } from 'react';
import type { PropsWithChildren } from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { ETranslations } from '@onekeyhq/shared/src/locale';
import mockMessages from '@onekeyhq/shared/src/locale/json/zh_CN.json';
import {
  ESwapTwapFormError,
  getSwapTwapProtectionTier,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type { ISwapTwapQuoteResult } from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  COMPACT_RATE_MIN_FONT_SIZE,
  resolveCompactRateFontSize,
} from '../../components/LimitRateInput';
import { useTwapProtectionInput } from '../hooks/useTwapProtectionInput';

import {
  TwapActionSection,
  TwapPriceProtectionCard,
  TwapRateProviderRow,
  TwapScheduleControls,
} from './TwapFormControls';

jest.mock('@onekeyhq/components', () => {
  const { forwardRef, useState: useMockState } =
    jest.requireActual<typeof import('react')>('react');
  function MockBox({
    children,
    onPress,
    onLayout,
    testID,
    bg,
    borderColor,
    borderBottomColor,
    hitSlop,
  }: PropsWithChildren<{
    onPress?: (event?: { stopPropagation?: () => void }) => void;
    onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void;
    testID?: string;
    bg?: string;
    borderColor?: string;
    borderBottomColor?: string;
    hitSlop?: { top?: number; bottom?: number; left?: number; right?: number };
  }>) {
    const sharedProps = {
      'data-testid': testID,
      'data-bg': bg,
      'data-border-color': borderColor,
      'data-border-bottom-color': borderBottomColor,
      'data-hit-slop': hitSlop ? JSON.stringify(hitSlop) : undefined,
      'data-has-onlayout': onLayout ? 'true' : undefined,
      onDoubleClick: onLayout
        ? (event: React.MouseEvent<HTMLDivElement>) => {
            const width = Number(
              event.currentTarget.getAttribute('data-layout-width') ?? '0',
            );
            onLayout({ nativeEvent: { layout: { width } } });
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
    color,
    maxFontSizeMultiplier,
  }: PropsWithChildren<{ color?: string; maxFontSizeMultiplier?: number }>) {
    return (
      <span data-color={color} data-max-font-scale={maxFontSizeMultiplier}>
        {children}
      </span>
    );
  }
  const MockInput = forwardRef<
    HTMLInputElement,
    {
      testID?: string;
      value?: string;
      placeholder?: string;
      editable?: boolean;
      fontSize?: number;
      color?: string;
      maxFontSizeMultiplier?: number;
      onChangeText?: (text: string) => void;
      onFocus?: () => void;
      onBlur?: () => void;
    }
  >(function MockInput(
    {
      testID,
      value,
      placeholder,
      editable,
      fontSize,
      color,
      maxFontSizeMultiplier,
      onChangeText,
      onFocus,
      onBlur,
    },
    ref,
  ) {
    return (
      <input
        ref={ref}
        data-testid={testID}
        data-font-size={fontSize}
        data-color={color}
        data-max-font-scale={maxFontSizeMultiplier}
        value={value ?? ''}
        placeholder={placeholder}
        readOnly={editable === false}
        onFocus={() => onFocus?.()}
        onChange={(event) => onChangeText?.(event.target.value)}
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
    Checkbox: MockBox,
    Icon: ({ name }: { name?: string }) => (
      <span data-testid={name ? `icon-${name}` : undefined} />
    ),
    Spinner: () => <span role="progressbar" />,
    Image: () => null,
    Input: MockInput,
    Notice: ({ description }: { description?: string }) => (
      <span>{description}</span>
    ),
    DashText: MockDashText,
    getFontSize: (token?: string) => (token === '$headingLg' ? 18 : 20),
    Select: MockSelect,
    SizableText: MockText,
    Stack: MockBox,
    XStack: MockBox,
    YStack: MockBox,
    resetToRoute: jest.fn(),
  };
});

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
        values?: { percent: number },
      ) => {
        if (id === 'swap_twap_price_protection__title') return mockMessages[id];
        if (
          id === 'swap_twap_price_protection_high__desc' ||
          id === 'swap_twap_lower_rate__msg' ||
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
    activeAccount: { account: undefined, wallet: undefined },
  }),
}));

const mockRecipientSetting = jest.fn(() => [false]);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => {
  const { useState: useMockState } =
    jest.requireActual<typeof import('react')>('react');
  return {
    useSwapRecipientAddressSetting: () => mockRecipientSetting(),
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
  useSwapAddressInfo: () => ({ address: undefined }),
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
    expect(screen.queryByText('0.1% – 99.99%')).toBeNull();
    expect(bound()).toBe('');
  });

  it('keeps an invalid percentage editable without showing the range on blur', () => {
    render(<ControlledProtection />);
    change(percent(), '0.001');
    expect(screen.getByTestId('swap-twap-rate-loading')).toBeTruthy();
    expect(screen.queryByText('0.1% – 99.99%')).toBeNull();
    fireEvent.blur(percent());
    expect(percent().value).toBe('0.001');
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText('0.1% – 99.99%')).toBeNull();
    expect(screen.queryByTestId('swap-twap-protection-rate-hint')).toBeNull();
    expect(bound()).toBe('');
    change(percent(), '0.1');
    fireEvent.blur(percent());
    expect(bound()).toBe('1998');
  });

  it('only loads the other field while typing and never shows the range on blur', async () => {
    render(<ControlledProtection />);
    change(rate(), '0.19');
    expect(screen.getByTestId('swap-twap-percent-loading')).toBeTruthy();
    expect(screen.queryByTestId('swap-twap-rate-loading')).toBeNull();
    expect(screen.queryByText('0.1% – 99.99%')).toBeNull();
    fireEvent.blur(rate());
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText('0.1% – 99.99%')).toBeNull();
    change(percent(), '0.');
    expect(screen.getByTestId('swap-twap-rate-loading')).toBeTruthy();
    expect(screen.queryByText('0.1% – 99.99%')).toBeNull();
    change(percent(), '0.5');
    expect(bound()).toBe('1990');
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
    expect(rate().value).toBe('1990');
  });

  it.each([
    ['2100', '1998', 'Lower'],
    ['1999', '1998', 'Lower'],
    ['0.00049', '0.000625', 'Raise'],
  ])(
    'shows how to correct a rate of %s below the input only after blur',
    (value, corrected, action) => {
      render(<ControlledProtection />);
      if (action === 'Raise') fireEvent.click(screen.getByText('USDC'));
      const hint = `${action} the rate to get at least 0.1% protection.`;
      change(rate(), value);
      expect(screen.getByTestId('swap-twap-percent-loading')).toBeTruthy();
      expect(screen.queryByText(hint)).toBeNull();
      fireEvent.blur(rate());
      expect(screen.queryByRole('progressbar')).toBeNull();
      expect(rate().value).toBe(value);
      expect(percent().value).toBe('');
      expect(bound()).toBe('');
      expect(screen.queryByText('0.1% – 99.99%')).toBeNull();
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
    expect(bound()).toBe('');
    expect(
      screen.getByText('Lower the rate to get at least 0.1% protection.'),
    ).toBeTruthy();
    view.rerender(<ControlledProtection fromAmount="3" />);
    expect(rate().readOnly).toBe(true);
    expect(rate().value).toBe('1620');
    expect(percent().value).toBe('');
    expect(bound()).toBe('');
  });

  const triggerLayoutWidth = (testID: string, width: number) => {
    const node = screen.getByTestId(testID);
    node.setAttribute('data-layout-width', String(width));
    fireEvent.doubleClick(node);
  };

  it('keeps single-row iPad structure on narrow cards with non-overlapping horizontal targets, muted -- placeholder, and neutral input text colors', () => {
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

    // High-risk threshold (> 15%) steps down long percent while keeping default text color
    change(percent(), '15');
    expect(percent().getAttribute('data-color')).toBeNull();
    expect(percent().getAttribute('data-font-size')).toBe('20');
    change(percent(), '15.01');
    expect(percent().getAttribute('data-color')).toBeNull();
    expect(percent().getAttribute('data-font-size')).toBe('18');
    change(percent(), '99.99');
    expect(percent().getAttribute('data-color')).toBeNull();

    // Min protection error keeps input numbers neutral and shows muted '--' placeholder with critical hint below
    change(rate(), '2100');
    fireEvent.blur(rate());
    expect(percent().getAttribute('data-color')).toBeNull();
    expect(rate().getAttribute('data-color')).toBeNull();
    expect(percent().placeholder).toBe('--');
    expect(percentField.textContent).toContain('--');
    expect(
      screen
        .getByText('Lower the rate to get at least 0.1% protection.')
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
    expect(btn.getAttribute('data-bg')).toBeNull();
    expect(screen.getByTestId('icon-TradingViewLineOutline')).toBeTruthy();
    expect(btn.getAttribute('data-hit-slop')).toBe(
      JSON.stringify({ top: 10, bottom: 10, left: 4, right: 10 }),
    );

    fireEvent.click(btn);
    expect(onOpenRateChart).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('swap_twap_price_protection__desc')).toBeNull();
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

describe('TwapActionSection recipient row', () => {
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
