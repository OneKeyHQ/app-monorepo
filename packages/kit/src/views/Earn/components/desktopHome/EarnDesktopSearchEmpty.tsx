import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { Button } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { EarnEmptyFrame, EarnEmptyPlaceholder } from '../EarnListEmptyState';

export const EarnDesktopEmptyPlaceholder = EarnEmptyPlaceholder;

export function EarnDesktopSearchEmpty({
  children,
  onClear,
  query,
  kind,
  testID,
}: {
  children: ReactNode;
  onClear: () => void;
  query: string;
  kind: 'tokens' | 'pairs';
  testID: string;
}) {
  const intl = useIntl();
  return (
    <EarnEmptyFrame
      ghost={children}
      title={intl.formatMessage(
        {
          id:
            kind === 'tokens'
              ? ETranslations.earn_search_no_tokens_match__title
              : ETranslations.earn_search_no_pairs_match__title,
        },
        { query: query.trim() },
      )}
      action={
        <Button
          testID={testID}
          size="small"
          variant="secondary"
          onPress={onClear}
        >
          {intl.formatMessage({ id: ETranslations.earn_clear_search__action })}
        </Button>
      }
    />
  );
}
