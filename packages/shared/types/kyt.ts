// Server check status of a KYT result. Drives the UI before falling back to level.
export enum EKytStatus {
  Pending = 'pending',
  Checking = 'checking',
  Success = 'success',
  Failed = 'failed',
}

// UI display state. `checking`/`failed` are status-derived; the rest are levels
// used only once the status is `success`.
export enum EKytRiskLevel {
  Checking = 'checking',
  None = 'none',
  Low = 'low',
  Moderate = 'moderate',
  High = 'high',
  Severe = 'severe',
  Failed = 'failed',
}

export type IKytRiskFactor = {
  category: string;
  entity?: string;
  exposureType?: string;
  hops?: number;
  amountUsd?: number;
  percent?: number;
};

export type IKytRiskDetail = {
  level: EKytRiskLevel;
  checkedAt: string;
  asset: {
    networkId: string;
    symbol: string;
    tokenName?: string;
    tokenImageUri?: string;
    networkName: string;
  };
  transferAmount: string;
  // Sending address of the checked transfer, from the decoded transaction.
  sender?: string;
  factors: IKytRiskFactor[];
  // MistTrack risk score (0-100) of the checked transfer, when the server
  // returns one.
  score?: number;
  reportUrl?: string;
};

export type IKytSupportedAsset = {
  networkId: string;
  networkName: string;
  tokenAddress: string;
  tokenLogoURI: string;
  tokenName: string;
  tokenSymbol: string;
};

export type IReceiveKytIntroEntryPoint =
  | 'homeAutoIntro'
  | 'primeSubscribeSuccess';

export type IReceiveKytIntroTrackingEntryPoint =
  | IReceiveKytIntroEntryPoint
  | 'primeGiftSuccess';

export type IKytIntroClaimLease = {
  claimId: string;
  onekeyUserId: string;
  ownerId: string;
  entryPoint: IReceiveKytIntroEntryPoint;
  expiresAt: number;
  presentedAt?: number;
};

export type IKytIntroClaimResult =
  | {
      status: 'claimed';
      claimId: string;
      entryPoint: IReceiveKytIntroEntryPoint;
    }
  | {
      status: 'claimedByOther';
      retryAfterMs: number;
    }
  | {
      status: 'shown' | 'enabled' | 'userMismatch';
    };

export type IKytHistoryAsset = {
  networkId: string;
  tokenAddress: string;
  tokenSymbol: string;
  providerCoin?: string;
};

export type IKytHistoryListItem = {
  networkId: string;
  txid: string;
  accountAddress: string;
  tokenAddress: string;
  status: EKytStatus;
  level: EKytRiskLevel;
  checkedAt: number;
  asset: IKytHistoryAsset;
  transfer: {
    txid: string;
    accountAddress: string;
  };
  reasons: IKytRiskFactor[];
  score?: number;
  reportUrl?: string;
};

// KYT block attached to a history tx by the server (per-tx, covers all transfers).
export type IKytHistoryResult = {
  txid: string;
  highestLevel: EKytRiskLevel;
  list: IKytHistoryListItem[];
};
