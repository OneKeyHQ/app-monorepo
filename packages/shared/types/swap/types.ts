import type { IKeyOfIcons } from '@onekeyhq/components';
import type { IEncodedTxTron } from '@onekeyhq/core/src/chains/tron/types';
import type { IEncodedTxXrp } from '@onekeyhq/core/src/chains/xrp/types';
import type {
  EAddressEncodings,
  IEncodedTx,
  IUnsignedTxPro,
} from '@onekeyhq/core/src/types';
// oxlint-disable-next-line no-restricted-imports -- legacy upward import; do not add new @onekeyhq/kit imports
import type { useSwapAddressInfo } from '@onekeyhq/kit/src/views/Swap/hooks/useSwapAccount';
import type { IDBWalletId } from '@onekeyhq/kit-bg/src/dbs/local/types';
import type {
  IAccountDeriveTypes,
  ITransferInfo,
} from '@onekeyhq/kit-bg/src/vaults/types';
import type { IOneKeyErrorI18nInfo } from '@onekeyhq/shared/src/errors/types/errorTypes';
import type {
  IEventSourceCloseEvent,
  IEventSourceDoneEvent,
  IEventSourceErrorEvent,
  IEventSourceExceptionEvent,
  IEventSourceMessageEvent,
  IEventSourceOpenEvent,
  IEventSourceTimeoutEvent,
} from '@onekeyhq/shared/src/eventSource';
import type { ETranslations } from '@onekeyhq/shared/src/locale';

import type { ISwapReviewAnalyticsContext } from './reviewAnalytics';
import type {
  IFeeAlgo,
  IFeeCkb,
  IFeeDot,
  IFeeSol,
  IFeeSui,
  IFeeTron,
  IFeeUTXO,
  IGasAccountQuote,
  IGasEIP1559,
  IGasLegacy,
  IGasPayer,
  ISendSelectedFeeInfo,
} from '../fee';
import type { IMarketStockInfo } from '../marketV2';
import type { EMessageTypesEth } from '../message';
import type { IToken } from '../token';
import type { IDecodedTxActionTokenApprove } from '../tx';
import type { NormalizedOrder, TypedDataDomain } from '@cowprotocol/contracts';
import type { IDeviceType } from '@onekeyfe/hd-core';

export type ISwapErrorMessage = {
  key: ETranslations;
  values?: IOneKeyErrorI18nInfo;
  detail?: { key: ETranslations; values?: IOneKeyErrorI18nInfo };
};

export enum EWrappedType {
  DEPOSIT = 'deposit',
  WITHDRAW = 'withdraw',
}

export enum EProtocolOfExchange {
  SWAP = 'Swap', // swap and bridge
  LIMIT = 'Limit', // TODO
  TWAP = 'Twap',
  PRIVATE_SEND = 'PrivateSend',
  STOCK = 'Stock',
  ALL = 'All',
}

export enum ESwapTabSwitchType {
  SWAP = 'swap',
  BRIDGE = 'bridge',
  LIMIT = 'limit',
  TWAP = 'twap',
  PRIVATE_SEND = 'privateSend',
  STOCK = 'stock',
}

export enum ESwapTipsEffectiveTab {
  ALL = 'All',
  SWAP_AND_BRIDGE = 'Swap&Bridge',
  STOCKS = 'Stocks',
  LIMIT = 'Limit',
  TWAP = 'Twap',
}

export enum ESwapDirectionType {
  FROM = 'from',
  TO = 'to',
}

export enum ESwapRateDifferenceUnit {
  POSITIVE = 'positive',
  NEGATIVE = 'negative',
  DEFAULT = 'default',
}

export enum EExplorerType {
  PROVIDER = 'provider',
  FROM = 'from',
  TO = 'to',
}

export enum ESwapQuoteKind {
  SELL = 'sell',
  BUY = 'buy',
}

export enum ESwapQuoteSource {
  MARKET = 'Market',
  SWEEP = 'Sweep',
  // Lowercase on purpose: the swap server tells Earn's orders apart, their
  // fee tier included, by this exact value
  EARN = 'earn',
}

export enum ESwapSource {
  WALLET_TAB = 'wallet_tab',
  WALLET_HOME = 'wallet_home',
  TOKEN_DETAIL = 'token_detail',
  WALLET_HOME_TOKEN_LIST = 'wallet_home_token_list',
  // The desktop home's trade column before a token row fills it.
  WALLET_HOME_TRADE_PANEL = 'wallet_home_trade_panel',
  WALLET_HOME_POPULAR_TRADING = 'wallet_home_popular_trading',
  EARN = 'earn',
  MARKET = 'market',
  TAB = 'tab',
  APPROVING_SUCCESS = 'approving_success',
  PERP = 'perp',
}

export enum ESwapAnalyticsCategory {
  SWAP = 'Swap',
  BRIDGE = 'Bridge',
  PRO = 'Pro',
  LIMIT = 'Limit',
  TWAP = 'TWAP',
  STOCK = 'Stock',
}

export enum ESwapTradeSource {
  SWAP_BRIDGE = 'swapBridge',
  SWAP_PRO = 'swapPro',
  MARKET_DEX = 'marketDex',
  LIMIT = 'limit',
  TWAP = 'twap',
  STOCK = 'stock',
  PERPS = 'perps',
  UNKNOWN = 'unknown',
}

export enum ESwapProAnalyticsEnterFrom {
  TRADE_TAB = 'tradeTab',
  MARKET_DETAIL = 'marketDetail',
  DEFAULT = 'default',
}

export enum ESwapProAnalyticsTab {
  POSITIONS = 'positions',
  OPEN_ORDERS = 'openOrders',
  ORDER_HISTORY = 'orderHistory',
}

export enum ESwapProAnalyticsTokenSelectFrom {
  POSITIONS = 'positions',
  TOKEN_LIST = 'tokenList',
  SEARCH = 'search',
}

