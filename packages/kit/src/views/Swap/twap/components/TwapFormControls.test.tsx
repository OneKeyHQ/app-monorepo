/** @jest-environment jsdom */
import { useState } from 'react';
import type { ButtonHTMLAttributes, PropsWithChildren, ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import mockMessages from '@onekeyhq/shared/src/locale/json/zh_CN.json';
import {
  ESwapTwapFormError,
  parseSwapTwapQuote,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type { ISwapTwapQuoteResult } from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  TwapActionSection,
  TwapPriceProtectionCard,
  TwapRateProviderRow,
  TwapScheduleControls,
} from './TwapFormControls';

// Keep the real IconButton's keyboard handling, including its hotKey default.
jest.mock('../../../../../../components/src/primitives', () => ({
  ButtonFrame: ({
    'aria-label': label,
    onKeyDown,
    onPress,
    testID,
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    onPress?: () => void;
    testID?: string;
  }) => (
    <button
      type="button"
      aria-label={label}
      data-testid={testID}
      onKeyDown={onKeyDown}
      onClick={onPress}
    />
  ),
  getSharedButtonStyles: () => ({}),
  Icon: () => null,
}));
jest.mock(
  '../../../../../../components/src/primitives/Button/GlassHeaderContext',
  () => ({ useInGlassHeader: () => false }),
);

jest.mock('@onekeyhq/components', () => {
  const { forwardRef, useState: useMockState } =
    jest.requireActual<typeof import('react')>('react');
  const { IconButton } = jest.requireActual<
    typeof import('../../../../../../components/src/actions/IconButton')
  >('../../../../../../components/src/actions/IconButton');
  function MockBox({
    children,
    onPress,
  }: PropsWithChildren<{ onPress?: () => void }>) {
    return onPress ? (
      <div role="presentation" onClick={onPress}>
        {children}
      </div>
    ) : (
      <div>{children}</div>
    );
  }
  function MockText({ children }: PropsWithChildren) {
    return <span>{children}</span>;
  }
  const MockInput = forwardRef<
    HTMLInputElement,
    {
      testID?: string;
      value?: string;
      onChangeText?: (text: string) => void;
      onBlur?: () => void;
    }
  >(function MockInput({ testID, value, onChangeText, onBlur }, ref) {
    return (
      <input
        ref={ref}
        data-testid={testID}
        value={value ?? ''}
        onChange={(event) => onChangeText?.(event.target.value)}
        onBlur={() => onBlur?.()}
      />
    );
  });
  function MockTooltip({
    triggerProps: { testID, ...triggerProps },
    renderContent,
  }: {
    triggerProps: { testID: string; 'aria-label'?: string; hotKey?: boolean };
    renderContent: ReactNode;
  }) {
    const [open, setOpen] = useMockState(false);
    return (
      <>
        <IconButton
          icon="InfoCircleOutline"
          testID={testID}
          {...triggerProps}
          onPress={() => setOpen(true)}
        />
        {open ? renderContent : null}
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
    Icon: () => null,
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
    Popover: { Tooltip: MockTooltip },
    Select: MockSelect,
    SizableText: MockText,
    Stack: MockBox,
    XStack: MockBox,
    YStack: MockBox,
    resetToRoute: jest.fn(),
  };
});

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) =>
      id === 'swap_twap_price_protection__title' ? mockMessages[id] : id,
    formatNumber: (value: number) => String(value),
  }),
}));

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
  const title = mockMessages.swap_twap_price_protection__title;
  const description = 'swap_twap_price_protection__desc';

  function renderCard() {
    render(
      <TwapPriceProtectionCard
        priceProtectionPercent={5}
        protectionTier={{ defaultPercent: 5, confirmAbovePercent: 20 }}
        onPriceProtectionChange={jest.fn()}
        priceProtectionConfirmed={false}
        onPriceProtectionConfirmedChange={jest.fn()}
      />,
    );
    return screen.getByTestId('swap-twap-protection-input');
  }

  it.each(['{Enter}', '[Space]'])(
    'opens the localized explanation with %s without focusing the field',
    async (key) => {
      const user = userEvent.setup();
      const input = renderCard();
      const onFocus = jest.fn();
      input.addEventListener('focus', onFocus);
      const trigger = screen.getByRole('button', { name: title });
      await user.tab();
      expect(document.activeElement).toBe(trigger);
      expect(screen.queryByText(description)).toBeNull();
      await user.keyboard(key);
      expect(await screen.findByText(description)).toBeTruthy();
      expect(onFocus).not.toHaveBeenCalled();
    },
  );

  it('edits from anywhere on the row, except the info icon and popover', async () => {
    const input = renderCard();
    fireEvent.click(screen.getByTestId('swap-twap-protection-info'));
    fireEvent.click(await screen.findByText(description));
    expect(document.activeElement).not.toBe(input);

    fireEvent.click(screen.getByText(title));
    expect(document.activeElement).toBe(input);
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
    expect(screen.getByText('swap_twap_min_sell_size__title')).toBeTruthy();
    expect(screen.getByText(message)).toBeTruthy();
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
    expect(screen.queryByText('swap_twap_min_sell_size__title')).toBeNull();
  });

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
