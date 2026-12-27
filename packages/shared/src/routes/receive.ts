import type {
  IAccountDeriveInfo,
  IAccountDeriveTypes,
} from '@onekeyhq/kit-bg/src/vaults/types';

import type {
  IAggregateTokenSelectorParams,
  ITokenSelectorParamList,
} from './assetSelector';
import type {
  EModalFiatCryptoRoutes,
  IModalFiatCryptoParamList,
} from './fiatCrypto';
import type { IDeriveTypesAddressParams } from './walletAddress';
import type { IServerNetwork } from '../../types';
import type { ISwapInitParams, ISwapToken } from '../../types/swap/types';
import type { IAccountToken, IToken } from '../../types/token';
import type { EExchangeId } from '../consts/exchangeConsts';
import type { IWalletActionSource } from '../logger/scopes/wallet/scenes/walletActions';

export enum EModalReceiveRoutes {
  ReceiveToken = 'ReceiveToken',
  ReceiveSelector = 'ReceiveSelector',
  CreateInvoice = 'CreateInvoice',
  ReceiveInvoice = 'ReceiveInvoice',
  ReceiveSelectToken = 'ReceiveSelectToken',
  ReceiveSelectAggregateToken = 'ReceiveSelectAggregateToken',
  ReceiveSelectNetwork = 'ReceiveSelectNetwork',
  ReceiveSelectDeriveAddress = 'ReceiveSelectDeriveAddress',
  BtcAddresses = 'BtcAddresses',
  BtcFindAddress = 'BtcFindAddress',
  BtcCoins = 'BtcCoins',
  BuyModal = 'Buy',
  DeriveTypesAddress = 'DeriveTypesAddress',
  ExchangeOpenRedirect = 'ExchangeOpenRedirect',
  // The Buy page pushes these by their FiatCrypto route names, so the stack
  // that hosts it (Receive → Buy crypto) must know them too.
  HeadlessBuyOrders = 'HeadlessBuyOrders',
  HeadlessBuyOrderDetail = 'HeadlessBuyOrderDetail',
}

export type IReceiveSwitchEntry = 'token' | 'network';

export type IReceiveNetworkSelection = {
  network: IServerNetwork;
  accountId: string;
  // The row created the address on the way (analytics).
  createdAddress?: boolean;
};

export type IReceiveSelectNetworkParams = {
  walletId: string;
  indexedAccountId?: string;
  // Any network account of the wallet (HD / hardware resolve through
  // indexedAccountId; imported / watch-only / external use it as-is).
  accountId: string;
  onSelect: (selection: IReceiveNetworkSelection) => void | Promise<void>;
};

// A stock buy that is short of its pay token. With it the selector also
// offers a swap into that token from what the account already holds.
export type IReceiveStockTopUpParams = {
  stockFunding: NonNullable<ISwapInitParams['stockFunding']>;
  payToken: ISwapToken;
  // What the buy is short of; the swap starts on it when given.
  fromAmount?: string;
  // What the buy is for, when it is not the stock itself. The swap never
  // starts from the same asset, or it would sell what is being bought.
  buyToken?: ISwapToken;
};

