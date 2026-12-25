import type { ESwapTxHistoryStatus, IQuoteTip, ISwapToken } from './types';

// Provider id the swap server uses for CoW Swap TWAP orders.
export const SWAP_TWAP_PROVIDER = 'TwapCow';
export const COW_SWAP_PROVIDER_NAME = 'Cow Swap';
export const COW_VAULT_RELAYER_ADDRESS =
  '0xC92E8bdf79f0507f65a392b0ab4667716BFE0110';
// Same CREATE2 address on every chain. The EOA approves this contract;
// the derived CoW Shed approves the Vault Relayer.
// https://github.com/cowprotocol/composable-cow#deployed-contracts
export const COMPOSABLE_COW_POLLER_ADDRESS =
  '0xd8088f0d57dB91AC6404FB3a9723A890100a6bB3';

// The server rejects schedules outside these bounds (ExchangeQuoteDTO).
export const SWAP_TWAP_MIN_PARTS = 2;
export const SWAP_TWAP_MAX_PARTS = 100;
export const SWAP_TWAP_MIN_INTERVAL_SECONDS = 60;
export const SWAP_TWAP_MAX_INTERVAL_SECONDS = 365 * 24 * 60 * 60;
export const SWAP_TWAP_MIN_PROTECTION_PERCENT = 0.01;
export const SWAP_TWAP_MAX_PROTECTION_PERCENT = 99.99;

// The orders endpoint maps parent orders and their parts to EExchangeState.
export enum ESwapTwapOrderStatus {
  OPEN = 'pending',
  FILLED = 'success',
  PARTIALLY_FILLED = 'partiallyFilled',
  EXPIRED = 'expired',
  CANCELLED = 'canceled',
}

export enum ESwapTwapPartStatus {
  PENDING = 'pending',
  // Only the local placeholder uses this. The endpoint keeps a live part pending.
  OPEN = 'open',
  FILLED = 'success',
  // A part that ends its window unfilled.
  SKIPPED = 'expired',
  CANCELLED = 'canceled',
}

export enum ESwapTwapPartSkipReason {
  NOT_POSTED = 'not_posted',
  NOT_FILLED_IN_WINDOW = 'not_filled_in_window',
}

// `quoteResultCtx.cowTwap` returned by `/swap/v1/quote` (amounts in atoms).
export interface ISwapCowTwapQuoteCtx {
  numberOfParts: number;
  timeBetweenParts: number;
  partSellAmount: string;
  minPartLimit: string;
  totalSellAmount: string;
  appDataHash: string;
  fullAppData: string;
}

export interface ISwapTwapQuoteParams {
  fromToken: ISwapToken;
  toToken: ISwapToken;
  fromTokenAmount: string;
  userAddress: string;
  receivingAddress?: string;
  accountId?: string;
  numberOfParts: number;
  timeBetweenParts: number;
  priceProtectionPercent: number;
}

export interface ISwapTwapAllowanceResult {
  allowanceTarget: string;
  amount: string;
  shouldResetApprove?: boolean;
}

export interface ISwapTwapApprovedInfo {
  isApproved: boolean;
  allowanceTarget?: string;
  amount?: string;
}

export interface ISwapTwapQuoteResult {
  quoteId?: string;
  provider: string;
  providerName?: string;
  providerLogo?: string;
  fromTokenInfo: ISwapToken;
  toTokenInfo: ISwapToken;
  fromAmount?: string;
  toAmount?: string;
  instantRate?: string;
  errorMessage?: string;
  shouldWrappedToken?: ISwapToken;
  allowanceResult?: ISwapTwapAllowanceResult;
  approvedInfo?: ISwapTwapApprovedInfo;
  quoteShowTip?: IQuoteTip;
  quoteResultCtx?: {
    cowTwap?: ISwapCowTwapQuoteCtx;
    cowSwapQuoteToAmount?: string;
    cowSwapQuoteFromAmount?: string;
    cowSwapFeeAmount?: string;
    [key: string]: unknown;
  };
  // Raw quote item sent back to build-tx. Only `applySwapTwapTerms` changes it.
  raw: Record<string, unknown>;
}

