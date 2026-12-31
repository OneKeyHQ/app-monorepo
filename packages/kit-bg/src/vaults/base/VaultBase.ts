/* eslint-disable @typescript-eslint/no-unused-vars, @typescript-eslint/require-await */
/* eslint-disable max-classes-per-file */

import qs from 'querystring';

import { Semaphore } from 'async-mutex';
import BigNumber from 'bignumber.js';
import { isEmpty, isNil, omit, omitBy } from 'lodash';

import type { CoreChainApiBase } from '@onekeyhq/core/src/base/CoreChainApiBase';
import {
  decodeSensitiveTextAsync,
  encodeSensitiveTextAsync,
} from '@onekeyhq/core/src/secret';
import type {
  EAddressEncodings,
  IEncodedTx,
  ISignedTxPro,
  IUnsignedTxPro,
} from '@onekeyhq/core/src/types';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  NotImplemented,
  OneKeyError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import chainValueUtils from '@onekeyhq/shared/src/utils/chainValueUtils';
import hexUtils from '@onekeyhq/shared/src/utils/hexUtils';
import {
  getOnChainHistoryTxAssetInfo,
  getOnChainHistoryTxStatus,
  getUtxoHistoryDisplayValue,
} from '@onekeyhq/shared/src/utils/historyUtils';
import { resolveKytDisplayLevel } from '@onekeyhq/shared/src/utils/kytUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  buildTxActionDirection,
  getStakingActionLabel,
} from '@onekeyhq/shared/src/utils/txActionUtils';
import { addressIsEnsFormat } from '@onekeyhq/shared/src/utils/uriUtils';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type {
  IAddressValidation,
  IFetchAccountDetailsResp,
  IFetchServerAccountDetailsParams,
  IFetchServerAccountDetailsResponse,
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
import type { IDeviceSharedCallParams } from '@onekeyhq/shared/types/device';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type {
  IBatchResourceFee,
  IEstimateFeeParams,
  IEstimateGasParams,
  IEstimateGasResp,
  IFeeInfoUnit,
  IServerEstimateFeeResponse,
} from '@onekeyhq/shared/types/fee';
import type {
  IAccountHistoryTx,
  IAllNetworkHistoryExtraItem,
  IFetchHistoryTxDetailsResp,
  IOnChainHistoryTx,
  IOnChainHistoryTxApprove,
  IOnChainHistoryTxNFT,
  IOnChainHistoryTxToken,
  IOnChainHistoryTxTransfer,
  IServerFetchAccountHistoryDetailParams,
  IServerFetchAccountHistoryDetailResp,
} from '@onekeyhq/shared/types/history';
import {
  EOnChainHistoryTxStatus,
  EOnChainHistoryTxType,
} from '@onekeyhq/shared/types/history';
import type { IVerifyMessageParams } from '@onekeyhq/shared/types/message';
import type { IResolveNameResp } from '@onekeyhq/shared/types/name';
import type { ESendPreCheckTimingEnum } from '@onekeyhq/shared/types/send';
import type {
  IFetchServerTokenDetailParams,
  IFetchServerTokenDetailResponse,
  IFetchServerTokenListParams,
  IFetchServerTokenListResponse,
} from '@onekeyhq/shared/types/serverToken';
import type { IAfterSendTxActionParams } from '@onekeyhq/shared/types/signatureConfirm';
import type {
  IInternalDappTxParams,
  IStakeTx,
  IStakingInfo,
} from '@onekeyhq/shared/types/staking';
import { EProtocolOfExchange } from '@onekeyhq/shared/types/swap/types';
import type { ISwapTxInfo } from '@onekeyhq/shared/types/swap/types';
import type {
  IAccountToken,
  IFetchAccountTokensResp,
  IFetchTokenDetailBatchResp,
  IFetchTokenDetailItem,
} from '@onekeyhq/shared/types/token';
import type {
  EReplaceTxType,
  IDecodedTx,
  IDecodedTxAction,
  IDecodedTxActionAssetTransfer,
  IDecodedTxExtraInfo,
  IDecodedTxTransferInfo,
} from '@onekeyhq/shared/types/tx';
import {
  EDecodedTxActionType,
  EDecodedTxDirection,
} from '@onekeyhq/shared/types/tx';

import { isWalletSecretSearchInput } from '../../utils/walletSecretSearchUtils';
import { ESignedTxBroadcastStatus } from '../types';

import { VaultContext } from './VaultContext';
import { keyringMapSupportsAccount } from './walletTypeSupport';

import type { KeyringBase } from './KeyringBase';
import type {
  IDBAccount,
  IDBExternalAccount,
  IDBUtxoAccount,
  IDBWalletType,
} from '../../dbs/local/types';
import type { ILocalWalletCapability } from '../localWallet/types';
import type {
  IBroadcastTransactionByCustomRpcParams,
  IBroadcastTransactionParams,
  IBuildAccountAddressDetailParams,
  IBuildDecodedTxParams,
  IBuildEncodedTxParams,
  IBuildHistoryTxParams,
  IBuildLMSwapEncodedTxParams,
  IBuildOkxSwapEncodedTxParams,
  IBuildUnsignedTxParams,
  IGetPrivateKeyFromImportedParams,
  IGetPrivateKeyFromImportedResult,
  INativeAmountInfo,
  IPreActionsBeforeSendingParams,
  ISendConfirmationPreparation,
  ISignTransactionParams,
  ITransferInfo,
  ITransferPayload,
  IUpdateUnsignedTxParams,
  IValidateGeneralInputParams,
} from '../types';
import type { IJsonRpcRequest } from '@onekeyfe/cross-inpage-provider-types';
import type { FailedAttemptError } from 'p-retry';
import type { MessageDescriptor } from 'react-intl';

export type IVaultInitConfig = {
  keyringCreator: (vault: VaultBase) => Promise<KeyringBase>;
};
export type IKeyringMapKey = IDBWalletType;
export type IKeyringMap = Record<
  IKeyringMapKey,
  typeof KeyringBase | undefined
> & {
  hwLedger?: typeof KeyringBase | undefined;
  hwTrezor?: typeof KeyringBase | undefined;
  hwKeystone?: typeof KeyringBase | undefined;
};

if (platformEnv.isExtensionUi) {
  throw new OneKeyLocalError(
    'engine/VaultBase is not allowed imported from ui',
  );
}

export abstract class VaultBaseChainOnly extends VaultContext {
  coreApi: CoreChainApiBase | undefined;

  async getSignatureStatuses(
    _signatures: string[],
  ): Promise<
    ({ err?: unknown; confirmationStatus?: string | null } | null)[] | undefined
  > {
    throw new OneKeyLocalError(
      'getSignatureStatuses is not supported for this vault',
    );
  }

  async getXpubFromAccount(
    networkAccount: INetworkAccount,
  ): Promise<string | undefined> {
    return (networkAccount as IDBUtxoAccount).xpub;
  }

  // Methods not related to a single account, but implementation.

  async proxyJsonRPCCall<T>(request: IJsonRpcRequest): Promise<T> {
    throw new NotImplemented();
  }

  // **** address parser: dbAddress, baseAddress, displayAddress, utxoAddress, normalizedAddress
  async addressFromBase(account: IDBAccount): Promise<string> {
    throw new NotImplemented();
  }

  async addressToBase(address: string): Promise<string> {
    throw new NotImplemented();
  }
  // async getDisplayAddress(address: string): Promise<string> {

  abstract validateAddress(address: string): Promise<IAddressValidation>;

  // Address forms a watch-only account can be built on; a send recipient may take more.
  async validateWatchingAddress(address: string): Promise<IAddressValidation> {
    return this.validateAddress(address);
  }

  abstract validateXpub(xpub: string): Promise<IXpubValidation>;

  abstract validateXprvt(xprvt: string): Promise<IXprvtValidation>;

  abstract validatePrivateKey(
    privateKey: string,
  ): Promise<IPrivateKeyValidation>;

  abstract validateGeneralInput(
    params: IValidateGeneralInputParams,
  ): Promise<IGeneralInputValidation>;

  /**
   * Validate memo/tag field (optional, chain-specific implementation)
   * @param memo - The memo string to validate
   * @param tokenAddress - Optional token address for token-aware validation
   *   (e.g. Stellar contract tokens disallow memo). Undefined when called
   *   outside of a token-send context (like AddressBook).
   */
  async validateMemo(
    memo: string,
    tokenAddress?: string,
  ): Promise<{
    isValid: boolean;
    errorMessage?: string;
  }> {
    // Default implementation: always valid (chains can override)
    return { isValid: true };
  }

  async baseValidatePrivateKey(
    privateKey: string,
  ): Promise<IPrivateKeyValidation> {
    if (!this.coreApi) {
      throw new OneKeyLocalError('coreApi not defined in Vault');
    }
    try {
      const networkInfo = await this.getCoreApiNetworkInfo();
      const result = await this.coreApi.getAddressFromPrivate({
        networkInfo,
        privateKeyRaw: privateKey,
      });
      if (result.publicKey) {
        return {
          isValid: true,
        };
      }
    } catch (error) {
      console.error(error);
    }
    return {
      isValid: false,
    };
  }

  async baseValidateGeneralInput(
    params: IValidateGeneralInputParams,
  ): Promise<{ result: IGeneralInputValidation; inputDecoded: string }> {
    const input = await decodeSensitiveTextAsync({
      encodedText: params.input,
    });
    const { validateAddress, validateXprvt, validateXpub, validatePrivateKey } =
      params;

    const result: IGeneralInputValidation = { isValid: false };

    let isValid = false;

    let addressResult: IAddressValidation | undefined;
    let xpubResult: IXpubValidation | undefined;
    let xprvtResult: IXprvtValidation | undefined;
    let privateKeyResult: IPrivateKeyValidation | undefined;

    if (validateAddress && !isValid) {
      try {
        addressResult = await this.validateAddress(input);
        result.addressResult = addressResult;
        isValid = isValid || addressResult?.isValid;
      } catch (error) {
        console.error(error);
      }
    }

    if (validateXpub && !isValid) {
      try {
        xpubResult = await this.validateXpub(input);
        result.xpubResult = xpubResult;
        isValid = isValid || xpubResult?.isValid;
      } catch (error) {
        console.error(error);
      }
    }

    if (validateXprvt && !isValid) {
      try {
        xprvtResult = await this.validateXprvt(input);
        result.xprvtResult = xprvtResult;
        isValid = isValid || xprvtResult?.isValid;
      } catch (error) {
        console.error(error);
      }
    }

    if (validatePrivateKey && !isValid) {
      try {
        privateKeyResult = await this.validatePrivateKey(input);
        result.privateKeyResult = privateKeyResult;
        isValid = isValid || privateKeyResult?.isValid;
      } catch (error) {
        console.error(error);
      }
    }

    result.isValid = Boolean(isValid);

    if (privateKeyResult?.isValid) {
      const { accountDeriveInfo, accountDeriveMode } =
        await this.getVaultSettings();
      if (accountDeriveMode === 'walletContract') {
        result.deriveInfoItems = Object.values(accountDeriveInfo);
      }
    }

    return { result, inputDecoded: input };
  }

  async baseGetPrivateKeyFromImported(
    params: IGetPrivateKeyFromImportedParams,
  ): Promise<IGetPrivateKeyFromImportedResult> {
    const input = await decodeSensitiveTextAsync({
      encodedText: params.input,
    });
    let privateKey = hexUtils.stripHexPrefix(input);
    privateKey = await encodeSensitiveTextAsync({ text: privateKey });
    return {
      privateKey,
    };
  }

  abstract getPrivateKeyFromImported(
    params: IGetPrivateKeyFromImportedParams,
  ): Promise<IGetPrivateKeyFromImportedResult>;

  async validateAmountInputShown({ toAddress }: { toAddress: string }) {
    return Promise.resolve({
      isValid: true,
    });
  }

  async checkIsDomainName({ name }: { name: string }) {
    return addressIsEnsFormat(name);
  }

  async resolveDomainName({
    name,
  }: {
    name: string;
  }): Promise<IResolveNameResp | null> {
    return null;
  }

  async getCustomRpcEndpointStatus(
    params: IMeasureRpcStatusParams,
  ): Promise<IMeasureRpcStatusResult> {
    throw new NotImplemented();
  }

  async checkFeeSupportInfo(params: IMeasureRpcStatusParams): Promise<{
    isEIP1559FeeEnabled: boolean;
  }> {
    throw new NotImplemented();
  }

  async fetchTokenDetails(
    params: IFetchServerTokenDetailParams,
  ): Promise<IFetchServerTokenDetailResponse> {
    const isCustomNetwork =
      await this.backgroundApi.serviceNetwork.isCustomNetwork({
        networkId: this.networkId,
      });
    if (isCustomNetwork) {
      return this.fetchTokenDetailsByRpc(params);
    }
    return this.fetchTokenDetailsByApi(params);
  }

  async fetchTokenDetailsByApi(
    params: IFetchServerTokenDetailParams,
  ): Promise<IFetchServerTokenDetailResponse> {
    if (isWalletSecretSearchInput(params.keywords)) {
      return { data: { data: [] } };
    }
    const client = await this.backgroundApi.serviceToken.getClient(
      EServiceEndpointEnum.Wallet,
    );
    const walletTypeHeader =
      await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
        accountId: params.accountId,
        walletId: params.walletId,
      });
    const headers: Record<string, string> = {
      ...walletTypeHeader,
      ...(params.requestCurrency
        ? { 'x-onekey-request-currency': params.requestCurrency }
        : {}),
    };
    const resp = await client.post<{ data: IFetchTokenDetailItem[] }>(
      '/wallet/v1/account/token/search',
      omit(params, ['walletId', 'accountId', 'signal', 'requestCurrency']),
      {
        headers,
        signal: params.signal ?? undefined,
      },
    );
    tokenRebaseUtils.normalizeTokenDetailItemsBalanceMultiplier(resp.data.data);
    return resp;
  }

  async fetchTokenDetailsByRpc(
    params: IFetchServerTokenDetailParams,
  ): Promise<IFetchServerTokenDetailResponse> {
    throw new NotImplemented();
  }

  // What the account holds of the token an approval sets an allowance for, read from the token's own contract on chain, in
  // the units the allowance is written in. Chains without that read have none.
  async getTokenApproveBalanceOnChain(params: {
    encodedTx: IEncodedTx;
  }): Promise<string | undefined> {
    throw new NotImplemented();
  }

  /**
   * Bulk send fetches sender balances through the search-batch endpoint, keyed
   * by address rather than by this vault's account. Only address-agnostic
   * adjustments (e.g. a chain-wide native reserve) belong here; account-bound
   * logic in `fillTokensDetails` must not be applied to other senders.
   */
  async fillTokensDetailsBatch({
    tokensDetailsBatch,
  }: {
    tokensDetailsBatch: IFetchTokenDetailBatchResp;
  }) {
    return Promise.resolve(tokensDetailsBatch);
  }

  async verifyMessage(params: IVerifyMessageParams) {
    return Promise.resolve({
      valid: false,
    });
  }

  // Client-scanned chains return their scheduler/UI contract here;
  // server-indexed chains return undefined.
  getLocalWalletCapability(): ILocalWalletCapability | undefined {
    return undefined;
  }

  // Whether this chain has a keyring for the wallet that owns `accountId`,
  // so the UI never offers a control the chain cannot back.
  supportsAccountWalletType(_params: { accountId: string }): boolean {
    return true;
  }
}

