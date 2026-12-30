/** @jest-environment jsdom */
import type { ComponentProps, PropsWithChildren, ReactElement } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import type PreSwapConfirmResult from '@onekeyhq/kit/src/views/Swap/components/PreSwapConfirmResult';
import type {
  IEarnServerOrderDetail,
  IEarnServerOrderWaitResult,
} from '@onekeyhq/shared/types/staking';

import { showServerExecutedOrderDialog } from './ServerExecutedOrderDialog';

const mockWait = jest.fn<Promise<IEarnServerOrderWaitResult>, [unknown]>();
const mockCopy = jest.fn();
const mockShow = jest.fn(
  ({
    renderContent,
    onClose,
  }: {
    renderContent: ReactElement;
    onClose: () => void;
  }) => {
    const view = render(renderContent);
    return {
      close: () => {
        view.unmount();
        onClose();
      },
    };
  },
);
jest.mock('@onekeyhq/components', () => ({
  Dialog: { show: (props: Parameters<typeof mockShow>[0]) => mockShow(props) },
  Button: ({
    children,
    onPress,
  }: PropsWithChildren<{ onPress: () => void }>) => (
    <button type="button" onClick={onPress}>
      {children}
    </button>
  ),
  useClipboard: () => ({ copyText: mockCopy }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceStaking: { waitForServerExecutedOrder: (p: unknown) => mockWait(p) },
}));
jest.mock('../../Earn/pages/EarnRouter/EarnDepositDone', () => ({
  EarnDepositDoneReceipt: ({
    info,
  }: {
    info: { target?: string; amount: string; symbol: string };
  }) => (
    <div data-testid="server-order-deposit-receipt">
      {`${info.target ?? ''} ${info.amount} ${info.symbol}`}
    </div>
  ),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Swap/components/PreSwapConfirmResult',
  () => ({
    __esModule: true,
    default: ({
      lastStep,
      fromToken,
      onConfirm,
      secondaryAction,
      actionsLayout,
      children,
    }: ComponentProps<typeof PreSwapConfirmResult>) => (
      <div data-layout={actionsLayout}>
        {children}
        <span data-testid="receipt-hash">{lastStep.txHash}</span>
        <span>{fromToken?.networkId}</span>
        <button type="button" onClick={onConfirm}>
          Done
        </button>
        {secondaryAction ? (
          <button
            type="button"
            data-testid={secondaryAction.testID}
            onClick={secondaryAction.onPress}
          >
            {secondaryAction.label}
          </button>
        ) : null}
      </div>
    ),
  }),
);
const scope = {
  accountId: 'test-account',
  networkId: 'evm--56',
  orderId: '12345678-1111-2222-3333-444444abcdef',
};
const submitted: IEarnServerOrderDetail = {
  networkId: scope.networkId,
  orderId: scope.orderId,
  provider: 'unitas',
  action: 'stake',
  status: 'pending',
  txId: '0xdeposit',
};

beforeEach(() => jest.clearAllMocks());
it('copies the accepted order ID immediately and keeps its broadcast hash through settlement', async () => {
  const first = Promise.withResolvers<IEarnServerOrderWaitResult>();
  const final = Promise.withResolvers<IEarnServerOrderWaitResult>();
  mockWait
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(final.promise);
  const closed = showServerExecutedOrderDialog(scope);
  fireEvent.click(screen.getByRole('button', { name: /12345678\.\.\.abcdef/ }));
  expect(mockCopy).toHaveBeenCalledWith(scope.orderId);
  expect(screen.getByTestId('receipt-hash').textContent).toBe('');
  await act(async () =>
    first.resolve({ status: 'submitted', order: submitted }),
  );
  expect(screen.getByTestId('receipt-hash').textContent).toBe(submitted.txId);
  await act(async () =>
    final.resolve({
      status: 'success',
      order: { ...submitted, status: 'success', txId: undefined },
    }),
  );
  expect(screen.getByTestId('receipt-hash').textContent).toBe(submitted.txId);
  fireEvent.click(screen.getByText('Done'));
  await expect(closed).resolves.toMatchObject({
    orderId: scope.orderId,
    status: 'success',
    txId: submitted.txId,
  });
});
it.each([{ orderId: 'different-order' }, { networkId: 'evm--1' }])(
  'ignores a receipt outside the requested scope (%o)',
  async (change) => {
    const first = Promise.withResolvers<IEarnServerOrderWaitResult>();
    mockWait.mockReturnValueOnce(first.promise);
    const closed = showServerExecutedOrderDialog(scope);
    await act(async () =>
      first.resolve({
        status: 'success',
        order: { ...submitted, ...change, status: 'success' },
      }),
    );
    expect(screen.getByTestId('receipt-hash').textContent).toBe('');
    fireEvent.click(screen.getByText('Done'));
    await expect(closed).resolves.toBeUndefined();
  },
);
it('presents the unified deposit receipt and closes on My portfolio press', async () => {
  const first = Promise.withResolvers<IEarnServerOrderWaitResult>();
  mockWait.mockReturnValueOnce(first.promise);
  const onPortfolio = jest.fn();
  const onShown = jest.fn();
  const closed = showServerExecutedOrderDialog(scope, {
    amount: '1',
    symbol: 'USDT',
    target: 'Unitas USDu Vault',
    portfolioLabel: 'My portfolio',
    onPortfolio,
    onShown,
  });
  expect(onShown).toHaveBeenCalledTimes(1);
  expect(
    screen.getByTestId('server-order-deposit-receipt').textContent,
  ).toContain('Unitas USDu Vault 1 USDT');
  expect(
    screen.queryByRole('button', { name: /12345678\.\.\.abcdef/ }),
  ).toBeNull();
  fireEvent.click(screen.getByTestId('earn-deposit-done-portfolio'));
  expect(onPortfolio).toHaveBeenCalledTimes(1);
  await expect(closed).resolves.toBeUndefined();
});
