import type {
  IEncodedTx,
  IUnsignedMessage,
  IUnsignedTxPro,
} from '@onekeyhq/core/src/types';
// oxlint-disable-next-line no-restricted-imports -- legacy upward import; do not add new @onekeyhq/kit imports
import type { IHasId, LinkedDeck } from '@onekeyhq/kit/src/hooks/useLinkedList';
import type {
  IAccountDeriveInfo,
  IAccountDeriveTypes,
  ITransferInfo,
  ITransferPayload,
} from '@onekeyhq/kit-bg/src/vaults/types';
import type { IDappSourceInfo } from '@onekeyhq/shared/types';

import type {
  IAggregateTokenSelectorParams,
  ITokenSelectorParamList,
} from './assetSelector';
import type { INetworkAccount } from '../../types/account';
import type { EDeriveAddressActionType } from '../../types/address';
import type { IBinanceDepositSendContext } from '../../types/binanceDeposit';
import type { IGasAccountScenario } from '../../types/fee';
import type { IAccountHistoryTx } from '../../types/history';
import type {
  ILNURLAuthServiceResponse,
  ILNURLPayServiceResponse,
  ILNURLWithdrawServiceResponse,
} from '../../types/lightning';
import type { IAccountNFT } from '../../types/nft';
import type { IPrimeFreeTrialBroadcastUsage } from '../../types/prime/primeFreeTrialTypes';
import type { IPrimeInfiniBeforeBroadcastAction } from '../../types/prime/primeTypes';
import type { IStrk20TransferKind } from '../../types/starknetPrivacy';
import type { ISwapTxInfo } from '../../types/swap/types';
import type { IToken, ITokenFiat } from '../../types/token';
import type {
  EReplaceTxType,
  IBroadcastAcceptedFact,
  ISendTxOnSuccessData,
} from '../../types/tx';
import type { IZcashMemoEncoding } from '../utils/zcashMemo';
import type { IWcPayPreBroadcastRecord } from '../walletConnect/payTypes';

export type IPreActionsLifecycleEvent = {
  attemptId: string;
  status: 'started' | 'noSideEffect' | 'sideEffect' | 'unknown';
};

export enum EModalSignatureConfirmRoutes {
  TxDataInput = 'TxDataInput',
  TxAmountInput = 'TxAmountInput',
  TxConfirm = 'TxConfirm',
  MessageConfirm = 'MessageConfirm',
  TxConfirmFromDApp = 'TxConfirmFromDApp',
  MessageConfirmFromDApp = 'MessageConfirmFromDApp',
  TxConfirmFromSwap = 'TxConfirmFromSwap',
  BatchTxConfirm = 'BatchTxConfirm',
  BatchTxConfirmFromDApp = 'BatchTxConfirmFromDApp',

  TxReplace = 'TxReplace',
  TxSelectToken = 'TxSelectToken',
  TxSelectAggregateToken = 'TxSelectAggregateToken',
  TxSelectDeriveAddress = 'TxSelectDeriveAddress',

  // Lightning Network
  LnurlPayRequest = 'LnurlPayRequest',
  LnurlWithdraw = 'LnurlWithdraw',
  LnurlAuth = 'LnurlAuth',
  WeblnSendPayment = 'WeblnSendPayment',
}

// The confirmation opens at once while its request is built, and the built request fills the same page in: the wallet's
// own send on a phone, on what its form knew (S1.3), and a site's request on its skeleton (S1.1).
export type ISignatureConfirmOpening = {
  preview?: {
    tokenInfo: IToken;
    amount: string;
    toAddress: string;
    // The token's price as the form showed it, for the amount's worth.
    price?: string;
  };
  // The built request's params, or undefined when it couldn't be built or no longer applies: the page closes. A site's
  // request that couldn't be prepared rejects instead, and the page stays until it is closed, which declines the request.
  request: Promise<
    | IModalSignatureConfirmParamList[EModalSignatureConfirmRoutes.TxConfirm]
    | undefined
  >;
  // The page was left before the built request took it over.
  onLeave: () => void;
  // The page is off the screen, whichever way it went: left, or closed for a request that comes first. On Android its
  // sheet has slid down by then. Only an opening that goes on to open something else waits for it.
  onClosed?: () => void;
};

export type IPreSendActionContext = {
  mayPayForPreSend?: boolean;
};

