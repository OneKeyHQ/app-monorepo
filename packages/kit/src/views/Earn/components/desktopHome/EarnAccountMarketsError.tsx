import { useState } from 'react';

import { useIntl } from 'react-intl';

import { Button, SizableText, XStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { useEarnDesktopHomeCopy } from './earnDesktopHomeCopy';

/**
 * A read that failed, with Retry: one line where what it would have filled
 * stands. It says the same wherever it stands, so two reads that failed on
 * one page do not look like two kinds of failure (OK-69806)
 */
export function EarnAccountMarketsError({
  onRetry,
  isRetrying,
  details,
  title,
  testID = 'earn-account-markets-retry',
}: {
  onRetry: () => Promise<void>;
  isRetrying?: boolean;
  details?: string;
  /** What could not be read; "Unable to load" by default */
  title?: string;
  testID?: string;
}) {
  const intl = useIntl();
  const earnCopy = useEarnDesktopHomeCopy();
  const [pending, setPending] = useState(false);
  const retry = async () => {
    setPending(true);
    try {
      await onRetry();
    } finally {
      setPending(false);
    }
  };
  const message = `${title ?? earnCopy.loadFailed}${details ? ` · ${details}` : ''}`;
  return (
    <XStack ai="center" gap="$3" flexWrap="wrap" py="$3">
      <SizableText size="$bodyMd" color="$textSubdued">
        {message}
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
