// TODO rename ICoreApi to ICore

import type {
  ISecretPrivateKeyInfo,
  ISecretPublicKeyInfo,
} from '@onekeyhq/core/src/secret';
import type { IPbkdf2KdfParams } from '@onekeyhq/shared/src/appCrypto/modules/pbkdf2';
import type { EHyperLiquidAgentName } from '@onekeyhq/shared/src/consts/perp';
import type { ECoreApiExportedSecretKeyType } from '@onekeyhq/shared/src/types/coreEnums';
import type { IHardwareGetPubOrAddressExtraInfo } from '@onekeyhq/shared/types/device';

import type { EAddressEncodings } from './coreEnums';
import type { ICurveName } from './coreTypesBase';
import type { IUnsignedMessage } from './coreTypesMessage';
import type { IUnsignedTxPro } from './coreTypesTx';
import type { IBtcForkNetwork } from '../chains/btc/types';

export * from './coreEnums';
export * from './coreTypesBase';
export * from './coreTypesMessage';
export * from './coreTypesTx';

// ----------------------------------------------

export type ICoreApiNetworkInfo = {
  networkChainCode: string;
  chainId: string;
  networkId: string;
  networkImpl: string;
  addressPrefix?: string;
  curve?: ICurveName;
  isTestnet?: boolean;
};
export type ICoreApiGetAddressesQueryHdBase = {
  networkInfo: ICoreApiNetworkInfo;
  template: string;
  hdCredential: ICoreHdCredentialEncryptHex;
  password: string;
  indexes: number[];
  addressEncoding: EAddressEncodings | undefined;
  hdCredentialCacheScopeId?: string;
} & IPbkdf2KdfParams;
export type ICoreApiGetAddressesQueryHdEvm = ICoreApiGetAddressesQueryHdBase;
export type ICoreApiGetAddressesQueryHdBtc = Omit<
  ICoreApiGetAddressesQueryHdBase,
  'addressEncoding'
> & {
  addressEncoding: EAddressEncodings;
};
export type ICoreApiGetAddressesQueryHdTon = Omit<
  ICoreApiGetAddressesQueryHdBase,
  'addressEncoding'
> & {
  addressEncoding: EAddressEncodings;
};

export type ICoreApiGetAddressesQueryHd =
  | ICoreApiGetAddressesQueryHdBase
  | ICoreApiGetAddressesQueryHdBtc;

export type ICoreApiGetAddressQueryImportedBase = {
  networkInfo: ICoreApiNetworkInfo;
  privateKeyRaw: string; // privateKey HEX format
  privateKeyInfo?: ISecretPrivateKeyInfo;
};
export type ICoreApiGetAddressQueryImportedBtc =
  ICoreApiGetAddressQueryImportedBase & {
    addressEncoding: EAddressEncodings | undefined;
  };
export type ICoreApiGetAddressQueryImportedTon =
  ICoreApiGetAddressQueryImportedBase & {
    addressEncoding: EAddressEncodings | undefined;
  };
export type ICoreApiGetAddressQueryImportedKaspa =
  ICoreApiGetAddressQueryImportedBase & {
    addressEncoding: EAddressEncodings | undefined;
  };
export type ICoreApiGetAddressQueryImported =
  | ICoreApiGetAddressQueryImportedBase
  | ICoreApiGetAddressQueryImportedBtc
  | ICoreApiGetAddressQueryImportedKaspa;
