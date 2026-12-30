import type {
  ColorTokens,
  IBadgeType,
  IButtonProps,
  IKeyOfIcons,
  INoticeType,
} from '@onekeyhq/components';
import type { IDialogProps } from '@onekeyhq/components/src/composite/Dialog/type';

import type { INetworkAccount } from './account';
import type {
  IEarnAvailableAsset,
  IEarnAvailableAssetAprInfo,
  IEarnAvailableAssetAprRangeInfo,
} from './earn';
import type { IGasPayer } from './fee';
import type { IFetchTokenDetailItem, IToken } from './token';
import type { ESpotlightTour } from '../src/spotlight';
import type { FontSizeTokens } from 'tamagui';

export type IAllowanceOverview = {
  allowance: string;
  allowanceParsed: string;
};

export enum ECheckAmountActionType {
  STAKING = 'stake',
  RESTAKE = 'restake',
  UNSTAKING = 'unstake',
  CLAIM = 'claim',
  DELEGATE = 'delegate',
  UNDELEGATE = 'undelegate',
}

export enum ECanSwapActionType {
  STAKING = 'stake',
  UNSTAKING = 'unstake',
}

export interface IEarnAlertButton {
  text: {
    text: string;
    color?: string;
    size?: FontSizeTokens;
  };
  type: string;
  disabled: boolean;
  data: {
    link: string;
  };
}

export interface ICheckAmountAlert {
  type: INoticeType;
  text: {
    text: string;
    color?: string;
    size?: FontSizeTokens;
  };
  title?: IEarnText;
  description?: IEarnText;
  button?: IEarnAlertButton;
}

// export type IStakeTag = 'lido-eth' | 'lido-matic';
export type IStakeTag = string;
type IStakeBadgeTag = { tag: string; badge: IBadgeType };

export enum EEarnLabels {
  Stake = 'Stake',
  Claim = 'Claim',
  Redeem = 'Redeem',
  Withdraw = 'Withdraw',
  Supply = 'Supply',
  Borrow = 'Borrow',
  Repay = 'Repay',
  Unknown = 'Unknown',
  Sell = 'Sell',
  Buy = 'Buy',
}

export interface IEarnOrderTrackingInfo {
  stakingLabel?: EEarnLabels;
  stakingProtocol?: string;
  stakingTags?: IStakeTag[];
}

export type IStakingInfo = {
  protocol: string;
  protocolLogoURI?: string;
  label: EEarnLabels;
  withdrawType?: IEarnWithdrawType;
  tags: IStakeTag[]; // used for filtering
  send?: { amount: string; token: IToken };
  receive?: { amount: string; token: IToken };
  orderId?: string;
};

export enum EApproveType {
  Permit = 'permit',
  Legacy = 'legacy',
}

export enum EManagePositionType {
  Staking = 'staking',
  Supply = 'supply',
  Borrow = 'borrow',
  Withdraw = 'withdraw',
  Repay = 'repay',
}

export type IEarnStakeType = 'wrap' | 'mint' | 'normal';

export type IEarnWithdrawType = 'instant' | 'queued' | 'cancel';

export type IEarnAmountUnit = 'shares';

export type IEarnClaimType = 'normal' | 'airdrop';

export type IEarnWithdrawApproveInfo = {
  approveType?: EApproveType;
  approveTarget?: string;
  tokenAddress?: string;
  allowance?: string;
  receiptTokenRate?: string;
  amountUnit?: IEarnAmountUnit;
  inputToken?: { symbol: string; logoURI?: string; price: string };
};

export type IStakeProviderInfo = {
  name: string;
  logoURI: string;
  website: string;
  // btc don't have apr
  aprWithoutFee?: string;
  poolFee: string;
  totalStaked: string;
  totalStakedFiatValue: string;
  totalFiatValue: string;
  minStakeAmount: string;
  maxStakeAmount: string;
  minUnstakeAmount?: number;
  minClaimableAmount?: string;
  isNative?: string;
  nextLaunchLeft?: string;

  type?: 'native' | 'liquid' | 'lending';
  isStaking?: boolean;

  unstakingTime?: number;
  stakingTime?: number;

  receiptToken?: string;

  // native token only
  minTransactionFee?: string;

  // babylon
  minStakeTerm?: number;
  maxStakeTerm?: number;
  minStakeBlocks?: number;
  maxStakeBlocks?: number;
  unbondingTime?: number;
  stakingCap?: string;
  earnPoints?: boolean;
  stakeDisable?: boolean;
  buttonStake: boolean;
  buttonUnstake: boolean;
  alerts: string[];

  // morpho
  apys?: IRewardApys;
  maxUnstakeAmount?: string;
  vault?: string;
  vaultName?: string;
  url?: string;
  rewardUnit: IEarnRewardUnit;

  approveType?: EApproveType;

  liquidity?: string;
  totalTVL?: string;
  receiptTokenRate?: string;
  morphoTokenRate?: string;
  instantDiscount?: string;
  withdrawalWindow?: string;
  instantEnabled?: boolean;
  tradingVolume?: string;
  ptAddress?: string;
  syAddress?: string;
  maturity?: {
    date: string;
    daysRemaining: string;
    isMatured: boolean;
  };
  market?: Record<string, unknown>;
  vaultManager?: string;
  vaultManagerName?: string;

  // falcon
  joinRequirement?: string;
  eventEndTime?: number;
};

/**
 * Campaign attribution carried from an Earn link into the stake / unstake
 * request. The server forwards it to partners that report by campaign
 * (Unitas) and fills in a default source / medium when the link had none.
 */
export type IEarnUtmParams = {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
};

export type IStakeBaseParams = IEarnUtmParams & {
  fromDepositCatalog?: boolean;
  accountId: string;
  networkId: string;
  amount: string;
  symbol: string;
  provider: string;
  inputTokenAddress?: string;
  outputTokenAddress?: string;
  slippage?: number;
  effectiveApy?: string | number;

  term?: number; // Babylon
  feeRate?: number;
  signature?: string; // lido unstake
  deadline?: number; // lido unstake
  protocolVault?: string; // protocol vault
  approveType?: EApproveType;
  permitSignature?: string;
  unsignedMessage?: IEarnPermit2ApproveSignData;
  // Stakefish: original message for permit signature
  message?: string;

  inviteCode?: string;

  // oxlint-disable-next-line @cspell/spellchecker
  bindedAccountAddress?: string;

  // oxlint-disable-next-line @cspell/spellchecker
  bindedNetworkId?: string;

  // Stakefish ETH validator
  validatorPublicKey?: string; // validator pubkey from selector
  stakeType?: IEarnStakeType;
};

export type IWithdrawBaseParams = IEarnUtmParams & {
  accountId: string;
  networkId: string;
  amount: string;
  symbol: string;
  provider: string;
  inputTokenAddress?: string;
  outputTokenAddress?: string;
  slippage?: number;
  effectiveApy?: string | number;

  identity?: string;
  signature?: string; // lido unstake, stakefish withdraw all
  deadline?: number; // lido unstake
  protocolVault?: string; // protocol vault
  withdrawAll?: boolean;
  useEthenaCooldown?: boolean;
  ethenaPath?: boolean;
  // Stakefish: original message for withdraw all signature
  message?: string;
  withdrawType?: IEarnWithdrawType;
};

export type IUnstakePushParams = {
  accountId: string;
  networkId: string;
  symbol: string;
  provider: string;
  txId: string;
  unstakeTxHex: string;
};

export type IClaimRecordParams = {
  networkId: string;
  provider: string;
  symbol: string;
  accountId: string;
  identity: string;
};

export type IStakeClaimBaseParams = {
  accountId: string;
  networkId: string;
  symbol: string;
  vault: string;
  provider: string;
  amount?: string;
  identity?: string;
  claimTokenAddress?: string;
  claimType?: IEarnClaimType;
  key?: string;
};

export type IStakeHistoryParams = {
  type?: string;
  accountId: string;
  networkId: string;
  symbol: string;
  provider: string;
  protocolVault?: string;
};

export type IStakeHistory = {
  txHash: string;
  title?: string;
  type?: string;
  amount?: string;
  timestamp: number;
  tokenAddress: string;
  networkId: string;
  token?: {
    price?: string;
    price24h?: string;
    info?: IToken;
  };
  direction: 'receive' | 'send';
};

export type IStakeHistoriesResponse = {
  filter: Record<string, string>;
  list: IStakeHistory[];
  tokenMap: Record<string, IToken>;
  tokens: {
    price?: string;
    price24h?: string;
    info?: IToken;
  }[];
  nextKey?: string;
  network?: {
    networkId: string;
    name: string;
    logoURI: string;
  };
  networks: {
    networkId: string;
    name: string;
    logoURI: string;
  }[];
};

export enum EStakeTxType {
  EthEvertStake = 'eth-evert-stake',
  EthLido = 'eth-lido',
  BtcBabylon = 'btc-babylon',
}

export type IStakeTx =
  | IStakeTxBtcBabylon
  | IStakeTxEthEvertStake
  | IStakeTxEthLido
  | IStakeTxCosmosAmino
  | IStakeTxSui
  | IStakeTxStakefishExitBroadcast;

// Stakefish validator exit broadcast response (no on-chain tx needed)
export type IStakeTxStakefishExitBroadcast = {
  exitBroadcasted: boolean;

  // oxlint-disable-next-line @cspell/spellchecker
  validators: {
    pubkey: string;
    validatorIndex: string;
    successful: boolean;
  }[];
};

export type IStakeTxResponse = {
  /**
   * null when the protocol executes the order itself (Unitas Booster): the
   * client polls the order with orderId instead of signing a transaction.
   */
  tx: IStakeTx | null;
  orderId?: string;
  /**
   * ms; queued withdrawals: when the funds become claimable, where the server
   * knows it (B7). Absent: no date is shown; never derived from the
   * unstaking period.
   */
  claimableAt?: number;
};

// Server-executed order (OK-61790): GET /earn/v1/orders/detail
export type IEarnServerOrderStatus =
  | 'created'
  | 'pending'
  | 'success'
  | 'failed';

export type IEarnServerOrderDetail = {
  orderId: string;
  provider: string;
  networkId: string;
  action: string;
  status: IEarnServerOrderStatus;
  txId?: string;
  extStatus?: string;
  extRequestId?: string;
  extClaimableAt?: number;
  /** ms; queued withdrawals: when the funds become claimable (B7) */
  claimableAt?: number;
  /** The order's input asset: what the result prompt names (OK-61790). */
  amount?: string;
  symbol?: string;
  /** Failed orders: the reason to show the user, worded by the server. */
  errorMessage?: string;
  createdAt?: number;
  updatedAt?: number;
};

export type IEarnServerOrderWaitResult = {
  status: 'success' | 'failed' | 'submitted' | 'timeout' | 'accountChanged';
  order?: IEarnServerOrderDetail;
};

export type IEarnServerClaimRequest = IStakeClaimBaseParams & {
  identity: string;
  expectedAccountAddress: string;
};

/**
 * A timeout ends the wait for the claim to become available. An unconfirmed
 * conversion may already have executed even though we have no order to poll.
 * Only a confirmed rejection allows another attempt.
 */
export type IEarnServerClaimSubmission =
  | { status: 'accepted'; orderId: string }
  | { status: 'unconfirmed' }
  | { status: 'timeout' }
  | { status: 'rejected'; message?: string };