// **** more VaultBase: VaultBaseEvmLike, VaultBaseUtxo, VaultBaseVariant
// **** or more interface to implement: IVaultEvmLike, IVaultUtxo, IVaultVariant
export abstract class VaultBase extends VaultBaseChainOnly {
  uuid: string = generateUUID();

  keyring!: KeyringBase;

  abstract keyringMap: IKeyringMap;

  override supportsAccountWalletType({
    accountId,
  }: {
    accountId: string;
  }): boolean {
    return keyringMapSupportsAccount({
      keyringMap: this.keyringMap,
      accountId,
    });
  }

  async init(config: IVaultInitConfig) {
    await this.initKeyring(config);
  }

  async initKeyring(config: IVaultInitConfig) {
    if (!this.options.isChainOnly) {
      this.keyring = await config.keyringCreator(this);
    }
  }

  abstract buildAccountAddressDetail(
    params: IBuildAccountAddressDetailParams,
  ): Promise<INetworkAccountAddressDetail>;

  abstract buildEncodedTx(params: IBuildEncodedTxParams): Promise<IEncodedTx>;

  abstract buildDecodedTx(params: IBuildDecodedTxParams): Promise<IDecodedTx>;

  abstract buildUnsignedTx(
    params: IBuildUnsignedTxParams,
  ): Promise<IUnsignedTxPro>;

