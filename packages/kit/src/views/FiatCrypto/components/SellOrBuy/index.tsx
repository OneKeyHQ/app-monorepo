import type { ReactElement } from 'react';
import { memo, useCallback, useMemo } from 'react';

import BigNumber from 'bignumber.js';

import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import {
  blockIfKeylessSunset,
  getKeylessDestinationWalletId,
} from '@onekeyhq/kit/src/utils/botWalletAccountUtils';
import { TokenList } from '@onekeyhq/kit/src/views/FiatCrypto/components/TokenList';
import { useGetTokensListWithNetworks } from '@onekeyhq/kit/src/views/FiatCrypto/hooks';
import {
  getFiatCryptoWidget,
  tryOpenHeadlessBuy,
} from '@onekeyhq/kit/src/views/FiatCrypto/utils/openFiatCryptoOrHeadless';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { openFiatCryptoUrl } from '@onekeyhq/shared/src/utils/openUrlUtils';
import { EHeadlessBuyEntry } from '@onekeyhq/shared/types/fiatCrypto';
import type {
  IFiatCryptoToken,
  IFiatCryptoType,
} from '@onekeyhq/shared/types/fiatCrypto';

import { useTokenDataContext } from '../TokenDataContainer';
import { TokenListMetaContainer } from '../TokenListMeta';

type ISellOrBuyContentProps = {
  type: IFiatCryptoType;
  networkId: string;
  accountId?: string;
  // First row of the token list (see TokenList.listHeader).
  listHeader?: ReactElement;
};

export const SellOrBuyContent = memo(
  ({ type, networkId, accountId, listHeader }: ISellOrBuyContentProps) => {
    const {
      result: { tokens, networksMap, mergeDeriveAssetsNetworkIds, fetchedAt },
      isLoading,
    } = useGetTokensListWithNetworks({
      networkId,
      accountId,
      type,
    });
    const { getTokenFiatValue } = useTokenDataContext();
    const { account } = useAccountData({ networkId, accountId });

    const fiatValueTokens = useMemo(() => {
      if (!networkUtils.isAllNetwork({ networkId })) {
        return tokens;
      }
      let result: IFiatCryptoToken[];
      if (type === 'sell') {
        result = tokens.map((token) => {
          const tokenFiat = getTokenFiatValue({
            networkId: token.networkId,
            tokenAddress: token.address.toLowerCase(),
          });
          return {
            ...token,
            fiatValue: tokenFiat?.fiatValue,
            balanceParsed: tokenFiat?.balanceParsed,
          };
        });
        result = result.filter(
          (o) => o.balanceParsed && Number(o.balanceParsed) !== 0,
        );
      } else {
        result = tokens;
      }
      if (account && accountUtils.isOthersAccount({ accountId: account.id })) {
        result = result.filter((o) =>
          accountUtils.isAccountCompatibleWithNetwork({
            account,
            networkId: o.networkId,
          }),
        );
      }
      if (type === 'sell') {
        return result.toSorted((a, b) => {
          const num1 = a.fiatValue ?? '0';
          const num2 = b.fiatValue ?? '0';
          return BigNumber(num1).comparedTo(num2) * -1;
        });
      }
      return result;
    }, [tokens, getTokenFiatValue, networkId, type, account]);

    const onPress = useCallback(
      async ({
        token,
        realAccountId,
      }: {
        token: IFiatCryptoToken;
        realAccountId?: string;
      }) => {
        const walletId = getKeylessDestinationWalletId({ accountId });
        if (type === 'buy') {
          if (
            await blockIfKeylessSunset({ walletId, accountId: realAccountId })
          )
            return;
          defaultLogger.wallet.walletActions.buyStarted({
            tokenAddress: token.address,
            tokenSymbol: token.symbol,
            networkID: token.networkId,
          });
        }
        if (
          type === 'buy' &&
          (await tryOpenHeadlessBuy({
            networkId: token.networkId,
            tokenAddress: token.address,
            accountId: realAccountId,
            walletId,
            token,
            // The rows may be the persisted snapshot or a list left open: the
            // gate re-checks the region flag once this is no longer recent.
            tokenFetchedAt: fetchedAt,
            entryFrom: EHeadlessBuyEntry.BuyTokenList,
          }))
        ) {
          return;
        }
        const widget = await getFiatCryptoWidget({
          walletId,
          networkId: token.networkId,
          tokenAddress: token.address,
          accountId: realAccountId,
          type,
        });
        if (widget?.url) openFiatCryptoUrl(widget.url);
      },
      [type, fetchedAt, accountId],
    );

    return (
      <TokenListMetaContainer
        networksMap={networksMap}
        mergeDeriveAssetsNetworkIds={mergeDeriveAssetsNetworkIds}
        account={account}
      >
        <TokenList
          items={fiatValueTokens}
          type={type}
          isLoading={isLoading}
          onPress={onPress}
          listHeader={listHeader}
        />
      </TokenListMetaContainer>
    );
  },
);
SellOrBuyContent.displayName = 'SellOrBuyContent';
