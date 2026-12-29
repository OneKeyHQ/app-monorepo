import type { ReactNode } from 'react';

import type { IRewardCenterCloseResult } from '@onekeyhq/shared/src/routes';

// The route params are all optional because the subsidy center can open
// without an account; the TRON claim itself always works on a resolved one.
export type IRewardCenterParams = {
  accountId: string;
  networkId: string;
  walletId?: string;
  showAccountSelector?: boolean;
  onClose?: (result: IRewardCenterCloseResult) => void;
};

export type ITronRewardCardState = {
  accountName?: string;
  // Undefined until the selected address's claim status is known.
  claimed: boolean | undefined;
  validUntil?: number;
  exhausted: boolean;
  claimDetails: {
    remaining?: number;
    total?: number;
    monthlyRemaining?: number;
    monthlyLimit?: number;
    // The inventory is still on its way, as opposed to known to be missing.
    // Lets the view keep the space of rows that only exist once it arrives.
    inventoryLoading: boolean;
    inventoryFallback: ReactNode;
    accountSelector: ReactNode;
    // Why the selected account cannot claim or redeem yet, when the action
    // that takes the button's place needs a word of explanation.
    accountNotice?: string;
    claimButton: ReactNode;
    redeemField: ReactNode;
    redeemButton: ReactNode;
  };
};

export type IInlineRewardView = (state: ITronRewardCardState) => ReactNode;
