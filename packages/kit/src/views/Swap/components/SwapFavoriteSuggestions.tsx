import { useCallback, useState } from 'react';

import { useIntl } from 'react-intl';

import { Button, XStack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IMarketBasicConfigToken } from '@onekeyhq/shared/types/marketV2';

import { RecommendItem } from '../../Market/MarketHomeV2/components/MarketRecommendList';

const COLUMNS = 2;

function getTokenKey(token: IMarketBasicConfigToken) {
  return `${token.chainId}:${token.contractAddress}`;
}

/**
 * Market's recommended tokens as a first batch of favorites: the tokens are
 * shown before anything is saved, each can be left out, and one button adds
 * the rest.
 */
export function SwapFavoriteSuggestions({
  tokens,
  onAdd,
}: {
  tokens: IMarketBasicConfigToken[];
  onAdd: (tokens: IMarketBasicConfigToken[]) => Promise<boolean>;
}) {
  const intl = useIntl();
  const [excludedKeys, setExcludedKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [isAdding, setIsAdding] = useState(false);
  const selectedTokens = tokens.filter(
    (token) => !excludedKeys.has(getTokenKey(token)),
  );

  const handleChange = useCallback((checked: boolean, tokenKey: string) => {
    setExcludedKeys((previous) => {
      const next = new Set(previous);
      if (checked) {
        next.delete(tokenKey);
      } else {
        next.add(tokenKey);
      }
      return next;
    });
  }, []);

  const handleAdd = async () => {
    setIsAdding(true);
    try {
      await onAdd(selectedTokens);
    } finally {
      setIsAdding(false);
    }
  };

  const rows: IMarketBasicConfigToken[][] = [];
  for (let index = 0; index < tokens.length; index += COLUMNS) {
    rows.push(tokens.slice(index, index + COLUMNS));
  }

  return (
    <YStack width="100%" maxWidth={480} gap="$2.5" pt="$6">
      {rows.map((row) => (
        <XStack key={getTokenKey(row[0])} gap="$2.5">
          {row.map((token) => {
            const tokenKey = getTokenKey(token);
            return (
              <RecommendItem
                key={tokenKey}
                address={tokenKey}
                checked={!excludedKeys.has(tokenKey)}
                disabled={isAdding}
                icon={token.logo ?? ''}
                symbol={token.symbol}
                tokenName={token.name}
                networkId={token.chainId}
                onChange={handleChange}
              />
            );
          })}
        </XStack>
      ))}
      <Button
        testID="swap-favorite-suggestions-add"
        mt="$3.5"
        size="large"
        variant="primary"
        disabled={!selectedTokens.length || isAdding}
        loading={isAdding}
        onPress={handleAdd}
      >
        {intl.formatMessage(
          { id: ETranslations.market_add_number_tokens },
          { number: selectedTokens.length },
        )}
      </Button>
    </YStack>
  );
}
