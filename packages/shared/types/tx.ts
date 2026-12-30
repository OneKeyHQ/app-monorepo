import type { IDecodedTxExtraAlgo } from '@onekeyhq/core/src/chains/algo/types';
import type { IDecodedTxExtraCosmos } from '@onekeyhq/core/src/chains/cosmos/types';
import type { IDecodedTxExtraDnx } from '@onekeyhq/core/src/chains/dnx/types';
import type { IDecodedTxExtraLightning } from '@onekeyhq/core/src/chains/lightning/types';
import type { IDecodedTxExtraSol } from '@onekeyhq/core/src/chains/sol/types';
import type { IDecodedTxExtraStellar } from '@onekeyhq/core/src/chains/stellar/types';
import type { IDecodedTxExtraTon } from '@onekeyhq/core/src/chains/ton/types';
import type { IDecodedTxExtraTron } from '@onekeyhq/core/src/chains/tron/types';
import type { IDecodedTxExtraXrp } from '@onekeyhq/core/src/chains/xrp/types';
import type { IEncodedTx, ISignedTxPro } from '@onekeyhq/core/src/types';
import type { IApproveInfo } from '@onekeyhq/kit-bg/src/vaults/types';

import type { IDappSourceInfo } from '.';
import type { IHostSecurity } from './discovery';
import type { IFeeInfoUnit, ITronResourceRentalInfo } from './fee';
import type { EOnChainHistoryTxType } from './history';
import type { EKytRiskLevel, IKytHistoryResult } from './kyt';
import type { ENFTType } from './nft';
import type {
  EParseTxType,
  ISignatureConfirmDisplay,
  ITransactionData,
} from './signatureConfirm';
import type { IDecodedTxExtraStarknet } from './starknetPrivacy';

export enum EDecodedTxDirection {
  IN = 'IN', // received
  OUT = 'OUT', // sent
  SELF = 'SELF', // sent to self
  OTHER = 'OTHER',
}

export enum EDecodedTxActionType {
  ASSET_TRANSFER = 'ASSET_TRANSFER',

  // Token
  TOKEN_APPROVE = 'TOKEN_APPROVE',
  TOKEN_ACTIVATE = 'TOKEN_ACTIVATE',

  // NFT
  NFT_MINT = 'NFT_MINT',
  NFT_SALE = 'NFT_SALE',
  NFT_BURN = 'NFT_BURN',

  // Swap
  INTERNAL_SWAP = 'INTERNAL_SWAP',
  INTERNAL_STAKE = 'INTERNAL_STAKE',

  // Contract Interaction
  FUNCTION_CALL = 'FUNCTION_CALL',

  // other
  UNKNOWN = 'UNKNOWN',
}
export enum EDecodedTxStatus {
  Pending = 'Pending',
  Confirmed = 'Confirmed',
  Failed = 'Failed',
  Dropped = 'Dropped',
  Removed = 'Removed',
  // for btc list order psbt
  Offline = 'Offline',
}

export enum EReplaceTxType {
  SpeedUp = 'SpeedUp',
  Cancel = 'Cancel',
}

export enum EReplaceTxMethod {
  Normal = 'Normal',
  BTC_F2POOL = 'BTC_F2POOL',
  BTC_RBF = 'BTC_RBF',
}

export type ISendTxBaseParams = {
  networkId: string;
  accountId: string;
  accountAddress?: string;
  tronResourceRentalInfo?: ITronResourceRentalInfo;
};

export type IDecodedTxInteractInfo = {
  // Dapp info
  name: string;
  url: string;
  description: string;
  icons: string[];
  provider?: string;
};

export type IDecodedTxPayload = {
  value: string;
  label: string;
  type: EOnChainHistoryTxType;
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
};

export type IUtxoAddressInfo = {
  address: string;
  balance: string;
  balanceValue: string;
  symbol: string;
  isMine: boolean;
};

export type IDecodedTxExtraInfo =
  | IDecodedTxExtraAlgo
  | IDecodedTxExtraLightning
  | IDecodedTxExtraXrp
  | IDecodedTxExtraDnx
  | IDecodedTxExtraTron
  | IDecodedTxExtraSol
  | IDecodedTxExtraCosmos
  | IDecodedTxExtraTon
  | IDecodedTxExtraStellar
  | IDecodedTxExtraStarknet;

