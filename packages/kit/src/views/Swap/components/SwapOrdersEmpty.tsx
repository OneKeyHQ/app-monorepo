import { useIntl } from 'react-intl';

import { Empty, useMedia } from '@onekeyhq/components';
import { MobileTradingTabEmpty } from '@onekeyhq/kit/src/components/MobileTradingTabEmpty';
import { ETranslations } from '@onekeyhq/shared/src/locale';

export function SwapOrdersEmpty() {
  const intl = useIntl();
  const { gtMd } = useMedia();
  const title = intl.formatMessage({
    id: ETranslations.Limit_order_history_empty,
  });
  const description = intl.formatMessage({
    id: ETranslations.Limit_order_history_empty_content,
  });
  return gtMd ? (
    <Empty illustration="Orders" title={title} description={description} />
  ) : (
    <MobileTradingTabEmpty
      title={title}
      description={description}
      descriptionSize="$bodyLg"
    />
  );
}
