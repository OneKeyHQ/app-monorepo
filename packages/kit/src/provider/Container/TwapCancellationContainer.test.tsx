/** @jest-environment jsdom */

import { act, render } from '@testing-library/react';

import { Toast } from '@onekeyhq/components';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';

import { TwapCancellationContainer } from './TwapCancellationContainer';

const failure = { orderId: 'a', networkId: 'evm--1', txId: '0x01' };
const bothFailures = {
  pending: false,
  failures: [failure, { ...failure, orderId: 'b', txId: '0x02' }],
};
const mockPoll = jest.fn<Promise<typeof bothFailures>, []>();
const mockAck = jest.fn<Promise<void>, [unknown]>();
const mockError = jest.mocked(Toast.error);
let mockLocked = false;
let mockUnlock: () => void;

jest.mock('@onekeyhq/components', () => ({
  Toast: { error: jest.fn() },
  areToastsSuppressed: () => mockLocked,
  subscribeToastsSuppressed: (listener: (locked: boolean) => void) => {
    mockUnlock = () => {
      mockLocked = false;
      listener(false);
    };
    return () => {};
  },
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      pollTwapCancellations: () => mockPoll(),
      acknowledgeTwapCancelFailure: (params: unknown) => mockAck(params),
    },
  },
}));

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockLocked = false;
  mockAck.mockResolvedValue(undefined);
  mockError.mockImplementation(({ onVisibleDismiss, onClose }) => {
    onVisibleDismiss?.();
    onClose?.();
    return { close: jest.fn() };
  });
  mockPoll.mockReset().mockResolvedValue({ pending: false, failures: [] });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('retains a queued warning if the app locks before the renderer shows it', async () => {
  mockError.mockReturnValueOnce({ close: jest.fn() });
  mockPoll.mockResolvedValue({ pending: false, failures: [failure] });
  await act(async () => {
    render(<TwapCancellationContainer />);
  });
  expect(mockError).toHaveBeenCalledTimes(1);
  expect(mockAck).not.toHaveBeenCalled();
  mockLocked = true;
  await act(async () => mockError.mock.calls[0][0].onClose?.());
  expect(mockAck).not.toHaveBeenCalled();
  await act(async () => mockUnlock());
  expect(mockError).toHaveBeenCalledTimes(2);
  expect(mockAck).toHaveBeenCalledTimes(1);
});

it('holds failures across a lock during polling and delivers each hash on unlock', async () => {
  mockPoll.mockImplementationOnce(async () => {
    mockLocked = true;
    return bothFailures;
  });
  await act(async () => {
    render(<TwapCancellationContainer />);
  });
  expect(mockError).not.toHaveBeenCalled();
  expect(mockAck).not.toHaveBeenCalled();

  mockPoll.mockResolvedValueOnce(bothFailures);
  await act(async () => mockUnlock());
  expect(mockError.mock.calls).toEqual([
    [expect.objectContaining({ toastId: 'twap-cancel:evm--1:0x01' })],
    [expect.objectContaining({ toastId: 'twap-cancel:evm--1:0x02' })],
  ]);
  expect(mockAck.mock.calls).toEqual([
    [{ orderId: 'a', txId: '0x01' }],
    [{ orderId: 'b', txId: '0x02' }],
  ]);
});

it('rescans on foreground and retries an acknowledgement without blocking another failure', async () => {
  const visibility = jest.spyOn(document, 'visibilityState', 'get');
  mockPoll.mockImplementationOnce(async () => {
    visibility.mockReturnValue('hidden');
    return bothFailures;
  });
  await act(async () => {
    render(<TwapCancellationContainer />);
  });
  expect(mockError).not.toHaveBeenCalled();
  expect(mockAck).not.toHaveBeenCalled();

  mockPoll.mockResolvedValueOnce(bothFailures).mockResolvedValueOnce({
    pending: false,
    failures: [failure],
  });
  mockAck.mockRejectedValueOnce(new Error('offline'));
  visibility.mockReturnValue('visible');
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(mockError).toHaveBeenCalledTimes(2);
  await jest.advanceTimersByTimeAsync(10_000);
  expect(mockError).toHaveBeenCalledTimes(2);
  expect(mockAck).toHaveBeenCalledTimes(3);
});

it('handles a broadcast during a scan, retries a dropped toast and stops when idle', async () => {
  const result = { pending: false, failures: [failure] };
  mockPoll
    .mockImplementationOnce(async () => {
      appEventBus.emit(EAppEventBusNames.TwapCancellationChanged, undefined);
      return { pending: false, failures: [] };
    })
    .mockResolvedValueOnce({ pending: true, failures: [] })
    .mockResolvedValue(result);
  mockError.mockReturnValueOnce(undefined);
  await act(async () => {
    render(<TwapCancellationContainer />);
  });
  expect(mockPoll).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(10_000);
  expect(mockError).toHaveBeenCalledTimes(1);
  expect(mockAck).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(30_000);
  expect(mockAck).toHaveBeenCalledTimes(1);
  expect(mockPoll).toHaveBeenCalledTimes(4);
});