export type IDecodedTx = {
  txid: string; // blockHash

  owner: string; // tx belongs to both receiver and sender
  signer: string; // creator, sender, fromAddress
  to?: string;
  isToContract?: boolean;

  nonce?: number;
  actions: IDecodedTxAction[]; // inputActions
  outputActions?: IDecodedTxAction[];

  createdAt?: number;
  updatedAt?: number; // finishedAt, signedAt, blockSignedAt

  status: EDecodedTxStatus;
  // A signed transaction was submitted without a confirmed broadcast response.
  block?: number;
  confirmations?: number;
  // data wont change anymore
  isFinal?: boolean;

  networkId: string;
  accountId: string;
  networkLogoURI?: string;
  xpub?: string;

  feeInfo?: IFeeInfoUnit;
  approveInfo?: IApproveInfo;
  totalFeeInNative?: string;
  totalFeeFiatValue?: string;
  /** Actual protocol payment; totalFeeInNative remains the network fee. */
  protocolFeeInNative?: string;

  interactInfo?: IDecodedTxInteractInfo;

  extraInfo: null | IDecodedTxExtraInfo;

  encodedTx?: IEncodedTx;
  // used for speed up double check if encodedTx modified by some bugs
  encodedTxEncrypted?: string;
  payload?: IDecodedTxPayload;

  tokenIdOnNetwork?: string; // indicates this tx belongs to which token
  nativeAmount?: string;
  /** Account net amount reported by indexed UTXO history before display projection. */
  utxoNetAmount?: string;
  nativeAmountValue?: string;
  riskyLevel?: number;
  /** Setup with no principal movement; the vault ignores native amount updates for it. */
  isFeeOnly?: boolean;
  kytRiskLevel?: EKytRiskLevel;
  // Full KYT block carried from the history list so the detail page can render
  // optimistically before its own request resolves.
  kyt?: IKytHistoryResult;

  originalTxId?: string; // for ton

  // for signature confirm page display
  showRawTxOnConfirm?: boolean;
  txDisplay?: ISignatureConfirmDisplay;
  txParseType?: EParseTxType;
  txABI?: ITransactionData;
  isLocalParsed?: boolean;
  // Set when txDisplay was locally built but a server parse DID run and its
  // risk alerts were retained (scaled-UI forced-local path) — security UI
  // must not report such txs as unverified.
  hasServerSecurityAnalysis?: boolean;
  isConfirmationRequired?: boolean;

  isPsbt?: boolean;
  isCustomHexData?: boolean;
  // It gives another address control of the account or of one of its token accounts (Tron's permission update,
  // Solana's assign or token-account owner change). The server reads neither.
  handsOverAccount?: boolean;
};

export type IDecodedTxActionBase = {
  nativeAmount?: string;
  nativeAmountValue?: string;
  from: string;
  to: string;
  icon?: string;
};

export type IDecodedTxActionUnknown = IDecodedTxActionBase & {
  label?: string;
};

// Privacy chains: an endpoint inside a shielded pool. The matching address
// field holds an address only when it is exactly known. `poolId` is a
// settings.localWallet.pools id, absent when not known; `isOwn` marks this
// account's side, which the UI shows with the account's displayed address.
export type IDecodedTxShieldedEndpoint = {
  poolId?: number;
  isOwn?: boolean;
};

export type IDecodedTxTransferInfo = {
  from: string;
  to: string;
  // UTXO: asm of the output script when it has no address form (pay-to-pubkey,
  // bare multisig, non-standard). `to` is empty for such an output.
  toScript?: string;
  shieldedFrom?: IDecodedTxShieldedEndpoint;
  shieldedTo?: IDecodedTxShieldedEndpoint;
  amount: string;
  // Gross amount of a verified self-transfer, used only on the confirmation screen.
  selfTransferDisplayAmount?: string;
  // Original indexer quantity, before applying a display multiplier.
  rawAmount?: string;
  icon: string;
  name: string;
  symbol: string;
  tokenIdOnNetwork: string;
  isNative?: boolean;
  // The network's coin a token transfer attaches to pay the token's contracts,
  // which return what they don't use to the sender (TON: a Jetton transfer).
  isRefundableFee?: boolean;
  isNFT?: boolean;
  isOwn?: boolean; // for UTXO
  isChange?: boolean;
  // A shielded input/output from history I/O; see shieldedFrom/shieldedTo.
  isShielded?: boolean;
  label?: string;
  price?: string;
  networkId?: string;
  NFTType?: ENFTType;
  // Scaled-UI (rebase) tokens: multiplier applied to `amount` (display
  // basis) at decode time; lets the signature-confirm service detect
  // rebase involvement and force the local display path.
  balanceMultiplier?: string;
};

export type IDecodedTxActionFunctionCall = IDecodedTxActionBase & {
  functionName: string; // approve
  functionHash?: string; // 0x095ea7b3
  functionSignature?: string; // approve(address, amount)
  args: any[];
};