export enum ESwapAnalyticsEnterFrom {
  HOME_TAB = 'homeTab',
  TOKEN_DETAIL = 'tokenDetail',
  MARKET = 'market',
  EARN = 'earn',
  OTHERS = 'others',
}

export enum EStockTradeAlertType {
  MIN_AMOUNT = 'minAmount',
  MAX_AMOUNT = 'maxAmount',
  REGION_RESTRICTED = 'regionRestricted',
  MARKET_CLOSED = 'marketClosed',
  UNKNOWN = 'unknown',
  OTHER = 'other',
}

export enum ESwapSelectTokenSource {
  NORMAL_SELECT = 'normal_select',
  POPULAR_SELECT = 'popular_select',
  RECENT_SELECT = 'recent_select',
}

export enum ESwapCleanHistorySource {
  LIST = 'list',
  DETAIL = 'detail',
}

export enum ESwapCancelLimitOrderSource {
  LIST = 'list',
  DETAIL = 'detail',
}

export enum ETokenRiskLevel {
  UNKNOWN = 0,
  BENIGN = 1,
  WARNING = 2,
  SPAM = 1000,
  MALICIOUS = 1001,
  SCAM = 1002,
}

export interface IMarketPresetTokenContext {
  networkId: string;
  contractAddress: string;
  isNative?: boolean;
}

export interface ISwapTabPrefill {
  requestId: string;
  fromToken: IMarketPresetTokenContext;
  toToken: IMarketPresetTokenContext;
}

export interface ISwapInitParams {
  stockFunding?: {
    // The account that owns the order, independent of the network's current derivation.
    twapTarget?: { accountId: string; networkId: string; address: string };
    accountKey: string;
    indexedAccountId?: string;
    otherWalletTypeAccountId?: string;
  };
  // Opened from a stock buy's deposit page: From follows the top-up source
  // order instead of the rule of the pay token list's own swap entry.
  stockFundingTopUp?: boolean;
  // What the topped-up funds are to buy: From is never the same asset.
  stockFundingBuyToken?: ISwapToken;
  // The current Market token side; resolved using Swap's loaded capabilities.
  marketSwapDirection?: 'from' | 'to';
  importFromAccount?: {
    networkId: string;
    walletId: string;
    indexedAccountId: string;
    accountId: string;
    deriveType: IAccountDeriveTypes;
  };
  importFromToken?: ISwapToken;
  importToToken?: ISwapToken;
  importAccountKey?: string;
  importNetworkId?: string;
  swapTabSwitchType?: ESwapTabSwitchType;
  swapTabNavigationId?: string;
  swapTabPrefill?: ISwapTabPrefill;
  onSwapTabPrefillHandled?: (requestId: string) => void;
  fromAmount?: string;
  marketPresetToken?: IMarketPresetTokenContext;
  swapSource?: ESwapSource;
  tradeAgainFromHistory?: boolean;
  tradeAgainRequestId?: number;
  closeModalAfterSwapBroadcast?: boolean;
  onSwapBroadcast?: () => void | Promise<void>;
}

// token & network

export interface ISwapNetworkBase {
  networkId: string;
  /** Whether this network is an L2 chain. */
  isL2?: boolean;
  /** The parent L1 network id for an L2 chain. */
  parentNetworkId?: string;
  defaultSelectToken?: { from?: string; to?: string };
  defaultSelectTokenDetail?: {
    from?: ISwapToken;
    to?: ISwapToken;
  };
  supportCrossChainSwap?: boolean;
  supportSingleSwap?: boolean;
  supportLimit?: boolean;
  supportTwap?: boolean;
  supportPrivateSend?: boolean;
  supportStock?: boolean;
}

export interface ISwapNetwork extends ISwapNetworkBase {
  name: string;
  symbol: string;
  shortcode?: string;
  logoURI?: string;
  backendIndex?: boolean;
  isDeFiEnabled?: boolean;
  isAllNetworks?: boolean;
}

export interface ISwapTokenBase {
  fiatValue?: string;
  balanceParsed?: string;
  price?: string;
  currency?: string;
  networkId: string;
  contractAddress: string;
  isNative?: boolean;
  symbol: string;
  decimals: number;
  name?: string;
  logoURI?: string;
  speedSwapDefaultAmount?: number[];
  supportProtocol?: boolean;
  isStock?: boolean;
  // Display multiplier for scaled-UI tokens. balanceParsed and protocol
  // amounts remain in raw token units.
  balanceMultiplier?: string;
}

export interface IFreeFeeTokenItem {
  networkId: string;
  contractAddress: string;
  symbol: string;
}

export interface IFreeFeeObject {
  tokenList: IFreeFeeTokenItem[];
  tag: string;
}

export interface ISwapToken extends ISwapTokenBase {
  balanceParsed?: string;
  price?: string;
  fiatValue?: string;

  accountAddress?: string;
  networkLogoURI?: string;

  riskLevel?: ETokenRiskLevel;
  reservationValue?: string;

  isPopular?: boolean;
  isWrapped?: boolean;
  // `/swap-tokens` returns localized aliases as an array; keep the legacy
  // string shape while both service responses share this DTO.
  subtitles?: string | string[];
  stock?: IMarketStockInfo;
  stockMarketResolved?: boolean;

  freeFeeObject?: IFreeFeeObject;
}

export interface ISwapTokenCatch {
  data: ISwapToken[];
  updatedAt: number;
  refreshVersion?: number;
  identityVersion?: number;
  persisted?: boolean;
}

export type ISwapTokenListSnapshotMap = {
  version?: number;
  updatedAt: number;
  tokenCatch?: Record<string, ISwapTokenCatch>;
};

interface IFetchSwapQuoteBaseParams {
  fromNetworkId: string;
  toNetworkId: string;
  fromTokenAddress: string;
  toTokenAddress: string;
  fromTokenAmount?: string;
  protocol: string;
}

