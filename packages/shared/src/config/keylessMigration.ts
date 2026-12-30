import { type INetworkShortCode, getNetworkIdsMap } from './networkIds';

// One entry per user-facing network. Keep testnet variants under the same
// name so the results page lists each manual migration only once.
export const KEYLESS_MIGRATION_MANUAL_NETWORKS: readonly {
  codes: readonly INetworkShortCode[];
  name: { zh: string; en: string };
}[] = [
  {
    // Creating a Lightning recipient can request a hardware message signature.
    codes: ['lightning', 'tlightning'],
    name: { zh: '闪电网络（Lightning Network）', en: 'Lightning Network' },
  },
];

export function isKeylessMigrationNetworkSupported(networkId: string) {
  const ids = getNetworkIdsMap();
  // All Networks is a selector, not a network with assets to move manually.
  return (
    Boolean(networkId) &&
    networkId !== ids.onekeyall &&
    !KEYLESS_MIGRATION_MANUAL_NETWORKS.some(({ codes }) =>
      codes.some((code) => ids[code] === networkId),
    )
  );
}
