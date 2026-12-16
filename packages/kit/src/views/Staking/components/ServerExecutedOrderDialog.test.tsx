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
jest.mock(
  '@onekeyhq/kit/src/views/Swap/components/PreSwapConfirmResult',
  () => ({
    __esModule: true,
    default: ({
      lastStep,
      fromToken,
      onConfirm,
      children,
    }: ComponentProps<typeof PreSwapConfirmResult>) => (
      <div>
        {children}
        <span data-testid="receipt-hash">{lastStep.txHash}</span>
        <span>{fromToken?.networkId}</span>
        <button type="button" onClick={onConfirm}>
          Done
        </button>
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
it('omits the order number from a deposit receipt and still tracks the order', async () => {
  const first = Promise.withResolvers<IEarnServerOrderWaitResult>();
  mockWait.mockReturnValueOnce(first.promise);
  const closed = showServerExecutedOrderDialog(scope, { hideOrderId: true });
  expect(screen.queryByText(/12345678\.\.\.abcdef/)).toBeNull();
  expect(mockWait).toHaveBeenCalledWith(expect.objectContaining(scope));
  await act(async () =>
    first.resolve({
      status: 'success',
      order: { ...submitted, status: 'success' },
    }),
  );
  expect(screen.getByTestId('receipt-hash').textContent).toBe(submitted.txId);
  fireEvent.click(screen.getByText('Done'));
  await expect(closed).resolves.toMatchObject({ status: 'success' });
});

const depositScope = { provider: 'unitas', vault: 'vault-a' };
it.each([true, false])(
  'hands off success without showing another receipt (early broadcast %s)',
  async (early) => {
    const final = Promise.withResolvers<IEarnServerOrderWaitResult>();
    if (early)
      mockWait.mockResolvedValueOnce({ status: 'submitted', order: submitted });
    mockWait.mockReturnValueOnce(final.promise);
    const closed = showServerExecutedOrderDialog(scope, {
      depositScope,
      hideOrderId: true,
    });
    await act(async () =>
      final.resolve({
        status: 'success',
        order: {
          ...submitted,
          status: 'success',
          txId: early ? undefined : submitted.txId,
        },
      }),
    );
    expect(screen.queryByText('Done')).toBeNull();
    await expect(closed).resolves.toMatchObject({
      status: 'success',
      txId: submitted.txId,
    });
    expect(mockWait).toHaveBeenCalledTimes(early ? 2 : 1);
  },
);

it.each(['success', 'failed'] as const)(
  'continues tracking a broadcast after Done without reopening on %s',
  async (status) => {
    const final = Promise.withResolvers<IEarnServerOrderWaitResult>();
    mockWait
      .mockResolvedValueOnce({ status: 'submitted', order: submitted })
      .mockReturnValueOnce(final.promise);
    const closed = showServerExecutedOrderDialog(scope, {
      depositScope,
      hideOrderId: true,
    });
    await act(async () => Promise.resolve());
    expect(mockWait).toHaveBeenLastCalledWith(
      expect.objectContaining({ ...scope, refreshScope: depositScope }),
    );
    fireEvent.click(screen.getByText('Done'));
    await expect(closed).resolves.toMatchObject({
      status: 'pending',
      txId: submitted.txId,
    });
    await act(async () =>
      final.resolve({ status, order: { ...submitted, status } }),
    );
    expect(mockShow).toHaveBeenCalledTimes(1);
    expect(mockWait).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Done')).toBeNull();
  },
);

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