export interface IFetchTokensParams {
  protocol?: string;
  networkId?: string;
  searchRequestId?: string;
  keywords?: string;
  limit?: number;
  accountAddress?: string;
  accountNetworkId?: string;
  accountId?: string;
  onlyAccountTokens?: boolean;
  onlySwapTokens?: boolean;
  isAllNetworkFetchAccountTokens?: boolean;
  throwOnError?: boolean;
  isTokenListPrefetch?: boolean;
  // 'unqueued' skips the shared token list queue. Only for reads asked once
  // per network and account and shared through a cache.
  tokenListPriority?: 'foreground' | 'background' | 'unqueued';
  lpToken?: boolean;
  currency?: string;
  includeStockMarketMetadata?: boolean;
  requestLocale?: string;
}

export interface IFetchTokenListParams {
  protocol: string;
  networkId?: string;
  accountAddress?: string;
  accountNetworkId?: string;
  accountXpub?: string;
  withCheckInscription?: boolean;
  limit?: number;
  keywords?: string;
  skipReservationValue?: boolean;
  onlyAccountTokens?: boolean;
  onlySwapTokens?: boolean;
  lpToken?: boolean;
}

export interface IFetchTokenDetailParams {
  protocol: string;
  networkId: string;
  accountAddress?: string;
  contractAddress: string;
  accountNetworkId?: string;
  xpub?: string;
  withCheckInscription?: boolean;
  currency?: string;
}

export interface ISwapAutoSlippageSuggestedValue {
  value: number;
  from: string;
  to: string;
  eventId: string;
}

// quote

export type ISwapQuoteEvent =
  | IEventSourceErrorEvent
  | IEventSourceTimeoutEvent
  | IEventSourceExceptionEvent
  | IEventSourceDoneEvent
  | IEventSourceMessageEvent
  | IEventSourceCloseEvent
  | IEventSourceOpenEvent;

export enum ESwapApproveTransactionStatus {
  PENDING = 'pending',
  SUCCESS = 'success',
  CANCEL = 'cancel',
  FAILED = 'failed',
}

export enum ESwapCrossChainStatus {
  FROM_PENDING = 'FROM_PENDING',
  FROM_SUCCESS = 'FROM_SUCCESS',
  FROM_FAILED = 'FROM_FAILED',
  BRIDGE_PENDING = 'BRIDGE_PENDING',
  BRIDGE_SUCCESS = 'BRIDGE_SUCCESS',
  BRIDGE_FAILED = 'BRIDGE_FAILED',
  TO_PENDING = 'TO_PENDING',
  TO_SUCCESS = 'TO_SUCCESS',
  TO_FAILED = 'TO_FAILED',
  REFUNDING = 'REFUNDING',
  REFUNDED = 'REFUNDED',
  REFUND_FAILED = 'REFUND_FAILED',
  EXPIRED = 'EXPIRED',
  PROVIDER_ERROR = 'PROVIDER_ERROR',
}

export interface ISwapOrderHash {
  fromTxHash?: string;
  bridgeHash?: string;
  toTxHash?: string;
  refundHash?: string;
}

export interface ISwapApproveTransaction {
  approvalRequestId?: string;
  // Keep the originating Review for estimates after reset approval completes.
  analyticsSwapInfo?: ISwapTxInfo;
  fromToken: ISwapToken;
  toToken: ISwapToken;
  // An embedded form's flow (Market detail or the desktop home's trade
  // column), so the approval notice knows its review is on screen.
  marketSwapApprovalFlowId?: string;
  protocol: EProtocolOfExchange;
  swapType: ESwapTabSwitchType;
  unSupportReceiveAddressDifferent?: boolean;
  provider: string;
  providerName: string;
  quoteId?: string;
  useAddress: string;
  spenderAddress: string;
  amount: string;
  toAmount?: string;
  status: ESwapApproveTransactionStatus;
  resetApproveValue?: string;
  resetApproveIsMax?: boolean;
  disableMarketResetAutoContinue?: boolean;
  kind?: ESwapQuoteKind;
  txId?: string;
  blockNumber?: number;
}
export interface IFetchQuotesParams extends IFetchSwapQuoteBaseParams {
  source?: ESwapQuoteSource;
  userAddress?: string;
  receivingAddress?: string;
  incognito?: boolean;
  slippagePercentage: number;
  autoSlippage?: boolean;
  blockNumber?: number;
  expirationTime?: number;
  limitPartiallyFillable?: boolean;
  kind?: ESwapQuoteKind;
  toTokenAmount?: string;
  userMarketPriceRate?: string;
  denyCrossChainProvider?: string;
  denySingleSwapProvider?: string;
  walletDeviceType?: IDeviceType;
}

export interface ISwapQuoteEventPayload {
  event: ISwapQuoteEvent;
  type: 'done' | 'close' | 'error' | 'message' | 'open';
  params: IFetchQuotesParams;
  tokenPairs: { fromToken: ISwapToken; toToken: ISwapToken };
  accountId?: string;
  quoteCurrency?: string;
  quoteRequestId: string;
}
interface ISocketAsset {
  address: string;
  chainId: number;
  decimals: number;
  icon: string;
  logoURI: string;
  name: string;
  symbol: string;
}
interface ISocketRewardData {
  amount: string;
  amountInUsd: number;
  asset: ISocketAsset;
  chainId: number;
}
export interface ISocketExtraData {
  rewards: ISocketRewardData[];
}
interface IQuoteExtraData {
  socketBridgeExtraData?: ISocketExtraData;
}

export interface IQuoteRouteDataInfo {
  name: string;
  part?: number;
  logo?: string;
}

export interface IQuoteRoutePath {
  amount?: string;
  part?: number;
  subRoutes?: IQuoteRouteDataInfo[][];
}

export interface IQuoteTip {
  icon?: string;
  title?: string;
  detail?: string;
  showCancelButton?: boolean;
  link?: string;
  showCheckbox?: boolean;
  checkboxLabel?: string;
  priceImpact?: number;
  priceImpactLoss?: number;
  type?: EQuoteShowTipType;
}

export enum EQuoteShowTipType {
  PRICE_IMPACT = 'priceImpact',
  TRADE_UNKNOWN = 'tradeUnknown',
}