  abstract updateUnsignedTx(
    params: IUpdateUnsignedTxParams,
  ): Promise<IUnsignedTxPro>;

  async prepareSendConfirmation(
    unsignedTxs: IUnsignedTxPro[],
    _confirmPrerequisites: boolean,
  ): Promise<ISendConfirmationPreparation> {
    return {
      unsignedTxs,
    };
  }

  async getSendPrerequisiteProgress(_txid: string): Promise<{
    status?: EOnChainHistoryTxStatus;
  }> {
    return {};
  }

  // Override in chain vaults that need to refresh transaction data (e.g. blockhash)
  // before signing each transaction in a batch send sequence.
  async refreshUnsignedTxBeforeBatchSign(
    unsignedTx: IUnsignedTxPro,
  ): Promise<IUnsignedTxPro> {
    return unsignedTx;
  }

  // Override in chain vaults whose signer signs a digest the transaction
  // carries instead of one it derives from the fields: tells whether that
  // digest covers the fields `buildDecodedTx` reads. A check that relies on
  // the decode asks this first, as the two can differ in a transaction a
  // remote service built.
  async verifyUnsignedTxDigest(_unsignedTx: IUnsignedTxPro): Promise<boolean> {
    return true;
  }

  // Override in chain vaults whose tx carries a short-lived field (e.g. the
  // Solana blockhash) that must be re-stamped right before signing, after
  // the user confirmed but before hardware PIN/passphrase/confirm can run
  // the validity window out. Only called for txs the wallet broadcasts.
  async refreshUnsignedTxBeforeSign(
    unsignedTx: IUnsignedTxPro,
  ): Promise<IUnsignedTxPro> {
    return unsignedTx;
  }

  // Override in chain vaults that can tell whether a signed payload reached
  // the network. A retry after an ambiguous broadcast failure (request
  // timeout, custom RPC accepted but the server record failed) asks this
  // before signing again: Broadcast replays the landed tx, NotBroadcast signs
  // a fresh one, Unknown keeps the chain's pre-OK-65147 retry behavior.
  async checkSignedTxBroadcastStatus(_params: {
    signedTx: ISignedTxPro;
    attemptedAt: number;
    // A node returned a txid for this payload on an earlier attempt.
    isAcceptedByNode?: boolean;
  }): Promise<ESignedTxBroadcastStatus> {
    return ESignedTxBroadcastStatus.Unknown;
  }

  // Override to recognize broadcast errors that prove the node never
  // accepted the payload (e.g. a preflight rejection), so a retry can sign
  // again at once instead of waiting for a chain verdict.
  async isSignedTxRejectedByBroadcast(
    _error: unknown,
    // The route this broadcast took, which the stored custom RPC setting
    // alone does not tell.
    _options?: { useDefaultRpc?: boolean },
  ): Promise<boolean> {
    return false;
  }

  // Override in chain vaults that can prove the chain accepts at most one of
  // an earlier signed payload and the tx about to be signed (same sender
  // nonce, a shared UTXO input). A retry whose earlier broadcast has no
  // verdict signs again only when this holds; otherwise the stored payload
  // is sent again, because a tx built on fresh inputs or a fresh nonce pays
  // a second time when the first one did land (OK-67090). The default keeps
  // the earlier retry behavior of chains that have no such proof.
  // An override throws when neither holds: the tx no longer matches the
  // stored payload, so sending that again would not do what the caller
  // shows, and signing it could execute next to the earlier one. The retry
  // then stops and the record is kept.
  async isUnsignedTxConflictingWithSignedTx(_params: {
    unsignedTx: IUnsignedTxPro;
    signedTx: ISignedTxPro;
  }): Promise<boolean> {
    return true;
  }

  // Shared verdict for chains whose signed tx id is known before broadcast
  // and whose history API finds a tx by id: a tx the chain has executed has
  // reached it, whatever its execution result, so its nonce or inputs are
  // taken. Anything else, a failed lookup included, is no verdict at all,
  // because an unseen tx may still be in flight or in a private mempool.
  // A pending answer is no proof either: a lookup that cannot find the tx
  // may return a pending placeholder that echoes the requested id (custom
  // networks always do).
  protected async checkSignedTxBroadcastStatusByTxDetails({
    signedTx,
    isAcceptedByNode,
  }: {
    signedTx: ISignedTxPro;
    isAcceptedByNode?: boolean;
  }): Promise<ESignedTxBroadcastStatus> {
    const { txid } = signedTx;
    // A payload the node already took is replayed with or without this
    // verdict, so the lookup would only cost a request per replayed tx.
    if (!txid || isAcceptedByNode) {
      return ESignedTxBroadcastStatus.Unknown;
    }
    const txDetails =
      await this.backgroundApi.serviceHistory.fetchHistoryTxDetails({
        accountId: this.accountId,
        networkId: this.networkId,
        txid,
      });
    const onChainTx = txDetails?.data;
    const isExecuted =
      onChainTx?.status === EOnChainHistoryTxStatus.Success ||
      onChainTx?.status === EOnChainHistoryTxStatus.Failed;
    return isExecuted && onChainTx?.tx?.toLowerCase() === txid.toLowerCase()
      ? ESignedTxBroadcastStatus.Broadcast
      : ESignedTxBroadcastStatus.Unknown;
  }

  // Max recipients per OneToMany bulk send tx for this account. The vault
  // setting is the chain-wide limit; a vault lowers it for what the signer
  // of this account can take.
  async getBulkSendMaxTransfersPerTx(_params: {
    isNativeToken: boolean;
    isSameAmount: boolean;
  }): Promise<number | undefined> {
    const { bulkSendMaxTransfersPerTx } = await this.getVaultSettings();
    return bulkSendMaxTransfersPerTx;
  }

  async buildBulkSendEncodedTxs(_params: {
    transfersInfo: ITransferInfo[];
  }): Promise<{
    encodedTxs: IEncodedTx[];
    transfersInfoChunks: ITransferInfo[][];
    ataCount?: number;
  }> {
    throw new NotImplemented();
  }

  async broadcastTransaction(
    params: IBroadcastTransactionParams,
  ): Promise<ISignedTxPro> {
    const { signedTx } = params;
    const txid =
      await this.backgroundApi.serviceSend.broadcastTransaction(params);
    return {
      ...signedTx,
      txid,
      encodedTx: signedTx.encodedTx,
    };
  }