export interface ISwapTwapEvmTx {
  to: string;
  data: string;
  value: string;
}

export interface ISwapTwapBuildTxResult {
  tx: ISwapTwapEvmTx;
  twapSalt: string;
  twapStaticInput: string;
  singleOrderHash: string;
  orderId: string;
  swapOrderId?: string;
}

export interface ISwapTwapPreparedPlan {
  wrappedToken?: ISwapToken;
  effectiveSellToken: ISwapToken;
  allowanceTarget: string;
  requiredApproveAmount: string;
  needsApprove: boolean;
  shouldResetApprove: boolean;
  preBuiltCreate: ISwapTwapBuildTxResult;
}

export interface ISwapTwapOrderTokenInfo {
  networkId: string;
  contractAddress?: string;
  symbol?: string;
  decimals?: number;
  name?: string;
  logoURI?: string;
}

// Pending windows on the list are a projection of the detailed parts.
export interface ISwapTwapFundingWindow {
  index: number;
  validFrom: number;
  validTo: number;
  sellAmount: string;
  executedSellAmount: string;
}

export interface ISwapTwapOrderPart extends ISwapTwapFundingWindow {
  orderUid: string;
  orderSupportUrl?: string;
  status: ESwapTwapPartStatus;
  reason?: ESwapTwapPartSkipReason;
  buyAmount: string;
  executedBuyAmount: string;
  // Already in buy-token units, unlike the atomic amounts above.
  surplus?: string;
}

export interface ISwapTwapOrderState {
  singleOrderHash: string;
  active: boolean | null;
  status: ESwapTwapOrderStatus;
  numberOfParts: number;
  timeBetweenParts: number;
  filledParts: number;
  totalSellAmount: string;
  executedSellAmount: string;
  executedBuyAmount: string;
  partSellAmount: string;
  minPartLimit: string;
  t0: number;
  endTime: number;
  sellToken: string;
  buyToken: string;
  receiver: string;
  // Whole-order CoW Explorer event ID supplied by `/swap/v1/twap-orders` (OK-70036).
  cowEventId?: string;
  fromTokenInfo?: ISwapTwapOrderTokenInfo;
  toTokenInfo?: ISwapTwapOrderTokenInfo;
  skippedParts?: number;
  hasPartActivity?: boolean;
  fundingWindows?: ISwapTwapFundingWindow[];
  parts: ISwapTwapOrderPart[];
}

// Display snapshot for the next-part warning. Never persisted with the order.
export interface ISwapTwapOrderFunding {
  balance?: string;
  price?: string;
  balanceDecimals?: number;
  allowance?: string;
  // The other orders sharing this allowance, excluding the selected order.
  retainedAllowance: string;
}

// Locally persisted TWAP order. The server list is the cross-device source.
// cowTwapHash is the conditional order hash used to cancel.
export interface ISwapTwapLocalOrder {
  id: string;
  networkId: string;
  userAddress: string;
  accountId?: string;
  twapSalt: string;
  twapStaticInput: string;
  cowTwapHash?: string;
  // Whole-order CoW Explorer event ID supplied by `/swap/v1/twap-orders` (OK-70036).
  cowEventId?: string;
  createTxId: string;
  createdAt: number;
  fromToken: ISwapToken;
  toToken: ISwapToken;
  fromTokenAmount: string;
  numberOfParts: number;
  timeBetweenParts: number;
  // Only known for orders created locally.
  priceProtectionPercent?: number;
  allowanceTarget?: string;
  providerLogo?: string;
  createTxStatus?: ESwapTxHistoryStatus;
  createTxConfirmedAt?: number;
  isBroadcasted?: boolean;
  everActiveOnChain?: boolean;
  // The service's build-tx ID is distinct from the local schedule key.
  swapOrderId?: string;
  twapSupportUrl?: string;
  manualCancel?: boolean;
  cancelTxId?: string;
  lastState?: ISwapTwapOrderState;
  lastStateUpdatedAt?: number;
}
