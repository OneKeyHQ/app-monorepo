import { useIntl } from 'react-intl';

import { Empty } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { SignatureConfirmTestIDs } from '../testIDs';

function MessageSignerLookupError({ onRetry }: { onRetry?: () => void }) {
  const intl = useIntl();
  return (
    <Empty
      description={intl.formatMessage({
        id: ETranslations.global_an_error_occurred_desc,
      })}
      buttonProps={
        onRetry
          ? {
              testID: SignatureConfirmTestIDs.MessageSignerRetry,
              children: intl.formatMessage({ id: ETranslations.global_retry }),
              onPress: onRetry,
            }
          : undefined
      }
    />
  );
}

export { MessageSignerLookupError };
