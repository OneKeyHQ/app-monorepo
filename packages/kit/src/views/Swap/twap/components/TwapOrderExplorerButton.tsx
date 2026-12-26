import { useIntl } from 'react-intl';

import { Button, IconButton } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import { getTwapExplorerUrl } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';

import { logTwapOrderAction } from '../utils/twapAnalytics';

export function TwapOrderExplorerButton({
  order,
  label,
}: {
  order: Pick<ISwapTwapLocalOrder, 'networkId' | 'twapSupportUrl'>;
  label?: string;
}) {
  const intl = useIntl();
  const url = getTwapExplorerUrl(order.twapSupportUrl);
  if (!url) return null;
  const open = () => {
    logTwapOrderAction({ action: 'explorer', networkId: order.networkId });
    openUrlExternal(url);
  };
  if (label)
    return (
      <Button
        testID="swap-twap-view-status"
        variant="secondary"
        size="large"
        borderRadius="$full"
        iconAfter="OpenOutline"
        onPress={open}
      >
        {label}
      </Button>
    );
  const title = intl.formatMessage({
    id: ETranslations.global_view_in_blockchain_explorer,
  });

  return (
    <IconButton
      testID="swap-twap-detail-explorer"
      title={title}
      aria-label={title}
      variant="tertiary"
      hotKey
      icon="OpenOutline"
      iconSize="$4"
      size="small"
      onPress={open}
    />
  );
}