  async broadcastTransactionFromCustomRpc(
    params: IBroadcastTransactionByCustomRpcParams,
  ): Promise<ISignedTxPro> {
    throw new NotImplemented();
  }

  async validateSendAmount(params: {
    amount: string;
    tokenBalance: string;
    to: string;
    isNative?: boolean;
  }) {
    return Promise.resolve(true);
  }

  async buildOnChainHistoryTxExtraInfo({
    onChainHistoryTx,
  }: {
    onChainHistoryTx: IOnChainHistoryTx;
  }): Promise<null | IDecodedTxExtraInfo> {
    return null;
  }

  // The user left the review page without sending. Chains that reserve
  // inputs while building (Zcash PCZTs) give them back here.
  async releaseUnsignedTx(_params: { unsignedTx: IUnsignedTxPro }) {
    return Promise.resolve();
  }

  async precheckUnsignedTx(params: {
    unsignedTx: IUnsignedTxPro;
    precheckTiming: ESendPreCheckTimingEnum;
    nativeAmountInfo?: INativeAmountInfo;
    feeInfo?: IFeeInfoUnit;
  }) {
    return Promise.resolve(true);
  }

  /**
   * Extension point for vault implementations to perform preparatory actions
   * before sending transactions, such as resource rental for Tron.
   * Return an explicit outcome if an external effect occurred or a previous
   * attempt may already have sent the transaction. Otherwise a successful
   * result without preSendTx means no durable external effect was observed.
   * A thrown error may have an unknown outcome.
   */
  async preActionsBeforeSending(
    params: IPreActionsBeforeSendingParams,
  ): Promise<
    | {
        preSendTx?: {
          txid: string;
          orderId?: string;
        };
        reviewQuoteExpiredBeforeSubmit?: boolean;
        preActionsOutcome?: 'sideEffect' | 'unknown';
      }
    | undefined
  > {
    return Promise.resolve({});
  }

  async preActionsBeforeConfirm(params: {
    unsignedTxs: IUnsignedTxPro[];
    // The txs are signed one after another without a confirm page of their
    // own, so what they need is judged for all of them together.
    estimateAsBatch?: boolean;
  }): Promise<Partial<ITransferPayload> | undefined> {
    return Promise.resolve(undefined);
  }

  // What a batch of txs takes from the resources its account shares among
  // them. Nothing on a network without such resources.
  async estimateBatchResourceFee(params: {
    unsignedTxs: IUnsignedTxPro[];
  }): Promise<IBatchResourceFee | undefined> {
    return Promise.resolve(undefined);
  }

  // Asked shortly before an unsigned tx that was built some time ago is shown
  // for signing or signed. A network whose txs expire builds the tx again
  // here. The default keeps the tx as it is.
  async refreshExpiringUnsignedTx(params: {
    unsignedTx: IUnsignedTxPro;
  }): Promise<IUnsignedTxPro> {
    return Promise.resolve(params.unsignedTx);
  }

  async buildEstimateFeeParams({
    encodedTx,
  }: {
    encodedTx: IEncodedTx | undefined;
  }): Promise<{
    encodedTx: IEncodedTx | undefined;
    estimateFeeParams?: IEstimateFeeParams;
  }> {
    return Promise.resolve({
      encodedTx,
    });
  }

  async buildParseTransactionParams({
    encodedTx,
  }: {
    encodedTx: IEncodedTx | undefined;
  }): Promise<{
    encodedTx: Partial<IEncodedTx> | undefined;
  }> {
    return Promise.resolve({
      encodedTx,
    });
  }

  // Watch-only local-wallet scans may need the spend key for follow-up work
  // (Monero key images); the scheduler asks after each sync turn while unlocked.
  async localWalletHasPasswordWork(): Promise<boolean> {
    return false;
  }

  // Returns whether wallet state changed.
  async localWalletDoPasswordWork(_params: {
    password: string;
  }): Promise<boolean> {
    return false;
  }

  // The same follow-up work for a hardware account, done by its device; only
  // ever on the user's request, never from a background sync turn.
  async localWalletHasDeviceWork(): Promise<boolean> {
    return false;
  }

  // Returns whether wallet state changed.
  async localWalletDoDeviceWork(_params: {
    deviceParams: IDeviceSharedCallParams;
  }): Promise<boolean> {
    return false;
  }

  // A defined result replaces the server history query entirely; undefined
  // means a server-indexed chain.
  async fetchAccountHistoryFromLocal(_params: {
    accountId: string;
    networkId: string;
    accountAddress: string;
    xpub?: string;
    // Pull-to-refresh; a vault may use it to skip incremental shortcuts.
    isManualRefresh?: boolean;
  }): Promise<IAccountHistoryTx[] | undefined> {
    return undefined;
  }

  async buildFetchHistoryListParams(params: {
    accountId: string;
    networkId: string;
    accountAddress: string;
    // set on history detail requests whose caller already holds the decoded
    // tx, so overrides (btc find-address) can narrow their extra params
    txInvolvedAddresses?: string[];
  }) {
    return Promise.resolve({});
  }

  async buildHistoryTx(params: {
    dbAccount?: IDBAccount;
    historyTxToMerge?: IAccountHistoryTx;
    decodedTx: IDecodedTx;
    signedTx?: ISignedTxPro;
    isSigner?: boolean;
    isLocalCreated?: boolean;
    accountAddress?: string;
    xpub?: string;
    $key?: string;
  }): Promise<IAccountHistoryTx> {
    const {
      historyTxToMerge,
      decodedTx,
      signedTx,
      isSigner,
      isLocalCreated,
      dbAccount,
      $key,
    } = params;

    let accountAddress = params.accountAddress || '';
    let xpub = params.xpub;

    const txid: string = signedTx?.txid || decodedTx?.txid || '';
    if (!txid) {
      throw new OneKeyLocalError('buildHistoryTx txid not found');
    }

    const { accountId, networkId } = decodedTx;

    try {
      const [a, x] = await Promise.all([
        this.backgroundApi.serviceAccount.getAccountAddressForApi({
          dbAccount,
          accountId,
          networkId,
        }),
        this.backgroundApi.serviceAccount.getAccountXpub({
          dbAccount,
          accountId,
          networkId,
        }),
      ]);
      accountAddress = a;
      xpub = x;
    } catch (e) {
      // pass
    }

    decodedTx.txid = txid || decodedTx.txid;
    decodedTx.owner = accountAddress;
    decodedTx.xpub = xpub;
    if (isSigner) {
      decodedTx.signer = accountAddress;
    }

    // must include accountId here, so that two account wont share same tx history
    const historyId = accountUtils.buildLocalHistoryId({
      networkId,
      txid,
      accountAddress,
      xpub,
      $key,
    });
    const historyTx: IAccountHistoryTx = {
      id: historyId,

      isLocalCreated: Boolean(isLocalCreated),

      ...historyTxToMerge,

      decodedTx,
    };
    return Promise.resolve(historyTx);
  }

