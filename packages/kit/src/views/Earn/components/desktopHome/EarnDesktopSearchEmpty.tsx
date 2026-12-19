import { useIntl } from 'react-intl';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { EarnEmptyFrame, EarnEmptyPlaceholder } from '../EarnListEmptyState';

export const EarnDesktopEmptyPlaceholder = EarnEmptyPlaceholder;

/** A search that found nothing, with the way back to the whole list */
export function EarnDesktopSearchEmpty({
  onClear,
  query,
  kind,
  testID,
}: {
  onClear: () => void;
  query: string;
  kind: 'tokens' | 'pairs';
  testID: string;
}) {
  const intl = useIntl();
  return (
    <EarnEmptyFrame
      kind="miss"
      title={intl.formatMessage(
        {
          id:
            kind === 'tokens'
              ? ETranslations.earn_search_no_tokens_match__title
              : ETranslations.earn_search_no_pairs_match__title,
        },
        { query: query.trim() },
      )}
      action={{
        testID,
        label: intl.formatMessage({
          id: ETranslations.earn_clear_search__action,
        }),
        onPress: onClear,
      }}
    />
  );
}
