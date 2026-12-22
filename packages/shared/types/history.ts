/* cspell:ignore Infini */
import type { ISizableTextProps } from '@onekeyhq/components';
import type { ETranslations } from '@onekeyhq/shared/src/locale';

import type { IAddressBadge, IAddressInfo } from './address';
import type { ICurrencyItem } from './currency';
import type { IKytHistoryResult } from './kyt';
import type { IAccountNFT } from './nft';
import type { IPrimeInfiniBeforeBroadcastAction } from './prime/primeTypes';
import type { IStakingInfo } from './staking';
import type { IToken } from './token';
import type {
  EDecodedTxStatus,
  EReplaceTxMethod,
  EReplaceTxType,
  IDecodedTx,
} from './tx';

export enum EHistoryTxDetailsBlock {
  Flow = 'Flow',
  Attributes = 'Attributes',
}

export enum EOnChainHistoryTransferType {
  Transfer,
  Approve,
  Shielded = 'shielded',
}

export enum EOnChainHistoryTxStatus {
  Failed = '0',
  Success = '1',
  Pending = '2',
}

export enum EOnChainHistoryTxType {
  Send = 'Send',
  Receive = 'Receive',
  Approve = 'Approve',
  PrivateSend = 'PrivateSend',
}

export type IOnChainHistoryTxApprove = {
  amount: string;
  spender: string;
  token: string;
  key: string;
  isInfiniteAmount: boolean;
};

export type IOnChainHistoryTxTransfer = {
  type: EOnChainHistoryTransferType;
  address?: string;
  from: string;
  to: string;
  token: string;
  key: string;
  amount: string;
  label: string;
  isNative?: boolean;
  isOwn?: boolean; // for UTXO
  isChange?: boolean; // Explicitly identified wallet change, not inferred from ownership.
  // Shielded entries: settings.localWallet.pools id, when known.
  poolId?: number;
  comment?: string; // TON
};

export type IOnChainHistoryTxUTXOInput = {
  txid: string;
  vout: number;
  sequence: number;
  n: number;
  addresses: string[];
  isAddress: boolean;
  value: string;
  hex: string;
};

export type IOnChainHistoryTxUTXOOutput = {
  value: string;
  n: number;
  spent: boolean;
  spentTxId: string;
  spentIndex: number;
  spentHeight: number;
  hex: string;
  addresses: string[];
  isAddress: boolean;
};

export type IOnChainHistoryTx = {
  $key?: string;
  key: string;
  networkId: string;
  tx: string;
  riskLevel: number;
  // Per-user KYT risk data; present only for supported inbound transfers.
  kyt?: IKytHistoryResult;
  type: EOnChainHistoryTxType;
  sends: IOnChainHistoryTxTransfer[];
  receives: IOnChainHistoryTxTransfer[];
  status: EOnChainHistoryTxStatus;
  from: string;
  to: string;
  timestamp: number;
  nonce?: number;
  gasFee?: string;
  gasFeeFiatValue?: string;
  /** Actual protocol payment, denominated in the network fee token. */
  protocolFeeInNative?: string;
  functionCode: string;
  params: string[];
  value: string;
  label: string;
  confirmations?: number;
  block?: number;
  // Estimated time/blocks until the next confirmation. BTC-family only;
  // EVM and most other chains return 0 (no ETA truth). See OK-56372.
  confirmationETASeconds?: number;
  confirmationETABlocks?: number;
  inputs?: IOnChainHistoryTxUTXOInput[];
  outputs?: IOnChainHistoryTxUTXOOutput[];

  tokenApprove?: IOnChainHistoryTxApprove;

  tokenActive?: {
    token: string;
    from: string;
  };

  contractCall?: {
    functionName?: string;
  };

  // TODO: on chain swap info
  swapInfo?: any;

  isPrivateSend?: boolean;
  privateSend?: {
    orderId?: string;
    rocketXOrderId?: string;
    payinAddress?: string;
    provider?: string;
    providerName?: string;
    providerLogo?: string;
    supportUrl?: string;
    originalRecipient?: string;
  };

  // Lightning network attributes
  description?: string;
  preimage?: string;

  // Ripple
  destinationTag?: number;
  ledgerIndex?: number;
  lastLedgerSequence?: number;

  // Cosmos / Stellar
  memo?: string;
  // Zcash: exact 512-byte memo fields (text or binary) and BLAKE2b-256 hashes.
  binaryMemos?: { hex: string; hash: string }[];
  // Shielded entries describe this account's decrypted notes, not full chain I/O.
  inputOutputSource?: 'account' | 'public';
  // Zcash: the counterparty on this side is shielded, so it has no address.
  shieldedCounterparty?: 'from' | 'to';

  // Dynex
  paymentId?: string;

  // TON
  eventId?: string;

  // Tron
  receipt?: {
    energyUsage?: number;
    energyFee?: number;
    energyUsageTotal?: number;
    netUsage?: number;
    netFee?: number;
    netFeeCost?: number;
  };

  slicedData?: string;
};

