/* eslint-disable @typescript-eslint/no-unused-vars */
import { cloneDeep } from 'lodash';

import type { IHardwareCloudSyncKeySource } from '@onekeyhq/shared/types/keylessCloudSync';
import type { ICloudSyncReconciliationPersistState } from '@onekeyhq/shared/types/prime/cloudSyncReconciliationState';
import type { IPrimeFreeTrialAtomData } from '@onekeyhq/shared/types/prime/primeFreeTrialTypes';
import type {
  IPrimeGiftDiscoveryChannel,
  IPrimeGiftEligibility,
} from '@onekeyhq/shared/types/prime/primeGiftTypes';
import type {
  IPrimeTransferNetworkProgress,
  IPrimeTransferPreparationProgress,
} from '@onekeyhq/shared/types/prime/primeTransferNetworkTypes';
import type {
  IPrimeServerUserInfo,
  IPrimeUserInfo,
} from '@onekeyhq/shared/types/prime/primeTypes';

import { EAtomNames } from '../atomNames';
import { globalAtom } from '../utils';

import type { IAccountDeriveTypes } from '../../../vaults/types';

export type IPrimePersistAtomData = IPrimeUserInfo;
export type IPrimeGiftEligibilityCache = Partial<
  Record<string, IPrimeGiftEligibility>
>;
export const {
  target: primeGiftEligibilityPersistAtom,
  use: usePrimeGiftEligibilityPersistAtom,
} = globalAtom<IPrimeGiftEligibilityCache>({
  name: EAtomNames.primeGiftEligibilityPersistAtom,
  persist: true,
  initialValue: {},
});

// Claim-source answers keyed by OneKey user id, so a second Pro 2 claim on the
// same account skips the question and still reports the first answer.
export type IPrimeGiftClaimSourceCache = Partial<
  Record<string, { discoveryChannel: IPrimeGiftDiscoveryChannel }>
>;
export const {
  target: primeGiftClaimSourcePersistAtom,
  use: usePrimeGiftClaimSourcePersistAtom,
} = globalAtom<IPrimeGiftClaimSourceCache>({
  name: EAtomNames.primeGiftClaimSourcePersistAtom,
  persist: true,
  initialValue: {},
});

export const primePersistAtomInitialValue: IPrimePersistAtomData = {
  // export const initialPrimePersistAtomData: IPrimePersistAtomData = {
  isLoggedIn: false,
  isLoggedInOnServer: false,
  isEnablePrime: undefined,
  isEnableSandboxPay: undefined,
  isPrimeDeviceLimitExceeded: undefined,
  email: undefined,
  displayEmail: undefined,
  onekeyUserId: undefined,
  onekeyAccount: undefined,
  primeSubscription: undefined,
  subscriptionManageUrl: undefined,
  nickname: undefined,
  avatar: undefined,
  inviteProfilePublic: undefined,
};
export const {
  target: primePersistAtom, // persist
  use: usePrimePersistAtom,
} = globalAtom<IPrimePersistAtomData>({
  name: EAtomNames.primePersistAtom,
  persist: true,
  initialValue: cloneDeep(primePersistAtomInitialValue),
});

export type IPrimeCloudSyncPersistAtomData = {
  isCloudSyncEnabled: boolean;
  hasEverEnabledOneKeyIdSync?: boolean;
  hasEverEnabledKeylessSync?: boolean;
  lastSyncTime?: number; // lastSyncTimeLegacy
  lastSyncTimeOneKeyId?: number;
  lastSyncTimeKeyless?: number;

  isCloudSyncEnabledKeyless?: boolean;
  currentCloudSyncKeylessWalletId?: string | null;
  hardwareCloudSyncKeySource?: IHardwareCloudSyncKeySource;
  // Last accepted hardware Cloud key generation by credentialId. Kept when
  // the key is removed so an older Lock can be rechecked during sign-in.
  hardwareCloudSyncKeyGenerations?: Record<string, number>;
  cloudSyncReconciliation?: ICloudSyncReconciliationPersistState;
  cloudSyncAccountApplyVersion?: 2;
  publicAccountSnapshotStatus?: {
    needsUpdate: number;
    pending: number;
    conflicts: number;
    rejected: number;
    added: number;
    unchanged: number;
    deleted?: number;
  };
};
export const {
  target: primeCloudSyncPersistAtom,
  use: usePrimeCloudSyncPersistAtom,
} = globalAtom<IPrimeCloudSyncPersistAtomData>({
  name: EAtomNames.primeCloudSyncPersistAtom,
  persist: true,
  initialValue: {
    isCloudSyncEnabled: false,
    hasEverEnabledOneKeyIdSync: false,
    hasEverEnabledKeylessSync: false,
    isCloudSyncEnabledKeyless: false,
  },
});

export type IPrimeMasterPasswordPersistAtomData = {
  // masterPasswordHash: string; // never save in local storage, just in memory only
  // encryptedMasterPassword: string; // never save encrypted master password in local storage
  masterPasswordUUID: string; // pwdHash
  encryptedSecurityPasswordR1: string;
};
export const {
  target: primeMasterPasswordPersistAtom,
  use: usePrimeMasterPasswordPersistAtom,
} = globalAtom<IPrimeMasterPasswordPersistAtomData>({
  name: EAtomNames.primeMasterPasswordPersistAtom,
  persist: true,
  initialValue: {
    masterPasswordUUID: '',
    encryptedSecurityPasswordR1: '',
  },
});

