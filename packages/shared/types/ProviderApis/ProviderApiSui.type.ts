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

export interface ISuiTransactionBlockResponse {
  digest: string;
  transaction?: Record<string, unknown> | null;
  rawTransaction?: string;
  effects?: {
    status?: {
      status?: 'success' | 'failure' | string;
      error?: string;
    };
    gasUsed?: {
      computationCost: string;
      storageCost: string;
      storageRebate: string;
      nonRefundableStorageFee: string;
    };
    transactionDigest?: string;
    [key: string]: unknown;
  } | null;
  events?: unknown[] | null;
  objectChanges?: unknown[] | null;
  balanceChanges?: Array<{
    owner:
      | { AddressOwner: string }
      | { ObjectOwner: string }
      | { Shared: { initial_shared_version: number | string } }
      | 'Immutable'
      | string;
    coinType: string;
    amount: string;
  }> | null;
  timestampMs?: string | null;
  confirmedLocalExecution?: boolean | null;
  checkpoint?: string | null;
  errors?: string[];
  rawEffects?: number[];
  [key: string]: unknown;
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