export type IModalReceiveParamList = {
  [EModalReceiveRoutes.ReceiveSelector]:
    | {
        accountId: string;
        networkId: string;
        walletId: string;
        indexedAccountId: string | undefined;
        token: IToken;
        // Forwarded to the receive QR page: what the opener needs received
        // there (an Earn form's shortfall).
        amount?: string;
        // Use accountId when an exchange asset is selected on networkId.
        preserveAccountForNetwork?: boolean;
        showSwapEntry?: boolean;
        stockTopUp?: IReceiveStockTopUpParams;
        // The opener's own swap into the token (an Earn form's short
        // balance), offered as the same row. The page closes once the swap
        // is broadcast.
        openSwap?: (options: { onSwapBroadcast: () => void }) => void;
        onClose?: () => void;
        // Forwarded to the receive QR page so it can close the whole modal.
        showDoneButton?: boolean;
      }
    | undefined;
  [EModalReceiveRoutes.CreateInvoice]: {
    accountId: string;
    networkId: string;
  };
  [EModalReceiveRoutes.ReceiveToken]: {
    localWalletAddressForm?: 'public' | 'private';
    networkId: string;
    accountId: string;
    walletId: string;
    indexedAccountId?: string;
    token?: IToken;
    // What the opener needs received there, in display units and rounded up:
    // the page names it until the user switches away (an Earn shortfall's
    // Another wallet, D122/P458)
    amount?: string;
    onDeriveTypeChange?: (deriveType: IAccountDeriveTypes) => void;
    disableSelector?: boolean;
    btcUsedAddress?: string;
    btcUsedAddressPath?: string;
    exchangeSource?: EExchangeId;
    // In-page network switch (card header trigger). Absent = frozen, so
    // every fixed-destination entry (Earn/Perp deposits, gas top-up,
    // copy-address verification, exchange deposit) keeps its network.
    // 'token' switches among the token's multi-chain members; 'network'
    // (entered from the network tab, title "Receive", no token) switches
    // among every wallet network.
    switchEntry?: IReceiveSwitchEntry;
    // Header menu that opens the address type list while a Bitcoin account
    // shows only its default type (see deriveTypeCollapseUtils). Absent = no
    // menu, so fixed-destination entries keep the address type they asked
    // for.
    allowAddressTypeMenu?: boolean;
    // Which entry pushed this page, and whether the home was in All Networks
    // mode when it did: for analytics, and Earn's window dims under the page
    // it opens (the route's options).
    source?: IWalletActionSource;
    isAllNetworksMode?: boolean;
    // Multi-chain members of the token, carried along by the selecting page.
    // Without a global member list the page asks the background by
    // network + contract address.
    aggregateToken?: IAccountToken;
    aggregateSubTokenList?: IAccountToken[];
    allAggregateTokenList?: IAccountToken[];
    // Shows a header Done button that pops the whole receive modal.
    showDoneButton?: boolean;
  };
  [EModalReceiveRoutes.ReceiveInvoice]: {
    networkId: string;
    accountId: string;
    paymentRequest: string;
    paymentHash: string;
  };
  [EModalReceiveRoutes.ReceiveSelectToken]: ITokenSelectorParamList;
  [EModalReceiveRoutes.ReceiveSelectAggregateToken]: IAggregateTokenSelectorParams;
  // Full network list (same rows as the Receive network tab) used as the
  // switch target of a QR page entered by network.
  [EModalReceiveRoutes.ReceiveSelectNetwork]: IReceiveSelectNetworkParams;
  [EModalReceiveRoutes.ReceiveSelectDeriveAddress]: IDeriveTypesAddressParams;
  [EModalReceiveRoutes.BtcAddresses]: {
    networkId: string;
    accountId: string;
    deriveInfo: IAccountDeriveInfo | undefined;
    walletId: string;
  };
  [EModalReceiveRoutes.BtcFindAddress]: {
    accountId: string;
    networkId: string;
    accountName: string;
    accountPath: string;
    addressTypeLabel: string;
    deriveType: string;
  };
  [EModalReceiveRoutes.BtcCoins]: {
    networkId: string;
    accountId: string;
    deriveInfo: IAccountDeriveInfo | undefined;
    walletId: string;
  };
  [EModalReceiveRoutes.BuyModal]: IModalFiatCryptoParamList;
  [EModalReceiveRoutes.HeadlessBuyOrders]: IModalFiatCryptoParamList[EModalFiatCryptoRoutes.HeadlessBuyOrders];
  [EModalReceiveRoutes.HeadlessBuyOrderDetail]: IModalFiatCryptoParamList[EModalFiatCryptoRoutes.HeadlessBuyOrderDetail];
  [EModalReceiveRoutes.DeriveTypesAddress]: IDeriveTypesAddressParams;
  [EModalReceiveRoutes.ExchangeOpenRedirect]: {
    exchangeSource: EExchangeId;
    address: string;
  };
};