export type IPrivacyChainHistorySide = 'public' | 'private' | 'mixed';

export type IAccountHistoryTx = {
  id: string; // historyId

  key?: string;

  isLocalCreated?: boolean;

  // Currency id (e.g. `usd`) the server priced this row in: its transfer
  // prices and `totalFeeFiatValue`. Rows without it (locally built, or cached
  // by older app versions) have an unknown fiat currency and are shown as
  // stored.
  fiatCurrency?: string;
  // A local fee can have a different source currency from the transfer quote.
  feeFiatCurrency?: string;

  displayStatus?: EDecodedTxStatus;
  displayStatusSource?: 'privateSendOrder';

  replacedPrevId?: string; // cancel speedUp replacedId
  replacedNextId?: string;
  replacedType?: EReplaceTxType; // cancel speedUp
  replacedMethod?: EReplaceTxMethod; // normal f2pool rbf

  decodedTx: IDecodedTx;
  stakingInfo?: IStakingInfo;
  // Local invoice binding retained across fee replacements and indexer merges.
  primeInfiniPayment?: IPrimeInfiniBeforeBroadcastAction;

  // Optional so cached rows created by older app versions remain readable.
  // `mixed` appears in both public and private asset tabs.
  privacyChainHistorySide?: IPrivacyChainHistorySide;
  // Exact chain-defined pool identifiers. The side above is only a current UI
  // grouping; preserving this list allows future pools to be shown separately.
  privacyChainHistoryPoolIds?: number[];
  // Signed display-unit balance delta for each exact pool ID.
  privacyChainHistoryPoolDeltas?: Record<string, string>;
  // Explicit fee source when fees are paid outside the selected balance pool.
  privacyChainHistoryFeePoolId?: number;

  originalId?: string; // for ton
};

export type IHistoryListSectionGroup = {
  title?: string;
  titleKey?: ETranslations;
  data: IAccountHistoryTx[];
  titleProps?: ISizableTextProps;
};

export type IFetchAccountHistoryParams = {
  accountId: string;
  networkId: string;
  tokenIdOnNetwork?: string;
  isAllNetworks?: boolean;
  isManualRefresh?: boolean;
  filterScam?: boolean;
  filterLowValue?: boolean;
  excludeTestNetwork?: boolean;
  sourceCurrency?: string;
  targetCurrency?: string;
  currencyMap?: Record<string, ICurrencyItem>;
  limit?: number;
  // Pagination & time range. First page passes page=1 and no cursor.
  // Subsequent pages pass page=N and cursor=previous response.next.
  page?: number;
  cursor?: string;
  minTimestampMs?: number;
  maxTimestampMs?: number;
};

// Aggregated history fetch for chains whose vault has
// `mergeDeriveAssetsEnabled: true` (e.g. BTC / LTC). One indexed account fans
// out into multiple network accounts (one per deriveType), each with its own
// xpub and its own pagination cursor. The opaque `cursor` returned to callers
// is a JSON-encoded Record<deriveType, perTypeCursor | '__exhausted__'> — the
// background service decodes it, calls each non-exhausted deriveType in
// parallel, and re-encodes the next cursor map for the next page.
export type IFetchMergeDeriveAccountHistoryParams = {
  indexedAccountId: string;
  networkId: string;
  tokenIdOnNetwork?: string;
  // Passed to every derive type's request, as for a single account.
  minTimestampMs?: number;
  maxTimestampMs?: number;
  isManualRefresh?: boolean;
  filterScam?: boolean;
  filterLowValue?: boolean;
  excludeTestNetwork?: boolean;
  sourceCurrency?: string;
  targetCurrency?: string;
  currencyMap?: Record<string, ICurrencyItem>;
  limit?: number;
  page?: number;
  cursor?: string;
};

export type IOnChainHistoryTxToken = {
  info: IToken;
  price: string;
};

export type IOnChainHistoryTxNFT = IAccountNFT;

export type IFetchAccountHistoryResp = {
  data: IOnChainHistoryTx[];
  tokens: Record<string, IOnChainHistoryTxToken>; // <tokenAddress, token>
  nfts: Record<string, IOnChainHistoryTxNFT>; // <nftAddress, nft>
  addressMap?: Record<string, IAddressBadge>; // <networkId_address, {label, tip, type}>
  hasMore?: boolean;
  next?: string; // Cursor for the next page; pass back as request `cursor`.
};

export type IAccountTransactionRange = {
  minTimestampMs: number;
  maxTimestampMs: number;
};

export type IExportHistoryNetworkRange = IAccountTransactionRange & {
  networkId: string;
  networkKey: string;
  minBlockNumber: number;
};

export type IFetchAccountTransactionRangeResp = Record<
  string, // networkId
  IExportHistoryNetworkRange
