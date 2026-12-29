import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { isEarnSponsorCovering } from '@onekeyhq/kit-bg/src/services/utils/earnSponsorUtils';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IEarnSponsorInfo } from '@onekeyhq/shared/types/staking';

/**
 * Whether a form's fee row says "OneKey Sponsored" in place of the fee
 * (WAYS-05): the server sponsors every transaction the action signs, and the
 * confirmation page will not ask the user to pay either, by the filters its
 * fee row applies (external or watching account, custom RPC, Gas Account
 * turned off). Any doubt shows the fee.
 */
export function isEarnFeeShownAsSponsored({
  sponsor,
  needsApproval,
  isExternalAccount,
  isWatchingAccount,
  isCustomRpcEnabled,
  useGasAccountByDefault,
}: {
  sponsor: IEarnSponsorInfo | undefined;
  needsApproval: boolean;
  isExternalAccount: boolean;
  isWatchingAccount: boolean;
  // Unknown while the network's RPC setting is read: counts as enabled
  isCustomRpcEnabled: boolean | undefined;
  useGasAccountByDefault: boolean | undefined;
}): boolean {
  return Boolean(
    sponsor &&
    isEarnSponsorCovering(sponsor, needsApproval) &&
    !isExternalAccount &&
    !isWatchingAccount &&
    isCustomRpcEnabled === false &&
    !(sponsor.payer === 'gasAccount' && useGasAccountByDefault === false),
  );
}

export function useEarnFeeSponsored({
  accountId,
  networkId,
  sponsor,
  needsApproval,
}: {
  accountId: string;
  networkId: string;
  sponsor: IEarnSponsorInfo | undefined;
  needsApproval: boolean;
}): boolean {
  const [{ useGasAccountByDefault }] = useSettingsPersistAtom();
  const isSponsorOffered = Boolean(sponsor?.sponsored);
  // Read only when the estimate offers a sponsor
  const { result: customRpc } = usePromiseResult(async () => {
    if (!isSponsorOffered || !networkId) return undefined;
    const info =
      await backgroundApiProxy.serviceCustomRpc.getCustomRpcForNetwork(
        networkId,
      );
    return { networkId, isEnabled: Boolean(info?.rpc && info?.enabled) };
  }, [isSponsorOffered, networkId]);
  return isEarnFeeShownAsSponsored({
    sponsor,
    needsApproval,
    isExternalAccount: accountUtils.isExternalAccount({ accountId }),
    isWatchingAccount: accountUtils.isWatchingAccount({ accountId }),
    isCustomRpcEnabled:
      customRpc?.networkId === networkId ? customRpc.isEnabled : undefined,
    useGasAccountByDefault,
  });
}
