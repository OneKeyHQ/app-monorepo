import { useEffect, useState } from 'react';

import { useIntl } from 'react-intl';

import { Button, Dialog, useClipboard } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import PreSwapConfirmResult from '@onekeyhq/kit/src/views/Swap/components/PreSwapConfirmResult';
import { truncateMiddle } from '@onekeyhq/kit/src/views/Swap/utils/utils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IEarnServerOrderDetail } from '@onekeyhq/shared/types/staking';
import {
  ESwapStepStatus,
  ESwapStepType,
} from '@onekeyhq/shared/types/swap/types';

type IOrderScope = { accountId: string; networkId: string; orderId: string };

type IDialogOptions = {
  hideOrderId?: boolean;
  /** The deposit window owns the receipt and can refresh a dismissed broadcast. */
  depositScope?: { provider: string; vault?: string };
};

function ServerExecutedOrderResult({
  scope,
  hideOrderId,
  depositScope,
  onOrder,
  onDone,
}: {
  scope: IOrderScope;
  onOrder: (order: IEarnServerOrderDetail) => void;
  onDone: () => void;
} & IDialogOptions) {
  const intl = useIntl();
  const { copyText } = useClipboard();
  const [order, setOrder] = useState<IEarnServerOrderDetail>();

  useEffect(() => {
    let dismissed = false;
    let broadcastTxId: string | undefined;
    const updateOrder = (next?: IEarnServerOrderDetail) => {
      if (
        dismissed ||
        next?.orderId !== scope.orderId ||
        next.networkId !== scope.networkId
      )
        return;
      // A later status response can omit a hash already seen for this order.
      broadcastTxId = next.txId || broadcastTxId;
      const receipt = { ...next, txId: broadcastTxId };
      onOrder(receipt);
      if (depositScope && receipt.status === 'success') {
        onDone();
        return;
      }
      setOrder(receipt);
    };
    const trackOrder = async () => {
      const timeoutMs = 5 * 60 * 1000;
      const deadline = Date.now() + timeoutMs;
      const first =
        await backgroundApiProxy.serviceStaking.waitForServerExecutedOrder({
          ...scope,
          returnOnBroadcast: true,
          timeoutMs,
        });
      updateOrder(first.order);
      const remainingMs = deadline - Date.now();
      if (first.status === 'submitted' && !dismissed && remainingMs > 0) {
        const final =
          await backgroundApiProxy.serviceStaking.waitForServerExecutedOrder({
            ...scope,
            timeoutMs: remainingMs,
            refreshScope: depositScope,
          });
        updateOrder(final.order);
      }
    };

    // Losing the order read does not change the accepted order on the server.
    void trackOrder().catch(() => undefined);
    return () => {
      dismissed = true;
    };
  }, [depositScope, onDone, onOrder, scope]);

  let status = ESwapStepStatus.PENDING;
  if (order?.status === 'success') {
    status = ESwapStepStatus.SUCCESS;
  } else if (order?.status === 'failed') {
    status = ESwapStepStatus.FAILED;
  }

  return (
    <PreSwapConfirmResult
      lastStep={{
        type: ESwapStepType.SEND_TX,
        status,
        txHash: order?.txId,
        errorMessage: order?.errorMessage,
      }}
      fromToken={{
        networkId: scope.networkId,
        contractAddress: '',
        symbol: '',
        decimals: 0,
      }}
      pendingTitle={
        order?.txId
          ? undefined
          : intl.formatMessage({ id: ETranslations.global_processing })
      }
      showPendingHistoryHint={Boolean(order?.txId)}
      allowRetry={false}
      onConfirm={onDone}
    >
      {hideOrderId ? null : (
        <Button
          testID="earn-server-order-id"
          size="small"
          variant="tertiary"
          iconAfter="Copy3Outline"
          onPress={() => copyText(scope.orderId)}
        >
          {`${intl.formatMessage({ id: ETranslations.Limit_order_history_order_id })} · ${truncateMiddle(scope.orderId, 8, 6)}`}
        </Button>
      )}
    </PreSwapConfirmResult>
  );
}

export function showServerExecutedOrderDialog(
  scope: IOrderScope,
  { hideOrderId, depositScope }: IDialogOptions = {},
): Promise<IEarnServerOrderDetail | undefined> {
  return new Promise((resolve) => {
    let latestOrder: IEarnServerOrderDetail | undefined;
    let closing = false;
    const dialog = Dialog.show({
      showExitButton: true,
      showFooter: false,
      onClose: () => {
        closing = true;
        resolve(latestOrder);
      },
      renderContent: (
        <ServerExecutedOrderResult
          scope={scope}
          hideOrderId={hideOrderId}
          depositScope={depositScope}
          onOrder={(order) => {
            if (!closing) latestOrder = order;
          }}
          onDone={() => {
            if (closing) return;
            closing = true;
            void dialog.close();
          }}
        />
      ),
    });
  });
}
