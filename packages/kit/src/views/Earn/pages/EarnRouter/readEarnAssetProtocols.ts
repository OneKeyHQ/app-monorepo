import pLimit from 'p-limit';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { EAvailableAssetsTypeEnum } from '@onekeyhq/shared/types/earn';

export async function readEarnAssetProtocols(
  symbols: string[],
  accountId?: string,
  networkId?: string,
) {
  const staking = backgroundApiProxy.serviceStaking;
  const full = await staking.getAllProtocolList().catch(() => undefined);
  if (full?.length) return { items: full, hasError: false };
  let candidates = symbols;
  if (!candidates.length) {
    const assets = await staking
      .getAvailableAssets({ type: EAvailableAssetsTypeEnum.All })
      .catch(() => undefined);
    if (!assets) return { items: [], hasError: true };
    candidates = [...new Set(assets.map((asset) => asset.symbol))];
  }
  const limit = pLimit(4);
  const lists = await Promise.allSettled(
    candidates.map((symbol) =>
      limit(async () => {
        const items = await staking.getProtocolList({
          symbol,
          accountId,
          networkId,
          throwOnReadError: true,
        });
        return items.map((item) => ({ ...item, symbol }));
      }),
    ),
  );
  return {
    items: lists.flatMap((list) =>
      list.status === 'fulfilled' ? list.value : [],
    ),
    hasError: lists.some((list) => list.status === 'rejected'),
  };
}