// An accepted conversion stays in the background until the order wait ends.
export type IEarnServerClaimRequestResult =
  | Exclude<IEarnServerClaimSubmission, { status: 'accepted' | 'timeout' }>
  | IEarnServerOrderWaitResult;

// Babylon
export type IStakeTxBtcBabylon = {
  // type: EStakeTxType.BtcBabylon;
  psbtHex: string;
};

export type IStakeTxEthEvertStake = {
  // type: EStakeTxType.EthEvertStake;
  from: string;
  to: string;
  value: string;
  gasLimit: string;
  data: string;
};

export type IStakeTxEthLido = {
  // type: EStakeTxType.EthLido;
  to: string;
  value: string;
  data: string;
};

export enum EInternalDappEnum {
  Staking = 'staking',
  Swap = 'swap',
}

export enum EInternalStakingAction {
  Stake = 'stake',
  Withdraw = 'withdraw',
  Claim = 'claim',
}

export type IInternalDappTxParams = {
  internalDappTx: IStakeTx;
  internalDappType: EInternalDappEnum;
  /** Staking action type, only applicable when internalDappType is Staking */
  stakingAction?: EInternalStakingAction;
};

// Cosmos dapp interface signAmino
export type IStakeTxCosmosAmino = {
  readonly chain_id: string;
  readonly account_number: string;
  readonly sequence: string;
  fee: {
    amount: {
      denom: string;
      amount: string;
    }[];
    gas: string;
  };
  readonly msgs: {
    type: string;
    value: any;
  }[];
  readonly memo: string;
};

export type IStakeTxSui = string;

export type IEarnTokenItem = {
  balance: string;
  balanceParsed: string;
  fiatValue: string;
  price: string;
  price24h: string;
  info: IToken;
};

export interface IEarnAssetsList {
  assets: IEarnTokenItem[];
}

export interface IBorrowApyDetailItem {
  icon?: IEarnIcon;
  logoURI?: string;
  title: IEarnText;
  description?: IEarnText;
  value: IBorrowApy;
}

export interface IBorrowApyComponent {
  color: string;
  value: string; // numeric string
  title: IEarnText;
}

export interface IBorrowApyDetailSection {
  title?: IEarnText;
  descriptions?: IEarnText[];
  items: IBorrowApyDetailItem[];
  apyComponents?: IBorrowApyComponent[];
}

export interface IBorrowApyDetailPopupData {
  icon?: {
    icon: IKeyOfIcons;
  };
  apyDetail: {
    descriptions?: { text: IEarnText; button: IEarnLinkActionIcon }[];
    normal?: IBorrowApyDetailSection;
    supplyBonus?: IBorrowApyDetailSection;
    collateralBonus?: IBorrowApyDetailSection;
    platformBonus?: IBorrowApyDetailSection;
    myCollateralShare?: IBorrowApyDetailSection;
    myPlatformBonusShare?: IBorrowApyDetailSection;
    totalApy?: {
      icon?: {
        icon: IKeyOfIcons;
      };
      title: IEarnText;
      description?: IEarnText;
      value: IBorrowApy;
    };
  };
}

export interface IBorrowApyPopupButton {
  type: 'popup';
  data: IBorrowApyDetailPopupData;
}

export type IBorrowApy = {
  apy: string;
  button?: IBorrowApyPopupButton;
} & IEarnAvailableAssetAprInfo;

export type IBorrowBalance = {
  // Raw business amount (server field: `number`). Optional until every
  // environment ships it; title/description are display-only strings and
  // must not feed calculations when `number` is present.
  number?: string;
  amount?: string;
  fiatValue?: string;
  title: IEarnText;
  description: IEarnText;
};

export type IBorrowToken = {
  networkId: string;
  address: string;
  name: string;
  symbol: string;
  decimals: number;
  logoURI: string;
};

export interface IEarnText {
  text: string;
  color?: string;
  size?: FontSizeTokens;
}

export type IProtocolInfo = {
  fromDepositCatalog?: boolean;
  allowanceRefreshVersion?: number;
  stakeTag: string;
  // account with Earn
  earnAccount?:
    | {
        accountId: string;
        networkId: string;
        accountAddress: string;
        account: INetworkAccount;
      }
    | null
    | undefined;
  // response from server
  provider: string;
  networkId: string;
  symbol: string;
  vault: string;
  approve?: {
    allowance?: string;
    approveType: EApproveType;
    approveAsset?: string;
    approveTarget: string;
  };
  approveAsset?: string;
  withdrawApprove?: IEarnWithdrawApproveInfo;
  providerDetail: {
    name: string;
    logoURI: string;
  };
  apyDetail?: IStakeEarnDetail['apyDetail'];
  // injected by client side
  apys?: IRewardApys;
  activeBalance?: string;
  overflowBalance?: string;
  eventEndTime?: number;
  minTransactionFee?: string;
  maxUnstakeAmount?: string;
  minUnstakeAmount?: string;
  claimable?: string;
  remainingCap?: string;
  withdrawAction?:
    | IEarnWithdrawActionIcon
    | IEarnWithdrawOrderActionIcon
    | IEarnCancelWithdrawalActionIcon;
  // Max decimal places allowed for amount input (UI restriction)
  // If undefined, defaults to token decimals
  protocolInputDecimals?: number;
  // Max repay input balance. Repay-all debt semantics use debtBalance.
  maxRepayBalance?: string;
  // Debt balance for collateral repay (from debt field in manage page response)
  debtBalance?: string;
  // Whether repay with collateral needs a setup LUT transaction first
  needsSetupLut?: boolean;
  // Max supply balance for supply max button
  maxSupplyBalance?: string;
  // Borrow delegation allowance returned by Aave borrow manage-page.
  borrowAllowance?: string;
  receiptTokenRate?: string;
  morphoTokenRate?: string;
};

export interface IEarnToken {
  uniqueKey: string;
  address: string;
  decimals: number;
  isNative: boolean;
  logoURI: string;
  name: string;
  symbol: string;
  /**
   * Server-supplied display relabel of `symbol`. Absent for almost every
   * token. Render it via earnUtils.getDisplaySymbol; never use it as a
   * lookup key, request param or route segment.
   */
  displaySymbol?: string;

  totalSupply: string;
  riskLevel: number;
  coingeckoId: string;
  networkId: string;
}

export interface IEarnTokenInfo {
  networkId: string;
  provider: string;
  vault: string | undefined;
  accountId: string;
  indexedAccountId?: string;
  nativeToken?: IFetchTokenDetailItem;
  balanceParsed: string;
  balanceVerified?: boolean;
  token: IEarnToken;
  price: string;
}

interface ISubscriptionValue {
  title: IEarnText;
  fiatValue: string;
  formattedValue: string;
  balance: string;
  token: {
    info: IEarnToken;
    price: string;
  };
}

export interface ISubscriptionAction {
  text: string | undefined;
  buttonProps: IButtonProps;
}

interface IEarnBadge {
  // Mirrors the server's EBadgeColor. 'danger' has no Badge variant on the
  // client and maps onto 'critical' at the render site.
  badgeType: 'default' | 'success' | 'info' | 'warning' | 'critical' | 'danger';
  badgeSize: 'sm' | 'lg';
  text: {
    text: string;
  };
}

interface IRewardToken {
  token: {
    info: IEarnToken;
    price: string;
  };
  title: IEarnText;
  description: IEarnText;
  button?: IEarnClaimActionIcon;
  key?: string;
}

interface IRewards {
  title: IEarnText;
  tooltip: IEarnTooltip;
  tokens: IRewardToken[];
}

export interface IEarnIcon {
  icon: IKeyOfIcons;
  color?: ColorTokens;
  size?: string;
}

export type IEarnProtocolIntroText = IEarnText | string;

export interface IEarnProtocolIntroLooseIcon {
  icon?: string;
  color?: string;
  size?: string;
}

export interface IEarnProtocolIntroLinkData {
  link?: string;
  icon?: IEarnProtocolIntroLooseIcon;
}

export interface IEarnProtocolIntroSocialLink {
  type?:
    | 'website'
    | 'twitter'
    | 'x'
    | 'discord'
    | 'linkedin'
    | 'telegram'
    | 'link';
  title?: IEarnProtocolIntroText;
  url?: string;
  icon?: IEarnProtocolIntroLooseIcon;
  disabled?: boolean;
  data?: IEarnProtocolIntroLinkData;
}

export interface IEarnProtocolIntroMetric {
  title?: IEarnProtocolIntroText;
  value?: IEarnProtocolIntroText;
  description?: IEarnProtocolIntroText;
}

export type IEarnProtocolIntroTag =
  | IEarnProtocolIntroText
  | {
      tag?: IEarnProtocolIntroText;
      title?: IEarnProtocolIntroText;
      badge?: IBadgeType | string;
    };

export interface IEarnProtocolIntroTeamMember {
  name?: IEarnProtocolIntroText;
  title?: IEarnProtocolIntroText;
  role?: IEarnProtocolIntroText;
  position?: IEarnProtocolIntroText;
  description?: IEarnProtocolIntroText;
  avatarUrl?: string | null;
  avatar?: string;
  logoURI?: string;
  links?: IEarnProtocolIntroSocialLink[];
  socialLinks?: IEarnProtocolIntroSocialLink[];
}

export interface IEarnProtocolIntroTeam {
  title?: IEarnProtocolIntroText;
  items?: IEarnProtocolIntroTeamMember[];
  button?: {
    type?: 'popup' | string;
    data?: {
      title?: IEarnProtocolIntroText;
      members?: IEarnProtocolIntroTeamMember[];
    };
  };
}

export interface IEarnProtocolIntroInvestorRound {
  title?: IEarnProtocolIntroText;
  round?: IEarnProtocolIntroText;
  date?: IEarnProtocolIntroText;
  amount?: IEarnProtocolIntroText;
  valuation?: IEarnProtocolIntroText;
  investors?: IEarnProtocolIntroText;
  items?: IEarnProtocolIntroMetric[];
}

export interface IEarnProtocolIntroInvestors {
  title?: IEarnProtocolIntroText;
  items?: IEarnProtocolIntroInvestorRound[];
  button?: {
    type?: 'popup' | string;
    data?: {
      title?: IEarnProtocolIntroText;
      fundingRounds?: IEarnProtocolIntroInvestorRound[];
    };
  };
}

export interface IEarnProtocolIntroAudit {
  title?: IEarnProtocolIntroText;
  name?: IEarnProtocolIntroText;
  auditor?: IEarnProtocolIntroText;
  date?: IEarnProtocolIntroText;
  scope?: IEarnProtocolIntroText;
  description?: IEarnProtocolIntroText;
  data?: {
    date?: IEarnProtocolIntroText;
    scope?: IEarnProtocolIntroText;
  };
  auditorLogoUrl?: string;
  logoURI?: string;
  url?: string;
  button?: IEarnProtocolIntroSocialLink;
}

export interface IEarnProtocolIntroAudits {
  title?: IEarnProtocolIntroText;
  updatedAt?: IEarnProtocolIntroText;
  items?: IEarnProtocolIntroAudit[];
  button?: {
    type?: 'popup' | string;
    data?: {
      title?: IEarnProtocolIntroText;
      description?: IEarnProtocolIntroText[];
      auditItems?: IEarnProtocolIntroAudit[];
    };
  };
}

