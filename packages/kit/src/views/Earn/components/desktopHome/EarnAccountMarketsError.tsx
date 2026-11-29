import { useState } from 'react';

import { useIntl } from 'react-intl';

import { Button, SizableText, XStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

export function EarnAccountMarketsError({
  onRetry,
  isRetrying,
  details,
  testID = 'earn-account-markets-retry',
}: {
  onRetry: () => Promise<void>;
  isRetrying?: boolean;
  details?: string;
  testID?: string;
}) {
  const intl = useIntl();
  const [pending, setPending] = useState(false);
  const retry = async () => {
    setPending(true);
    try {
      await onRetry();
    } finally {
      setPending(false);
    }
  };
  return (
    <XStack ai="center" gap="$3" flexWrap="wrap" py="$3">
      <SizableText size="$bodyMd" color="$textSubdued">
        {intl.formatMessage({ id: ETranslations.global_failed })}
        {details ? ` · ${details}` : ''}
      </SizableText>
      <Button
        testID={testID}
        loading={pending || isRetrying}
        size="small"
        variant="secondary"
        onPress={retry}
      >
        {intl.formatMessage({ id: ETranslations.global_retry })}
      </Button>
    </XStack>
  );
}
