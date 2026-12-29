/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ESwapTxHistoryStatus } from '@onekeyhq/shared/types/swap/types';

import { PerpAccountList } from './PerpAccountList';

const mockLoad = jest.fn();
const mockActions = { current: { loadLedgerUpdatesByRest: mockLoad } };
const mockLedger = {
  accountAddress: '0xabc',
  updates: [] as { hash: string; time: number }[],
  isError: false,
  isLoaded: false,
};
let mockPending = false;
let mockPendingAddress: string | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  YStack: 'div',
  SizableText: 'span',
  Button: ({
    children,
    onPress,
  }: {
    children: ReactNode;
    onPress: () => void;
  }) => (
    <button type="button" onClick={onPress}>
      {children}
    </button>
  ),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useHyperliquidActions: () => mockActions,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms', () => ({
  usePerpsLedgerUpdatesAtom: () => [mockLedger],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsActiveAccountAtom: () => [{ accountAddress: '0xABC' }],
}));
jest.mock('../../../hooks/usePerpDeposit', () => ({
  usePerpDepositOrder: () => ({
    perpDepositOrder: mockPending
      ? [
          {
            status: ESwapTxHistoryStatus.PENDING,
            amount: '10',
            time: 1,
            fromTxId: '0x1',
            perpsAccountAddress: mockPendingAddress,
          },
        ]
      : [],
  }),
}));
jest.mock('@onekeyhq/kit/src/components/MobileTradingTabEmpty', () => ({
  MobileTradingTabEmpty: () => null,
}));
jest.mock('../Components/AccountRow', () => ({ AccountRow: () => null }));
jest.mock('./CommonTableListView', () => ({
  CommonTableListView: ({
    data,
    ListEmptyComponent,
  }: {
    data: unknown[];
    ListEmptyComponent: ReactNode;
  }) =>
    data.length ? (
      <div data-testid="ledger-rows">{data.length}</div>
    ) : (
      ListEmptyComponent
    ),
}));

describe.each([true, false])('ledger timeout (mobile=%s)', (isMobile) => {
  it('keeps rows and retry state scoped to the selected account', () => {
    mockPending = true;
    mockPendingAddress = '0xdef';
    mockLedger.accountAddress = '0xdef';
    mockLedger.updates = [{ hash: '0x2', time: 2 }];
    mockLedger.isError = true;
    mockLedger.isLoaded = false;
    const view = render(<PerpAccountList isMobile={isMobile} />);
    expect(view.queryByTestId('ledger-rows')).toBeNull();
    expect(view.queryByRole('button')).toBeNull();
  });

  it.each(['empty', 'pending', 'incremental'])(
    'keeps retry available with %s data until recovery',
    (kind) => {
      mockLoad.mockClear();
      mockLedger.accountAddress = '0xabc';
      mockPendingAddress = undefined;
      mockPending = kind === 'pending';
      mockLedger.updates =
        kind === 'incremental' ? [{ hash: '0x2', time: 2 }] : [];
      mockLedger.isError = true;
      mockLedger.isLoaded = false;
      const view = render(<PerpAccountList isMobile={isMobile} />);
      expect(mockLoad).toHaveBeenCalledTimes(1);
      if (kind !== 'empty')
        expect(view.getByTestId('ledger-rows').textContent).toBe('1');
      fireEvent.click(
        view.getByRole('button', { name: ETranslations.global_retry }),
      );
      expect(mockLoad).toHaveBeenCalledTimes(2);
      mockLedger.isError = false;
      mockLedger.isLoaded = true;
      view.rerender(<PerpAccountList isMobile={isMobile} />);
      expect(view.queryByText(ETranslations.global_failed)).toBeNull();
      expect(view.queryByRole('button')).toBeNull();
    },
  );
});

jest.mock('../../../hooks/usePerpsAccountScopedCacheAddress', () => ({
  usePerpsAccountSelectionState: () => ({
    isAccountSelectionResolved: true,
    isAccountSelectionPending: false,
  }),
}));