  fixOnChainHistoryAccountData(params: {
    accountId: string;
    networkId: string;
    accountAddress: string;
    xpub: string | undefined;
    onChainHistoryTx: IOnChainHistoryTx;
    allNetworkHistoryExtraItems?: IAllNetworkHistoryExtraItem[];
  }) {
    const {
      accountId: originAccountId,
      networkId: originNetworkId,
      accountAddress: originAccountAddress,
      xpub: originXpub,
      onChainHistoryTx,
      allNetworkHistoryExtraItems,
    } = params;
    let accountId = originAccountId;
    let networkId = originNetworkId;
    let accountAddress = originAccountAddress;
    let xpub = originXpub;
    if (originNetworkId === getNetworkIdsMap().onekeyall) {
      const allNetworkAccount = allNetworkHistoryExtraItems?.find((i) => {
        const [_, txXpub] = onChainHistoryTx.key.split('_');
        if (!isNil(i.accountXpub)) {
          return (
            i.networkId === onChainHistoryTx.networkId &&
            i.accountXpub === txXpub
          );
        }
        return i.networkId === onChainHistoryTx.networkId;
      });
      if (allNetworkAccount) {
        accountId = allNetworkAccount.accountId;
        networkId = allNetworkAccount.networkId;
        accountAddress = allNetworkAccount.accountAddress;
        xpub = allNetworkAccount.accountXpub;
      }
    }
    return {
      accountId,
      networkId,
      accountAddress,
      xpub,
    };
  }

  mutexBuildOnChainHistoryTxGetDBAccount = new Semaphore(1);

  async buildOnChainHistoryTx(
    params: IBuildHistoryTxParams,
  ): Promise<IAccountHistoryTx | null> {
    const {
      onChainHistoryTx,
      tokens,
      nfts,
      allNetworkHistoryExtraItems,
      dbAccountCache,
    } = params;

    const { accountId, networkId, accountAddress, xpub } =
      this.fixOnChainHistoryAccountData({
        accountId: params.accountId,
        networkId: params.networkId,
        accountAddress: params.accountAddress,
        xpub: params.xpub,
        onChainHistoryTx,
        allNetworkHistoryExtraItems,
      });

    if (params.accountId !== accountId) {
      console.log(
        'buildOnChainHistoryTx accountId mismatch',
        params.accountId,
        accountId,
      );
    }

    const key = accountId;
    let dbAccount: IDBAccount | undefined;
    if (dbAccountCache) {
      await this.mutexBuildOnChainHistoryTxGetDBAccount.runExclusive(
        async () => {
          dbAccount = dbAccountCache?.[key];
          if (!dbAccount) {
            dbAccount =
              await this.backgroundApi.serviceAccount.getDBAccountSafe({
                accountId,
              });
            if (dbAccount) {
              dbAccountCache[key] = dbAccount;
            }
          }
        },
      );
    }

    const vaultSettings =
      await this.backgroundApi.serviceNetwork.getVaultSettings({ networkId });
    try {
      const action = await this.buildHistoryTxAction({
        tx: onChainHistoryTx,
        tokens,
        nfts,
      });
      const isPrivateSendHistory =
        onChainHistoryTx.isPrivateSend === true ||
        onChainHistoryTx.type === EOnChainHistoryTxType.PrivateSend;
      // UTXO rows render the server's net `value`; a transfer between the
      // account's own addresses nets to 0, so resolve the moved amount instead.
      const historyValue = vaultSettings.isUtxo
        ? getUtxoHistoryDisplayValue(onChainHistoryTx)
        : onChainHistoryTx.value;

      const decodedTx: IDecodedTx = {
        txid: onChainHistoryTx.tx,

        owner: accountAddress,
        signer: onChainHistoryTx.from,
        to: onChainHistoryTx.to,
        nonce: onChainHistoryTx.nonce,
        actions: [action],

        riskyLevel: onChainHistoryTx.riskLevel,

        kytRiskLevel: resolveKytDisplayLevel(onChainHistoryTx.kyt),
        kyt: onChainHistoryTx.kyt,

        status: getOnChainHistoryTxStatus(onChainHistoryTx.status),

        networkId,
        accountId,
        xpub,

        totalFeeInNative: onChainHistoryTx.gasFee,

        totalFeeFiatValue: onChainHistoryTx.gasFeeFiatValue,

        ...(onChainHistoryTx.protocolFeeInNative !== undefined
          ? { protocolFeeInNative: onChainHistoryTx.protocolFeeInNative }
          : {}),

        nativeAmount: vaultSettings.isUtxo ? historyValue : undefined,
        utxoNetAmount: vaultSettings.isUtxo
          ? onChainHistoryTx.value
          : undefined,

        extraInfo: await this.buildOnChainHistoryTxExtraInfo({
          onChainHistoryTx,
        }),
        payload: {
          type: isPrivateSendHistory
            ? EOnChainHistoryTxType.PrivateSend
            : onChainHistoryTx.type,
          value: historyValue,
          label: isPrivateSendHistory
            ? EOnChainHistoryTxType.PrivateSend
            : onChainHistoryTx.label,
          ...(onChainHistoryTx.privateSend
            ? { privateSend: onChainHistoryTx.privateSend }
            : {}),
        },
      };

      decodedTx.updatedAt = new Date(
        onChainHistoryTx.timestamp * 1000,
      ).getTime();
      decodedTx.createdAt = decodedTx.updatedAt;
      // On chain tx is always final
      decodedTx.isFinal = true;

      return await this.buildHistoryTx({
        dbAccount,
        decodedTx,
        accountAddress,
        xpub,
        $key: onChainHistoryTx.$key,
      });
    } catch (e) {
      console.log(e);
      return null;
    }
  }

  async buildHistoryTxAction({
    tx,
    tokens,
    nfts,
  }: {
    tx: IOnChainHistoryTx;
    tokens: Record<string, IOnChainHistoryTxToken>;
    nfts: Record<string, IOnChainHistoryTxNFT>;
  }) {
    if (tx.type === EOnChainHistoryTxType.Approve && tx.tokenApprove) {
      return this.buildHistoryTxApproveAction({
        tx,
        tokens,
        nfts,
        tokenApprove: tx.tokenApprove,
      });
    }

    if (isEmpty(tx.sends) && isEmpty(tx.receives)) {
      if (tx.type) return this.buildHistoryTxFunctionCallAction({ tx });
      return this.buildHistoryTxUnknownAction({ tx });
    }

    return this.buildHistoryTransferAction({ tx, tokens, nfts });
  }

  async buildHistoryTxFunctionCallAction({
    tx,
  }: {
    tx: IOnChainHistoryTx;
  }): Promise<IDecodedTxAction> {
    const network = await this.getNetwork();
    return {
      type: EDecodedTxActionType.FUNCTION_CALL,
      functionCall: {
        from: tx.from,
        to: tx.to,
        functionName: tx.label,
        functionHash: tx.functionCode,
        args: tx.params,
      },
    };
  }

  async buildHistoryTxUnknownAction({
    tx,
  }: {
    tx: IOnChainHistoryTx;
  }): Promise<IDecodedTxAction> {
    const network = await this.getNetwork();
    return {
      type: EDecodedTxActionType.UNKNOWN,
      unknownAction: {
        from: tx.from,
        to: tx.to,
        label: tx.label,
      },
    };
  }

  async buildHistoryTransferAction({
    tx,
    tokens,
    nfts,
  }: {
    tx: IOnChainHistoryTx;
    tokens: Record<string, IOnChainHistoryTxToken>;
    nfts: Record<string, IOnChainHistoryTxNFT>;
  }): Promise<IDecodedTxAction> {
    return {
      type: EDecodedTxActionType.ASSET_TRANSFER,
      assetTransfer: {
        from: tx.from,
        to: tx.to,
        label: tx.label,
        sends: tx.sends.map((send) =>
          this.buildHistoryTransfer({
            transfer: send,
            tokens,
            nfts,
          }),
        ),
        receives: tx.receives.map((receive) =>
          this.buildHistoryTransfer({
            transfer: receive,
            tokens,
            nfts,
          }),
        ),
      },
    };
  }

