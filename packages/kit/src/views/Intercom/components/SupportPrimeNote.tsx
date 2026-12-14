import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import { Icon, SizableText, XStack } from '@onekeyhq/components';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { usePrimePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/prime';
import { ETranslations } from '@onekeyhq/shared/src/locale';

// Prime members get priority support: the support JWT carries
// `onekey_prime`, so the client only shows what the server already applies.
export function useSupportIsPrime() {
  const [{ isLoggedIn, primeSubscription }] = usePrimePersistAtom();
  return isLoggedIn && !!primeSubscription?.isActive;
}

function PrimeMark() {
  const dark = useThemeVariant() === 'dark';
  return (
    <Icon
      name={dark ? 'OnekeyPrimeDarkColored' : 'OnekeyPrimeLightColored'}
      size="$4"
      // Centers the 16 px mark on the first 20 px line when the label wraps.
      my="$0.5"
      flexShrink={0}
    />
  );
}

function PriorityLabel() {
  const intl = useIntl();
  return (
    <SizableText size="$bodyMd" color="$textSubdued" flexShrink={1}>
      {intl.formatMessage(
        { id: ETranslations.support_prime_priority__title },
        {
          // The product name reads in the body color, the benefit quieter.
          strong: (chunks: ReactNode[]) => (
            <SizableText size="$bodyMdMedium" color="$text">
              {chunks}
            </SizableText>
          ),
        },
      )}
    </SizableText>
  );
}

// `inline`: a second line under an entry's label.
// `chip`: a centered system line at the top of a new conversation, styled like
// the date that heads a day's messages.
export function SupportPrimeNote({
  testID,
  variant = 'inline',
}: {
  testID?: string;
  variant?: 'inline' | 'chip';
}) {
  const isPrime = useSupportIsPrime();
  if (!isPrime) return null;
  if (variant === 'chip') {
    return (
      <XStack
        testID={testID}
        alignSelf="center"
        alignItems="flex-start"
        gap="$1.5"
        px="$3"
        py="$1"
        borderRadius="$full"
        borderWidth={StyleSheet.hairlineWidth}
        borderColor="$borderSubdued"
        bg="$bgSubdued"
      >
        <PrimeMark />
        <PriorityLabel />
      </XStack>
    );
  }
  return (
    <XStack testID={testID} alignItems="flex-start" gap="$1.5">
      <PrimeMark />
      <PriorityLabel />
    </XStack>
  );
}
