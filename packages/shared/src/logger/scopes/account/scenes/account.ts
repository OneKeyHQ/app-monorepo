import type { INetworkAccount } from '@onekeyhq/shared/types/account';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';

export class AccountScene extends BaseScene {
  @LogToLocal()
  public printAccount({ account }: { account: INetworkAccount }) {
    return {
      account,
    };
  }

  // Never pass the xpub here: the account id is enough to find the account.
  @LogToLocal({ level: 'error' })
  public btcFreshAddressSyncFailed(params: {
    networkId: string;
    accountId: string;
    deriveType: string;
    errorMessage?: string;
  }) {
    return [params];
  }
}
