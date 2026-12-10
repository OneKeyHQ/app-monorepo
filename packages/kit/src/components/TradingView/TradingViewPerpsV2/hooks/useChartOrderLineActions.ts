import { useCallback } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import type { IDialogInstance } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { getPerpsOrderChangedMessage } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/config';
import { showOrderChangeConfirmDialog } from '@onekeyhq/kit/src/views/Perp/components/OrderInfoPanel/OrderChangeConfirmModal';
import { useEnsureTradingEnabled } from '@onekeyhq/kit/src/views/Perp/hooks/useEnableTradingWithDepositFallback';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { getPerpsOrderAmendKind } from '@onekeyhq/shared/src/utils/perpsTpSlUtils';
import { formatHlPrice } from '@onekeyhq/shared/src/utils/perpsUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

import { MESSAGE_TYPES } from '../constants/messageTypes';

import type { IWebViewRef } from '../../../WebView/types';
import type {
  ITVLine,
  ITVOrderCancelPayload,
  ITVOrderPriceUpdatePayload,
} from '../types';

type IChartOrderRequest =
  | { type: 'cancel'; payload: ITVOrderCancelPayload }
  | { type: 'priceUpdate'; payload: ITVOrderPriceUpdatePayload };

/**
 * Order line drags and cancel presses arrive as chart page messages. Each one
 * runs only after the user approves it in an app dialog that shows the
 * order from the app's own data; the message only names the line.
 */
export function useChartOrderLineActions({
  enabled,
  userAddress,
  webRef,
  sentLinesRef,
  generationRef,
  dialogRef,
}: {
  enabled: boolean;
  userAddress: string | undefined | null;
  webRef: React.RefObject<IWebViewRef | null>;
  sentLinesRef: React.RefObject<Map<string, ITVLine>>;
  // Changes when the account, symbol or chart instance changes.
  generationRef: React.RefObject<number>;
  // The chart's one order dialog slot.
  dialogRef: React.RefObject<IDialogInstance | null>;
}) {
  const intl = useIntl();
  const actions = useHyperliquidActions();
  const ensureTradingEnabled = useEnsureTradingEnabled();

  const handleRequest = useCallback(
    async (request: IChartOrderRequest) => {
      const { payload } = request;
      // A dragged line stays where it was dropped until the app answers.
      const restoreLine = () => {
        if (request.type !== 'priceUpdate') return;
        webRef.current?.sendMessageViaInjectedScript({
          type: MESSAGE_TYPES.PERPS_TV_ORDER_PRICE_UPDATE_REJECTED,
          payload: {
            requestId: request.payload.requestId,
            lineId: request.payload.lineId,
            symbol: request.payload.symbol,
            orderId: request.payload.orderId,
          },
        });
      };
      const accountAddress = userAddress;
      const generation = generationRef.current;
      const isCurrent = () => generation === generationRef.current;
      const rejectChangedOrder = () => {
        Toast.error({ title: getPerpsOrderChangedMessage() });
        restoreLine();
      };
      if (!enabled || !accountAddress) {
        restoreLine();
        return;
      }
      // The step a thrown error is logged under.
      let step = 'findOrder';
      try {
        const line = sentLinesRef.current.get(payload.lineId);
        const orderId = line?.meta?.orderId;
        if (
          !line ||
          !orderId ||
          orderId !== payload.orderId ||
          (request.type === 'priceUpdate' && !line.editable)
        ) {
          rejectChangedOrder();
          return;
        }
        const oid = Number(orderId);
        const order = await actions.current
          .getChartOrder({ oid, expectedAccountAddress: accountAddress })
          .catch(() => undefined);
        step = 'loadSymbolMeta';
        const symbolMeta = order
          ? await backgroundApiProxy.serviceHyperliquid.getSymbolMeta({
              coin: order.coin,
            })
          : undefined;
        if (!isCurrent()) {
          restoreLine();
          return;
        }
        if (!order || order.coin !== line.meta?.coin || !symbolMeta) {
          rejectChangedOrder();
          return;
        }
        step = 'showDialog';
        const isSpot = Boolean(symbolMeta.isSpot);
        const szDecimals =
          (isSpot
            ? symbolMeta.spotUniverse?.baseSzDecimals
            : symbolMeta.universe?.szDecimals) ?? 0;

        let newPrice: string | undefined;
        if (request.type === 'priceUpdate') {
          const amendKind = getPerpsOrderAmendKind(order);
          if (!amendKind) {
            rejectChangedOrder();
            return;
          }
          newPrice = formatHlPrice(
            request.payload.price,
            szDecimals,
            isSpot ? 'spot' : 'perp',
          );
          const currentPrice =
            amendKind.kind === 'trigger' ? order.triggerPx : order.limitPx;
          if (!newPrice || new BigNumber(newPrice).eq(currentPrice)) {
            restoreLine();
            return;
          }
        }

        // One request at a time: a dialog the user is about to confirm must
        // not be replaced under the pointer.
        if (dialogRef.current?.isExist()) {
          restoreLine();
          return;
        }
        const amendPrice = newPrice;
        dialogRef.current = showOrderChangeConfirmDialog({
          intl,
          order,
          accountAddress,
          szDecimals,
          isSpot,
          quoteName: isSpot ? symbolMeta.spotUniverse?.quoteName : undefined,
          newPrice: amendPrice,
          onCancel: restoreLine,
          onConfirm: async (isOpen) => {
            try {
              await ensureTradingEnabled();
              if (!isOpen() || !isCurrent()) {
                restoreLine();
                return;
              }
              if (amendPrice === undefined) {
                await actions.current.cancelChartOrder({
                  oid,
                  coin: order.coin,
                  expectedAccountAddress: accountAddress,
                });
              } else {
                await actions.current.amendChartOrder({
                  coin: order.coin,
                  oid,
                  newPrice: amendPrice,
                  expectedAccountAddress: accountAddress,
                  expectedOrder: order,
                });
              }
            } catch {
              // The enable-trading flow and the order actions own the
              // user-facing messages.
              restoreLine();
            }
          },
        });
      } catch (error) {
        // Only these fields of the error: an HTTP error also carries its
        // request and response.
        const { name, className, message, code } = toPlainErrorObject(error);
        defaultLogger.app.error.log(
          `[TradingViewPerpsV2] chart order ${
            request.type
          } failed at ${step}: ${stringUtils.stableStringify({
            name,
            className,
            message: message ?? String(error),
            code,
          })}`,
        );
        restoreLine();
      }
    },
    [
      actions,
      dialogRef,
      enabled,
      ensureTradingEnabled,
      generationRef,
      intl,
      sentLinesRef,
      userAddress,
      webRef,
    ],
  );

  const onOrderCancel = useCallback(
    (payload: ITVOrderCancelPayload) => {
      void handleRequest({ type: 'cancel', payload });
    },
    [handleRequest],
  );

  const onOrderPriceUpdate = useCallback(
    (payload: ITVOrderPriceUpdatePayload) => {
      void handleRequest({ type: 'priceUpdate', payload });
    },
    [handleRequest],
  );

  return { onOrderCancel, onOrderPriceUpdate };
}
