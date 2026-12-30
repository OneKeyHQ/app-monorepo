/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { WalletMoreItem } from './WalletMoreItem';
import { WalletMoreListLayout, indexEntriesByKey } from './WalletMoreLayouts';

const mockItemClicked = jest.fn<void, unknown[]>();
const mockClose = jest.fn<void, []>();

jest.mock('@onekeyhq/components', () => {
  const Passthrough = ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  );
  return {
    ActionList: {
      Item: ({
        label,
        onPress,
      }: {
        label: string;
        onPress: (close: () => void) => void;
      }) => (
        <button
          type="button"
          // As ActionList: closes unless onPress takes the close callback.
          onClick={() => {
            onPress(mockClose);
            if (!onPress.length) mockClose();
          }}
        >
          {label}
        </button>
      ),
    },
    Divider: Passthrough,
    Icon: Passthrough,
    SizableText: Passthrough,
    Stack: Passthrough,
    XStack: Passthrough,
    YStack: Passthrough,
  };
});

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    wallet: {
      walletMore: {
        walletMoreItemClicked: (...args: unknown[]) => {
          mockItemClicked(...args);
        },
      },
    },
  },
}));

async function press(label: string) {
  await act(async () => {
    fireEvent.click(screen.getByText(label));
  });
}

beforeEach(() => {
  mockItemClicked.mockClear();
  mockClose.mockClear();
});

describe('WalletMoreItem click event', () => {
  it('reports a plain entry without Prime access', async () => {
    const onPress = jest.fn();
    render(
      <WalletMoreListLayout
        entries={indexEntriesByKey([
          <WalletMoreItem
            key="coins"
            label="Coins"
            onClose={() => {}}
            onPress={() => {
              onPress();
            }}
          />,
        ])}
      />,
    );
    await press('Coins');
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(mockItemClicked.mock.calls).toEqual([
      [{ item: 'coins', isPrimeFeature: false, hasPrimeAccess: undefined }],
    ]);
  });

  it.each([true, false])(
    'reports a Prime entry with hasPrimeAccess=%s',
    async (hasPrimeAccess) => {
      render(
        <WalletMoreListLayout
          entries={indexEntriesByKey([
            <WalletMoreItem
              key="bulkSend"
              label="Bulk send"
              isPrimeFeature
              hasPrimeAccess={hasPrimeAccess}
              onClose={() => {}}
            />,
          ])}
        />,
      );
      await press('Bulk send');
      expect(mockItemClicked.mock.calls).toEqual([
        [{ item: 'bulkSend', isPrimeFeature: true, hasPrimeAccess }],
      ]);
    },
  );

  it('stays silent outside the More menu', async () => {
    render(<WalletMoreItem label="Buy" onClose={() => {}} />);
    await press('Buy');
    expect(mockItemClicked).not.toHaveBeenCalled();
  });

  it('leaves closing to an onPress that takes the close callback', async () => {
    render(
      <>
        <WalletMoreItem label="Auto" onClose={() => {}} onPress={() => {}} />
        <WalletMoreItem
          label="Manual"
          onClose={() => {}}
          onPress={(close) => {
            expect(close).toBe(mockClose);
          }}
        />
      </>,
    );
    await press('Manual');
    expect(mockClose).not.toHaveBeenCalled();
    await press('Auto');
    expect(mockClose).toHaveBeenCalledTimes(1);
  });
});
