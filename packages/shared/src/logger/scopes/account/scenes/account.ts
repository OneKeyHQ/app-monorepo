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

  // Never pass the xpub or a raw error message here: this log is exported with
  // diagnostics. `failureCode` is an EBtcFreshAddressSyncFailure value.
  @LogToLocal({ level: 'error' })
  public btcFreshAddressSyncFailed(params: {
    networkId: string;
    accountId: string;
    deriveType: string;
    failureCode: string;
  }) {
    return [params];
  }
}