export type IModalSignatureConfirmParamList = {
  [EModalSignatureConfirmRoutes.TxSelectToken]: ITokenSelectorParamList;
  [EModalSignatureConfirmRoutes.TxSelectAggregateToken]: IAggregateTokenSelectorParams;
  [EModalSignatureConfirmRoutes.TxDataInput]: {
    starknetPrivacyKind?: IStrk20TransferKind;
    networkId: string;
    accountId: string;
    activeAccountId?: string;
    activeNetworkId?: string;
    isNFT: boolean;
    nfts?: IAccountNFT[];
    token?: IToken | null;
    address?: string;
    amount?: string;
    onSuccess?: (txs: ISendTxOnSuccessData[]) => void;
    onFail?: (error: Error) => void;
    onCancel?: () => void;
    isAllNetworks?: boolean;
    disableAddressTypeSelector?: boolean;
    showAddressTypeSelectorWhenDisabled?: boolean;
    localWalletSourcePool?: ITransferInfo['localWalletSourcePool'];
  };
  [EModalSignatureConfirmRoutes.TxAmountInput]: {
    starknetPrivacyKind?: IStrk20TransferKind;
    networkId: string;
    accountId: string;
    isNFT: boolean;
    token?: IToken | null;
    nfts?: IAccountNFT[];
    recipientAddress: string;
    recipientMemo?: string;
    recipientMemoEncoding?: IZcashMemoEncoding;
    recipientPaymentId?: string;
    recipientNote?: string;
    recipientIsContract?: boolean;
    amount?: string;
    isInvoiceAmountLocked?: boolean;
    isAllNetworks?: boolean;
    hasAcknowledgedCexDepositWarning?: boolean;
    localWalletSourcePool?: ITransferInfo['localWalletSourcePool'];
    // Set when the recipient is the user's Binance deposit address.
    binanceDeposit?: IBinanceDepositSendContext;
    onSuccess?: (txs: ISendTxOnSuccessData[]) => void;
    onFail?: (error: Error) => void;
    onCancel?: () => void;
  };
  [EModalSignatureConfirmRoutes.TxConfirm]: {
    networkId: string;
    accountId: string;
    indexedAccountId?: string;
    unsignedTxs: IUnsignedTxPro[];
    sourceInfo?: IDappSourceInfo;
    signOnly?: boolean;
    useFeeInTx?: boolean;
    feeInfoEditable?: boolean;
    onSuccess?: (txs: ISendTxOnSuccessData[]) => void;
    onLateBroadcastAccepted?: (
      fact: IBroadcastAcceptedFact,
    ) => void | Promise<void>;
    onFail?: (error: Error) => void;
    onSafePreSendFail?: (error: Error) => void;
    onCancel?: () => void;
    onBeforeSend?: (params?: {
      preSendTx?: { txid: string; orderId?: string };
      // The native amount a Max send carries once its fee is taken out here.
      nativeMaxSendAmount?: string;
      // The transactions as they are about to be signed.
      unsignedTxs?: readonly IUnsignedTxPro[];
    }) => void | Promise<void>;
    preserveBatchTxIds?: boolean;
    onBeforePreActions?: (
      context?: IPreSendActionContext,
    ) => void | Promise<void>;
    onPreActionsLifecycle?: (event: IPreActionsLifecycleEvent) => void;
    reviewQuoteValidUntil?: number;
    broadcastDeadline?: number;
    beforeBroadcastAction?: IPrimeInfiniBeforeBroadcastAction;
    // WalletConnect Pay only: durable pre-broadcast txid record identity
    // (see ServiceSend.signAndSendTransaction)
    wcPayPreBroadcastRecord?: IWcPayPreBroadcastRecord;
    transferPayload?: ITransferPayload;
    popStack?: boolean;
    transactionStep?: { step: number; total: number };
    // Review-only page: no confirm action is rendered, the footer offers
    // only the (Back-labeled) cancel. Used by the batch psbt drill-down for
    // already-signed items.
    readOnly?: boolean;
    // Label the cancel button "Back" for pages pushed onto an existing
    // stack whose cancel just returns to it (batch psbt drill-down).
    cancelAsBack?: boolean;
    isQueueMode?: boolean;
    unsignedTxQueue?: LinkedDeck<IUnsignedTxPro & IHasId>;
    gasAccountScenario?: IGasAccountScenario;
    // Free-trial usage of a bulk tool confirmed tx by tx (Tron bulk send);
    // ServiceSend marks it consumed at the broadcast point.
    freeTrialUsage?: IPrimeFreeTrialBroadcastUsage;
    // The wallet's own request floats in the confirm sheet over the page it was made from (a send's form, the
    // approvals a revoke starts from); once it is sent, the sheet and that page close together.
    isOverSendForm?: boolean;
    // Set while the request is still being built (S1.3).
    opening?: ISignatureConfirmOpening;
  };
  [EModalSignatureConfirmRoutes.BatchTxConfirm]: {
    batchId: string;
    accountId: string;
    networkId: string;
    sourceInfo?: IDappSourceInfo;
  };
  [EModalSignatureConfirmRoutes.BatchTxConfirmFromDApp]: undefined;
  [EModalSignatureConfirmRoutes.MessageConfirm]: {
    accountId: string;
    networkId: string;
    unsignedMessage: IUnsignedMessage;
    walletInternalSign?: boolean;
    skipBackupCheck?: boolean; // used for bind referral code
    sourceInfo?: IDappSourceInfo;
    swapInfo?: ISwapTxInfo | undefined;
    onSuccess?: (result: string) => void;
    onFail?: (error: Error) => void;
    onCancel?: () => void;
  };
  [EModalSignatureConfirmRoutes.TxConfirmFromDApp]: undefined;
  [EModalSignatureConfirmRoutes.MessageConfirmFromDApp]: undefined;
  [EModalSignatureConfirmRoutes.TxConfirmFromSwap]: {
    networkId: string;
    accountId: string;
    unsignedTxs: IUnsignedTxPro[];
    sourceInfo?: IDappSourceInfo;
    signOnly?: boolean;
    useFeeInTx?: boolean;
    feeInfoEditable?: boolean;
    onSuccess?: (txs: ISendTxOnSuccessData[]) => void;
    onLateBroadcastAccepted?: (
      fact: IBroadcastAcceptedFact,
    ) => void | Promise<void>;
    onFail?: (error: Error) => void;
    onSafePreSendFail?: (error: Error) => void;
    onCancel?: () => void;
    onBeforeSend?: (params?: {
      preSendTx?: { txid: string; orderId?: string };
      // The native amount a Max send carries once its fee is taken out here.
      nativeMaxSendAmount?: string;
      // The transactions as they are about to be signed.
      unsignedTxs?: readonly IUnsignedTxPro[];
    }) => void | Promise<void>;
    preserveBatchTxIds?: boolean;
    onBeforePreActions?: (
      context?: IPreSendActionContext,
    ) => void | Promise<void>;
    onPreActionsLifecycle?: (event: IPreActionsLifecycleEvent) => void;
    reviewQuoteValidUntil?: number;
    broadcastDeadline?: number;
    beforeBroadcastAction?: IPrimeInfiniBeforeBroadcastAction;
    transferPayload?: ITransferPayload;
    gasAccountScenario?: IGasAccountScenario;
  };
  [EModalSignatureConfirmRoutes.TxReplace]: {
    networkId: string;
    accountId: string;
    replaceType: EReplaceTxType;
    replaceEncodedTx: IEncodedTx;
    historyTx: IAccountHistoryTx;
    onSuccess?: (data: ISendTxOnSuccessData[]) => void;
  };

  // Lightning Network
  [EModalSignatureConfirmRoutes.LnurlPayRequest]: {
    networkId: string;
    accountId: string;
    transfersInfo: ITransferInfo[];
    lnurlDetails: ILNURLPayServiceResponse;
    sourceInfo?: IDappSourceInfo;
    onSuccess?: (txs: ISendTxOnSuccessData[]) => void;
    onFail?: (error: Error) => void;
    onCancel?: () => void;
    isSendFlow?: boolean;
  };
  [EModalSignatureConfirmRoutes.LnurlWithdraw]: {
    networkId: string;
    accountId: string;
    lnurlDetails: ILNURLWithdrawServiceResponse;
    sourceInfo?: IDappSourceInfo;
    isSendFlow?: boolean;
  };
  [EModalSignatureConfirmRoutes.LnurlAuth]: {
    networkId: string;
    accountId: string;
    lnurlDetails: ILNURLAuthServiceResponse;
    isSendFlow: boolean;
  };
  [EModalSignatureConfirmRoutes.WeblnSendPayment]: undefined;
  [EModalSignatureConfirmRoutes.TxSelectDeriveAddress]: {
    networkId: string;
    indexedAccountId: string;
    walletId: string;
    actionType?: EDeriveAddressActionType;
    onSelected?: ({
      account,
      deriveInfo,
      deriveType,
    }: {
      account: INetworkAccount;
      deriveInfo: IAccountDeriveInfo;
      deriveType: IAccountDeriveTypes;
    }) => void;
    onUnmounted?: () => void;
    tokenMap?: Record<string, ITokenFiat>;
    token?: IToken;
  };
};
