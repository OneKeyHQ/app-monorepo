import { useIntl } from 'react-intl';

import { Icon, SizableText, XStack } from '@onekeyhq/components';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { usePrimePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/prime';

// Prime members get priority support: the support JWT carries
// `onekey_prime`, so the client only shows what the server already applies.
export function useSupportIsPrime() {
  const [{ isLoggedIn, primeSubscription }] = usePrimePersistAtom();
  return isLoggedIn && !!primeSubscription?.isActive;
}

// TODO(prototype): move the label into onekey-i18n before shipping.
function usePriorityLabel() {
  const intl = useIntl();
  return intl.locale.startsWith('zh')
    ? 'Prime 会员优先接入、优先处理'
    : 'Prime · Priority support';
}

export function SupportPrimeNote({ testID }: { testID?: string }) {
  const isPrime = useSupportIsPrime();
  const dark = useThemeVariant() === 'dark';
  const label = usePriorityLabel();
  if (!isPrime) return null;
  return (
    <XStack testID={testID} alignItems="flex-start" gap="$1.5">
      <Icon
        name={dark ? 'OnekeyPrimeDarkColored' : 'OnekeyPrimeLightColored'}
        size="$4"
        // Centers the 16 px mark on the first 20 px line when the label wraps.
        my="$0.5"
        flexShrink={0}
      />
      <SizableText size="$bodyMd" color="$textSubdued" flexShrink={1}>
        {label}
      </SizableText>
    </XStack>
  );
}
