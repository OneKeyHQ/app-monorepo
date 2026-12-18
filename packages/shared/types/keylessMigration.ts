import type { IGasAccountQuote, IGasPayer } from './fee';

export const KEYLESS_MIGRATION_SUBSIDY_SCENARIO = 'keylessMigration' as const;

export enum EKeylessMigrationPhase {
  Idle = 'idle',
  Scanning = 'scanning',
  Ready = 'ready',
  Executing = 'executing',
  Completed = 'completed',
  Cancelled = 'cancelled',
  Failed = 'failed',
}

export enum EKeylessMigrationItemStatus {
  Ready = 'ready',
  InsufficientGas = 'insufficient_gas',
  UnsupportedTarget = 'unsupported_target',
  Building = 'building',
  Signing = 'signing',
  Broadcasting = 'broadcasting',
  Succeeded = 'succeeded',
  Skipped = 'skipped',
  Failed = 'failed',
}

export type IKeylessMigrationAssetItem = {
  id: string;
  networkId: string;
  networkName: string;
  networkLogoURI?: string;
  sourceWalletId: string;
  sourceIndexedAccountId?: string;
  sourceAccountId: string;
  sourceAccountName: string;
  sourceAddress: string;
  tokenAddress: string;
  symbol: string;
  name: string;
  logoURI?: string;
  decimals: number;
  // Raw/parsed full balance on chain (always 100% sweep for non-native tokens).
  balance: string;
  balanceParsed: string;
  fiatValue: string;
  isNative: boolean;
  isNativeMaxSweep: boolean;
  targetWalletId?: string;
  targetAccountId?: string;
  targetAddress?: string;
  status: EKeylessMigrationItemStatus;
  payer: IGasPayer;
  gasAccountQuote?: IGasAccountQuote;
  usesTronEnergySubsidy?: boolean;
  estimatedFeeNative?: string;
  estimatedFeeSymbol?: string;
  estimatedFeeFiat?: string;
  // Populated ONLY when a chain has non-native token balance + insufficient
  // native gas + neither Gas Account nor TRON energy subsidy is available.
  requiredEmergencyNativeGasAmount?: string;
  txid?: string;
  errorMessage?: string;
};

export type IKeylessMigrationChainPlan = {
  groupKey: string;
  networkId: string;
  networkName: string;
  networkLogoURI?: string;
  sourceAccountId: string;
  sourceAccountName: string;
  sourceAddress: string;
  targetAccountId?: string;
  targetAddress?: string;
  nativeSymbol: string;
  nativeBalance: string;
  estimatedTotalGasNative: string;
  usesSubsidy: boolean;
  insufficientGas: boolean;
  requiredEmergencyNativeGasAmount?: string;
  unsupportedTarget: boolean;
  items: IKeylessMigrationAssetItem[];
};

export type IKeylessNonDirectHoldingsSummary = {
  defiFiatValue: string;
  defiPositionCount: number;
  perpsEquityUsd: string;
  nftCount: number;
  hasAny: boolean;
};

export type IKeylessMigrationAccountOption = {
  id: string;
  name: string;
  addressPreview?: string;
  existingNetworkCount?: number;
  isIndexedAccount: boolean;
};

export type IKeylessMigrationScanResult = {
  sourceWalletId: string;
  sourceWalletName: string;
  assets: IKeylessMigrationAssetItem[];
  nonDirectHoldings: IKeylessNonDirectHoldingsSummary;
  totalFiatValue: string;
  scannedAt: number;
};

export type IKeylessMigrationPlan = {
  planId: string;
  sourceWalletId: string;
  sourceWalletName: string;
  targetWalletId: string;
  targetWalletName: string;
  targetIndexedAccountId?: string;
  chains: IKeylessMigrationChainPlan[];
  items: IKeylessMigrationAssetItem[];
  nonDirectHoldings: IKeylessNonDirectHoldingsSummary;
  requiresOneKeyIdLoginForSubsidy: boolean;
  hasNativeGasItems: boolean;
  hasNonNativeTokenItems: boolean;
  totalItemCount: number;
  readyItemCount: number;
  insufficientGasChainCount: number;
  unsupportedChainCount: number;
  totalFiatValue: string;
  createdAt: number;
};

export type IKeylessMigrationProgress = {
  phase: EKeylessMigrationPhase;
  planId?: string;
  sourceWalletId?: string;
  targetWalletId?: string;
  scanScannedCount: number;
  scanTotalCount: number;
  scanCurrentNetworkName?: string;
  totalCount: number;
  completedCount: number;
  succeededCount: number;
  failedCount: number;
  skippedCount: number;
  currentItemId?: string;
  includeNativeGasSweep?: boolean;
  items: IKeylessMigrationAssetItem[];
  errorMessage?: string;
};

export type IKeylessMigrationTargetRecipient = {
  networkId: string;
  accountId?: string;
  address?: string;
  unsupported: boolean;
};
