/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import {
  CMT_PROGRAM,
  MintState,
  computeBudgetIx,
  findFreezeAuthorityPk,
  findMintStatePk,
  createInitAccountInstruction as ocpCreateInitAccountInstruction,
  createTransferInstruction as ocpCreateTransferInstruction,
} from '@magiceden-oss/open_creator_protocol';
import {
  Metadata,
  PROGRAM_ADDRESS,
  TokenRecord,
  TokenStandard,
  TokenState,
  createTransferInstruction as createTokenMetadataTransferInstruction,
} from '@metaplex-foundation/mpl-token-metadata';
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  AuthorityType,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TokenInstruction,
  createAssociatedTokenAccountInstruction,
  createTransferCheckedInstruction,
  decodeInstruction,
  decodeTransferCheckedInstruction,
  decodeTransferInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import {
  ComputeBudgetInstruction,
  ComputeBudgetProgram,
  PACKET_DATA_SIZE,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemInstruction,
  SystemProgram,
  Transaction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import BigNumber from 'bignumber.js';
import bs58 from 'bs58';
import { chunk as chunkArray, isEmpty, isNil } from 'lodash';

import { BLOCK_HASH_NOT_FOUND_ERROR_CODE } from '@onekeyhq/core/src/chains/sol/constants';
import { parseToNativeTx } from '@onekeyhq/core/src/chains/sol/sdkSol/parse';
import { verifySignedMessage } from '@onekeyhq/core/src/chains/sol/sdkSol/signMessage';
import type {
  IATADetails,
  IDecodedTxExtraSol,
  IEncodedTxSol,
  INativeTxSol,
} from '@onekeyhq/core/src/chains/sol/types';
import coreChainApi from '@onekeyhq/core/src/instance/coreChainApi';
import {
  decodeSensitiveTextAsync,
  encodeSensitiveTextAsync,
} from '@onekeyhq/core/src/secret';
import type { ISignedTxPro, IUnsignedTxPro } from '@onekeyhq/core/src/types';
import type { OneKeyError } from '@onekeyhq/shared/src/errors';
import {
  CanNotSendZeroAmountError,
  OneKeyInternalError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import {
  createSolanaTxDiagnosticContext,
  logSolanaTxDiagnostic,
} from '@onekeyhq/shared/src/logger/solanaTxDiagnostics';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import chainValueUtils from '@onekeyhq/shared/src/utils/chainValueUtils';
import { getSolanaDiagnosticError } from '@onekeyhq/shared/src/utils/solanaTxDiagnostics';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import type {
  IAddressValidation,
  IGeneralInputValidation,
  INetworkAccountAddressDetail,
  IPrivateKeyValidation,
  IXprvtValidation,
  IXpubValidation,
} from '@onekeyhq/shared/types/address';
import type {
  IMeasureRpcStatusParams,
  IMeasureRpcStatusResult,
} from '@onekeyhq/shared/types/customRpc';
import type { IFeeInfoUnit } from '@onekeyhq/shared/types/fee';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import type { IVerifyMessageParams } from '@onekeyhq/shared/types/message';
import { ENFTType } from '@onekeyhq/shared/types/nft';
import type {
  ISolanaBlockhashDiagnostic,
  ISolanaTxDiagnosticContext,
} from '@onekeyhq/shared/types/solanaTxDiagnostics';
import type { ISwapTxInfo } from '@onekeyhq/shared/types/swap/types';
import { EProtocolOfExchange } from '@onekeyhq/shared/types/swap/types';
import type { IToken } from '@onekeyhq/shared/types/token';
import {
  EDecodedTxActionType,
  EDecodedTxStatus,
} from '@onekeyhq/shared/types/tx';
import type {
  IDecodedTx,
  IDecodedTxAction,
  IDecodedTxTransferInfo,
} from '@onekeyhq/shared/types/tx';

import { VaultBase } from '../../base/VaultBase';
import { ESignedTxBroadcastStatus } from '../../types';

import { KeyringExternal } from './KeyringExternal';
import { KeyringHardware } from './KeyringHardware';
import { KeyringHardwareKeystone } from './KeyringHardwareKeystone';
import { KeyringHardwareLedger } from './KeyringHardwareLedger';
import { KeyringHardwareTrezor } from './KeyringHardwareTrezor';
import { KeyringHd } from './KeyringHd';
import { KeyringImported } from './KeyringImported';
import { KeyringQr } from './KeyringQr';
import { KeyringWatching } from './KeyringWatching';
import {
  BUBBLEGUM_PROGRAM_ID,
  SPL_ACCOUNT_COMPRESSION_PROGRAM_ID,
  buildBubblegumTransferInstruction,
  decodeBubblegumTransferInstruction,
  getBubblegumAssetId,
  parseConcurrentMerkleTreeAccount,
  truncateProofForCanopy,
} from './sdkSol/bubblegum';
import { ClientCustomRpcSol } from './sdkSol/ClientCustomRpcSol';
import ClientSol, { EParamsEncodings } from './sdkSol/ClientSol';
import {
  MPL_CORE_PROGRAM_ID,
  buildMplCoreTransferInstruction,
  decodeMplCoreTransferInstruction,
  isMplCoreAssetFrozen,
  parseMplCoreAssetAccount,
  parseMplCoreCollectionAccount,
} from './sdkSol/mplCore';
import { getSolanaSwapRent, getSolanaTransferRent } from './solanaRentUtils';
import {
  inspectSolTxDiagnostic,
  withSolTxDiagnosticBlockhash,
} from './solTxDiagnostics';
import {
  BASE_FEE,
  COMPUTE_UNIT_PRICE_DECIMALS,
  CREATE_TOKEN_ACCOUNT_RENT,
  TOKEN_AUTH_RULES_ID,
  canRefreshSolTxBlockhash,
  getSolTxRecentBlockhash,
  isCustomProgram,
  isDurableNonceSolTx,
  masterEditionAddress,
  metadataAddress,
  parseComputeUnitLimit,
  parseComputeUnitPrice,
  parseNativeTxDetail,
  replaceSolTxRecentBlockhash,
  tokenRecordAddress,
} from './utils';

import type { IBubblegumTransferDecoded } from './sdkSol/bubblegum';
import type {
  IMplCoreAssetInfo,
  IMplCoreCollectionInfo,
  IMplCoreTransferDecoded,
} from './sdkSol/mplCore';
import type {
  IAssociatedTokenInfo,
  IDasAsset,
  IParsedAccountInfo,
} from './types';
import type { IKeyringMap } from '../../base/VaultBase';
import type {
  IBroadcastTransactionByCustomRpcParams,
  IBroadcastTransactionParams,
  IBuildAccountAddressDetailParams,
  IBuildDecodedTxParams,
  IBuildEncodedTxParams,
  IBuildOkxSwapEncodedTxParams,
  IBuildUnsignedTxParams,
  IGetPrivateKeyFromImportedParams,
  IGetPrivateKeyFromImportedResult,
  INativeAmountInfo,
  ITransferInfo,
  IUpdateUnsignedTxParams,
  IValidateGeneralInputParams,
} from '../../types';
import type {
  TransferInstructionAccounts,
  TransferInstructionArgs,
} from '@metaplex-foundation/mpl-token-metadata';
import type { AccountInfo, TransactionInstruction } from '@solana/web3.js';
import type { FailedAttemptError } from 'p-retry';

// A pending Solana tx that never reached the ledger leaves no signature
// status. Its blockhash lives 150 blocks (~30 s at 200 ms slots, up to ~60 s
// on slower cadences) and the broadcast retries add a few seconds more, so an
// unseen tx older than this window is dropped.
const SOL_PENDING_TX_DROPPED_TIMEOUT_MS = timerUtils.getTimeDurationMs({
  minute: 3,
});
// Preflight rejection text shared by the proxy (code 40028) and custom RPCs.
const SOL_BLOCKHASH_NOT_FOUND_MESSAGE = 'Blockhash not found';
// A fresh blockhash can trail a lagging node by a slot or two, which clears in
// a few seconds; an expired one never comes back. Two retries cover the lag
// case without making the user wait a minute for a verdict that was already
// final on the first attempt.
const SOL_BLOCKHASH_NOT_FOUND_MAX_RETRY_ATTEMPTS = 2;
// getSignatureStatuses accepts at most 256 signatures per request.
const SOL_SIGNATURE_STATUSES_MAX_PER_CALL = 256;
// Wall-clock fallback for the broadcast status check when the node cannot
// answer isBlockhashValid: a blockhash lives 150 blocks (~30-60 s at any
// cadence the cluster has run at), so an unseen signature this much older
// than its broadcast attempt can never land unless the chain has halted.
const SOL_SIGNED_TX_MAX_VALIDITY_MS = timerUtils.getTimeDurationMs({
  minute: 10,
});
// Hard cap on one status check, measured from its start. A node that keeps
// reporting the blockhash valid for this long is broken; give up with an
// error rather than guess either way.
const SOL_BROADCAST_STATUS_MAX_WAIT_MS = timerUtils.getTimeDurationMs({
  minute: 10,
});
// How long a blockhash re-stamped right before signing is said to last: 150 blocks at today's 200 ms slots. Slower
// cadences only give more time, so the device's countdown never promises more than there is.
const SOL_SIGN_VALID_MS = timerUtils.getTimeDurationMs({ seconds: 30 });
const SOL_BROADCAST_STATUS_POLL_INTERVAL_MS = timerUtils.getTimeDurationMs({
  seconds: 2,
});

function isSolBlockhashNotFoundError(error: unknown): boolean {
  return (
    (error as OneKeyError | undefined)?.code ===
      BLOCK_HASH_NOT_FOUND_ERROR_CODE ||
    Boolean(
      (error as Error | undefined)?.message?.includes(
        SOL_BLOCKHASH_NOT_FOUND_MESSAGE,
      ),
    )
  );
}

// Both broadcast paths surface the raw node text ("Error JSON RPC response:
// Transaction simulation failed: Blockhash not found"); replace it with the
// user-facing copy while keeping the code the retry check matches on. Solana
// mainnet runs 200 ms slots since 2026-10-09, so a blockhash is only valid for
// ~30 s; hardware/QR signing slower than that lands here, and the copy tells
// the user to confirm faster next time.
function normalizeSolBroadcastError(error: unknown): unknown {
  if (!isSolBlockhashNotFoundError(error)) {
    return error;
  }
  return new OneKeyLocalError({
    message: appLocale.intl.formatMessage({
      id: ETranslations.wallet_sol_tx_expired__msg,
    }),
    code: BLOCK_HASH_NOT_FOUND_ERROR_CODE,
  });
}

// A durable-nonce tx has no blockhash expiry: it stays valid until its nonce
// advances, so an unseen signature after the timeout does not mean the chain
// will never execute it. Only a payload positively parsed as a plain blockhash
// tx may be timed out; unreadable payloads stay pending.
function hasSolBlockhashExpiry(encodedTx: IDecodedTx['encodedTx']): boolean {
  if (typeof encodedTx !== 'string' || !encodedTx) {
    return false;
  }
  try {
    const nativeTx = parseToNativeTx(encodedTx);
    return Boolean(nativeTx) && !isDurableNonceSolTx(nativeTx as INativeTxSol);
  } catch {
    return false;
  }
}

// The token programs' instruction that carries other instructions inside it.
const TOKEN_BATCH_INSTRUCTION = 255;

// An instruction that gives another address control of an account: the system program's assign (its owner program),
// or a token account's owner changed. Drainers ask for either; wallets and sites almost never do.
export function isAccountHandoverInstruction(
  instruction: TransactionInstruction,
) {
  const programId = instruction.programId.toString();
  try {
    if (programId === SystemProgram.programId.toString()) {
      const type = SystemInstruction.decodeInstructionType(instruction);
      return type === 'Assign' || type === 'AssignWithSeed';
    }
    if (
      programId === TOKEN_PROGRAM_ID.toString() ||
      programId === TOKEN_2022_PROGRAM_ID.toString()
    ) {
      // Read by its leading bytes, as the token programs read it: they ignore what follows the new owner, so a strict
      // decoder that rejects extra bytes would miss an owner change the program still makes.
      const [tag, authorityType] = instruction.data;
      if (tag === TokenInstruction.SetAuthority) {
        return authorityType === AuthorityType.AccountOwner;
      }
      // A batch's own instructions aren't read here, so it counts as a handover rather than pass unread.
      return tag === TOKEN_BATCH_INSTRUCTION;
    }
  } catch {
    // Not one this can read.
  }
  return false;
}

export default class Vault extends VaultBase {
  override getTxDiagnosticContext(unsignedTx: IUnsignedTxPro) {
    return withSolTxDiagnosticBlockhash(
      unsignedTx.solanaTxDiagnostic,
      unsignedTx.encodedTx,
    );
  }

  override coreApi = coreChainApi.sol.hd;

  override keyringMap: IKeyringMap = {
    hd: KeyringHd,
    qr: KeyringQr,
    hw: KeyringHardware,
    hwLedger: KeyringHardwareLedger,
    hwTrezor: KeyringHardwareTrezor,
    hwKeystone: KeyringHardwareKeystone,
    imported: KeyringImported,
    watching: KeyringWatching,
    external: KeyringExternal,
  };

  _getClientCache: () => Promise<ClientSol> = memoizee(
    async () =>
      new ClientSol({
        networkId: this.networkId,
        backgroundApi: this.backgroundApi,
      }),
    {
      maxAge: timerUtils.getTimeDurationMs({ minute: 3 }),
    },
  );

  async getClient(): Promise<ClientSol> {
    return this._getClientCache();
  }

  override async getSignatureStatuses(
    signatures: string[],
  ): Promise<
    ({ err?: unknown; confirmationStatus?: string | null } | null)[] | undefined
  > {
    const client = await this.getClient();
    // The RPC rejects more than 256 signatures per call; batch and keep the
    // caller's order so the result still lines up with the input.
    const batches = await Promise.all(
      chunkArray(signatures, SOL_SIGNATURE_STATUSES_MAX_PER_CALL).map((batch) =>
        client.getSignatureStatuses(batch),
      ),
    );
    return batches.flat();
  }

  override async buildAccountAddressDetail(
    params: IBuildAccountAddressDetailParams,
  ): Promise<INetworkAccountAddressDetail> {
    const { account, networkId, externalAccountAddress } = params;

    const address = account.address || externalAccountAddress || '';

    const { normalizedAddress, displayAddress, isValid } =
      await this.validateAddress(address);
    return {
      networkId,
      normalizedAddress,
      displayAddress,
      address: displayAddress,
      baseAddress: normalizedAddress,
      isValid,
      allowEmptyAddress: false,
    };
  }

  override async buildEncodedTx(
    params: IBuildEncodedTxParams & { diagnostic?: ISolanaTxDiagnosticContext },
  ): Promise<IEncodedTxSol> {
    const { transfersInfo } = params;

    if (transfersInfo && !isEmpty(transfersInfo)) {
      if (transfersInfo.length === 1) {
        return this._buildEncodedTxFromTransfer({
          transferInfo: transfersInfo[0],
          diagnostic: params.diagnostic,
        });
      }
      return this._buildEncodedTxFromBatchTransfer({
        transfersInfo,
        diagnostic: params.diagnostic,
      });
    }

    throw new OneKeyInternalError();
  }

  async _buildEncodedTxFromTransfer(params: {
    transferInfo: ITransferInfo;
    diagnostic?: ISolanaTxDiagnosticContext;
  }) {
    const { transferInfo } = params;

    return this._buildEncodedTxFromBatchTransfer({
      transfersInfo: [transferInfo],
      diagnostic: params.diagnostic,
    });
  }

  async _buildInstructionsForTransfer(params: {
    transferInfo: ITransferInfo;
    source: PublicKey;
    firstReceiver: string;
    client: ClientSol;
    preFetchedDestinationAtaInfo?: AccountInfo<[string, string]> | null;
    resolvedTokenProgramId?: PublicKey;
  }): Promise<TransactionInstruction[]> {
    const {
      transferInfo,
      source,
      firstReceiver,
      client,
      preFetchedDestinationAtaInfo,
      resolvedTokenProgramId,
    } = params;
    const { amount, to, tokenInfo, nftInfo } = transferInfo;
    const from = transferInfo.from;

    if (!tokenInfo && !nftInfo) {
      throw new OneKeyLocalError(
        'buildEncodedTx ERROR: transferInfo.tokenInfo and transferInfo.nftInfo are both missing',
      );
    }

    const instructions: TransactionInstruction[] = [];
    const isNativeTokenTransfer = !!tokenInfo?.isNative;

    const destination = new PublicKey(to || firstReceiver);
    if (isNativeTokenTransfer) {
      instructions.push(
        SystemProgram.transfer({
          fromPubkey: new PublicKey(from),
          toPubkey: new PublicKey(to),
          lamports: BigInt(
            new BigNumber(amount).shiftedBy(tokenInfo.decimals).toFixed(),
          ),
        }),
      );
    } else {
      // ata - associated token account
      const tokenAddress = tokenInfo?.address ?? nftInfo?.nftAddress ?? '';

      if (nftInfo) {
        // Compressed NFTs (Bubblegum) have no mint / token accounts; detect
        // them first so the SPL path below never builds an unusable tx.
        const compressedNft = await this._resolveCompressedNft({
          assetId: tokenAddress,
        });
        if (compressedNft) {
          instructions.push(
            ...(await this._buildCompressedNFTInstructions({
              asset: compressedNft,
              source,
              destination,
            })),
          );
          return instructions;
        }
        // Metaplex Core assets do have an on-chain account (so the cNFT guard
        // lets them through) but no mint either; route them before any
        // token-program lookup.
        const mplCoreAsset = await this._resolveMplCoreAsset({
          assetId: tokenAddress,
        });
        if (mplCoreAsset) {
          // Collection-level plugins (permanent freeze, external adapters)
          // apply to every asset in the collection.
          const mplCoreCollection =
            mplCoreAsset.updateAuthority.type === 'collection'
              ? await this._resolveMplCoreCollection({
                  address: mplCoreAsset.updateAuthority.address,
                })
              : null;
          instructions.push(
            ...this._buildMplCoreNFTInstructions({
              asset: mplCoreAsset,
              collection: mplCoreCollection,
              assetId: new PublicKey(tokenAddress),
              source,
              destination,
            }),
          );
          return instructions;
        }
      }

      const tokenSendAddress = tokenInfo?.sendAddress;
      const mint = new PublicKey(tokenAddress);
      let destinationAta = destination;

      const tokenProgramId =
        resolvedTokenProgramId ??
        (await this._getTokenProgramId({
          owner: source,
          mint,
        }));

      const sourceAta = tokenSendAddress
        ? new PublicKey(tokenSendAddress)
        : await this._getAssociatedTokenAddress({
            mint,
            owner: source,
            programId: tokenProgramId,
          });

      // system account, get token receiver address
      destinationAta = await this._getAssociatedTokenAddress({
        mint,
        owner: destination,
        programId: tokenProgramId,
      });

      const destinationAtaInfo =
        preFetchedDestinationAtaInfo !== undefined
          ? preFetchedDestinationAtaInfo
          : await client.getAccountInfo({
              address: destinationAta.toString(),
            });

      if (nftInfo) {
        const { isProgrammableNFT, metadata } =
          await this._checkIsProgrammableNFT(mint);
        if (isProgrammableNFT) {
          instructions.push(
            ...(await this._buildProgrammableNFTInstructions({
              mint,
              source,
              sourceAta,
              destination,
              destinationAta,
              amount,
              metadata: metadata as Metadata,
            })),
          );
        } else {
          const ocpMintState = await this._checkIsOpenCreatorProtocol(mint);
          if (ocpMintState) {
            instructions.push(
              ...this._buildOpenCreatorProtocolInstructions({
                mint,
                source,
                sourceAta,
                destination,
                destinationAta,
                destinationAtaInfo,
                mintState: ocpMintState,
                programId: tokenProgramId,
              }),
            );
          } else {
            instructions.push(
              ...this._buildTransferTokenInstructions({
                mint,
                source,
                sourceAta,
                destination,
                destinationAta,
                destinationAtaInfo,
                tokenDecimals: 0,
                amount,
                programId: tokenProgramId,
              }),
            );
          }
        }
      } else if (tokenInfo) {
        instructions.push(
          ...this._buildTransferTokenInstructions({
            mint,
            source,
            sourceAta,
            destination,
            destinationAta,
            destinationAtaInfo,
            tokenDecimals: tokenInfo.decimals,
            amount,
            programId: tokenProgramId,
          }),
        );
      }
    }

    return instructions;
  }

  async _buildEncodedTxFromBatchTransfer(params: {
    transfersInfo: ITransferInfo[];
    diagnostic?: ISolanaTxDiagnosticContext;
  }): Promise<IEncodedTxSol> {
    const { transfersInfo } = params;
    const transferInfo = transfersInfo[0];
    const accountAddress = await this.getAccountAddress();

    const { from, to: firstReceiver } = transferInfo;

    if (!transferInfo.to) {
      throw new OneKeyLocalError(
        'buildEncodedTx ERROR: transferInfo.to is missing',
      );
    }
    const client = await this.getClient();
    const source = new PublicKey(from);
    const instructions: TransactionInstruction[] = [];

    const { recentBlockhash } = await this._getRecentBlockHash(
      params.diagnostic,
    );

    const devSettings =
      await this.backgroundApi.serviceDevSetting.getDevSetting();
    if (
      !(devSettings.enabled && devSettings.settings?.disableSolanaPriorityFee)
    ) {
      const prioritizationFee = await client.getRecentMaxPrioritizationFees([
        accountAddress,
      ]);

      const addPriorityFee = ComputeBudgetProgram.setComputeUnitPrice({
        microLamports: prioritizationFee,
      });

      instructions.push(addPriorityFee);
    }

    for (let i = 0; i < transfersInfo.length; i += 1) {
      const transferInstructions = await this._buildInstructionsForTransfer({
        transferInfo: transfersInfo[i],
        source,
        firstReceiver,
        client,
      });
      instructions.push(...transferInstructions);
    }

    const messageV0 = new TransactionMessage({
      payerKey: source,
      recentBlockhash,
      instructions,
    }).compileToV0Message([]);
    const versionedTx = new VersionedTransaction(messageV0);
    return bs58.encode(Buffer.from(versionedTx.serialize()));
  }

  override async buildBulkSendEncodedTxs(params: {
    transfersInfo: ITransferInfo[];
  }): Promise<{
    encodedTxs: IEncodedTxSol[];
    transfersInfoChunks: ITransferInfo[][];
    ataCount?: number;
  }> {
    const { transfersInfo } = params;
    if (!transfersInfo.length) {
      throw new OneKeyLocalError(
        'buildBulkSendEncodedTxs ERROR: transfersInfo is empty',
      );
    }
    const transferInfo = transfersInfo[0];
    const accountAddress = await this.getAccountAddress();

    if (!transferInfo.to) {
      throw new OneKeyLocalError(
        'buildBulkSendEncodedTxs ERROR: transferInfo.to is missing',
      );
    }

    const client = await this.getClient();
    const source = new PublicKey(transferInfo.from);
    const firstReceiver = transferInfo.to;
    const { recentBlockhash } = await this._getRecentBlockHash();

    // Build priority fee instruction
    let priorityFeeInstruction: TransactionInstruction | undefined;
    const devSettings =
      await this.backgroundApi.serviceDevSetting.getDevSetting();
    if (
      !(devSettings.enabled && devSettings.settings?.disableSolanaPriorityFee)
    ) {
      const prioritizationFee = await client.getRecentMaxPrioritizationFees([
        accountAddress,
      ]);
      priorityFeeInstruction = ComputeBudgetProgram.setComputeUnitPrice({
        microLamports: prioritizationFee,
      });
    }

    // Phase 0: Pre-compute destination ATA addresses for token transfers (local, no RPC)
    // Resolve tokenProgramId once since all bulk send transfers share the same token
    let resolvedTokenProgramId: PublicKey | undefined;
    const ataPreComputeMap = new Map<number, { ataAddress: string }>();
    for (let i = 0; i < transfersInfo.length; i += 1) {
      const ti = transfersInfo[i];
      const isNativeTokenTransfer = !!ti.tokenInfo?.isNative;
      if (!isNativeTokenTransfer && (ti.tokenInfo || ti.nftInfo)) {
        const tokenAddress =
          ti.tokenInfo?.address ?? ti.nftInfo?.nftAddress ?? '';
        const mint = new PublicKey(tokenAddress);
        const destination = new PublicKey(ti.to || firstReceiver);
        if (!resolvedTokenProgramId) {
          resolvedTokenProgramId = await this._getTokenProgramId({
            owner: source,
            mint,
          });
        }
        const destinationAta = await this._getAssociatedTokenAddress({
          mint,
          owner: destination,
          programId: resolvedTokenProgramId,
        });
        ataPreComputeMap.set(i, {
          ataAddress: destinationAta.toString(),
        });
      }
    }

    // Phase 0.5: Batch fetch all ATA account infos (single RPC per 100 addresses)
    const ataAddresses = Array.from(ataPreComputeMap.values()).map(
      (v) => v.ataAddress,
    );
    const ataInfoLookup = new Map<
      string,
      AccountInfo<[string, string]> | null
    >();
    if (ataAddresses.length > 0) {
      const BATCH_SIZE = 100;
      const allAtaInfos: (AccountInfo<[string, string]> | null)[] = [];
      for (let i = 0; i < ataAddresses.length; i += BATCH_SIZE) {
        const chunk = ataAddresses.slice(i, i + BATCH_SIZE);
        const infos = await client.getMultipleAccountsInfo({
          addresses: chunk,
        });
        allAtaInfos.push(...infos);
      }
      for (let i = 0; i < ataAddresses.length; i += 1) {
        ataInfoLookup.set(ataAddresses[i], allAtaInfos[i]);
      }
    }

    // Phase 1: Build all instruction sets using pre-fetched ATA info
    const allInstructionSets: TransactionInstruction[][] = [];
    for (let i = 0; i < transfersInfo.length; i += 1) {
      const preComputed = ataPreComputeMap.get(i);
      const preFetchedDestinationAtaInfo = preComputed
        ? ataInfoLookup.get(preComputed.ataAddress)
        : undefined;
      const transferInstructions = await this._buildInstructionsForTransfer({
        transferInfo: transfersInfo[i],
        source,
        firstReceiver,
        client,
        preFetchedDestinationAtaInfo,
        resolvedTokenProgramId,
      });
      allInstructionSets.push(transferInstructions);
    }

    // Count ATA creation instructions (for rent fee display)
    let ataCount = 0;
    const ataProgramId = ASSOCIATED_TOKEN_PROGRAM_ID.toString();
    for (const instructionSet of allInstructionSets) {
      for (const ix of instructionSet) {
        if (ix.programId.toString() === ataProgramId) {
          ataCount += 1;
        }
      }
    }

    // Phase 2: Split into size-safe chunks via trial serialization
    const chunks: {
      instructions: TransactionInstruction[];
      transferIndices: number[];
    }[] = [];
    let currentChunkInstructions: TransactionInstruction[] =
      priorityFeeInstruction ? [priorityFeeInstruction] : [];
    let currentChunkIndices: number[] = [];

    const trySerialize = (instructions: TransactionInstruction[]): boolean => {
      try {
        const messageV0 = new TransactionMessage({
          payerKey: source,
          recentBlockhash,
          instructions,
        }).compileToV0Message([]);
        const versionedTx = new VersionedTransaction(messageV0);
        const serialized = versionedTx.serialize();
        return serialized.length <= PACKET_DATA_SIZE;
      } catch {
        return false;
      }
    };

    for (let i = 0; i < allInstructionSets.length; i += 1) {
      const transferIxs = allInstructionSets[i];
      const tentativeInstructions = [
        ...currentChunkInstructions,
        ...transferIxs,
      ];

      if (trySerialize(tentativeInstructions)) {
        // Fits in current chunk
        currentChunkInstructions = tentativeInstructions;
        currentChunkIndices.push(i);
      } else if (currentChunkIndices.length === 0) {
        // Single transfer too large for one tx
        throw new OneKeyLocalError(
          `Transfer at index ${i} exceeds Solana transaction size limit`,
        );
      } else {
        // Finalize current chunk and start a new one
        chunks.push({
          instructions: currentChunkInstructions,
          transferIndices: currentChunkIndices,
        });
        currentChunkInstructions = priorityFeeInstruction
          ? [priorityFeeInstruction, ...transferIxs]
          : [...transferIxs];
        currentChunkIndices = [i];

        // Verify the new chunk with just this transfer fits
        if (!trySerialize(currentChunkInstructions)) {
          throw new OneKeyLocalError(
            `Transfer at index ${i} exceeds Solana transaction size limit`,
          );
        }
      }
    }

    // Don't forget the last chunk
    if (currentChunkIndices.length > 0) {
      chunks.push({
        instructions: currentChunkInstructions,
        transferIndices: currentChunkIndices,
      });
    }

    // Phase 3: Build encoded txs
    const encodedTxs: IEncodedTxSol[] = [];
    const transfersInfoChunks: ITransferInfo[][] = [];

    for (const chunk of chunks) {
      const messageV0 = new TransactionMessage({
        payerKey: source,
        recentBlockhash,
        instructions: chunk.instructions,
      }).compileToV0Message([]);
      const versionedTx = new VersionedTransaction(messageV0);
      encodedTxs.push(bs58.encode(Buffer.from(versionedTx.serialize())));
      transfersInfoChunks.push(
        chunk.transferIndices.map((idx) => transfersInfo[idx]),
      );
    }

    return { encodedTxs, transfersInfoChunks, ataCount };
  }

  override async refreshUnsignedTxBeforeBatchSign(
    unsignedTx: IUnsignedTxPro,
  ): Promise<IUnsignedTxPro> {
    const encodedTx = unsignedTx.encodedTx as IEncodedTxSol;
    const nativeTx = parseToNativeTx(encodedTx) as INativeTxSol;
    const fetched = await this._getRecentBlockHash();
    const { recentBlockhash } = fetched;

    if (nativeTx instanceof Transaction) {
      nativeTx.recentBlockhash = recentBlockhash;
    } else if (nativeTx instanceof VersionedTransaction) {
      nativeTx.message.recentBlockhash = recentBlockhash;
    }

    let newEncodedTx: IEncodedTxSol;
    if (nativeTx instanceof VersionedTransaction) {
      newEncodedTx = bs58.encode(Buffer.from(nativeTx.serialize()));
    } else {
      newEncodedTx = bs58.encode(
        nativeTx.serialize({ requireAllSignatures: false }),
      );
    }

    const solanaTxDiagnostic = withSolTxDiagnosticBlockhash(
      unsignedTx.solanaTxDiagnostic,
      newEncodedTx,
      fetched,
    );
    logSolanaTxDiagnostic(solanaTxDiagnostic, {
      stage: 'refresh',
      status: 'succeeded',
    });
    return { ...unsignedTx, encodedTx: newEncodedTx, solanaTxDiagnostic };
  }

  override async refreshUnsignedTxBeforeSign(
    unsignedTx: IUnsignedTxPro,
  ): Promise<IUnsignedTxPro> {
    const nativeTx = parseToNativeTx(unsignedTx.encodedTx as IEncodedTxSol);
    const diagnostic = unsignedTx.solanaTxDiagnostic;
    const details = inspectSolTxDiagnostic(unsignedTx.encodedTx);
    if (!nativeTx || !canRefreshSolTxBlockhash(nativeTx)) {
      logSolanaTxDiagnostic(diagnostic, {
        ...details,
        stage: 'refresh',
        status: 'skipped',
      });
      return unsignedTx;
    }
    const refreshStartedAt = Date.now();
    logSolanaTxDiagnostic(diagnostic, {
      ...details,
      stage: 'refresh',
      status: 'started',
    });
    let fetched: Awaited<ReturnType<Vault['_getRecentBlockHash']>>;
    let recentBlockhash: string;
    let lastValidBlockHeight: number;
    let fetchedAt: number;
    try {
      fetched = await this._getRecentBlockHash(diagnostic);
      fetchedAt = Date.now();
      ({ recentBlockhash, lastValidBlockHeight } = fetched);
    } catch (error) {
      // Signing with the original blockhash is still the best effort when
      // the RPC is unreachable; the broadcast reports the real outcome.
      logSolanaTxDiagnostic(diagnostic, {
        stage: 'refresh',
        status: 'failed',
        reason: 'fetchFailed',
        durationMs: Date.now() - refreshStartedAt,
        ...getSolanaDiagnosticError(error),
      });
      return unsignedTx;
    }

    const encodedTx = replaceSolTxRecentBlockhash({
      nativeTx,
      recentBlockhash,
      lastValidBlockHeight,
    });
    const solanaTxDiagnostic = withSolTxDiagnosticBlockhash(
      diagnostic,
      encodedTx,
      fetched,
    );
    logSolanaTxDiagnostic(solanaTxDiagnostic, {
      ...details,
      stage: 'refresh',
      status: 'succeeded',
      durationMs: Date.now() - refreshStartedAt,
    });
    return {
      ...unsignedTx,
      encodedTx,
      solanaTxDiagnostic,
      signValidUntil: fetchedAt + SOL_SIGN_VALID_MS,
    };
  }

  override async checkSignedTxBroadcastStatus({
    signedTx,
    attemptedAt,
  }: {
    signedTx: ISignedTxPro;
    attemptedAt: number;
  }): Promise<ESignedTxBroadcastStatus> {
    const { txid } = signedTx;
    if (!txid) {
      return ESignedTxBroadcastStatus.Unknown;
    }
    const nativeTx =
      typeof signedTx.encodedTx === 'string'
        ? parseToNativeTx(signedTx.encodedTx)
        : undefined;
    // A durable-nonce tx never expires, and a re-sign of it is
    // byte-identical anyway, so there is no verdict to wait for.
    if (nativeTx && isDurableNonceSolTx(nativeTx)) {
      return ESignedTxBroadcastStatus.Unknown;
    }
    const blockhash = nativeTx ? getSolTxRecentBlockhash(nativeTx) : undefined;
    const client = await this.getClient();
    const startedAt = Date.now();
    for (;;) {
      // The lookup searches transaction history, so `null` only means the
      // signature has not reached the ledger yet: it may still be in flight
      // on a node ahead of this one, so keep asking until its blockhash is
      // gone.
      const [status] = (await this.getSignatureStatuses([txid])) ?? [];
      if (status) {
        // A tx that executed with an error consumed its signature; a fresh
        // one cannot pay twice.
        return isNil(status.err)
          ? ESignedTxBroadcastStatus.Broadcast
          : ESignedTxBroadcastStatus.NotBroadcast;
      }
      // The node's own view of the blockhash is the verdict; the wall clock
      // only decides when the node cannot answer, because block time, not
      // elapsed time, is what expires a blockhash.
      let isBlockhashStillValid: boolean | undefined;
      if (blockhash) {
        try {
          isBlockhashStillValid = await client.isBlockhashValid(blockhash);
        } catch (error) {
          console.error(
            'SOL checkSignedTxBroadcastStatus: isBlockhashValid failed',
            error,
          );
        }
      }
      if (isBlockhashStillValid === false) {
        return ESignedTxBroadcastStatus.NotBroadcast;
      }
      if (
        isBlockhashStillValid === undefined &&
        Date.now() - attemptedAt >= SOL_SIGNED_TX_MAX_VALIDITY_MS
      ) {
        return ESignedTxBroadcastStatus.NotBroadcast;
      }
      if (Date.now() - startedAt >= SOL_BROADCAST_STATUS_MAX_WAIT_MS) {
        throw new OneKeyLocalError(
          'Solana broadcast status is still unknown; try again later',
        );
      }
      await timerUtils.wait(SOL_BROADCAST_STATUS_POLL_INTERVAL_MS);
    }
  }

  override async isSignedTxRejectedByBroadcast(
    error: unknown,
  ): Promise<boolean> {
    // Preflight refused the payload, so no node ever held it.
    return isSolBlockhashNotFoundError(error);
  }

  override async getDroppedPendingTxs({
    pendingTxs,
  }: {
    pendingTxs: IAccountHistoryTx[];
  }): Promise<IAccountHistoryTx[]> {
    const now = Date.now();
    const candidates = pendingTxs.filter((tx) => {
      const { txid, createdAt, encodedTx } = tx.decodedTx;
      return (
        Boolean(txid) &&
        !isNil(createdAt) &&
        now - createdAt >= SOL_PENDING_TX_DROPPED_TIMEOUT_MS &&
        hasSolBlockhashExpiry(encodedTx)
      );
    });
    if (!candidates.length) {
      return [];
    }

    try {
      const statuses = await this.getSignatureStatuses(
        candidates.map((tx) => tx.decodedTx.txid),
      );
      if (!statuses || statuses.length !== candidates.length) {
        return [];
      }
      // `null` (not `undefined`) is the RPC's explicit "never seen" answer,
      // even with searchTransactionHistory; anything else keeps the tx pending
      // for the regular detail polling to settle.
      return candidates.filter((_, index) => statuses[index] === null);
    } catch (error) {
      console.error('SOL getDroppedPendingTxs: status lookup failed', error);
      return [];
    }
  }

  override async buildHistoryTx(
    params: Parameters<VaultBase['buildHistoryTx']>[0],
  ): Promise<IAccountHistoryTx> {
    const historyTx = await super.buildHistoryTx(params);
    // refreshUnsignedTxBeforeSign may have re-stamped the blockhash after the
    // decoded tx was built from the original payload. Every Solana keyring
    // returns the exact payload it signed as signedTx.encodedTx, so persist
    // that one as the record of what was broadcast.
    const signedEncodedTx = params.signedTx?.encodedTx;
    if (typeof signedEncodedTx === 'string' && signedEncodedTx) {
      historyTx.decodedTx.encodedTx = signedEncodedTx;
    }
    return historyTx;
  }

  async _getRecentBlockHash(diagnostic?: ISolanaTxDiagnosticContext): Promise<
    {
      recentBlockhash: string;
      lastValidBlockHeight: number;
    } & ISolanaBlockhashDiagnostic
  > {
    const fetchStartedAt = Date.now();
    let lastRpcErrorMessage = '';
    let attempts = 0;
    let lastError: unknown;
    logSolanaTxDiagnostic(diagnostic, {
      stage: 'blockhashFetch',
      status: 'started',
    });
    try {
      const client = await this.getClient();

      for (let i = 0; i < 5; i += 1) {
        attempts = i + 1;
        try {
          const resp = await client.getLatestBlockHash();
          if (
            !isNil(resp.recentBlockhash) &&
            !isNil(resp.lastValidBlockHeight)
          ) {
            const result = {
              ...resp,
              blockhashFetchedAt: Date.now(),
              blockhashFetchAttempts: i + 1,
              blockhashFetchDurationMs: Date.now() - fetchStartedAt,
            };
            // The context belongs only to this background request. UI receives
            // a copy later; no cache or shared main/bg heap is assumed.
            let fetchedDiagnostic: ISolanaTxDiagnosticContext | undefined;
            if (diagnostic) {
              try {
                fetchedDiagnostic = {
                  correlationId: diagnostic.correlationId,
                  startedAt: diagnostic.startedAt,
                  recentBlockhash: result.recentBlockhash,
                  lastValidBlockHeight: result.lastValidBlockHeight,
                  contextSlot: result.contextSlot,
                  commitment: result.commitment,
                  blockhashFetchedAt: result.blockhashFetchedAt,
                  blockhashFetchAttempts: result.blockhashFetchAttempts,
                  blockhashFetchDurationMs: result.blockhashFetchDurationMs,
                };
                Object.assign(diagnostic, fetchedDiagnostic);
              } catch {
                // A frozen diagnostic wrapper must not prevent signing.
              }
            }
            logSolanaTxDiagnostic(fetchedDiagnostic, {
              stage: 'blockhashFetch',
              status: 'succeeded',
            });
            return result;
          }
        } catch (e: any) {
          lastError = e;
          const rpcErrorData = e?.data as
            | {
                code: number;
                message: string;
                data: any;
              }
            | undefined;
          if (e && rpcErrorData) {
            lastRpcErrorMessage = rpcErrorData.message;
          }
        }
        await timerUtils.wait(1000);
      }

      throw new OneKeyLocalError(
        `Solana getLatestBlockHash retry times exceeded: ${
          lastRpcErrorMessage || ''
        }`,
      );
    } catch (error) {
      logSolanaTxDiagnostic(diagnostic, {
        stage: 'blockhashFetch',
        status: 'failed',
        attempts,
        durationMs: Date.now() - fetchStartedAt,
        ...getSolanaDiagnosticError(lastError ?? error),
      });
      throw error;
    }
  }

  async _getTokenProgramId({
    mint,
    owner,
  }: {
    mint: PublicKey;
    owner: PublicKey;
    isNFT?: boolean;
  }) {
    const client = await this.getClient();
    const [tokenAccounts, tokenAccounts2022] = await Promise.all([
      client.getTokenAccountsByOwner({
        address: owner.toString(),
      }),
      client.getTokenAccountsByOwner({
        address: owner.toString(),
        programId: TOKEN_2022_PROGRAM_ID,
      }),
    ]);

    const result = [
      ...(tokenAccounts ?? []),
      ...(tokenAccounts2022 ?? []),
    ]?.find((item) => item.account.data.parsed.info.mint === mint.toString());

    if (result) {
      return result.account.data.program === 'spl-token'
        ? TOKEN_PROGRAM_ID
        : TOKEN_2022_PROGRAM_ID;
    }

    return TOKEN_PROGRAM_ID;
  }

  // Returns the DAS asset when it is a compressed NFT, null when the asset
  // should take the regular SPL/pNFT path. When DAS is unavailable (backend
  // without DAS upstream → "Method not found", or the asset is not indexed)
  // the mint account decides: no account on chain means it can only be a
  // cNFT, which we cannot transfer without DAS.
  async _resolveCompressedNft({
    assetId,
  }: {
    assetId: string;
  }): Promise<IDasAsset | null> {
    const client = await this.getClient();
    let asset: IDasAsset | undefined;
    try {
      asset = await client.getAsset(assetId);
    } catch {
      const mintAccountInfo = await client.getAccountInfo({
        address: assetId,
        encoding: EParamsEncodings.BASE64,
      });
      if (!mintAccountInfo) {
        throw new OneKeyLocalError(
          'Compressed NFT transfer is not supported yet',
        );
      }
      return null;
    }
    if (!asset?.compression?.compressed) {
      return null;
    }
    // The DAS response is untrusted input for the tx builder; make sure it
    // describes the asset the user picked before any of it is used.
    if (asset.id !== assetId) {
      throw new OneKeyLocalError(
        'Compressed NFT data does not match the requested asset',
      );
    }
    return asset;
  }

  async _buildCompressedNFTInstructions({
    asset,
    source,
    destination,
  }: {
    asset: IDasAsset;
    source: PublicKey;
    destination: PublicKey;
  }): Promise<TransactionInstruction[]> {
    const { compression, ownership } = asset;
    if (!compression || !ownership) {
      throw new OneKeyLocalError('Compressed NFT data is incomplete');
    }
    if (asset.burnt) {
      throw new OneKeyLocalError('Compressed NFT has been burnt');
    }
    if (ownership.owner !== source.toString()) {
      throw new OneKeyLocalError('Compressed NFT is not owned by the sender');
    }

    // The chain only verifies that the leaf and proof are consistent with
    // each other, not which asset the wallet meant to move. Tie the tree and
    // leaf back to the asset id (a PDA of both) and require the proof to be
    // for that same tree, so a mismatched DAS response cannot yield a valid
    // transfer of a different cNFT.
    const merkleTree = new PublicKey(compression.tree);
    const derivedAssetId = getBubblegumAssetId({
      merkleTree,
      nonce: compression.leaf_id,
    });
    if (derivedAssetId.toBase58() !== asset.id) {
      throw new OneKeyLocalError(
        'Compressed NFT data does not match the requested asset',
      );
    }

    const client = await this.getClient();
    const assetProof = await client.getAssetProof(asset.id);
    if (assetProof.tree_id !== compression.tree) {
      throw new OneKeyLocalError(
        'Compressed NFT proof does not match the asset merkle tree',
      );
    }
    const treeAccountInfo = await client.getAccountInfo({
      address: compression.tree,
      encoding: EParamsEncodings.BASE64,
    });
    if (!treeAccountInfo) {
      throw new OneKeyLocalError(
        'Compressed NFT merkle tree account not found',
      );
    }
    // Bubblegum V2 trees share the V1 header layout but are owned by
    // mpl-account-compression and need `transfer_v2` with different helper
    // programs; fail fast instead of signing a tx that preflight rejects.
    if (
      treeAccountInfo.owner.toString() !==
      SPL_ACCOUNT_COMPRESSION_PROGRAM_ID.toBase58()
    ) {
      throw new OneKeyLocalError(
        'Bubblegum V2 compressed NFT transfer is not supported yet',
      );
    }
    const { canopyDepth } = parseConcurrentMerkleTreeAccount(
      Buffer.from(treeAccountInfo.data[0], 'base64'),
    );
    const proof = truncateProofForCanopy({
      proof: assetProof.proof,
      canopyDepth,
    });

    const instruction = buildBubblegumTransferInstruction({
      merkleTree,
      leafOwner: source,
      leafDelegate: ownership.delegate
        ? new PublicKey(ownership.delegate)
        : source,
      newLeafOwner: destination,
      root: assetProof.root,
      dataHash: compression.data_hash,
      creatorHash: compression.creator_hash,
      nonce: compression.leaf_id,
      index: compression.leaf_id,
      proof,
    });

    // Deep trees with a shallow canopy need more proof accounts than a single
    // transaction can carry; fail here instead of at broadcast. The trial
    // message uses a placeholder blockhash and leaves headroom for the
    // priority-fee instruction that is prepended by the caller.
    const trialMessage = new TransactionMessage({
      payerKey: source,
      recentBlockhash: PublicKey.default.toString(),
      instructions: [
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1 }),
        instruction,
      ],
    }).compileToV0Message([]);
    let trialSize = Number.POSITIVE_INFINITY;
    try {
      trialSize = new VersionedTransaction(trialMessage).serialize().length;
    } catch {
      // web3.js encodes into a PACKET_DATA_SIZE buffer and throws
      // "encoding overruns Uint8Array" once the message exceeds it.
    }
    if (trialSize > PACKET_DATA_SIZE) {
      throw new OneKeyLocalError(
        'Compressed NFT proof is too large to fit in a single transaction',
      );
    }

    return [instruction];
  }

  // Returns the parsed Core asset when `assetId` is an account owned by the
  // Metaplex Core program; null for anything else (SPL mint, missing account).
  async _resolveMplCoreAsset({
    assetId,
  }: {
    assetId: string;
  }): Promise<IMplCoreAssetInfo | null> {
    const client = await this.getClient();
    const accountInfo = await client.getAccountInfo({
      address: assetId,
      encoding: EParamsEncodings.BASE64,
    });
    if (
      !accountInfo ||
      accountInfo.owner.toString() !== MPL_CORE_PROGRAM_ID.toBase58()
    ) {
      return null;
    }
    return parseMplCoreAssetAccount(Buffer.from(accountInfo.data[0], 'base64'));
  }

  // Returns the parsed collection when `address` is a CollectionV1 account
  // owned by the Core program; null when it is missing, in which case the
  // program reports the problem itself.
  async _resolveMplCoreCollection({
    address,
  }: {
    address: string;
  }): Promise<IMplCoreCollectionInfo | null> {
    const client = await this.getClient();
    const accountInfo = await client.getAccountInfo({
      address,
      encoding: EParamsEncodings.BASE64,
    });
    if (
      !accountInfo ||
      accountInfo.owner.toString() !== MPL_CORE_PROGRAM_ID.toBase58()
    ) {
      return null;
    }
    return parseMplCoreCollectionAccount(
      Buffer.from(accountInfo.data[0], 'base64'),
    );
  }

  _buildMplCoreNFTInstructions({
    asset,
    collection,
    assetId,
    source,
    destination,
  }: {
    asset: IMplCoreAssetInfo;
    // The asset's collection when its update authority is one; collection
    // plugins apply to the asset as well.
    collection: IMplCoreCollectionInfo | null;
    assetId: PublicKey;
    source: PublicKey;
    destination: PublicKey;
  }): TransactionInstruction[] {
    if (asset.owner !== source.toString()) {
      throw new OneKeyLocalError(
        'Metaplex Core NFT is not owned by the sender',
      );
    }
    // Marketplace listings and staking freeze the asset inside the wallet;
    // the program rejects the transfer, so fail before anything is signed.
    if (isMplCoreAssetFrozen({ asset, collection })) {
      throw new OneKeyLocalError(
        'Metaplex Core NFT is frozen and cannot be transferred',
      );
    }
    // Oracle / LifecycleHook adapters need extra accounts appended to
    // TransferV1 that this wallet does not derive; without them the program
    // rejects the transfer, so refuse up front instead of at simulation.
    if (
      asset.hasExternalTransferPlugin ||
      collection?.hasExternalTransferPlugin
    ) {
      throw new OneKeyLocalError(
        'Metaplex Core NFT with an Oracle or lifecycle hook plugin is not supported yet',
      );
    }
    return [
      buildMplCoreTransferInstruction({
        asset: assetId,
        collection:
          asset.updateAuthority.type === 'collection'
            ? new PublicKey(asset.updateAuthority.address)
            : null,
        payer: source,
        newOwner: destination,
      }),
    ];
  }

  async _getAssociatedTokenAddress({
    mint,
    owner,
    programId,
  }: {
    mint: PublicKey;
    owner: PublicKey;
    programId?: PublicKey;
  }) {
    return Promise.resolve(
      getAssociatedTokenAddressSync(mint, owner, true, programId),
    );
  }

  async _checkIsProgrammableNFT(mint: PublicKey) {
    try {
      const client = await this.getClient();
      const metaAddress = metadataAddress(mint);
      const mintAccountInfo = await client.getAccountInfo({
        address: metaAddress.toString(),
      });

      if (mintAccountInfo) {
        const metadata = Metadata.fromAccountInfo({
          ...mintAccountInfo,
          data: Buffer.from(mintAccountInfo.data[0], 'base64'),
        })[0];

        return {
          metadata,
          isProgrammableNFT:
            metadata.tokenStandard === TokenStandard.ProgrammableNonFungible ||
            metadata.tokenStandard ===
              TokenStandard.ProgrammableNonFungibleEdition,
        };
      }
      return {
        isProgrammableNFT: false,
      };
    } catch (_error) {
      return {
        isProgrammableNFT: false,
      };
    }
  }

  async _buildProgrammableNFTInstructions({
    mint,
    source,
    sourceAta,
    destination,
    destinationAta,
    amount,
    metadata,
  }: {
    mint: PublicKey;
    source: PublicKey;
    sourceAta: PublicKey;
    destination: PublicKey;
    destinationAta: PublicKey;
    amount: string;
    metadata: Metadata;
  }) {
    const client = await this.getClient();
    const instructions: TransactionInstruction[] = [];
    const ownerTokenRecord = tokenRecordAddress(mint, sourceAta);
    const ownerTokenRecordInfo = await client.getAccountInfo({
      address: ownerTokenRecord.toString(),
    });

    if (ownerTokenRecordInfo) {
      // need to check whether the token is lock or listed
      const tokenRecord = TokenRecord.fromAccountInfo({
        ...ownerTokenRecordInfo,
        data: Buffer.from(ownerTokenRecordInfo.data[0], 'base64'),
      })[0];

      if (tokenRecord.state === TokenState.Locked) {
        throw new OneKeyLocalError('token account is locked');
      } else if (tokenRecord.state === TokenState.Listed) {
        throw new OneKeyLocalError('token is listed');
      }

      let authorizationRules: PublicKey | undefined;

      if (metadata.programmableConfig) {
        authorizationRules = metadata.programmableConfig.ruleSet ?? undefined;
      }

      const transferAccounts: TransferInstructionAccounts = {
        authority: source,
        tokenOwner: source,
        token: sourceAta,
        metadata: metadataAddress(mint),
        mint,
        edition: masterEditionAddress(mint),
        destinationOwner: destination,
        destination: destinationAta,
        payer: source,
        systemProgram: SystemProgram.programId,
        splTokenProgram: TOKEN_PROGRAM_ID,
        splAtaProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        sysvarInstructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        authorizationRules,
        authorizationRulesProgram: TOKEN_AUTH_RULES_ID,
        ownerTokenRecord,
        destinationTokenRecord: tokenRecordAddress(mint, destinationAta),
      };

      const transferArgs: TransferInstructionArgs = {
        transferArgs: {
          __kind: 'V1',
          amount: Number(amount),
          authorizationData: null,
        },
      };

      instructions.push(
        createTokenMetadataTransferInstruction(transferAccounts, transferArgs),
      );
    }

    return instructions;
  }

  async _checkIsOpenCreatorProtocol(mint: PublicKey) {
    const client = await this.getClient();
    const mintStatePk = findMintStatePk(mint);
    const mintAccountInfo = await client.getAccountInfo({
      address: mintStatePk.toString(),
    });

    return mintAccountInfo !== null
      ? MintState.fromAccountInfo({
          ...mintAccountInfo,
          data: Buffer.from(mintAccountInfo.data[0], 'base64'),
        })[0]
      : null;
  }

  _buildOpenCreatorProtocolInstructions({
    mint,
    source,
    sourceAta,
    destination,
    destinationAta,
    destinationAtaInfo,
    mintState,
    programId,
  }: {
    mint: PublicKey;
    source: PublicKey;
    sourceAta: PublicKey;
    destination: PublicKey;
    destinationAta: PublicKey;
    destinationAtaInfo: AccountInfo<[string, string]> | null;
    mintState: MintState;
    programId?: PublicKey;
  }) {
    const inscriptions: TransactionInstruction[] = [];

    inscriptions.push(computeBudgetIx);

    if (!destinationAtaInfo) {
      inscriptions.push(
        ocpCreateInitAccountInstruction({
          policy: mintState.policy,
          freezeAuthority: findFreezeAuthorityPk(mintState.policy),
          mint,
          metadata: metadataAddress(mint),
          mintState: findMintStatePk(mint),
          from: destination,
          fromAccount: destinationAta,
          cmtProgram: CMT_PROGRAM,
          instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
          payer: source,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          tokenProgram: programId,
        }),
      );
    }

    inscriptions.push(
      ocpCreateTransferInstruction({
        policy: mintState.policy,
        freezeAuthority: findFreezeAuthorityPk(mintState.policy),
        mint,
        metadata: metadataAddress(mint),
        mintState: findMintStatePk(mint),
        from: source,
        fromAccount: sourceAta,
        cmtProgram: CMT_PROGRAM,
        instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        to: destination,
        toAccount: destinationAta,
        tokenProgram: programId,
      }),
    );

    return inscriptions;
  }

  _buildTransferTokenInstructions({
    mint,
    source,
    sourceAta,
    destination,
    destinationAta,
    destinationAtaInfo,
    tokenDecimals,
    amount,
    programId,
  }: {
    mint: PublicKey;
    source: PublicKey;
    sourceAta: PublicKey;
    destination: PublicKey;
    destinationAta: PublicKey;
    destinationAtaInfo: AccountInfo<[string, string]> | null;
    tokenDecimals: number;
    amount: string;
    programId?: PublicKey;
  }): TransactionInstruction[] {
    const instructions: TransactionInstruction[] = [];
    if (destinationAtaInfo === null) {
      instructions.push(
        createAssociatedTokenAccountInstruction(
          source,
          destinationAta,
          destination,
          mint,
          programId,
        ),
      );
    }

    instructions.push(
      createTransferCheckedInstruction(
        sourceAta,
        mint,
        destinationAta,
        source,
        BigInt(new BigNumber(amount).shiftedBy(tokenDecimals).toFixed()),
        tokenDecimals,
        [],
        programId,
      ),
    );

    return instructions;
  }

  override async buildDecodedTx(
    params: IBuildDecodedTxParams,
  ): Promise<IDecodedTx> {
    const { unsignedTx, transferPayload } = params;
    const encodedTx = unsignedTx.encodedTx as IEncodedTxSol;
    const nativeTx = parseToNativeTx(encodedTx) as INativeTxSol;

    let actions: IDecodedTxAction[] = [];

    const client = await this.getClient();
    const { instructions } = await parseNativeTxDetail({
      nativeTx,
      client,
    });

    if (unsignedTx.swapInfo) {
      actions = [
        await this.buildInternalSwapAction({
          swapInfo: unsignedTx.swapInfo,
        }),
      ];
    } else if (unsignedTx.stakingInfo) {
      const accountAddress = await this.getAccountAddress();
      actions = [
        await this.buildInternalStakingAction({
          stakingInfo: unsignedTx.stakingInfo,
          accountAddress,
        }),
      ];
    } else {
      actions = await this._decodeNativeTxActions({
        instructions,
        isNFT: transferPayload?.isNFT,
        amountToSend: transferPayload?.amountToSend,
        sendTokenInfo: transferPayload?.tokenInfo,
      });
    }

    let extraInfo: IDecodedTxExtraSol | null = null;
    const hasCreateTokenAccountInstruction = instructions.some(
      (instruction) =>
        instruction.programId.toString() ===
        ASSOCIATED_TOKEN_PROGRAM_ID.toString(),
    );
    if (
      !unsignedTx.stakingInfo &&
      (!unsignedTx.swapInfo || transferPayload?.isPrivateSend === true) &&
      hasCreateTokenAccountInstruction &&
      actions[0].assetTransfer
    ) {
      // Read from the chain when the tx was built: the rent depends on the
      // current rate and on the token account size (Token-2022 accounts are
      // larger). The constant only covers a failed lookup.
      const rent =
        unsignedTx.solanaCreateTokenAccountRent ?? CREATE_TOKEN_ACCOUNT_RENT;
      if (new BigNumber(rent).gt(0)) {
        const network = await this.getNetwork();
        extraInfo = {
          createTokenAccountFee: {
            amount: rent,
            amountValue: chainValueUtils.convertAmountToChainValue({
              value: rent,
              network,
            }),
            symbol: network.symbol,
          },
        };
      }
    }

    const isVersionedTransaction = nativeTx instanceof VersionedTransaction;

    let signature = isVersionedTransaction
      ? nativeTx.signatures[0]
      : nativeTx.signature;

    if (signature?.every((value) => value === 0)) {
      signature = null;
    }

    const accountAddress = await this.getAccountAddress();
    const decodedTx: IDecodedTx = {
      txid: signature ? bs58.encode(signature) : '',
      owner: accountAddress,
      signer: isVersionedTransaction
        ? nativeTx.message.staticAccountKeys[0]?.toString() || accountAddress
        : nativeTx.feePayer?.toString() || accountAddress,
      nonce: 0,
      actions,
      status: EDecodedTxStatus.Pending,
      networkId: this.networkId,
      accountId: this.accountId,

      extraInfo,
      encodedTx,
      handsOverAccount: instructions.some(isAccountHandoverInstruction),
    };

    return decodedTx;
  }

  _getAssociatedAccountInfo = memoizee(
    async (ataAddress: string): Promise<IAssociatedTokenInfo> => {
      const client = await this.getClient();
      const ataInfo =
        (await client.getAccountInfo({ address: ataAddress })) ?? {};
      const { mint, owner } = (ataInfo as IParsedAccountInfo).data.parsed.info;
      return { mint, owner };
    },
    {
      promise: true,
      primitive: true,
      max: 50,
      maxAge: timerUtils.getTimeDurationMs({ minute: 3 }),
    },
  );

  async _extractATADetailsFromInstructions(
    instructions: TransactionInstruction[],
  ): Promise<IATADetails[]> {
    const ataDetails: IATADetails[] = [];

    // Track ATAs created in this transaction for quick lookup
    const createdAta: Record<string, IATADetails> = {};

    for (const instruction of instructions) {
      // Check if this is a createAssociatedTokenAccountInstruction
      if (
        instruction.programId.toString() ===
          ASSOCIATED_TOKEN_PROGRAM_ID.toString() &&
        instruction.keys.length >= 6 &&
        instruction.keys[4].pubkey.toString() ===
          SystemProgram.programId.toString() &&
        (instruction.keys[5].pubkey.toString() ===
          TOKEN_PROGRAM_ID.toString() ||
          instruction.keys[5].pubkey.toString() ===
            TOKEN_2022_PROGRAM_ID.toString())
      ) {
        // createAssociatedTokenAccountInstruction keys order:
        // [0] payer, [1] associatedToken, [2] owner, [3] mint, [4] systemProgram, [5] tokenProgram
        const [, associatedToken, owner, mint, , tokenProgram] =
          instruction.keys;
        if (associatedToken && owner && mint && tokenProgram) {
          const ataDetail: IATADetails = {
            owner: owner.pubkey.toString(),
            programId: tokenProgram.pubkey.toString(),
            mintAddress: mint.pubkey.toString(),
            associatedTokenAddress: associatedToken.pubkey.toString(),
          };
          createdAta[associatedToken.pubkey.toString()] = ataDetail;
          ataDetails.push(ataDetail);
        }
      }
    }

    // Also extract from TransferChecked and Transfer instructions
    for (const instruction of instructions) {
      if (
        instruction.programId.toString() === TOKEN_PROGRAM_ID.toString() ||
        instruction.programId.toString() === TOKEN_2022_PROGRAM_ID.toString()
      ) {
        try {
          const programId =
            instruction.programId.toString() === TOKEN_PROGRAM_ID.toString()
              ? TOKEN_PROGRAM_ID
              : TOKEN_2022_PROGRAM_ID;

          const {
            data: { instruction: instructionType },
          } = decodeInstruction(instruction, programId);

          let mintAddress: string | undefined;
          let destinationAta: string | undefined;

          if (instructionType === TokenInstruction.TransferChecked) {
            // TransferChecked keys: [0] source, [1] mint, [2] destination, [3] owner
            const {
              keys: { mint, destination },
            } = decodeTransferCheckedInstruction(instruction, programId);
            mintAddress = mint.pubkey.toString();
            destinationAta = destination.pubkey.toString();
          } else if (instructionType === TokenInstruction.Transfer) {
            // Transfer keys: [0] source, [1] destination, [2] owner
            const {
              keys: { destination },
            } = decodeTransferInstruction(instruction, programId);
            destinationAta = destination.pubkey.toString();
          }

          // Skip if already added from ATA creation instruction
          if (destinationAta && !createdAta[destinationAta]) {
            try {
              // Get the ATA account info to find the owner and mint
              const ataAccountInfo =
                await this._getAssociatedAccountInfo(destinationAta);
              const { mint, owner } = ataAccountInfo;

              ataDetails.push({
                owner,
                programId: programId.toString(),
                mintAddress: mintAddress || mint,
                associatedTokenAddress: destinationAta,
              });
            } catch {
              // If we can't get ATA info, skip this transfer
            }
          }
        } catch {
          // Instruction decode failed, skip
        }
      }
    }

    return ataDetails;
  }

  async _decodeNativeTxActions({
    instructions,
    isNFT,
    amountToSend,
    sendTokenInfo,
  }: {
    instructions: TransactionInstruction[];
    isNFT: boolean | undefined;
    amountToSend: string | undefined;
    // The send-page token snapshot (transferPayload.tokenInfo), used to
    // source the balanceMultiplier for scaled-UI tokens per the
    // tokenRebaseUtils same-snapshot contract.
    sendTokenInfo: IToken | undefined;
  }) {
    let actions: Array<IDecodedTxAction> = [];

    const createdAta: Record<string, IAssociatedTokenInfo> = {};

    let hasCustomProgram = false;

    for (const instruction of instructions) {
      if (isCustomProgram(instruction.programId.toString())) {
        hasCustomProgram = true;
      }

      const bubblegumTransfer = decodeBubblegumTransferInstruction(instruction);
      if (bubblegumTransfer) {
        actions.push(
          await this._buildCompressedNFTTransferAction({
            transfer: bubblegumTransfer,
            amountToSend,
          }),
        );
        // eslint-disable-next-line no-continue
        continue;
      }
      if (instruction.programId.equals(BUBBLEGUM_PROGRAM_ID)) {
        // Only `transfer` is decoded locally. Bubblegum is in the known
        // Metaplex set, so any other instruction (burn, delegate, ...) would
        // otherwise be dropped silently; treat it as custom so the tx falls
        // back to the server-parsed UNKNOWN view instead.
        hasCustomProgram = true;
      }

      const mplCoreTransfer = decodeMplCoreTransferInstruction(instruction);
      const mplCoreAction = mplCoreTransfer
        ? await this._buildMplCoreNFTTransferAction({
            transfer: mplCoreTransfer,
            amountToSend,
          })
        : null;
      if (mplCoreAction) {
        actions.push(mplCoreAction);
        // eslint-disable-next-line no-continue
        continue;
      }
      if (instruction.programId.equals(MPL_CORE_PROGRAM_ID)) {
        // Same rule as Bubblegum: only a TransferV1 whose asset owner can be
        // established is decoded locally.
        hasCustomProgram = true;
      }

      // TODO: only support system transfer & token transfer now
      if (
        instruction.programId.toString() === SystemProgram.programId.toString()
      ) {
        try {
          const instructionType =
            SystemInstruction.decodeInstructionType(instruction);
          if (instructionType === 'Transfer') {
            const nativeToken =
              await this.backgroundApi.serviceToken.getNativeToken({
                accountId: this.accountId,
                networkId: this.networkId,
              });
            if (nativeToken) {
              const { fromPubkey, toPubkey, lamports } =
                SystemInstruction.decodeTransfer(instruction);
              const nativeAmount = new BigNumber(lamports.toString());
              const from = fromPubkey.toString();
              const to = toPubkey.toString();
              const transfer: IDecodedTxTransferInfo = {
                from,
                to,
                tokenIdOnNetwork: nativeToken.address,
                icon: nativeToken.logoURI ?? '',
                name: nativeToken.name,
                symbol: nativeToken.symbol,
                amount: new BigNumber(nativeAmount)
                  .shiftedBy(-nativeToken.decimals)
                  .toFixed(),
                isNFT: false,
                isNative: true,
              };

              actions.push(
                await this.buildTxTransferAssetAction({
                  from,
                  to,
                  transfers: [transfer],
                }),
              );
            }
          }
        } catch {
          // pass
        }
      } else if (
        instruction.programId.toString() ===
          ASSOCIATED_TOKEN_PROGRAM_ID.toString() &&
        instruction.keys[4].pubkey.toString() ===
          SystemProgram.programId.toString() &&
        (instruction.keys[5].pubkey.toString() ===
          TOKEN_PROGRAM_ID.toString() ||
          instruction.keys[5].pubkey.toString() ===
            TOKEN_2022_PROGRAM_ID.toString())
      ) {
        // Associated token account is newly created.
        const [, associatedToken, owner, mint] = instruction.keys;
        if (associatedToken && owner && mint) {
          createdAta[associatedToken.pubkey.toString()] = {
            owner: owner.pubkey.toString(),
            mint: mint.pubkey.toString(),
          };
        }
      } else if (
        instruction.programId.toString() === TOKEN_PROGRAM_ID.toString() ||
        instruction.programId.toString() === TOKEN_2022_PROGRAM_ID.toString()
      ) {
        try {
          let programId = TOKEN_PROGRAM_ID;

          if (instruction.programId.toString() === PROGRAM_ADDRESS) {
            programId = new PublicKey(PROGRAM_ADDRESS);
          } else {
            programId =
              instruction.programId.toString() === TOKEN_PROGRAM_ID.toString()
                ? TOKEN_PROGRAM_ID
                : TOKEN_2022_PROGRAM_ID;
          }

          const {
            data: { instruction: instructionType },
          } = decodeInstruction(instruction, programId);

          let tokenAmount;
          let fromAddress;
          let tokenAddress;
          let ataAddress;

          if (instructionType === TokenInstruction.TransferChecked) {
            const {
              data: { amount },
              keys: { owner, mint, destination },
            } = decodeTransferCheckedInstruction(instruction, programId);

            tokenAmount = new BigNumber(amount.toString());
            fromAddress = owner.pubkey.toString();
            tokenAddress = mint.pubkey.toString();
            ataAddress = destination.pubkey.toString();
          } else if (instructionType === TokenInstruction.Transfer) {
            const {
              data: { amount },
              keys: { owner, destination },
            } = decodeTransferInstruction(instruction, programId);

            tokenAmount = new BigNumber(amount.toString());
            fromAddress = owner.pubkey.toString();
            ataAddress = destination.pubkey.toString();
          }

          if (tokenAmount && fromAddress && ataAddress) {
            const ataAccountInfo =
              createdAta[ataAddress] ||
              (await this._getAssociatedAccountInfo(ataAddress));
            const { mint, owner: toAddress } = ataAccountInfo;

            tokenAddress = tokenAddress || mint;
            const tokenInfo = await this.backgroundApi.serviceToken.getToken({
              accountId: this.accountId,
              networkId: this.networkId,
              tokenIdOnNetwork: tokenAddress,
            });
            if (tokenInfo) {
              // Prefer the send-page snapshot (transferPayload.tokenInfo) for
              // the multiplier: it's the exact token snapshot that rendered
              // the amount the user confirmed, per the tokenRebaseUtils
              // same-snapshot contract. Solana mint addresses are base58 and
              // case-sensitive, so compare exactly. Fall back to the freshly
              // fetched `tokenInfo` (getToken) for dApp/external txs that
              // never populated transferPayload. Both are IToken, so this
              // reads the info-level field; ingestion normalization mirrors
              // the item and info levels, so it equals the item-level value
              // the send page displayed against.
              const balanceMultiplier =
                sendTokenInfo?.address === tokenAddress
                  ? sendTokenInfo.balanceMultiplier
                  : tokenInfo.balanceMultiplier;
              const transfer: IDecodedTxTransferInfo = {
                from: fromAddress,
                to: toAddress ?? ataAddress,
                tokenIdOnNetwork: tokenAddress,
                icon: tokenInfo.logoURI ?? '',
                name: tokenInfo.name,
                symbol: tokenInfo.symbol,
                amount: tokenRebaseUtils.applyBalanceMultiplier({
                  amount: tokenAmount.shiftedBy(-tokenInfo.decimals).toFixed(),
                  balanceMultiplier,
                }),
                isNFT,
              };

              actions.push(
                await this.buildTxTransferAssetAction({
                  from: fromAddress,
                  to: toAddress ?? ataAddress,
                  transfers: [transfer],
                }),
              );
            }
          }
        } catch {
          // pass
        }
      } else if (instruction.programId.toString() === PROGRAM_ADDRESS) {
        const [, owner, , destination, tokenAddress] = instruction.keys;
        const fromAddress = owner.pubkey.toString();
        const toAddress = destination.pubkey.toString();
        const tokenInfo = await this.backgroundApi.serviceToken.getToken({
          accountId: this.accountId,
          networkId: this.networkId,
          tokenIdOnNetwork: tokenAddress.pubkey.toString(),
        });
        if (tokenInfo) {
          const transfer: IDecodedTxTransferInfo = {
            from: fromAddress,
            to: toAddress,
            tokenIdOnNetwork: tokenAddress.pubkey.toString(),
            icon: tokenInfo.logoURI ?? '',
            name: tokenInfo.name,
            symbol: tokenInfo.symbol,
            amount: amountToSend ?? '1',
            isNFT,
          };

          actions.push(
            await this.buildTxTransferAssetAction({
              from: fromAddress,
              to: toAddress,
              transfers: [transfer],
            }),
          );
        }
      }
    }

    // If the instruction contains custom instructions,
    // the client will parse it as an unknown instruction,
    // and the server will parse it specifically
    if (hasCustomProgram) {
      actions = [];
    }

    if (actions.length === 0) {
      const accountAddress = await this.getAccountAddress();
      actions.push({
        type: EDecodedTxActionType.UNKNOWN,
        unknownAction: {
          from: accountAddress,
          to: '',
        },
      });
    }

    return actions;
  }

  async _buildCompressedNFTTransferAction({
    transfer,
    amountToSend,
  }: {
    transfer: IBubblegumTransferDecoded;
    amountToSend: string | undefined;
  }): Promise<IDecodedTxAction> {
    // Metadata comes from DAS; the wallet NFT detail API cannot address a
    // cNFT (no itemId), so degrade to an unnamed NFT transfer if DAS fails.
    let name = '';
    let symbol = '';
    let icon = '';
    try {
      const client = await this.getClient();
      const asset = await client.getAsset(transfer.assetId);
      name = asset.content?.metadata?.name ?? '';
      symbol = asset.content?.metadata?.symbol ?? name;
      icon = asset.content?.links?.image ?? '';
    } catch {
      // keep empty metadata
    }
    // Direction is derived from the transfer `from`: use the signing
    // authority so a transfer this wallet signs as leafDelegate counts as a
    // spend, while the action keeps the real owner as `from` for display.
    const transferInfo: IDecodedTxTransferInfo = {
      from: transfer.authority,
      to: transfer.newLeafOwner,
      tokenIdOnNetwork: transfer.assetId,
      icon,
      name,
      symbol,
      amount: amountToSend ?? '1',
      isNFT: true,
      NFTType: ENFTType.ERC721,
    };
    return this.buildTxTransferAssetAction({
      from: transfer.leafOwner,
      to: transfer.newLeafOwner,
      transfers: [transferInfo],
    });
  }

  // TransferV1 only names the signing authority, which is a Transfer Delegate
  // rather than the owner when someone else's asset is moved, so the sender
  // is read from the asset itself. Returns null when the owner cannot be
  // established; the caller then leaves the tx to the server-parsed view
  // instead of guessing from the signer.
  async _buildMplCoreNFTTransferAction({
    transfer,
    amountToSend,
  }: {
    transfer: IMplCoreTransferDecoded;
    amountToSend: string | undefined;
  }): Promise<IDecodedTxAction | null> {
    let owner: string | undefined;
    let name = '';
    let symbol = '';
    let icon = '';
    try {
      const client = await this.getClient();
      try {
        const asset = await client.getAsset(transfer.asset);
        owner = asset.ownership?.owner;
        name = asset.content?.metadata?.name ?? '';
        symbol = asset.content?.metadata?.symbol ?? name;
        icon = asset.content?.links?.image ?? '';
      } catch {
        // DAS unavailable: the on-chain account is read below.
      }
      if (!owner) {
        const accountInfo = await client.getAccountInfo({
          address: transfer.asset,
          encoding: EParamsEncodings.BASE64,
        });
        if (accountInfo) {
          const parsed = parseMplCoreAssetAccount(
            Buffer.from(accountInfo.data[0], 'base64'),
          );
          owner = parsed.owner;
          name = name || parsed.name;
          symbol = symbol || parsed.name;
        }
      }
    } catch {
      // Neither source reachable: `owner` stays unset.
    }
    if (!owner) {
      return null;
    }
    const transferInfo: IDecodedTxTransferInfo = {
      from: owner,
      to: transfer.newOwner,
      tokenIdOnNetwork: transfer.asset,
      icon,
      name,
      symbol,
      amount: amountToSend ?? '1',
      isNFT: true,
      NFTType: ENFTType.ERC721,
    };
    return this.buildTxTransferAssetAction({
      from: owner,
      to: transfer.newOwner,
      transfers: [transferInfo],
    });
  }

  override async buildUnsignedTx(
    params: IBuildUnsignedTxParams,
  ): Promise<IUnsignedTxPro> {
    const diagnostic = createSolanaTxDiagnosticContext();
    logSolanaTxDiagnostic(diagnostic, { stage: 'built', status: 'started' });
    try {
      const encodedTx =
        params.encodedTx ??
        (await this.buildEncodedTx({ ...params, diagnostic }));
      if (encodedTx) {
        const unsignedTx = await this._buildUnsignedTxFromEncodedTx({
          encodedTx: encodedTx as IEncodedTxSol,
          swapInfo: params.swapInfo,
          diagnostic,
        });
        const solanaTxDiagnostic = withSolTxDiagnosticBlockhash(
          diagnostic,
          unsignedTx.encodedTx,
        );
        const details = inspectSolTxDiagnostic(unsignedTx.encodedTx);
        let reason = details.reason;
        if (!reason && solanaTxDiagnostic?.blockhashFetchedAt === undefined) {
          reason = 'blockhashAcquisitionUnobserved';
        }
        logSolanaTxDiagnostic(solanaTxDiagnostic, {
          ...details,
          stage: 'built',
          status: 'succeeded',
          reason,
        });
        return { ...unsignedTx, solanaTxDiagnostic };
      }
      throw new OneKeyInternalError();
    } catch (error) {
      logSolanaTxDiagnostic(diagnostic, {
        stage: 'built',
        status: 'failed',
        ...getSolanaDiagnosticError(error),
      });
      throw error;
    }
  }

  async _buildUnsignedTxFromEncodedTx({
    encodedTx,
    swapInfo,
    diagnostic,
  }: {
    encodedTx: IEncodedTxSol;
    swapInfo?: ISwapTxInfo;
    diagnostic?: ISolanaTxDiagnosticContext;
  }) {
    const accountAddress = await this.getAccountAddress();

    let newEncodedTx = encodedTx;

    // internal okx sol swap tx need to replace recentBlockhash
    if (swapInfo && swapInfo.swapBuildResData.OKXTxObject) {
      const nativeTx = parseToNativeTx(encodedTx) as INativeTxSol;
      const { recentBlockhash, lastValidBlockHeight } =
        await this._getRecentBlockHash(diagnostic);

      if (nativeTx instanceof Transaction) {
        nativeTx.recentBlockhash = recentBlockhash;
        nativeTx.lastValidBlockHeight = lastValidBlockHeight;
      } else if (nativeTx instanceof VersionedTransaction) {
        nativeTx.message.recentBlockhash = recentBlockhash;
      }

      if (nativeTx instanceof VersionedTransaction) {
        newEncodedTx = bs58.encode(Buffer.from(nativeTx.serialize()));
      } else {
        newEncodedTx = bs58.encode(
          nativeTx.serialize({
            requireAllSignatures: false,
          }),
        );
      }
    }

    const client = await this.getClient();
    const { instructions } = await parseNativeTxDetail({
      nativeTx: parseToNativeTx(newEncodedTx) as INativeTxSol,
      client,
    });
    const ataDetails =
      await this._extractATADetailsFromInstructions(instructions);
    const isSwap =
      !!swapInfo && swapInfo.protocol !== EProtocolOfExchange.PRIVATE_SEND;
    const solanaRent = isSwap
      ? await getSolanaSwapRent({ instructions, accountAddress, client })
      : undefined;
    // Transfers and Private Send display this as the account rent. It is
    // captured here, before broadcast, because the token account exists once
    // the tx lands and a later lookup would report no rent.
    const solanaCreateTokenAccountRent = isSwap
      ? undefined
      : await getSolanaTransferRent({ instructions, accountAddress, client });

    return {
      payload: {
        feePayer: accountAddress,
        ataDetails: ataDetails.length > 0 ? ataDetails : undefined,
      },
      encodedTx: newEncodedTx,
      solanaRent,
      solanaCreateTokenAccountRent,
    };
  }

  override async updateUnsignedTx(
    params: IUpdateUnsignedTxParams,
  ): Promise<IUnsignedTxPro> {
    const { unsignedTx, nativeAmountInfo, feeInfo, feeInfoEditable } = params;
    let encodedTxNew = unsignedTx.encodedTx as IEncodedTxSol;

    if (nativeAmountInfo) {
      encodedTxNew = await this._updateNativeTokenAmount({
        encodedTx: encodedTxNew,
        nativeAmountInfo,
      });
    }

    if (feeInfo && feeInfoEditable !== false) {
      const devSettings =
        await this.backgroundApi.serviceDevSetting.getDevSetting();
      if (
        !(devSettings.enabled && devSettings.settings?.disableSolanaPriorityFee)
      ) {
        encodedTxNew = await this._attachFeeInfoToEncodedTx({
          encodedTx: encodedTxNew,
          feeInfo,
        });
      }
    }

    unsignedTx.encodedTx = encodedTxNew;
    return unsignedTx;
  }

  async _updateNativeTokenAmount(params: {
    encodedTx: IEncodedTxSol;
    nativeAmountInfo: INativeAmountInfo;
  }) {
    const { encodedTx, nativeAmountInfo } = params;
    const network = await this.getNetwork();
    const nativeTx = parseToNativeTx(encodedTx) as INativeTxSol;
    const isVersionedTransaction = nativeTx instanceof VersionedTransaction;
    const client = await this.getClient();

    try {
      if (!isNil(nativeAmountInfo.maxSendAmount)) {
        const {
          instructions,
          addressLookupTableAccounts,
          versionedTransactionMessage,
        } = await parseNativeTxDetail({ nativeTx, client });

        if (instructions.length === 2) {
          for (let i = 0; i < instructions.length; i += 1) {
            const instruction = instructions[i];
            if (
              instruction.programId.toString() ===
              SystemProgram.programId.toString()
            ) {
              const instructionType =
                SystemInstruction.decodeInstructionType(instruction);
              if (instructionType === 'Transfer') {
                const { fromPubkey, toPubkey } =
                  SystemInstruction.decodeTransfer(instruction);

                const newInstruction = SystemProgram.transfer({
                  fromPubkey,
                  toPubkey,
                  lamports: BigInt(
                    new BigNumber(nativeAmountInfo.maxSendAmount)
                      .shiftedBy(network.decimals)
                      .toFixed(),
                  ),
                });

                if (isVersionedTransaction && versionedTransactionMessage) {
                  versionedTransactionMessage.instructions[i] = newInstruction;
                  nativeTx.message =
                    versionedTransactionMessage.compileToV0Message(
                      addressLookupTableAccounts,
                    );
                  return bs58.encode(Buffer.from(nativeTx.serialize()));
                }
                (nativeTx as Transaction).instructions[i] = newInstruction;
                return bs58.encode(
                  (nativeTx as Transaction).serialize({
                    requireAllSignatures: false,
                  }),
                );
              }
            }
          }
        }
      }
    } catch (_e) {
      return Promise.resolve(encodedTx);
    }

    return Promise.resolve(encodedTx);
  }

  async _attachFeeInfoToEncodedTx(params: {
    encodedTx: IEncodedTxSol;
    feeInfo: IFeeInfoUnit;
  }): Promise<IEncodedTxSol> {
    const { encodedTx, feeInfo } = params;
    const client = await this.getClient();

    if (feeInfo.feeSol) {
      let isComputeUnitPriceExist = false;
      const { computeUnitPrice } = feeInfo.feeSol;
      const nativeTx = parseToNativeTx(encodedTx) as INativeTxSol;
      const isVersionedTransaction = nativeTx instanceof VersionedTransaction;
      const isTransaction = nativeTx instanceof Transaction;
      const prioritizationFeeInstruction =
        ComputeBudgetProgram.setComputeUnitPrice({
          microLamports: Number(computeUnitPrice),
        });

      const {
        instructions,
        addressLookupTableAccounts,
        versionedTransactionMessage,
      } = await parseNativeTxDetail({
        nativeTx,
        client,
      });

      for (let i = 0; i < instructions.length; i += 1) {
        const instruction = instructions[i];
        if (
          instruction.programId.toString() ===
          ComputeBudgetProgram.programId.toString()
        ) {
          const instructionType =
            ComputeBudgetInstruction.decodeInstructionType(instruction);
          if (instructionType === 'SetComputeUnitPrice') {
            const { microLamports } =
              ComputeBudgetInstruction.decodeSetComputeUnitPrice(instruction);
            if (!isNil(microLamports)) {
              isComputeUnitPriceExist = true;

              if (isVersionedTransaction && versionedTransactionMessage) {
                versionedTransactionMessage.instructions[i] =
                  prioritizationFeeInstruction;
                nativeTx.message =
                  versionedTransactionMessage.compileToV0Message(
                    addressLookupTableAccounts,
                  );
              } else {
                (nativeTx as Transaction).instructions[i] =
                  prioritizationFeeInstruction;
                break;
              }
            }
          }
        }
      }

      if (isVersionedTransaction && versionedTransactionMessage) {
        if (!isComputeUnitPriceExist) {
          versionedTransactionMessage.instructions.unshift(
            prioritizationFeeInstruction,
          );
        }
        nativeTx.message = versionedTransactionMessage.compileToV0Message(
          addressLookupTableAccounts,
        );
      } else if (isTransaction) {
        if (!isComputeUnitPriceExist) {
          nativeTx.instructions.unshift(prioritizationFeeInstruction);
        }
      }

      try {
        if (isVersionedTransaction) {
          return bs58.encode(Buffer.from(nativeTx.serialize()));
        }
        return bs58.encode(nativeTx.serialize({ requireAllSignatures: false }));
      } catch {
        return '';
      }
    }

    return Promise.resolve(encodedTx);
  }

  override validateAddress(address: string): Promise<IAddressValidation> {
    try {
      const publicKey = new PublicKey(address);
      if (
        PublicKey.isOnCurve(address) ||
        PublicKey.isOnCurve(publicKey.encode()) ||
        bs58.decode(address).length === 32
      ) {
        return Promise.resolve({
          isValid: true,
          normalizedAddress: address,
          displayAddress: address,
        });
      }
    } catch {
      // pass
    }

    return Promise.resolve({
      isValid: false,
      normalizedAddress: '',
      displayAddress: '',
    });
  }

  override validateXpub(): Promise<IXpubValidation> {
    return Promise.resolve({
      isValid: false,
    });
  }

  override async getPrivateKeyFromImported(
    params: IGetPrivateKeyFromImportedParams,
  ): Promise<IGetPrivateKeyFromImportedResult> {
    const input = await decodeSensitiveTextAsync({
      encodedText: params.input,
    });
    let privateKey;
    const decodedPrivateKey = bs58.decode(input);
    if (decodedPrivateKey.length === 64) {
      privateKey = decodedPrivateKey.slice(0, 32).toString('hex');
    }

    privateKey = await encodeSensitiveTextAsync({ text: privateKey ?? '' });
    return {
      privateKey,
    };
  }

  override validateXprvt(): Promise<IXprvtValidation> {
    return Promise.resolve({
      isValid: false,
    });
  }

  override async validatePrivateKey(
    privateKey: string,
  ): Promise<IPrivateKeyValidation> {
    try {
      const secret = bs58.decode(privateKey);
      if (secret.length === 64) {
        const priv = secret.slice(0, 32).toString('hex');
        const validation = await this.baseValidatePrivateKey(priv);
        return validation;
      }
    } catch {
      // pass
    }

    return {
      isValid: false,
    };
  }

  override async validateGeneralInput(
    params: IValidateGeneralInputParams,
  ): Promise<IGeneralInputValidation> {
    const { result } = await this.baseValidateGeneralInput(params);
    return result;
  }

  override async verifyMessage(
    params: IVerifyMessageParams,
  ): Promise<{ valid: boolean }> {
    const { message, address, signature } = params;

    const valid = verifySignedMessage({
      message,
      address,
      signature,
    });

    return Promise.resolve({
      valid,
    });
  }

  override async buildEstimateFeeParams({
    encodedTx,
  }: {
    encodedTx: IEncodedTxSol | undefined;
  }) {
    if (!encodedTx) {
      return { encodedTx };
    }

    const nativeTx = parseToNativeTx(encodedTx) as INativeTxSol;
    const client = await this.getClient();
    const { instructions } = await parseNativeTxDetail({
      nativeTx,
      client,
    });

    const computeUnitLimit = parseComputeUnitLimit(instructions);
    const computeUnitPriceInTx = parseComputeUnitPrice(instructions);

    return {
      encodedTx,
      estimateFeeParams: {
        estimateFeeParamsSol: {
          baseFee: String(BASE_FEE),
          computeUnitPriceDecimals: COMPUTE_UNIT_PRICE_DECIMALS,
          computeUnitLimit: String(computeUnitLimit),
          computeUnitPriceInTx,
        },
      },
    };
  }

  override async attachFeeInfoToDAppEncodedTx(_params: {
    encodedTx: IEncodedTxSol;
    feeInfo: IFeeInfoUnit;
  }): Promise<IEncodedTxSol> {
    // dApp-built transactions must stay byte-identical. dApps that broadcast on
    // their own (signTransaction) compare the returned message with the one they
    // sent and reject any wallet-side rewrite (e.g. Jupiter Lend).
    // Returning '' tells SendConfirmFromDApp to keep the raw tx and lock the fee
    // editor, the same contract the BTC PSBT path uses. See OK-64196.
    return '';
  }

  override async getCustomRpcEndpointStatus(
    params: IMeasureRpcStatusParams,
  ): Promise<IMeasureRpcStatusResult> {
    const client = new ClientCustomRpcSol(params.rpcUrl);
    const start = performance.now();
    const result = await client.getInfo();
    return {
      responseTime: Math.floor(performance.now() - start),
      bestBlockNumber: result.bestBlockNumber,
    };
  }

  override async broadcastTransactionFromCustomRpc(
    params: IBroadcastTransactionByCustomRpcParams,
  ): Promise<ISignedTxPro> {
    const { customRpcInfo, signedTx } = params;
    const rpcUrl = customRpcInfo.rpc;
    if (!rpcUrl) {
      throw new OneKeyInternalError('Invalid rpc url');
    }
    const client = new ClientCustomRpcSol(rpcUrl);
    let txid: string;
    try {
      txid = await client.broadcastTransaction(signedTx.rawTx);
    } catch (error) {
      throw normalizeSolBroadcastError(error);
    }
    return {
      ...signedTx,
      txid,
      encodedTx: signedTx.encodedTx,
    };
  }

  override async broadcastTransaction(
    params: IBroadcastTransactionParams,
  ): Promise<ISignedTxPro> {
    try {
      return await super.broadcastTransaction(params);
    } catch (error) {
      throw normalizeSolBroadcastError(error);
    }
  }

  override async validateSendAmount({
    isNative: isNativeToken,
    amount,
    tokenBalance,
  }: {
    amount: string;
    tokenBalance: string;
    isNative?: boolean;
  }): Promise<boolean> {
    if (
      !isNativeToken &&
      new BigNumber(amount).isZero() &&
      new BigNumber(tokenBalance).isZero()
    ) {
      throw new CanNotSendZeroAmountError();
    }

    return true;
  }

  override async buildOkxSwapEncodedTx(params: IBuildOkxSwapEncodedTxParams) {
    return Promise.resolve(params.okxTx.data);
  }

  override async checkShouldRetryBroadcastTx(
    error: FailedAttemptError,
  ): Promise<boolean> {
    // A custom RPC node answers with a plain JSON-RPC error (no OneKey code).
    // The blockhash comes from the proxy node, so a custom node lagging a few
    // slots behind rejects it transiently the same way the proxy does with
    // 40028; retry both alike.
    if (isSolBlockhashNotFoundError(error)) {
      const attemptNumber = error?.attemptNumber || 1;
      if (attemptNumber > SOL_BLOCKHASH_NOT_FOUND_MAX_RETRY_ATTEMPTS) {
        return false;
      }
      await timerUtils.wait(attemptNumber * 1000);
      return true;
    }
    return false;
  }
}
