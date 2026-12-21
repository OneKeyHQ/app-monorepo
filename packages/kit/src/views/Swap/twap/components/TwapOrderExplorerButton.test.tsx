/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from '@testing-library/react';
import axios, { AxiosError } from 'axios';

import { Toast } from '@onekeyhq/components';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import { TwapOrderExplorerButton } from './TwapOrderExplorerButton';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));
jest.mock('@onekeyhq/components', () => ({
  Toast: { error: jest.fn() },
  IconButton: ({ title, onPress }: { title: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {title}
    </button>
  ),
}));

describe('TWAP order explorer', () => {
  const cowEvent = {
    eventId: '1'.repeat(75),
    chainId: 1,
    hash: `0x${'b'.repeat(64)}`,
    txHash: `0x${'a'.repeat(64)}`,
  };
  const cowResponse = (items: (typeof cowEvent)[]) => ({
    data: { data: { programmaticOrders: { items } } },
  });
  const explorerButton = () =>
    screen.getByRole('button', {
      name: ETranslations.global_view_in_blockchain_explorer,
    });

  const order = {
    networkId: 'evm--1',
    createTxId: cowEvent.txHash,
    cowTwapHash: cowEvent.hash,
  };
  function button(value = order, isFocused = true, isEnded = false) {
    return (
      <TwapOrderExplorerButton
        order={value}
        isFocused={isFocused}
        isEnded={isEnded}
      />
    );
  }

  async function renderExplorerOrder(chainId = 1) {
    const view = render(button({ ...order, networkId: `evm--${chainId}` }));
    await act(async () => {});
    return view;
  }

  async function advance(ms: number) {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });
  }

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it.each([
    [8453, 'base'],
    [42_161, 'arb1'],
  ] as const)(
    'opens the TWAP on the correct CoW network for %i',
    async (chainId, prefix) => {
      const lookup = jest
        .spyOn(axios, 'post')
        .mockResolvedValueOnce(cowResponse([{ ...cowEvent, chainId }]));
      await renderExplorerOrder(chainId);
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(openUrlExternal).not.toHaveBeenCalled();
      fireEvent.click(explorerButton());
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(openUrlExternal).toHaveBeenCalledWith(
        `https://explorer.cow.fi/${prefix}/twap/${cowEvent.eventId}`,
      );
    },
  );

  it.each([{ createTxId: 123 }, { cowTwapHash: [cowEvent.hash] }])(
    'keeps invalid remote hashes out of the CoW lookup (%j)',
    async (invalid) => {
      const lookup = jest
        .spyOn(axios, 'post')
        .mockResolvedValue(cowResponse([]));
      const invalidOrder = { ...order };
      Object.assign(invalidOrder, invalid);
      render(button(invalidOrder));
      expect(screen.queryByRole('button')).toBeNull();
      expect(lookup).not.toHaveBeenCalled();
    },
  );

  it.each<[string, (typeof cowEvent)[]]>([
    ['ambiguous', [cowEvent, cowEvent]],
    ['wrong chain', [{ ...cowEvent, chainId: 8453 }]],
    ['wrong schedule', [{ ...cowEvent, hash: cowEvent.txHash }]],
    ['wrong transaction', [{ ...cowEvent, txHash: cowEvent.hash }]],
    ['invalid event ID', [{ ...cowEvent, eventId: '../orders/invalid' }]],
  ])('omits the link when the CoW result is %s', async (_reason, items) => {
    const lookup = jest
      .spyOn(axios, 'post')
      .mockResolvedValue(cowResponse(items));
    await renderExplorerOrder();
    await advance(120_000);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole('button', {
        name: ETranslations.global_view_in_blockchain_explorer,
      }),
    ).toBeNull();
    expect(openUrlExternal).not.toHaveBeenCalled();
    expect(Toast.error).not.toHaveBeenCalled();
  });

  it('silently retries a failed lookup on reopening the same order', async () => {
    const lookup = jest
      .spyOn(axios, 'post')
      .mockRejectedValueOnce(new OneKeyLocalError('offline'))
      .mockResolvedValueOnce(cowResponse([cowEvent]));
    const first = await renderExplorerOrder();
    expect(
      screen.queryByRole('button', {
        name: ETranslations.global_view_in_blockchain_explorer,
      }),
    ).toBeNull();
    expect(Toast.error).not.toHaveBeenCalled();
    first.unmount();
    await renderExplorerOrder();
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(openUrlExternal).not.toHaveBeenCalled();
    fireEvent.click(explorerButton());
    expect(openUrlExternal).toHaveBeenCalledWith(
      `https://explorer.cow.fi/twap/${cowEvent.eventId}`,
    );
  });

  it('cancels a pending lookup when leaving the order and never opens on its own', async () => {
    const lookup = Promise.withResolvers<ReturnType<typeof cowResponse>>();
    const request = jest
      .spyOn(axios, 'post')
      .mockReturnValueOnce(lookup.promise);
    const view = await renderExplorerOrder();
    expect(
      screen.queryByRole('button', {
        name: ETranslations.global_view_in_blockchain_explorer,
      }),
    ).toBeNull();
    view.unmount();
    expect(request.mock.calls[0][2]?.signal?.aborted).toBe(true);
    await act(async () => {
      lookup.resolve(cowResponse([cowEvent]));
    });
    expect(openUrlExternal).not.toHaveBeenCalled();
    expect(Toast.error).not.toHaveBeenCalled();
  });

  it('matches mixed-case hashes without changing the query or the destination', async () => {
    const lookup = jest.spyOn(axios, 'post').mockResolvedValue(
      cowResponse([
        {
          ...cowEvent,
          hash: `0x${'bB'.repeat(32)}`,
          txHash: `0x${'Aa'.repeat(32)}`,
        },
      ]),
    );
    await renderExplorerOrder();
    fireEvent.click(explorerButton());
    expect(openUrlExternal).toHaveBeenCalledWith(
      `https://explorer.cow.fi/twap/${cowEvent.eventId}`,
    );
    await advance(120_000);
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('recovers in place after an empty index and a timeout, then stops', async () => {
    const lookup = jest
      .spyOn(axios, 'post')
      .mockResolvedValueOnce(cowResponse([]))
      .mockRejectedValueOnce(new AxiosError('timeout', 'ECONNABORTED'))
      .mockResolvedValue(cowResponse([cowEvent]));
    await renderExplorerOrder();
    expect(screen.queryByRole('button')).toBeNull();
    await advance(29_999);
    expect(lookup).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(lookup).toHaveBeenCalledTimes(2);
    await advance(59_999);
    expect(lookup).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(explorerButton()).toBeTruthy();
    await advance(120_000);
    expect(lookup).toHaveBeenCalledTimes(3);
    expect(openUrlExternal).not.toHaveBeenCalled();
  });

  it.each([
    [400, 1],
    [429, 2],
    [503, 2],
  ])('only retries transient HTTP errors (%i)', async (status, requests) => {
    const lookup = jest
      .spyOn(axios, 'post')
      .mockRejectedValueOnce({ isAxiosError: true, response: { status } })
      .mockResolvedValue(cowResponse([cowEvent]));
    await renderExplorerOrder();
    await advance(30_000);
    expect(lookup).toHaveBeenCalledTimes(requests);
  });

  it('recovers after the app interceptor wraps an Axios network failure', async () => {
    const lookup = jest
      .spyOn(axios, 'post')
      .mockRejectedValueOnce({
        className: EOneKeyErrorClassNames.AxiosNetworkError,
      })
      .mockResolvedValue(cowResponse([cowEvent]));
    await renderExplorerOrder();
    await advance(30_000);
    expect(explorerButton()).toBeTruthy();
    await advance(120_000);
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it.each([
    { errors: [{ message: 'partial result' }], items: [cowEvent] },
    { errors: { message: 'invalid' }, items: [cowEvent] },
    { errors: { message: 'invalid' }, items: [] },
  ])(
    'ignores GraphQL errors without retrying (case %#)',
    async ({ errors, items }) => {
      const { data } = cowResponse(items);
      const lookup = jest.spyOn(axios, 'post').mockResolvedValue({
        data: { ...data, errors },
      });
      await renderExplorerOrder();
      await advance(120_000);
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('button')).toBeNull();
    },
  );

  it('keeps the initial lookup when the order ends in flight, but never retries it', async () => {
    const pending = Promise.withResolvers<ReturnType<typeof cowResponse>>();
    const lookup = jest.spyOn(axios, 'post').mockReturnValue(pending.promise);
    const view = await renderExplorerOrder();
    view.rerender(button(order, true, true));
    await act(async () => pending.resolve(cowResponse([cowEvent])));
    expect(explorerButton()).toBeTruthy();
    await advance(120_000);
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('caps retries even when the index stays empty', async () => {
    const lookup = jest.spyOn(axios, 'post').mockResolvedValue(cowResponse([]));
    await renderExplorerOrder();
    await advance(30_000);
    await advance(60_000);
    await advance(300_000);
    expect(lookup).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each(['blur', 'end', 'unmount'])(
    'stops pending retries on %s',
    async (reason) => {
      const lookup = jest
        .spyOn(axios, 'post')
        .mockResolvedValue(cowResponse([]));
      const view = await renderExplorerOrder();
      if (reason === 'unmount') view.unmount();
      else view.rerender(button(order, reason !== 'blur', reason === 'end'));
      await advance(120_000);
      expect(lookup).toHaveBeenCalledTimes(1);
    },
  );

  it('counts sent requests across blur but preserves a pending retry deadline', async () => {
    const pending = Promise.withResolvers<ReturnType<typeof cowResponse>>();
    const lookup = jest
      .spyOn(axios, 'post')
      .mockResolvedValueOnce(cowResponse([]))
      .mockReturnValue(pending.promise);
    const view = await renderExplorerOrder();
    const refocus = () => {
      view.rerender(button(order, false));
      view.rerender(button());
    };
    await advance(10_000);
    refocus();
    await advance(20_000);
    expect(lookup).toHaveBeenCalledTimes(2);
    refocus();
    expect(lookup.mock.calls[1][2]?.signal?.aborted).toBe(true);
    await advance(59_999);
    expect(lookup).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(lookup).toHaveBeenCalledTimes(3);
    refocus();
    await advance(120_000);
    expect(lookup).toHaveBeenCalledTimes(3);
    await act(async () => pending.resolve(cowResponse([cowEvent])));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('limits interrupted initial requests and resets for a new order', async () => {
    const pending = Promise.withResolvers<ReturnType<typeof cowResponse>>();
    const lookup = jest.spyOn(axios, 'post').mockReturnValue(pending.promise);
    const view = await renderExplorerOrder();
    for (let i = 0; i < 4; i += 1) {
      view.rerender(button(order, false));
      view.rerender(button());
      await advance(60_000);
    }
    expect(lookup).toHaveBeenCalledTimes(3);
    view.rerender(button({ ...order, createTxId: cowEvent.hash }));
    expect(lookup).toHaveBeenCalledTimes(4);
  });

  it('does not overlap lookups or let an old response replace a new transaction', async () => {
    const slow = Promise.withResolvers<ReturnType<typeof cowResponse>>();
    const updated = {
      ...cowEvent,
      eventId: '2'.repeat(75),
      txHash: cowEvent.hash,
    };
    const lookup = jest
      .spyOn(axios, 'post')
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue(cowResponse([updated]));
    const view = await renderExplorerOrder();
    await advance(120_000);
    expect(lookup).toHaveBeenCalledTimes(1);
    view.rerender(button({ ...order, createTxId: updated.txHash }));
    expect(lookup.mock.calls[0][2]?.signal?.aborted).toBe(true);
    await act(async () => slow.resolve(cowResponse([cowEvent])));
    fireEvent.click(explorerButton());
    expect(openUrlExternal).toHaveBeenCalledWith(
      `https://explorer.cow.fi/twap/${updated.eventId}`,
    );
  });
});
