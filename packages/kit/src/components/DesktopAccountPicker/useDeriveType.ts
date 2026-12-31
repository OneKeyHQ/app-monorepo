// The kind of address the accounts are listed with: the one asked for, else for one network the app's default there, else that
// of the account in use.
import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../hooks/usePromiseResult';
import { useSelectedAccount } from '../../states/jotai/contexts/accountSelector';

import type { IPickParams } from './types';

// The last known, for the first frame.
const known = new Map<string, IAccountDeriveTypes>();

export function useDeriveType({
  num,
  linkNetworkId,
  linkNetworkDeriveType,
}: IPickParams) {
  const { selectedAccount } = useSelectedAccount({ num });
  const { result } = usePromiseResult(
    async () => {
      if (!linkNetworkId || linkNetworkDeriveType) return undefined;
      const type =
        await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
          networkId: linkNetworkId,
        });
      known.set(linkNetworkId, type);
      return { networkId: linkNetworkId, type };
    },
    [linkNetworkDeriveType, linkNetworkId],
    { checkIsFocused: false },
  );
  if (!linkNetworkId) return selectedAccount.deriveType;
  if (linkNetworkDeriveType) return linkNetworkDeriveType;
  return result?.networkId === linkNetworkId
    ? result.type
    : known.get(linkNetworkId);
}