export type ICoreApiGetAddressQueryPublicKey = {
  networkInfo: ICoreApiNetworkInfo;
  publicKey: string; // xpub in BTC and other UTXO chain
  publicKeyInfo?: ISecretPublicKeyInfo;
  addressEncoding?: EAddressEncodings;
};
export type ICoreApiGetAddressItem = {
  address: string;
  publicKey: string; // TODO rename to pub
  // utxo use accountPrefixPath like    m/49'/0'/1'
  //           but not fullPath like    m/49'/0'/1'/0/0
  path?: string;
  relPath?: string;
  xpub?: string;
  xpubSegwit?: string;
  addresses?: { [relPathOrNetworkId: string]: string };
  __hwExtraInfo__: IHardwareGetPubOrAddressExtraInfo | undefined;
};
export type ICoreApiGetAddressesResult = {
  addresses: ICoreApiGetAddressItem[];
};
export { ECoreApiExportedSecretKeyType } from '@onekeyhq/shared/src/types/coreEnums';
export type IExportKeyType = 'privateKey' | 'publicKey' | 'mnemonic';
export type ICoreApiGetExportedSecretKey = ICoreApiSignBasePayload & {
  keyType: ECoreApiExportedSecretKeyType;
  addressEncoding?: EAddressEncodings;
};
// ----------------------------------------------
export type ICoreApiPrivateKeysMap = {
  // path type
  //   simple: full path
  //     utxo: base path
  // imported: ""
  [path: string]: string; // encryptedPrivateKey by password
};
export type ICoreApiSignAccount = {
  address: string;
  path: string;
  pub?: string;
  pubKey?: string; // TODO rename to pub?
  xpub?: string;
  template?: string;
};
export type ICoreApiValidateXpubParams = {
  xpub: string;
  btcForkNetwork: IBtcForkNetwork;
};
export type ICoreApiValidateXprvtParams = {
  xprvt: string;
  btcForkNetwork: IBtcForkNetwork;
};
export type ICoreApiSignBasePayload = {
  networkInfo: ICoreApiNetworkInfo;
  btcExtraInfo?: ICoreApiSignBtcExtraInfo;

  password: string;
  credentials: ICoreCredentialsInfo;

  account: ICoreApiSignAccount;
  relPaths?: string[]; // used for get privateKey of other utxo address
  signOnly?: boolean;

  // addressEncoding other derive address
  addressEncoding?: EAddressEncodings;
} & IPbkdf2KdfParams;
export type ICoreApiSignBtcExtraInfo = {
  inputAddressesEncodings?: Array<EAddressEncodings | undefined>;
  nonWitnessPrevTxs?: {
    [txid: string]: string; // rawTx string
  };
  pathToAddresses: {
    [fullPath: string]: {
      address: string;
      relPath: string;
      fullPath: string;
    };
  };
  addressToPath: {
    [address: string]: {
      address: string;
      relPath: string;
      fullPath: string;
    };
  };
};
export type ICoreApiSignTxPayload = ICoreApiSignBasePayload & {
  unsignedTx: IUnsignedTxPro;
};
export type ICoreApiSignMsgPayload = ICoreApiSignBasePayload & {
  unsignedMsg: IUnsignedMessage;
  onSpaceSwapMessageSigned?: (message: string) => void;
};
export type ICoreApiGetPrivateKeysMapHdQuery = {
  account: {
    path: string;
    address: string;
  };
  password: string;
  hdCredential: ICoreHdCredentialEncryptHex;
  relPaths?: string[];
} & IPbkdf2KdfParams;
export type ICoreImportedCredential = {
  // rawPrivateKey
  privateKey: string;
};
export type ICoreImportedCredentialEncryptHex = string;

export type ICoreHyperLiquidAgentCredential = {
  userAddress: string;
  agentName: EHyperLiquidAgentName;
  privateKey: string;
  agentAddress: string;
  validUntil: number;
};
export type ICoreHyperLiquidAgentCredentialEncryptHex = string;

export type ICoreHdCredential = {
  seed: string; // rawSeed
  entropy: string; // rawEntropy
};
export type ICoreHdCredentialEncryptHex = string;

export enum ECoreCredentialType {
  hd = 'hd',
  imported = 'imported',
}
export type ICoreCredentialsInfo = {
  hd?: ICoreHdCredentialEncryptHex;
  imported?: ICoreImportedCredentialEncryptHex;
};
