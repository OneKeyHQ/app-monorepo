import { useIntl } from 'react-intl';

import { Button, IconButton } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import { getTwapExplorerUrl } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type {
  ISwapTwapLocalOrder,
  ISwapTwapOrderPart,
} from '@onekeyhq/shared/types/swap/twapTypes';

import { logTwapOrderAction } from '../utils/twapAnalytics';

export function TwapOrderExplorerButton({
  order,
  part,
  label,
}: {
  order: Pick<ISwapTwapLocalOrder, 'networkId' | 'twapSupportUrl'>;
  part?: ISwapTwapOrderPart;
  label?: string;
}) {
  const intl = useIntl();
  const url = getTwapExplorerUrl(
    part ? part.orderSupportUrl : order.twapSupportUrl,
    part,
  );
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
      testID={
        part
          ? `swap-twap-part-explorer-${part.index}`
          : 'swap-twap-detail-explorer'
      }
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
