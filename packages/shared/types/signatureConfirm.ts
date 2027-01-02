import type { IBadgeType, IKeyOfIcons } from '@onekeyhq/components';
import type { IEncodedTx } from '@onekeyhq/core/src/types';

import type { ENFTType, IAccountNFT } from './nft';
import type { ISwapTxInfo } from './swap/types';
import type { IToken, ITokenFiat } from './token';
import type { EApproveType, ISendTxOnSuccessData } from './tx';

export enum EParseTxComponentType {
  Default = 'default',
  Network = 'network',
  Address = 'address',
  NFT = 'nft',
  Amount = 'amount',
  Token = 'token',
  Assets = 'assets',
  Approve = 'tokenApproval',
  Divider = 'divider',
  InternalAssets = 'internalAssets',
  DateTime = 'datetime',
  Simulation = 'simulation',
}

export enum EParseTxComponentRole {
  SwapReceiver = 'swapReceiver',
  // The account that signs. The app says so for the row it adds itself: its address need not be the transaction's
  // signer (a Lightning account signs with no address of its own).
  Account = 'account',
  // Where a refundable fee goes and nothing else does: it is no payee (TON: the sender's own Jetton wallet).
  RefundableFee = 'refundableFee',
}

export enum EParseTxType {
  Unknown = 'unknown',
  Approve = 'approveToken',
  RevokeApproval = 'revokeApproval',
  RevokeDelegation = 'cancelEip7702Delegation',
}

export enum EParseMessageType {
  Permit = 'permit',
}

export enum EParseTxDateTimeFormat {
  Duration = 'duration',
}

export enum ETransferDirection {
  In = 'in',
  Out = 'out',
}

export interface IDisplayComponentDateTime {
  type: EParseTxComponentType.DateTime;
  label: string;
  value: number;
  format: string;
}

export interface IDisplayComponentDivider {
  type: EParseTxComponentType.Divider;
}

export interface IDisplayComponentNetwork {
  type: EParseTxComponentType.Network;
  label: string;
  networkId: string;
}

export interface IDisplayComponentAddress {
  type: EParseTxComponentType.Address;
  role?: EParseTxComponentRole;
  label: string;
  address: string;
  tags: {
    key?: string;
    value: string;
    displayType: IBadgeType;
    icon?: IKeyOfIcons;
    iconURL?: string;
    // The tag is why the request needs confirmation (a suspicious recipient). Hints such as a first transfer, warnings
    // too, never carry it, so the page can tell which tag is the risk.
    isRiskReason?: boolean;
  }[];
  isNavigable?: boolean;
  networkId?: string;
  showAccountName?: boolean;
  highlight?: boolean;
}

export interface IDisplayComponentAmount {
  type: EParseTxComponentType.Amount;
  label: string;
  amount: string;
}

export interface IDisplayComponentNFT {
  type: EParseTxComponentType.NFT;
  label: string;
  nft: IAccountNFT;
  networkId: string;
  amount: string;
  showNetwork: boolean;
  isSmallSize?: boolean;
  transferDirection?: ETransferDirection;
}

export interface IDisplayComponentToken {
  type: EParseTxComponentType.Token;
  label: string;
  token: {
    info: IToken;
  } & ITokenFiat;
  amount: string;
  amountParsed: string;
  networkId: string;
  showNetwork: boolean;
  isSmallSize?: boolean;
  transferDirection?: ETransferDirection;
}

export interface IDisplayComponentSimulation {
  type: EParseTxComponentType.Simulation;
  label: string;
  assets: (
    | IDisplayComponentInternalAssets
    | IDisplayComponentNFT
    | IDisplayComponentToken
  )[];
}

export interface IDisplayComponentAssets {
  type: EParseTxComponentType.Assets;
  label: string;
  assets: (
    | IDisplayComponentInternalAssets
    | IDisplayComponentNFT
    | IDisplayComponentToken
  )[];
}

export interface IDisplayComponentInternalAssets {
  type: EParseTxComponentType.InternalAssets;
  label: string;
  name: string;
  icon: string;
  symbol: string;
  amount: string;
  amountParsed: string;
  networkId?: string;
  isNFT?: boolean;
  isSmallSize?: boolean;
  transferDirection?: ETransferDirection;
  NFTType?: ENFTType;
  // The asset as the app's decoder read it from the signed request, so a line can be matched with the server's line for
  // the same asset: its token address (a coin may have none), and whether it is the network's coin.
  tokenIdOnNetwork?: string;
  isNative?: boolean;
  // What one of it is worth in the currency the app shows, where the wallet's own send form knew: the app's decoder
  // names no price.
  price?: number | string;
  // The coin a token transfer attaches to pay the token's contracts, which return what they don't use.
  isRefundableFee?: boolean;
}

export interface IDisplayComponentApprove {
  type: EParseTxComponentType.Approve;
  label: string;
  token: {
    info: IToken;
  } & ITokenFiat;
  amount?: string;
  amountParsed: string;
  balance?: string;
  balanceParsed?: string;
  isEditable: boolean;
  isInfiniteAmount: boolean;
  networkId: string;
  showNetwork: boolean;
  isSmallSize?: boolean;
  approveType?: EApproveType;
  spender?: string;
}

export interface IDisplayComponentDefault {
  type: EParseTxComponentType.Default;
  label: string;
  value: string;
}

export type IDisplayComponent =
  | IDisplayComponentSimulation
  | IDisplayComponentDivider
  | IDisplayComponentAssets
  | IDisplayComponentInternalAssets
  | IDisplayComponentToken
  | IDisplayComponentApprove
  | IDisplayComponentNFT
  | IDisplayComponentNetwork
  | IDisplayComponentAddress
  | IDisplayComponentDateTime
  | IDisplayComponentDefault;

export interface ITransactionData {
  name: string;
  args: string[];
  textSignature: string;
  hexSignature: string;
}

export interface ISignatureConfirmDisplay {
  title: string;
  components: IDisplayComponent[];
  alerts: string[];
  mevProtectionProvider?: {
    name: string;
    logoURI: string;
    logoURIDark?: string;
  };
}

export interface IParseTransactionParams {
  networkId: string;
  accountId: string;
  encodedTx: IEncodedTx;
  accountAddress?: string;
  origin?: string;
}

export interface IParseTransactionResp {
  accountAddress: string;
  parsedTx: {
    to: {
      address: string;
      name: null | string;
      labels: null | string[];
      isContract: boolean;
      riskLevel: number;
    };
    data: ITransactionData;
  };
  display: ISignatureConfirmDisplay | null;
  type: EParseTxType;
  isConfirmationRequired?: boolean;
}

export interface IParseMessageParams {
  accountId: string;
  networkId: string;
  accountAddress?: string;
  message: string;
  swapInfo?: ISwapTxInfo;
  origin?: string;
}

export interface IParseMessageResp {
  accountAddress: string;
  display: ISignatureConfirmDisplay;
  type: EParseTxType;
  isConfirmationRequired?: boolean;
}

export interface IAfterSendTxActionParams {
  result: ISendTxOnSuccessData[];
}
