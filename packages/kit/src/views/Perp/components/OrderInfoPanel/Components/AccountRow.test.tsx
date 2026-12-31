/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { render } from '@testing-library/react';

import type { IUserNonFundingLedgerUpdate } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { AccountRow } from './AccountRow';

jest.mock('@onekeyhq/components', () => {
  const Stack = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  return { XStack: Stack, YStack: Stack, SizableText: Stack, Icon: () => null };
});
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsActiveAccountAtom: () => [{ accountAddress: '0xABC' }],
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

const send = {
  type: 'send',
  user: '0xabc',
  destination: '0xdef',
  sourceDex: 'spot',
  destinationDex: 'spot',
  token: 'HYPE',
  amount: '0.00709644',
  usdcValue: '0.12',
  fee: '0',
  feeToken: 'USDC',
  nativeTokenFee: '0',
  nonce: 1,
} as const;

describe.each([false, true])('account history (mobile=%s)', (isMobile) => {
  function row(delta: IUserNonFundingLedgerUpdate['delta']) {
    return (
      <AccountRow
        update={{ time: 1, hash: '0x1', delta }}
        isMobile={isMobile}
        index={0}
        cellMinWidth={0}
        columnConfigs={['time', 'status', 'action', 'amount', 'fee'].map(
          (key) => ({ key, title: key }),
        )}
      />
    );
  }

  it('shows the ledger value for the same token quantity in both directions', () => {
    const { getByText, rerender } = render(row(send));
    expect(getByText('- $0.12')).toBeTruthy();
    rerender(row({ ...send, usdcValue: '0.34' }));
    expect(getByText('- $0.34')).toBeTruthy();
    rerender(row({ ...send, user: '0xdef', destination: '0xabc' }));
    expect(getByText('+ $0.12')).toBeTruthy();
  });

  it.each([
    ['HYPE', '0.00709644', '0.12', '0.13'],
    ['USDC', '80', '80', '80.01'],
  ])(
    'keeps the USDC fee separate on desktop for %s',
    (token, amount, value, total) => {
      const { getByText } = render(
        row({ ...send, token, amount, fee: '0.01' }),
      );
      expect(getByText(`- $${isMobile ? total : value}`)).toBeTruthy();
      if (!isMobile) expect(getByText('$0.01')).toBeTruthy();
    },
  );
});
