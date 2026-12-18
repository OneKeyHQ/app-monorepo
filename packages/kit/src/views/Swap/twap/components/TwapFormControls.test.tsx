/** @jest-environment jsdom */
import { useState } from 'react';
import type { PropsWithChildren } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ESwapTwapFormError } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  TwapProviderAndActionSection,
  TwapScheduleControls,
} from './TwapFormControls';
import { showTwapSchedulePreviewSheet } from './TwapSchedulePreview';

jest.mock('@onekeyhq/components', () => {
  function MockBox({
    children,
    onPress,
  }: PropsWithChildren<{ onPress?: () => void }>) {
    return onPress ? (
      <div role="button" tabIndex={0} onClick={onPress} onKeyDown={onPress}>
        {children}
      </div>
    ) : (
      <div>{children}</div>
    );
  }
  function MockText({ children }: PropsWithChildren) {
    return <span>{children}</span>;
  }
  function MockInput({
    testID,
    value,
    onChangeText,
    onBlur,
  }: {
    testID?: string;
    value?: string;
    onChangeText?: (text: string) => void;
    onBlur?: () => void;
  }) {
    return (
      <input
        data-testid={testID}
        value={value ?? ''}
        onChange={(event) => onChangeText?.(event.target.value)}
        onBlur={() => onBlur?.()}
      />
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
    Notice: MockBox,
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
    formatMessage: ({ id }: { id: string }) => id,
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
    activeAccount: { account: undefined, wallet: undefined },
  }),
}));

const mockRecipientSetting = jest.fn(() => [false]);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapRecipientAddressSetting: () => mockRecipientSetting(),
}));

const mockRecipientInfo = jest.fn<
  { showAddress: string; isExtAccount: boolean } | undefined,
  []
>(() => undefined);
jest.mock('../../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({ address: undefined }),
  useSwapRecipientAddressInfo: () => mockRecipientInfo(),
}));

jest.mock('./TwapSchedulePreview', () => ({
  showTwapSchedulePreviewSheet: jest.fn(),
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

describe('TwapProviderAndActionSection schedule sheet', () => {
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

  it('estimates the parts from the "to" amount the form shows while a new quote is on its way', () => {
    render(
      <TwapProviderAndActionSection
        fromToken={usdc}
        toToken={eth}
        fromAmount="6"
        numberOfParts={2}
        intervalSeconds={3600}
        totalDurationSeconds={7200}
        quote={undefined}
        displayToAmount="0.004"
        quoteLoading
        formError={ESwapTwapFormError.NONE}
        showMobileScheduleRow
        onReviewPress={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByText('swap_twap_schedule__title'));

    expect(showTwapSchedulePreviewSheet).toHaveBeenCalledWith(
      expect.objectContaining({ fromAmount: '6', toAmount: '0.004' }),
    );
  });

  describe('recipient row', () => {
    const recipient = { showAddress: '0xd8da...a96045', isExtAccount: true };
    const renderRow = (
      settingOn: boolean,
      info: typeof recipient | undefined,
    ) => {
      mockRecipientSetting.mockReturnValue([settingOn]);
      mockRecipientInfo.mockReturnValue(info);
      render(
        <TwapProviderAndActionSection
          fromToken={usdc}
          toToken={eth}
          fromAmount="6"
          numberOfParts={2}
          intervalSeconds={3600}
          totalDurationSeconds={7200}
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
});
