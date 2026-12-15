import { useCallback, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  ScrollView,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { getHyperliquidTokenImageUrl } from '@onekeyhq/shared/src/utils/perpsUtils';
import type { IPerpsUniverse } from '@onekeyhq/shared/types/hyperliquid';

import { PerpTokenSelectorRow } from './PerpTokenSelectorRow';

import type { ITokenSelectorListItem } from './PerpTokenSelector';

type IQuickAddToken = {
  symbol: string;
  coinName: string;
  label: string;
};

const QUICK_ADD_TOKENS: IQuickAddToken[] = [
  { symbol: 'BTC', coinName: 'BTC', label: 'BTCUSDC' },
  { symbol: 'ETH', coinName: 'ETH', label: 'ETHUSDC' },
  { symbol: 'BNB', coinName: 'BNB', label: 'BNBUSDC' },
  { symbol: 'SOL', coinName: 'SOL', label: 'SOLUSDC' },
  { symbol: 'HYPE', coinName: 'HYPE', label: 'HYPEUSDC' },
  { symbol: 'XRP', coinName: 'XRP', label: 'XRPUSDC' },
];

export function FavoritesEmptyState({
  assetsByDex,
  isMobile,
  sidebarMarkets,
}: {
  assetsByDex: IPerpsUniverse[][];
  isMobile?: boolean;
  sidebarMarkets?: ITokenSelectorListItem[];
}) {
  const [selectedTokens, setSelectedTokens] = useState<Set<string>>(
    new Set(QUICK_ADD_TOKENS.map((token) => token.coinName)),
  );
  const intl = useIntl();
  const handleToggleToken = useCallback((coinName: string) => {
    setSelectedTokens((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(coinName)) {
        newSet.delete(coinName);
      } else {
        newSet.add(coinName);
      }
      return newSet;
    });
  }, []);

  const tokensToAdd = useMemo(
    () =>
      Array.from(selectedTokens).filter((coin) =>
        assetsByDex.some((assets) =>
          assets.some((asset) => asset.name === coin),
        ),
      ),
    [assetsByDex, selectedTokens],
  );
  const handleAddToFavorites = useCallback(() => {
    if (!tokensToAdd.length) return;
    for (const coin of tokensToAdd) {
      void backgroundApiProxy.serviceHyperliquid.updateTokenSelectorFavorite({
        mode: 'perp',
        coin,
        action: 'add',
      });
    }
    setSelectedTokens(new Set());
  }, [tokensToAdd]);

  const rows = QUICK_ADD_TOKENS.map((token) => {
    const isSelected = selectedTokens.has(token.coinName);
    if (sidebarMarkets) {
      const market = sidebarMarkets.find(
        (item) => item.tokenName === token.coinName,
      );
      return market ? (
        <PerpTokenSelectorRow
          key={token.coinName}
          mockedToken={market}
          desktopLayout="sidebar"
          quickAddChecked={isSelected}
          onPress={handleToggleToken}
          skipMarkRequired
        />
      ) : null;
    }
    return (
      <XStack
        key={token.coinName}
        px="$4"
        bg="$bg"
        width="48%"
        py="$3"
        borderRadius="$3"
        borderWidth="$px"
        borderColor={isSelected ? '$borderActive' : '$borderSubdued'}
        justifyContent="space-between"
        alignItems="center"
        onPress={() => handleToggleToken(token.coinName)}
        hoverStyle={{
          bg: '$bgHover',
        }}
        pressStyle={{
          bg: '$bgActive',
        }}
        cursor="default"
      >
        <XStack gap="$3" alignItems="center">
          <Token
            size="sm"
            borderRadius="$full"
            tokenImageUri={getHyperliquidTokenImageUrl(token.symbol)}
            symbol={token.symbol}
            fallbackIcon="CryptoCoinOutline"
          />
          <YStack>
            <SizableText size="$bodySmMedium" color="$text">
              {token.label}
            </SizableText>
            <SizableText size="$bodySm" color="$textSubdued">
              PERPS
            </SizableText>
          </YStack>
        </XStack>
        <Stack
          width={16}
          height={16}
          borderRadius="$1"
          borderWidth="$px"
          borderColor={isSelected ? '$borderActive' : '$borderSubdued'}
          bg={isSelected ? '$bgPrimary' : '$bg'}
          justifyContent="center"
          alignItems="center"
        >
          {isSelected ? (
            <Icon name="CheckLargeOutline" size="$2.5" color="$iconInverse" />
          ) : null}
        </Stack>
      </XStack>
    );
  });

  const addButton = (
    <Button
      testID="perp-btn"
      size="medium"
      variant="primary"
      onPress={handleAddToFavorites}
      disabled={tokensToAdd.length === 0}
      {...(isMobile || sidebarMarkets ? { width: '100%' } : {})}
    >
      {intl.formatMessage({ id: ETranslations.market_add_to_favorites })}
    </Button>
  );

  if (sidebarMarkets) {
    return (
      <YStack flex={1} minHeight={0}>
        <ScrollView flex={1} minHeight={0} showsVerticalScrollIndicator>
          {rows}
        </ScrollView>
        <YStack flexShrink={0} px="$4" pt="$2" pb="$4">
          {addButton}
        </YStack>
      </YStack>
    );
  }

  return (
    <YStack flex={1} gap="$3" alignItems="center">
      <XStack px="$4" py="$4" gap="$2.5" flexWrap="wrap" width="100%">
        {rows}
      </XStack>
      <YStack
        px="$4"
        pb="$4"
        width={isMobile ? '100%' : 260}
        alignItems="center"
        justifyContent="center"
      >
        {addButton}
      </YStack>
    </YStack>
  );
}
