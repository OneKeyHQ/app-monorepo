import { useCallback, useMemo } from 'react';

import { useWaitForValue } from '@onekeyhq/kit/src/hooks/useWaitForValue';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { ISwapNetworkAsset } from '../components/SwapTokenSelectorDesktop/SwapTokenSelectorDesktop.utils';

/**
 * Hands the selector's networks with assets to the desktop column and to the
 * compact "more networks" page. Right after launch they are the last launch's,
 * until a load finishes in this one.
 */
export function useSwapSelectorAssetNetworks({
  assetNetworks,
  status,
  refreshVersion,
}: {
  // Undefined while there are no holdings to sum up.
  assetNetworks: ISwapNetworkAsset[] | undefined;
  status: { dataReady?: boolean; refreshVersion: number } | undefined;
  refreshVersion: number;
}) {
  const networkValues = useMemo(
    () =>
      assetNetworks &&
      Object.fromEntries(
        assetNetworks.map(({ network, fiatValue }) => [
          network.networkId,
          fiatValue,
        ]),
      ),
    [assetNetworks],
  );
  const loaded = Boolean(status?.dataReady);
  const currentValues =
    loaded && status?.refreshVersion === refreshVersion
      ? networkValues
      : undefined;
  const waitForCurrentValues = useWaitForValue(currentValues);
  // The page opens on what is known and takes the current values when they
  // arrive.
  const getMoreNetworksValues = useCallback(
    () => ({
      networkValues,
      networkValuesRequest: currentValues ? undefined : waitForCurrentValues(),
    }),
    [currentValues, networkValues, waitForCurrentValues],
  );
  return {
    // The column keeps its first rows for the whole session, and the extension
    // restores a capped list, so there it waits for a finished load.
    columnAssetNetworks:
      platformEnv.isExtension && !loaded ? undefined : assetNetworks,
    getMoreNetworksValues,
  };
}
