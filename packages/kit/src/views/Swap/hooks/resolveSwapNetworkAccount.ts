import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';
import {
  EOneKeyErrorClassNames,
  type IOneKeyError,
} from '@onekeyhq/shared/src/errors/types/errorTypes';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';

import { resolveSwapTargetNetworkAccount } from './useSwapAccount.utils';

import type { IAccountSelectorActiveAccountInfo } from '../../../states/jotai/contexts/accountSelector';

// The native bridge serializes local errors. Only a confirmed DB miss or
// the matching indexed lookup's empty result means no derived account.
function isMissingTwapAccount(error: unknown, indexedAccountId?: string) {
  const cause = error as IOneKeyError | undefined;
  if (cause?.className === EOneKeyErrorClassNames.LocalDBRecordNotFoundError) {
    // Both Realm and IndexedDB can reject before getNetworkAccount checks
    // its result. Missing wallet or index metadata is a different failure.
    return cause.message?.startsWith('record not found: Account ') === true;
  }
  return (
    cause?.className === EOneKeyErrorClassNames.OneKeyLocalError &&
    (cause.message === 'Account not found' ||
      (!!indexedAccountId &&
        cause.message === `indexedAccounts not found: ${indexedAccountId}`))
  );
}

// The active account's counterpart on `networkId`: same wallet and indexed
// account, the network's global derive type. useSwapAddressInfo runs this for
// a cross-network token; press handlers call it directly when they need that
// account while the hook's lookup is still pending, so the tap is not lost.
export function resolveSwapNetworkAccount({
  accountId,
  indexedAccountId,
  dbAccount,
  networkId,
  twapOrders,
}: {
  twapOrders?: { deriveType?: IAccountDeriveTypes };
  accountId?: string;
  indexedAccountId?: string;
  dbAccount?: IAccountSelectorActiveAccountInfo['dbAccount'];
  networkId: string;
}) {
  return resolveSwapTargetNetworkAccount({
    isMissingAccount: twapOrders
      ? (error) => isMissingTwapAccount(error, indexedAccountId)
      : undefined,
    getDeriveType: () =>
      twapOrders?.deriveType
        ? Promise.resolve(twapOrders.deriveType)
        : backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
            networkId,
          }),
    getNetworkAccount: (deriveType) =>
      backgroundApiProxy.serviceAccount.getNetworkAccount({
        deriveType,
        indexedAccountId,
        accountId: indexedAccountId ? undefined : accountId,
        dbAccount,
        networkId,
      }),
  });
}
