import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type { ISupportedSymbol } from '@onekeyhq/shared/types/earn';
import { ECheckAmountActionType } from '@onekeyhq/shared/types/staking';

import { warmRewardTokens } from '../../../Staking/components/UniversalStake/useEarnRewardTokens';
import {
  EManagePositionType,
  warmManagePageData,
} from '../../../Staking/pages/ManagePosition/hooks/useManagePage';
import { resolveStakeTokenAddress } from '../../../Staking/utils/utils';

import {
  buildEmptyAmountFirstFrameKey,
  buildSupplyEmptyFirstFrameKey,
  warmFirstFrame,
} from './earnFirstFrameCache';

// The params a deposit form reads its data with, as the deposit modal and
// the deposit page pass them
type IWarmFormParams = {
  accountId: string;
  indexedAccountId?: string;
  networkId: string;
  symbol: string;
  provider: string;
  vault?: string;
  type?: EManagePositionType;
  marketAddress?: string;
  reserveAddress?: string;
};

// The form's data, then its rows before an amount: a vault's or a staking
// protocol's, or a lending market's (My Supply; with loans, Health Factor
// and Use as Collateral), which its form also stands in place when it opens
// with an amount, until its own answer
export function warmEarnDepositFormData(params: IWarmFormParams) {
  const { networkId, symbol, provider: providerName, vault, type } = params;
  const { accountId, marketAddress, reserveAddress } = params;
  const canWarmAccountData = !(
    platformEnv.isDesktop && accountUtils.isExternalAccount({ accountId })
  );
  if (
    canWarmAccountData &&
    type === EManagePositionType.Supply &&
    accountId &&
    marketAddress &&
    reserveAddress !== undefined
  ) {
    warmFirstFrame(
      buildSupplyEmptyFirstFrameKey({
        accountId,
        networkId,
        provider: providerName,
        marketAddress,
        reserveAddress,
      }),
      () =>
        backgroundApiProxy.serviceStaking.getBorrowTransactionConfirmation({
          networkId,
          provider: providerName,
          marketAddress,
          reserveAddress,
          accountId,
          action: 'supply',
          amount: '0',
        }),
    ).catch(() => undefined);
  }
  // The tokens a vault's rewards come in, so its result holds a line for
  // each from the first frame
  if (
    (!type || type === EManagePositionType.Staking) &&
    !earnUtils.isPendleProvider({ providerName })
  ) {
    warmRewardTokens({ networkId, providerName, symbol, vault }).catch(
      () => undefined,
    );
  }
  void warmManagePageData({
    ...params,
    indexedAccountId: params.indexedAccountId,
    vault,
    symbol: symbol as ISupportedSymbol,
  }).then((data) => {
    const accountAddress = data?.earnAccount?.accountAddress;
    if (
      !accountAddress ||
      (type && type !== EManagePositionType.Staking) ||
      !earnUtils.supportsEmptyStakeConfirmation(providerName)
    ) {
      return;
    }
    const token = data.managePageData?.deposit?.data?.token?.info;
    const tokenSymbol = token?.symbol || symbol;
    // The form names the vault only to protocols that take one
    const rowsVault = earnUtils.shouldSendEarnProtocolVault({ providerName })
      ? vault
      : undefined;
    warmFirstFrame(
      buildEmptyAmountFirstFrameKey({
        networkId,
        providerName,
        symbol: tokenSymbol,
        vault: rowsVault,
      }),
      () =>
        backgroundApiProxy.serviceStaking.getTransactionConfirmation({
          networkId,
          provider: providerName,
          symbol: tokenSymbol,
          vault: rowsVault || '',
          accountAddress,
          action: ECheckAmountActionType.STAKING,
          amount: '0',
          // As the form asks: the token it stakes, nothing it receives
          inputTokenAddress: resolveStakeTokenAddress({
            address: token?.address,
            isNative: token?.isNative,
          }),
          outputTokenAddress: '',
        }),
    ).catch(() => undefined);
  });
}
