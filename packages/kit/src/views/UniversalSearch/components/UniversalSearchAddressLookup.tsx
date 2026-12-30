import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { Icon, SizableText, Stack, YStack } from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

// Says why bare 32-byte hex was not searched. It shows with the lookup row and
// stays above the accounts that the lookup lists, because opening one of them
// is the press that sends the text, as an address.
export function UniversalSearchNotSearchedLine() {
  const intl = useIntl();
  return (
    <SizableText
      testID="universal-search-not-searched"
      size="$bodyMd"
      color="$textSubdued"
      px="$5"
      pt="$3"
      pb="$1"
    >
      {intl.formatMessage({
        id: ETranslations.universal_search_not_searched__desc,
      })}
    </SizableText>
  );
}

// Shown in place of the results for bare 32-byte hex. Only a press on the row
// checks the text as an address.
export function UniversalSearchAddressLookup({
  address,
  isLookingUp,
  onLookUp,
  children,
}: {
  address: string;
  isLookingUp: boolean;
  onLookUp: () => void;
  // Further rows under the same line.
  children?: ReactNode;
}) {
  const intl = useIntl();
  return (
    <YStack testID="universal-search-address-lookup">
      <UniversalSearchNotSearchedLine />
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
      {children}
    </YStack>
  );
}
