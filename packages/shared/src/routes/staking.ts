import type { EModalSwapRoutes, IModalSwapParamList } from './swap';
import type {
  ETabEarnRoutes,
  IBorrowReserveSide,
  IEarnExternalDraftOwner,
  ITabEarnParamList,
} from './tabEarn';
import type {
  IEarnAssetClass,
  IEarnAssetContractBalance,
  IEarnAssetContractResolver,
  IEarnAssetPick,
  IEarnAssetSelectNetwork,
  IEarnAssetSelectPurpose,
  IEarnAssetSelectToken,
} from '../../types/earn/earnAssetSelect';
import type {
  EManagePositionType,
  IBorrowAsset,
  IEarnAlert,
  IEarnTokenInfo,
  IEarnTokenItem,
  IEarnUtmParams,
  IEarnWithdrawType,
  IProtocolInfo,
  IStakeProtocolDetails,
} from '../../types/staking';
import type { ISwapToken } from '../../types/swap/types';

export type IEarnPayWithToken = ISwapToken & {
  payWithAccountId?: string;
  payerLabel?: string;
};

export enum EModalStakingRoutes {
  Stake = 'Stake',
  Withdraw = 'Withdraw',
  ManagePosition = 'ManagePosition',
  BorrowManagePosition = 'BorrowManagePosition',
  BorrowTokenSelect = 'BorrowTokenSelect',
  BorrowReserveDetails = 'BorrowReserveDetails',
  BorrowEModeSwitch = 'BorrowEModeSwitch',
  BorrowEModeCategorySelect = 'BorrowEModeCategorySelect',
  BorrowEModeNeedAction = 'BorrowEModeNeedAction',
  Claim = 'Claim',
  ProtocolDetails = 'ProtocolDetails',
  ProtocolDetailsV2 = 'ProtocolDetailsV2',
  ProtocolDetailsV2Share = 'ProtocolDetailsV2Share',
  ClaimOptions = 'ClaimOptions',
  WithdrawOptions = 'WithdrawOptions',
  PortfolioDetails = 'PortfolioDetails',
  HistoryList = 'HistoryList',
  BorrowHistoryList = 'BorrowHistoryList',
  EarnTokenSelect = 'EarnTokenSelect',
  // Pay with's token picker: Swap's, kept to the deposit's network (demo 10-25)
  EarnPayWithTokenSelect = 'EarnPayWithTokenSelect',
  // Swap's risk reminder, pushed in the picker's own modal as Swap does
  EarnPayWithTokenRisk = 'EarnPayWithTokenRisk',
  // A Loans row's pair in every market that takes it (demo 10-27)
  EarnLoanRouter = 'EarnLoanRouter',
  // The routers' token selector: what to earn on, a loan's two sides, one
  // token or a kind of token (demo 10-29)
  EarnRouterAssetSelect = 'EarnRouterAssetSelect',
  // The Earn panel's offers in the phone design (P412), pushed over its form
  EarnOffers = 'EarnOffers',
  // The Loans panel's markets in the phone design (P432), pushed over its
  // form
  EarnLoanMarkets = 'EarnLoanMarkets',
  // A vault's page pushed in the Earn panel in the phone design (P490): Back
  // returns to the form as it was left
  EarnSheetVaultDetails = 'EarnSheetVaultDetails',
}

type IBaseRouteParams = {
  networkId: string;
  accountId: string;
  indexedAccountId?: string;
};

type IEarnExternalOwnerCapability = {
  token: string;
  revision: string;
  isCurrent: () => boolean;
  verifyCurrent: () => Promise<boolean>;
  subscribe: (listener: () => void) => () => void;
};

interface IDetailPageInfoParams extends IBaseRouteParams {
  protocolInfo?: IProtocolInfo;
  tokenInfo?: IEarnTokenInfo;
  symbol?: string;
  provider?: string;
}