export interface IFetchLimitMarketPrice {
  price: string;
}

export interface IEIP712TypedData {
  types: IEIP712Types;
  domain: IEIP712Object;
  message: IEIP712Object;
  primaryType: string;
}
export interface IEIP712Types {
  [key: string]: IEIP712Parameter[];
}
export interface IEIP712Parameter {
  name: string;
  type: string;
}
export declare type IEIP712ObjectValue =
  | string
  | bigint
  | number
  | IEIP712Object;
export interface IEIP712Object {
  [key: string]: IEIP712ObjectValue;
}
export type IEIP712DomainType = {
  name: string;
  version: string;
  chainId: number;
  verifyingContract: string;
};

export type IOneInchOrderStruct = {
  salt: string;
  maker: string;
  receiver: string;
  makerAsset: string;
  takerAsset: string;
  makingAmount: string;
  takingAmount: string;
  makerTraits: string;
};

export interface IOneKeyFeeInfo {
  oneKeyFeeAmount?: string;
  oneKeyFeeSymbol?: string;
  oneKeyFeeUsd?: string;
}

export enum ESwapStepStatus {
  PENDING = 'pending',
  SUCCESS = 'success',
  FAILED = 'failed',
  LOADING = 'loading',
  READY = 'ready',
}

export enum ESwapStepType {
  BATCH_APPROVE_SWAP = 'batch_approve_swap',
  APPROVE_TX = 'approve_tx',
  SIGN_MESSAGE = 'sign_message',
  SEND_TX = 'send_tx',
  WRAP_TX = 'wrap_tx',
}

export enum ESwapBatchTransferType {
  CONTINUOUS_APPROVE_AND_SWAP = 'continuous_approve_and_swap',
  BATCH_APPROVE_AND_SWAP = 'batch_approve_and_swap',
  NORMAL = 'normal',
}

export interface ISwapStep {
  type: ESwapStepType;
  status: ESwapStepStatus;
  approvalTrackingRequestId?: string;
  approvalConfirmedFailed?: boolean;
  stepTitle?: string;
  stepSubTitle?: string;
  stepActionsLabel?: string;
  txHash?: string;
  orderId?: string;
  errorMessage?: string;
  canRetry?: boolean;
  // Set when a sponsored direct send ended result-unknown (OK-64746): the tx
  // may already be on chain, so this review must not retry or confirm again.
  submitResultUnknown?: boolean;
  resourceRental?: { txid: string; orderId?: string };
  shouldWaitApproved?: boolean;
  isResetApprove?: boolean;
  skipSendTransAction?: boolean;
}

export enum ESwapNetworkFeeLevel {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
}

export interface ISwapGasInfo {
  common?: {
    baseFee?: string;
    feeDecimals: number;
    feeSymbol: string;
    nativeDecimals: number;
    nativeSymbol: string;
    nativeTokenPrice?: number;
  };
  gas?: IGasLegacy;
  gasEIP1559?: IGasEIP1559;
  feeUTXO?: IFeeUTXO;
  feeTron?: IFeeTron;
  feeSol?: IFeeSol;
  feeCkb?: IFeeCkb;
  feeAlgo?: IFeeAlgo;
  feeDot?: IFeeDot;
  feeBudget?: IFeeSui;
  // Gas Account sponsorship result carried over from the estimate-fee response,
  // so the preview UI (sponsored badge) and the send path (broadcast quoteId)
  // can read it from the same gasInfo snapshot.
  payer?: IGasPayer;
  gasAccountEligible?: boolean;
  gasAccountQuote?: IGasAccountQuote;
  gasAccountScenarioReason?: string;
  gasAccountSkipReason?: string;
  // Client-side mark on the later legs of a sequence whose first leg holds a
  // Gas Account quote (OK-68612): that one quote funds the wallet for every
  // leg, so this leg's fee is not the user's to cover although its own
  // estimate reads `payer: 'user'` and it is broadcast without a quoteId.
  gasAccountSequenceFunded?: boolean;
}
export type ISwapReviewQuoteValidity = (() => boolean) & { deadline?: number };

export interface ISwapPreSwapData {
  /** Identifies the quote request that owns the current review expiry. */
  reviewQuoteExpiryKey?: string;
  reviewRequiresConfirmation?: boolean;
  strictCurrencyConversion?: boolean;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  fromTokenAmount?: string;
  shouldFallback?: boolean;
  toTokenAmount?: string;
  minToAmount?: string;
  needFetchGas?: boolean;
  swapBuildLoading?: boolean;
  requiresSlippageRebuildOnConfirm?: boolean;
  estimateNetworkFeeLoading?: boolean;
  stepBeforeActionsLoading?: boolean;
  stepBeforeActionsError?: boolean;
  providerInfo?: IFetchQuoteInfo;
  isHWAndExBatchTransfer?: boolean;
  slippage?: number;
  rateDifference?: {
    value: string;
    unit: ESwapRateDifferenceUnit;
  };
  swapType?: ESwapTabSwitchType;
  unSupportSlippage?: boolean;
  swapBuildResultData?: {
    reviewQuoteResult?: IFetchQuoteResult;
    swapInfo?: ISwapTxInfo;
    orderId?: string;
    orderDeadline?: number;
    slippagePercentage?: number;
    skipSendTransAction?: boolean;
    encodedTx?: IEncodedTx;
    transferInfo?: ITransferInfo;
    xmrPrepared?: {
      unsignedTx: IUnsignedTxPro;
      fee: ISendSelectedFeeInfo;
      totalAtomic: string;
    };
  };
  fee?: IFetchQuoteFee;
  supportNetworkFeeLevel?: boolean;
  supportPreBuild?: boolean;
  allowanceResult?: IAllowanceResult;
  netWorkFee?: {
    gasInfos?: {
      encodeTx: IEncodedTx;
      gasInfo: ISwapGasInfo;
      txSize?: number;
    }[];
    gasFeeFiatValue?: string;
  };
}