export type IDecodedTxActionAssetTransfer = IDecodedTxActionBase & {
  shieldedFrom?: IDecodedTxShieldedEndpoint;
  shieldedTo?: IDecodedTxShieldedEndpoint;
  sends: IDecodedTxTransferInfo[];
  receives: IDecodedTxTransferInfo[];
  utxoFrom?: IUtxoAddressInfo[];
  utxoTo?: IUtxoAddressInfo[];
  label?: string;
  application?: {
    name: string;
    icon: string;
  };
  internalStakingLabel?: string;
  isInternalStaking?: boolean;
  isInternalSwap?: boolean;
  swapReceivedAddress?: string;
  swapReceivedNetworkId?: string;
};

export enum EApproveType {
  Approve = 'approve',
  IncreaseAllowance = 'increaseAllowance',
  IncreaseApproval = 'increaseApproval',
}

export type IDecodedTxActionTokenApprove = IDecodedTxActionBase & {
  amount: string;
  symbol: string;
  name: string;
  decimals: number;
  spender: string;
  isInfiniteAmount: boolean;
  tokenIdOnNetwork: string;
  label?: string;
  approveType?: EApproveType;
  // Scaled-UI (rebase) tokens: multiplier applied to the decoded raw amount.
  balanceMultiplier?: string;
  disableAllowanceEditing?: boolean;
};

export type IDecodedTxActionTokenActivate = IDecodedTxActionBase & {
  decimals: number;
  name: string;
  symbol: string;
  tokenIdOnNetwork: string;
};

export type IDecodedTxAction = {
  type: EDecodedTxActionType;
  direction?: EDecodedTxDirection;
  hidden?: boolean;
  data?: string;
  assetTransfer?: IDecodedTxActionAssetTransfer;
  tokenApprove?: IDecodedTxActionTokenApprove;
  tokenActivate?: IDecodedTxActionTokenActivate;

  functionCall?: IDecodedTxActionFunctionCall;

  unknownAction?: IDecodedTxActionUnknown;
};

export type IBroadcastAcceptedFact = {
  uuid: string;
  accountId: string;
  networkId: string;
  txid: string;
};

export type ISendTxOnSuccessData = {
  signedTx: ISignedTxPro;
  decodedTx: IDecodedTx;
  feeInfo?: IFeeInfoUnit;
  approveInfo?: IApproveInfo;
  isNetworkFeeSponsored?: boolean;
};

export type IReplaceTxInfo = {
  replaceType: EReplaceTxType;
  replaceHistoryId: string;
};

export enum EBtcF2poolReplaceState {
  NOT_ACCELERATED = 0,
  ACCELERATED_PENDING = 1,
  ACCELERATED_CONFIRMED = 2,
}

export type IVerifyTxTask = 'feeInfo' | 'dappInfo' | 'parseInfo';

export type IVerifyTxFeeInfoParams = {
  feeAmount: string;
  feeTokenSymbol: string;
  // if true, will show a double confirm dialog to the user
  doubleConfirm?: boolean;
};

export type IVerifyTxDappInfoParams = {
  sourceInfo: IDappSourceInfo | undefined;
};

export type IVerifyTxParams = {
  networkId: string;
  accountId: string;
  encodedTx: IEncodedTx;
  verifyTxTasks?: IVerifyTxTask[];
  verifyTxFeeInfoParams?: IVerifyTxFeeInfoParams;
  verifyTxDappInfoParams?: IVerifyTxDappInfoParams;
  // if true, will skip the verify error and not show any toast
  skipVerifyError?: boolean;
  // if true, will auto toast the verify error
  autoToastVerifyError?: boolean;
};

export type IVerifyTxBaseResult = {
  checked: boolean;
  skipReason?: string;
};

export type IVerifyTxFeeInfoResult = IVerifyTxBaseResult & {
  isFeeInfoOverflow?: boolean;
  userConfirmed?: boolean;
};

export type IVerifyTxDappInfoResult = IVerifyTxBaseResult & {
  urlSecurityInfo: IHostSecurity;
};

export type IVerifyTxParseInfoResult = IVerifyTxBaseResult & {
  to?: {
    address: string;
    name: null | string;
    labels: null | string[];
    isContract: boolean;
    riskLevel: number;
  };
};

export type IVerifyTxResponse = {
  txFeeInfoVerifyResult: IVerifyTxFeeInfoResult;
  txDappInfoVerifyResult: IVerifyTxDappInfoResult;
  txParseInfoVerifyResult: IVerifyTxParseInfoResult;
};
