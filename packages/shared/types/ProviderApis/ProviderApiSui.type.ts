import type {
  SignedTransaction,
  SuiSignAndExecuteTransactionInput,
  SuiSignTransactionInput,
} from '@mysten/wallet-standard';

type IIdentifierString = `${string}:${string}`;
type IIdentifierArray = readonly IIdentifierString[];
type IWalletIcon = `data:image/${
  | 'svg+xml'
  | 'webp'
  | 'png'
  | 'gif'};base64,${string}`;

interface IWalletAccount {
  readonly address: string;
  readonly publicKey: Uint8Array;
  readonly chains: IIdentifierArray;
  readonly features: IIdentifierArray;
  readonly label?: string;
  readonly icon?: IWalletIcon;
}

export type ISuiExecuteTransactionRequestType =
  | 'WaitForEffectsCert'
  | 'WaitForLocalExecution';

export interface ISuiTransactionBlockResponseOptions {
  showBalanceChanges?: boolean;
  showEffects?: boolean;
  showEvents?: boolean;
  showInput?: boolean;
  showObjectChanges?: boolean;
  showRawEffects?: boolean;
  showRawInput?: boolean;
}

export type ISuiObjectOwner =
  | { AddressOwner: string }
  | { ObjectOwner: string }
  | { Shared: { initial_shared_version: number } }
  | { ConsensusAddressOwner: { owner: string; start_version: number } }
  | 'Immutable';

export interface ISuiObjectRef {
  objectId: string;
  version: number;
  digest: string;
}

export interface ISuiOwnedObjectRef {
  owner: ISuiObjectOwner;
  reference: ISuiObjectRef;
}

export interface ISuiGasCostSummary {
  computationCost: string;
  storageCost: string;
  storageRebate: string;
  nonRefundableStorageFee: string;
}

export interface ISuiTransactionEffects {
  messageVersion: 'v1';
  status: { status: 'success' } | { status: 'failure'; error?: string };
  executedEpoch: string;
  gasUsed: ISuiGasCostSummary;
  transactionDigest: string;
  gasObject: ISuiOwnedObjectRef;
  eventsDigest?: string;
  abortError?: {
    module_id?: string;
    function?: string;
    line?: number;
    error_code?: number;
  };
  modifiedAtVersions?: Array<{ objectId: string; sequenceNumber: string }>;
  sharedObjects?: ISuiObjectRef[];
  created?: ISuiOwnedObjectRef[];
  mutated?: ISuiOwnedObjectRef[];
  unwrapped?: ISuiOwnedObjectRef[];
  deleted?: ISuiObjectRef[];
  unwrappedThenDeleted?: ISuiObjectRef[];
  wrapped?: ISuiObjectRef[];
  dependencies?: string[];
}

export interface ISuiEvent {
  id: { txDigest: string; eventSeq: string };
  packageId: string;
  transactionModule: string;
  sender: string;
  type: string;
  parsedJson: unknown;
  bcs: string;
  bcsEncoding: 'base64';
  timestampMs?: string | null;
}

export type ISuiObjectChange =
  | {
      type: 'published';
      packageId: string;
      version: string;
      digest: string;
      modules: string[];
    }
  | {
      type: 'transferred';
      sender: string;
      recipient: ISuiObjectOwner;
      objectType: string;
      objectId: string;
      version: string;
      digest: string;
    }
  | {
      type: 'mutated';
      sender: string;
      owner: ISuiObjectOwner;
      objectType: string;
      objectId: string;
      version: string;
      previousVersion: string;
      digest: string;
    }
  | {
      type: 'deleted';
      sender: string;
      objectType: string;
      objectId: string;
      version: string;
    }
  | {
      type: 'wrapped';
      sender: string;
      objectType: string;
      objectId: string;
      version: string;
    }
  | {
      type: 'created';
      sender: string;
      owner: ISuiObjectOwner;
      objectType: string;
      objectId: string;
      version: string;
      digest: string;
    };

export interface ISuiBalanceChange {
  owner: { AddressOwner: string };
  coinType: string;
  amount: string;
}

export interface ISuiTransactionBlockResponse {
  digest: string;
  confirmedLocalExecution?: boolean;
  transaction?: {
    data: {
      messageVersion: 'v1';
      sender: string;
      gasData: {
        budget: string;
        owner: string;
        payment: ISuiObjectRef[];
        price: string;
      };
      transaction: {
        kind: string;
        inputs: unknown[];
        transactions: unknown[];
      };
    };
    txSignatures: string[];
  };
  rawTransaction?: string;
  effects?: ISuiTransactionEffects;
  events?: ISuiEvent[];
  objectChanges?: ISuiObjectChange[];
  balanceChanges?: ISuiBalanceChange[];
  rawEffects?: number[];
  timestampMs?: string | null;
  checkpoint?: string | null;
  errors?: string[];
}

export type ISignAndExecuteTransactionBlockInput = {
  blockSerialize: string;
  walletSerialize: string;
  account: IWalletAccount;
  chain: IIdentifierString;
  requestType?: ISuiExecuteTransactionRequestType;
  options?: ISuiTransactionBlockResponseOptions;
};

export type ISignTransactionBlockInput = {
  blockSerialize: string;
  walletSerialize: string;
  account: IWalletAccount;
  chain: IIdentifierString;
};
// TODO: ISignTransactionBlockOutput type
export type ISignTransactionBlockOutput = any;

export type ISignMessageInput = {
  messageSerialize: string;
  walletSerialize: string;
  account: IWalletAccount;
};

export type IPushTxParams = {
  rawTx: string;
};
export type ITxInscription = {
  inscriptionId: string;
  inscriptionNumber: number;
  address: string;
  outputValue: number;
  preview: string;
  content: string;
  contentLength: number;
  contentType: string;
  contentBody: string;
  timestamp: number;
  genesisTransaction: string;
  location: string;
  output: string;
  offset: number;
};

export type IDecodedPsbt = {
  inputInfos: {
    txid: string;
    vout: number;
    address: string;
    value: number;
    sighashType?: number;
    inscriptions: ITxInscription[];
  }[];
  outputInfos: {
    address: string;
    value: number;
    inscriptions: ITxInscription[];
  }[];
  inscriptions: Record<string, ITxInscription>;
  feeRate: string;
  fee: string;
  hasScammerAddress: boolean;
  warning: string;
};

export interface ISuiSignMessageOutput {
  messageBytes: string;
  signature: string;
}

export type IOneKeySuiSignTransactionInput = Omit<
  SuiSignTransactionInput,
  'transaction' | 'signal'
> & {
  transaction: string;
};

export type IOneKeySuiSignTransactionOutput = SignedTransaction;

export type IOneKeySuiSignAndExecuteTransactionInput = Omit<
  SuiSignAndExecuteTransactionInput,
  'transaction' | 'signal'
> & {
  transaction: string;
};

// Wallet Standard 2.0 `sui:signAndExecuteTransaction` returns base64 BCS `effects`
// alongside `digest`, `bytes`, and `signature` (preserving extra fields such as `rawEffects`).
export type IOneKeySuiSignAndExecuteTransactionOutput = Omit<
  ISuiTransactionBlockResponse,
  'effects'
> & {
  bytes: string;
  signature: string;
  effects: string;
};