export interface IFetchSwapQuoteParams {
  source?: ESwapQuoteSource;
  skipSingleSwapProviderDenyList?: boolean;
  denySingleSwapProvider?: string;
  fromToken: ISwapToken;
  toToken: ISwapToken;
  requestScopeKey?: string;
  fromTokenAmount?: string;
  receivingAddress?: string;
  incognito?: boolean;
  userAddress?: string;
  slippagePercentage: number;
  autoSlippage?: boolean;
  blockNumber?: number;
  accountId?: string;
  protocol: ESwapTabSwitchType;
  expirationTime?: number;
  limitPartiallyFillable?: boolean;
  kind?: ESwapQuoteKind;
  toTokenAmount?: string;
  userMarketPriceRate?: string;
  quoteRequestId?: string;
  /** Keep this request active when a different caller cancels its legacy session. */
  cancelOnGlobalStop?: boolean;
}

export interface IFetchQuoteResult {
  quoteId?: string;
  eventId?: string;
  /** Review quote validity duration in seconds. */
  expiredTime?: number;
  protocol?: EProtocolOfExchange;
  info: IFetchQuoteInfo;
  isFloating?: boolean;
  expirationTime?: number; // limit order expiration time
  errorMessage?: string;
  shouldWrappedToken?: ISwapTokenBase;
  fromAmount?: string;
  toAmount?: string; // quote is after protocolFees, build_tx is after protocolFees + oneKeyFee
  minToAmount?: string;
  fee?: IFetchQuoteFee;
  instantRate?: string;
  allowanceResult?: IAllowanceResult;
  approvedInfo?: IApprovedInfo;
  estimatedTime?: string | number; // legacy provider value, in seconds
  estTime?: string | number; // server computed value, in minutes
  isBest?: boolean;
  receivedBest?: boolean;
  minGasCost?: boolean;
  limit?: IFetchQuoteLimit;
  isWrapped?: boolean;
  unSupportReceiveAddressDifferent?: boolean;
  routesData?: IQuoteRoutePath[];
  openRouterInfo?: boolean;
  quoteExtraData?: IQuoteExtraData;
  autoSuggestedSlippage?: number;
  unSupportSlippage?: boolean;
  fromTokenInfo: ISwapTokenBase;
  toTokenInfo: ISwapTokenBase;
  // Backend hint (returned in both quote and build-tx responses) that this
  // provider/route is a candidate for OneKey Gas Account sponsorship. It is a
  // pre-check only: the client forwards it as `gasAccountEnabled` to
  // estimate-fee, and the real eligibility is decided by estimate-fee's
  // `gasAccountEligible` response.
  gasAccountEnabled?: boolean;
  quoteResultCtx?: any;
  cowSwapQuoteResult?: any;
  kind?: ESwapQuoteKind;
  networkCostBuyAmount?: string;
  oneKeyFeeExtraInfo?: IOneKeyFeeInfo;
  toAmountSlippage?: number;
  networkCostExceedInfo?: {
    tokenInfo: {
      symbol: string;
      networkId: string;
    };
    cost: string;
    exceedPercent: string;
  };
  swapShouldSignedData?: {
    unSignedData?: {
      normalizeData: NormalizedOrder;
      domain: TypedDataDomain;
      types: { Order: { name: string; type: string }[] };
    };
    unSignedMessage?: string;
    unSignedInfo: {
      origin: string;
      scope: string;
      signedType: EMessageTypesEth;
    };
    oneInchFusionOrder?: {
      makerAddress: string;
      typedData: IEIP712TypedData;
    };
  };
  protocolNoRouterInfo?: string;
  supportUrl?: string;
  orderSupportUrl?: string;
  isAntiMEV?: boolean;
  quoteShowTip?: IQuoteTip;
  valueDropPercent?: number;
  gasLimit?: number;
  slippage?: number;
  providerDisableBatchTransfer?: boolean;
  buyTax?: number;
  sellTax?: number;
  honeypot?: boolean;
  lowLiquidity?: boolean;
}

export interface IAllowanceResult {
  allowanceTarget: string;
  amount: string;
  shouldResetApprove?: boolean;
}

export interface IApprovedInfo {
  isApproved: boolean;
  allowanceTarget?: string;
  amount?: string;
}

export interface IFetchQuoteInfo {
  provider: string;
  providerName: string;
  providerLogo?: string;
}
export interface IFetchQuoteLimit {
  max?: string;
  min?: string;
}
export interface IQuoteResultFeeOtherFeeInfo {
  token: {
    networkId: string;
    contractAddress: string;
    symbol: string;
    price: string;
    decimals: number;
    balanceMultiplier?: string;
    logoURI?: string;
    name?: string;
    isNative?: boolean;
  };
  amount: string;
}
export interface IFetchQuoteFee {
  percentageFee: number; // oneKey fee percentage
  percentOriginFee?: number;
  protocolFees?: number;
  estimatedFeeFiatValue?: number;
  otherFeeInfos?: IQuoteResultFeeOtherFeeInfo[];
  isFreeNetworkFee?: boolean;
  costSavings?: string;
}

export enum ESwapApproveAllowanceType {
  UN_LIMIT = 'unLimit',
  PRECISION = 'precision',
}

export enum ESwapFetchCancelCause {
  SWAP_TOKENS_CANCEL = 'SWAP_TOKENS_CANCEL',
  SWAP_QUOTE_CANCEL = 'SWAP_QUOTE_CANCEL',
  SWAP_APPROVE_ALLOWANCE_CANCEL = 'SWAP_APPROVE_ALLOWANCE_CANCEL',
  SWAP_PERP_DEPOSIT_QUOTE_CANCEL = 'SWAP_PERP_DEPOSIT_QUOTE_CANCEL',
}

