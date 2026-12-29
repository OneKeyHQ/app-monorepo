import type { ESwapQuoteSource } from '@onekeyhq/shared/types/swap/types';

export type TUSDaiFundingRoute =
  | 'route_a_direct_susdai'
  | 'route_c_pyusd_mint'
  | 'route_b_direct_usdai'
  | 'direct_usdai';

export type TUSDaiFundingStepKind =
  | 'swap'
  | 'approve_pyusd'
  | 'mint_usdai'
  | 'approve_usdai'
  | 'stake';

export type TUSDaiFundingStepStatus =
  | 'idle'
  | 'signing'
  | 'pending'
  | 'confirmed'
  | 'skipped'
  | 'failed';

export type IUSDaiFundingStep = {
  kind: TUSDaiFundingStepKind;
  status: TUSDaiFundingStepStatus;
  txId?: string;
  orderId?: string;
  inputAmount?: string;
  receivedAmount?: string;
  errorMessage?: string;
};

export type IUSDaiFundingRecord = {
  id: string;
  route: TUSDaiFundingRoute;
  accountId: string;
  accountAddress: string;
  networkId: string;
  vault: string;
  initialAmount: string;
  steps: IUSDaiFundingStep[];
  createdAt: number;
  updatedAt: number;
};

export type TUSDaiLiquidityRiskLevel =
  | 'ok'
  | 'caution'
  | 'high_slippage'
  | 'exceeds_pool_depth';

export type IUSDaiSwapLiquidityRisk = {
  level: TUSDaiLiquidityRiskLevel;
  recommendedMaxSingleUsdc: string;
};

export type IUSDaiFundingRecoveryDecision =
  | { kind: 'none' }
  | { kind: 'completed'; record: IUSDaiFundingRecord }
  | {
      kind: 'awaiting_confirmation';
      record: IUSDaiFundingRecord;
      stepKind: TUSDaiFundingStepKind;
      txId: string;
    }
  | {
      kind: 'resume';
      record: IUSDaiFundingRecord;
      nextStepKind: TUSDaiFundingStepKind;
      resumeAmount: string;
    };

export type IUSDaiStakeInput = {
  stakeType: 'mint' | 'normal';
  inputTokenAddress: string;
};

export type IUSDaiFundingChecks = {
  beforeSwap: () => Promise<boolean>;
  validateStakeAmount: (
    amount: string,
    input: IUSDaiStakeInput,
  ) => Promise<boolean>;
};

export type IUSDaiFundingAdapter = {
  assertStakeAmount: (amount: string, input: IUSDaiStakeInput) => Promise<void>;
  isAccountCurrent: () => boolean;
  readTokenBalance: (params: {
    accountId: string;
    networkId: string;
    tokenAddress: string;
  }) => Promise<string>;
  readTokenAllowance?: (params: {
    accountId: string;
    networkId: string;
    tokenAddress: string;
    spenderAddress: string;
  }) => Promise<string>;
  executeSwap?: (params: {
    accountId: string;
    networkId: string;
    fromTokenAddress: string;
    toTokenAddress: string;
    amount: string;
    swapSource: ESwapQuoteSource;
  }) => Promise<{ txId: string }>;
  executeApprove?: (params: {
    accountId: string;
    networkId: string;
    tokenAddress: string;
    spenderAddress: string;
    amount: string;
  }) => Promise<{ txId: string }>;
  executeMintUSDai?: (params: {
    accountId: string;
    networkId: string;
    vault: string;
    pyusdAmount: string;
    inputTokenAddress: string;
    stakeType: 'mint';
  }) => Promise<{ txId: string }>;
  executeStakeUSDai?: (params: {
    accountId: string;
    networkId: string;
    vault: string;
    usdAiAmount: string;
    inputTokenAddress: string;
    stakeType: 'normal';
  }) => Promise<{ txId: string; orderId?: string }>;
  readReceiptCredit: (params: {
    txId: string;
    tokenAddress: string;
  }) => Promise<string | undefined>;
  waitForTxConfirmed: (params: {
    accountId: string;
    networkId: string;
    txId: string;
  }) => Promise<void>;
  onPersist?: (record: IUSDaiFundingRecord) => void | Promise<void>;
};
