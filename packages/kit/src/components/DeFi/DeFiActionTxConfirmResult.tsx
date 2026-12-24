import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import { Dialog } from '@onekeyhq/components';
import { getLastSignedTxid } from '@onekeyhq/kit/src/views/Staking/pages/ManagePosition/components/StakeSection.utils';
import PreSwapConfirmResult from '@onekeyhq/kit/src/views/Swap/components/PreSwapConfirmResult';
import type { IPreSwapConfirmSecondaryAction } from '@onekeyhq/kit/src/views/Swap/components/PreSwapConfirmResult';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import type { ISwapStep, ISwapToken } from '@onekeyhq/shared/types/swap/types';
import {
  ESwapStepStatus,
  ESwapStepType,
} from '@onekeyhq/shared/types/swap/types';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import { waitForTxFinalStatus } from '../../utils/waitForTxFinalStatus';

export { getLastSignedTxid };

export type IDeFiActionTxConfirmDialogResult =
  | EOnChainHistoryTxStatus
  | undefined;

export interface IDeFiActionTxConfirmResultContentProps {
  accountId?: string;
  networkId?: string;
  expectedAccountAddress?: string;
  txid?: string;
  onDone: (result: IDeFiActionTxConfirmDialogResult) => void;
  onStatusChange?: (result: IDeFiActionTxConfirmDialogResult) => void;
  secondaryAction?: IPreSwapConfirmSecondaryAction;
  actionsLayout?: 'row' | 'column';
  confirmButtonTestID?: string;
  children?: ReactNode;
}