// swap action&alert state
export interface ISwapState {
  label: string;
  isLoading: boolean;
  isQuoteActionLoading: boolean;
  approving: boolean;
  isWrapped?: boolean;
  isApprove?: boolean;
  disabled: boolean;
  isCrossChain: boolean;
  shoutResetApprove?: boolean;
  noConnectWallet?: boolean;
  approveUnLimit?: boolean;
  isRefreshQuote?: boolean;
  isWaitingAutoSlippage?: boolean;
  shouldEnterRecipient?: boolean;
  // From-token balance is a loaded zero: the action button becomes the
  // deposit entry instead of a disabled "insufficient balance" label.
  shouldDepositToTrade?: boolean;
  // The pay balance cannot fund the typed amount and no top-up is offered
  // (selling a stock token). Known without a quote, so the disabled label
  // shows at once instead of the quote-loading state.
  isBalanceInsufficient?: boolean;
  // The selected account has no address on a traded network: the action
  // button creates it ("Enable trading on {network}") before anything else.
  createAddressAction?: ISwapCreateAddressAction;
  isCreatingAddress?: boolean;
}

export interface ISwapApproveAllowanceResponse {
  isApproved: boolean;
  allowanceTarget: string;
  shouldApproveAmount: string;
  // sic — backend spelling. Value is already decimal-parsed, not raw wei.
  approveAmounted: string;
  shouldResetApprove?: boolean;
}

export interface ISwapNativeTokenConfig {
  networkId: string;
  reserveGas: number;
}

export interface ISwapCheckWarningDef {
  swapFromAddressInfo: ReturnType<typeof useSwapAddressInfo>;
  swapToAddressInfo: ReturnType<typeof useSwapAddressInfo>;
}

export enum ESwapAlertLevel {
  INFO = 'info',
  WARNING = 'warning',
  ERROR = 'error',
}

export enum ESwapAlertActionType {
  CREATE_ADDRESS = 'create_address',
  TOKEN_DETAIL_FETCHING = 'token_detail_fetching',
  LIMIT_NATIVE_WRAPPED = 'limit_native_wrapped',
}

export interface ISwapAlertActionData {
  num?: number;
  key?: string;
  // Display name of the network a CREATE_ADDRESS marker is missing an address on.
  networkName?: string;
  wrappedToken?: ISwapTokenBase;
  account?: {
    walletId: IDBWalletId | undefined;
    networkId: string | undefined;
    indexedAccountId: string | undefined;
    deriveType: IAccountDeriveTypes;
  };
}
export interface ISwapCreateAddressAction {
  directionType: ESwapDirectionType;
  key: string | undefined;
  num: number;
  networkName: string | undefined;
  account: NonNullable<ISwapAlertActionData['account']>;
}
export interface ISwapAlertState {
  title?: string;
  icon?: IKeyOfIcons;
  message?: string;
  alertLevel?: ESwapAlertLevel;
  inputShowError?: boolean;
  noConnectWallet?: boolean;
  isAccountNetworkUnsupported?: boolean;
  accountNetworkUnsupportedContext?: {
    accountId?: string;
    walletId?: IDBWalletId;
    networkId?: string;
    directionType?: ESwapDirectionType;
  };
  action?: {
    actionType: ESwapAlertActionType;
    actionData?: ISwapAlertActionData;
    directionType?: ESwapDirectionType;
  };
}

export interface ISwapQuoteEventAutoSlippage {
  autoSuggestedSlippage: number;
  fromNetworkId: string;
  toNetworkId: string;
  fromTokenAddress: string;
  toTokenAddress: string;
  eventId: string;
}

export interface ISwapQuoteEventQuoteResult {
  data: IFetchQuoteResult[];
}

export interface ISwapQuoteEventInfo {
  totalQuoteCount: number;
  eventId: string;
}

export interface ISwapQuoteEventError {
  isStock?: boolean;
  isMarketOpen?: boolean;
  errorMessage?: string;
  eventId?: string;
}

export type ISwapQuoteEventData =
  | ISwapQuoteEventAutoSlippage
  | ISwapQuoteEventQuoteResult
  | ISwapQuoteEventInfo
  | ISwapQuoteEventError;

// build_tx
export interface IFetchBuildTxParams extends IFetchSwapQuoteBaseParams {
  source?: ESwapQuoteSource;
  userAddress: string;
  receivingAddress: string;
  slippagePercentage: number;
  tradeSource: ESwapTradeSource;
  toTokenAmount?: string;
  provider: string;
  quoteResultCtx?: any;
  kind: ESwapQuoteKind;
  walletType?: string;
  deviceType?: string;
  bindedAccountAddress?: string;
  bindedNetworkId?: string;
  rebateAddress?: string;
}
export interface IFetchBuildTxResult extends IFetchQuoteResult {
  arrivalTime?: number;
  slippage?: number;
}

export interface IThorSwapCallData {
  hasStreamingSwap?: boolean;
  depositWithExpiry: string;
  vault: string;
  asset: string;
  amount: string;
  memo: string;
  memoStreamingSwap: string;
  expiration: string;
  fromAsset: string;
  amountIn: string;
}
export interface IOKXTransactionObject {
  data: string;
  from: string;
  gas?: string;
  gasLimit?: string;
  gasPrice: string;
  minReceiveAmount: string;
  to: string;
  value: string;
  maxPriorityFeePerGas: string;
  randomKeyAccount?: string[];
  signatureData?: string[];
}

export interface ILMTronObject {
  from: string;
  to: string;
  value: string;
  data: string;
}

export interface IFetchBuildTxResponse {
  result: IFetchBuildTxResult;
  reviewQuoteExpiredBeforeSubmit?: true;
  supportRebuildTx?: boolean;
  tx?: ITransaction | IAptosSwapTransaction;
  thorSwapCallData?: IThorSwapCallData;
  swftOrder?: IFetchBuildTxOrderResponse;
  changellyOrder?: IFetchBuildTxChangellyOrderResponse;
  OKXTxObject?: IOKXTransactionObject;
  LMTronObject?: ILMTronObject;
  ctx?: any;
  tronTxData?: IEncodedTxTron;
  xrpTxData?: IEncodedTxXrp;
  socketBridgeScanUrl?: string;
  orderId?: string;
  btcData?: {
    hexStr: string;
    addressType: (EAddressEncodings | string)[];
  };
  suiBase64Data?: string;
}

