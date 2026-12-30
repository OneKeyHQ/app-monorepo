import { useState } from 'react';

import { useIntl } from 'react-intl';

import { Button } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

/**
 * Retry after a read that failed, holding its spinner until the read it
 * starts settles: a failed read's line (EarnAccountMarketsError) and the
 * failed rows of the Loans list and Your loans
 */
export function EarnRetryButton({
  onRetry,
  isRetrying,
  testID,
}: {
  onRetry: () => Promise<void>;
  /** A read already running for another reason */
  isRetrying?: boolean;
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
    <Button
      testID={testID}
      size="small"
      variant="secondary"
      loading={pending || isRetrying}
      onPress={retry}
    >
      {intl.formatMessage({ id: ETranslations.global_retry })}
    </Button>
  );
}
