import { useIntl } from 'react-intl';

import { IconButton } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import { normalizeSwapTwapCowEventId } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';

import { logTwapOrderAction } from '../utils/twapAnalytics';

const COW_EXPLORER_PREFIXES = new Map([
  ['evm--1', ''],
  ['evm--42161', '/arb1'],
  ['evm--8453', '/base'],
]);

// CoW Explorer identifies the whole schedule by its indexed event ID.
// Wait for `/swap/v1/twap-orders` to supply `cowEventId` (OK-70036) rather than
// issuing an automatic third-party lookup from the user's device.
export function TwapOrderExplorerButton({
  order,
}: {
  order: Pick<ISwapTwapLocalOrder, 'networkId' | 'cowEventId' | 'lastState'>;
}) {
  const intl = useIntl();
  const prefix = COW_EXPLORER_PREFIXES.get(order.networkId);
  const eventId =
    normalizeSwapTwapCowEventId(order.cowEventId) ??
    normalizeSwapTwapCowEventId(order.lastState?.cowEventId);
  if (prefix === undefined || !eventId) return null;

  const url = `https://explorer.cow.fi${prefix}/twap/${eventId}`;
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
      onPress={() => {
        logTwapOrderAction({ action: 'explorer', networkId: order.networkId });
        openUrlExternal(url);
      }}
    />
  );
}
