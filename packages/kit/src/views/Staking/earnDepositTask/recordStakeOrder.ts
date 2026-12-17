import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IStakingInfo } from '@onekeyhq/shared/types/staking';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

export const getEarnOrderTrackingInfo = (stakingInfo?: IStakingInfo) => ({
  stakingLabel: stakingInfo?.label,
  stakingProtocol: stakingInfo?.protocol,
  stakingTags: stakingInfo?.tags,
});

export const recordStakeOrder = async ({
  data,
  stakeInfo,
  networkId,
  remoteSync,
  preserveExistingTx,
}: {
  data: ISendTxOnSuccessData[];
  stakeInfo?: IStakingInfo;
  networkId: string;
  remoteSync?: 'once';
  preserveExistingTx?: true;
}) => {
  const orderTx = Array.isArray(data) ? data[data.length - 1] : undefined;
  const txid =
    orderTx?.signedTx?.txid?.trim() || orderTx?.decodedTx?.txid?.trim();
  if (orderTx && txid && stakeInfo?.orderId) {
    return backgroundApiProxy.serviceStaking.addEarnOrder(
      {
        orderId: stakeInfo.orderId,
        networkId,
        txId: txid,
        status: orderTx.decodedTx.status,
        ...getEarnOrderTrackingInfo(stakeInfo),
      },
      remoteSync
        ? {
            remoteSync,
            ...(preserveExistingTx ? { preserveExistingTx } : undefined),
          }
        : undefined,
    );
  }
};