export interface IEarnProtocolIntroItem {
  title?: IEarnProtocolIntroText;
  displayName?: IEarnProtocolIntroText;
  name?: IEarnProtocolIntroText;
  role?: IEarnProtocolIntroText;
  provider?: string;
  slug?: string;
  type?: string;
  logoURI?: string;
  logoUrl?: string;
  logoUri?: string;
  providerLogoURI?: string;
  providerLogoUrl?: string;
  providerLogoUri?: string;
  icon?: IEarnIcon;
  description?: IEarnProtocolIntroText;
  tags?: IEarnProtocolIntroTag[];
  metrics?: IEarnProtocolIntroMetric[];
  stats?: IEarnProtocolIntroMetric[];
  tvl?: IEarnProtocolIntroText;
  fdv?: IEarnProtocolIntroText;
  establishment?: IEarnProtocolIntroText;
  establishmentDate?: IEarnProtocolIntroText;
  socialLinks?: IEarnProtocolIntroSocialLink[];
  links?: IEarnProtocolIntroSocialLink[];
  team?: IEarnProtocolIntroTeam;
  teamMembers?: IEarnProtocolIntroTeam;
  investors?: IEarnProtocolIntroInvestors;
  audits?: IEarnProtocolIntroAudits;
}

export interface IEarnProtocolIntroInfo {
  title?: IEarnProtocolIntroText;
  notice?: IEarnProtocolIntroText;
  items?: IEarnProtocolIntroItem[];
}

export interface IEarnPopupActionIcon {
  type: 'popup';
  text?: IEarnText;
  data: {
    title?: IEarnText;
    bulletList?: IEarnText[];
    icon?: IEarnIcon;
    description?: IEarnText[];
    panel?: {
      title: IEarnText;
      description: IEarnText;
    }[];
    /**
     * Mobile Yield sheet header. Labels come from the server so this surface
     * needs no new generated i18n keys on the client.
     */
    yieldSummary?: {
      totalApy: { title: IEarnText; description: IEarnText };
      campaignEnd?: { title: IEarnText; endTime: number };
    };
    items?: {
      icon?: IEarnIcon;
      token?: {
        info: IEarnToken;
        price: string;
      };
      title: IEarnText;
      value: string;
      /**
       * Mobile Yield sheet only. `rate` is a percentage number string ('3.52'),
       * matching the unit `value` is rendered in — not a ratio. `yieldToken` is
       * deliberately separate from `token`: the wide-screen popup renders
       * `token`, so writing into it would change that surface too.
       */
      kind?: 'base' | 'reward' | 'campaign' | 'fee';
      rate?: string;
      color?: string;
      yieldToken?: {
        info: IEarnToken;
        price: string;
      };
      yieldTitle?: IEarnText;
    }[];
    platformBonusInfos?: {
      title: IEarnText;
      description: IEarnText;
    }[];
    button?: IEarnActionIcon;
  };
}

export interface IEarnLinkActionIcon {
  type: 'link';
  data: {
    link: string;
    showIntercom?: boolean;
  };
  icon?: IEarnIcon;
  disabled?: boolean;
  text?: IEarnText;
}

/** Puts data.text on the clipboard, e.g. a contract address the cell shows
 * shortened (OK-62922). */
export interface IEarnCopyActionIcon {
  type: 'copy';
  data: {
    text: string;
  };
  icon?: IEarnIcon;
  disabled?: boolean;
  text?: IEarnText;
}

export interface IEarnDepositActionIcon {
  type: 'deposit';
  disabled: boolean;
  text: IEarnText;
}

export interface IEarnManageActionIcon {
  type: 'manage';
  disabled: boolean;
  text: IEarnText;
  data?: { vault?: string };
}

export interface IEarnHistoryActionIcon {
  type: 'history';
  disabled: boolean;
  text: IEarnText;
}

export interface IEarnRewardClaimButton {
  type: 'claim';
  disabled: boolean;
  text: IEarnText;
}

export interface IEarnRewardTokenSummary {
  networkId: string;
  address: string;
  name: string;
  symbol: string;
  decimals: number;
  logoURI: string;
}

export interface IEarnRewardClaimItem {
  id: string;
  fiatValue?: string;
  title: IEarnText;
  description?: IEarnText;
  token: IEarnRewardTokenSummary;
  button?: IEarnRewardClaimButton;
}

export interface IEarnRewardClaimGroup {
  title?: IEarnText;
  items: IEarnRewardClaimItem[];
}

export interface IEarnBorrowUnclaimableReward {
  title?: IEarnText;
  items: {
    id: string;
    fiatValue?: string;
    title: IEarnText;
    description?: IEarnText;
    token: IBorrowToken;
    button?: IEarnLinkActionIcon;
  }[];
}

export interface IEarnRewardsDetail {
  claimable?: IEarnRewardClaimGroup[] | null;
  unclaimable?: IEarnBorrowUnclaimableReward[] | null;
  button?: IEarnRewardClaimButton;
}

export interface IEarnRewardsDetailsData {
  rewardsDetail: IEarnRewardsDetail;
}

export interface IEarnRewardsDetails {
  type: 'rewardsDetails';
  disabled: boolean;
  text: IEarnText;
  data: IEarnRewardsDetailsData;
}

export interface IEarnTextTooltip {
  type: 'text';
  data: {
    title?: IEarnText;
    description?: IEarnText;
    items?: IEarnTooltipComparisonItem[];
    /** what the items add up to, under a divider, with how (Spark effective APY: base + bonus × share) */
    total?: { title: IEarnText; description: IEarnText; subtitle?: IEarnText };
  };
}

export interface IEarnTooltipComparisonItem {
  title: IEarnText;
  description: IEarnText;
  logo?: {
    logoURI: string;
    color?: string;
    percentage?: string;
  };
  color?: string;
  value?: string;
}

export interface IEarnFeeComparisonTooltip {
  type: 'feeComparison';
  data: {
    title?: IEarnText;
    description: IEarnText;
    items?: IEarnTooltipComparisonItem[];
  };
}

export interface IEarnRebateTooltip {
  type: 'rebate';
  data: {
    title: IEarnText;
    description: IEarnText;
    text: IEarnText;
    items: {
      title: IEarnText;
      button?: IEarnActionIcon;
    }[];
  };
}

export interface IEarnWithdrawTooltip {
  type: 'withdraw';
  data: {
    title: IEarnText;
    description: IEarnText;
    items: {
      title: IEarnText;
      description: IEarnText;
    }[];
  };
}

export interface IEarnRebateDetailsTooltip {
  type: 'rebateDetails';
  data: {
    title: IEarnText;
    description: IEarnText;
    tokens: {
      info: IEarnToken;
      fiatValue: string;
      amount: string;
    }[];
  };
}

export type IEarnTooltip =
  | IEarnTextTooltip
  | IEarnFeeComparisonTooltip
  | IEarnRebateTooltip
  | IEarnWithdrawTooltip
  | IEarnRebateDetailsTooltip;

export enum EClaimType {
  Claim = 'claim',
  ClaimOrder = 'claimOrder',
  ClaimWithKyc = 'claimWithKyc',
  ClaimAirdrop = 'claimAirdrop',
}

export interface IEarnClaimActionIcon {
  type: EClaimType;
  text: IEarnText;
  disabled: boolean;
  data?: {
    balance: string;
    token: {
      price: string;
      info: IEarnToken;
    };
  };
}

export interface IEarnClaimWithKycActionIcon {
  type: EClaimType;
  text: string | IEarnText;
  disabled: boolean;
  data?: {
    balance: string;
    token: {
      price: string;
      info: IEarnToken;
    };
    icon?: IEarnIcon;
    title?: IEarnText;
    description?: IEarnText[];
    button?: IEarnActionIcon;
    tone?: IDialogProps['tone'];
  };
}

export interface IEarnPortfolioActionIcon {
  type: 'portfolio';
  disabled: boolean;
  text: IEarnText;
}

export interface IEarnConfirmDialogData {
  title: IEarnText;
  description: IEarnText[];
  checkboxes?: IEarnText[];
  accordions?: {
    title: IEarnText;
    description: IEarnText;
  }[];
  button?: {
    disabled?: boolean;
    text?: IEarnText;
  };
}

export interface IEarnActivateActionIcon {
  type: 'activate';
  disabled: boolean;
  text: IEarnText;
  data: IEarnConfirmDialogData;
}

export interface IEarnReceiveActionIcon {
  type: 'receive';
  disabled: boolean;
  text: IEarnText;
}

export interface IEarnTradeActionIcon {
  type: 'trade';
  disabled: boolean;
  text: IEarnText;
}

export interface IEarnCloseActionIcon {
  type: 'close';
  disabled: boolean;
  text: IEarnText;
}

export interface IEarnListaCheckActionIcon {
  type: 'listaCheck';
  disabled: boolean;
  text: IEarnText;
}

export type IHealthFactorLevel = 'critical' | 'warning' | 'success';

export interface IHealthFactorGradientStop {
  percent: number;
  level: IHealthFactorLevel;
}

export interface IBorrowHealthFactorRiskDetail {
  type: 'healthFactorRiskDetail';
  disabled: boolean;
  text: IEarnText;
  data: {
    healthFactorDetail: {
      index: string;
      liquidationAtIndex: string;
      value: string;
      valueColor: ColorTokens;
      lowerLimit: string;
      upperLimit: string;
      gradientStops?: IHealthFactorGradientStop[];
      status: {
        tag: string;
        badge: IBadgeType;
      };
      statusDescription: IEarnText;
      liquidationAt: {
        description: IEarnText;
      };
      liquidationAtDescription: IEarnText;
    };
  };
}

export interface IBorrowOnekeyBonusAction {
  type: 'OneKeyBonus';
  disabled: boolean;
  text: IEarnText;
}

export type IEarnActionIcon =
  | IEarnPopupActionIcon
  | IEarnLinkActionIcon
  | IEarnCopyActionIcon
  | IEarnClaimActionIcon
  | IEarnHistoryActionIcon
  | IEarnPortfolioActionIcon
  | IEarnActivateActionIcon
  | IEarnReceiveActionIcon
  | IEarnTradeActionIcon
  | IEarnCloseActionIcon
  | IEarnCancelWithdrawalActionIcon
  | IEarnListaCheckActionIcon;

export interface IEarnPlatformBonus {
  icon: IEarnIcon;
  title: IEarnText;
  period: IEarnText;
  summary: IEarnText[];
  button: IEarnPopupActionIcon & {
    text: IEarnText;
  };
}

interface IEarnGridItem {
  title: IEarnText;
  description: IEarnText;
  button?: IEarnActionIcon;
  tooltip?: IEarnTooltip;
  items?: {
    title: IEarnText;
    logoURI: string;
  }[];
  type?: 'default' | 'info' | 'alert';
}

interface IEarnProfit {
  title: IEarnText;
  items: IEarnGridItem[];
}

export interface IEarnFAQItem {
  title: IEarnText;
  description: IEarnText;
}

interface IEarnRisk {
  title: IEarnText;
  items?: {
    title: IEarnText;
    description: IEarnText;
    icon: IEarnIcon;
    actionButton?: IEarnLinkActionIcon;
    list?: {
      title: IEarnText;
      description?: IEarnText;
      icon: IEarnIcon;
    }[];
  }[];
}

interface IEarnToast {
  type: 'success' | 'error';
  text: IEarnText;
}

export interface IEarnWithdrawAction {
  type: 'withdraw';
  data: {
    balance: string;
    token: IEarnToken;
  };
}

export enum EStakingActionType {
  Withdraw = 'withdraw',
  WithdrawOrder = 'withdrawOrder',
  Deposit = 'deposit',
  Activate = 'activate',
  Receive = 'receive',
  Trade = 'trade',
  CancelWithdrawal = 'cancelWithdrawal',

