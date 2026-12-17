import type { IVaultSettings } from '@onekeyhq/kit-bg/src/vaults/types';

import type { IServerNetwork } from '.';
import type { EHardwareVendor } from './device';
import type { EEarnLabels } from './staking';

export type IBaseToken = {
  name: string;
  symbol: string;
  address: string;
  logoURI?: string;
};

export type IBaseCreatedAt = {
  createdAt: number;
};

export type IBaseSignedMessageContentType = 'text' | 'json';

export type ISignedMessageContext = {
  method: string;
  // Effective signing payload when it differs from the original request text.
  signedPayload?: string;
  // Set only when the signer is known to omit the message from the signature.
  typedDataScope?: 'domain_only';
};

export type ISignatureDeviceLookupResult =
  | { status: 'resolved'; vendor: EHardwareVendor }
  | { status: 'missing_device' | 'read_failed' };

export type IBaseSignedMessage = {
  networkId: string;
  title: string;
  address: string;
  contentType: IBaseSignedMessageContentType;
  message: string;
  signingContext?: ISignedMessageContext;
};

export type ICreateSignedMessageParams = IBaseSignedMessage;

export enum ETransactionType {
  SEND = 'send',
  APPROVE = 'approve',
  SWAP = 'swap',
  EARN = 'earn',
  CONTRACT_INTERACTION = 'contractInteraction',
}

interface IBaseTransactionData {
  type: ETransactionType;
}

export interface ISendTransactionData extends IBaseTransactionData {
  type: ETransactionType.SEND;
  amount: string;
  token: IBaseToken;
}

export interface IApproveTransactionData extends IBaseTransactionData {
  type: ETransactionType.APPROVE;
  amount: string;
  token: IBaseToken;
  isUnlimited?: boolean;
}

export interface ISwapTransactionData extends IBaseTransactionData {
  type: ETransactionType.SWAP;
  fromNetworkId: string;
  fromAmount: string;
  fromToken: IBaseToken;
  toAmount: string;
  toNetworkId: string;
  toToken: IBaseToken;
}

export interface IEarnTransactionData extends IBaseTransactionData {
  type: ETransactionType.EARN;
  label: EEarnLabels;
  send?: { amount: string; token: IBaseToken };
  receive?: { amount: string; token: IBaseToken };
}

export interface IContractInteractionTransactionData extends IBaseTransactionData {
  type: ETransactionType.CONTRACT_INTERACTION;
}

export type IBaseSignedTransaction = {
  networkId: string;
  title: string;
  address: string;
  hash: string;
};

export type IBaseSignedTransactionData = {
  data:
    | ISendTransactionData
    | IApproveTransactionData
    | ISwapTransactionData
    | IEarnTransactionData
    | IContractInteractionTransactionData;
};

export type IBaseSignedTransactionDataStringify = {
  dataStringify: string;
};

export type ICreateSignedTransactionParams = IBaseSignedTransaction &
  IBaseSignedTransactionData;

export type IBaseConnectedSite = {
  networkIds: string[];
  addresses: string[];
  url: string;
};

export type ICreateConnectedSiteParams = IBaseConnectedSite;

export type ISignedMessage = IBaseSignedMessage &
  IBaseCreatedAt & {
    network: IServerNetwork;
  };

export type ISignedTransaction = IBaseSignedTransaction &
  IBaseSignedTransactionData &
  IBaseCreatedAt & {
    network: IServerNetwork;
    vaultSettings: IVaultSettings;
  };

export type IConnectedSite = IBaseConnectedSite &
  IBaseCreatedAt & {
    logo: string;
    networks: IServerNetwork[];
  };

export type ISignatureItemQueryParams = {
  networkId?: string;
  address?: string;
  limit?: number;
  offset?: number;
  // Filtered continuation stays anchored across inserts ahead of the page.
  afterId?: string;
};
