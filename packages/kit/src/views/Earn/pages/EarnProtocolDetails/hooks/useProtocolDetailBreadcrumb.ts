import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { normalizeToEarnProvider } from '@onekeyhq/shared/types/earn/earnProvider.constants';
import type {
  IEarnTokenInfo,
  IStakeProtocolListItem,
} from '@onekeyhq/shared/types/staking';

import { EarnNavigation } from '../../../earnUtils';

interface IUseProtocolDetailBreadcrumbParams {
  accountId?: string;
  indexedAccountId?: string;
  networkId: string;
  symbol: string;
  provider: string;
  vault?: string;
  // The route's name for the vault, when the page was opened with one
  vaultName?: string;
  tokenInfo?: IEarnTokenInfo;
}

/**
 * The token's offer this page shows: the same provider and vault on the same
 * network. A share link writes the provider in lower case, so names compare
 * without case, as vault addresses do.
 */
export function findProtocolListItem(
  list: IStakeProtocolListItem[] | undefined,
  {
    networkId,
    provider,
    vault,
  }: { networkId: string; provider: string; vault?: string },
): IStakeProtocolListItem | undefined {
  const providerKey = provider.toLowerCase();
  const vaultKey = vault?.toLowerCase();
  return list?.find(
    (item) =>
      item.provider.name.toLowerCase() === providerKey &&
      (!item.network?.networkId || item.network.networkId === networkId) &&
      (!vaultKey || (item.provider.vault ?? '').toLowerCase() === vaultKey),
  );
}

export function useProtocolDetailBreadcrumb({
  accountId,
  indexedAccountId,
  networkId,
  symbol,
  provider,
  vault,
  vaultName,
  tokenInfo,
}: IUseProtocolDetailBreadcrumbParams) {
  const intl = useIntl();
  const appNavigation = useAppNavigation();

  // The token's offers, to tell whether it has more than one and which is
  // this page's. The list does not need an account, so it is read at once
  // and again when the account's ids arrive (VAULT-11)
  const { result: protocolList } = usePromiseResult(async () => {
    if (!symbol || !networkId) {
      return [];
    }

    try {
      const data = await backgroundApiProxy.serviceStaking.getProtocolList({
        symbol,
        accountId: accountId || undefined,
        indexedAccountId: indexedAccountId || undefined,
        networkId,
        includeWithdrawOnly: true,
      });
      return data || [];
    } catch (_error) {
      return [];
    }
  }, [symbol, accountId, indexedAccountId, networkId]);

  const hasMultipleProtocols = (protocolList?.length ?? 0) > 1;
  const protocolListItem = useMemo(
    () => findProtocolListItem(protocolList, { networkId, provider, vault }),
    [protocolList, networkId, provider, vault],
  );
  const tokenLogoURI = tokenInfo?.token?.logoURI;

  const breadcrumbProps = useMemo(() => {
    const items: Array<{ label: string; onClick?: () => void }> = [
      {
        label: intl.formatMessage({ id: ETranslations.global_earn }),
        onClick: () => {
          void EarnNavigation.popToEarnHome(appNavigation);
        },
      },
    ];

    // A token with one offer has nothing to choose from: two levels (D,
    // Bitway's "DeFi › U")
    if (hasMultipleProtocols) {
      const rawCategory = protocolListItem?.provider.category?.trim();
      let defaultCategory: 'simpleEarn' | 'fixedRate' | undefined;
      if (rawCategory === 'simpleEarn' || rawCategory === 'fixedRate') {
        defaultCategory = rawCategory;
      } else {
        defaultCategory = getEarnProtocol(provider).getDefaultEarnCategory();
      }
      items.push({
        label: symbol,
        onClick: () => {
          // On web the desktop home lists every offer for the token, the
          // lending markets with them, under its row (demo 10-27)
          if (!platformEnv.isNative) {
            void EarnNavigation.popToEarnHome(appNavigation, {
              openSymbol: symbol,
            });
            return;
          }
          // The offers page draws its own placeholder for a missing logo
          EarnNavigation.pushToEarnProtocols(appNavigation, {
            symbol,
            logoURI: tokenLogoURI
              ? encodeURIComponent(tokenLogoURI)
              : undefined,
            defaultCategory,
          });
        },
      });
      items.push({
        label:
          vaultName ||
          protocolListItem?.provider.vaultName ||
          normalizeToEarnProvider(provider) ||
          provider,
      });
    } else {
      items.push({ label: symbol });
    }

    return { items };
  }, [
    intl,
    symbol,
    provider,
    vaultName,
    appNavigation,
    hasMultipleProtocols,
    protocolListItem,
    tokenLogoURI,
  ]);

  return {
    breadcrumbProps,
    hasMultipleProtocols,
    protocolList,
    protocolListItem,
  };
}
