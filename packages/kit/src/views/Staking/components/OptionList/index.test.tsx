/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, waitFor } from '@testing-library/react';

import { OptionList } from '@onekeyhq/kit/src/views/Staking/components/OptionList';
import type { IClaimableListItem } from '@onekeyhq/shared/types/staking';
import type { IToken } from '@onekeyhq/shared/types/token';

const mockPop = jest.fn();

jest.mock('../EarnFormFooter', () => ({
  EARN_FULL_WIDTH_BUTTONS: {},
  EARN_HALF_BUTTON: {},
}));

jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pop: mockPop }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/views/Earn/utils/earnActivationLabel', () => ({
  estimatedDateLabel: (_intl: unknown, activatesAt: number) =>
    `Est. ${activatesAt}`,
}));
jest.mock('@onekeyhq/components', () => {
  const Container = ({
    children,
    onPress,
  }: {
    children?: ReactNode;
    onPress?: () => void;
  }) =>
    onPress ? (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ) : (
      <div>{children}</div>
    );
  return {
    Stack: Container,
    XStack: Container,
    YStack: Container,
    SizableText: Container,
    NumberSizeableText: Container,
    Badge: Object.assign(Container, { Text: Container }),
    Empty: ({ title }: { title: string }) => <div>{title}</div>,
    ListView: ({
      data,
      renderItem,
      ListEmptyComponent,
    }: {
      data: IClaimableListItem[];
      renderItem: (params: { item: IClaimableListItem }) => ReactNode;
      ListEmptyComponent?: React.ComponentType | ReactNode;
    }) => {
      if (!data.length) {
        return typeof ListEmptyComponent === 'function' ? (
          <ListEmptyComponent />
        ) : (
          ListEmptyComponent
        );
      }
      return (
        <div>
          {data.map((item) => (
            <div key={item.id}>{renderItem({ item })}</div>
          ))}
        </div>
      );
    },
    Page: {
      Footer: ({
        onConfirmText,
        onCancelText,
        confirmButtonProps,
        cancelButtonProps,
      }: {
        onConfirmText?: string;
        onCancelText?: string;
        confirmButtonProps: {
          onPress: () => void;
          disabled?: boolean;
          loading?: boolean;
        };
        cancelButtonProps: { onPress: () => void };
      }) => (
        <div>
          <button
            type="button"
            disabled={confirmButtonProps.disabled || confirmButtonProps.loading}
            onClick={confirmButtonProps.onPress}
          >
            {onConfirmText}
          </button>
          <button type="button" onClick={cancelButtonProps.onPress}>
            {onCancelText}
          </button>
        </div>
      ),
    },
  };
});

const token: IToken = {
  name: 'Liquid ETH',
  symbol: 'liquidETH',
  address: '0xf0bb20865277abd641a307ece5ee04e79073416c',
  decimals: 18,
  isNative: false,
};
const items = [
  { id: 'request-1', amount: '0.00001' },
  { id: 'request-2', amount: '0.00002' },
];

describe('OptionList request selection', () => {
  it('only invokes cancellation after confirming the selected request', async () => {
    const onPress = jest.fn();
    const screen = render(
      <OptionList
        token={token}
        items={items}
        onPress={onPress}
        onConfirmText="Cancel withdrawal"
        onCancelText="Close"
      />,
    );

    fireEvent.click(screen.getByText('0.00002'));
    expect(onPress).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel withdrawal' }));
    await waitFor(() =>
      expect(onPress).toHaveBeenCalledWith({ item: items[1] }),
    );
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('lists a stake still activating with its day, never picking it (STAKE-02)', async () => {
    const onPress = jest.fn();
    const activating = {
      id: 'activating',
      amount: '0.5',
      extra: { disabled: true, activatesAt: 1_765_000_000_000 },
    };
    const screen = render(
      <OptionList
        token={token}
        items={[activating, items[0]]}
        onPress={onPress}
        onConfirmText="Withdraw"
      />,
    );
    expect(screen.getByText('Est. 1765000000000')).toBeTruthy();
    // The activating row isn't pressable; the first order is the pick
    fireEvent.click(screen.getByText('0.5'));
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }));
    await waitFor(() =>
      expect(onPress).toHaveBeenCalledWith({ item: items[0] }),
    );
  });

  it('shows an activating stake alone instead of the empty state, with Withdraw off', () => {
    const screen = render(
      <OptionList
        token={token}
        items={[
          {
            id: 'activating',
            amount: '0.5',
            extra: { activatesAt: 1_765_000_000_000 },
          },
        ]}
        onConfirmText="Withdraw"
      />,
    );
    expect(screen.queryByText('earn.no_orders')).toBeNull();
    expect(screen.getByText('Est. 1765000000000')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Withdraw' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it('holds the confirm button while an earlier send is unconfirmed', () => {
    const onPress = jest.fn();
    const screen = render(
      <OptionList
        token={token}
        items={items}
        onPress={onPress}
        onConfirmText="Withdraw"
        confirmDisabled
      />,
    );
    const confirm = screen.getByRole('button', {
      name: 'Withdraw',
    }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.click(confirm);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('shows the normal empty state with cancel disabled and lets the user close the picker', () => {
    const screen = render(
      <OptionList
        token={token}
        items={[]}
        onConfirmText="Cancel withdrawal"
        onCancelText="Close"
      />,
    );
    expect(
      (
        screen.getByRole('button', {
          name: 'Cancel withdrawal',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(screen.getByText('earn.no_orders')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(mockPop).toHaveBeenCalledTimes(1);
  });
});
