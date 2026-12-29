/* cspell:ignore Infini */
import type {
  IE2EESocketUserInfo,
  IPrimeTransferData,
} from '../../types/prime/primeTransferTypes';
import type {
  IPrimeInfiniCheckoutAuthContext,
  IPrimeServerUserInfo,
} from '../../types/prime/primeTypes';
import type {
  EOneKeyDeepLinkPath,
  IEOneKeyDeepLinkParams,
} from '../consts/deeplinkConsts';
import type { SearchDevice } from '@onekeyfe/hd-core';

export type ISubscriptionPeriod = 'P1Y' | 'P1M';

export enum EPrimePages {
  PrimeDashboard = 'PrimeDashboard',
  PrimeDeviceLimit = 'PrimeDeviceLimit',
  PrimeCloudSync = 'PrimeCloudSync',
  PrimeCloudSyncDebug = 'PrimeCloudSyncDebug',
  PrimeCloudSyncInfo = 'PrimeCloudSyncInfo',
  PrimeFeatures = 'PrimeFeatures',
  PrimeDeleteAccount = 'PrimeDeleteAccount',
  PrimeTransfer = 'PrimeTransfer',
  PrimeTransferPreview = 'PrimeTransferPreview',
  OneKeyId = 'OneKeyId',
  PrimeMyOrders = 'PrimeMyOrders',
  OneKeyIdProfileEdit = 'OneKeyIdProfileEdit',
  PrimeInfiniPayment = 'PrimeInfiniPayment',
  // Infini crypto subscription management page
  PrimeInfiniSubscription = 'PrimeInfiniSubscription',
}

export enum EPrimeGiftPages {
  PrimeGift = 'PrimeGift',
}

export enum EPrimeFeatures {
  OneKeyCloud = 'OneKeyCloud',
  BulkCopyAddresses = 'BulkCopyAddresses',
  BulkSend = 'BulkSend',
  BulkRevoke = 'BulkRevoke',
  DeviceManagement = 'DeviceManagement',
  CloudTransfer = 'CloudTransfer',
  Notifications = 'Notifications',
  HistoryExport = 'HistoryExport',
  DAppTranslate = 'DAppTranslate',
  BlockaidSiteScan = 'BlockaidSiteScan',
  TransactionSecurityCheck = 'TransactionSecurityCheck',
  ExtendedHistory = 'ExtendedHistory',
  ReceiveRiskMonitoring = 'ReceiveRiskMonitoring',
  AddressRiskCheck = 'AddressRiskCheck',
  PrioritySupport = 'PrioritySupport',
}

// Why a free-trial entry opened the dashboard. loginDialog: the Get Prime
// link of the free use login dialog.
export type IPrimeDashboardFreeTrialReason =
  | 'exhausted'
  | 'notOpen'
  | 'loginDialog';

export type IPrimeParamList = {
  [EPrimePages.PrimeDashboard]: {
    networkId?: string;
    fromFeature?: EPrimeFeatures;
    // Set when a free-trial entry opened the dashboard (analytics only)
    freeTrialReason?: IPrimeDashboardFreeTrialReason;
    fromDeepLink?: boolean;
    // Preselected plan, e.g. a card checkout handed off from the extension popup
    selectedSubscriptionPeriod?: ISubscriptionPeriod;
  };
  [EPrimePages.PrimeDeviceLimit]: {
    isExceedDeviceLimit?: boolean;
  };
  [EPrimePages.PrimeCloudSync]: {
    selectedSubscriptionPeriod?: ISubscriptionPeriod;
    serverUserInfo?: IPrimeServerUserInfo;
  };
  [EPrimePages.PrimeCloudSyncDebug]: undefined;
  [EPrimePages.PrimeCloudSyncInfo]: undefined;
  [EPrimePages.PrimeFeatures]: {
    selectedFeature?: EPrimeFeatures;
    selectedSubscriptionPeriod?: ISubscriptionPeriod;
    networkId?: string;
  };
  [EPrimePages.PrimeDeleteAccount]: undefined;
  [EPrimePages.PrimeTransfer]: IEOneKeyDeepLinkParams[EOneKeyDeepLinkPath.cross_device_transfer];
  [EPrimePages.PrimeTransferPreview]: {
    directionUserInfo:
      | {
          fromUser: IE2EESocketUserInfo;
          toUser: IE2EESocketUserInfo;
        }
      | undefined;
    transferData: IPrimeTransferData;
  };
  [EPrimePages.OneKeyId]: undefined;
  [EPrimePages.PrimeMyOrders]: undefined;
  [EPrimePages.OneKeyIdProfileEdit]: undefined;
  [EPrimePages.PrimeInfiniPayment]: {
    flowId?: string;
    selectedSubscriptionPeriod: ISubscriptionPeriod;
    featureName?: EPrimeFeatures;
    createNewPayment?: boolean;
    remotePaymentResumeIntent?: {
      paymentId: string;
      authContext: IPrimeInfiniCheckoutAuthContext;
    };
    networkId?: string;
  };
  [EPrimePages.PrimeInfiniSubscription]: undefined;
};

export type IPrimeGiftParamList = {
  [EPrimeGiftPages.PrimeGift]: {
    device: Omit<SearchDevice, 'commType'>;
    serialNo: string;
    source: 'onboarding' | 'deviceDetails' | 'primeDashboard';
    onboardingRouteKey?: string;
  };
};
