import type { IAddressInfo } from './address';
import type { IToken } from './token';

export enum EContractApprovalAlertType {
  Risk = 'risk',
  Warning = 'warning',
}

export enum ERevokeTxStatus {
  Succeeded = 'Succeeded',
  Processing = 'Processing',
  Pending = 'Pending',
  Skipped = 'Skipped',
  Failed = 'Failed',
  Paused = 'Paused',
}

export enum ERevokeProgressState {
  // Waiting for the user to start; nothing runs before that.
  NotStarted = 'NotStarted',
  InProgress = 'InProgress',
  Finished = 'Finished',
  Aborted = 'Aborted',
  Paused = 'Paused',
}

export type IRevokeTxStatus = {
  status: ERevokeTxStatus;
  isInsufficientFunds?: boolean;
  txId?: string;
  feeBalance?: string;
  feeSymbol?: string;
  feeFiat?: string;
  skippedReason?: string;
};

export type IContractApproval = {
  accountId: string;
  networkId: string;
  owner: string;
  latestApprovalTime: number;
  highestRiskLevel: number;
  riskReason?: string;
  contractAddress: string;
  approvals: IApproval[];
  isRiskContract?: boolean;
  isInactiveApproval?: boolean;
};

export type IApproval = {
  tokenAddress: string;
  spenderAddress: string;
  networkId: string;
  allowance: string;
  allowanceParsed: string;
  isInfiniteAmount: boolean;
  time: number;
  riskLevel: number;
  reason?: string;
  permit2Address?: string;
  expirationMs?: number;
};

export type IFetchAccountApprovalsParams = {
  accountId: string;
  networkId: string;
  indexedAccountId: string | undefined;
  accountAddress?: string;
  limit?: number;
  networksEnabledOnly?: boolean;
};

export type IEip7702Delegator = {
  address: string;
  riskReason?: string;
};

export type IEip7702Delegation = {
  networkId: string;
  accountId: string;
  owner: string;
  delegateAddress: string;
  // Set by ServiceApproval: whether this account's keyring can sign the
  // revocation, so lists only offer Revoke where preparation would accept it.
  canRevoke?: boolean;
  isPending?: boolean;
  label?: string;
  logoURI?: string;
  riskReason?: string;
};

export type IFetchAccountApprovalsResponse = {
  erc7702Delegator?: IEip7702Delegator;
  erc7702DelegatorMap?: Record<string, IEip7702Delegator>;
  contractApprovals: Omit<IContractApproval, 'accountId' | 'owner'>[];
  tokenMap: Record<
    string,
    {
      price: string;
      price24h: string;
      info: IToken;
    }
  >;
  contractMap: Record<string, IAddressInfo>;
};