  Supply = 'supply',
  Borrow = 'borrow',
  Repay = 'repay',
}

export interface IEarnWithdrawActionIcon {
  type: EStakingActionType.Withdraw;
  disabled: boolean;
  text: IEarnText;
  data: {
    balance: string;
    token: IEarnToken;
  };
}

export interface IEarnWithdrawOrderActionIcon {
  type: EStakingActionType.WithdrawOrder;
  disabled: boolean;
  text: IEarnText;
  data?: {
    text: IEarnText;
  };
}

export interface IEarnCancelWithdrawalActionIcon {
  type: EStakingActionType.CancelWithdrawal;
  disabled: boolean;
  text: IEarnText;
  data?: {
    balance?: string;
    token?: {
      price: string;
      info: IEarnToken;
    };
  };
}

export interface IEarnBorrowActionData {
  type: 'borrow';
  disabled: boolean;
  text: IEarnText;
  data?: {
    balance: string;
    token?: {
      info: IEarnToken;
      price: string;
    };
  };
}

export interface IEarnRepayActionData {
  type: 'repay';
  disabled: boolean;
  text: IEarnText;
  data: {
    balance: string;
    maxBalance?: string;
    token?: {
      info: IEarnToken;
      price: string;
    };
  };
}

export enum EManagePageActionType {
  Buy = 'buy',
  Sell = 'sell',
  SellEarly = 'sell_early',
  Redeem = 'redeem',
}

export type IEarnManagePageActionType =
  | EManagePageActionType
  | EStakingActionType
  | (string & {});

export interface IEarnManagePageActionData {
  type: IEarnManagePageActionType;
  disabled: boolean;
  text?: IEarnText;
  data?: {
    balance?: string;
    reserveAddress?: string;
    token?: {
      info: IEarnToken;
      price: string;
    };
  };
}

export interface IEarnManagePageSwapActions {
  payButton?: IEarnManagePageActionData;
  receiveButton?: IEarnManagePageActionData;
}

export interface IEarnDepositActionData {
  type: 'deposit';
  disabled: boolean;
  text: IEarnText;
  data?: {
    balance: string;
    token?: {
      info: IEarnToken;
      price: string;
    };
  };
}

export interface IEarnSupplyActionData {
  type: 'supply';
  disabled: boolean;
  text: IEarnText;
  data?: {
    balance: string;
    maxBalance?: string;
    token?: {
      info: IEarnToken;
      price: string;
    };
  };
}

export interface IEarnWithdrawActionData {
  type: 'withdraw' | 'withdrawOrder' | 'cancelWithdrawal';
  disabled: boolean;
  text: IEarnText;
  data?: {
    balance?: string;
    token?: {
      info: IEarnToken;
      price: string;
    };
    text?: IEarnText;
  };
}

export interface IEarnDelegateActionData {
  type: 'delegate';
  disabled: boolean;
  text: IEarnText;
  data?: IEarnConfirmDialogData;
}

export interface IEarnUndelegateActionData {
  type: 'undelegate';
  disabled: boolean;
  text: IEarnText;
  data?: IEarnConfirmDialogData;
}

export interface IEarnSelectOption {
  value: string;
  label: IEarnText;
  description?: IEarnText;
  disabled?: boolean;
  extra?: Record<string, unknown>;
}

export interface IEarnSelectField {
  type: 'select';
  key: string;
  title?: IEarnText;
  description?: IEarnText;
  tooltip?: IEarnTooltip;
  select: {
    title?: IEarnText;
    description?: IEarnText;
    options: IEarnSelectOption[];
    defaultValue?: string;
  };
}

export interface IEarnManagePageResponse {
  buy?: IEarnManagePageSwapActions;
  sell?: IEarnManagePageSwapActions;
  supply?: IEarnSupplyActionData;
  borrow?: IEarnBorrowActionData;
  repay?: IEarnRepayActionData;
  debt?: IEarnManagePageActionData;
  collateral?: IEarnManagePageActionData;
  needsSetupLut?: boolean;
  deposit?: IEarnDepositActionData;
  withdraw?: IEarnWithdrawActionData;
  receive?: IEarnReceiveActionIcon;
  trade?: IEarnTradeActionIcon;
  history?: IEarnHistoryActionIcon;
  activate?: IEarnActivateActionIcon;
  delegate?: IEarnDelegateActionData;
  undelegate?: IEarnUndelegateActionData;
  riskNoticeDialog?: IEarnRiskNoticeDialog;
  ongoingValidator?: IEarnSelectField;
  tooltip?: IEarnTooltip;
  approve?: {
    allowance?: string;
    approveType?: string;
    approveAsset?: string;
    approveTarget?: string;
  };
  approveAsset?: string;
  approveTarget?: string;
  borrowAllowance?: string;
  withdrawApprove?: IEarnWithdrawApproveInfo;
  nums?: {
    overflow?: string;
    minStakeAmount?: string;
    minUnstakeAmount?: string;
    maxUnstakeAmount?: string;
    minTransactionFee?: string;
    claimable?: string;
    remainingCap?: string;
    maturity?: IEarnText;
    protocolInputDecimals?: number;
  };
  alerts?: IEarnAlert[];
  alertsStake?: IEarnAlert[];
  alertsWithdraw?: IEarnAlert[];
  alertsHolding?: IEarnAlert[];
  holdings?: {
    tags: IStakeBadgeTag[];
    title: IEarnText;
    description: IEarnText;
    token: {
      address: string;
      name: string;
      symbol: string;
      decimals: number;
      logoURI: string;
      networkId: string;
    };
    network: {
      networkId: string;
      network: string;
      name: string;
      logoURI: string;
      symbol: string;
      decimals: number;
      indexerSupported: boolean;
      fallbackSupported: boolean;
      nativeTokenAddress: string;
    };
  };
}

export type IEarnDetailActions =
  | IEarnDepositActionIcon
  | IEarnManageActionIcon
  | IEarnWithdrawActionIcon
  | IEarnHistoryActionIcon
  | IEarnWithdrawOrderActionIcon
  | IEarnCancelWithdrawalActionIcon
  | IEarnClaimWithKycActionIcon
  | IEarnActivateActionIcon
  | IEarnReceiveActionIcon
  | IEarnTradeActionIcon;

export interface IEarnAlert {
  alert: string;
  key?: ESpotlightTour;
  badge: IBadgeType;
  button?: IEarnAlertButton;
}

export interface IEarnRiskNoticeDialog {
  title: IEarnText;
  description: IEarnText;
  checkboxes: IEarnText[];
}

/** Promo banner above the vault detail page. Configured in the back office
 * (Earn -> Banner, placement "detail") and matched per provider/network/vault. */
export interface IEarnDetailPageBanner {
  bannerId: string;
  /** the banner's own light/dark preference; the app follows its own theme and
   * ignores this, kept so the field is not silently dropped */
  theme?: string;
  icon: string;
  title: string;
  description?: string;
  /** campaign end, ms. The countdown next to the title is computed client-side */
  endTime: number;
  href: string;
  hrefType: 'external' | 'internal';
}

export interface IEarnBonusProgress {
  status: 'earning' | 'waiting' | 'paying' | 'paid';
  title: string;
  bonus: { amount: string; symbol: string };
  isEstimated: boolean;
  payoutAt: number;
  deposits: {
    amount: string;
    symbol: string;
    depositedAt: number;
    maturesAt: number;
  }[];
  paidAt?: number;
  txHash?: string;
}

/** One part of a vault page fact that breaks down, e.g. a collateral coin */
export type IEarnDetailFactItem = {
  title: IEarnText;
  logoURI?: string;
  /** The part's share of the whole in percent, e.g. "42.5" */
  share?: string;
};

/** A vault page fact, configured on the server (B10) */
export type IEarnDetailFact = {
  /** stable identity, e.g. 'withdraw' for the exit fact */
  key: string;
  title: IEarnText;
  value: IEarnText;
  /**
   * The parts behind the value, e.g. the coins borrowers put up and each
   * one's share of the lent asset; pointing at the fact lists them (P217)
   */
  items?: IEarnDetailFactItem[];
};

export interface IStakeEarnDetail {
  activityBanner?: IEarnDetailPageBanner;
  /** Account-scoped, across the campaign's vaults. All timestamps are Unix ms. */
  bonusProgress?: IEarnBonusProgress;
  // Max decimal places allowed for amount input (UI restriction)
  // If undefined, defaults to token decimals
  protocolInputDecimals?: number;
  maturity?: {
    date: string;
    daysRemaining: string;
    isMatured: boolean;
  };
  protection?: {
    title: IEarnText;
    items: {
      title: IEarnText;
      description: IEarnText;
      icon: IEarnIcon;
      actionButton?: IEarnLinkActionIcon;
      list?: {
        title: IEarnText;
        description?: IEarnText;
        icon: IEarnIcon;
      }[];
    }[];
  };
  actions?: IEarnDetailActions[];
  subscriptionValue?: ISubscriptionValue;
  platformBonus?: IEarnPlatformBonus;
  tags?: IStakeBadgeTag[];
  protocol?: IProtocolInfo;
  withdrawApprove?: IEarnWithdrawApproveInfo;
  protocolInfo?: IEarnProtocolIntroInfo | IEarnProtocolIntroItem[];
  /**
   * Phone-only Portfolio tab read model. Grouped by whether the user has to
   * claim, not by where the reward came from.
   */
  mobilePortfolio?: {
    asOf: number;
    capabilities: {
      portfolio: boolean;
      rewardBreakdown: boolean;
      claim: boolean;
      redeem: boolean;
    };
    hasPosition: boolean;
    summary?: { items: IEarnGridItem[] };
    groups: {
      // Two sections per design; the reward stage lives on the row instead of
      // splitting rewards into one section per stage.
      key: 'balance' | 'rewards';
      title: IEarnText;
      items: (Omit<
        NonNullable<IStakeEarnDetail['portfolios']>['items'][0],
        'badge'
      > & {
        // Optional here, unlike the wide-layout portfolio row: only the reward
        // stages the user cannot act on carry one.
        badge?: IEarnBadge;
        status?: 'claimable' | 'pending' | 'distributed';
        /** the balance row the page's Redeem action applies to */
        redeemable?: boolean;
        txHash?: string;
        distributedAt?: number;
        availableAt?: number;
      })[];
    }[];
  };
  /**
   * Phone-only Info tab blocks. `intro` stays untouched because desktop, web
   * and iPad all render it; this is a separate additive copy.
   */
  mobileInfo?: {
    productInfo?: { title: IEarnText; items: IEarnGridItem[] };
    tokenInfo?: { title: IEarnText; items: IEarnGridItem[] };
  };
  countDownAlert?: {
    title?: IEarnText;
    description: IEarnText;
    icon?: IEarnIcon;
    button?: IEarnActionIcon;
    startTime: number;
    endTime: number;
  };
  apyDetail?: {
    type: 'default';
    token: {
      info: IEarnToken;
      price: string;
    };
    fiatValue: string;
    formattedValue: string;
    title: IEarnText;
    description?: IEarnText;
    badge: IEarnBadge;
    tooltip?: IEarnTooltip;
    button?: IEarnActionIcon;
  };
  intro?: {
    title: IEarnText;
    description?: IEarnText;
    items: IEarnGridItem[];
    tooltip?: IEarnTooltip;
  };
  /** the vault's own name (B10), ahead of the route's */
  vaultName?: string;
  /** the facts strip, when configured (B10) */
  facts?: IEarnDetailFact[];
  rules?: {
    title: IEarnText;
    items: IEarnGridItem[];
    chart?: {
      currentRate: number;
      remainingDays: number;
      targetRate: number;
      accountingSymbol: string;
      ptSymbol: string;
      description?: string;
    };
  };
  performance?: {
    title: IEarnText;
    items: IEarnGridItem[];
  };
  portfolios?: {
    title: IEarnText;
    items: {
      type: 'default';
      token: {
        info: IEarnToken;
        price: string;
      };
      fiatValue: string;
      formattedValue: string;
      title: IEarnText;
      description?: IEarnText;
      badge: IEarnBadge;
      tooltip?: IEarnTooltip;
      buttons?: IEarnActionIcon[];
    }[];
    button?: IEarnPortfolioActionIcon;
  };
  timeline?: {
    title: IEarnText;
    step: number;
    items: {
      title: IEarnText;
      description: IEarnText;
    }[];
  };
  rewards?: IRewards;
  risk?: IEarnRisk;
  profit?: IEarnProfit;
  provider?: {
    title: IEarnText;
    items: IEarnGridItem[];
  };
  alerts?: string[];
  alertsV2?: IEarnAlert[];
  faqs?: {
    title: IEarnText;
    items: IEarnFAQItem[];
  };
  // 协议 Tips (OK-58972，dashboard 配置)：数组序即展示序；
  // 单条直显无 View All；多条外显 showDefault 那条（无则第一条）
  protocolTips?: {
    tips: {
      title: IEarnText;
      description: IEarnText;
      showDefault?: boolean;
    }[];
  };
  extras?: {
    title: IEarnText;
    items: IEarnGridItem[];
  }[];
  nums?: {
    overflow: string;
    minUnstakeAmount: string;
    maxUnstakeAmount: string;
    minTransactionFee: string;
    claimable: string;
    remainingCap: string;
    maturity?: IEarnText;
  };
  managers?: {
    items: {
      title: IEarnText;
      description: IEarnText;
      logoURI: string;
    }[];
  };
  statement?: {
    icon: IEarnIcon;
    title: IEarnText;
    items: {
      title: IEarnText;
    }[];
    buttons: {
      type: 'close' | 'link';
      text: IEarnText;
      disabled: boolean;
      data?: {
        icon?: IEarnIcon;
        link?: string;
      };
    }[];
  };
  riskNoticeDialog?: Record<string, IEarnRiskNoticeDialog>;
}