// A shared "confirming → result" sheet shown after a DeFi action tx is
// broadcast. When a trackable txid is available, it polls the tx receipt
// (waitForTxFinalStatus) and drives the swap Review Order result component
// (PreSwapConfirmResult) — the same dynamic pending / success / failed
// animation the swap review sheet uses. When no single on-chain txid is
// available (e.g., an already-submitted protocol order receipt), it renders the
// settled submitted state using the same shared result layout.
export function DeFiActionTxConfirmResultContent({
  accountId,
  networkId,
  expectedAccountAddress,
  txid,
  onDone,
  onStatusChange,
  secondaryAction,
  actionsLayout,
  confirmButtonTestID,
  children,
}: IDeFiActionTxConfirmResultContentProps) {
  const intl = useIntl();
  const canTrackOnChainStatus = Boolean(accountId && networkId && txid);
  const [stepStatus, setStepStatus] = useState<ESwapStepStatus>(
    canTrackOnChainStatus ? ESwapStepStatus.PENDING : ESwapStepStatus.SUCCESS,
  );
  const [finalStatus, setFinalStatus] =
    useState<IDeFiActionTxConfirmDialogResult>();

  useEffect(() => {
    if (!accountId || !networkId || !txid) {
      setStepStatus(ESwapStepStatus.SUCCESS);
      return undefined;
    }
    setStepStatus(ESwapStepStatus.PENDING);
    const controller = new AbortController();
    void (async () => {
      const result = await waitForTxFinalStatus({
        accountId,
        networkId,
        expectedAccountAddress,
        txid,
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        return;
      }
      if (result === EOnChainHistoryTxStatus.Success) {
        setFinalStatus(result);
        onStatusChange?.(result);
        setStepStatus(ESwapStepStatus.SUCCESS);
      } else if (result === EOnChainHistoryTxStatus.Failed) {
        setFinalStatus(result);
        onStatusChange?.(result);
        setStepStatus(ESwapStepStatus.FAILED);
      }
      // Poll exhausted (undefined): keep it PENDING. PreSwapConfirmResult's
      // pending state already reads as "submitted — check history", which is the
      // truth for a broadcast-but-not-yet-final tx.
    })();
    return () => controller.abort();
  }, [accountId, networkId, expectedAccountAddress, onStatusChange, txid]);

  // PreSwapConfirmResult is fully prop-driven; it reads only status / txHash off
  // the step and networkId off fromToken (to build the explorer link). The
  // remaining ISwapStep / ISwapToken fields are required by the types but never
  // displayed, so they carry placeholder values.
  const lastStep = useMemo<ISwapStep>(
    () => ({
      type: ESwapStepType.SEND_TX,
      status: canTrackOnChainStatus ? stepStatus : ESwapStepStatus.SUCCESS,
      txHash: txid,
    }),
    [canTrackOnChainStatus, stepStatus, txid],
  );
  const fromToken = useMemo<ISwapToken | undefined>(
    () =>
      networkId
        ? {
            networkId,
            contractAddress: '',
            symbol: '',
            decimals: 0,
          }
        : undefined,
    [networkId],
  );

  return (
    <PreSwapConfirmResult
      lastStep={lastStep}
      fromToken={fromToken}
      onConfirm={() => onDone(finalStatus)}
      confirmButtonTestID={confirmButtonTestID}
      secondaryAction={secondaryAction}
      actionsLayout={actionsLayout}
      successTitle={
        canTrackOnChainStatus
          ? undefined
          : intl.formatMessage({
              id: ETranslations.feedback_transaction_submitted,
            })
      }
      showSuccessHistoryHint={canTrackOnChainStatus}
      allowRetry={false}
    >
      {children}
    </PreSwapConfirmResult>
  );
}

// Show the confirming sheet for the last broadcast tx in `data`. By default the
// promise resolves as soon as the final status lands, while the dialog stays
// open. With `resolveOnClose: true` it instead resolves only when the user
// dismisses the dialog (Done / close), so a chained next step can never push a
// signature sheet under a still-open dialog. Resolves immediately when there's
// no account or no txid, so callers can `await` it unconditionally before
// running their refresh.
export function showDeFiActionTxConfirmDialog({
  accountId,
  networkId,
  expectedAccountAddress,
  data,
  txid: explicitTxid,
  allowWithoutTxid = false,
  resolveOnClose,
  secondaryAction,
  actionsLayout,
  confirmButtonTestID,
  children,
  onDone,
}: {
  accountId?: string;
  networkId?: string;
  expectedAccountAddress?: string;
  data?: ISendTxOnSuccessData[];
  txid?: string;
  allowWithoutTxid?: boolean;
  resolveOnClose?: boolean;
  secondaryAction?: IPreSwapConfirmSecondaryAction;
  actionsLayout?: 'row' | 'column';
  confirmButtonTestID?: string;
  children?: ReactNode;
  onDone?: () => void;
}): Promise<IDeFiActionTxConfirmDialogResult> {
  const txid = explicitTxid ?? getLastSignedTxid(data);
  if (!allowWithoutTxid && (!accountId || !networkId || !txid)) {
    return Promise.resolve(undefined);
  }
  return new Promise<IDeFiActionTxConfirmDialogResult>((resolve) => {
    let settled = false;
    let latestResult: IDeFiActionTxConfirmDialogResult;
    const finish = (result?: IDeFiActionTxConfirmDialogResult) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };
    const dialog = Dialog.show({
      showExitButton: true,
      showFooter: false,
      onClose: () => finish(latestResult),
      renderContent: (
        <DeFiActionTxConfirmResultContent
          accountId={accountId}
          networkId={networkId}
          expectedAccountAddress={expectedAccountAddress}
          txid={txid}
          confirmButtonTestID={confirmButtonTestID}
          actionsLayout={actionsLayout}
          secondaryAction={
            secondaryAction
              ? {
                  ...secondaryAction,
                  onPress: () => {
                    finish(latestResult);
                    void dialog.close();
                    secondaryAction.onPress();
                  },
                }
              : undefined
          }
          onStatusChange={(result) => {
            latestResult = result;
            if (!resolveOnClose) {
              finish(result);
            }
          }}
          onDone={(result) => {
            finish(result);
            void dialog.close();
            onDone?.();
          }}
        >
          {children}
        </DeFiActionTxConfirmResultContent>
      ),
    });
  });
}