  buildHistoryTransfer({
    transfer,
    tokens,
    nfts,
  }: {
    transfer: IOnChainHistoryTxTransfer;
    tokens: Record<string, IOnChainHistoryTxToken>;
    nfts: Record<string, IOnChainHistoryTxNFT>;
  }) {
    const { icon, symbol, name, isNFT, isNative, price, balanceMultiplier } =
      getOnChainHistoryTxAssetInfo({
        key: transfer.key,
        tokenAddress: transfer.token,
        tokens,
        nfts,
      });

    return {
      from: transfer.from,
      to: transfer.to,
      tokenIdOnNetwork: transfer.token,
      rawAmount: transfer.amount,
      amount: tokenRebaseUtils.applyBalanceMultiplier({
        amount: transfer.amount,
        balanceMultiplier,
      }),
      balanceMultiplier: balanceMultiplier ?? '1',
      label: transfer.label,
      isOwn: transfer.isOwn,
      icon,
      name,
      symbol,
      isNFT,
      isNative,
      price,
    };
  }

  buildHistoryTxApproveAction({
    tx,
    tokens,
    nfts,
    tokenApprove,
  }: {
    tx: IOnChainHistoryTx;
    tokens: Record<string, IOnChainHistoryTxToken>;
    nfts: Record<string, IOnChainHistoryTxNFT>;
    tokenApprove: IOnChainHistoryTxApprove;
  }): IDecodedTxAction {
    const { icon, symbol, name, decimals } = getOnChainHistoryTxAssetInfo({
      key: tokenApprove.key,
      tokenAddress: tokenApprove.token,
      tokens,
      nfts,
    });
    return {
      type: EDecodedTxActionType.TOKEN_APPROVE,
      tokenApprove: {
        from: tx.from,
        to: tx.to,
        spender: tokenApprove.spender,
        icon,
        name,
        symbol,
        decimals,
        label: tx.label,
        tokenIdOnNetwork: tokenApprove.token,
        amount: new BigNumber(tokenApprove.amount)
          .shiftedBy(-decimals)
          .toFixed(),
        isInfiniteAmount: tokenApprove.isInfiniteAmount,
      },
    };
  }

  async buildTxTransferAssetAction(params: {
    from: string;
    to: string;
    transfers: IDecodedTxTransferInfo[];
    directionAccountAddress?: string;
    data?: string;
    application?: {
      name: string;
      icon: string;
    };
    internalStakingLabel?: string;
    isInternalSwap?: boolean;
    isInternalStaking?: boolean;
    swapReceivedAddress?: string;
    swapReceivedNetworkId?: string;
  }): Promise<IDecodedTxAction> {
    const {
      from,
      to,
      transfers,
      directionAccountAddress,
      data,
      application,
      isInternalSwap,
      isInternalStaking,
      internalStakingLabel,
      swapReceivedAddress,
      swapReceivedNetworkId,
    } = params;
    const [accountAddress, network] = await Promise.all([
      this.getAccountAddress(),
      this.getNetwork(),
    ]);
    const effectiveDirectionAddress = directionAccountAddress ?? accountAddress;

    let sendNativeTokenAmountBN = new BigNumber(0);

    const assetTransfer: IDecodedTxActionAssetTransfer = {
      from,
      to,
      sends: [],
      receives: [],
      application,
      isInternalSwap,
      isInternalStaking,
      internalStakingLabel,
      swapReceivedAddress,
      swapReceivedNetworkId,
    };

    transfers.forEach((transfer) => {
      if (
        buildTxActionDirection({
          from: transfer.from,
          to: transfer.to,
          accountAddress: effectiveDirectionAddress,
        }) === EDecodedTxDirection.OUT
      ) {
        assetTransfer.sends.push(transfer);
        if (transfer.isNative) {
          sendNativeTokenAmountBN = sendNativeTokenAmountBN.plus(
            new BigNumber(transfer.amount),
          );
        }
      } else {
        assetTransfer.receives.push(transfer);
      }
    });

    assetTransfer.nativeAmount = sendNativeTokenAmountBN.toFixed();
    assetTransfer.nativeAmountValue = chainValueUtils.convertAmountToChainValue(
      {
        value: sendNativeTokenAmountBN,
        network,
      },
    );

    return {
      type: EDecodedTxActionType.ASSET_TRANSFER,
      data,
      assetTransfer,
    };
  }

  async buildInternalSwapAction(params: {
    swapInfo: ISwapTxInfo;
    swapData?: string;
    swapToAddress?: string;
  }) {
    const { swapData, swapInfo, swapToAddress } = params;
    const swapSendToken = swapInfo.sender.token;
    const swapReceiveToken = swapInfo.receiver.token;
    const providerInfo = swapInfo.swapBuildResData.result?.info;
    const otherFeeInfos = swapInfo.swapBuildResData.result?.fee?.otherFeeInfos;
    const otherFeeInfoTransfers: IDecodedTxTransferInfo[] = [];
    const withDisplayAmount = (
      transfer: IDecodedTxTransferInfo,
      balanceMultiplier: string | undefined,
    ): IDecodedTxTransferInfo => {
      if (
        swapInfo.protocol === EProtocolOfExchange.PRIVATE_SEND ||
        !tokenRebaseUtils.isScalingBalanceMultiplier(balanceMultiplier)
      ) {
        return transfer;
      }
      return {
        ...transfer,
        amount: tokenRebaseUtils.applyBalanceMultiplier({
          amount: transfer.amount,
          balanceMultiplier,
        }),
        balanceMultiplier,
      };
    };

    const transfers: IDecodedTxTransferInfo[] = [
      {
        from: swapInfo.accountAddress,
        to: '',
        tokenIdOnNetwork: swapSendToken.contractAddress,
        icon: swapSendToken.logoURI ?? '',
        name: swapSendToken.name ?? '',
        symbol: swapSendToken.symbol,
        amount: swapInfo.sender.amount,
        isNFT: false,
        isNative: swapSendToken.isNative,
        networkId: swapInfo.sender.accountInfo.networkId,
        price: swapSendToken.price,
      },
      {
        from: '',
        to: swapInfo.receivingAddress,
        tokenIdOnNetwork: swapReceiveToken.contractAddress,
        icon: swapReceiveToken.logoURI ?? '',
        name: swapReceiveToken.name ?? '',
        symbol: swapReceiveToken.symbol,
        amount: swapInfo.receiver.amount,
        isNFT: false,
        isNative: swapReceiveToken.isNative,
        networkId: swapInfo.receiver.accountInfo.networkId,
        price: swapReceiveToken.price,
      },
    ];

    if (otherFeeInfos) {
      otherFeeInfos.forEach((feeInfo) => {
        if (
          equalTokenNoCaseSensitive({
            token1: feeInfo.token,
            token2: swapSendToken,
          })
        ) {
          transfers[0].amount = new BigNumber(transfers[0].amount)
            .plus(feeInfo.amount)
            .toFixed();
        } else {
          otherFeeInfoTransfers.push(
            withDisplayAmount(
              {
                from: swapInfo.accountAddress,
                to: '',
                tokenIdOnNetwork: feeInfo.token.contractAddress,
                icon: feeInfo.token.logoURI ?? '',
                name: feeInfo.token.name ?? '',
                symbol: feeInfo.token.symbol,
                amount: feeInfo.amount,
                isNFT: false,
                isNative: feeInfo.token.isNative,
                networkId: swapInfo.sender.accountInfo.networkId,
                price: feeInfo.token.price,
              },
              feeInfo.token.balanceMultiplier,
            ),
          );
        }
      });
    }

    const action = await this.buildTxTransferAssetAction({
      from: swapInfo.accountAddress,
      to: swapToAddress ?? '',
      data: swapData,
      application: providerInfo
        ? {
            name: providerInfo.providerName,
            icon: providerInfo.providerLogo ?? '',
          }
        : undefined,
      isInternalSwap: true,
      swapReceivedAddress: swapInfo.receivingAddress,
      swapReceivedNetworkId: swapInfo.receiver.token.networkId,
      transfers: [
        ...otherFeeInfoTransfers,
        withDisplayAmount(transfers[0], swapSendToken.balanceMultiplier),
        withDisplayAmount(transfers[1], swapReceiveToken.balanceMultiplier),
      ],
    });
    return action;
  }