export interface IEarnProvider {
  name: string;
  vault: string;
  logoURI: string;
  approveType?: string;
}

export type IEarnTransactionTip = {
  type: string;
  text: IEarnText;
  // Optional second line rendered below `text` (e.g. Spark liquidity-request
  // banner: title on `text`, subtitle on `description`).
  description?: IEarnText;
  button?: IEarnActionIcon;
};

export interface IStakeTransactionConfirmation {
  title?: IEarnText;
  tooltip?: IEarnTooltip;
  protocolTips?: IStakeEarnDetail['protocolTips'];
  apyDetail?: IStakeEarnDetail['apyDetail'];
  effectiveApy?: string | number;
  platformBonus?: IEarnPlatformBonus;
  rewards?: Array<{
    title: IEarnText;
    description: IEarnText;
    tooltip?: IEarnTooltip;
  }>;
  receive?: {
    title: IEarnText;
    description: IEarnText;
    tooltip?: IEarnTooltip;
  };
  // Server-driven "Available liquidity" row (e.g. Bitway withdraw: instant
  // withdrawal is capped by the flash pool balance; amounts above it must go
  // through the queued path). Rendered like `receive` when present.
  availableLiquidity?: {
    title: IEarnText;
    description: IEarnText;
    tooltip?: IEarnTooltip;
  };
  transactionDetails?: {
    type: string;
    text?: IEarnText;
    disabled?: boolean;
    data?: {
      transactionDetails?: Array<{
        title: IEarnText;
        description?: IEarnText;
        current?: {
          title: IEarnText;
          description?: IEarnText;
        };
        latest?: {
          title: IEarnText;
          description?: IEarnText;
        };
        tooltip?: IEarnTooltip;
        button?: IEarnActionIcon;
      }>;
      swapRoute?: Array<{
        token: {
          decimals: number;
          address: string;
          symbol: string;
          logoURI: string;
        };
        connector?: {
          text: IEarnText;
          priceImpact?: string;
        };
      }>;
    };
  };
  withdrawPath?: {
    type: string;
    text?: IEarnText;
    disabled?: boolean;
    data?: {
      confirmBoxes?: Array<{
        title: IEarnText;
        description: IEarnText;
        subtitle?: IEarnText;
        subtitleDescription?: IEarnText;
        withdrawType?: IEarnWithdrawType;
        disabled?: boolean;
        tip?: IEarnTransactionTip;
      }>;
      tip?: IEarnTransactionTip;
    };
  };
  tip?: IEarnTransactionTip;
}

export type IStakeProtocolDetails = {
  staked: string;
  stakedFiatValue: string;
  available: string;
  active?: string;
  pendingInactive?: string;
  pendingActive?: string;
  claimable?: string;
  rewards?: string;
  earnings24h?: string;
  totalRewardAmount?: string;
  provider: IStakeProviderInfo;
  totalStaked?: string;
  totalStakedFiatValue?: string;
  stakingCap?: string;
  token: IEarnTokenItem;
  network?: {
    networkId?: string;
    name: string;
    logoURI?: string;
  };
  buttons?: Partial<Record<string, boolean>> & {
    addInviteCode?: boolean;
  };
  updateFrequency: string;
  rewardToken: string;
  approveTarget?: string;
  earnHistoryEnable?: boolean;
  pendingActivatePeriod?: string | number;
  unstakingPeriod?: number;
  overflow?: string;
  rewardNum?: IEarnRewardNum;
  rewardAssets?: Record<string, IEarnTokenItem>;
  waitingRebateRewardAmount?: string;
  totalRebateRewardAmount?: string;

  // falcon
  preStaked?: boolean; // pre stake usdf user
  hasRegister?: boolean; // register falcon user
  preStakeActive?: string; // pre stake portfolio, user staked usdf before event end time
  formalActive?: string; // formal stake portfolio, user staked usdf after event end time
};

export enum EStakeProtocolGroupEnum {
  Available = 'available',
  WithdrawOnly = 'withdrawOnly',
  Deposited = 'deposited',
  Unavailable = 'unavailable',
}

export enum EBorrowActionsEnum {
  Supply = 'supply',
  Withdraw = 'withdraw',
  Borrow = 'borrow',
  Repay = 'repay',
}

export enum EBorrowProviderEnum {
  Kamino = 'kamino',
  Aave = 'aave',
  MorphoMarket = 'morpho-market',
}

export type IStakeProtocolListItem = {
  // In the full-list (no symbol) case the server tags each row with its symbol (6.6.0+)
  symbol?: string;
  /**
   * Server-supplied display relabel of `symbol`. Absent for almost every
   * token. Render it via earnUtils.getDisplaySymbol; never use it as a
   * lookup key, request param or route segment.
   */
  displaySymbol?: string;

  provider: IStakeProviderInfo & {
    group: EStakeProtocolGroupEnum;
    category?: string | null;
    description?: string;
    maturity?: string | null;
    daysRemaining?: string | null;
    vaultName?: string;
    tvl?: string;
    badges?: Array<{
      tagKey?: string;
      badgeType: IBadgeType;
      tag: string;
    }>;
    /** How funds come back out (G5.25); absent until the server sends it */
    withdrawal?: {
      kind: 'instant' | 'queue' | 'unbonding';
      waitSeconds?: number;
    };
  };
  network: {
    networkId: string;
    name: string;
    logoURI: string;
  };
  isEarning: boolean;
  aprInfo?: IEarnAvailableAssetAprInfo;
  tvl?: IEarnText;
};

export type IRewardApys = {
  // Base rates
  rate?: string;
  netApy?: string;
  performanceFee: string;

  // Time-based APYs
  dailyApy?: string;
  dailyNetApy?: string;
  weeklyNetApy?: string;
  monthlyNetApy?: string;
  weeklyNetApyWithoutFee?: string;

  // falcon
  airdrop?: string;
  fixed?: string;

  // Token rewards
  rewards: Record<string, string>;

  // rebate reward
  rebateReward: string;
};

export type IBabylonPortfolioStatus =
  | 'active'
  | 'withdraw_requested'
  | 'claimable'
  | 'claimed'
  | 'local_pending_activation'; // local_pending_activation created by client side ;

export type IBabylonPortfolioItem = {
  txId: string;
  status: IBabylonPortfolioStatus;
  amount: string;
  fiatValue: string;
  startTime?: number;
  endTime?: number;
  lockBlocks: number;
  isOverflow: string;
};

export type IClaimableListItemExtra = {
  disabled?: boolean;
  badge?: {
    badgeType: IBadgeType;
    tag: string;
  };
  /**
   * ms, unlike IClaimableListItem.timestamp (seconds): a stake still
   * activating, listed disabled, starts earning then (B3)
   */
  activatesAt?: number;
};

export type IClaimableListItem = {
  id: string;
  amount: string;
  /** Request submission time, in Unix seconds. */
  timestamp?: number;
  fiatValue?: string;
  isPending?: boolean;
  babylonExtra?: IBabylonPortfolioItem;
  extra?: IClaimableListItemExtra;
};

/**
 * Approval a claim needs before its transaction (OK-61790, Unitas USDu): the
 * claimed USDu is converted back to USDT by the protocol afterwards, so the
 * server asks for an allowance of the claimed amount up front.
 */
export type IClaimApproveInfo = {
  approveType: EApproveType;
  approveTarget: string;
  tokenAddress: string;
  symbol: string;
  decimals: number;
};

/**
 * Server-executed step that follows a claim (OK-61790, Unitas USDu). Once the
 * claim transaction is mined the client asks for the claim again with this
 * identity; the server converts the claimed USDu back to USDT itself and
 * answers with an order to poll instead of a transaction to sign. The list
 * item whose id equals this identity is that step on its own, offered when an
 * earlier conversion did not go through.
 */
export type IClaimFollowUpInfo = {
  identity: string;
};

export type IClaimableListResponse = {
  token: IToken;
  network?: {
    networkId: string;
    name: string;
    logoURI: string;
  };
  items: IClaimableListItem[];
  description?: {
    text: string;
  };
  claimApprove?: IClaimApproveInfo;
  claimFollowUp?: IClaimFollowUpInfo;
};

export interface IEarnAccountToken {
  orderIndex: number;
  networkId: string;
  name: string;
  symbol: string;
  /**
   * Server-supplied display relabel of `symbol`. Absent for almost every
   * token. Render it via earnUtils.getDisplaySymbol; never use it as a
   * lookup key, request param or route segment.
   */
  displaySymbol?: string;
  logoURI: string;
  aprWithoutFee: string;
  profit: string;
  balance: string;
  balanceParsed: string;
  address: string;
  price: string;
  rewardUnit: IEarnRewardUnit;
}

export type IEarnAccountResponse = {
  claimableNum: number;
  totalFiatValue: string;
  earnings24h: string;
  tokens: IEarnAccountToken[];
  canClaim: boolean;
};

export type IEarnAccount = {
  tokens: IEarnAccountToken[];
  networkId: string;
  accountAddress: string;
  publicKey?: string;
};

