import type { IDBAccount } from '@onekeyhq/kit-bg/src/dbs/local/types';

import { getExternalAccountIdentity } from '../../hooks/externalWalletOwnerRegistry';

export function getEarnDraftExternalIdentity(
  account: IDBAccount | undefined,
  accountId: string,
) {
  return getExternalAccountIdentity(account, accountId);
}
