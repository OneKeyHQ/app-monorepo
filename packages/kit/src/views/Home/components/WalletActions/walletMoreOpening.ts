import type { MutableRefObject } from 'react';

import type { resolveDustSweepSupportedNetworkIds } from '@onekeyhq/kit/src/views/DustSweep/hooks/useNavigateToDustSweep';

import type { resolveHasSignAccounts } from './WalletActionSignAndVerify';

export type IWalletMoreOpening = {
  scope?: string;
  dustSweepNetworkIds?: ReturnType<typeof resolveDustSweepSupportedNetworkIds>;
  hasSignAccounts?: ReturnType<typeof resolveHasSignAccounts>;
};

// The answers of the current opening for one account and network. Rendering
// again shares them, so no entry comes or goes while the menu is open; another
// account or network starts over. Take it before the first await: an earlier
// render that is still waiting must not write its answer into the new one.
export function getWalletMoreOpening(
  ref: MutableRefObject<IWalletMoreOpening>,
  scopeParts: (string | boolean | undefined)[],
) {
  const scope = JSON.stringify(scopeParts);
  if (ref.current.scope !== scope) {
    ref.current = { scope };
  }
  return ref.current;
}