export type IEarnAccountTokenResponse = {
  portfolioAccountScope?: string;
  hasClaimableAssets?: boolean;
  totalFiatValue?: string;
  earnings24h?: string;
  accounts: IEarnAccount[];
  isOverviewLoaded?: boolean;
};

export type IEarnRewardUnit = 'APY' | 'APR';
export type IAvailableAsset = IEarnAvailableAsset & {
  descriptions?: IEarnText[];
  networks?: Array<{
    networkId: string;
    name: string;
    logoURI: string;
  }>;
};

export type IRecommendAsset = {
  name: string;
  symbol: string;
  /**
   * Server-supplied display relabel of `symbol`. Absent for almost every
   * token. Render it via earnUtils.getDisplaySymbol; never use it as a
   * lookup key, request param or route segment.
   */
  displaySymbol?: string;
  logoURI: string;
  protocols: Array<{
    networkId: string;
    provider: string;
    vault?: string;
  }>;
  aprWithoutFee: string;
  aprInfo: IEarnAvailableAssetAprInfo;
  rewardUnit?: IEarnAvailableAsset['rewardUnit'];
  minAprInfo?: IEarnAvailableAssetAprRangeInfo;
  maxAprInfo?: IEarnAvailableAssetAprRangeInfo;
  bgColor: ColorTokens;
  available: {
    text: string;
    color: ColorTokens;
  };
  isRecommended: boolean;
  isPinedRecommend: boolean;
  badges: Array<{
    badgeType: IBadgeType;
    /** display text only; never matched on */
    tag: string;
    /** stable identity, e.g. 'earn_bonus' (B9) */
    tagKey?: string;
  }>;
};

export interface IEarnAtomData {
  earnAccount?: Record<string, IEarnAccountTokenResponse>;
  availableAssetsByType?: Record<string, IAvailableAsset[]>;
  recommendedTokens?: IRecommendAsset[];
  recommendedTokensScope?: string;
  refreshTrigger?: number;
}

export type IGetPortfolioParams = {
  networkId: string;
  accountId: string;
  provider: string;
  symbol: string;
};

export interface IInvestmentTokenInfo {
  uniqueKey: string;
  address: string;
  decimals: number;
  isNative: boolean;
  logoURI: string;
  name: string;
  symbol: string;
  totalSupply: string;
  riskLevel: number;
  networkId: string;
}

export type IEarnRewardNum = Record<
  string,
  {
    claimableNow: string;
    claimableNext: string;
  }
>;

export interface IInvestment {
  active: string;
  claimable: string;
  overflow: string;
  staked: string;
  stakedFiatValue: string;
  tokenInfo: IInvestmentTokenInfo;
  rewardNum?: IEarnRewardNum;
  rewards?: string;
  vault?: string;
  vaultName?: string;
  networkInfo?: {
    logoURI: string;
  };
}

export interface IEarnInvestmentItem {
  name: string;
  logoURI: string;
  investment: IInvestment[];
}

/**
 * Server-classified meaning of a status / reward row on the investment
 * detail (6.6.x+ earn service, OK-61377). Absent on older servers and on the
 * rows the server does not classify (Pendle PT, Babylon overflow, ...).
 */
export type IEarnInvestmentRowKind =
  | 'active'
  | 'pendingActivation'
  | 'unstaking'
  | 'claimablePrincipal'
  | 'reward'
  /** a reward the user cannot claim by itself yet: accruing, or settled with the principal */
  | 'pendingReward'
  /** the part of the principal deposited through OneKey, the only part a campaign bonus is paid on */
  | 'effectiveDeposit';

export type IEarnInvestmentRowFacts = {
  kind?: IEarnInvestmentRowKind;
  /** token units */
  amount?: string;
  /** request currency */
  fiatValue?: string;
  /** ms; unstaking rows whose provider knows when the funds free up */
  unlockAt?: number;
  /** ms; Pending activation rows whose provider knows when the stake starts earning */
  activatesAt?: number;
};

/** Dashboard-set protocol classification; both optional on legacy docs. */
export type IEarnProtocolCategory =
  | 'simpleEarn'
  | 'fixedRate'
  | 'staking'
  | 'lending';
export type IEarnProtocolType = 'native' | 'liquid' | 'lending';

export interface IEarnInvestmentItemV2 {
  totalFiatValue: string;
  earnings24hFiatValue: string;
  totalFiatValueUsd?: string;
  /**
   * Fiat of the reward rows that are yield and claimable now (6.6.x+ earn
   * service). Only present when such a row exists; principal-only protocols
   * never send it.
   */
  rewardsFiatValue?: string;
  netPnl?: IEarnText;
  netPnlFiatValue?: IEarnText;
  protocol: {
    networkId?: string;
    provider?: string;
    symbol?: string;
    vault?: string;
    vaultName?: string;
    /**
     * Server passes these through as stored (6.6.x+ earn service). The phone
     * positions page groups rows by category; absent on older servers and on
     * legacy protocol docs, in which case the row renders without a badge.
     */
    category?: IEarnProtocolCategory;
    type?: IEarnProtocolType;
    providerDetail: {
      code: string;
      name: string;
      logoURI: string;
    };
  };
  assets: {
    token: {
      info: {
        symbol: string;
        logoURI: string;
      };
    };
    deposit: {
      title: IEarnText;
      description: IEarnText;
    };
    earnings24h: {
      title: IEarnText;
      description?: IEarnText;
    };
    totalReward?: {
      title: IEarnText;
      description: IEarnText;
    };
    rewardAssets: ({
      title: IEarnText;
      tooltip?: IEarnTooltip;
      button?:
        | IEarnClaimActionIcon
        | IEarnClaimWithKycActionIcon
        | IEarnListaCheckActionIcon;
      swapButton?: IEarnManagePageSwapActions;
      badge?: IEarnBadge;
      key?: string;
      description: IEarnText;
    } & IEarnInvestmentRowFacts)[];
    assetsStatus: ({
      title: IEarnText;
      description: IEarnText;
      tooltip?: IEarnTooltip;
      button?: IEarnActionIcon;
      swapButton?: IEarnManagePageSwapActions;
      badge?: IEarnBadge;
      key?: string;
    } & IEarnInvestmentRowFacts)[];
    buttons: {
      type: string;
      text: IEarnText;
      disabled: boolean;
      data?: Record<string, unknown>;
    }[];
  }[];
  network: {
    networkId: string;
    name: string;
    logoURI: string;
  };
}

export interface IEarnAirdropInvestmentItemV2 {
  totalFiatValue: string;
  protocol: {
    vault?: string;
    vaultName?: string;
    providerDetail: {
      code: string;
      name: string;
      logoURI: string;
    };
  };
  assets: {
    token: {
      info: {
        address?: string;
        symbol: string;
        logoURI: string;
      };
    };
    // The airdrop detail classifies its rows the same way (kind, amount, fiatValue)
    airdropAssets: ({
      title: IEarnText;
      tooltip: IEarnTooltip;
      button: IEarnClaimActionIcon | IEarnListaCheckActionIcon;
      claimType?: IEarnClaimType;
      description: IEarnText;
      swapButton?: IEarnManagePageSwapActions;
      badge?: IEarnBadge;
      key?: string;
    } & IEarnInvestmentRowFacts)[];
  }[];
  network: {
    networkId: string;
    name: string;
    logoURI: string;
  };
}

export type IEarnPortfolioAsset = IEarnInvestmentItemV2['assets'][number] & {
  // Metadata containing protocol and network information for this asset
  metadata: {
    protocol: IEarnInvestmentItemV2['protocol'];
    network: IEarnInvestmentItemV2['network'];
    fiatValue?: string;
    fiatValueUsd?: string;
    netPnl?: IEarnText;
    netPnlFiatValue?: IEarnText;
  };
};

export type IEarnPortfolioClaimSymbolStatus =
  | 'matched'
  | 'ambiguous'
  | 'unmatched';

export type IEarnPortfolioAirdropAsset =
  IEarnAirdropInvestmentItemV2['assets'][number] & {
    /** This account's last read for this source failed; retain the row for display only. */
    readOnly?: boolean;
    // Metadata containing protocol and network information for this airdrop asset
    metadata: {
      protocol: IEarnAirdropInvestmentItemV2['protocol'] & {
        claimSymbol?: string;
        claimSymbolStatus?: IEarnPortfolioClaimSymbolStatus;
      };
      network: IEarnAirdropInvestmentItemV2['network'];
    };
  };

export type IEarnPortfolioInvestment = Omit<IEarnInvestmentItemV2, 'assets'> & {
  assets: IEarnPortfolioAsset[]; // Only normal type assets
  airdropAssets: IEarnPortfolioAirdropAsset[]; // Only airdrop type assets
  /**
   * Fiat value of the airdrop rows, kept apart from totalFiatValue (which
   * stays principal-only for the DeFi Assets figure). Summed on merge.
   */
  airdropFiatValue?: string;
};

/**
 * POST /earn/v1/rewards/portfolio — the phone positions page's Rewards tab.
 * Ledger rewards of the wallet's earn accounts across every protocol, one
 * stage per call. Mirrors server-service-earn rewards-portfolio.ts.
 */
export type IEarnRewardsPortfolioStage =
  | 'claimable'
  | 'pending'
  | 'distributed';

export type IEarnRewardsPortfolioItem = Omit<
  NonNullable<
    IStakeEarnDetail['mobilePortfolio']
  >['groups'][number]['items'][number],
  'status'
> & {
  status?: IEarnRewardsPortfolioStage | 'claiming';
  stage: IEarnRewardsPortfolioStage;
  /** the vault that earned it, when the provider funds pools separately */
  vault?: string;
};

export type IEarnRewardsPortfolioGroup = {
  provider: string;
  providerName: string;
  providerLogoURI?: string;
  networkId: string;
  total: {
    fiatValue: string;
    /** present only when every row of the group is the same token */
    amount?: string;
    symbol?: string;
  };
  items: IEarnRewardsPortfolioItem[];
};

export type IEarnRewardsPortfolioResponse = {
  asOf: number;
  stage: IEarnRewardsPortfolioStage;
  /**
   * Ledger-only fiat totals over the full account set, regardless of stage
   * or paging. `rewards` = claimable + pending; the page adds the protocol
   * rewards it already holds from the investment detail.
   */
  totals: { claimable: string; pending: string; rewards: string };
  groups: IEarnRewardsPortfolioGroup[];
  /** present when more groups follow; pass back as-is */
  cursor?: string;
};

export interface IEarnFAQListItem {
  question: string;
  answer: string;
}
export type IEarnFAQList = IEarnFAQListItem[];

export type IEarnEstimateAction = 'stake' | 'unstake' | 'claim' | 'approve';

export type IEarnUnbondingDelegationListItem = {
  amount: string;
  timestampLeft: number;
};

export type IEarnUnbondingDelegationList = IEarnUnbondingDelegationListItem[];

/**
 * Who pays an action's network fee, as estimate-fee reports it (WAYS-05).
 * The confirm page stays the authority; the form only reads it.
 */
export type IEarnSponsorInfo = {
  sponsored: boolean;
  payer: IGasPayer;
  sponsorName?: string;
  /** why not sponsored, e.g. 'member_required' */
  reason?: string;
  /** the approval signed before the action is sponsored too */
  coversApproval?: boolean;
};

