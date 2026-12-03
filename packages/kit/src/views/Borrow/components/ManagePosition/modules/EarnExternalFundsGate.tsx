import type { ReactNode } from 'react';

import type { IToken } from '@onekeyhq/shared/types/token';

import type { IManagePositionOwnerCapability } from '../types';

export type IEarnExternalFundsGateProps = {
  action?: 'supply' | 'repay';
  accountId: string;
  networkId: string;
  provider: string;
  marketAddress: string;
  reserveAddress: string;
  token: IToken;
  amount: string;
  formBalance: string;
  ownerCapability?: IManagePositionOwnerCapability;
  children: ReactNode;
};

export function EarnExternalFundsGate({
  children,
}: IEarnExternalFundsGateProps) {
  return children;
}
