import { SizableText, XStack } from '@onekeyhq/components';

import { useEarnDesktopHomeCopy } from './earnDesktopHomeCopy';
import { EarnRetryButton } from './EarnRetryButton';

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
  const earnCopy = useEarnDesktopHomeCopy();
  const message = `${title ?? earnCopy.loadFailed}${details ? ` · ${details}` : ''}`;
  return (
    <XStack ai="center" gap="$3" flexWrap="wrap" py="$3">
      <SizableText size="$bodyMd" color="$textSubdued">
        {message}
      </SizableText>
      <EarnRetryButton
        testID={testID}
        isRetrying={isRetrying}
        onRetry={onRetry}
      />
    </XStack>
  );
}