  async buildInternalStakingAction(params: {
    accountAddress: string;
    stakingToAddress?: string;
    stakingInfo: IStakingInfo;
    stakingData?: string;
  }) {
    const { stakingInfo, stakingData, accountAddress, stakingToAddress } =
      params;
    const { protocol, protocolLogoURI, send, receive } = stakingInfo;

    const transfers: IDecodedTxTransferInfo[] = [
      send && {
        from: accountAddress,
        to: '',
        tokenIdOnNetwork: send.token.address,
        icon: send.token.logoURI ?? '',
        name: send.token.name ?? '',
        symbol: send.token.symbol,
        amount: send.amount,
        isNFT: false,
        isNative: send.token.isNative,
      },
      receive && {
        from: '',
        to: accountAddress,
        tokenIdOnNetwork: receive.token.address,
        icon: receive.token.logoURI ?? '',
        name: receive.token.name ?? '',
        symbol: receive.token.symbol,
        amount: receive.amount,
        isNFT: false,
        isNative: receive.token.isNative,
      },
    ].filter(Boolean);

    const action = await this.buildTxTransferAssetAction({
      from: accountAddress,
      to: stakingToAddress ?? '',
      data: stakingData,
      application: {
        name: protocol,
        icon: protocolLogoURI ?? '',
      },
      isInternalStaking: true,
      internalStakingLabel: getStakingActionLabel({ stakingInfo }),
      transfers,
    });
    return action;
  }

  getTxDiagnosticContext(unsignedTx: IUnsignedTxPro) {
    return unsignedTx.solanaTxDiagnostic;
  }

  // DO NOT override this method
  async signTransaction(params: ISignTransactionParams): Promise<ISignedTxPro> {
    const { unsignedTx } = params;
    params.signOnly = params.signOnly ?? true;
    const signedTx = await this.keyring.signTransaction(params);
    return {
      ...signedTx,
      encodedTx: signedTx.encodedTx ?? unsignedTx.encodedTx,
    };
  }

  // TODO resetCache after dbAccount and network DB updated
  // TODO add memo
  async getAccount({
    dbAccount,
  }: {
    dbAccount?: IDBAccount;
  } = {}): Promise<INetworkAccount> {
    let account: IDBAccount | undefined = dbAccount;
    if (!account || account?.id !== this.accountId) {
      account = await this.backgroundApi.serviceAccount.getDBAccount({
        accountId: this.accountId,
      });
    }

    if (
      !accountUtils.isAccountCompatibleWithNetwork({
        account,
        networkId: this.networkId,
      })
    ) {
      throw new OneKeyLocalError(
        `account impl not matched to network: ${
          this.networkId
        } ${account.id?.slice(0, 30)}`,
      );
    }

    const networkInfo = await this.getNetworkInfo();

    const externalAccount = account as IDBExternalAccount;
    let externalAccountAddress = '';
    if (externalAccount.connectedAddresses) {
      const buildExternalAccountAddress = ({
        key,
        fallbackIndex,
      }: {
        key: string;
        fallbackIndex: number;
      }) => {
        if (!key) {
          return '';
        }
        const index = externalAccount.selectedAddress?.[key] ?? fallbackIndex;
        const addresses =
          externalAccount.connectedAddresses?.[key]
            ?.split(',')
            .filter(Boolean) || [];
        return addresses?.[index] || addresses?.[fallbackIndex] || '';
      };

      externalAccountAddress = buildExternalAccountAddress({
        key: this.networkId,
        fallbackIndex: -1,
      });

      if (!externalAccountAddress) {
        const impl = await this.getNetworkImpl();

        externalAccountAddress = buildExternalAccountAddress({
          key: impl,
          fallbackIndex: 0,
        });
      }
      if (!externalAccountAddress) {
        externalAccountAddress = buildExternalAccountAddress({
          key: this.networkId,
          fallbackIndex: 0,
        });
      }
    }

    const addressDetail = await this.buildAccountAddressDetail({
      networkInfo,
      account,
      networkId: this.networkId,
      externalAccountAddress,
    });

    // always use addressDetail.address as account.address, which is normalized and validated
    const address = addressDetail?.address || '';

    if (
      (!address && !addressDetail.allowEmptyAddress) ||
      !addressDetail.isValid
    ) {
      throw new OneKeyLocalError(
        'VaultBase.getAccount ERROR: address is invalid',
      );
    }

    return {
      ...account,
      addressDetail,
      address,
    };
  }

  async getAccountAddress() {
    return (await this.getAccount()).address;
  }

  async getAccountPath() {
    return (await this.getAccount()).path;
  }

  async getAccountXpub({
    dbAccount,
  }: {
    dbAccount?: IDBAccount;
  } = {}): Promise<string | undefined> {
    const networkAccount = await this.getAccount({ dbAccount });

    return this.getXpubFromAccount(networkAccount);
  }

  async fillTokensDetails({
    tokensDetails,
  }: {
    tokensDetails: IFetchTokenDetailItem[];
  }) {
    return Promise.resolve(tokensDetails);
  }

  async fillAccountDetails({
    accountDetails,
  }: {
    accountDetails: IFetchAccountDetailsResp;
  }) {
    return Promise.resolve(accountDetails);
  }

  async canAccelerateTx({
    encodedTx,
    txId,
  }: {
    encodedTx: IEncodedTx;
    txId: string;
  }): Promise<boolean> {
    return true;
  }

  async buildReplaceEncodedTx({
    decodedTx,
    replaceType,
  }: {
    decodedTx: IDecodedTx;
    replaceType: EReplaceTxType;
  }) {
    return Promise.resolve(decodedTx.encodedTx);
  }

  async attachFeeInfoToDAppEncodedTx(params: {
    encodedTx: IEncodedTx;
    feeInfo: IFeeInfoUnit;
  }): Promise<IEncodedTx> {
    return Promise.resolve(params.encodedTx);
  }

  async activateToken(params: { token: IAccountToken }): Promise<{
    token?: IAccountToken;
    isActivated: boolean;
  }> {
    throw new NotImplemented();
  }

  async getAddressType({ address }: { address: string }): Promise<{
    typeKey?: MessageDescriptor['id'];
    type?: string;
  }> {
    return Promise.resolve({});
  }

  // Staking / Swap
  buildInternalDappEncodedTx(
    params: IInternalDappTxParams,
  ): Promise<IEncodedTx> {
    return Promise.resolve(params.internalDappTx as IEncodedTx);
  }

  // Api Request
  async fetchAccountDetails(
    params: IFetchServerAccountDetailsParams,
  ): Promise<IFetchServerAccountDetailsResponse> {
    const isCustomNetwork =
      await this.backgroundApi.serviceNetwork.isCustomNetwork({
        networkId: this.networkId,
      });
    if (isCustomNetwork) {
      return this.fetchAccountDetailsByRpc(params);
    }
    return this.fetchAccountDetailsByApi(params);
  }