export const {
  target: primeServerMasterPasswordStatusAtom,
  use: usePrimeServerMasterPasswordStatusAtom,
} = globalAtom<{
  isServerMasterPasswordSet: boolean;
}>({
  name: EAtomNames.primeServerMasterPasswordStatusAtom,
  initialValue: {
    isServerMasterPasswordSet: false,
  },
});

export type IPrimeInitAtomData = {
  isReady: boolean;
};
export const { target: primeInitAtom, use: usePrimeInitAtom } =
  globalAtom<IPrimeInitAtomData>({
    name: EAtomNames.primeInitAtom,
    initialValue: {
      isReady: false,
    },
  });

export type IPrimeLoginDialogAtomPasswordData = {
  promiseId: number;
  isRegister?: boolean;
  email: string;
  isVerifyMasterPassword?: boolean;
  isChangeMasterPassword?: boolean;
  serverUserInfo?: IPrimeServerUserInfo;
};

export type IPrimeLoginDialogAtomEmailCodeData = {
  promiseId: number;
  email: string;
  verifyUUID: string;
};
export type IForgetMasterPasswordDialogData = {
  promiseId: number;
};
export type IPrimeLoginDialogAtomData = {
  promptPrimeLoginEmailDialog: number | undefined; // number is promiseId
  promptPrimeLoginPasswordDialog: IPrimeLoginDialogAtomPasswordData | undefined;
  promptPrimeLoginEmailCodeDialog:
    | IPrimeLoginDialogAtomEmailCodeData
    | undefined;
  promptForgetMasterPasswordDialog: IForgetMasterPasswordDialogData | undefined;
};
export type IPrimeLoginDialogKeys = keyof IPrimeLoginDialogAtomData;
export const { target: primeLoginDialogAtom, use: usePrimeLoginDialogAtom } =
  globalAtom<IPrimeLoginDialogAtomData>({
    name: EAtomNames.primeLoginDialogAtom,
    initialValue: {
      promptPrimeLoginEmailDialog: undefined,
      promptPrimeLoginPasswordDialog: undefined,
      promptPrimeLoginEmailCodeDialog: undefined,
      promptForgetMasterPasswordDialog: undefined,
    },
  });

export enum EPrimeTransferStatus {
  init = 'init',
  paired = 'paired',
  transferring = 'transferring',
}
export type IPrimeTransferImportProgressTotalDetailInfo = {
  defaultNetworks: {
    networkId: string;
    deriveType: IAccountDeriveTypes;
  }[];
  hdWallets: {
    [walletId: string]: {
      accountsCount?: number;
      walletItemId?: string;
      walletId?: string;
    };
  };
  importedAccounts: {
    accountsCount?: number;
  };
  watchingAccounts: {
    accountsCount?: number;
  };
};
export type IPrimeTransferAtomData = {
  shouldPreventExit: boolean;
  websocketConnected: boolean;
  websocketReconnecting: boolean;
  websocketError: string | undefined;
  websocketEndpointUpdatedAt: number | undefined;
  status: EPrimeTransferStatus;
  pairedRoomId: string | undefined;
  myCreatedRoomId: string | undefined;
  myUserId: string | undefined;
  refreshQrcodeHook?: number | undefined;
  exitGeneration?: number;
  transferDirection:
    | {
        fromUserId: string | undefined;
        toUserId: string | undefined;
        randomNumber: string | undefined;
      }
    | undefined;
  importCurrentCreatingTarget?: string;
  networkProgress?: IPrimeTransferNetworkProgress;
  preparationProgress?: IPrimeTransferPreparationProgress;
  importProgress?: {
    taskUUID?: string;
    totalDetailInfo?: IPrimeTransferImportProgressTotalDetailInfo;
    total: number;
    current: number;
    isImporting: boolean;
    stats?: {
      errorsInfo: {
        category: string;
        walletId: string;
        accountId: string;
        networkInfo: string;
        error: string;
      }[];
      progressTotal: number;
      progressCurrent: number;
    };
  };
};
export const { target: primeTransferAtom, use: usePrimeTransferAtom } =
  globalAtom<IPrimeTransferAtomData>({
    name: EAtomNames.primeTransferAtom,
    initialValue: {
      shouldPreventExit: false,
      websocketConnected: false,
      websocketReconnecting: false,
      websocketError: undefined,
      websocketEndpointUpdatedAt: undefined,
      status: EPrimeTransferStatus.init,
      pairedRoomId: undefined,
      myCreatedRoomId: undefined,
      myUserId: undefined,
      transferDirection: undefined,
      importProgress: undefined,
      refreshQrcodeHook: undefined,
    },
  });

export const primeFreeTrialAtomInitialValue: IPrimeFreeTrialAtomData = {
  config: { status: 'idle' },
  quota: { status: 'idle' },
};
// Free-trial display snapshot. Not persisted: the background refreshes it on
// login, feature entry and metering; the server stays the source of truth.
export const { target: primeFreeTrialAtom, use: usePrimeFreeTrialAtom } =
  globalAtom<IPrimeFreeTrialAtomData>({
    name: EAtomNames.primeFreeTrialAtom,
    initialValue: cloneDeep(primeFreeTrialAtomInitialValue),
  });
