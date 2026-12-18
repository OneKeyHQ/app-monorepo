import { useCallback } from 'react';

import { preloadModalNavigator } from '@onekeyhq/kit/src/routes/LazyRootNavigators';
import {
  useActiveAccount,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';

import { preloadManagePosition } from '../../../Staking/router';
import { earnPortfolioAccountScope } from '../../utils/portfolioAccountScope';

import {
  buildOffersFirstFrameKey,
  catalogFrameKey,
  keepFirstFrame,
} from './earnFirstFrameCache';
import { getOfferNetworkId } from './useEarnNetworkAssets';
import { warmEarnDepositFormData } from './warmEarnDepositFormData';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

// The deposit page's code and the app's modal navigator it opens in (loaded
// with the first modal otherwise, about 0.3 s on a page's first open). A
// failure is left to the open, which loads them again
function preloadDepositPage() {
  preloadModalNavigator().catch(() => undefined);
  preloadManagePosition().catch(() => undefined);
}

type IWarmTarget = {
  symbol: string;
  // The network the modal opens on: with allNetworks, the opening offer's
  networkId: string;
  offers: IEarnDesktopHoldOffer[];
  /** The offer the modal opens on, when not the best rate */
  offerKey?: string;
  /** The offers are the token's on every network (a home holding) */
  allNetworks?: boolean;
};

type IWarmFormTarget = {
  symbol: string;
  networkId: string;
  // The protocol's own name ("morpho"), as the form sends it
  providerName: string;
  vault?: string;
};

// The accounts the deposit page reads with (ManagePosition's own pick)
function useDepositPageAccounts() {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  return {
    scope: earnPortfolioAccountScope({
      account: activeAccount.account,
      indexedAccountId: activeAccount.indexedAccount?.id,
    }),
    accountId: activeAccount.account?.id,
    othersWalletAccountId: selectedAccount.othersWalletAccountId,
    indexedAccountId:
      selectedAccount.indexedAccountId || activeAccount.indexedAccount?.id,
  };
}

/**
 * Gets the deposit page ready for one protocol before it opens, as from a
 * details page's Deposit button: the page's code, the form's data and its
 * rows before an amount
 */
export function useWarmDepositForm() {
  const { othersWalletAccountId, indexedAccountId } = useDepositPageAccounts();
  return useCallback(
    (target: IWarmFormTarget) => {
      preloadDepositPage();
      warmEarnDepositFormData({
        accountId: othersWalletAccountId || '',
        indexedAccountId,
        networkId: target.networkId,
        symbol: target.symbol,
        provider: target.providerName,
        vault: target.vault,
      });
    },
    [indexedAccountId, othersWalletAccountId],
  );
}

/**
 * Gets the deposit modal ready for a token on a network before it opens:
 * the page's code, the token's offers as the home counted them, and for the
 * offer it opens on, the form's data and its rows before an amount. So its
 * first frame is the whole form. `withData` false keeps to what needs no
 * request
 */
export function useWarmOffersDeposit() {
  const { scope, accountId, othersWalletAccountId, indexedAccountId } =
    useDepositPageAccounts();

  return useCallback(
    (
      { symbol, networkId, offers, offerKey, allNetworks }: IWarmTarget,
      { withData = true }: { withData?: boolean } = {},
    ) => {
      preloadDepositPage();
      if (offers[0]?.catalogOffer) {
        if (offerKey)
          keepFirstFrame(catalogFrameKey(scope, symbol, offerKey), offers);
        return;
      }
      // The network's own offers under its key, so a read for that network
      // alone never lists another network's
      const networkOffers = allNetworks
        ? offers.filter((item) => getOfferNetworkId(item) === networkId)
        : offers;
      keepFirstFrame(
        buildOffersFirstFrameKey({ accountId, networkId, symbol }),
        networkOffers.length ? networkOffers : undefined,
      );
      if (allNetworks) {
        keepFirstFrame(
          buildOffersFirstFrameKey({
            accountId,
            networkId,
            symbol,
            allNetworks,
          }),
          offers.length ? offers : undefined,
        );
      }
      const offer =
        offers.find((item) => item.key === offerKey) ?? offers.at(0);
      // A lending market's form reads its account first; it loads on open
      if (
        !withData ||
        !offer ||
        offer.catalogOffer ||
        offer.kind === 'lending'
      ) {
        return;
      }
      const providerName = offer.item.provider.name;
      const vault = earnUtils.shouldSendEarnProtocolVault({ providerName })
        ? offer.item.provider.vault
        : undefined;
      warmEarnDepositFormData({
        accountId: othersWalletAccountId || '',
        indexedAccountId,
        networkId,
        symbol,
        provider: providerName,
        vault,
      });
    },
    [scope, accountId, indexedAccountId, othersWalletAccountId],
  );
}
