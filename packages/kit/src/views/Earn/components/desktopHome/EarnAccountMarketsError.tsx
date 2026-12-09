import { useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { Button, SizableText, XStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { EarnEmptyFrame } from '../EarnListEmptyState';

/**
 * A read that failed, with Retry. Given a ghost (the rows it would have
 * filled), it stands in the list's frame as an empty list does; otherwise
 * it is one line
 */
export function EarnAccountMarketsError({
  onRetry,
  isRetrying,
  details,
  title,
  ghost,
  testID = 'earn-account-markets-retry',
}: {
  onRetry: () => Promise<void>;
  isRetrying?: boolean;
  details?: string;
  /** What could not be read; "Failed" by default */
  title?: string;
  ghost?: ReactNode;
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
  const message = `${title ?? intl.formatMessage({ id: ETranslations.global_failed })}${details ? ` · ${details}` : ''}`;
  const retryButton = (
    <Button
      testID={testID}
      loading={pending || isRetrying}
      size="small"
      variant="secondary"
      onPress={retry}
    >
      {intl.formatMessage({ id: ETranslations.global_retry })}
    </Button>
  );
  if (ghost) {
    return (
      <EarnEmptyFrame ghost={ghost} title={message} action={retryButton} />
    );
  }
  return (
    <XStack ai="center" gap="$3" flexWrap="wrap" py="$3">
      <SizableText size="$bodyMd" color="$textSubdued">
        {message}
      </SizableText>
      {retryButton}
    </XStack>
  );
}
