import { useRef } from 'react';

import BigNumber from 'bignumber.js';

import {
  useDecodedTxsAtom,
  useGasAccountUiStateAtom,
  useNativeTokenInfoAtom,
  usePayWithTokenInfoAtom,
  useSendSelectedFeeInfoAtom,
  useSignatureConfirmActions,
  useUnsignedTxsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import type { ITransferPayload } from '@onekeyhq/kit-bg/src/vaults/types';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import chainValueUtils from '@onekeyhq/shared/src/utils/chainValueUtils';
import {
  calculateNativeAmountInActions,
  calculateTokenAmountInActions,
  isSendNativeTokenAction,
} from '@onekeyhq/shared/src/utils/txActionUtils';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { getMaxSweepAmount } from '../utils/maxSweep';

function usePreCheckTokenBalance({
  accountId,
  networkId,
  transferPayload,
}: {
  accountId: string;
  networkId: string;
  transferPayload?: ITransferPayload;
}) {
  const [nativeTokenInfo] = useNativeTokenInfoAtom();
  const [sendSelectedFeeInfo] = useSendSelectedFeeInfoAtom();
  const [{ decodedTxs, isBuildingDecodedTxs }] = useDecodedTxsAtom();
  const [payWithTokenInfo] = usePayWithTokenInfoAtom();
  const [unsignedTxs] = useUnsignedTxsAtom();
  const checkIdRef = useRef(0);
  const [gasAccountUiState] = useGasAccountUiStateAtom();
  const {
    updateNativeTokenTransferAmount,
    updateNativeTokenTransferAmountToUpdate,
    updateSendTxStatus,
    updateTokenTransferAmount,
  } = useSignatureConfirmActions().current;
  usePromiseResult(async () => {
    checkIdRef.current += 1;
    const checkId = checkIdRef.current;
    if (isBuildingDecodedTxs) {
      return;
    }

    const [vaultSettings, network] = await Promise.all([
      backgroundApiProxy.serviceNetwork.getVaultSettings({
        networkId,
      }),
      backgroundApiProxy.serviceNetwork.getNetwork({
        networkId,
      }),
    ]);

    // Built with the selected fee, as it is again right before signing.
    let maxSweepAmount: string | undefined;
    if (
      unsignedTxs.length === 1 &&
      unsignedTxs[0].transfersInfo?.[0]?.maxSendUtxoKeys
    ) {
      try {
        maxSweepAmount = getMaxSweepAmount({
          unsignedTx: await backgroundApiProxy.serviceSend.updateUnsignedTx({
            accountId,
            networkId,
            unsignedTx: unsignedTxs[0],
            feeInfo: sendSelectedFeeInfo?.feeInfos?.[0]?.feeInfo,
          }),
          decimals: network.decimals,
        });
      } catch {
        // The build before signing fails the same way and says why.
        defaultLogger.app.error.log(
          `Max sweep amount rebuild failed (${networkId})`,
        );
      }
      if (checkIdRef.current !== checkId) {
        return;
      }
    }

    let nativeTokenTransferBN = new BigNumber(0);
    let payWithTokenTransferBN = new BigNumber(0);

    decodedTxs.forEach((decodedTx) => {
      if (vaultSettings.payWithTokenEnabled) {
        payWithTokenTransferBN = payWithTokenTransferBN.plus(
          calculateTokenAmountInActions({
            actions: decodedTx.actions,
            tokenAddress: payWithTokenInfo.address,
          }).tokenAmount ?? 0,
        );
      }

      nativeTokenTransferBN = nativeTokenTransferBN.plus(
        decodedTx.nativeAmount ??
          calculateNativeAmountInActions(decodedTx.actions).nativeAmount ??
          0,
      );
    });

    if (
      !vaultSettings?.ignoreUpdateNativeAmount &&
      !nativeTokenInfo.isLoading
    ) {
      let isSendNativeTokenOnly = false;
      const principalTxs = decodedTxs.filter((tx) => !tx.isFeeOnly);

      if (
        principalTxs.length === 1 &&
        principalTxs[0].actions.length === 1 &&
        isSendNativeTokenAction(principalTxs[0].actions[0])
      ) {
        updateSendTxStatus({
          isSendNativeTokenOnly: true,
        });
        isSendNativeTokenOnly = true;
      }

      if (
        isSendNativeTokenOnly &&
        !vaultSettings?.maxSendCanNotSentFullAmount
      ) {
        nativeTokenTransferBN = new BigNumber(
          transferPayload?.amountToSend ?? nativeTokenTransferBN,
        );
      }

      const nativeTokenBalanceBN = new BigNumber(nativeTokenInfo.balance);
      // Gas account sponsors the network fee, so for max-send the user
      // can afford to transfer the full native balance — the fee
      // (reflected in `sendSelectedFeeInfo.totalNative`) will be paid by
      // the sponsor, not deducted from the user's wallet. Mirror the
      // `selectedPayer === 'gasAccount'` gate used at broadcast time
      // (ServiceSend attaches `quoteId` under the same condition), so
      // fee=0 here iff the submit would actually be sponsored.
      const isGasAccountSponsored =
        gasAccountUiState.selectedPayer === 'gasAccount' &&
        !!gasAccountUiState.gasAccountQuote?.quoteId;
      const feeBN = isGasAccountSponsored
        ? new BigNumber(0)
        : new BigNumber(sendSelectedFeeInfo?.totalNative ?? 0);

      if (maxSweepAmount && isSendNativeTokenOnly) {
        updateNativeTokenTransferAmountToUpdate({
          isMaxSend: true,
          amountToUpdate: maxSweepAmount,
        });
      } else if (
        transferPayload?.isMaxSend &&
        !transferPayload.isPrivateSend &&
        isSendNativeTokenOnly &&
        !vaultSettings?.maxSendCanNotSentFullAmount &&
        nativeTokenTransferBN.plus(feeBN).gte(nativeTokenBalanceBN)
      ) {
        const transferAmountBN = BigNumber.min(
          nativeTokenBalanceBN,
          nativeTokenTransferBN,
        );

        // Fee totals can resolve to fractional base units (e.g. Cosmos
        // gasPrice × gasLimit), so floor the preview to the network decimals
        // to match the amount the vault actually broadcasts.
        const amountToUpdate = new BigNumber(
          chainValueUtils.floorNativeTokenAmount({
            amount: transferAmountBN.minus(
              feeBN.times(network?.feeMeta.maxSendFeeUpRatio ?? 1),
            ),
            network,
          }),
        );

        if (amountToUpdate.gt(0)) {
          const adjustedAmount = vaultSettings?.shouldFixMaxSendAmount
            ? chainValueUtils.fixNativeTokenMaxSendAmount({
                amount: amountToUpdate,
                network,
              })
            : amountToUpdate;

          const flooredAmount = new BigNumber(adjustedAmount).decimalPlaces(
            network.decimals,
            BigNumber.ROUND_FLOOR,
          );

          if (flooredAmount.gt(0)) {
            updateNativeTokenTransferAmountToUpdate({
              isMaxSend: true,
              amountToUpdate: flooredAmount.toFixed(),
            });
          } else {
            updateNativeTokenTransferAmountToUpdate({
              isMaxSend: false,
              amountToUpdate: nativeTokenTransferBN.toFixed(),
            });
          }
        } else {
          updateNativeTokenTransferAmountToUpdate({
            isMaxSend: false,
            amountToUpdate: nativeTokenTransferBN.toFixed(),
          });
        }
      } else {
        updateNativeTokenTransferAmountToUpdate({
          isMaxSend: false,
          amountToUpdate: nativeTokenTransferBN.toFixed(),
        });
      }
    }

    updateNativeTokenTransferAmount(nativeTokenTransferBN.toFixed());
    updateTokenTransferAmount(payWithTokenTransferBN.toFixed());
  }, [
    accountId,
    decodedTxs,
    gasAccountUiState.gasAccountQuote?.quoteId,
    gasAccountUiState.selectedPayer,
    isBuildingDecodedTxs,
    nativeTokenInfo.balance,
    nativeTokenInfo.isLoading,
    networkId,
    payWithTokenInfo.address,
    sendSelectedFeeInfo?.feeInfos,
    sendSelectedFeeInfo?.totalNative,
    unsignedTxs,
    transferPayload?.amountToSend,
    transferPayload?.isMaxSend,
    transferPayload?.isPrivateSend,
    updateNativeTokenTransferAmount,
    updateNativeTokenTransferAmountToUpdate,
    updateSendTxStatus,
    updateTokenTransferAmount,
  ]);
}

export { usePreCheckTokenBalance };
