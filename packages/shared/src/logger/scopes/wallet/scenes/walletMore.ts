import { BaseScene } from '../../../base/baseScene';
import { LogToServer } from '../../../base/decorators';

export type IWalletMoreItemKey =
  | 'buy'
  | 'swap'
  | 'dustSweep'
  | 'explorer'
  | 'copy'
  | 'addressList'
  | 'coins'
  | 'approvals'
  | 'bulkSend'
  | 'bulkCopyAddresses'
  | 'addressRiskCheck'
  | 'sign'
  | 'reward'
  | 'vote'
  | 'export'
  | 'portfolioSync';

// The More menu of the wallet page. The generic click event is dropped at
// ingestion, so it reports on its own.
export class WalletMoreScene extends BaseScene {
  @LogToServer()
  public walletMoreOpened() {}

  /**
   * An entry was pressed, whether or not the user can go on from there (login,
   * Prime gate). hasPrimeAccess is set for Prime features only.
   */
  @LogToServer()
  public walletMoreItemClicked(params: {
    item: IWalletMoreItemKey;
    isPrimeFeature: boolean;
    hasPrimeAccess?: boolean;
  }) {
    return params;
  }
}
