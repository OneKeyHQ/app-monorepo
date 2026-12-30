import type { INostrEvent } from '@onekeyhq/core/src/chains/nostr/types';
import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import type { IAddEthereumChainParameter } from '@onekeyhq/kit-bg/src/providers/ProviderApiEthereum';

import type { EAccountSelectorSceneName } from '../../types';
import type {
  IRequestInvoiceArgs,
  IVerifyMessageArgs,
} from '../../types/lightning/webln';
import type { IAddCustomTokenRouteParams } from '../../types/token';
import type { WalletKitTypes } from '@reown/walletkit';

export enum EDAppConnectionModal {
  'ConnectionModal' = 'ConnectionModal',
  'ConnectionList' = 'ConnectionList',
  'WalletConnectSessionProposalModal' = 'WalletConnectSessionProposalModal',
  'SignMessageModal' = 'SignMessageModal',
  'AddCustomNetworkModal' = 'AddCustomNetworkModal',
  'AddCustomTokenModal' = 'AddCustomTokenModal',
  'CurrentConnectionModal' = 'CurrentConnectionModal',
  'DefaultWalletSettingsModal' = 'DefaultWalletSettingsModal',

  // WebLN
  MakeInvoice = 'MakeInvoice',
  VerifyMessage = 'VerifyMessage',
  // Nostr
  NostrSignEventModal = 'NostrSignEventModal',
  // Cosmos Enigma
  CosmosEnigmaUnlockModal = 'CosmosEnigmaUnlockModal',
  // Risk WhiteList
  RiskWhiteListModal = 'RiskWhiteListModal',
  // Clipboard Permission
  ClipboardPermissionModal = 'ClipboardPermissionModal',
  // BTC deriveContextHash
  DeriveContextHashModal = 'DeriveContextHashModal',
}

export type IDAppConnectionModalParamList = {
  [EDAppConnectionModal.ConnectionModal]: undefined;
  [EDAppConnectionModal.ConnectionList]: undefined;
  [EDAppConnectionModal.WalletConnectSessionProposalModal]: {
    proposal: WalletKitTypes.SessionProposal;
  };
  [EDAppConnectionModal.SignMessageModal]: {
    unsignedMessage: IUnsignedMessage;
    accountId: string;
    networkId: string;
    sceneName?: EAccountSelectorSceneName;
  };
  [EDAppConnectionModal.AddCustomNetworkModal]: {
    networkInfo: IAddEthereumChainParameter;
  };
  [EDAppConnectionModal.AddCustomTokenModal]: IAddCustomTokenRouteParams;
  [EDAppConnectionModal.CurrentConnectionModal]: undefined;
  [EDAppConnectionModal.DefaultWalletSettingsModal]: undefined;
  // WebLN
  [EDAppConnectionModal.MakeInvoice]: IRequestInvoiceArgs & {
    accountId: string;
    networkId: string;
  };
  [EDAppConnectionModal.VerifyMessage]: IVerifyMessageArgs;
  // Nostr
  [EDAppConnectionModal.NostrSignEventModal]: {
    event?: INostrEvent;
    pubkey?: string;
    plaintext?: string;
    ciphertext?: string;
    sigHash?: string;
    walletId: string;
    accountId: string;
    networkId: string;
    unlockOnly?: boolean;
  };
  // Cosmos Enigma
  [EDAppConnectionModal.CosmosEnigmaUnlockModal]: {
    walletId: string;
    accountId: string;
    networkId: string;
    isDecrypt?: boolean;
    unlockOnly?: boolean;
  };
  // Risk WhiteList
  [EDAppConnectionModal.RiskWhiteListModal]: {
    url: string;
  };
  // Clipboard Permission
  [EDAppConnectionModal.ClipboardPermissionModal]: {
    clipboardType: 'read' | 'write';
    textNonce?: string;
  };
  // appName/context kept in ServiceDApp's in-memory store, not the route.
  [EDAppConnectionModal.DeriveContextHashModal]: {
    nonce: string;
  };
};
