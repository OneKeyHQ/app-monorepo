import type {
  IDBAccount,
  IDBCloudSyncItem,
  IDBDevice,
  IDBIndexedAccount,
  IDBWallet,
  IDBWalletType,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import type { IAddressItem } from '@onekeyhq/shared/types/addressBook';
import type { IBrowserBookmark } from '@onekeyhq/shared/types/discovery';

import type {
  ICloudSyncReconciliationContract,
  ICloudSyncReconciliationRequest,
} from './cloudSyncReconciliation';
import type {
  ICloudPublicAccountSnapshot,
  ICloudPublicAccountSnapshotV4Shell,
} from './publicAccountSnapshot';
import type { IServerNetwork } from '..';
import type { EPrimeCloudSyncDataType } from '../../src/consts/primeConsts';
import type { IAvatarInfo } from '../../src/utils/emojiUtils';
import type { IQrWalletAirGapAccount } from '../account';
import type { IBotWalletMetadata, IBotWalletStatus } from '../botWallet';
import type { IDBCustomRpc } from '../customRpc';
import type { IOneKeyDeviceFeatures, IOneKeyDeviceType } from '../device';
import type { IKeylessCloudSyncCredential } from '../keylessCloudSync';
import type { IMarketWatchListItemV2 } from '../market';
import type { ICloudSyncCustomToken } from '../token';
import type { EFirmwareType } from '@onekeyfe/hd-shared';

export type EOneKeyAppFirmwareType = EFirmwareType;
export type IWalletAvatar = IAvatarInfo;

// for user to manual resolve diff items
export type ICloudSyncServerDiffItem = {
  serverToLocalItem: IDBCloudSyncItem;
  localItem: IDBCloudSyncItem | undefined;
  serverPayload:
    | ICloudSyncPayloadLock
    | ICloudSyncPayloadWallet
    | ICloudSyncPayloadQrWallet
    | ICloudSyncPayloadBotWallet
    | ICloudSyncPayloadAccount
    | ICloudSyncPayloadIndexedAccount
    | ICloudSyncPayloadBrowserBookmark
    | ICloudSyncPayloadMarketWatchList
    | ICloudSyncPayloadCustomRpc
    | ICloudSyncPayloadCustomToken
    | ICloudSyncPayloadCustomNetwork
    | ICloudSyncPayloadAddressBook
    | undefined;
  record:
    | IDBWallet
    | ICloudSyncBotWalletRecord
    | IDBAccount
    | IDBIndexedAccount
    | IBrowserBookmark
    | IMarketWatchListItemV2
    | IDBCustomRpc
    | IServerNetwork
    | IAddressItem
    | ICloudSyncCustomToken // CustomToken
    | undefined;
};

export type IStartServerSyncFlowParams = {
  localMutation?: boolean;
  isFlush?: boolean;
  encryptedSecurityPasswordR1ForServer?: string;
  setUndefinedTimeToNow?: boolean;
  throwError?: boolean;
  callerName?: string;
  noDebounceUpload?: boolean;
  forceSync?: boolean;
  // Only explicit user retry/sync actions may bypass automatic backoff.
  bypassRetryBackoff?: boolean;
};

export type ICloudSyncServerItem = {
  data: string;
  dataTimestamp: number | undefined;
  dataType: EPrimeCloudSyncDataType;
  isDeleted: boolean;
  pwdHash: string; // TODO server should return pwdHash
  key: string;
  // nonce: number;
  // userId: string; supabase user id
};
export type ICloudSyncServerItemByDownloaded = {
  data: string;
  dataTimestamp: number;
  dataType: EPrimeCloudSyncDataType;
  isDeleted: boolean;
  pwdHash: string;
  key: string;
  // nonce: number; // TODO remove
  // pwdHash: string;
  // pwdTimestamp: number;
  // createdAt: string;
  // updatedAt: string;
  // userId: string;
};

export type ICloudSyncCheckServerStatusPostData = {
  localData: {
    key: string;
    dataTimestamp: number | undefined;
    dataType: EPrimeCloudSyncDataType;
  }[];
  onlyCheckLocalDataType: EPrimeCloudSyncDataType[];
  nonce: number;
  pwdHash: string | undefined;
  reconciliation?: ICloudSyncReconciliationRequest;
};

export type ICloudSyncCheckServerStatusResult = {
  deleted: string[];
  diff: ICloudSyncServerItem[];
  updated: ICloudSyncServerItem[];
  obsoleted: string[];
  pwdHash: string;
  serverTime: number;
  // Absent for legacy full responses; recognized declarations opt into pagination.
  reconciliation?: ICloudSyncReconciliationContract;
};

export type ICloudSyncDownloadPostData = {
  skip?: number;
  limit?: number;
  includeDeleted?: boolean;
};

export type ICloudSyncDownloadResult = {
  nonce: number; // TODO add nonce here
  serverData: ICloudSyncServerItemByDownloaded[];
  pwdHash: string;
};

export type ICloudSyncUploadPostData = {
  localData: ICloudSyncServerItem[];
  nonce: number;
  pwdHash: string;
  lock?: ICloudSyncServerItem | null | undefined;
};

export type ICloudSyncUploadResult = {
  nonce: number;
  created: number;
  updated: number;
};

export type ICloudSyncCredential = {
  primeAccountSalt: string;
  securityPasswordR1: string;
  masterPasswordUUID: string; // pwdHash
  keylessCredential?: IKeylessCloudSyncCredential;
};
export type ICloudSyncCredentialForLock = Omit<
  ICloudSyncCredential,
  'securityPasswordR1'
> & {
  securityPasswordR1: 'lock';
};
export type ICloudSyncDBRecord =
  | IDBWallet
  | ICloudSyncBotWalletRecord
  | IDBAccount
  | IDBIndexedAccount
  | IBrowserBookmark
  | IMarketWatchListItemV2
  | IDBCustomRpc
  | IServerNetwork // CustomNetwork
  | IAddressItem
  | ICloudSyncCustomToken; // CustomToken
export type ICloudSyncDBRecords =
  | IDBWallet[]
  | ICloudSyncBotWalletRecord[]
  | IDBAccount[]
  | IDBIndexedAccount[]
  | IBrowserBookmark[]
  | IMarketWatchListItemV2[]
  | IDBCustomRpc[]
  | IServerNetwork[] // CustomNetwork
  | IAddressItem[]
  | ICloudSyncCustomToken[]; // CustomToken

// sync target --------------------------------

export type ICloudSyncTargetBase = {
  targetId: string; // walletId, indexedAccountId, accountId, bookmarkUrl
};
export type ICloudSyncTargetWallet = ICloudSyncTargetBase & {
  dataType: EPrimeCloudSyncDataType.Wallet;
  wallet: IDBWallet & ICloudSyncPayloadDbWalletFields;
  dbDevice: IDBDevice | undefined;
};

export type ICloudSyncTargetQrWallet = ICloudSyncTargetBase & {
  dataType: EPrimeCloudSyncDataType.QrWallet;
  wallet: IDBWallet & ICloudSyncPayloadDbWalletFields;
  dbDevice: IDBDevice | undefined;
};

export type ICloudSyncBotWalletRecord = {
  walletId: string;
  metadata: IBotWalletMetadata;
};

export type ICloudSyncTargetBotWallet = ICloudSyncTargetBase & {
  dataType: EPrimeCloudSyncDataType.BotWallet;
  walletId: string;
  parentKeylessWalletId: string;
  walletHash: string | undefined;
  metadata: IBotWalletMetadata;
  wallet: (IDBWallet & ICloudSyncPayloadDbWalletFields) | undefined;
};

export type ICloudSyncTargetIndexedAccount = ICloudSyncTargetBase & {
  dataType: EPrimeCloudSyncDataType.IndexedAccount;
  indexedAccount: IDBIndexedAccount & { name: string; index: number };
  wallet: (IDBWallet & ICloudSyncPayloadDbWalletFields) | undefined;
  // dbDevice: IDBDevice | undefined;
};

export type ICloudSyncTargetAccount = ICloudSyncTargetBase & {
  dataType: EPrimeCloudSyncDataType.Account;
  account: IDBAccount & { name: string };
  wallet?: IDBWallet;
  dbDevice?: IDBDevice;
};

export type ICloudSyncTargetLock = ICloudSyncTargetBase & {
  dataType: EPrimeCloudSyncDataType.Lock;
  targetId: 'lock';
  encryptedSecurityPasswordR1ForServer: string;
};

export type ICloudSyncTargetBrowserBookmark = ICloudSyncTargetBase & {
  dataType: EPrimeCloudSyncDataType.BrowserBookmark;
  bookmark: IBrowserBookmark;
};

export type ICloudSyncTargetMarketWatchList = ICloudSyncTargetBase & {
  dataType: EPrimeCloudSyncDataType.MarketWatchList;
  watchListItem: IMarketWatchListItemV2;
};

export type ICloudSyncTargetCustomRpc = ICloudSyncTargetBase & {
  dataType: EPrimeCloudSyncDataType.CustomRpc;
  customRpc: IDBCustomRpc;
};

export type ICloudSyncTargetCustomToken = ICloudSyncTargetBase & {
  dataType: EPrimeCloudSyncDataType.CustomToken;
  customToken: ICloudSyncCustomToken;
};

export type ICloudSyncTargetCustomNetwork = ICloudSyncTargetBase & {
  dataType: EPrimeCloudSyncDataType.CustomNetwork;
  customNetwork: IServerNetwork;
  customRpc: IDBCustomRpc;
};

export type ICloudSyncTargetAddressBook = ICloudSyncTargetBase & {
  dataType: EPrimeCloudSyncDataType.AddressBook;
  addressBookItem: IAddressItem;
};

export interface ICloudSyncTargetMap {
  [EPrimeCloudSyncDataType.Wallet]: ICloudSyncTargetWallet;
  [EPrimeCloudSyncDataType.QrWallet]: ICloudSyncTargetQrWallet;
  [EPrimeCloudSyncDataType.BotWallet]: ICloudSyncTargetBotWallet;
  [EPrimeCloudSyncDataType.Account]: ICloudSyncTargetAccount;
  [EPrimeCloudSyncDataType.IndexedAccount]: ICloudSyncTargetIndexedAccount;
  [EPrimeCloudSyncDataType.Lock]: ICloudSyncTargetLock;
  [EPrimeCloudSyncDataType.BrowserBookmark]: ICloudSyncTargetBrowserBookmark;
  [EPrimeCloudSyncDataType.MarketWatchList]: ICloudSyncTargetMarketWatchList;
  [EPrimeCloudSyncDataType.AddressBook]: ICloudSyncTargetAddressBook;
  [EPrimeCloudSyncDataType.CustomRpc]: ICloudSyncTargetCustomRpc;
  [EPrimeCloudSyncDataType.CustomToken]: ICloudSyncTargetCustomToken;
  [EPrimeCloudSyncDataType.CustomNetwork]: ICloudSyncTargetCustomNetwork;
}

// key info --------------------------------
type ICloudSyncKeyInfoBase = {
  key: string;
  rawKey: string;
};
export type ICloudSyncKeyInfoWallet = ICloudSyncKeyInfoBase & {
  dataType: EPrimeCloudSyncDataType.Wallet;
  payload: ICloudSyncPayloadWallet;
  // walletType: IDBWalletType;
  // walletHash: string | undefined;
  // hwDeviceId: string | undefined;
};
export type ICloudSyncKeyInfoQrWallet = ICloudSyncKeyInfoBase & {
  dataType: EPrimeCloudSyncDataType.QrWallet;
  payload: ICloudSyncPayloadQrWallet;
};
export type ICloudSyncKeyInfoBotWallet = ICloudSyncKeyInfoBase & {
  dataType: EPrimeCloudSyncDataType.BotWallet;
  payload: ICloudSyncPayloadBotWallet;
};
export type ICloudSyncKeyInfoAccount = ICloudSyncKeyInfoBase & {
  dataType: EPrimeCloudSyncDataType.Account;
  payload: ICloudSyncPayloadAccount;
};
export type ICloudSyncKeyInfoIndexedAccount = ICloudSyncKeyInfoBase & {
  dataType: EPrimeCloudSyncDataType.IndexedAccount;
  payload: ICloudSyncPayloadIndexedAccount;
};
export type ICloudSyncKeyInfoLock = ICloudSyncKeyInfoBase & {
  dataType: EPrimeCloudSyncDataType.Lock;
  payload: ICloudSyncPayloadLock;
};

export type ICloudSyncKeyInfoBrowserBookmark = ICloudSyncKeyInfoBase & {
  dataType: EPrimeCloudSyncDataType.BrowserBookmark;
  payload: ICloudSyncPayloadBrowserBookmark;
};

export type ICloudSyncKeyInfoMarketWatchList = ICloudSyncKeyInfoBase & {
  dataType: EPrimeCloudSyncDataType.MarketWatchList;
  payload: ICloudSyncPayloadMarketWatchList;
};

export type ICloudSyncKeyInfoCustomRpc = ICloudSyncKeyInfoBase & {
  dataType: EPrimeCloudSyncDataType.CustomRpc;
  payload: ICloudSyncPayloadCustomRpc;
};

export type ICloudSyncKeyInfoCustomToken = ICloudSyncKeyInfoBase & {
  dataType: EPrimeCloudSyncDataType.CustomToken;
  payload: ICloudSyncPayloadCustomToken;
};

export type ICloudSyncKeyInfoCustomNetwork = ICloudSyncKeyInfoBase & {
  dataType: EPrimeCloudSyncDataType.CustomNetwork;
  payload: ICloudSyncPayloadCustomNetwork;
};

export type ICloudSyncKeyInfoAddressBook = ICloudSyncKeyInfoBase & {
  dataType: EPrimeCloudSyncDataType.AddressBook;
  payload: ICloudSyncPayloadAddressBook;
};

export interface ICloudSyncKeyInfoMap {
  [EPrimeCloudSyncDataType.Wallet]: ICloudSyncKeyInfoWallet;
  [EPrimeCloudSyncDataType.QrWallet]: ICloudSyncKeyInfoQrWallet;
  [EPrimeCloudSyncDataType.BotWallet]: ICloudSyncKeyInfoBotWallet;
  [EPrimeCloudSyncDataType.Account]: ICloudSyncKeyInfoAccount;
  [EPrimeCloudSyncDataType.IndexedAccount]: ICloudSyncKeyInfoIndexedAccount;
  [EPrimeCloudSyncDataType.Lock]: ICloudSyncKeyInfoLock;
  [EPrimeCloudSyncDataType.BrowserBookmark]: ICloudSyncKeyInfoBrowserBookmark;
  [EPrimeCloudSyncDataType.MarketWatchList]: ICloudSyncKeyInfoMarketWatchList;
  [EPrimeCloudSyncDataType.AddressBook]: ICloudSyncKeyInfoAddressBook;
  [EPrimeCloudSyncDataType.CustomRpc]: ICloudSyncKeyInfoCustomRpc;
  [EPrimeCloudSyncDataType.CustomToken]: ICloudSyncKeyInfoCustomToken;
  [EPrimeCloudSyncDataType.CustomNetwork]: ICloudSyncKeyInfoCustomNetwork;
}

// payload --------------------------------
export type ICloudSyncPayloadDbWalletFields = {
  name: string;
  avatarInfo: IAvatarInfo | undefined;
};
export type ICloudSyncPayloadWallet = {
  firstEvmAddress?: string;
  name: string;
  avatar: IAvatarInfo | undefined;
  //
  walletHash: string | undefined; // hd wallet only ( hashed mnemonic )
  hwDeviceId: string | undefined;
  passphraseState: string | undefined;
  walletType: IDBWalletType | undefined;
};

export type ICloudSyncPayloadQrWallet = {
  isDeleted?: true;
  deletedAt?: number;
  qrDevice: {
    deviceId: string;
    deviceType: IOneKeyDeviceType;
    name: string;
    features?: IOneKeyDeviceFeatures & {
      $app_firmware_type?: EOneKeyAppFirmwareType;
    };
  };
  wallet: {
    xfp: string;
    passphraseState?: string;
    name: string;
    avatar?: IWalletAvatar;
    isCustomAvatar?: boolean;
    firstEvmAddress?: string;
    firmwareTypeAtCreated?: EOneKeyAppFirmwareType;
    airGapAccounts: IQrWalletAirGapAccount[];
  };
};

export type ICloudSyncPayloadBotWallet = {
  walletId: string;
  parentKeylessWalletId: string;
  walletHash: string | undefined;
  name: string;
  avatar: IAvatarInfo | undefined;
  index: number;
  visible: boolean;
  status: IBotWalletStatus;
  deactivatedAt?: number;
  createdAt: number;
};
export type ICloudSyncPayloadAccount = {
  name: string;
  accountId: string;
  publicAccountSnapshot?:
    | ICloudPublicAccountSnapshot
    | ICloudPublicAccountSnapshotV4Shell;
};
export type ICloudSyncPayloadIndexedAccount = {
  name: string;
  index: number;
  walletXfp: string;
  //
  // walletHash: string | undefined;
  // hwDeviceId: string | undefined;
  // passphraseState: string | undefined;
  // walletType: IDBWalletType | undefined;
};
export type ICloudSyncPayloadLock = {
  message: 'lock';
  encryptedSecurityPasswordR1ForServer: string;
};

export type ICloudSyncPayloadBrowserBookmark = IBrowserBookmark;

export type ICloudSyncPayloadMarketWatchList = IMarketWatchListItemV2;

export type ICloudSyncPayloadCustomRpc = IDBCustomRpc;

export type ICloudSyncPayloadCustomToken = {
  customToken: ICloudSyncCustomToken;
};

export type ICloudSyncPayloadCustomNetwork = {
  customNetwork: IServerNetwork;
  customRpc: IDBCustomRpc;
};

export type ICloudSyncPayloadAddressBook = {
  networkImpl: string;
  addressBookItem: IAddressItem & {
    id: ''; // id is local uuid, should not be sync
  };
};

export type ICloudSyncPayload =
  | ICloudSyncPayloadWallet
  | ICloudSyncPayloadQrWallet
  | ICloudSyncPayloadBotWallet
  | ICloudSyncPayloadAccount
  | ICloudSyncPayloadIndexedAccount
  | ICloudSyncPayloadLock
  | ICloudSyncPayloadBrowserBookmark
  | ICloudSyncPayloadMarketWatchList
  | ICloudSyncPayloadAddressBook
  | ICloudSyncPayloadCustomRpc
  | ICloudSyncPayloadCustomToken
  | ICloudSyncPayloadCustomNetwork;

export interface ICloudSyncPayloadMap {
  [EPrimeCloudSyncDataType.Wallet]: ICloudSyncPayloadWallet;
  [EPrimeCloudSyncDataType.QrWallet]: ICloudSyncPayloadQrWallet;
  [EPrimeCloudSyncDataType.BotWallet]: ICloudSyncPayloadBotWallet;
  [EPrimeCloudSyncDataType.Account]: ICloudSyncPayloadAccount;
  [EPrimeCloudSyncDataType.IndexedAccount]: ICloudSyncPayloadIndexedAccount;
  [EPrimeCloudSyncDataType.Lock]: ICloudSyncPayloadLock;
  [EPrimeCloudSyncDataType.BrowserBookmark]: ICloudSyncPayloadBrowserBookmark;
  [EPrimeCloudSyncDataType.MarketWatchList]: ICloudSyncPayloadMarketWatchList;
  [EPrimeCloudSyncDataType.AddressBook]: ICloudSyncPayloadAddressBook;
  [EPrimeCloudSyncDataType.CustomRpc]: ICloudSyncPayloadCustomRpc;
  [EPrimeCloudSyncDataType.CustomToken]: ICloudSyncPayloadCustomToken;
  [EPrimeCloudSyncDataType.CustomNetwork]: ICloudSyncPayloadCustomNetwork;
}

export type IExistingSyncItemsInfo<T extends EPrimeCloudSyncDataType> = {
  [targetId: string]: {
    syncItem: IDBCloudSyncItem;
    syncPayload: ICloudSyncPayloadMap[T];
    target: ICloudSyncTargetMap[T];
  };
};

type ICloudSyncRawDataJsonBase = { rawKey: string };
// TODO use ICloudSyncPayloadMap instead
export type ICloudSyncRawDataJson =
  | (ICloudSyncRawDataJsonBase & {
      dataType: EPrimeCloudSyncDataType.Wallet;
      payload: ICloudSyncPayloadWallet;
    })
  | (ICloudSyncRawDataJsonBase & {
      dataType: EPrimeCloudSyncDataType.QrWallet;
      payload: ICloudSyncPayloadQrWallet;
    })
  | (ICloudSyncRawDataJsonBase & {
      dataType: EPrimeCloudSyncDataType.BotWallet;
      payload: ICloudSyncPayloadBotWallet;
    })
  | (ICloudSyncRawDataJsonBase & {
      dataType: EPrimeCloudSyncDataType.Account;
      payload: ICloudSyncPayloadAccount;
    })
  | (ICloudSyncRawDataJsonBase & {
      dataType: EPrimeCloudSyncDataType.IndexedAccount;
      payload: ICloudSyncPayloadIndexedAccount;
    })
  | (ICloudSyncRawDataJsonBase & {
      dataType: EPrimeCloudSyncDataType.Lock;
      payload: ICloudSyncPayloadLock;
    })
  | (ICloudSyncRawDataJsonBase & {
      dataType: EPrimeCloudSyncDataType.BrowserBookmark;
      payload: ICloudSyncPayloadBrowserBookmark;
    })
  | (ICloudSyncRawDataJsonBase & {
      dataType: EPrimeCloudSyncDataType.MarketWatchList;
      payload: ICloudSyncPayloadMarketWatchList;
    })
  | (ICloudSyncRawDataJsonBase & {
      dataType: EPrimeCloudSyncDataType.AddressBook;
      payload: ICloudSyncPayloadAddressBook;
    })
  | (ICloudSyncRawDataJsonBase & {
      dataType: EPrimeCloudSyncDataType.CustomRpc;
      payload: ICloudSyncPayloadCustomRpc;
    })
  | (ICloudSyncRawDataJsonBase & {
      dataType: EPrimeCloudSyncDataType.CustomToken;
      payload: ICloudSyncPayloadCustomToken;
    })
  | (ICloudSyncRawDataJsonBase & {
      dataType: EPrimeCloudSyncDataType.CustomNetwork;
      payload: ICloudSyncPayloadCustomNetwork;
    });