export interface IPerpDepositQuoteResponse {
  result: IPerpDepositQuoteRes;
  tx?: ITransaction;
  orderId?: string;
}

export interface IPerpDepositQuoteRes {
  protocol?: EProtocolOfExchange;
  info: IFetchQuoteInfo;
  fromTokenInfo: ISwapTokenBase;
  toTokenInfo: ISwapTokenBase;
  fromAmount: string;
  toAmount: string;
  result: IFetchBuildTxResult;
  allowanceResult?: IAllowanceResult;
}

export interface ISwapTips {
  tipsId: string;
  title: string;
  effectiveTab?: ESwapTipsEffectiveTab[];
  detailLink?: string;
  userCanClose?: boolean;
  iconImage?: string;
  description?: string;
}

export interface ISwapInfoSide {
  amount: string;
  token: ISwapToken;
  accountInfo: {
    accountId?: string;
    networkId: string;
  };
}
export interface ISwapTxInfo {
  quoteSource?: ESwapQuoteSource;
  reviewAnalyticsContext?: ISwapReviewAnalyticsContext;
  protocol: EProtocolOfExchange;
  sender: ISwapInfoSide;
  receiver: ISwapInfoSide;
  accountAddress: string;
  receivingAddress: string;
  swapBuildResData: IFetchBuildTxResponse;
  /** Safe local order metadata used to track an uncertain Monero broadcast. */
  xmrPendingHistoryItem?: ISwapTxHistory;
  /** The payer selected by the final estimate-fee/send path. */
  isNetworkFeeSponsored?: boolean;
  swapRequiredApproves?: IDecodedTxActionTokenApprove[];
}

export interface IEVMTransaction {
  to: string;
  value: string;
  data: string;
}

export interface IAptosSwapTransaction {
  type: 'entry_function_payload';
  function?: string;
  arguments?: unknown[];
  type_arguments?: unknown[];
}

export type ITransaction = IEVMTransaction | string;

export interface IFetchBuildTxOrderResponse {
  platformAddr: string;
  depositCoinAmt: string;
  depositCoinCode: string;
  orderId: string;
  memo?: string;
}
export interface IFetchBuildTxChangellyOrderResponse {
  payinAddress: string;
  amountExpectedFrom: string;
  orderId: string;
  payinExtraId?: string;
}

export interface IFetchResponse<T> {
  code: number;
  data: T;
  message: string;
}

// tx history

export enum ESwapTxHistoryStatus {
  SUCCESS = 'success',
  FAILED = 'failed',
  REFUNDED = 'refunded',
  EXPIRED = 'expired',
  PENDING = 'pending',
  DEPOSIT_SUCCESS = 'depositSuccess',
  CANCELED = 'canceled',
  CANCELING = 'canceling',
  PARTIALLY_FILLED = 'partiallyFilled',
}

export enum ESwapExtraStatus {
  WAITING = 'WAITING',
  CONFIRMING = 'CONFIRMING',
  HOLD = 'HOLD',
  REFUNDED = 'REFUNDED',
  EXPIRED = 'EXPIRED',
}
export interface IFetchSwapTxHistoryStatusResponse {
  state: ESwapTxHistoryStatus;
  extraStatus?: ESwapExtraStatus;
  crossChainStatus?: ESwapCrossChainStatus;
  stateDetail?: string;
  crossChainReceiveTxHash?: string;
  gasFee?: string;
  gasFeeFiatValue?: string;
  timestamp?: number;
  dealReceiveAmount?: string;
  blockNumber?: number;
  txId?: string;
  swapOrderHash?: ISwapOrderHash;
  chainFlipExplorerUrl?: string;
  surplus?: string;
}

export interface ISwapCheckSupportResponse {
  contractAddress: string;
  isSupportCrossChain: boolean;
  isSupportSwap: boolean;
  networkId: string;
}

export interface ISwapTxHistory {
  quoteSource?: ESwapQuoteSource;
  protocol?: EProtocolOfExchange;
  status: ESwapTxHistoryStatus;
  /** A verified failed source transaction cannot later be made pending by stale polling. */
  sourceTxFailed?: true;
  extraStatus?: ESwapExtraStatus;
  crossChainStatus?: ESwapCrossChainStatus;
  stateDetail?: string;
  swapOrderHash?: ISwapOrderHash;
  ctx?: any;
  currency?: string;
  currencyId?: string;
  // Timestamp at which this item was archived ("read") by the Swap history
  // preview module. Presence = read; absence = unread. Value is never compared.
  previewReadAt?: number;
  accountInfo: {
    sender: {
      accountId?: string;
      networkId: string;
    };
    receiver: {
      accountId?: string;
      networkId: string;
    };
  };
  baseInfo: {
    fromToken: ISwapToken;
    toToken: ISwapToken;
    fromAmount: string;
    toAmount: string;
    fromNetwork?: ISwapNetwork;
    toNetwork?: ISwapNetwork;
  };
  txInfo: {
    txId?: string;
    /** The first deposit hash before local or provider-reported replacements. */
    replacedOriginalTxId?: string;
    /** The current locally broadcast hash while a provider reports another ID. */
    walletTxId?: string;
    useOrderId?: boolean;
    orderId?: string; // swft orderId
    sender: string;
    receiver: string;
    gasFeeInNative?: string;
    gasFeeFiatValue?: string;
    receiverTransactionId?: string;
  };
  swapInfo: {
    estimatedTimeSeconds?: number;
    liveActivityOrderKey?: string;
    provider: IFetchQuoteInfo;
    socketBridgeScanUrl?: string;
    chainFlipExplorerUrl?: string;
    instantRate: string;
    isFreeNetworkFee?: boolean;
    protocolFee?: number;
    hideProtocolFee?: boolean;
    oneKeyFee?: number;
    oneKeyFeeExtraInfo?: IOneKeyFeeInfo;
    otherFeeInfos?: IQuoteResultFeeOtherFeeInfo[];
    orderId?: string;
    supportUrl?: string;
    orderSupportUrl?: string;
    surplus?: string;
  };
  date: {
    created: number;
    updated: number;
  };
}

