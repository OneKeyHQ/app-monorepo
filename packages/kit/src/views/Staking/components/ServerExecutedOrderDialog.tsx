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

import { EarnDepositDoneReceipt } from '../../Earn/pages/EarnRouter/EarnDepositDone';

import type { IEarnOutcome } from './UniversalStake/EarnFormSummary';

type IOrderScope = { accountId: string; networkId: string; orderId: string };

export type IServerExecutedOrderDepositOptions = {
  amount: string;
  symbol: string;
  target?: string;
  targetLogoURI?: string;
  outcome?: IEarnOutcome;
  portfolioLabel: string;
  onPortfolio: () => void;
  onShown?: () => void;
};

function ServerExecutedOrderResult({
  scope,
  depositOptions,
  onOrder,
  onPortfolio,
  onDone,
}: {
  scope: IOrderScope;
  depositOptions?: IServerExecutedOrderDepositOptions;
  onOrder: (order: IEarnServerOrderDetail) => void;
  onPortfolio?: () => void;
  onDone: () => void;
}) {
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
      setOrder(receipt);
      onOrder(receipt);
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
          });
        updateOrder(final.order);
      }
    };

    // Losing the order read does not change the accepted order on the server.
    void trackOrder().catch(() => undefined);
    return () => {
      dismissed = true;
    };
  }, [onOrder, scope]);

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
      actionsLayout={depositOptions ? 'column' : undefined}
      confirmButtonTestID={depositOptions ? 'earn-deposit-done' : undefined}
      secondaryAction={
        depositOptions && onPortfolio
          ? {
              label: depositOptions.portfolioLabel,
              onPress: onPortfolio,
              testID: 'earn-deposit-done-portfolio',
            }
          : undefined
      }
      onConfirm={onDone}
    >
      {depositOptions ? (
        <EarnDepositDoneReceipt info={depositOptions} />
      ) : (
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
  depositOptions?: IServerExecutedOrderDepositOptions,
): Promise<IEarnServerOrderDetail | undefined> {
  depositOptions?.onShown?.();
  return new Promise((resolve) => {
    let latestOrder: IEarnServerOrderDetail | undefined;
    const dialog = Dialog.show({
      showExitButton: true,
      showFooter: false,
      onClose: () => resolve(latestOrder),
      renderContent: (
        <ServerExecutedOrderResult
          scope={scope}
          depositOptions={depositOptions}
          onOrder={(order) => {
            latestOrder = order;
          }}
          onPortfolio={
            depositOptions
              ? () => {
                  void dialog.close();
                  depositOptions.onPortfolio();
                }
              : undefined
          }
          onDone={() => {
            void dialog.close();
          }}
        />
      ),
    });
  });
}
