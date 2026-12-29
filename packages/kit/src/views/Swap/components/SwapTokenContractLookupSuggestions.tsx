import { useIntl } from 'react-intl';

import type { ISizableTextProps } from '@onekeyhq/components';
import { SizableText, Spinner, YStack } from '@onekeyhq/components';
import type { ITokenListItemProps } from '@onekeyhq/kit/src/components/TokenListItem';
import { TokenListItem } from '@onekeyhq/kit/src/components/TokenListItem';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import type { ISwapTokenContractLookupSuggestion } from '../hooks/useSwapTokenContractLookup';

// Shown in place of the results for search text that was not searched because
// it may be a private key: one row per network where the text can be a token
// contract. A row looks the token up by contract address on its network.
export function SwapTokenContractLookupSuggestions({
  contractAddress,
  suggestions,
  onLookUp,
  captionProps,
  rowProps,
}: {
  contractAddress: string;
  suggestions: ISwapTokenContractLookupSuggestion[];
  onLookUp: (networkId: string) => void;
  // The selector's own caption and row spacing
  captionProps?: ISizableTextProps;
  rowProps?: Partial<ITokenListItemProps>;
}) {
  const intl = useIntl();
  const shortened = accountUtils.shortenAddress({ address: contractAddress });
  return (
    <YStack testID="swap-token-selector-contract-lookup">
      <SizableText
        size="$bodyMd"
        color="$textSubdued"
        px="$5"
        pt="$3"
        pb="$1"
        {...captionProps}
      >
        {intl.formatMessage({
          id: ETranslations.token_selector_not_searched__desc,
        })}
      </SizableText>
      {suggestions.map((suggestion) => (
        <TokenListItem
          key={suggestion.networkId}
          testID={`swap-token-selector-contract-lookup-${suggestion.networkId}`}
          tokenImageSrc={suggestion.logoURI}
          tokenSymbol={intl.formatMessage({
            id: ETranslations.token_selector_look_up_by_contract__action,
          })}
          tokenName={[suggestion.name, shortened].filter(Boolean).join(' · ')}
          disabled={suggestion.isLookingUp}
          moreComponent={
            suggestion.isLookingUp ? <Spinner size="small" /> : undefined
          }
          onPress={
            suggestion.isLookingUp
              ? undefined
              : () => onLookUp(suggestion.networkId)
          }
          {...rowProps}
        />
      ))}
    </YStack>
  );
}
