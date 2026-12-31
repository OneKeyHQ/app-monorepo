import type {
  IDBAccount,
  IDBDevice,
  IDBIndexedAccount,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import type { IAccountSelectorAccountsListSectionData } from '@onekeyhq/kit-bg/src/dbs/simple/entity/SimpleDbEntityAccountSelector';
import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';
import type { ILocalSecretEnvelopeCredentialIssue } from '@onekeyhq/shared/src/errors/utils/localSecretEnvelopeErrorData';

// What an account is asked for, as the app's own selector is told (IAccountSelectorRouteParams).
export type IPickParams = {
  num: number;
  linkNetwork?: boolean;
  linkNetworkId?: string;
  // The kind of address meant there.
  linkNetworkDeriveType?: IAccountDeriveTypes;
  // Not only to choose from: wallets and accounts can be added, managed and put in order.
  editable?: boolean;
  keepAllOtherAccounts?: boolean;
  allowSelectEmptyAccount?: boolean;
  hideNonBackedUpWallet?: boolean;
  hideAddress?: boolean;
};

// A site that goes along with what is picked. The accounts listed are the wallet's own all the same.
export type IPickSite = {
  origin: string;
  networkId?: string;
  // The kind of address it is given now.
  deriveType?: IAccountDeriveTypes;
  // Gives it another, which is the app's default there from then on. False where it stays as it was.
  changeType: (deriveType: IAccountDeriveTypes) => Promise<boolean>;
};

export type IPerson = {
  key: string;
  name: string;
  account?: IDBAccount;
  indexedAccount?: IDBIndexedAccount;
  avatarNetworkId?: string;
  address: string;
  // None on the network that is on.
  noAddress: boolean;
  // And one is wanted there: it is made first.
  needsAddress: boolean;
  creating: boolean;
  current: boolean;
  money?: string;
  // It was asked for and there is none to say, which is not the same as nothing being there.
  unread: boolean;
  // An imported key this computer cannot read any more.
  unreadable?: ILocalSecretEnvelopeCredentialIssue;
  // Of another wallet, which is not connected now.
  away?: boolean;
  // The address a search found it by.
  found?: string;
};

export type IGroup = {
  id: string;
  name: string;
  wallet: IDBWallet;
  device?: IDBDevice;
  // For a hidden wallet, the standard one of its device.
  parent?: IDBWallet;
  // The name of the device it is on, when that holds more than this one wallet (homes.ts).
  on?: string;
  // The device is there, its standard wallet is not.
  missing: boolean;
  // Its accounts could not be read, which is not the same as having none.
  failed?: boolean;
  // Watched, imported and connected accounts: each is its own, there is no wallet to add to.
  others: boolean;
  section?: IAccountSelectorAccountsListSectionData;
  people: IPerson[];
};

// What a search leaves of a wallet: `hits`, how many of its first ones were found by themselves.
export type IFound = IGroup & { hits?: number };

// A place accounts are in: a device, or a wallet of the app's.
export type IHome = {
  id: string;
  name: string;
  // The device, or the wallet itself.
  group: IGroup;
  isDevice: boolean;
  wallets: IGroup[];
};