  async fetchAccountDetailsByApi(
    params: IFetchServerAccountDetailsParams,
  ): Promise<IFetchServerAccountDetailsResponse> {
    const queryParams = {
      ...omit(params, ['accountId', 'signal', 'queryByAddressOnly']),
    };

    const client = await this.backgroundApi.serviceAccountProfile.getClient(
      EServiceEndpointEnum.Wallet,
    );
    const resp = await client.get<{
      data: IFetchAccountDetailsResp;
    }>(
      `/wallet/v1/account/get-account?${qs.stringify(
        omitBy(queryParams, isNil),
      )}`,
      {
        headers:
          await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
            accountId: params.accountId,
          }),
        signal: params.signal,
      },
    );

    return resp;
  }

  async fetchAccountDetailsByRpc(
    params: IFetchServerAccountDetailsParams,
  ): Promise<IFetchServerAccountDetailsResponse> {
    throw new NotImplemented();
  }

  /**
   * Optional non-persistent overlay hook called by `ServiceToken` AFTER public
   * token data has been persisted to `simpleDb.localTokens`. Used by privacy
   * chains (e.g. Starknet STRK20) so decrypted private balances only enter the
   * session-scoped display response and never hit unencrypted disk caches.
   */
  overlaySessionTokenListResponse?(
    response: IFetchServerTokenListResponse,
    params: IFetchServerTokenListParams,
  ): Promise<void>;

  async fetchTokenList(
    params: IFetchServerTokenListParams,
  ): Promise<IFetchServerTokenListResponse> {
    const isCustomNetwork =
      await this.backgroundApi.serviceNetwork.isCustomNetwork({
        networkId: this.networkId,
      });
    if (isCustomNetwork) {
      return this.fetchTokenListByRpc(params);
    }
    return this.fetchTokenListByApi(params);
  }

  async fetchTokenListByApi(
    params: IFetchServerTokenListParams,
  ): Promise<IFetchServerTokenListResponse> {
    const { serviceToken, serviceAccountProfile } = this.backgroundApi;
    const { requestApiParams, flag, signal, accountId, requestCurrency } =
      params;
    if (requestApiParams.contractList) {
      requestApiParams.contractList = requestApiParams.contractList.filter(
        (contract): contract is string =>
          contract !== null && typeof contract === 'string',
      );
    }
    const client = await serviceToken.getClient(EServiceEndpointEnum.Wallet);
    const walletTypeHeader = await serviceAccountProfile._getWalletTypeHeader({
      accountId,
    });
    const headers: Record<string, string> = {
      ...walletTypeHeader,
      ...(requestCurrency
        ? { 'x-onekey-request-currency': requestCurrency }
        : {}),
    };
    const resp = await client.post<{
      data: IFetchAccountTokensResp;
    }>(`/wallet/v1/account/token/list?flag=${flag || ''}`, requestApiParams, {
      signal,
      headers,
    });
    tokenRebaseUtils.normalizeAccountTokensRespBalanceMultiplier(
      resp.data.data,
    );
    return resp;
  }

  async fetchTokenListByRpc(
    params: IFetchServerTokenListParams,
  ): Promise<IFetchServerTokenListResponse> {
    throw new NotImplemented();
  }

  async estimateFee(
    params: IEstimateGasParams,
  ): Promise<IServerEstimateFeeResponse> {
    const isCustomNetwork =
      await this.backgroundApi.serviceNetwork.isCustomNetwork({
        networkId: this.networkId,
      });
    if (isCustomNetwork) {
      return this.estimateFeeByRpc(params);
    }
    return this.estimateFeeByApi(params);
  }

  async estimateFeeByApi(
    params: IEstimateGasParams,
  ): Promise<IServerEstimateFeeResponse> {
    const { accountId, ...rest } = params;
    const client = await this.backgroundApi.serviceGas.getClient(
      EServiceEndpointEnum.Wallet,
    );
    const resp = await client.post<{ data: IEstimateGasResp }>(
      '/wallet/v1/account/estimate-fee',
      rest,
      {
        // Wallet-type header plus the OneKey ID login token: the Gas Account
        // quote is bound to the member identity the BFF resolves from it.
        headers:
          await this.backgroundApi.serviceGas.getGasAccountRequestHeaders({
            accountId,
          }),
      },
    );
    return resp;
  }

  async estimateFeeByRpc(
    params: IEstimateGasParams,
  ): Promise<IServerEstimateFeeResponse> {
    throw new NotImplemented();
  }

  async fetchAccountHistoryDetail(
    params: IServerFetchAccountHistoryDetailParams,
  ): Promise<IServerFetchAccountHistoryDetailResp> {
    const isCustomNetwork =
      await this.backgroundApi.serviceNetwork.isCustomNetwork({
        networkId: this.networkId,
      });
    if (isCustomNetwork) {
      return this.fetchAccountHistoryDetailByRpc(params);
    }
    return this.fetchAccountHistoryDetailByApi(params);
  }

  async fetchAccountHistoryDetailByApi(
    params: IServerFetchAccountHistoryDetailParams,
  ): Promise<IServerFetchAccountHistoryDetailResp> {
    // Client-side-only fields; the backend never needs them.
    const {
      accountId,
      withUTXOs: _withUTXOs,
      privacyChainPoolId: _privacyChainPoolId,
      requestCurrency,
      ...rest
    } = params;
    const client = await this.backgroundApi.serviceGas.getClient(
      EServiceEndpointEnum.Wallet,
    );
    // POST so array params (btc find-address accountAddressArray) travel
    // in the JSON body; the server accepts POST on this endpoint.
    const resp = await client.post<{ data: IFetchHistoryTxDetailsResp }>(
      '/wallet/v1/account/history/detail',
      rest,
      {
        headers: {
          ...(requestCurrency
            ? { 'x-onekey-request-currency': requestCurrency }
            : {}),
          ...(await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader(
            {
              accountId,
            },
          )),
          // Authenticate this request only so the server can attach per-user
          // KYT risk data, without authenticating the whole shared wallet client.
          // Watch-only accounts are excluded from KYT: withhold the token so the
          // server never enrols their addresses (no queue / no data / no push).
          ...(accountUtils.isWatchingAccount({ accountId })
            ? {}
            : await this.backgroundApi.serviceGas.getOneKeyIdAuthHeaders()),
        },
      },
    );
    return resp;
  }

  async fetchAccountHistoryDetailByRpc(
    params: IServerFetchAccountHistoryDetailParams,
  ): Promise<IServerFetchAccountHistoryDetailResp> {
    throw new NotImplemented();
  }

  async buildOkxSwapEncodedTx(
    params: IBuildOkxSwapEncodedTxParams,
  ): Promise<IEncodedTx> {
    throw new NotImplemented();
  }

  async buildLiquidMeshSwapEncodedTx(
    params: IBuildLMSwapEncodedTxParams,
  ): Promise<IEncodedTx> {
    throw new NotImplemented();
  }

  async verifyTxId(params: {
    txid: string;
    signedTx: ISignedTxPro;
  }): Promise<boolean> {
    return Promise.resolve(true);
  }

  async getPendingTxsToUpdate({
    pendingTxs,
  }: {
    pendingTxs: IAccountHistoryTx[];
  }): Promise<IAccountHistoryTx[]> {
    return Promise.resolve([]);
  }

  // Override in chain vaults where a broadcast tx can expire without ever
  // landing (e.g. Solana blockhash expiry): return the pending txs that the
  // chain will never confirm so history marks them dropped instead of
  // keeping them in the pending bucket until the user clears them.
  async getDroppedPendingTxs({
    pendingTxs,
  }: {
    pendingTxs: IAccountHistoryTx[];
  }): Promise<IAccountHistoryTx[]> {
    return Promise.resolve([]);
  }

  async checkTxSpeedUpStateEnabled({
    historyTx,
  }: {
    historyTx: IAccountHistoryTx;
  }): Promise<boolean> {
    return Promise.resolve(false);
  }

  async afterSendTxAction(params: IAfterSendTxActionParams) {
    throw new NotImplemented();
  }

  async getAddressEncoding(): Promise<EAddressEncodings | undefined> {
    return undefined;
  }

  async checkShouldRetryBroadcastTx(
    error: FailedAttemptError,
  ): Promise<boolean> {
    return Promise.resolve(false);
  }
}
