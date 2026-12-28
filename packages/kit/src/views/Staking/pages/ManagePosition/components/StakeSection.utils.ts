import BigNumber from 'bignumber.js';

import type { IBorrowApproveTarget } from '@onekeyhq/kit/src/views/Borrow/components/ManagePosition/types';
import {
  EVM_ADDRESS,
  EVM_WORD,
} from '@onekeyhq/shared/src/utils/earnSwapRecovery';
import type { IEarnRpcRead } from '@onekeyhq/shared/src/utils/earnSwapRecovery';
import { EApproveType } from '@onekeyhq/shared/types/staking';
import type { IToken } from '@onekeyhq/shared/types/token';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

export function getLastSignedTxid(
  data: ISendTxOnSuccessData[] | undefined,
): string | undefined {
  if (!Array.isArray(data)) {
    return undefined;
  }
  for (let i = data.length - 1; i >= 0; i -= 1) {
    const txid = data[i]?.signedTx?.txid || data[i]?.decodedTx?.txid;
    if (txid) {
      return txid;
    }
  }
  return undefined;
}

export function resolveStakeInitialAllowanceTarget({
  borrowSupplyApproveTarget,
  approveType,
  spenderAddress,
  token,
}: {
  borrowSupplyApproveTarget?: IBorrowApproveTarget;
  approveType?: EApproveType;
  spenderAddress?: string;
  token?: IToken;
}) {
  if (borrowSupplyApproveTarget?.token) {
    return {
      approveType: EApproveType.Legacy,
      spenderAddress: borrowSupplyApproveTarget.spenderAddress,
      token: borrowSupplyApproveTarget.token,
    };
  }

  return {
    approveType,
    spenderAddress,
    token,
  };
}

// Spark's balance check runs before maxDeposit. Until the swap settles, the
// vault limit must be checked for the destination owner in atomic asset units.
export async function canFundSparkVault({
  readRpc,
  vault,
  owner,
  amount,
  decimals,
}: {
  readRpc: IEarnRpcRead;
  vault?: string;
  owner?: string;
  amount: string;
  decimals?: number;
}) {
  if (
    !owner ||
    !vault ||
    !EVM_ADDRESS.test(owner) ||
    !EVM_ADDRESS.test(vault) ||
    decimals === undefined ||
    !Number.isInteger(decimals) ||
    decimals < 0 ||
    decimals > 255
  )
    return false;
  const raw = new BigNumber(amount).shiftedBy(decimals);
  if (!raw.isInteger() || !raw.gt(0)) return false;
  const { Interface } = await import('@ethersproject/abi');
  const contract = new Interface([
    'function maxDeposit(address) view returns (uint256)',
  ]);
  const result = await readRpc('eth_call', [
    { to: vault, data: contract.encodeFunctionData('maxDeposit', [owner]) },
    'latest',
  ]);
  return (
    typeof result === 'string' &&
    EVM_WORD.test(result) &&
    raw.lte(new BigNumber(result))
  );
}
