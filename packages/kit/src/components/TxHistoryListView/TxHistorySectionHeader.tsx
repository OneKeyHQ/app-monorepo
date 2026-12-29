import { useIntl } from 'react-intl';

import type { IXStackProps } from '@onekeyhq/components';
import { SizableText, XStack } from '@onekeyhq/components';
import type { IHistoryListSectionGroup } from '@onekeyhq/shared/types/history';

function TxHistorySectionHeader({
  title,
  titleKey,
  titleProps,
  ...containerProps
}: Pick<IHistoryListSectionGroup, 'title' | 'titleKey' | 'titleProps'> &
  IXStackProps) {
  const intl = useIntl();
  const titleText = title || intl.formatMessage({ id: titleKey }) || '';
  return (
    <XStack px="$2" {...containerProps}>
      <SizableText color="$textSubdued" size="$headingXs" {...titleProps}>
        {titleText}
      </SizableText>
    </XStack>
  );
}
export { TxHistorySectionHeader };
