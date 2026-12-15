import type { ColorTokens, IKeyOfIcons } from '@onekeyhq/components';

import type { IEarnPermit2ApproveSignData, IEarnText } from './staking';

export enum EEarnProviderEnum {
  Lido = 'Lido',
  Everstake = 'Everstake',
  Babylon = 'Babylon',
  Morpho = 'Morpho',
  Pendle = 'Pendle',
  Falcon = 'Falcon',
  Ethena = 'Ethena',
  Momentum = 'Momentum',
  Lista = 'Lista',
  Stakefish = 'Stakefish',
  Kamino = 'Kamino',
  Aave = 'Aave',
  Native = 'Native',
  Spark = 'Spark',
  EtherFi = 'EtherFi',
  Bitway = 'Bitway',
  Unitas = 'Unitas',
  USDai = 'USDai',
}

export type ISupportedSymbol =
  | 'ETH'
  | 'ADA'
  | 'USDC'
  | 'USDT'
  | 'DAI'
  | 'WETH'
  | 'cbBTC'
  | 'WBTC'
  | 'POL'
  | 'SOL'
  | 'ATOM'
  | 'APT'
  | 'BTC'
  | 'SBTC'
  | 'USDf'
  | 'MORPHO'
  | 'LISTA'
  | 'USDe'
  | 'sUSDe'
  | 'USDai'
  | 'sUSDai'
  | 'cUSD'
  | 'srUSDe'
  | 'jrUSDe'
  | 'cUSDO'
  | 'syrupUSDT'
  | 'sENA'
  | 'uniBTC'
  | 'slisBNBx'
  | 'PlasmaUSD'
  | 'wstETH'
  | 'weETH'
  | 'eETH'
  | 'stETH'
  | 'eBTC'
  | 'aUSDT0'
  | 'stcUSD'
  | 'kHYPE'
  | 'U'
  | 'BTW'
  | 'vbUSDC'
  | 'XAUt';

export interface IStakingFlowConfig {
  enabled: boolean;
  tokenAddress: string;
  displayProfit: boolean;
  stakingWithApprove?: boolean;
  withdrawWithTx?: boolean;
  unstakeWithSignMessage?: boolean;
  withdrawSignOnly?: boolean;
  claimWithTx?: boolean;
  usePublicKey?: boolean;
  claimWithAmount?: boolean;
  allowPartialWithdraw?: boolean;
}

interface IProviderConfig {
  supportedSymbols: ISupportedSymbol[];
  configs: {
    [key in ISupportedSymbol]?: IStakingFlowConfig;
  };
}

interface INetworkStakingConfig {
  providers: {
    [key in EEarnProviderEnum]?: IProviderConfig;
  };
}

export interface IStakingConfig {
  [networkId: string]: INetworkStakingConfig;
}

export interface IEarnPermitCache extends IEarnPermitCacheKey {
  accountAddress?: string;
  signature: string;
  permit2Data?: IEarnPermit2ApproveSignData;
  expiredAt: number;
}

export interface IEarnPermitCacheKey {
  accountId: string;
  networkId: string;
  providerName: string;
  approveSpenderAddress: string;
  tokenAddress: string;
  amount: string;
}

export enum EAvailableAssetsTypeEnum {
  All = 'all',
  StableCoins = 'stableCoins',
  NativeTokens = 'nativeTokens',
  SimpleEarn = 'simpleEarn',
  FixedRate = 'fixedRate',
  Staking = 'staking',
}

export interface IEarnAvailableAssetProtocol {
  networkId: string;
  provider: string;
  vault?: string;
}

export interface IEarnAvailableAssetAprInfo {
  highlight?: {
    text: string;
    color?: ColorTokens;
    icon?: {
      icon: IKeyOfIcons;
      color?: ColorTokens;
    };
  };
  normal?: {
    text: string;
    color?: ColorTokens;
  };
  deprecated?: {
    text: string;
    color?: ColorTokens;
  };
  button?: {
    type: string;
    text?: IEarnText;
    disabled?: boolean;
  };
}

export type IEarnAvailableAssetAprRangeInfo = Pick<
  IEarnAvailableAssetAprInfo,
  'normal'
>;

export interface IEarnAvailableAssetBadge {
  tagKey?: string;
  tag: string;
  badgeType: string;
}

export interface IEarnAvailableAsset {
  name: string;
  symbol: string;
  /**
   * Server-supplied display relabel of `symbol`. Absent for almost every
   * token. Render it via earnUtils.getDisplaySymbol; never use it as a
   * lookup key, request param or route segment.
   */
  displaySymbol?: string;
  logoURI: string;
  apr: string;
  aprWithoutFee: string;
  tags: string[];
  rewardUnit: string;
  protocols: IEarnAvailableAssetProtocol[];
  badges?: IEarnAvailableAssetBadge[];
  aprInfo?: IEarnAvailableAssetAprInfo;
  minAprInfo?: IEarnAvailableAssetAprRangeInfo;
  maxAprInfo?: IEarnAvailableAssetAprRangeInfo;
  bgColor?: string;
  liquidity?: string;
  icon?: {
    icon: IKeyOfIcons | string;
    color?: ColorTokens;
    bgColor?: string;
  };
}

export interface IEarnAvailableAssetV2 {
  type: 'normal' | 'airdrop';
  networkId: string;
  provider: string;
  symbol: string;
  /**
   * Server-supplied display relabel of `symbol`. Absent for almost every
   * token. Render it via earnUtils.getDisplaySymbol; never use it as a
   * lookup key, request param or route segment.
   */
  displaySymbol?: string;
  vault?: string;
  ptAddress?: string;
  enableBatch?: boolean;
}

export type IEarnBannerTheme = 'light' | 'dark';

export interface IEarnPageBannerListItem {
  bannerId: string;
  theme: IEarnBannerTheme;
  backgroundImage: string;
  icon: string;
  title: string;
  subtitle: string;
  button: string;
  // Campaign copy rendered at the bottom-left of the banner image
  // (OK-58503). Optional/empty = no image overlay text.
  imageTitle?: string;
  imageSubtitle?: string;
  // Optional per-text colors (rgb/rgba/hex); when absent the client falls
  // back to Figma defaults (double fallback)
  titleColor?: string;
  subtitleColor?: string;
  imageTitleColor?: string;
  imageSubtitleColor?: string;
  href: string;
  hrefType: string;
}
