import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';
import {
  swrCacheUtils,
  swrKeys,
} from '@onekeyhq/shared/src/utils/swrCacheUtils';
import type {
  IEarnManagePageResponse,
  IProtocolInfo,
  IStakeEarnDetail,
  IStakeProtocolListItem,
} from '@onekeyhq/shared/types/staking';

import { resolveManagePageWithdrawApprove } from './useManagePage.utils';

// How long the form waits for a logo before it lands without one
const INPUT_TOKEN_LOGO_WAIT_MS = 2000;

/**
 * The token a withdrawal takes in (a vault's share), as the Earn server names
 * it, can come without its logo: the share of Unitas's gold vault came with an
 * empty one, and the redeem box drew the placeholder coin (QA 095). The token
 * service has it, as for every other token the form draws
 */
async function withInputTokenLogo(
  withdrawApprove: IProtocolInfo['withdrawApprove'],
  networkId: string,
): Promise<IProtocolInfo['withdrawApprove']> {
  const inputToken = withdrawApprove?.inputToken;
  if (!withdrawApprove?.tokenAddress || !inputToken || inputToken.logoURI) {
    return withdrawApprove;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const token = await Promise.race([
    backgroundApiProxy.serviceToken
      .getToken({
        accountId: '',
        networkId,
        tokenIdOnNetwork: withdrawApprove.tokenAddress,
        tokenInfoOnly: true,
      })
      .catch(() => undefined),
    new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), INPUT_TOKEN_LOGO_WAIT_MS);
    }),
  ]);
  clearTimeout(timer);
  return token?.logoURI
    ? {
        ...withdrawApprove,
        inputToken: { ...inputToken, logoURI: token.logoURI },
      }
    : withdrawApprove;
}

export async function resolveProviderWithdrawApproval({
  provider,
  networkId,
  symbol,
  vault,
  locale,
  currencyId,
  managePageData,
  protocolList,
}: {
  provider: string;
  networkId: string;
  symbol: string;
  vault?: string;
  locale: string;
  currencyId: string;
  managePageData: IEarnManagePageResponse;
  protocolList: IStakeProtocolListItem[];
}): Promise<{
  withdrawApprove: IProtocolInfo['withdrawApprove'];
  withdrawApprovalUnavailable: boolean;
}> {
  if (getEarnProtocol(provider).getWithdrawApprovalSource() !== 'detail') {
    return {
      withdrawApprove: await withInputTokenLogo(
        managePageData.withdrawApprove,
        networkId,
      ),
      withdrawApprovalUnavailable: false,
    };
  }

  const resolvedVault =
    vault ||
    protocolList.find(
      (item) =>
        item.provider.name.toLowerCase() === provider.toLowerCase() &&
        item.network.networkId === networkId,
    )?.provider.vault;
  const detailParams = { networkId, symbol, provider, vault: resolvedVault };
  const detailCacheKey = swrKeys.earnProtocolDetail({
    ...detailParams,
    locale,
    currencyId,
  });
  const detailCacheEntry =
    swrCacheUtils.getWithTimestamp<IStakeEarnDetail>(detailCacheKey);
  try {
    const withdrawApprove = await resolveManagePageWithdrawApprove({
      managePageData,
      vault: resolvedVault,
      detailCacheEntry,
      loadDetail: async () => {
        const detail =
          await backgroundApiProxy.serviceStaking.getProtocolDetailsV2(
            detailParams,
          );
        swrCacheUtils.set(detailCacheKey, detail);
        return detail;
      },
    });
    return {
      withdrawApprove: await withInputTokenLogo(withdrawApprove, networkId),
      withdrawApprovalUnavailable: false,
    };
  } catch {
    return { withdrawApprove: undefined, withdrawApprovalUnavailable: true };
  }
}
