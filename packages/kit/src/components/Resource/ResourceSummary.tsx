import { IMPL_TRON } from '@onekeyhq/shared/src/engine/engineConsts';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

import { TronResourceSummary } from './TronResource';

export function ResourceSummary({
  accountId,
  networkId,
}: {
  accountId: string;
  networkId: string;
}) {
  const impl = networkUtils.getNetworkImpl({ networkId });

  switch (impl) {
    case IMPL_TRON:
      return (
        <TronResourceSummary accountId={accountId} networkId={networkId} />
      );
    default:
      return null;
  }
}