type IBorrowManagePositionRouteParams = IBaseRouteParams & {
  provider: string;
  marketAddress: string;
  reserveAddress: string;
  symbol: string;
  logoURI?: string;
  providerDisplayName?: string;
  providerLogoURI?: string;
  type?: EManagePositionType;
  // One action per window (12-04): Withdraw or Repay alone, with no Supply
  // or Borrow tab (the reserve page's Withdraw and Repay, D473 and D470)
  withdrawOnly?: boolean;
  // Supply alone, with no Withdraw tab (the reserve page's Supply, D341)
  depositOnly?: boolean;
};

type IBorrowTokenSelectAction =
  | {
      navigateOnSelect: {
        screen: EModalStakingRoutes.BorrowManagePosition;
        params: Pick<
          IBorrowManagePositionRouteParams,
          'providerDisplayName' | 'providerLogoURI'
        > & {
          type: EManagePositionType;
        };
      };
      onSelect?: never;
      closeOnSelect?: never;
    }
  | {
      navigateOnSelect?: never;
      onSelect?: (asset: IBorrowAsset) => void;
      /** Defaults to true. Set false when onSelect navigates onward itself, so
       * the list stays underneath and Back returns to it. */
      closeOnSelect?: boolean;
    };

export type IModalStakingParamList = {
  [EModalStakingRoutes.ProtocolDetails]: IBaseRouteParams & {
    symbol: string;
    provider: string;
    details?: IStakeProtocolDetails;
    vault?: string;
  };
  [EModalStakingRoutes.ProtocolDetailsV2]: IBaseRouteParams & {
    symbol: string;
    provider: string;
    details?: IStakeProtocolDetails;
    vault?: string;
  };
  [EModalStakingRoutes.ProtocolDetailsV2Share]: {
    network: string; // network name, like 'ethereum', 'bitcoin'
    symbol: string;
    provider: string;
    vault?: string;
    details?: IStakeProtocolDetails;
    // note: does not contain accountId, etc. account information
  };
  [EModalStakingRoutes.ManagePosition]: {
    networkId: string;
    symbol: string;
    provider: string;
    details?: IStakeProtocolDetails;
    vault?: string;
    // The side the modal shows, alone: every entry is a Deposit/Buy or a
    // Withdraw/Redeem. Without one (USDe's Manage) both sides show
    tab?: 'deposit' | 'withdraw';
    // Initial Pay-with token key (e.g. Arbitrum USDC from Other strategy entry).
    payKey?: string;
    tokenImageUri?: string;
    enableProtocolSwitch?: boolean;
    // Campaign attribution from the Earn link that opened the detail page;
    // rides along into the stake / withdraw request.
    utm?: IEarnUtmParams;
    // Deposit only, choosing among the token's offers on this network (a row
    // of the desktop Earn home, demo 10-22): the offer to start on, the best
    // rate otherwise, and an amount of the token to start on. offerOnly keeps
    // to that offer, with none to switch to (a details page's own deposit);
    // wide opens the modal wide, the offers beside the form (more than one)
    earnOffers?: {
      offerKey?: string;
      depositRoute?: string;
      amount?: string;
      offerOnly?: boolean;
      // The full router: the Earn router's fixed size, its offers listed
      // beside the form where the window holds them. Unset, one offer in a
      // modal as tall as its form
      wide?: boolean;
      // The window can't hold the offers beside the form: the full router
      // at the usual width, its offers under the form
      narrow?: boolean;
      // Every token of the kind compared, the symbol's among them (the Earn
      // button opens the most valuable holding's kind)
      assetClass?: IEarnAssetClass;
      // The pick's networks: every network (a home row, by token since
      // 11-05), or the route's network alone (unset). Offers on another
      // network than Pay with's bridge first
      allNetworks?: boolean;
      assetPick?: IEarnAssetPick;
      // Pay with's token, with the amount typed in it (back from the page
      // the window's Details opened: the window as it was left)
      payKey?: string;
      draftOwner?: IEarnExternalDraftOwner;
      // Opened by the Earn guide: its step cards show in the window (GUIDE-01)
      guide?: boolean;
      // Opened by the vault page of offerKey, its own Deposit (P489): Details
      // on that offer goes back to the page under the panel, never pushes a
      // second one (VAULT-ORIGIN)
      fromVaultPage?: boolean;
    };
    // Fires after a deposit/withdraw confirms, before this modal pops: opened
    // as a modal there is no other way back to the caller. Same shape as the
    // onSuccess this file already carries on the Claim routes.
    onStakeWithdrawSuccess?: () => void;
  };
  [EModalStakingRoutes.BorrowManagePosition]: IBorrowManagePositionRouteParams;
  [EModalStakingRoutes.EarnPayWithTokenSelect]: {
    accountId: string;
    networkId: string;
    // USD.AI supports only Arbitrum USDC for funding or USDai for direct deposits.
    usdAiOnly?: boolean;
    // Pay with's own tokens by address, listed also where Swap files them
    // under DeFi tokens
    payTokenAddresses?: string[];
    // The token paying now, checked in the list as the other pickers check
    // theirs
    selectedToken?: {
      address: string;
      isNative: boolean;
      networkId?: string;
      payWithAccountId?: string;
    };
    // Row identity while the selected payer's address is being verified.
    selectedPayWithAccountId?: string;
    // A post-supply balance for this ERC20 on accountId and networkId.
    verifiedBalance?: { address: string; amount: string };
    // Swap's network column too: a token on any network, bridged to the
    // deposit's network first (11-05) and paid from the account holding it.
    // Unset, networkId's tokens alone
    acrossNetworks?: boolean;
    // Across networks: the wallet's tokens on every network (All Networks
    // lists them, the column sums them), values in USD, and its account on
    // each network
    heldTokens?: IEarnPayWithToken[];
    accountIdByNetwork?: Record<string, string>;
    externalOwner?: IEarnExternalOwnerCapability;
    // Called with the pick after the picker closes
    onSelect: (token: IEarnPayWithToken) => void;
  };
  [EModalStakingRoutes.EarnPayWithTokenRisk]: IModalSwapParamList[EModalSwapRoutes.TokenRiskReminder] & {
    wideDesktopPicker?: boolean;
  };
  // A collateral and a loan, and every market that takes the pair, opened
  // from a Loans row on the desktop DeFi home. routeKey is the row's pair
  // key, the market it showed. Wide, with the markets beside the form, until
  // the done view sets wide to false
  [EModalStakingRoutes.EarnLoanRouter]: {
    collateral: string;
    borrow: string;
    // A kind of token on that side in place of the token: its every token
    // compared (the Loans button opens the loan side on Stable Tokens)
    collateralContractAddress?: string;
    borrowContractAddress?: string;
    // Exact source market and reserve when the detail quotes wrapped SOL.
    borrowReserveKey?: string;
    collateralClass?: IEarnAssetClass;
    borrowClass?: IEarnAssetClass;
    // The one network both sides are on (a loan is one market's); unset,
    // every network ("All Networks", 11-05)
    networkId?: string;
    routeKey?: string;
    // The market to start on where routeKey names no pair (a reserve page's
    // Borrow: that market, its token picked, P293)
    marketKey?: string;
    wide?: boolean;
    // Back from the market's page Manage opened: the window as it was left.
    // What the first box held (in Pay with's token), the loan typed by hand
    // (an emptied box included) or where the LTV bar was dragged
    collateralAmount?: string;
    borrowAmount?: string;
    ltv?: number;
    payKey?: string;
    draftOwner?: {
      accountId?: string;
      indexedAccountId?: string;
      ownerToken?: string;
    };
  };
  [EModalStakingRoutes.EarnRouterAssetSelect]: {
    purpose: IEarnAssetSelectPurpose;
    title: string;
    tokens: IEarnAssetSelectToken[];
    resolveContract?: IEarnAssetContractResolver;
    getContractBalance?: IEarnAssetContractBalance;
    incompleteCatalogNetworks?: string[] | 'all';
    // What the window is on: a token or a kind, on one network or on all
    // (the pick's networkId), which the list opens on
    selected?: IEarnAssetPick;
    // The network column's networks, in the order shown after All Networks;
    // unset, every network the tokens are on
    networks?: IEarnAssetSelectNetwork[];
    // Deprecated with the network column (11-05): the one network's name
    networkName?: string;
    externalOwner?: IEarnExternalOwnerCapability;
    // Called with the pick after the list closes
    onSelect: (pick: IEarnAssetPick) => void;
  };
  [EModalStakingRoutes.EarnOffers]: {
    // The panel whose offers the page lists (earnOffersSheetStore)
    sheetId: string;
  };
  [EModalStakingRoutes.EarnLoanMarkets]: {
    // The panel whose markets the page lists (loanMarketsSheetStore)
    sheetId: string;
  };
  [EModalStakingRoutes.EarnSheetVaultDetails]: ITabEarnParamList[ETabEarnRoutes.EarnProtocolDetails];
  [EModalStakingRoutes.BorrowEModeSwitch]: IBaseRouteParams & {
    provider: string;
    marketAddress: string;
    providerLogoURI?: string;
  };
  // Pass the scope so the picker can read live status while it is open.
  [EModalStakingRoutes.BorrowEModeCategorySelect]: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    selectedEModeId: number | null;
    // The focused picker may have fresher status than the switch page.
    onSelect: (eModeId: number, observedCurrentEModeId: number | null) => void;
  };
  [EModalStakingRoutes.BorrowEModeNeedAction]: IBaseRouteParams & {
    provider: string;
    marketAddress: string;
    providerLogoURI?: string;
    targetEModeId: number;
    categoryLabel: string;
  };
  [EModalStakingRoutes.BorrowTokenSelect]: IBaseRouteParams & {
    provider: string;
    marketAddress: string;
    action: 'supply' | 'borrow';
    currentReserveAddress?: string;
  } & IBorrowTokenSelectAction;
  [EModalStakingRoutes.BorrowReserveDetails]: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    symbol: string;
    logoURI?: string;
    accountId?: string;
    indexedAccountId?: string;
    tab?: IBorrowReserveSide;
  };
  [EModalStakingRoutes.Stake]: IDetailPageInfoParams & {
    currentAllowance: string;
    onSuccess?: () => void;
  };
  [EModalStakingRoutes.Withdraw]: IDetailPageInfoParams & {
    rate?: string;
    identity?: string;
    amount?: string;
    fromPage?: EModalStakingRoutes.WithdrawOptions;
    onSuccess?: () => void;
    allowPartialWithdraw?: boolean;
    withdrawType?: IEarnWithdrawType;
  };
  [EModalStakingRoutes.Claim]: IDetailPageInfoParams & {
    amount?: string;
    onSuccess?: () => void;
    identity?: string;
    claimableAmount?: string;
  };
  [EModalStakingRoutes.ClaimOptions]: IDetailPageInfoParams & {
    onSuccess?: () => void;
  };
  [EModalStakingRoutes.WithdrawOptions]: IDetailPageInfoParams & {
    onSuccess?: () => void;
    isInModalContext?: boolean;
    withdrawType?: IEarnWithdrawType;
  };
  [EModalStakingRoutes.PortfolioDetails]: IBaseRouteParams & {
    symbol: string;
    provider: string;
  };
  [EModalStakingRoutes.HistoryList]: IBaseRouteParams & {
    symbol: string;
    provider: string;
    stakeTag?: string;
    protocolVault?: string;
    filterType?: string;
    title?: string;
    alerts?: IEarnAlert[];
  };
  [EModalStakingRoutes.BorrowHistoryList]: IBaseRouteParams & {
    provider: string;
    marketAddress: string;
    title?: string;
    type?: string;
  };
  [EModalStakingRoutes.EarnTokenSelect]: {
    networkId: string;
    accountId: string;
    provider: string;
    symbol: string;
    vault?: string;
    action: 'stake' | 'unstake';
    currentTokenAddress?: string;
    onSelect?: (token: IEarnTokenItem) => void;
  };
};
