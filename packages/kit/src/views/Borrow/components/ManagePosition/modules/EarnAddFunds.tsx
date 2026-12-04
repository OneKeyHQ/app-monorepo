import type { IToken } from '@onekeyhq/shared/types/token';

import type { IManagePositionOwnerCapability } from '../types';

export type IEarnAddFundsProps = {
  accountId: string;
  networkId: string;
  token: IToken;
  shortfall: string;
  ownerCapability?: IManagePositionOwnerCapability;
};

export function EarnAddFunds(_props: IEarnAddFundsProps) {
  return null;
}
