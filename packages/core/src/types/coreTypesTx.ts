import type {
  IApproveInfo,
  IPerpsDepositInfo,
  ITransferInfo,
} from '@onekeyhq/kit-bg/src/vaults/types';
import type { IFeeInfoUnit, IFeesInfoUnit } from '@onekeyhq/shared/types/fee';
import type { IEncodedTxLightning } from '@onekeyhq/shared/types/lightning';
import type { ISolanaTxDiagnosticContext } from '@onekeyhq/shared/types/solanaTxDiagnostics';
import type { IStakingInfo } from '@onekeyhq/shared/types/staking';
import type { ISwapTxInfo } from '@onekeyhq/shared/types/swap/types';

import type { ICurveName } from './coreTypesBase';
import type { IEncodedTxAda } from '../chains/ada/types';
import type { IEncodedTxGroupAlgo } from '../chains/algo/types';
import type { IEncodedTxAlph } from '../chains/alph/types';
import type { IEncodedTxAptos } from '../chains/aptos/types';
import type { IEncodedTxBtc } from '../chains/btc/types';
import type { IEncodedTxCfx } from '../chains/cfx/types';
import type { IEncodedTxCkb } from '../chains/ckb/types';
import type { IEncodedTxCosmos } from '../chains/cosmos/types';
import type { IEncodedTxDnx } from '../chains/dnx/types';
import type { IEncodedTxDot } from '../chains/dot/types';
import type { IEncodedTxEvm } from '../chains/evm/types';
import type { IEncodedTxFil } from '../chains/fil/types';
import type { IEncodedTxKaspa } from '../chains/kaspa/types';
import type { IEncodedTxNeoN3 } from '../chains/neo/types';
import type { IEncodedTxNexa } from '../chains/nexa/types';
import type { IEncodedTxNostr } from '../chains/nostr/types';
import type { IEncodedTxScdo } from '../chains/scdo/types';
import type { IEncodedTxStarknet } from '../chains/starknet/types';
import type { IEncodedTxStellar } from '../chains/stellar/types';
import type { IEncodedTxSui } from '../chains/sui/types';
import type { IEncodedTxTon } from '../chains/ton/types';
import type { IEncodedTxTron } from '../chains/tron/types';
import type { IEncodedTxXmr, IXmrSentTxKeys } from '../chains/xmr/types';
import type { IEncodedTxXrp } from '../chains/xrp/types';
import type BigNumber from 'bignumber.js';

export type IEncodedTx =
  | string
  | IEncodedTxEvm
  | IEncodedTxBtc
  | IEncodedTxAda
  | IEncodedTxCfx
  | IEncodedTxCosmos
  | IEncodedTxFil
  | IEncodedTxKaspa
  | IEncodedTxSui
  | IEncodedTxAptos
  | IEncodedTxTon
  | IEncodedTxScdo
  | IEncodedTxXrp
  | IEncodedTxXmr
  | IEncodedTxTron
  | IEncodedTxNexa
  | IEncodedTxLightning
  | IEncodedTxAlph
  | IEncodedTxNostr
  | IEncodedTxDot
  | IEncodedTxDnx
  | IEncodedTxGroupAlgo
  | IEncodedTxCkb
  | IEncodedTxNeoN3
  | IEncodedTxStellar
  | IEncodedTxStarknet;
//   | IEncodedTxBtc
//   | IEncodedTxDot
//   | IEncodedTxSTC
//   | IEncodedTxCfx

export type INativeTx = object;
//   | INativeTxEvm
//   | INativeTxNear
//   | INativeTxBtc
//   | INativeTxSol;

export type IRawTx = string;

export type ITxUTXO = {
  txid: string;
  vout: number;
  value: BigNumber;
};
export type ITxInput = {
  address: string;
  value: BigNumber;
  tokenAddress?: string;
  utxo?: ITxUTXO;
  publicKey?: string; // used in stc
};
export type ITxOutput = {
  address: string;
  value: BigNumber;
  tokenAddress?: string;
  payload?: { [key: string]: any };
};
export type ITxInputToSign = {
  index: number;
  publicKey: string;
  address: string;
  sighashTypes?: number[];
  disableTweakSigner?: boolean;
  useTweakedSigner?: boolean;
};
// TODO remove
export type IUnsignedTx = {
  nonce?: number;
  payload?: { [key: string]: any };
};

export type IUnsignedTxPro = IUnsignedTx & {
  revokeDelegation?: {
    delegateAddress: string;
    riskReason?: string;
    title: string;
  };
  solanaTxDiagnostic?: ISolanaTxDiagnosticContext;
  // Set when a short-lived field was re-stamped just before signing (the Solana blockhash): when the tx stops being
  // valid (epoch ms).
  signValidUntil?: number;
  // Additional SOL funded by this wallet for ATA creation, outside network fees.
  solanaRent?: string;
  // On-chain rent of the token accounts a transfer creates, shown as the
  // account rent. Unset when the lookup failed; '0' when none is funded.
  solanaCreateTokenAccountRent?: string;
  encodedTx: IEncodedTx;
  feeInfo?: IFeeInfoUnit | undefined;
  feesInfo?: IFeesInfoUnit | undefined;
  swapInfo?: ISwapTxInfo | undefined;
  approveInfo?: IApproveInfo | undefined;
  stakingInfo?: IStakingInfo;
  perpsDepositInfo?: IPerpsDepositInfo;
  txSize?: number;
  transfersInfo?: ITransferInfo[];
  rawTxUnsigned?: string;
  uuid?: string;
  isInternalSwap?: boolean;
  isInternalTransfer?: boolean;
  disableMev?: boolean;

  isKRC20RevealTx?: boolean;
  commitTxScriptHex?: string;

  accountId?: string;
  networkId?: string;
  indexedAccountId?: string;
};
export type ISignedTx = {
  txid: string;
  rawTx: string;
  psbtHex?: string;
  finalizedPsbtHex?: string; // used for btc dApp
};
export type ISignedTxResult = ISignedTx & {
  signatureScheme?: ICurveName;
  signature?: string; // hex string
  publicKey?: string; // hex string
  digest?: string; // hex string
  txKey?: string; // hex string for Monero
  // Monero: proof keys the vault moves into its sent record, so they never leave signing
  xmrSentTxKeys?: IXmrSentTxKeys;
  pendingTx?: boolean; // It is used for Aptos to wait for the chain to get the transaction state
  // for lightning network
  nonce?: number;
  randomSeed?: number;
  swapInfo?: ISwapTxInfo;
  stakingInfo?: IStakingInfo;
  disableMev?: boolean;
  uuid?: string;

  // for kaspa
  outputIndex?: number;
};
export type ISignedTxPro = ISignedTxResult & {
  solanaTxDiagnostic?: ISolanaTxDiagnosticContext;
  encodedTx: IEncodedTx | null;
  // Set on a send result that is the stored payload of an earlier attempt,
  // not a signature of the unsigned tx the caller passed in. The caller's
  // bookkeeping must describe this payload instead of its own tx.
  isReplayedPayload?: boolean;
};
export type ISignedMessageItemPro = string;
export type ISignedMessagePro = ISignedMessageItemPro[];
export type IVerifiedMessagePro = {
  isValid: boolean;
  message: string;
  signature: string;
  address: string;
};
