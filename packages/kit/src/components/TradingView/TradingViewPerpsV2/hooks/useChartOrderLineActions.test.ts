/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { Toast } from '@onekeyhq/components';
import type { IDialogInstance } from '@onekeyhq/components';
import type { showOrderChangeConfirmDialog } from '@onekeyhq/kit/src/views/Perp/components/OrderInfoPanel/OrderChangeConfirmModal';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IPerpsFrontendOrder } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { MESSAGE_TYPES } from '../constants/messageTypes';

import { useChartOrderLineActions } from './useChartOrderLineActions';

import type { IWebViewRef } from '../../../WebView/types';
import type {
  ITVLine,
  ITVOrderCancelPayload,
  ITVOrderPriceUpdatePayload,
} from '../types';

type IDialogOptions = Parameters<typeof showOrderChangeConfirmDialog>[0];

const mockShowDialog = jest.fn<IDialogInstance, [IDialogOptions]>();
const mockGetChartOrder = jest.fn<
  Promise<IPerpsFrontendOrder | undefined>,
  [{ oid: number; expectedAccountAddress?: string }]
>();
const mockAmendChartOrder = jest.fn<Promise<void>, [unknown]>();
const mockCancelChartOrder = jest.fn<Promise<void>, [unknown]>();
const mockEnsureTradingEnabled = jest.fn<Promise<void>, []>();
const mockGetSymbolMeta = jest.fn<Promise<unknown>, [unknown]>();
const mockSendMessage = jest.fn();
const mockLogError = jest.fn<void, [string]>();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Toast: { error: jest.fn() },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getSymbolMeta: (params: unknown) => mockGetSymbolMeta(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useHyperliquidActions: () => ({
    current: {
      getChartOrder: mockGetChartOrder,
      amendChartOrder: mockAmendChartOrder,
      cancelChartOrder: mockCancelChartOrder,
    },
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/config',
  () => ({ getPerpsOrderChangedMessage: () => 'order changed' }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Perp/components/OrderInfoPanel/OrderChangeConfirmModal',
  () => ({
    showOrderChangeConfirmDialog: (options: IDialogOptions) =>
      mockShowDialog(options),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Perp/hooks/useEnableTradingWithDepositFallback',
  () => ({ useEnsureTradingEnabled: () => mockEnsureTradingEnabled }),
);
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { error: { log: (message: string) => mockLogError(message) } },
  },
}));

const ACCOUNT = '0xabc';

const appOrder = {
  coin: 'BTC',
  oid: 42,
  side: 'A',
  limitPx: '95000',
  sz: '0.5',
  origSz: '0.5',
  orderType: 'Limit',
  tif: 'Gtc',
  isTrigger: false,
  isPositionTpsl: false,
  reduceOnly: false,
  triggerPx: '0',
  triggerCondition: 'N/A',
  timestamp: 0,
  children: [],
  cloid: null,
} as unknown as IPerpsFrontendOrder;

const appLine: ITVLine = {
  id: 'order:42',
  symbol: 'BTC',
  kind: 'order',
  price: '95000',
  editable: true,
  meta: { orderId: '42', coin: 'BTC', orderType: 'Limit' },
  version: 1,
};

// The chart page's message: only the line, order and price are its own.
const priceUpdate: ITVOrderPriceUpdatePayload = {
  requestId: 'tv-price-update:order:42:1',
  lineId: 'order:42',
  orderId: '42',
  symbol: 'ETH',
  price: '96000.4567',
  stage: 'move',
  source: 'tv_drag',
  timestamp: 1,
};
const cancelRequest: ITVOrderCancelPayload = {
  lineId: 'order:42',
  symbol: 'ETH',
  orderId: '42',
};

const restoreLineMessage = {
  type: MESSAGE_TYPES.PERPS_TV_ORDER_PRICE_UPDATE_REJECTED,
  payload: {
    requestId: priceUpdate.requestId,
    lineId: priceUpdate.lineId,
    symbol: priceUpdate.symbol,
    orderId: priceUpdate.orderId,
  },
};

let isDialogOpen = false;
let dialogRef: { current: IDialogInstance | null };
let generationRef: { current: number };

function renderActions({
  lines = [appLine],
  enabled = true,
}: { lines?: ITVLine[]; enabled?: boolean } = {}) {
  return renderHook(() =>
    useChartOrderLineActions({
      enabled,
      userAddress: ACCOUNT,
      webRef: {
        current: {
          sendMessageViaInjectedScript: mockSendMessage,
        } as unknown as IWebViewRef,
      },
      sentLinesRef: { current: new Map(lines.map((line) => [line.id, line])) },
      generationRef,
      dialogRef,
    }),
  );
}

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function lastDialog() {
  const options = mockShowDialog.mock.lastCall?.[0];
  expect(options).toBeDefined();
  return options as IDialogOptions;
}

async function confirm(isOpen = () => true) {
  await act(async () => {
    await lastDialog().onConfirm(isOpen);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  isDialogOpen = false;
  dialogRef = { current: null };
  generationRef = { current: 0 };
  mockShowDialog.mockImplementation(() => {
    isDialogOpen = true;
    return {
      isExist: () => isDialogOpen,
      close: jest.fn(),
    } as unknown as IDialogInstance;
  });
  mockGetChartOrder.mockResolvedValue(appOrder);
  mockGetSymbolMeta.mockResolvedValue({
    isSpot: false,
    universe: { szDecimals: 5 },
  });
  mockEnsureTradingEnabled.mockResolvedValue(undefined);
  mockAmendChartOrder.mockResolvedValue(undefined);
  mockCancelChartOrder.mockResolvedValue(undefined);
});

describe('order line drags', () => {
  it('asks first and amends the app order only after the confirm press', async () => {
    const { result } = renderActions();

    act(() => result.current.onOrderPriceUpdate(priceUpdate));
    await flush();

    expect(mockGetChartOrder).toHaveBeenCalledWith({
      oid: 42,
      expectedAccountAddress: ACCOUNT,
    });
    expect(lastDialog()).toMatchObject({
      order: appOrder,
      accountAddress: ACCOUNT,
      isSpot: false,
      quoteName: undefined,
      newPrice: '96000',
    });
    expect(mockEnsureTradingEnabled).not.toHaveBeenCalled();
    expect(mockAmendChartOrder).not.toHaveBeenCalled();

    await confirm();

    expect(mockEnsureTradingEnabled).toHaveBeenCalledTimes(1);
    // The approved order goes along, so a fill since then is not signed.
    expect(mockAmendChartOrder).toHaveBeenCalledWith({
      coin: 'BTC',
      oid: 42,
      newPrice: '96000',
      expectedAccountAddress: ACCOUNT,
      expectedOrder: appOrder,
    });
    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it('prices a spot order in its quote token', async () => {
    mockGetSymbolMeta.mockResolvedValue({
      isSpot: true,
      spotUniverse: { baseSzDecimals: 2, quoteName: 'HYPE' },
    });
    const { result } = renderActions();

    act(() => result.current.onOrderPriceUpdate(priceUpdate));
    await flush();

    expect(lastDialog()).toMatchObject({
      isSpot: true,
      quoteName: 'HYPE',
      szDecimals: 2,
    });
  });

  it('puts the line back and keeps the order when the dialog is dismissed', async () => {
    const { result } = renderActions();

    act(() => result.current.onOrderPriceUpdate(priceUpdate));
    await flush();
    act(() => lastDialog().onCancel());

    expect(mockAmendChartOrder).not.toHaveBeenCalled();
    expect(mockSendMessage).toHaveBeenCalledWith(restoreLineMessage);
  });

  it('does not amend when the dialog closes while trading is being enabled', async () => {
    const { result } = renderActions();

    act(() => result.current.onOrderPriceUpdate(priceUpdate));
    await flush();
    await confirm(() => false);

    expect(mockAmendChartOrder).not.toHaveBeenCalled();
    expect(mockSendMessage).toHaveBeenCalledWith(restoreLineMessage);
  });

  it('puts the line back when the amendment fails', async () => {
    mockAmendChartOrder.mockRejectedValueOnce(new Error('rejected'));
    const { result } = renderActions();

    act(() => result.current.onOrderPriceUpdate(priceUpdate));
    await flush();
    await confirm();

    expect(mockSendMessage).toHaveBeenCalledWith(restoreLineMessage);
  });

  it('puts the line back without asking when the price did not change', async () => {
    const { result } = renderActions();

    act(() =>
      result.current.onOrderPriceUpdate({ ...priceUpdate, price: '95000.04' }),
    );
    await flush();

    expect(mockShowDialog).not.toHaveBeenCalled();
    expect(mockSendMessage).toHaveBeenCalledWith(restoreLineMessage);
  });
});

describe('order line cancel presses', () => {
  it('asks first and cancels the app order only after the confirm press', async () => {
    const { result } = renderActions();

    act(() => result.current.onOrderCancel(cancelRequest));
    await flush();

    expect(lastDialog()).toMatchObject({
      order: appOrder,
      accountAddress: ACCOUNT,
      newPrice: undefined,
    });
    expect(mockCancelChartOrder).not.toHaveBeenCalled();

    await confirm();

    expect(mockCancelChartOrder).toHaveBeenCalledWith({
      oid: 42,
      coin: 'BTC',
      expectedAccountAddress: ACCOUNT,
    });
  });

  it('keeps the order when the dialog is dismissed', async () => {
    const { result } = renderActions();

    act(() => result.current.onOrderCancel(cancelRequest));
    await flush();
    act(() => lastDialog().onCancel());

    expect(mockEnsureTradingEnabled).not.toHaveBeenCalled();
    expect(mockCancelChartOrder).not.toHaveBeenCalled();
  });
});

describe('requests the app cannot match to its own order', () => {
  it.each([
    { name: 'a line the chart was not given', lines: [] },
    {
      name: 'a line of another order',
      lines: [{ ...appLine, meta: { ...appLine.meta, orderId: '7' } }],
    },
    { name: 'an order the account no longer has', order: undefined },
    {
      name: 'an order of another coin',
      order: { ...appOrder, coin: 'ETH' } as IPerpsFrontendOrder,
    },
  ])('ignores $name', async (testCase) => {
    if ('order' in testCase) {
      mockGetChartOrder.mockResolvedValue(testCase.order);
    }
    const { result } = renderActions({ lines: testCase.lines });

    act(() => result.current.onOrderPriceUpdate(priceUpdate));
    act(() => result.current.onOrderCancel(cancelRequest));
    await flush();

    expect(mockShowDialog).not.toHaveBeenCalled();
    expect(mockAmendChartOrder).not.toHaveBeenCalled();
    expect(mockCancelChartOrder).not.toHaveBeenCalled();
    expect(Toast.error).toHaveBeenCalledWith({ title: 'order changed' });
    expect(mockSendMessage).toHaveBeenCalledWith(restoreLineMessage);
  });

  it('does not drag an order whose line cannot be dragged', async () => {
    const { result } = renderActions({
      lines: [{ ...appLine, editable: false }],
    });

    act(() => result.current.onOrderPriceUpdate(priceUpdate));
    await flush();

    expect(mockShowDialog).not.toHaveBeenCalled();
    expect(mockSendMessage).toHaveBeenCalledWith(restoreLineMessage);
  });
});

describe('requests that fail before the dialog', () => {
  it.each([
    {
      name: 'the order lookup',
      message: 'The active trading account changed. Please try again.',
      fail: (message: string) =>
        mockGetChartOrder.mockRejectedValueOnce(new OneKeyLocalError(message)),
      step: 'findOrder',
      error:
        '{"className":"OneKeyLocalError","code":-99999,"name":"OneKeyLocalError"}',
    },
    {
      name: 'the symbol lookup',
      // An HTTP error carries the request and the response it came from.
      message: '503 Service Unavailable',
      fail: (message: string) =>
        mockGetSymbolMeta.mockRejectedValueOnce(
          Object.assign(new Error(message), {
            name: 'HttpRequestError',
            code: 503,
            request: { user: ACCOUNT },
            response: { body: appOrder },
          }),
        ),
      step: 'loadSymbolMeta',
      error: '{"code":503,"name":"HttpRequestError"}',
    },
    {
      name: 'the dialog',
      message: 'no dialog host',
      fail: (message: string) =>
        mockShowDialog.mockImplementationOnce(() => {
          throw new TypeError(message);
        }),
      step: 'showDialog',
      error: '{"name":"TypeError"}',
    },
  ])(
    'says it failed, puts the line back and logs the step and kind of error when $name fails',
    async ({ message, fail, step, error }) => {
      const consoleError = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      fail(message);
      const { result } = renderActions();

      act(() => result.current.onOrderPriceUpdate(priceUpdate));
      await flush();

      // The whole line: no account, order or chart message beside these.
      expect(mockLogError.mock.calls).toEqual([
        [
          `[TradingViewPerpsV2] chart order priceUpdate failed at ${step}: ${error}`,
        ],
      ]);
      expect(mockLogError.mock.calls[0][0]).not.toContain(message);
      expect(consoleError).not.toHaveBeenCalled();
      // A failure, not the "order changed" a missing order gets.
      expect((Toast.error as jest.Mock).mock.calls).toEqual([
        [{ title: ETranslations.global_an_error_occurred }],
      ]);
      expect(mockAmendChartOrder).not.toHaveBeenCalled();
      expect(mockSendMessage).toHaveBeenCalledWith(restoreLineMessage);
      consoleError.mockRestore();
    },
  );

  it('logs a failed lookup without a message once the account, symbol or chart changed', async () => {
    mockGetChartOrder.mockImplementation(async () => {
      generationRef.current += 1;
      throw new OneKeyLocalError('lookup failed');
    });
    const { result } = renderActions();

    act(() => result.current.onOrderPriceUpdate(priceUpdate));
    await flush();

    expect(mockLogError).toHaveBeenCalledWith(
      '[TradingViewPerpsV2] chart order priceUpdate failed at findOrder: {"className":"OneKeyLocalError","code":-99999,"name":"OneKeyLocalError"}',
    );
    expect(Toast.error).not.toHaveBeenCalled();
    expect(mockSendMessage).toHaveBeenCalledWith(restoreLineMessage);
  });

  it('names a cancel press in the log, without the error message', async () => {
    mockGetSymbolMeta.mockRejectedValueOnce(
      new Error('Asset id not found for coin: BTC'),
    );
    const { result } = renderActions();

    act(() => result.current.onOrderCancel(cancelRequest));
    await flush();

    expect(mockLogError.mock.calls).toEqual([
      [
        '[TradingViewPerpsV2] chart order cancel failed at loadSymbolMeta: {"name":"Error"}',
      ],
    ]);
    expect(mockCancelChartOrder).not.toHaveBeenCalled();
  });
});

describe('requests that fail after the confirm press', () => {
  it.each([
    {
      name: 'enabling trading',
      request: 'priceUpdate',
      fail: (error: Error) =>
        mockEnsureTradingEnabled.mockRejectedValueOnce(error),
      step: 'enableTrading',
    },
    {
      name: 'the amendment',
      request: 'priceUpdate',
      fail: (error: Error) => mockAmendChartOrder.mockRejectedValueOnce(error),
      step: 'amendOrder',
    },
    {
      name: 'the cancellation',
      request: 'cancel',
      fail: (error: Error) => mockCancelChartOrder.mockRejectedValueOnce(error),
      step: 'cancelOrder',
    },
  ] as const)(
    'logs the step and kind of error when $name fails',
    async ({ request, fail, step }) => {
      // The flows below show this text to the user; the log must not hold it.
      const message = 'The order changed. Please refresh and try again.';
      fail(new OneKeyLocalError(message));
      const { result } = renderActions();

      act(() =>
        request === 'cancel'
          ? result.current.onOrderCancel(cancelRequest)
          : result.current.onOrderPriceUpdate(priceUpdate),
      );
      await flush();
      await confirm();

      expect(mockLogError.mock.calls).toEqual([
        [
          `[TradingViewPerpsV2] chart order ${request} failed at ${step}: {"className":"OneKeyLocalError","code":-99999,"name":"OneKeyLocalError"}`,
        ],
      ]);
      expect(mockLogError.mock.calls[0][0]).not.toContain(message);
      // The enable-trading flow and the order actions show their own message.
      expect(Toast.error).not.toHaveBeenCalled();
      expect(mockSendMessage.mock.calls).toEqual(
        request === 'cancel' ? [] : [[restoreLineMessage]],
      );
    },
  );
});

describe('dialog slot and context', () => {
  it('keeps an open dialog instead of replacing it', async () => {
    const { result } = renderActions();

    act(() => result.current.onOrderCancel(cancelRequest));
    await flush();
    act(() => result.current.onOrderPriceUpdate(priceUpdate));
    await flush();

    expect(mockShowDialog).toHaveBeenCalledTimes(1);
    expect(lastDialog().newPrice).toBeUndefined();
    expect(mockSendMessage).toHaveBeenCalledWith(restoreLineMessage);
  });

  describe('before the dialog has mounted', () => {
    // A dialog reads as open only once it has mounted.
    beforeEach(() => {
      mockShowDialog.mockImplementation(
        () =>
          ({
            isExist: () => false,
            close: jest.fn(),
          }) as unknown as IDialogInstance,
      );
    });

    it('opens one dialog for two requests in the same tick', async () => {
      const { result } = renderActions();

      act(() => {
        result.current.onOrderCancel(cancelRequest);
        result.current.onOrderPriceUpdate(priceUpdate);
      });
      await flush();

      expect(mockShowDialog).toHaveBeenCalledTimes(1);
      expect(lastDialog().newPrice).toBeUndefined();
      expect(mockSendMessage.mock.calls).toEqual([[restoreLineMessage]]);
    });

    it.each(['dismissed', 'confirmed'] as const)(
      'takes the next request once the dialog is %s',
      async (answer) => {
        const { result } = renderActions();

        act(() => result.current.onOrderCancel(cancelRequest));
        await flush();
        if (answer === 'dismissed') {
          act(() => lastDialog().onCancel());
        } else {
          await confirm();
        }
        act(() => result.current.onOrderPriceUpdate(priceUpdate));
        await flush();

        expect(mockShowDialog).toHaveBeenCalledTimes(2);
        expect(lastDialog().newPrice).toBe('96000');
      },
    );

    it('takes the next request after a dialog that could not open', async () => {
      mockShowDialog.mockImplementationOnce(() => {
        throw new TypeError('no dialog host');
      });
      const { result } = renderActions();

      act(() => result.current.onOrderCancel(cancelRequest));
      await flush();
      act(() => result.current.onOrderPriceUpdate(priceUpdate));
      await flush();

      expect(mockShowDialog).toHaveBeenCalledTimes(2);
      expect(lastDialog().newPrice).toBe('96000');
    });

    describe('with a chart form in the slot that has not mounted either', () => {
      const closeForm = jest.fn();
      const form = {
        isExist: () => false,
        close: closeForm,
      } as unknown as IDialogInstance;

      // The form is asked for while the request's lookup is still running.
      async function finishLookupAfterTheFormWasAskedFor() {
        let finishLookup: (meta: unknown) => void = () => undefined;
        mockGetSymbolMeta.mockImplementation(
          () =>
            new Promise((resolve) => {
              finishLookup = resolve;
            }),
        );
        const { result } = renderActions();
        act(() => result.current.onOrderCancel(cancelRequest));
        await flush();
        dialogRef.current = form;
        finishLookup({ isSpot: false, universe: { szDecimals: 5 } });
        await flush();
      }

      it('closes the form and puts its confirmation in the slot', async () => {
        await finishLookupAfterTheFormWasAskedFor();

        expect(mockShowDialog).toHaveBeenCalledTimes(1);
        expect(closeForm).toHaveBeenCalledTimes(1);
        expect(dialogRef.current).toBe(mockShowDialog.mock.results[0]?.value);
        expect(dialogRef.current).not.toBe(form);
      });

      it('keeps the form when the confirmation cannot open', async () => {
        mockShowDialog.mockImplementationOnce(() => {
          throw new TypeError('no dialog host');
        });

        await finishLookupAfterTheFormWasAskedFor();

        expect(closeForm).not.toHaveBeenCalled();
        expect(dialogRef.current).toBe(form);
      });
    });
  });

  it('reports its confirmation as open from the request until the dialog is gone', async () => {
    // A dialog reads as open (isExist) only once it has mounted.
    let isMounted = false;
    mockShowDialog.mockImplementation(
      () => ({ isExist: () => isMounted }) as unknown as IDialogInstance,
    );
    let finishEnabling: () => void = () => undefined;
    mockEnsureTradingEnabled.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishEnabling = resolve;
        }),
    );
    const { result } = renderActions();
    expect(result.current.isConfirmationOpen()).toBe(false);

    act(() => result.current.onOrderCancel(cancelRequest));
    await flush();
    expect(result.current.isConfirmationOpen()).toBe(true);

    // The dialog stays open while the confirmed change still runs.
    isMounted = true;
    const confirmed = lastDialog().onConfirm(() => true);
    expect(result.current.isConfirmationOpen()).toBe(true);
    await act(async () => {
      finishEnabling();
      await confirmed;
    });
    expect(mockCancelChartOrder).toHaveBeenCalledTimes(1);
    expect(result.current.isConfirmationOpen()).toBe(true);

    isMounted = false;
    expect(result.current.isConfirmationOpen()).toBe(false);
  });

  it('does not report another dialog in the slot as its confirmation', () => {
    const { result } = renderActions();

    dialogRef.current = { isExist: () => true } as unknown as IDialogInstance;

    expect(result.current.isConfirmationOpen()).toBe(false);
  });

  it('drops a request when the account, symbol or chart changed meanwhile', async () => {
    mockGetChartOrder.mockImplementation(async () => {
      generationRef.current += 1;
      return appOrder;
    });
    const { result } = renderActions();

    act(() => result.current.onOrderPriceUpdate(priceUpdate));
    await flush();

    expect(mockShowDialog).not.toHaveBeenCalled();
    expect(mockSendMessage).toHaveBeenCalledWith(restoreLineMessage);
  });

  it('does not act once the context changed after the confirm press', async () => {
    const { result } = renderActions();

    act(() => result.current.onOrderCancel(cancelRequest));
    await flush();
    generationRef.current += 1;
    await confirm();

    expect(mockCancelChartOrder).not.toHaveBeenCalled();
  });

  it('puts the line back without asking while trading on the chart is off', async () => {
    const { result } = renderActions({ enabled: false });

    act(() => result.current.onOrderPriceUpdate(priceUpdate));
    act(() => result.current.onOrderCancel(cancelRequest));
    await flush();

    expect(mockGetChartOrder).not.toHaveBeenCalled();
    expect(mockShowDialog).not.toHaveBeenCalled();
    expect(mockSendMessage).toHaveBeenCalledTimes(1);
    expect(mockSendMessage).toHaveBeenCalledWith(restoreLineMessage);
  });
});
