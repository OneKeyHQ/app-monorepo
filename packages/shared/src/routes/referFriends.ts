import type {
  IPrizeClaimConfig,
  IPrizeClaimRecord,
  IPrizeItemKind,
} from '../referralCode/prizeClaim';
import type {
  IBtcRewardHistoryItem,
  IEarnWalletHistoryItem,
  IEarnWalletHistoryNetwork,
  IHardwareRecordItem,
  IInviteSummary,
} from '../referralCode/type';

export type IReferralPageTab = 'invite' | 'benefits';

// How this Perks visit was opened. Omitted on the route means a deep link
// or a restored tab.
export type IPerksOpenEntry = 'tabs' | 'cross_link' | 'activity_hub';

export interface IInviteRewardRouteParams {
  showRewardDistributionHistory?: boolean;
  tab?: IReferralPageTab;
  perksEntry?: IPerksOpenEntry;
}

export interface IBtcRewardCodeInfoParam {
  codeId: string;
  batchName: string;
  rewardUsd: number;
}

export enum EModalReferFriendsRoutes {
  ReferAFriend = 'ReferAFriend',
  YourReferred = 'YourReferred',
  InviteCodes = 'InviteCodes',
  YourReferredWalletAddresses = 'YourReferredWalletAddresses',
  HardwareSalesReward = 'HardwareSalesReward',
  HardwareSalesOrderDetail = 'HardwareSalesOrderDetail',
  InviteReward = 'InviteReward',
  EditAddress = 'EditAddress',
  EarnReward = 'EarnReward',
  RewardDistributionHistory = 'RewardDistributionHistory',
  ReferralLevel = 'ReferralLevel',
  RedemptionHistory = 'RedemptionHistory',
  PerpsReward = 'PerpsReward',
  SwapReward = 'SwapReward',
  BtcRewardRecover = 'BtcRewardRecover',
  BtcRewardVerifyVoucher = 'BtcRewardVerifyVoucher',
  BtcRewardSelectAddress = 'BtcRewardSelectAddress',
  BtcRewardConfirm = 'BtcRewardConfirm',
  BtcRewardSuccess = 'BtcRewardSuccess',
  BtcRewardDetail = 'BtcRewardDetail',
  PrizeClaim = 'PrizeClaim',
  PrizeClaimSuccess = 'PrizeClaimSuccess',
  PrizeClaimDetail = 'PrizeClaimDetail',
}

export type IModalReferFriendsParamList = {
  [EModalReferFriendsRoutes.ReferAFriend]: {
    utmSource?: string;
    code?: string;
    tab?: IReferralPageTab;
    perksEntry?: IPerksOpenEntry;
  };
  [EModalReferFriendsRoutes.YourReferred]: undefined;
  [EModalReferFriendsRoutes.InviteCodes]: {
    // New codes build their link from this template.
    inviteUrl: string;
  };
  [EModalReferFriendsRoutes.YourReferredWalletAddresses]: {
    networks: IEarnWalletHistoryNetwork[];
    items: IEarnWalletHistoryItem[];
  };
  [EModalReferFriendsRoutes.HardwareSalesReward]:
    | {
        showOrderDetail?: boolean;
        orderId?: string;
      }
    | undefined;
  [EModalReferFriendsRoutes.HardwareSalesOrderDetail]: {
    data: IHardwareRecordItem;
  };
  [EModalReferFriendsRoutes.InviteReward]: IInviteRewardRouteParams | undefined;
  [EModalReferFriendsRoutes.EditAddress]: {
    enabledNetworks: string[];
    accountId: string;
    address?: string;
    hideAddressBook?: boolean;
    enableAllowListValidation?: boolean;
    onAddressAdded: ({
      address,
      networkId,
    }: {
      address: string;
      networkId: string;
    }) => void;
  };
  [EModalReferFriendsRoutes.EarnReward]: {
    title: string;
  };
  [EModalReferFriendsRoutes.RewardDistributionHistory]:
    | {
        // The invite home's loaded summary: the payout address row shows at
        // once and stays when the page's own summary request fails.
        summaryInfo?: IInviteSummary;
      }
    | undefined;
  [EModalReferFriendsRoutes.ReferralLevel]: undefined;
  [EModalReferFriendsRoutes.RedemptionHistory]: undefined;
  [EModalReferFriendsRoutes.PerpsReward]: undefined;
  [EModalReferFriendsRoutes.SwapReward]: undefined;
  [EModalReferFriendsRoutes.BtcRewardRecover]: undefined;
  [EModalReferFriendsRoutes.BtcRewardVerifyVoucher]: {
    codeInfo: IBtcRewardCodeInfoParam;
  };
  [EModalReferFriendsRoutes.BtcRewardSelectAddress]: {
    codeInfo: IBtcRewardCodeInfoParam;
    voucherCode: string;
    quotaRemaining?: number;
  };
  [EModalReferFriendsRoutes.BtcRewardConfirm]: {
    codeInfo: IBtcRewardCodeInfoParam;
    voucherCode: string;
    walletAddress: string;
  };
  [EModalReferFriendsRoutes.BtcRewardSuccess]: {
    rewardUsd: number;
    walletAddress: string;
    expectedPayoutAt: string;
  };
  [EModalReferFriendsRoutes.BtcRewardDetail]: {
    item: IBtcRewardHistoryItem;
  };
  [EModalReferFriendsRoutes.PrizeClaim]: {
    code: string;
    config: IPrizeClaimConfig;
  };
  [EModalReferFriendsRoutes.PrizeClaimSuccess]: {
    kind: IPrizeItemKind;
    title: string;
    description?: string;
  };
  [EModalReferFriendsRoutes.PrizeClaimDetail]: {
    record: IPrizeClaimRecord;
  };
};
