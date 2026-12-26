// The name of an opened page, for its bar: what it is about, from the route it was opened with. A token opened from search
// only has its address, so its name is looked up. No name to give: back stands alone.
import { useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ETabEarnRoutes } from '@onekeyhq/shared/src/routes/tabEarn';
import { ETabHomeRoutes } from '@onekeyhq/shared/src/routes/tabHome';
import { ETabReferFriendsRoutes } from '@onekeyhq/shared/src/routes/tabReferFriends';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../hooks/usePromiseResult';

// Pages about a task rather than a thing go by the name they already carry in the page.
const NAMES: Partial<Record<string, ETranslations>> = {
  [ETabHomeRoutes.TabHomeApprovalList]: ETranslations.global_approval_list,
  [ETabHomeRoutes.TabHomeDustSweep]: ETranslations.title_dust_sweep,
  [ETabHomeRoutes.TabHomeBulkSendAddressesInput]:
    ETranslations.wallet_bulk_send_title,
  [ETabHomeRoutes.TabHomeBulkSendAmountsInput]:
    ETranslations.wallet_bulk_send_title,
  [ETabHomeRoutes.TabHomeBulkSendProcess]: ETranslations.wallet_bulk_send_title,
  [ETabHomeRoutes.TabHomePrimeDashboard]: ETranslations.global_prime,
  [ETabHomeRoutes.TabHomePrimeSubscription]: ETranslations.global_prime,
  [ETabEarnRoutes.BorrowHome]: ETranslations.global_borrow,
  [ETabEarnRoutes.EarnPositions]: ETranslations.earn_positions,
  [ETabEarnRoutes.EarnTokens]: ETranslations.earn_tokens__title,
  [ETabEarnRoutes.EarnAllProtocols]: ETranslations.earn_protocols__title,
  [ETabEarnRoutes.EarnHoldings]: ETranslations.earns_on_your_holding__title,
  [ETabEarnRoutes.EarnLoans]: ETranslations.earn_loans__action,
  [ETabReferFriendsRoutes.TabYourReferred]:
    ETranslations.referral_referral_list,
  [ETabReferFriendsRoutes.TabHardwareSalesReward]:
    ETranslations.referral_referred_type_3,
  [ETabReferFriendsRoutes.TabEarnReward]:
    ETranslations.referral_referred_type_2,
  [ETabReferFriendsRoutes.TabPerpsReward]: ETranslations.perps_perps,
  [ETabReferFriendsRoutes.TabSwapReward]: ETranslations.global_swap,
  [ETabReferFriendsRoutes.TabRewardDistributionHistory]:
    ETranslations.referral_payout_history__title,
  [ETabReferFriendsRoutes.TabReferralLevel]:
    ETranslations.referral_referral_level,
};

const text = (value: unknown) =>
  typeof value === 'string' && value ? value : undefined;

export function useDetailTitle(route?: {
  key: string;
  name: string;
  params?: object;
}) {
  const intl = useIntl();
  const id = route ? NAMES[route.name] : undefined;
  const params = useMemo(
    () => (route?.params ?? {}) as Record<string, unknown>,
    [route?.params],
  );
  const asset = params.pendingMarketAsset as
    | { name?: string; symbol?: string }
    | undefined;
  const known =
    (id ? intl.formatMessage({ id }) : undefined) ??
    text(asset?.name) ??
    text(params.stockPreviewName) ??
    text(params.vaultName) ??
    text(params.title) ??
    text(asset?.symbol) ??
    text(params.stockPreviewSymbol) ??
    text(params.symbol) ??
    text(params.providerName) ??
    text(params.provider);
  const network = text(params.network);
  const address = text(params.tokenAddress) ?? '';
  const isMarket = Boolean(route?.name.startsWith('Market'));
  const { result } = usePromiseResult(
    async () => {
      if (known || !isMarket || !network) return undefined;
      // The route carries the network's short code.
      const found =
        await backgroundApiProxy.serviceMarketV2.fetchMarketTokenDetailByTokenAddress(
          address,
          networkUtils.getNetworkIdFromShortCode({ shortCode: network }) ||
            network,
        );
      return found?.data?.token?.name;
    },
    [address, isMarket, known, network],
    { checkIsFocused: false },
  );
  // A token page's route is rewritten once it is settled which token it is, dropping the name it came with. The one already
  // shown stays until the lookup answers.
  const name = known ?? result;
  const key = route?.key;
  const [shown, setShown] = useState<{ key?: string; name: string }>();
  if (name && (shown?.key !== key || shown?.name !== name)) {
    setShown({ key, name });
  }
  return name ?? (shown?.key === key ? shown?.name : undefined);
}