/** GET /earn/v1/sponsor/eligibility's actions (B8) */
export type IEarnSponsorAction =
  | 'deposit'
  | 'withdraw'
  | 'claim'
  | 'supply'
  | 'borrow'
  | 'repay'
  | 'approve';

/**
 * Whether an action would be sponsored, read before an amount is known (B8):
 * the deposit guide's step count only; the form reads estimate-fee's sponsor.
 */
export type IEarnSponsorEligibility = {
  sponsored: boolean;
  payer: IGasPayer;
  reason?: string;
  coversApproval?: boolean;
  /** ms */
  expiresAt: number;
  /** the estimate at signing honours it until expiresAt */
  policyId: string;
};

export type IEarnEstimateFeeResp = {
  coverFeeDays?: string;
  coverFeeSeconds?: string;
  feeFiatValue: string;
  token?: {
    balance: string;
    balanceParsed: string;
    fiatValue: string;
    price: string;
    price24h: string;
    info: IToken;
  };
  /** absent or malformed: the server said nothing about sponsorship */
  sponsor?: IEarnSponsorInfo;
};

/** GET /earn/v1/withdraw/ways (B17): a withdraw way, read before an amount */
export type IEarnWithdrawWay = {
  withdrawType: Extract<IEarnWithdrawType, 'instant' | 'queued'>;
  /** fraction of the amount withdrawn, 0-1: '0.005' is 0.5% */
  feeRate?: string;
  waitSeconds?: number;
  /** token units the vault can pay out now */
  availableLiquidity?: string;
  disabled?: boolean;
  /** server-worded, shown when disabled */
  reason?: string;
};

export interface IEarnBabylonTrackingItem {
  txId: string;
  action: 'stake' | 'claim';
  createAt: number;
  accountId: string;
  networkId: string;
  amount: string;
  minStakeTerm?: number;
}

export interface IBuildPermit2ApproveSignDataParams {
  networkId: string;
  provider: string;
  symbol: string;
  accountAddress: string;
  amount?: string;
  // Morpho: vault is required
  vault?: string;
  // Stakefish: action is required, identity required for unstake
  action?: 'stake' | 'unstake';
  identity?: string;
}

export interface IEarnPermit2ApproveSignData {
  domain: {
    name: string;
    version: string;
    chainId: number;
    verifyingContract: string;
  };
  message: {
    owner?: string;
    spender: string;
    value?: string;
    nonce: string;
    deadline?: string;
    holder?: string; // DAI permit
    allowed?: boolean;
    expiry?: string; // dai
  };
  primaryType: string;
  types: {
    EIP712Domain: {
      name: string;
      type: string;
    }[];
    Permit: {
      name: string;
      type: string;
    }[];
  };
}

export interface IBuildRegisterSignMessageParams {
  networkId: string;
  provider: string;
  symbol: string;
  accountAddress: string;
  // Stakefish: action is required, amount required for stake, identity required for unstake
  action?: 'stake' | 'unstake';
  amount?: string;
  identity?: string;
}

export interface IEarnRegisterSignMessageResponse {
  expiredAt: string;
  message: string;
  toast?: IEarnToast;
}

export interface IEarnVerifyRegisterSignMessageResponse {
  result: boolean;
  toast?: IEarnToast;
}

export interface IVerifyRegisterSignMessageParams extends IBuildRegisterSignMessageParams {
  signature: string;
  message: string;
}

export type IApproveConfirmFnParams = {
  amount: string;
  approveType?: EApproveType;
  permitSignature?: string;
  unsignedMessage?: IEarnPermit2ApproveSignData;
  // Stakefish: original message for permit signature
  message?: string;
  effectiveApy?: string | number;
  // Stakefish ETH validator
  validatorPubkey?: string;
  stakeType?: IEarnStakeType;
  onWrapStateChange?: (state: 'submitted' | 'failed' | 'unknown') => void;
  onStepChange?: (
    step: number,
    options?: { shouldShowPostWrapApproveStep?: boolean },
  ) => void;
};

export interface IEarnSummary {
  icon: IEarnIcon;
  title: IEarnText;
  alerts?: IEarnAlert[];
  items: {
    title: IEarnText;
    description: IEarnText;
    tooltip?: IEarnTooltip;
    button?: IEarnActionIcon;
  }[];
}

export interface IEarnSummaryV2 {
  title: IEarnText;
  description: IEarnText;
  distributed: {
    title: IEarnText;
    token: IEarnToken;
    button: IEarnHistoryActionIcon;
    /** Token quantity at full precision. Absent on older responses. */
    amount?: string | null;
    /** USD value. Null when the server has no price. Absent on older responses. */
    usdValue?: string | null;
  }[];
  undistributed: {
    title: IEarnText;
    description: IEarnText;
    token: IEarnToken;
    /** Token quantity at full precision. Absent on older responses. */
    amount?: string | null;
    /** USD value. Null when the server has no price. Absent on older responses. */
    usdValue?: string | null;
  }[];
}

export type IStakeBlockRegionResponse =
  | {
      isBlockedRegion: true;
      countryCode: string;
      notification: {
        icon: {
          icon: IKeyOfIcons;
        };
        title: {
          text: string;
        };
        description: {
          text: string;
        };
      };
    }
  | {
      isBlockedRegion: false;
      countryCode: string;
    };

/** Second chart line color: a protocol-owned reward is blue, anything that
 * includes a platform campaign is orange. Resolved by the server. */
export type IExtraApyKind = 'campaign' | 'reward';

export interface IApyHistoryItem {
  apy: string;
  timestamp: number;
  /** campaign boost + protocol reward APYs, summed; absent when there is none */
  extraApy?: string;
  extraApyKind?: IExtraApyKind;
}

export type IBorrowApyHistoryItem = IApyHistoryItem;

export interface IApyHistoryResponse {
  code: number;
  message: string;
  data: IApyHistoryItem[];
  /** ms; with a range (B16): where the series starts when shorter than it */
  from?: number;
}

/** /earn/v1/apy/history's range parameter (B16) */
export type IEarnApyHistoryRange =
  | '1h'
  | '1d'
  | '1w'
  | '1m'
  | '3m'
  | '1y'
  | 'max';

export type IEarnApyHistoryForRange = {
  items: IApyHistoryItem[];
  /** set only when the server was asked for the range; absent: the full series */
  range?: IEarnApyHistoryRange;
  /** ms; the series' actual start when shorter than the range */
  from?: number;
};

export interface IUnderlyingApyHistoryItem {
  impliedApy: string;
  underlyingApy: string;
  timestamp: number;
}

export interface IUnderlyingApyHistoryData {
  results: IUnderlyingApyHistoryItem[];
  hasNonZeroUnderlyingApy: boolean;
}

export interface IUnderlyingApyHistoryResponse {
  code: number;
  message: string;
  data: IUnderlyingApyHistoryData;
}

export interface IBorrowNetwork {
  networkId: string;
  network: string;
  name: string;
  symbol: string;
  decimals: number;
  logoURI: string;
  indexerSupported: boolean;
  fallbackSupported: boolean;
  nativeTokenAddress: string;
  coingeckoPlatform: string;
  nativeTokenCoingeckoId: string;
}

/** A collateral and loan pair of a market at a 50% LTV (B15) */
export type IBorrowLoanPair = {
  collateralReserveAddress: string;
  borrowReserveAddress: string;
  /** percent, signed: what the collateral earns less what the loan costs */
  netApy: string;
  /** 0-1 */
  maxLtv: string;
};

export interface IBorrowMarketItem {
  provider: string;
  networkId: string;
  name: string;
  logoURI: string;
  marketAddress: string;
  network: Pick<IBorrowNetwork, 'networkId' | 'name' | 'logoURI'> &
    Record<string, unknown>;
  /** absent: the client works Net APY out itself */
  loanPairs?: IBorrowLoanPair[];
}

export interface IBorrowReserveRequestParams {
  provider: string;
  networkId: string;
  marketAddress: string;
  accountId?: string;
}

export interface IBorrowHealthFactor {
  healthFactor: {
    text: IEarnText;
    button?: IBorrowHealthFactorRiskDetail;
  };
  alerts?: IBorrowAlert[];
}

export interface IBorrowRewards {
  title: IEarnText;
  description: IEarnText;
  button: IEarnRewardsDetails;
}

export interface IBorrowAsset {
  reserveAddress: string;
  token: {
    address: string;
    name: string;
    symbol: string;
    decimals: number;
    logoURI: string;
  };
  canBeCollateral?: boolean;
  balance?: IBorrowBalance;
  walletBalance?: IBorrowBalance;
  available?: IBorrowBalance;
  borrowed?: IBorrowBalance;
  // Optional: the repay-action asset-list omits `supplied` (only the
  // withdraw/supply lists carry it), so callers must guard before deref.
  supplied?: IBorrowBalance;
  apyDetail?: IBorrowApy;
  platformBonusApy?: {
    title: IEarnText;
    logoURI?: string;
  };
}

export interface IBorrowAssetsList {
  assets: IBorrowAsset[];
}

export interface IBorrowFaqList {
  list: IEarnFAQList;
}

export interface IBorrowEstimateFee {
  feeFiatValue: string;
  coverFeeSeconds?: string;
  /** absent or malformed: the server said nothing about sponsorship */
  sponsor?: IEarnSponsorInfo;
}

/**
 * What Morpho still needs allowed before an action: its router to spend the
 * token, or to act for the account in every market on the network
 */
export type IBorrowCheckApproval =
  | { type: 'approve'; spender: string; token: string; amount: string }
  | { type: 'authorize'; spender: string };

export interface IBorrowCheckAmount {
  result: boolean;
  alerts: ICheckAmountAlert[];
  riskOfLiquidationAlert?: boolean;
  /** Morpho only */
  quote?: {
    approvals?: IBorrowCheckApproval[];
    /** With repayAll: the most the repayment may take, in the loan token */
    maxRepayAssets?: string;
    /** With repayAll: how long that holds, a time in seconds */
    deadline?: number;
  };
}

export interface IBorrowAlertButton {
  type: 'receive' | 'bridge' | string;
  text: IEarnText;
  disabled?: boolean;
}

export interface IBorrowAlert {
  title: IEarnText;
  description?: IEarnText;
  badge: IBadgeType;
  buttons?: IBorrowAlertButton[];
}

export interface IBorrowReservePairToken {
  reserveAddress: string;
  symbol: string;
  logoURI: string;
}

/** One market of a protocol whose markets are a pair each (Morpho) */
export interface IBorrowReservePair {
  marketAddress: string;
  /** "cbBTC / USDC · 86%" */
  marketName: string;
  collateral: IBorrowReservePairToken;
  loan: IBorrowReservePairToken;
  /** Whether Earn takes deposits of the loan token here */
  canSupply: boolean;
  /** Whether it lends against the collateral */
  canBorrow: boolean;
  borrowApy: string;
  liquidationLtv: string;
  /** With an account that owes in the market */
  healthFactorDetail?: IBorrowHealthFactor['healthFactor'];
}