// limit order

export const LIMIT_PRICE_DEFAULT_DECIMALS = 6;

export interface ISwapCowSwapOrderFee {
  fullFeeAmount?: string;
  networkFee?: string;
  partnerFee?: string;
  kind: ESwapQuoteKind;
}

export interface IFetchLimitOrderRes {
  orderId: string;
  provider: string;
  status: ESwapLimitOrderStatus;
  fromTokenInfo: ISwapToken;
  kind: ESwapQuoteKind;
  totalFee?: ISwapCowSwapOrderFee;
  toTokenInfo: ISwapToken;
  payAddress: string;
  receiveAddress: string;
  fromAmount: string;
  toAmount: string;
  executedBuyAmount: string;
  executedSellAmount: string;
  createdAt: number;
  expiredAt: number;
  txHash?: string;
  providerInfo: IFetchQuoteInfo;
  partiallyFillable: boolean;
  networkId: string;
  userAddress: string;
  orderSupportUrl?: string;
  cancelInfo?: {
    domain: TypedDataDomain;
    types: { OrderCancellations: { name: string; type: string }[] };
    data: { orderUids: string[] };
    origin: string;
    scope: string;
    signedType: EMessageTypesEth;
  };
}

export type ISwapProPresetConfig = {
  isEnabled?: boolean;
  priorityFee?: boolean;
  min?: string | number;
  max?: string | number;
};

export interface ISwapProSpeedConfig {
  slippage: number;
  spenderAddress: string;
  defaultTokens: ISwapTokenBase[];
  defaultLimitTokens: ISwapTokenBase[];
  swapMevNetConfig: string[];
  preset?: ISwapProPresetConfig;
}
export interface ISpeedSwapConfig {
  provider: string;
  speedConfig: ISwapProSpeedConfig;
  speedDefaultSelectToken?: ISwapTokenBase;
  supportSpeedSwap?: boolean;
  onlySupportCrossChain: boolean;
  onlySupportSingleChain: boolean;
  unavailable?: boolean;
}

export type ISwapStockSpeedConfig = {
  networkId: string;
  config: ISpeedSwapConfig;
};

/** Optional Market-only metadata injected into the shared stock ticket. */
export type ISwapStockTradeConfig = {
  tokenToAssetRatio?: string;
  underlyingSymbol?: string;
};

export interface IFetchUSMarketStatusResult {
  open: boolean;
  session: 'PRE_MARKET' | 'REGULAR' | 'POST_MARKET' | 'OVERNIGHT' | 'CLOSED';
  reason: string | null;
  unavailable?: boolean;
}

export enum ESwapLimitOrderStatus {
  PRESIGNATURE_PENDING = 'presignaturePending',
  OPEN = 'open',
  FULFILLED = 'fulfilled',
  CANCELLED = 'cancelled',
  EXPIRED = 'expired',
  PARTIALLY_FILLED = 'partially_filled',
}

export enum ESwapLimitOrderExpiryStep {
  FIVE_MINUTES = 5 * 60,
  THIRTY_MINUTES = 30 * 60,
  ONE_HOUR = 60 * 60,
  ONE_DAY = 24 * 60 * 60,
  THREE_DAYS = 3 * 24 * 60 * 60,
  ONE_WEEK = 7 * 24 * 60 * 60,
  ONE_MONTH = 30 * 24 * 60 * 60,
}

export const LimitMarketUpPercentages = [0];

export const defaultLimitExpirationTime = ESwapLimitOrderExpiryStep.ONE_WEEK;

export interface ISwapLimitPriceInfo {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  fromTokenMarketPrice?: number;
  toTokenMarketPrice?: number;
  rate?: string;
  reverseRate?: string;
  inputRate?: string;
}

export const ESwapLimitOrderUpdateInterval = 10_000;

export const ESwapLimitOrderMarketPriceUpdateInterval = 15_000;

// swap pro

export enum ESwapProTradeType {
  MARKET = 'market',
  LIMIT = 'limit',
}
// component -----------------

export interface IExplorersInfo {
  url?: string;
  logo?: string;
  status: ESwapTxHistoryStatus;
  type: EExplorerType;
  name: string;
}

export interface ISwapSlippageSegmentItem {
  key: ESwapSlippageSegmentKey;
  value: number;
}

export enum ESwapSlippageSegmentKey {
  AUTO = 'Auto',
  CUSTOM = 'Custom',
}

export enum ESwapSlippageCustomStatus {
  NORMAL = 'normal',
  ERROR = 'error',
  WRONG = 'wrong',
}

export interface ISwapNativeTokenReserveGas {
  networkId: string;
  reserveGas: number;
}

export const SwapPercentageInputStage = [25, 50, 100];
export const SwapPercentageInputStageForNative = [25, 50, 75, 100];
export const SwapLimitPriceInputStageBuyForNative = [0, -20, -50];
export const SwapLimitPriceInputStageSellForNative = [0, 20, 50, 100];

export const SwapBuildUseMultiplePopoversNetworkIds = [
  'tron--0x2b6653dc',
  'evm--81457',
];

export const SwapBuildShouldFallBackNetworkIds = ['tron--0x2b6653dc'];

export const SwapAmountInputAccessoryViewID =
  'swap-amount-input-accessory-view';
export const SwapLimitPriceInputAccessoryViewID =
  'swap-limit-price-input-accessory-view';

export const ChainFlipLogo =
  'https://uni.onekey-asset.com/static/logo/chainFlip_logo.png';
export const ChainFlipName = 'ChainFlip';

export type IPopularTrading = {
  networkId: string;
  symbol: string;
  address: string;
  marketCap: number;
  tokenDetail?: {
    info: IToken;
    price: number;
    price24h: number;
  };
};
