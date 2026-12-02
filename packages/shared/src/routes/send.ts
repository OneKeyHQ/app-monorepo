import type { IEncodedTx, IUnsignedTxPro } from '@onekeyhq/core/src/types';
import type {
  IAccountDeriveInfo,
  IAccountDeriveTypes,
  ITransferInfo,
  ITransferPayload,
} from '@onekeyhq/kit-bg/src/vaults/types';
import type { IDappSourceInfo } from '@onekeyhq/shared/types';
import type { IAccountNFT } from '@onekeyhq/shared/types/nft';
import type { IToken, ITokenFiat } from '@onekeyhq/shared/types/token';

import type { ITokenSelectorParamList } from './assetSelector';
import type { INetworkAccount } from '../../types/account';
import type { EDeriveAddressActionType } from '../../types/address';
import type { IBinanceDepositSendContext } from '../../types/binanceDeposit';
import type { IAccountHistoryTx } from '../../types/history';
import type { IPrimeInfiniBeforeBroadcastAction } from '../../types/prime/primeTypes';
import type { IStrk20TransferKind } from '../../types/starknetPrivacy';
import type { EReplaceTxType, ISendTxOnSuccessData } from '../../types/tx';
import type { IZcashMemoEncoding } from '../utils/zcashMemo';

export enum EModalSendRoutes {
  SendDataInput = 'SendDataInput',
  SendAmountInput = 'SendAmountInput',
  SendConfirmFromDApp = 'SendConfirmFromDApp',
  SendConfirmFromSwap = 'SendConfirmFromSwap',
  // TODO(6.7.0): Remove this legacy SendModal confirmation route.
  // Active confirmation flows use SignatureConfirmModal -> TxConfirm.
  SendConfirm = 'SendConfirm',
  SendFeedback = 'SendFeedback',
  SendReplaceTx = 'SendReplaceTx',
  SendSelectToken = 'SendSelectToken',
  SendSelectDeriveAddress = 'SendSelectDeriveAddress',
  CoinControl = 'CoinControl',
}

export type IModalSendParamList = {
  [EModalSendRoutes.SendSelectToken]: ITokenSelectorParamList;
  [EModalSendRoutes.SendDataInput]: {
    starknetPrivacyKind?: IStrk20TransferKind;
    networkId: string;
    accountId: string;
    isNFT: boolean;
    nfts?: IAccountNFT[];
    token?: IToken | null;
    address?: string;
    amount?: string;
    onSuccess?: (txs: ISendTxOnSuccessData[]) => void;
    onFail?: (error: Error) => void;
    onCancel?: () => void;
    isAllNetworks?: boolean;
    localWalletSourcePool?: ITransferInfo['localWalletSourcePool'];
  };
  [EModalSendRoutes.SendAmountInput]: {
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
  // TODO(6.7.0): Remove this legacy param entry with SendModal.SendConfirm.
  // Debug confirmation issues in SignatureConfirmModal -> TxConfirm instead.
  [EModalSendRoutes.SendConfirm]: {
    networkId: string;
    accountId: string;
    unsignedTxs: IUnsignedTxPro[];
    sourceInfo?: IDappSourceInfo;
    signOnly?: boolean;
    useFeeInTx?: boolean;
    feeInfoEditable?: boolean;
    onSuccess?: (txs: ISendTxOnSuccessData[]) => void;
    onFail?: (error: Error) => void;
    onCancel?: () => void;
    transferPayload?: ITransferPayload;
    popStack?: boolean;
  };
  [EModalSendRoutes.SendConfirmFromDApp]: undefined;
  [EModalSendRoutes.SendConfirmFromSwap]: {
    networkId: string;
    accountId: string;
    unsignedTxs: IUnsignedTxPro[];
    sourceInfo?: IDappSourceInfo;
    signOnly?: boolean;
    useFeeInTx?: boolean;
    feeInfoEditable?: boolean;
    onSuccess?: (txs: ISendTxOnSuccessData[]) => void;
    onFail?: (error: Error) => void;
    onCancel?: () => void;
    onBeforeSend?: (txs?: readonly IUnsignedTxPro[]) => void | Promise<void>;
    broadcastDeadline?: number;
    beforeBroadcastAction?: IPrimeInfiniBeforeBroadcastAction;
    transferPayload?: ITransferPayload;
  };
  [EModalSendRoutes.SendReplaceTx]: {
    networkId: string;
    accountId: string;
    replaceType: EReplaceTxType;
    replaceEncodedTx: IEncodedTx;
    historyTx: IAccountHistoryTx;
    onSuccess?: (data: ISendTxOnSuccessData[]) => void;
  };
  [EModalSendRoutes.SendSelectDeriveAddress]: {
    networkId: string;
    indexedAccountId: string;
    walletId: string;
    accountId: string;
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
  [EModalSendRoutes.CoinControl]: {
    networkId: string;
    accountId: string;
  };
};