export interface IBorrowReserveItem {
  /**
   * Set on an entry that stands for a protocol's every market on a network:
   * the markets it lists. The account's rows then name theirs
   */
  pairs?: IBorrowReservePair[];
  alerts?: IBorrowAlert[];
  overview: {
    netWorth: IEarnText;
    netApy: IEarnText;
    platformBonus?: {
      totalReceived: {
        description: IEarnText;
        button: IEarnHistoryActionIcon;
      };
      alerts?: IBorrowAlert[];
      description: IEarnText;
      distributed?: {
        title: IEarnText;
        description: IEarnText;
        token: IBorrowToken;
      }[];
      undistributed?: {
        title: IEarnText;
        description: IEarnText;
        token: IBorrowToken;
      }[];
      data: {
        icon: {
          icon: IKeyOfIcons;
        };
        title: IEarnText;
        endsIn: number;
        rewards: {
          type: IEarnText;
          title: IEarnText;
          description: IEarnText;
          logoURI: string;
        }[];
        button: IEarnLinkActionIcon;
      };
    };
    history?: IEarnHistoryActionIcon;
    rewards?: {
      text: IEarnText;
      button: IEarnClaimActionIcon;
    };
  };
  supplied: {
    /** Set locally when parsing discarded an unusable deposit row. */
    hasDroppedAssets?: true;
    suppliedBalance: {
      title: IEarnText;
    };
    suppliedApy: {
      title: IEarnText;
      tooltip?: IEarnTooltip;
    };
    collateralBalance?: {
      title: IEarnText;
    };
    assets: {
      /** The pair's market, on an entry that lists `pairs` */
      marketAddress?: string;
      reserveAddress: string;
      token: IBorrowToken;
      apyDetail: IBorrowApy;
      categories: string[];
      suppliedAmount: IBorrowBalance;
      liquidationLtv?: string;
      canBeCollateral?: boolean;
      // Current on-chain state: position counted as collateral right now.
      // Absent ⇒ provider unsupported (e.g. Kamino) — the collateral Switch is not rendered.
      usageAsCollateral?: boolean;
      withdrawButton: IEarnWithdrawActionData;
      platformBonusApy?: {
        title: IEarnText;
        logoURI: string;
      };
    }[];
  };
  borrowed: {
    /** Set locally when parsing discarded an unusable debt row. */
    hasDroppedAssets?: true;
    borrowedBalance: {
      title: IEarnText;
    };
    borrowedApy: {
      title: IEarnText;
      tooltip?: IEarnTooltip;
    };
    borrowPowerUsed?: string;
    assets: {
      /** The pair's market, on an entry that lists `pairs` */
      marketAddress?: string;
      reserveAddress: string;
      token: IBorrowToken;
      apyDetail: IBorrowApy;
      categories: string[];
      borrowedAmount: IBorrowBalance;
      borrowFactor?: string;
      repayButton: IEarnRepayActionData;
      platformBonusApy?: {
        title: IEarnText;
        logoURI: string;
      };
    }[];
  };
  supply: {
    alert?: IEarnAlert;
    assets: {
      reserveAddress: string;
      token: IBorrowToken;
      apyDetail: IBorrowApy;
      categories: string[];
      walletBalance: IBorrowBalance;
      canBeCollateral: boolean;
      /** Account-specific maximum LTV, in percentage points. */
      maxLtv?: string;
      liquidationLtv?: string;
      /** display text such as "$5.27B"; the server sends no number */
      reserveSize?: IEarnText;
      supplyButton: IEarnSupplyActionData;
      platformBonusApy?: {
        title: IEarnText;
        logoURI: string;
      };
    }[];
  };
  borrow: {
    alert?: IEarnAlert;
    /** Market credit less weighted debt in USD, before the borrow buffer. */
    netBorrowPowerUsd?: string;
    /** Fraction already deducted from each asset's available balance. */
    bufferRatio?: string;
    assets: {
      reserveAddress: string;
      token: IBorrowToken;
      apyDetail: IBorrowApy;
      categories: string[];
      canBeBorrowed?: boolean;
      available: IBorrowBalance;
      /** display text such as "$4.18B"; the server sends no number */
      totalBorrowed?: IEarnText;
      disabledReason?: IEarnText;
      borrowButton: IEarnBorrowActionData;
      borrowFactor?: string;
      platformBonusApy?: {
        title: IEarnText;
        logoURI: string;
      };
    }[];
  };
}

export interface IBorrowHistory {
  filter: Record<string, string>;
  list: {
    networkId: string;
    txHash: string;
    title: string;
    amount: string;
    tokenAddress: string;
    timestamp: number;
    type: 'repay' | 'borrow' | 'withdraw' | 'supply';
    direction: 'send' | 'receive';
  }[];
  networks: IBorrowNetwork[];
  tokens: {
    price: string;
    price24h: string;
    info: IEarnToken;
  }[];
}

export interface IBorrowReserveDetailDailyInfo {
  borrowCapacity: IEarnText;

  // oxlint-disable-next-line @cspell/spellchecker
  borrowable: IEarnText;
  borrowCapResetRemainingTime: IEarnText;
  withdrawCapacity: IEarnText;
  withdrawable: IEarnText;
  withdrawCapResetRemainingTime: IEarnText;
}

export interface IBorrowReserveDetailRiskItem {
  icon: {
    icon: IKeyOfIcons;
  };
  title: IEarnText;
  description: IEarnText;
  actionButton: IEarnLinkActionIcon;
}

export interface IBorrowReserveDetailRisk {
  items: IBorrowReserveDetailRiskItem[];
}

export interface IBorrowReserveDetail {
  /** Morpho only: the market the reserve is in */
  market?: Pick<IBorrowReservePair, 'canSupply'>;
  reserveSize: string;
  utilizationRatio: string;
  liquidity: string;
  oraclePrice: string;
  oraclePriceUsd?: string;
  platformBonus?: {
    icon: {
      icon: IKeyOfIcons;
    };
    title: IEarnText;
    endsIn: number;
    rewards: {
      type: IEarnText;
      title: IEarnText;
      description: IEarnText;
      logoURI: string;
    }[];
    button: IEarnLinkActionIcon;
  };
  managers?: {
    items: {
      title: IEarnText;
      description: IEarnText;
      logoURI: string;
    }[];
  };
  dailyInfo?: IBorrowReserveDetailDailyInfo;
  risk?: IBorrowReserveDetailRisk;
  userInfo: {
    walletBalance: {
      title: IEarnText;
      description?: IEarnText;
      tooltip?: IEarnTooltip;
      button?: {
        type: 'supply';
        disabled: boolean;
        text: IEarnText;
        data: {
          balance: string;
        };
      };
    };
    suppliedBalance: {
      title: IEarnText;
      description?: IEarnText;
      tooltip?: IEarnTooltip;
    };
    borrowedBalance: {
      title: IEarnText;
      description?: IEarnText;
      tooltip?: IEarnTooltip;
    };
    availableBorrowBalance: {
      title: IEarnText;
      description?: IEarnText;
      tooltip?: IEarnTooltip;
      button?: {
        type: 'borrow';
        disabled: boolean;
        text: IEarnText;
        data: {
          balance: string;
        };
      };
    };
  };
  supply: {
    reserveAddress: string;
    token: IEarnToken;
    apyDetail: IBorrowApy;
    categories: string[];
    canBeCollateral: boolean;
    usage: {
      percentage: string;
      title: IEarnText;
      description: IEarnText;
      tooltip?: IEarnTooltip;
    };
    maxLtv: {
      text: IEarnText;
      tooltip?: IEarnTooltip;
    };
    liquidationLtv: {
      text: IEarnText;
      tooltip?: IEarnTooltip;
    };
    softLiquidation: {
      text: IEarnText;
      tooltip?: IEarnTooltip;
    };
  };
  borrow: {
    reserveAddress: string;
    token: IEarnToken;
    apyDetail: IBorrowApy;
    categories: string[];
    canBeBorrowed: boolean;
    usage: {
      percentage: string;
      title: IEarnText;
      description: IEarnText;
      tooltip?: IEarnTooltip;
    };
    borrowFactor: string;
  };
  interestRateModel: string;
}

export interface IBorrowTransactionConfirmation {
  mySupply?: {
    current?: {
      title: IEarnText;
      description: IEarnText;
    };
    latest?: {
      title: IEarnText;
      description: IEarnText;
    };
  };
  myBorrow?: {
    current?: {
      title: IEarnText;
      description: IEarnText;
    };
    latest?: {
      title: IEarnText;
      description: IEarnText;
    };
  };
  apyDetail?: IBorrowApy;
  canBeCollateral?: boolean;
  usageAsCollateral?: boolean;
  refundableFee?: {
    title: IEarnText;
    description: IEarnText;
    tooltip: IEarnTooltip;
  };
  liquidationAt?: {
    title: IEarnText;
    description: IEarnText;
  };
  liquidationRisk?: boolean;
  refundFee?: {
    title: IEarnText;
    description: IEarnText;
    tooltip: IEarnTooltip;
  };
  blockRepay?: boolean;
  healthFactor?: {
    current?: {
      title: IEarnText;
    };
    latest?: {
      title: IEarnText;
    };
  };
  remainingCollateral?: {
    title: IEarnText;
    description: IEarnText;
    tooltip?: IEarnTooltip;
  };
  slippage?: {
    title: IEarnText;
    description: IEarnText;
    tooltip?: IEarnTooltip;
    value: number;
  };
  fee?: {
    title: IEarnText;
    description: IEarnText;
    tooltip?: IEarnTooltip;
  };
}

export interface IBorrowUnsignedTransaction {
  tx: string;
  orderId?: string;
}

export interface IBorrowEModeAsset {
  reserveAddress: string;
  token: IToken;
  boostedLTV: boolean;
  borrowable: boolean;
}

export interface IBorrowEModeCategory {
  eModeId: number;
  label: string;
  ltv: string; // boosted LTV, e.g. "93"
  liquidationThreshold?: string; // e.g. "95"; backend may omit on older markets
  disabled: boolean;
  // Optional: backend may report whether each category is switchable. Absent →
  // the client treats a non-disabled row as optimistically switchable and
  // resolves the real state via switch-check on tap.
  canSwitch?: boolean;
  assets: IBorrowEModeAsset[];
}

export interface IBorrowEModeStatus {
  eModeId: number; // 0 = normal mode
  originalLtv: string;
  categories: IBorrowEModeCategory[];
}

export interface IBorrowEModeBlockerAsset {
  reserveAddress: string;
  token: IToken;
  supplied?: { title: IEarnText; description?: IEarnText; number: string };
  borrowed?: { title: IEarnText; description?: IEarnText; number: string };
}

// collateral/debt carry title+description; maxLtv/healthFactor carry title only.
// Reuse the existing confirmation row shapes instead of new parallel types.
export type IBorrowEModeConfirmRow = NonNullable<
  IBorrowTransactionConfirmation['mySupply']
>;
export type IBorrowEModeHfRow = NonNullable<
  IBorrowTransactionConfirmation['healthFactor']
>;

export interface IBorrowEModeSwitchCheck {
  canSwitch: boolean;
  reasons: string[];
  disableCollateralAssets?: IBorrowEModeBlockerAsset[];
  repayAssets?: IBorrowEModeBlockerAsset[];
  additionalRepayAssets?: IBorrowEModeBlockerAsset[];
  additionalRepayFiatValue?: string; // server-formatted fiat total, e.g. "< $0.01"
  collateral: IBorrowEModeConfirmRow;
  debt: IBorrowEModeConfirmRow;
  maxLtv: IBorrowEModeHfRow;
  healthFactor: IBorrowEModeHfRow;
}

export type IBorrowManagePage = IEarnManagePageResponse;

export interface IRepayWithCollateralQuote {
  router: string;
  swapIn: string;
  swapInReserveAddress: string;
  minimalExpectedSwapOut: string;
  minimalExpectedSwapOutSymbol: string;
  fillPrice: string;
  maxPriceImpact: string;
  routeKey?: string;
}
