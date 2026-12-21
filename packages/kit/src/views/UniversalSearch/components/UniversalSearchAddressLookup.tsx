import { useIntl } from 'react-intl';

import { Icon, SizableText, Stack, YStack } from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

// Shown in place of the results for bare 32-byte hex, which was not searched
// because it may be a private key. Only a press on the row checks the text as
// an address.
export function UniversalSearchAddressLookup({
  address,
  isLookingUp,
  onLookUp,
}: {
  address: string;
  isLookingUp: boolean;
  onLookUp: () => void;
}) {
  const intl = useIntl();
  return (
    <YStack testID="universal-search-address-lookup">
      <SizableText size="$bodyMd" color="$textSubdued" px="$5" pt="$3" pb="$1">
        {intl.formatMessage({
          id: ETranslations.universal_search_not_searched__desc,
        })}
      </SizableText>
      <ListItem
        testID="universal-search-address-lookup-row"
        renderAvatar={
          <Stack p="$2" br="$full" bg="$bgStrong">
            <Icon name="SearchOutline" size="$6" color="$iconSubdued" />
          </Stack>
        }
        title={intl.formatMessage({
          id: ETranslations.universal_search_look_up_by_address__action,
        })}
        subtitle={accountUtils.shortenAddress({ address })}
        isLoading={isLookingUp}
        disabled={isLookingUp}
        onPress={onLookUp}
      />
    </YStack>
  );
}