>;

export type ICreateExportTransactionHistoryTaskParams = {
  networkIdToAddressArray: Record<
    string, // networkId
    string[] // addresses or xpub descriptors
  >;
  limit: number;
  maxTimestampMs: number;
  minTimestampMs: number;
  onlySafe?: boolean;
  timeZone?: string;
};

export type IExportTransactionHistoryTaskStatus =
  | 'pending'
  | 'processing'
  | 'success'
  | 'failed'
  // stored export artifact is corrupted or has been cleaned up
  | 'deprecated';

export type IExportTransactionHistoryTask = {
  id: number;
  // null: all txs in the time range are included; a number: only txs up to
  // `next` are included (partial export limited by `limit`)
  next: number | null;
  createdAt: number;
  updatedAt: number;
  uid: string;
  // the create-task params; xpubs are expanded to addresses by the server
  query: ICreateExportTransactionHistoryTaskParams;
  status: IExportTransactionHistoryTaskStatus;
  filename: string;
  count: number;
  // failure reason; 'ok' on success
  message?: string;
};

export type IFetchExportTransactionHistoryTasksResp = {
  list: IExportTransactionHistoryTask[];
};

export type IFetchHistoryTxDetailsParams = {
  accountId: string;
  networkId: string;
  txid: string;
  withUTXOs?: boolean;
  accountAddress?: string;
  xpub?: string;
  fixConfirmedTxStatus?: boolean;
  // addresses the tx involves (collected from the already-decoded tx the
  // caller holds), lets vaults narrow per-request extra params such as the
  // btc find-address `accountAddressArray`
  txInvolvedAddresses?: string[];
  // Which pool tab the user opened this transaction from, for chains whose
  // public and private sides are owned by different sources.
  privacyChainPoolId?: number;
  // Currency the server prices the detail in. Callers that merge the detail
  // into a row name it, so the row and the detail agree on a currency even
  // when the setting changes during the request.
  requestCurrency?: string;
};

export type IFetchTxDetailsParams = {
  networkId: string;
  txid: string;
  accountId: string;
};

export type IFetchHistoryTxDetailsResp = {
  data: IOnChainHistoryTx;
  tokens: Record<string, IOnChainHistoryTxToken>; // <tokenAddress, token>
  nfts: Record<string, IOnChainHistoryTxNFT>; // <nftAddress, nft>
  addressMap?: Record<string, IAddressInfo>; // <networkId_address, {label, tip, type}>
};

export type IHistoryTxMetaProps = {
  decodedTx: IDecodedTx;
  txDetails?: IOnChainHistoryTx;
  addressMap?: Record<string, IAddressInfo>;
};

export type IHistoryTxMetaComponents = {
  [EHistoryTxDetailsBlock.Flow]?: (
    props: IHistoryTxMetaProps,
  ) => JSX.Element | null;
  [EHistoryTxDetailsBlock.Attributes]?: (
    props: IHistoryTxMetaProps,
  ) => JSX.Element | null;
};

export type IAllNetworkHistoryExtraItem = {
  networkId: string;
  accountId: string;
  accountAddress: string;
  accountXpub?: string;
};

export interface IServerFetchAccountHistoryDetailParams {
  accountId: string;
  networkId: string;
  txid: string;
  accountAddress?: string;
  xpub?: string;
  // btc find-address feature: claimed addresses the server merges into the
  // account's address set before computing direction/amounts. Detail
  // requests carry only the addresses the tx involves when the caller has
  // tx context; otherwise the full claimed set is sent as a safe superset.
  accountAddressArray?: string[];
  // See IFetchHistoryTxDetailsParams.
  privacyChainPoolId?: number;
  // See IFetchHistoryTxDetailsParams. Sent as the request currency header,
  // never in the request body.
  requestCurrency?: string;
  // Internal detail mode; never included in a backend HTTP request.
  withUTXOs?: boolean;
}

export interface IChangedPendingTxInfo {
  accountId: string;
  networkId: string;
  txId: string;
  status: EDecodedTxStatus;
}

export interface IServerFetchAccountHistoryDetailResp {
  data: {
    data: IFetchHistoryTxDetailsResp;
  };
}

// Transfer Recipient API Types
export interface ITransferRecipientBadge {
  type: string;
  title: string;
  tip?: string;
  icon?: string;
}

export interface ITransferRecipient {
  address: string;
  networkId?: string;
  time: number;
  label?: string;
  amount?: string;
  symbol?: string;
  memo?: string;
  isContract?: boolean;
  isCex?: boolean;
  isScam?: boolean;
  badges?: ITransferRecipientBadge[];
}

export interface IFetchTransferRecipientsParams {
  networkId: string;
  accountAddress: string;
  limit?: number;
}

export interface IFetchTransferRecipientsResp {
  supported: boolean;
  data: ITransferRecipient[];
}
