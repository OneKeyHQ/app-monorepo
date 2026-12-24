import { useCallback, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import type { IPageScreenProps } from '@onekeyhq/components';
import {
  Button,
  Page,
  ScrollView,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { Currency } from '@onekeyhq/kit/src/components/Currency';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EModalAssetDetailRoutes,
  IModalAssetDetailsParamList,
} from '@onekeyhq/shared/src/routes/assetDetails';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type {
  IMarketPreferredToken,
  IMarketTokenDetail,
} from '@onekeyhq/shared/types/market';

import { MarketTokenIcon } from '../../../Market/components/MarketTokenIcon';
import { MarketTradeButton } from '../../../Market/components/MarketTradeButton';
import { MarketWatchListProviderMirrorV2 } from '../../../Market/MarketWatchListProviderMirrorV2';
import {
  AssetMarketPriceChange,
  AssetMarketSimpleChart,
} from '../../components/AssetMarketSimpleChart';
import {
  ViewInMarketButton,
  buildCoinMarketDetailTarget,
} from '../../components/ViewInMarketButton';

import type { IStockSimpleChartRangeChange } from '../../../Market/MarketDetailV2/components/StockSimpleChart';

type IMarketDetailProps = IPageScreenProps<
  IModalAssetDetailsParamList,
  EModalAssetDetailRoutes.MarketDetail
>;

export function MarketDetailContent({
  coinGeckoId,
  preferredToken,
}: {
  coinGeckoId: string;
  preferredToken?: IMarketPreferredToken;
}) {
  const intl = useIntl();
  const [rangeChange, setRangeChange] =
    useState<IStockSimpleChartRangeChange>();
  const {
    activeAccount: { account },
  } = useActiveAccount({ num: 0 });
  const lastTokenRef = useRef<IMarketTokenDetail | undefined>(undefined);
  const {
    result: token,
    isLoading,
    run: retry,
  } = usePromiseResult(
    async () => {
      try {
        const response =
          await backgroundApiProxy.serviceMarket.fetchMarketTokenDetail(
            coinGeckoId,
            true,
            USD_CURRENCY_ID,
          );
        lastTokenRef.current = response;
        return response;
      } catch {
        // Keep a rendered chart during transient polling failures; initial failures expose retry.
        return lastTokenRef.current;
      }
    },
    [coinGeckoId],
    {
      watchLoading: true,
      pollingInterval: timerUtils.getTimeDurationMs({ seconds: 45 }),
    },
  );
  const marketTarget = useMemo(
    () =>
      token
        ? buildCoinMarketDetailTarget({ coinGeckoId, token, preferredToken })
        : undefined,
    [coinGeckoId, preferredToken, token],
  );

  const renderHeaderTitle = useCallback(
    () => (
      <XStack gap="$2" ai="center">
        <MarketTokenIcon
          uri={token?.image ?? ''}
          size="sm"
          symbol={token?.symbol}
        />
        <SizableText>{token?.symbol.toUpperCase()}</SizableText>
      </XStack>
    ),
    [token?.image, token?.symbol],
  );

  return (
    <Page>
      <Page.Header headerTitle={renderHeaderTitle} />
      <Page.Body testID="asset-market-detail">
        {token ? (
          <ScrollView>
            <YStack px="$5" pb="$3">
              <SizableText size="$headingMd" color="$textSubdued">
                {token.name}
              </SizableText>
              <Currency
                pt="$2"
                sourceCurrency={USD_CURRENCY_ID}
                targetCurrency={USD_CURRENCY_ID}
                size="$heading3xl"
              >
                {token.stats.currentPrice}
              </Currency>
              <AssetMarketPriceChange
                change24h={token.stats.performance.priceChangePercentage24h}
                rangeChange={rangeChange}
              />
              <Stack pt="$5" $gtMd={{ pt: '$0' }}>
                <MarketTradeButton
                  coinGeckoId={coinGeckoId}
                  token={token}
                  accountId={account?.id ?? ''}
                  preferredToken={preferredToken}
                />
              </Stack>
            </YStack>
            <AssetMarketSimpleChart
              coinGeckoId={coinGeckoId}
              livePrice={token.stats.currentPrice}
              onRangeChange={setRangeChange}
            />
            {marketTarget ? <ViewInMarketButton target={marketTarget} /> : null}
          </ScrollView>
        ) : (
          <Stack flex={1} ai="center" jc="center" gap="$2">
            {isLoading !== false ? (
              <Spinner size="large" />
            ) : (
              <>
                <SizableText color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.global_unknown_error_retry_message,
                  })}
                </SizableText>
                <Button
                  testID="asset-market-detail-retry"
                  variant="tertiary"
                  onPress={() => void retry()}
                >
                  {intl.formatMessage({ id: ETranslations.global_retry })}
                </Button>
              </>
            )}
          </Stack>
        )}
      </Page.Body>
    </Page>
  );
}

export default function MarketDetail({ route }: IMarketDetailProps) {
  return (
    <AccountSelectorProviderMirror
      config={{ sceneName: EAccountSelectorSceneName.home, sceneUrl: '' }}
      enabledNum={[0]}
    >
      <MarketWatchListProviderMirrorV2
        storeName={EJotaiContextStoreNames.marketWatchListV2}
      >
        <MarketDetailContent
          key={route.params.token}
          coinGeckoId={route.params.token}
          preferredToken={route.params.preferredToken}
        />
      </MarketWatchListProviderMirrorV2>
    </AccountSelectorProviderMirror>
  );
}
