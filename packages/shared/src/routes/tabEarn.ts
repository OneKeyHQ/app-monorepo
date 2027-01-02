import type { IEarnAssetClass } from '../../types/earn/earnAssetSelect';
import type { IEarnUtmParams } from '../../types/staking';
// The side of a lending market reserve its page opens on (12-04): the narrow
// page's info tab, and the side whose button the wide page fills
export type IBorrowReserveSide = 'supply' | 'borrow';
/** @deprecated The reserve page holds no form since 12-04: IBorrowReserveSide */
export type IBorrowReserveFormTab = IBorrowReserveSide;

export type IEarnExternalDraftOwner = {
  accountId: string;
  ownerToken: string;
};

export type IEarnWindowScope =
  | {
      accountId: string;
      networkId: string;
      ownerToken?: string;
      ownerRevision?: string;
    }
  | { anonymous: true; networkId: string };

export enum ETabEarnRoutes {
  EarnHome = 'EarnHome',
  BorrowHome = 'BorrowHome',
  EarnPositions = 'EarnPositions',
  EarnTokens = 'EarnTokens',
  EarnFixedRateTokens = 'EarnFixedRateTokens',
  EarnAllProtocols = 'EarnAllProtocols',
  EarnHoldings = 'EarnHoldings',
  EarnLoans = 'EarnLoans',
  EarnProtocolTokens = 'EarnProtocolTokens',
  EarnProtocols = 'EarnProtocols',
  EarnProtocolDetails = 'EarnProtocolDetails',
  EarnProtocolDetailsShare = 'EarnProtocolDetailsShare',
  /**
   * @deprecated Retired with its page (LEND-05): the reserve page answers to
   * this name until the Earn callers push BorrowReserveDetails
   */
  EarnLendingDetails = 'EarnLendingDetails',
  BorrowReserveDetails = 'BorrowReserveDetails',
  BorrowReserveDetailsShare = 'BorrowReserveDetailsShare',
}

export type ITabEarnParamList = {
  [ETabEarnRoutes.EarnHome]:
    | undefined
    | {
        tab?: 'assets' | 'portfolio' | 'faqs';
        mode?: 'earn' | 'borrow';
        // A token's breadcrumb on its pages (demo 10-27): its row on the
        // desktop home opens; openAt tells one request from the next
        openSymbol?: string;
        // The Earn window's Compare all (D130): the home's list of the kind
        // opens; it shares openAt
        openCategory?: IEarnAssetClass;
        openAt?: number;
        // With the portfolio tab: the protocols My portfolio scrolls to
        focusProtocols?: string[];
        // A token's Earn window the extension popup hands to the expand tab,
        // as strings in its address (EarnHome.utils getEarnHomeOffersRequest)
        earnSymbol?: string;
        earnNetworkId?: string;
        earnAllNetworks?: string;
        earnLogoURI?: string;
        // The offer the window opens on and the campaign link's attribution
        // (a vault page's Deposit in the popup, VAULT-07)
        earnOfferKey?: string;
        earnPayUsdc?: string;
        earnUtmSource?: string;
        earnUtmMedium?: string;
        earnUtmCampaign?: string;
        // The Earn guide opened the window: its step cards show in it
        earnGuide?: string;
      };
  [ETabEarnRoutes.BorrowHome]:
    | undefined
    | {
        // The market to open; the desktop home's market cards pass all three
        provider?: string;
        networkId?: string;
        marketAddress?: string;
        returnScope?: IEarnWindowScope;
      };
  [ETabEarnRoutes.EarnPositions]:
    | undefined
    | {
        // A share of the DeFi home's split (demo 10-29): the page scrolls to
        // those protocols' cards; focusAt tells one request from the next
        focusProtocols?: string[];
        // The home's "+N" reward pill opens the Rewards tab (demo 10-29)
        focusTab?: 'rewards';
        // A Your loans card (demo 11-03): the page scrolls to that lending
        // market's card; the key buildBorrowMarketKey writes
        focusMarket?: string;
        focusAt?: number;
        returnScope?: IEarnWindowScope;
      };
  // Tokens home (OK-58505): full token list (with in-page All/Stable/Non-Stable categories)
  [ETabEarnRoutes.EarnTokens]: undefined;
  // Standalone fixed-rate list (OK-58879)
  [ETabEarnRoutes.EarnFixedRateTokens]: undefined;
  // Protocols home (OK-58505): aggregated list of all protocols
  [ETabEarnRoutes.EarnAllProtocols]: undefined;
  // The phone home's full lists (demo 10-28): every row of Earns on your
  // holding, and the Loans pairs
  [ETabEarnRoutes.EarnHoldings]: undefined;
  [ETabEarnRoutes.EarnLoans]: undefined;
  // Tokens list of a single protocol (OK-58505)
  [ETabEarnRoutes.EarnProtocolTokens]: {
    provider: string;
    providerName?: string;
    logoURI?: string;
  };
  [ETabEarnRoutes.EarnProtocols]: {
    symbol: string;
    filterNetworkId?: string;
    logoURI?: string;
    defaultCategory?: 'simpleEarn' | 'fixedRate';
  };
  [ETabEarnRoutes.EarnProtocolDetails]: {
    networkId: string;
    symbol: string;
    provider: string;
    vault?: string;
    vaultName?: string;
    fromPortfolio?: boolean;
    // OK-59304: the token logo the entry list already had on screen. The page
    // otherwise has no logo until getProtocolDetailsV2 resolves and renders
    // the placeholder icon in the meantime.
    logoURI?: string;
    // OK-61377: the phone positions page's Manage lands on the position, so
    // the page scrolls its Portfolio tab into view once it has loaded.
    scrollToPortfolio?: boolean;
    // Opened from the Earn window's Details: what was typed there and the
    // token Pay with paid with, for the page's own form (demo 10-30)
    amount?: string;
    payKey?: string;
    initialAmountPayAsset?: string;
    initialAmountPaySymbol?: string;
    draftAccountId?: string;
    draftOwner?: IEarnExternalDraftOwner;
  };
  // utm*: campaign attribution from the link, forwarded to the stake request
  [ETabEarnRoutes.EarnProtocolDetailsShare]: IEarnUtmParams & {
    earnPayUsdc?: string;
    network: string; // network name, like 'ethereum', 'bitcoin'
    symbol: string;
    provider: string;
    vault?: string;
  };
  // Retired (LEND-05): the reserve page shows under this name until the
  // Earn callers push BorrowReserveDetails. It reads none of the draft: the
  // Earn window's return ticket keeps what was typed there
  [ETabEarnRoutes.EarnLendingDetails]: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    symbol: string;
    logoURI?: string;
    accountId?: string;
    indexedAccountId?: string;
    // Opened from the Earn window's Details: what was typed there and the
    // token Pay with paid with, for the page's own form (demo 10-30)
    amount?: string;
    payKey?: string;
    draftOwner?: IEarnExternalDraftOwner;
  };
  [ETabEarnRoutes.BorrowReserveDetails]: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    symbol: string;
    logoURI?: string;
    accountId?: string;
    indexedAccountId?: string;
    // The side it opens on: Earn opens the supply side, the Loans window the
    // side of the token it links (12-04)
    tab?: IBorrowReserveSide;
  };
  [ETabEarnRoutes.BorrowReserveDetailsShare]: {
    networkId: string;
    symbol: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    logoURI?: string;
    accountId?: string;
    indexedAccountId?: string;
  };
};
