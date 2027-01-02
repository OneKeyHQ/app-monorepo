/* cspell:ignore Infini */
import axios from 'axios';
import BigNumber from 'bignumber.js';
import { cloneDeep, isEqual, isNil, isNumber, max, uniqBy } from 'lodash';
import pLimit from 'p-limit';
import pRetry from 'p-retry';

import type { IEncodedTxEvm } from '@onekeyhq/core/src/chains/evm/types';
import type { IEncodedTxTron } from '@onekeyhq/core/src/chains/tron/types';
import type {
  IEncodedTx,
  ISignedTxPro,
  IUnsignedMessage,
  IUnsignedTxPro,
} from '@onekeyhq/core/src/types';
import type { IAxiosResponse } from '@onekeyhq/shared/src/appApiClient/appApiClient';
import { getPbkdf2KdfParamsForNonDbTxNoCache } from '@onekeyhq/shared/src/appCrypto/modules/pbkdf2';
import {
  backgroundClass,
  backgroundMethod,
  toastIfError,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import {
  HISTORY_CONSTS,
  IMPL_TON,
  SEND_TX_SERVER_ERROR_CODES,
} from '@onekeyhq/shared/src/engine/engineConsts';
import {
  InfiniReplacementExpiredError,
  InfiniReplacementUnavailableError,
  InvoiceExpiredError,
  JsonRPCResponseError,
  NotImplemented,
  OneKeyInternalError,
  OneKeyLocalError,
  OneKeyServerApiError,
  PendingQueueTooLong,
  ReplaceTxNonceConsumedError,
} from '@onekeyhq/shared/src/errors';
import {
  createSwapReviewQuoteExpiredError,
  createSwapReviewSigningFailure,
  isLocallyCreatedSwapReviewQuoteExpiredError,
  isLocallyCreatedSwapReviewSigningFailure,
  sanitizeSwapReviewQuoteExpiredError,
} from '@onekeyhq/shared/src/errors/swapReviewQuoteExpired';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { withBroadcastTxContext } from '@onekeyhq/shared/src/errors/utils/broadcastTxErrorUtils';
import { isExternalWalletRejection } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import {
  GasAccountSubmitCancelledError,
  MAX_GAS_ACCOUNT_RETRY_ATTEMPTS,
  abortableWait,
  getGasAccountErrorCode,
  getGasAccountRetryAfterSec,
  isGasAccountSubmitCancelledError,
  shouldDeepRetryGasAccount,
} from '@onekeyhq/shared/src/errors/utils/gasAccountErrorUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  type IMigrationReconciliationStage,
  buildKeylessMigrationLogError,
} from '@onekeyhq/shared/src/logger/scopes/wallet/scenes/keylessMigration';
import {
  createSolanaTxDiagnosticContext,
  logSolanaTxDiagnostic,
} from '@onekeyhq/shared/src/logger/solanaTxDiagnostics';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import bulkSendUtils from '@onekeyhq/shared/src/utils/bulkSendUtils';
import cacheUtils from '@onekeyhq/shared/src/utils/cacheUtils';
import { assertNoHardwareCloudSyncSigningRequest } from '@onekeyhq/shared/src/utils/hardwareCloudSyncGuards';
import { getValidUnsignedMessage } from '@onekeyhq/shared/src/utils/messageUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  isPrimeInfiniPaymentExplicitlyFailedSnapshot,
  isPrimeInfiniPaymentPreBroadcastSnapshotSendable,
  isSamePrimeInfiniNetworkAddress,
  isValidPrimeInfiniPaymentContract,
} from '@onekeyhq/shared/src/utils/primeInfiniPaymentCacheUtils';
import {
  createPrimeInfiniPaymentValidationError,
  getPrimeInfiniPaymentValidationFailure,
} from '@onekeyhq/shared/src/utils/primeInfiniPaymentValidation';
import { hasUnconfirmedPrimeInfiniPaymentWarnings } from '@onekeyhq/shared/src/utils/primeInfiniPaymentWarnings';
import { getSolanaDiagnosticError } from '@onekeyhq/shared/src/utils/solanaTxDiagnostics';
import { isXmrSwapNetwork } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type {
  ISendSelectedFeeInfo,
  ITronResourceRentalInfo,
} from '@onekeyhq/shared/types/fee';
import {
  EOnChainHistoryTxStatus,
  EOnChainHistoryTxType,
  type IAccountHistoryTx,
} from '@onekeyhq/shared/types/history';
import type { IPrimeInfiniBeforeBroadcastAction } from '@onekeyhq/shared/types/prime/primeTypes';
import type { ESendPreCheckTimingEnum } from '@onekeyhq/shared/types/send';
import { EReasonForNeedPassword } from '@onekeyhq/shared/types/setting';
import type { IParseTransactionResp } from '@onekeyhq/shared/types/signatureConfirm';
import type { IFetchTokenDetailItem } from '@onekeyhq/shared/types/token';
import {
  EDecodedTxActionType,
  EDecodedTxStatus,
  EReplaceTxType,
} from '@onekeyhq/shared/types/tx';
import type {
  IDecodedTx,
  IReplaceTxInfo,
  ISendTxBaseParams,
  ISendTxOnSuccessData,
} from '@onekeyhq/shared/types/tx';

import { vaultFactory } from '../vaults/factory';
import {
  isLocalWalletNetwork,
  isStarknetPrivateTransaction,
} from '../vaults/localWallet/isLocalWalletNetwork';
import {
  EEarlierBroadcastAttempt,
  ESignedTxBroadcastStatus,
} from '../vaults/types';

import ServiceBase from './ServiceBase';
import {
  buildStageConfirmContentForMessage,
  buildStageConfirmContentForSignTx,
} from './ServiceHardwareUI/deviceStageConfirmUtils';
import {
  MigrationInterrupted,
  checkMigrationSend,
  markMigrationUncertain,
  willBroadcastMigration,
} from './ServiceKeylessMigration/migrationSendGuard';

import type { IBroadcastRecord } from '../dbs/simple/entity/SimpleDbEntityBroadcastRecords';
import type {
  IBatchSignTransactionParamsBase,
  IBroadcastTransactionParams,
  IBuildDecodedTxParams,
  IBuildUnsignedTxParams,
  IExternalSignGuard,
  INativeAmountInfo,
  IPreCheckFeeInfoParams,
  ISignTransactionParams,
  ISignTransactionParamsBase,
  ISignTransactionPrefetchedCredentials,
  ITokenApproveInfo,
  ITransferInfo,
  IUpdateUnsignedTxParams,
} from '../vaults/types';

interface ISignMessageOptions {
  unsignedMessage?: IUnsignedMessage;
  networkId: string;
  accountId: string;
  useNonBlockingKdf?: boolean;
}

type IBatchSignedTx = ISignedTxPro & {
  primeInfiniPayment?: IPrimeInfiniBeforeBroadcastAction;
};

const TWAP_WRAP_ADMISSION_REFUSALS = new Set<number>([
  SEND_TX_SERVER_ERROR_CODES.INSUFFICIENT_BALANCE,
  SEND_TX_SERVER_ERROR_CODES.INTRINSIC_GAS_TOO_LOW,
  SEND_TX_SERVER_ERROR_CODES.BAD_SIGNATURE,
  SEND_TX_SERVER_ERROR_CODES.MAX_FEE_BELOW_BASE_FEE,
  SEND_TX_SERVER_ERROR_CODES.INSUFFICIENT_FUNDS,
]);

function getSendServerErrorCode(error: unknown) {
  if (
    error &&
    typeof error === 'object' &&
    'className' in error &&
    error.className === EOneKeyErrorClassNames.OneKeyServerApiError &&
    'code' in error &&
    typeof error.code === 'number'
  ) {
    return error.code;
  }
  return undefined;
}

// A tx that batchSignAndSendTransaction broadcast under a sentTxsTrackingId.
// 'broadcasted' keeps what was actually broadcast until the decode/history
// steps finish, so a retry can finish them without broadcasting again.
// 'recorded' keeps the returned result, so a retry whose earlier response
// was lost (or whose caller failed afterwards) still gets it.
type IBatchBroadcastedTx =
  | { status: 'recorded'; returnedData: ISendTxOnSuccessData | undefined }
  | {
      status: 'broadcasted';
      signedTx: IBatchSignedTx;
      unsignedTx: IUnsignedTxPro;
      feeInfo: ISendSelectedFeeInfo | undefined;
    };

// Holds a batch tx to what the caller's confirmation showed
// (`replayOnlyTxUuids`). A tx left out as already broadcast that nothing
// here can replay would be signed or sent again, for recipients and an
// amount the user did not confirm. A tx shown as a payment that is on the
// network already would only be recorded, so less would be paid than the
// user confirmed. Either way the caller has to show the send again.
function assertBatchTxMatchesConfirmation({
  txUuid,
  replayOnlyTxUuids,
  isReplayOnly,
}: {
  txUuid: string | undefined;
  replayOnlyTxUuids: string[] | undefined;
  isReplayOnly: boolean;
}) {
  if (!replayOnlyTxUuids || !txUuid) {
    return;
  }
  if (replayOnlyTxUuids.includes(txUuid) !== isReplayOnly) {
    throw new OneKeyLocalError({
      message:
        'The transactions this confirmation covers have changed since it was shown. Review the transfer again before confirming.',
    });
  }
}

// The tx on the wire is the stored payload, not what the caller holds now,
// so the decode, the local history and the pending nonce must describe it.
const withSignedTxPayload = (
  unsignedTx: IUnsignedTxPro,
  signedTx: ISignedTxPro,
): IUnsignedTxPro => {
  const { encodedTx } = signedTx;
  if (!encodedTx) {
    return unsignedTx;
  }
  // Preserve in-memory clear privacy intent (`amount`, `recipient`, `tokenAddress`)
  // when replaying a persisted broadcast record whose `encodedTx.privacy` was
  // redacted before writing to disk.
  let mergedEncodedTx = encodedTx;
  if (
    typeof encodedTx === 'object' &&
    encodedTx !== null &&
    !Array.isArray(encodedTx) &&
    typeof unsignedTx.encodedTx === 'object' &&
    unsignedTx.encodedTx !== null &&
    !Array.isArray(unsignedTx.encodedTx)
  ) {
    const storedPrivacy = (encodedTx as { privacy?: Record<string, unknown> })
      .privacy;
    const memoryPrivacy = (
      unsignedTx.encodedTx as { privacy?: Record<string, unknown> }
    ).privacy;
    if (
      storedPrivacy &&
      memoryPrivacy &&
      storedPrivacy.kind === memoryPrivacy.kind &&
      storedPrivacy.poolAddress === memoryPrivacy.poolAddress
    ) {
      mergedEncodedTx = {
        ...encodedTx,
        privacy: {
          ...storedPrivacy,
          ...(storedPrivacy.tokenAddress === undefined &&
          memoryPrivacy.tokenAddress !== undefined
            ? { tokenAddress: memoryPrivacy.tokenAddress }
            : {}),
          ...(storedPrivacy.amount === undefined &&
          memoryPrivacy.amount !== undefined
            ? { amount: memoryPrivacy.amount }
            : {}),
          ...(storedPrivacy.recipient === undefined &&
          memoryPrivacy.recipient !== undefined
            ? { recipient: memoryPrivacy.recipient }
            : {}),
        },
      } as IEncodedTx;
    }
  }
  const nonce = new BigNumber(
    (typeof mergedEncodedTx === 'object'
      ? (mergedEncodedTx as { nonce?: number | string }).nonce
      : undefined) ?? NaN,
  );
  return {
    ...unsignedTx,
    encodedTx: mergedEncodedTx,
    ...(nonce.isInteger() ? { nonce: nonce.toNumber() } : {}),
  };
};

// False for flows that bind their own pre-broadcast step to the payload
// (Prime Infini payment, WalletConnect Pay, replace-by-nonce): they pin the
// nonce themselves and keep signing again on a retry.
const canRebroadcastStoredPayload = ({
  beforeBroadcastAction,
  wcPayPreBroadcastRecord,
  replaceTxInfo,
}: Pick<
  IBatchSignTransactionParamsBase,
  'beforeBroadcastAction' | 'wcPayPreBroadcastRecord' | 'replaceTxInfo'
>) => !beforeBroadcastAction && !wcPayPreBroadcastRecord && !replaceTxInfo;

const assertAccountCanSign = (accountId: string) => {
  if (accountUtils.isWatchingAccount({ accountId })) {
    throw new OneKeyInternalError(
      appLocale.intl.formatMessage({
        id: ETranslations.wallet_error_trade_with_watched_account,
      }),
    );
  }
};

type ISolanaSendDiagnosticState = {
  context?: IUnsignedTxPro['solanaTxDiagnostic'];
  attempts: number;
  status: 'succeeded' | 'failed' | 'skipped' | 'cancelled';
  reason?: 'signOnly' | 'externalAccount' | 'alwaysSignOnlySendTx';
};

type ISendSubmission = {
  diagnosticState: ISolanaSendDiagnosticState;
  twapWrapDispatch?: IBroadcastTransactionParams['twapWrapDispatch'];
  recordTwapCancel?: (txId: string) => Promise<void>;
};

// Request-local in the background. A vault that sends independently leaves
// this unset, so its failure still needs a chain verdict.
export type IMigrationBroadcastContext = {
  migrationAttempt?: { dispatched?: boolean };
};

@backgroundClass()
class ServiceSend extends ServiceBase {
  // Only a local preflight error or the first Wallet refusal can allow a
  // same-payload retry. Never trust this permission from a remote error.
  private readonly wrapRelayErrors = new WeakSet<object>();

  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  // submitId → AbortController for in-flight 90212 retry loops. Registered
  // when `signAndSendTransaction` enters the gas-account retry branch and
  // cleared in its `finally`. UI calls `abortGasAccountSubmit` to break the
  // loop when the user cancels the confirm screen.
  private gasAccountSubmitAborters: Map<string, AbortController> = new Map();

  // sentTxsTrackingId → (tx uuid → broadcast record). Held in the background
  // so retries from the same confirm screen see it on every runtime. The UI
  // never clears its entry, hence the bound.
  private batchBroadcastedTxs = new cacheUtils.LRUCache<
    string,
    Map<string, IBatchBroadcastedTx>
  >({
    max: 50,
    ttl: timerUtils.getTimeDurationMs({ day: 1 }),
  });

  // Txs already broadcast under a tracking id, for UIs that must know which
  // txs of a failed batch went out (they cannot see this map on split
  // runtimes). `recorded: false` still needs a retry to finish its history.
  // `uuids` are the batch's own txs: the persisted records also know the
  // ones this map does not (signed under another tracking id, or before a
  // background restart). `isAmbiguous` marks a tx that left the device with
  // no verdict: it is neither sent nor unsent, and the caller must keep it
  // as it is, because a rebuilt tx with a new uuid would pay a second time
  // if the first one landed (OK-67090).
  // With `networkId` and `accountId` a persisted record is settled against
  // the chain the way a retry settles it before signing, so the caller shows
  // what a retry will do: a payload that landed is reported as sent, and one
  // the chain ruled out as `isRuledOut`, which a retry signs again. A failed
  // chain lookup leaves the record as the device has it.
  @backgroundMethod()
  async getBatchBroadcastedTxUuids({
    sentTxsTrackingId,
    uuids,
    networkId,
    accountId,
  }: {
    sentTxsTrackingId: string;
    uuids?: string[];
    networkId?: string;
    accountId?: string;
  }): Promise<
    Array<{
      uuid: string;
      recorded: boolean;
      isAmbiguous?: boolean;
      isRuledOut?: boolean;
    }>
  > {
    const broadcastedTxs = this.batchBroadcastedTxs.get(sentTxsTrackingId);
    const result: Array<{
      uuid: string;
      recorded: boolean;
      isAmbiguous?: boolean;
      isRuledOut?: boolean;
    }> = Array.from(broadcastedTxs?.entries() ?? [], ([uuid, tx]) => ({
      uuid,
      recorded: tx.status === 'recorded',
    }));
    for (const uuid of uuids ?? []) {
      if (!broadcastedTxs?.has(uuid)) {
        const storedRecord = await this.broadcastRecords.getRecord(uuid);
        if (storedRecord) {
          let record: IBroadcastRecord | undefined = storedRecord;
          if (networkId && accountId) {
            try {
              record = await this.resolveBroadcastRecord({
                uuid,
                vault: await vaultFactory.getVault({ networkId, accountId }),
              });
            } catch {
              // No verdict from the chain: the stored record stands
            }
          }
          if (!record) {
            result.push({ uuid, recorded: false, isRuledOut: true });
          } else if (record.isBroadcast) {
            result.push({ uuid, recorded: record.isSettled });
          } else {
            result.push({ uuid, recorded: false, isAmbiguous: true });
          }
        }
      }
    }
    return result;
  }

  private getBatchBroadcastedTxs(sentTxsTrackingId: string) {
    let broadcastedTxs = this.batchBroadcastedTxs.get(sentTxsTrackingId);
    if (!broadcastedTxs) {
      broadcastedTxs = new Map();
      this.batchBroadcastedTxs.set(sentTxsTrackingId, broadcastedTxs);
    }
    return broadcastedTxs;
  }

  private async getPrimeInfiniReplacementContext({
    accountId,
    networkId,
    replaceTxInfo,
    unsignedTxs,
  }: ISendTxBaseParams & {
    replaceTxInfo?: IReplaceTxInfo;
    unsignedTxs: IUnsignedTxPro[];
  }) {
    if (
      replaceTxInfo?.replaceType !== EReplaceTxType.SpeedUp ||
      !networkUtils.isEvmNetwork({ networkId })
    ) {
      return undefined;
    }
    const unavailable = () => new InfiniReplacementUnavailableError();
    if (
      await this.backgroundApi.simpleDb.prime.isInfiniReplacementBlocked({
        accountId,
        networkId,
        historyId: replaceTxInfo.replaceHistoryId,
      })
    )
      throw unavailable();
    const historyTx =
      await this.backgroundApi.serviceHistory.getLocalHistoryTxById({
        accountId,
        networkId,
        historyId: replaceTxInfo.replaceHistoryId,
      });
    if (!historyTx) {
      // Decode the actual candidate only to classify the missing binding, never
      // as a substitute for the original nonce/payload verification.
      const vault = await vaultFactory.getVault({ accountId, networkId });
      const accountAddress =
        await this.backgroundApi.serviceAccount.getAccountAddressForApi({
          accountId,
          networkId,
        });
      if (!unsignedTxs.length) throw unavailable();
      for (const unsignedTx of unsignedTxs) {
        const decodedTx = await vault.buildDecodedTx({ unsignedTx });
        const action = decodedTx.actions[0];
        const transfer = action?.assetTransfer?.sends[0];
        if (
          decodedTx.networkId !== networkId ||
          decodedTx.accountId !== accountId ||
          !isSamePrimeInfiniNetworkAddress({
            networkId,
            first: decodedTx.signer,
            second: accountAddress,
          }) ||
          decodedTx.actions.length !== 1 ||
          action.type !== EDecodedTxActionType.ASSET_TRANSFER ||
          action.assetTransfer?.sends.length !== 1 ||
          !transfer ||
          typeof transfer.tokenIdOnNetwork !== 'string' ||
          !transfer.to ||
          !transfer.from ||
          !new BigNumber(transfer.amount).isFinite()
        )
          throw unavailable();
        const session =
          await this.backgroundApi.simpleDb.prime.findInfiniPaymentForTransfer({
            transferClaim: {
              accountId,
              networkId,
              accountAddress,
              fromAddress: transfer.from,
              toAddress: transfer.to,
              contractAddress: transfer.tokenIdOnNetwork,
              amount: transfer.amount,
            },
          });
        if (session) throw unavailable();
      }
      return undefined;
    }
    // A speed-up of a cancel still sends zero to self, not the invoice.
    if (historyTx.replacedType === EReplaceTxType.Cancel) {
      return undefined;
    }
    let action = historyTx.primeInfiniPayment;
    if (!action) {
      const transfer = historyTx.decodedTx.actions[0]?.assetTransfer?.sends[0];
      if (
        transfer &&
        historyTx.decodedTx.actions.length === 1 &&
        typeof transfer.tokenIdOnNetwork === 'string'
      ) {
        const session =
          await this.backgroundApi.simpleDb.prime.findInfiniPaymentForTransfer({
            transferClaim: {
              networkId,
              accountId,
              accountAddress: historyTx.decodedTx.signer,
              fromAddress: transfer.from,
              toAddress: transfer.to,
              contractAddress: transfer.tokenIdOnNetwork,
              amount: transfer.amount,
            },
          });
        if (session) {
          action = {
            type: 'primeInfiniPayment',
            paymentCacheKey: session.paymentCacheKey,
          };
        }
      }
    }
    if (!action) return undefined;
    if (
      historyTx.id !== replaceTxInfo.replaceHistoryId ||
      historyTx.decodedTx.networkId !== networkId ||
      historyTx.decodedTx.accountId !== accountId ||
      historyTx.decodedTx.status !== EDecodedTxStatus.Pending ||
      historyTx.replacedNextId ||
      !Number.isSafeInteger(historyTx.decodedTx.nonce) ||
      (historyTx.decodedTx.nonce ?? -1) < 0
    ) {
      throw new OneKeyLocalError({
        message: 'Infini replacement transaction is unavailable',
        autoToast: false,
      });
    }
    const originalTx: IEncodedTxEvm = historyTx.decodedTx.encodedTxEncrypted
      ? JSON.parse(
          await this.backgroundApi.servicePassword.decryptByInstanceId(
            historyTx.decodedTx.encodedTxEncrypted,
          ),
        )
      : (historyTx.decodedTx.encodedTx as IEncodedTxEvm);
    return {
      action,
      originalTx,
      nonce: historyTx.decodedTx.nonce,
      originalTxid: historyTx.decodedTx.txid,
      originalHistoryId: historyTx.id,
      originalHistoryTx: historyTx,
    };
  }

  private assertPrimeInfiniReplacementTransaction({
    originalTx,
    encodedTx,
    nonce,
    networkId,
  }: {
    originalTx: IEncodedTxEvm;
    encodedTx: IEncodedTx | null;
    nonce: number | undefined;
    networkId: string;
  }) {
    const replacement = encodedTx as IEncodedTxEvm | null;
    if (
      !originalTx ||
      !replacement ||
      nonce === undefined ||
      !new BigNumber(replacement.nonce ?? NaN).eq(nonce) ||
      !new BigNumber(originalTx.nonce ?? NaN).eq(nonce) ||
      !isSamePrimeInfiniNetworkAddress({
        networkId,
        first: originalTx.from ?? '',
        second: replacement.from ?? '',
      }) ||
      !isSamePrimeInfiniNetworkAddress({
        networkId,
        first: originalTx.to ?? '',
        second: replacement.to ?? '',
      }) ||
      !new BigNumber(originalTx.value).eq(replacement.value) ||
      (originalTx.data ?? '0x').toLowerCase() !==
        (replacement.data ?? '0x').toLowerCase()
    ) {
      throw new OneKeyLocalError({
        message:
          'Infini replacement must preserve the original transfer and nonce',
        autoToast: false,
      });
    }
  }

  // Signed txs that left this device, by unsignedTx uuid (OK-65147). The
  // UI's `successfullySentTxs` array is serialized across the bridge on
  // extension and native dual-runtime builds, so a push into it never
  // reaches the caller; this persisted record is what a retry consults, and
  // it also survives a background runtime restart.
  private get broadcastRecords() {
    return this.backgroundApi.simpleDb.broadcastRecords;
  }

  private async getExternalEarnSwapAcceptance(params: {
    uuid: string;
    accountId: string;
    networkId: string;
    expectedAccountAddress?: string;
  }) {
    const { uuid, accountId, networkId, expectedAccountAddress } = params;
    const normalize = (value: string) =>
      networkUtils.isEvmNetwork({ networkId }) ? value.toLowerCase() : value;
    const address =
      await this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      });
    if (
      !address ||
      (expectedAccountAddress !== undefined &&
        normalize(address) !== normalize(expectedAccountAddress))
    )
      return undefined;
    const fact =
      await this.backgroundApi.serviceStaking.getExternalEarnSwapAcceptance({
        uuid,
        accountId,
        networkId,
        senderAddress: address,
      });
    if (!fact) return undefined;
    const latestAddress =
      await this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      });
    if (!latestAddress || normalize(address) !== normalize(latestAddress))
      return undefined;
    const latest =
      await this.backgroundApi.serviceStaking.getExternalEarnSwapAcceptance({
        uuid,
        accountId,
        networkId,
        senderAddress: latestAddress,
      });
    if (
      !latest ||
      latest.scope !== fact.scope ||
      latest.attemptId !== fact.attemptId ||
      latest.txid !== fact.txid
    )
      return undefined;
    return { ...fact, senderAddress: address };
  }

  // Confirms broadcast acceptance only; it does not imply on-chain finality.
  @backgroundMethod()
  async getBroadcastAcceptanceFact({
    uuid,
    accountId,
    networkId,
    txid,
  }: {
    uuid: string;
    accountId: string;
    networkId: string;
    txid: string;
  }): Promise<
    | {
        status: 'accepted';
        uuid: string;
        accountId: string;
        networkId: string;
        txid: string;
      }
    | { status: 'unknown' }
  > {
    if (
      typeof uuid !== 'string' ||
      !uuid.trim() ||
      typeof accountId !== 'string' ||
      !accountId.trim() ||
      typeof networkId !== 'string' ||
      !networkId.trim() ||
      typeof txid !== 'string' ||
      !txid.trim()
    )
      return { status: 'unknown' };
    try {
      if (accountUtils.isExternalAccount({ accountId })) {
        const fact = await this.getExternalEarnSwapAcceptance({
          uuid,
          accountId,
          networkId,
        });
        const same =
          fact &&
          (networkUtils.isEvmNetwork({ networkId })
            ? fact.txid.toLowerCase() === txid.toLowerCase()
            : fact.txid === txid);
        return same
          ? { status: 'accepted', uuid, accountId, networkId, txid }
          : { status: 'unknown' };
      }
      const record = await this.broadcastRecords.getRecord(uuid);
      if (
        !record ||
        record.uuid !== uuid ||
        record.accountId !== accountId ||
        record.networkId !== networkId ||
        record.isBroadcast !== true ||
        record.signedTx?.txid !== txid
      )
        return { status: 'unknown' };
      return { status: 'accepted', uuid, accountId, networkId, txid };
    } catch {
      return { status: 'unknown' };
    }
  }

  @backgroundMethod()
  async getBroadcastAcceptanceFactByUuid({
    uuid,
    accountId,
    networkId,
  }: {
    uuid: string;
    accountId: string;
    networkId: string;
  }): Promise<
    | {
        status: 'accepted';
        uuid: string;
        accountId: string;
        networkId: string;
        txid: string;
      }
    | { status: 'unknown' }
  > {
    if (
      typeof uuid !== 'string' ||
      !uuid.trim() ||
      typeof accountId !== 'string' ||
      !accountId.trim() ||
      typeof networkId !== 'string' ||
      !networkId.trim()
    )
      return { status: 'unknown' };
    try {
      if (accountUtils.isExternalAccount({ accountId })) {
        const fact = await this.getExternalEarnSwapAcceptance({
          uuid,
          accountId,
          networkId,
        });
        return fact
          ? { status: 'accepted', uuid, accountId, networkId, txid: fact.txid }
          : { status: 'unknown' };
      }
      const record = await this.broadcastRecords.getRecord(uuid);
      const txid = record?.signedTx?.txid;
      if (
        !record ||
        record.uuid !== uuid ||
        record.accountId !== accountId ||
        record.networkId !== networkId ||
        record.isBroadcast !== true ||
        typeof txid !== 'string' ||
        !txid.trim()
      )
        return { status: 'unknown' };
      return { status: 'accepted', uuid, accountId, networkId, txid };
    } catch {
      return { status: 'unknown' };
    }
  }

  @backgroundMethod()
  async resolveBroadcastAcceptanceFactByUuid({
    uuid,
    accountId,
    networkId,
    expectedAccountAddress,
  }: {
    uuid: string;
    accountId: string;
    networkId: string;
    expectedAccountAddress?: string;
  }) {
    const log = (reason: string, error?: unknown) =>
      defaultLogger.staking.page.workflowDiagnostic(
        {
          flow: 'funding',
          step: 'resolveBroadcastAcceptance',
          attemptId: uuid,
          networkId,
          reason,
        },
        error,
      );
    const unknown = (reason: string, error?: unknown) => {
      log(reason, error);
      return { status: 'unknown' as const };
    };
    try {
      if (accountUtils.isExternalAccount({ accountId })) {
        const fact = await this.getExternalEarnSwapAcceptance({
          uuid,
          accountId,
          networkId,
          expectedAccountAddress,
        });
        if (!fact) return unknown('externalAcceptanceMissing');
        let sourceTxFailed = false;
        try {
          const detail =
            await this.backgroundApi.serviceHistory.fetchHistoryTxDetails({
              accountId,
              networkId,
              txid: fact.txid,
              expectedAccountAddress: fact.senderAddress,
            });
          const normalize = (value: string) =>
            networkUtils.isEvmNetwork({ networkId })
              ? value.toLowerCase()
              : value;
          sourceTxFailed = Boolean(
            detail?.data?.tx &&
            normalize(detail.data.tx) === normalize(fact.txid) &&
            detail.data.status === EOnChainHistoryTxStatus.Failed,
          );
        } catch (error) {
          // An unavailable finality lookup does not invalidate acceptance.
          log('sourceFinalityUnavailable', error);
        }
        const latest = await this.getExternalEarnSwapAcceptance({
          uuid,
          accountId,
          networkId,
          expectedAccountAddress,
        });
        if (
          !latest ||
          latest.scope !== fact.scope ||
          latest.attemptId !== fact.attemptId ||
          latest.txid !== fact.txid
        )
          return unknown('externalAcceptanceChanged');
        return {
          status: 'accepted' as const,
          uuid,
          accountId,
          networkId,
          txid: fact.txid,
          ...(sourceTxFailed ? { sourceTxFailed: true as const } : {}),
        };
      }
      const record = await this.broadcastRecords.getRecord(uuid);
      if (
        !record ||
        record.uuid !== uuid ||
        record.accountId !== accountId ||
        record.networkId !== networkId ||
        !record.signedTx?.txid?.trim()
      )
        return unknown('broadcastRecordMissingOrMismatched');
      const normalize = (value: string) =>
        networkUtils.isEvmNetwork({ networkId }) ? value.toLowerCase() : value;
      // Success or Failed: the chain executed this payload
      const readTerminalStatus = async (txid: string) => {
        const detail =
          await this.backgroundApi.serviceHistory.fetchHistoryTxDetails({
            accountId,
            networkId,
            txid,
            expectedAccountAddress,
          });
        const chainTx = detail?.data;
        if (
          !chainTx?.tx ||
          normalize(chainTx.tx) !== normalize(txid) ||
          (chainTx.status !== EOnChainHistoryTxStatus.Success &&
            chainTx.status !== EOnChainHistoryTxStatus.Failed)
        )
          return undefined;
        return chainTx.status;
      };
      // Every payload signed under this uuid, oldest first
      const listPayloads = (item: IBroadcastRecord) => [
        ...(item.supersededSignedTxs ?? []),
        item.signedTx,
      ];
      let signedTx = record.signedTx;
      let sourceTxFailed = false;
      if (record.supersededSignedTxs?.length) {
        // Payloads re-signed for one send conflict with each other (the same
        // nonce or inputs), so the chain executes at most one of them:
        // exactly one that settled is the one that went out. The node's
        // acceptance only speaks for the latest payload (PR-30).
        const payloads = listPayloads(record).filter((tx) => tx.txid?.trim());
        let statuses: (EOnChainHistoryTxStatus | undefined)[];
        try {
          statuses = await Promise.all(
            payloads.map((tx) => readTerminalStatus(tx.txid)),
          );
        } catch (error) {
          return unknown('sourceFinalityUnavailable', error);
        }
        const settled = payloads.flatMap((tx, index) => {
          const status = statuses[index];
          return status ? [{ tx, status }] : [];
        });
        if (settled.length > 1) return unknown('replacementConflict');
        if (settled.length === 1) {
          signedTx = settled[0].tx;
          sourceTxFailed = settled[0].status === EOnChainHistoryTxStatus.Failed;
        } else if (!record.isBroadcast) {
          return unknown('replacementUnresolved');
        }
        // None has settled: the node accepted the latest payload, which is the
        // one still on its way
      } else {
        try {
          const status = await readTerminalStatus(signedTx.txid);
          if (!status && !record.isBroadcast)
            return unknown('broadcastUnconfirmed');
          sourceTxFailed = status === EOnChainHistoryTxStatus.Failed;
        } catch (error) {
          if (!record.isBroadcast)
            return unknown('sourceFinalityUnavailable', error);
          log('sourceFinalityUnavailable', error);
        }
      }
      const latest = await this.broadcastRecords.getRecord(uuid);
      const latestPayloads = latest ? listPayloads(latest) : [];
      if (
        latest?.uuid !== uuid ||
        latest.accountId !== accountId ||
        latest.networkId !== networkId ||
        !isEqual(
          latestPayloads.map((tx) => tx.txid),
          listPayloads(record).map((tx) => tx.txid),
        ) ||
        latestPayloads.find((tx) => tx.txid === signedTx.txid)?.rawTx !==
          signedTx.rawTx
      )
        return unknown('broadcastRecordChanged');
      return {
        status: 'accepted' as const,
        uuid,
        accountId,
        networkId,
        txid: signedTx.txid,
        ...(sourceTxFailed ? { sourceTxFailed: true as const } : {}),
      };
    } catch (error) {
      return unknown('broadcastLookupFailed', error);
    }
  }

  private redactSignedTxForBroadcastStore(
    signedTx: ISignedTxPro,
  ): ISignedTxPro {
    const rawEncodedTx = signedTx.encodedTx;
    if (
      !rawEncodedTx ||
      typeof rawEncodedTx !== 'object' ||
      Array.isArray(rawEncodedTx)
    ) {
      return signedTx;
    }
    const encodedTx = rawEncodedTx as Record<string, unknown> & {
      privacy?: Record<string, unknown>;
    };
    if (!encodedTx.privacy) {
      return signedTx;
    }
    const {
      amount: _amount,
      recipient: _recipient,
      tokenAddress: _tokenAddress,
      ...publicPrivacy
    } = encodedTx.privacy;
    return {
      ...signedTx,
      encodedTx: {
        ...encodedTx,
        privacy: publicPrivacy,
      } as IEncodedTx,
    };
  }

  private async rememberBroadcastAttempt({
    unsignedTx,
    signedTx,
    networkId,
    accountId,
  }: {
    unsignedTx: IUnsignedTxPro;
    signedTx: ISignedTxPro;
    networkId: string;
    accountId: string;
  }) {
    if (!unsignedTx.uuid) {
      return;
    }
    const sanitizedSignedTx = this.redactSignedTxForBroadcastStore(signedTx);
    // A payload signed earlier under this uuid stays on record until the
    // chain settles it. Replacing it here would forget a tx that may still
    // land: the chain taking at most one of the two does not say which.
    const previous = await this.broadcastRecords.getRecord(unsignedTx.uuid);
    const supersededSignedTxs = uniqBy(
      previous
        ? [...(previous.supersededSignedTxs ?? []), previous.signedTx]
        : [],
      (tx) => tx.rawTx,
    ).filter((tx) => tx.rawTx !== sanitizedSignedTx.rawTx);
    const attempt: IBroadcastRecord = {
      uuid: unsignedTx.uuid,
      networkId,
      accountId,
      signedTx: sanitizedSignedTx,
      attemptedAt: Date.now(),
      isBroadcast: false,
      isSettled: false,
      ...(supersededSignedTxs.length ? { supersededSignedTxs } : {}),
    };
    await this.broadcastRecords.upsertRecord(attempt);

    // A cancellation before dispatch must undo only this write. A newer
    // attempt or an acceptance for the same uuid may already have won.
    return async () => {
      const { uuid } = attempt;
      await this.broadcastRecords.setRawData((data) => {
        const records = { ...data?.records };
        const current = records[uuid];
        if (
          current &&
          !current.isBroadcast &&
          current.attemptedAt === attempt.attemptedAt &&
          current.signedTx.rawTx === attempt.signedTx.rawTx
        ) {
          if (previous) {
            records[uuid] = previous;
          } else {
            delete records[uuid];
          }
        }
        return { records };
      });
    };
  }

  // `isSettled` is set at once for direct callers (swap, perps deposit,
  // market quick send): their retry only replays the signed result, and the
  // batch loop's bookkeeping never runs for them, so nothing is left to gate
  // and the record can be evicted like any other settled one.
  private async rememberBroadcastAccepted({
    unsignedTx,
    signedTx,
    isSettled,
    migrationRunId,
  }: {
    unsignedTx: IUnsignedTxPro;
    signedTx: ISignedTxPro;
    isSettled: boolean;
    migrationRunId?: string;
  }) {
    if (!unsignedTx.uuid) {
      return;
    }
    try {
      const sanitizedSignedTx = this.redactSignedTxForBroadcastStore(signedTx);
      await this.broadcastRecords.updateRecord(unsignedTx.uuid, {
        signedTx: sanitizedSignedTx,
        isBroadcast: true,
        ...(isSettled ? { isSettled: true } : {}),
      });
    } catch (error) {
      // A failed local write does not undo node acceptance. Keep the original
      // UUID for reconciliation, even if a subsequent Max amount changes.
      markMigrationUncertain(migrationRunId);
      throw error;
    }
  }

  private async forgetBroadcastAttempt({
    unsignedTx,
  }: {
    unsignedTx: IUnsignedTxPro;
  }) {
    if (!unsignedTx.uuid) {
      return;
    }
    await this.broadcastRecords.deleteRecord(unsignedTx.uuid);
  }

  private async markBroadcastRecordSettled({
    unsignedTx,
  }: {
    unsignedTx: IUnsignedTxPro;
  }) {
    if (!unsignedTx.uuid) {
      return;
    }
    await this.broadcastRecords.updateRecord(unsignedTx.uuid, {
      isSettled: true,
    });
  }

  // Returns the record of an earlier attempt of this uuid, or undefined when
  // it is safe to sign. `isBroadcast` tells the two kinds apart: true means
  // the network holds the tx and its signed result is replayed; false means
  // the payload left the device and nothing proves where it went, which
  // `takeSignedTxToRebroadcast` settles against the tx about to be signed.
  // The vault decides from the chain; a lookup failure propagates on
  // purpose, because signing blindly here is the double send.
  // Every payload signed under the uuid is asked about, not only the latest:
  // a payload that a later signature replaced may be the one that landed.
  private async resolveBroadcastRecord({
    uuid,
    vault,
    storedRecord,
  }: {
    storedRecord?: IBroadcastRecord;
    uuid: string;
    vault: {
      checkSignedTxBroadcastStatus: (params: {
        signedTx: ISignedTxPro;
        attemptedAt: number;
        isAcceptedByNode: boolean;
      }) => Promise<ESignedTxBroadcastStatus>;
    };
  }): Promise<IBroadcastRecord | undefined> {
    const record =
      storedRecord ?? (await this.broadcastRecords.getRecord(uuid));
    if (!record) {
      return undefined;
    }
    const hasSuperseded = Boolean(record.supersededSignedTxs?.length);
    // Oldest first; the last one is the payload of the latest attempt.
    const payloads = [...(record.supersededSignedTxs ?? []), record.signedTx];
    const unsettled: ISignedTxPro[] = [];
    for (const signedTx of payloads) {
      const isLatest = signedTx === record.signedTx;
      const status = await vault.checkSignedTxBroadcastStatus({
        signedTx,
        attemptedAt: record.attemptedAt,
        isAcceptedByNode: isLatest && record.isBroadcast,
      });
      if (status === ESignedTxBroadcastStatus.Broadcast) {
        // The chain shows this payload: it is the tx to replay, and the
        // bookkeeping of a replaced payload does not stand in for its own.
        const landed = {
          ...record,
          signedTx,
          isBroadcast: true,
          isSettled: isLatest && record.isSettled,
          supersededSignedTxs: undefined,
        };
        if (isLatest && !hasSuperseded) {
          if (!record.isBroadcast) {
            await this.broadcastRecords.updateRecord(uuid, {
              isBroadcast: true,
            });
          }
        } else {
          await this.broadcastRecords.updateRecord(uuid, {
            signedTx,
            isBroadcast: true,
            isSettled: landed.isSettled,
            supersededSignedTxs: undefined,
          });
        }
        return landed;
      }
      if (status !== ESignedTxBroadcastStatus.NotBroadcast) {
        unsettled.push(signedTx);
      }
    }
    if (!unsettled.length) {
      // The chain ruled every payload out, so it is safe to sign.
      await this.broadcastRecords.deleteRecord(uuid);
      return undefined;
    }
    if (unsettled.length === payloads.length) {
      // No verdict: a tx the node accepted is replayed, and one that never
      // got a txid stays on record, because the node may hold it all the
      // same (the response was lost, or a custom RPC took it and only the
      // report to the server failed).
      return record;
    }
    // Some payloads were ruled out. The newest one left stands for the
    // record; it was accepted by a node only if it is the latest attempt.
    const signedTx = unsettled[unsettled.length - 1];
    const isLatestLeft = signedTx === record.signedTx;
    const remaining = {
      signedTx,
      isBroadcast: isLatestLeft && record.isBroadcast,
      isSettled: isLatestLeft && record.isSettled,
      supersededSignedTxs:
        unsettled.length > 1 ? unsettled.slice(0, -1) : undefined,
    };
    await this.broadcastRecords.updateRecord(uuid, remaining);
    return { ...record, ...remaining };
  }

  private readonly reportedReconciliationFailures = new cacheUtils.LRUCache<
    IMigrationReconciliationStage,
    boolean
  >({ ttl: timerUtils.getTimeDurationMs({ minute: 1 }) });

  // BG-only. A missing or expired record is not a verdict from the chain.
  // A migration never signs or replays a payload while its fate is unknown.
  async reconcileMigrationBroadcast({
    uuid,
    networkId,
    accountId,
  }: {
    uuid: string;
    networkId: string;
    accountId: string;
  }): Promise<{ status: ESignedTxBroadcastStatus; txid?: string }> {
    const unknown = { status: ESignedTxBroadcastStatus.Unknown };
    let stage: IMigrationReconciliationStage = 'readRecord';
    try {
      const storedRecord = await this.broadcastRecords.getRecord(uuid);
      if (
        !storedRecord ||
        storedRecord.networkId !== networkId ||
        storedRecord.accountId !== accountId
      )
        return unknown;
      stage = 'getVault';
      const vault = await vaultFactory.getVault({ networkId, accountId });
      stage = 'resolveBroadcast';
      const record = await this.resolveBroadcastRecord({
        uuid,
        storedRecord,
        vault,
      });
      if (!record) return { status: ESignedTxBroadcastStatus.NotBroadcast };
      if (record.isBroadcast)
        return {
          status: ESignedTxBroadcastStatus.Broadcast,
          txid: record.signedTx.txid,
        };
    } catch (error) {
      // Keep the signed record for the next explicit retry.
      if (!this.reportedReconciliationFailures.has(stage)) {
        this.reportedReconciliationFailures.set(stage, true);
        const { errorName, errorCode } = buildKeylessMigrationLogError(error);
        defaultLogger.wallet.keylessMigration.broadcastReconciliationFailed({
          stage,
          errorName: errorName ?? 'Unknown',
          errorCode,
        });
      }
    }
    return unknown;
  }

  // Settles an attempt that left the device without a verdict (OK-67090).
  // Signing again is only safe when the chain cannot execute both the tx
  // the caller holds now and any payload still on record: then undefined is
  // returned and the caller signs. Otherwise the latest stored payload is
  // the one to send again. A caller that re-selected UTXOs or took a fresh
  // nonce since the first attempt holds a tx that would pay a second time
  // if an earlier one landed; the same bytes cannot.
  // The record is kept either way. A signature that is cancelled or fails
  // must not leave the earlier payload unaccounted for, and a completed one
  // carries it along as a superseded payload (`rememberBroadcastAttempt`).
  private async takeSignedTxToRebroadcast({
    record,
    unsignedTx,
    vault,
    canRebroadcast,
  }: {
    record: IBroadcastRecord;
    unsignedTx: IUnsignedTxPro;
    vault: {
      isUnsignedTxConflictingWithSignedTx: (params: {
        unsignedTx: IUnsignedTxPro;
        signedTx: ISignedTxPro;
      }) => Promise<boolean>;
    };
    // See `canRebroadcastStoredPayload`.
    canRebroadcast: boolean;
  }): Promise<ISignedTxPro | undefined> {
    if (!canRebroadcast) {
      return undefined;
    }
    // Every stored payload conflicts with the ones before it, so the latest
    // one can be sent again without a second payment whichever of them the
    // chain holds.
    for (const signedTx of [
      record.signedTx,
      ...(record.supersededSignedTxs ?? []),
    ]) {
      if (
        !(await vault.isUnsignedTxConflictingWithSignedTx({
          unsignedTx,
          signedTx,
        }))
      ) {
        return record.signedTx;
      }
    }
    return undefined;
  }

  // For a step that runs before the send and pays for the tx signed next
  // (TRON rents energy for it, OK-67168): what the send that follows does
  // with this tx. A payload a node took is replayed in every flow; one that
  // left the device with no verdict is judged against the stored payload
  // (`takeSignedTxToRebroadcast`) unless the flow keeps signing again.
  // `askChain` asks the chain the way the send asks it, so a lookup error
  // propagates here as well. Without it the record is read as the device
  // has it, at no request: enough for a caller whose answer is the same
  // whether or not the payload landed, on a chain whose lookup never rules
  // a payload out. Not a background method: the caller is a vault.
  async getEarlierBroadcastAttempt(
    params: ISendTxBaseParams &
      Pick<
        IBatchSignTransactionParamsBase,
        | 'signOnly'
        | 'beforeBroadcastAction'
        | 'wcPayPreBroadcastRecord'
        | 'replaceTxInfo'
      > & {
        unsignedTx: IUnsignedTxPro;
        askChain: boolean;
      },
  ): Promise<EEarlierBroadcastAttempt> {
    const { accountId, networkId, unsignedTx, signOnly, askChain } = params;
    const { uuid } = unsignedTx;
    if (signOnly || !uuid) {
      return EEarlierBroadcastAttempt.None;
    }
    const record = askChain
      ? await this.resolveBroadcastRecord({
          uuid,
          vault: await vaultFactory.getVault({ networkId, accountId }),
        })
      : await this.broadcastRecords.getRecord(uuid);
    if (!record) {
      return EEarlierBroadcastAttempt.None;
    }
    if (record.isBroadcast) {
      return EEarlierBroadcastAttempt.OnNetwork;
    }
    return canRebroadcastStoredPayload(params)
      ? EEarlierBroadcastAttempt.NoVerdict
      : EEarlierBroadcastAttempt.None;
  }

  @backgroundMethod()
  public async abortGasAccountSubmit(submitId: string): Promise<void> {
    this.gasAccountSubmitAborters.get(submitId)?.abort();
  }

  // Aborted once the confirm page of a running submit was left, whoever pays.
  private getSubmitSignal(submitId?: string) {
    return submitId
      ? this.gasAccountSubmitAborters.get(submitId)?.signal
      : undefined;
  }

  // Runs one submit under its abort controller. It is registered before
  // anything is awaited and dropped when the submit settles, so a cancel sent
  // while the request is still being prepared or signed stops it before its
  // first broadcast, and no cancel outlives its submit.
  private async withGasAccountSubmitAborter<T>(
    submitId: string | undefined,
    fn: () => Promise<T>,
  ): Promise<T> {
    if (!submitId || this.gasAccountSubmitAborters.has(submitId)) {
      return fn();
    }
    this.gasAccountSubmitAborters.set(submitId, new AbortController());
    try {
      return await fn();
    } finally {
      this.gasAccountSubmitAborters.delete(submitId);
    }
  }

  @backgroundMethod()
  async buildDecodedTx(
    params: ISendTxBaseParams &
      IBuildDecodedTxParams & {
        // The send result this decode is recorded for. Callers that sign and
        // send directly pass it so that a replayed payload is described as
        // it is on the wire, not as the tx they rebuilt for the retry.
        signedTx?: ISignedTxPro;
      },
  ): Promise<IDecodedTx> {
    const {
      networkId,
      accountId,
      feeInfo,
      transferPayload,
      saveToLocalHistory,
      signedTx,
    } = params;
    const unsignedTx = signedTx?.isReplayedPayload
      ? withSignedTxPayload(params.unsignedTx, signedTx)
      : params.unsignedTx;
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const decodedTx = await vault.buildDecodedTx({
      unsignedTx,
      transferPayload,
      saveToLocalHistory,
    });

    const isLocalWallet = await isLocalWalletNetwork({
      networkId,
    });
    if (feeInfo && !isLocalWallet) {
      decodedTx.totalFeeInNative =
        feeInfo.totalNativeForDisplay ?? feeInfo.totalNative;
      decodedTx.totalFeeFiatValue =
        feeInfo.totalFiatForDisplay ?? feeInfo.totalFiat;
      decodedTx.feeInfo = feeInfo.feeInfo;
    }

    return decodedTx;
  }

  @backgroundMethod()
  public async buildUnsignedTx(
    params: ISendTxBaseParams & IBuildUnsignedTxParams,
  ) {
    const {
      networkId,
      accountId,
      encodedTx,
      transfersInfo,
      approveInfo,
      wrappedInfo,
      specifiedFeeRate,
      prevNonce,
      feeInfo,
      swapInfo,
      transferPayload,
    } = params;
    const vault = await vaultFactory.getVault({ networkId, accountId });
    return vault.buildUnsignedTx({
      encodedTx,
      transfersInfo,
      approveInfo,
      wrappedInfo,
      specifiedFeeRate,
      prevNonce,
      feeInfo,
      swapInfo,
      transferPayload,
    });
  }

  @backgroundMethod()
  public async updateUnsignedTx(
    params: ISendTxBaseParams & IUpdateUnsignedTxParams,
  ) {
    const { networkId, accountId, unsignedTx, ...rest } = params;
    const vault = await vaultFactory.getVault({ networkId, accountId });
    return vault.updateUnsignedTx({
      unsignedTx: cloneDeep(unsignedTx),
      ...rest,
    });
  }

  // What the signer holds of the token an approval is for, read on chain: an approval's Wallet balance choice. Nothing when
  // it can't be read that way, and the choice is left out.
  @backgroundMethod()
  public async getTokenApproveBalanceOnChain(params: {
    accountId: string;
    networkId: string;
    unsignedTx: IUnsignedTxPro;
  }): Promise<string | undefined> {
    const { networkId, accountId, unsignedTx } = params;
    if (!unsignedTx.encodedTx) {
      return undefined;
    }
    try {
      const vault = await vaultFactory.getVault({ networkId, accountId });
      return await vault.getTokenApproveBalanceOnChain({
        encodedTx: unsignedTx.encodedTx,
      });
    } catch (error) {
      // A chain without the read has nothing to report. A failed read is logged with a reason of our own, never the
      // node's words, which can carry the account's address.
      if (!(error instanceof NotImplemented)) {
        defaultLogger.transaction.send.tokenApproveBalanceReadFailed({
          network: networkId,
          reason: 'rpcReadFailed',
        });
      }
      return undefined;
    }
  }

  @backgroundMethod()
  public async buildReplaceEncodedTx(params: {
    accountId: string;
    networkId: string;
    decodedTx: IDecodedTx;
    replaceType: EReplaceTxType;
  }) {
    const { networkId, accountId, ...rest } = params;
    const vault = await vaultFactory.getVault({ networkId, accountId });
    return vault.buildReplaceEncodedTx({ ...rest });
  }

  @backgroundMethod()
  public async broadcastTransaction(
    params: IBroadcastTransactionParams & IMigrationBroadcastContext,
  ) {
    const {
      accountId,
      networkId,
      signedTx,
      accountAddress,
      signature,
      rawTxType,
      tronResourceRentalInfo,
      gasAccountUiState,
      gasAccountSubmitId,
      isPrivateSend,
      useDefaultRpc,
      migrationAttempt,
    } = params;
    if (migrationAttempt) migrationAttempt.dispatched = false;
    // The retry loop reads the cancel before it calls the vault, and this
    // method then awaits (the custom RPC lookup, the client, the request
    // headers) before the signed payload leaves. A cancel that lands in
    // between is read again as the last step before each dispatch. A request
    // already on its way is left to finish: its outcome is still recorded.
    const beforeDispatch = () => {
      checkMigrationSend(params.migrationRunId);
      if (
        gasAccountSubmitId &&
        this.gasAccountSubmitAborters.get(gasAccountSubmitId)?.signal.aborted
      ) {
        throw new GasAccountSubmitCancelledError();
      }
      if (migrationAttempt) migrationAttempt.dispatched = true;
    };

    let disableBroadcast: boolean | undefined;
    const failBeforeDispatch = (error: unknown): never => {
      // Once a custom RPC has received the payload, Wallet only reports it.
      if (!disableBroadcast && params.twapWrapDispatch) {
        if (params.twapWrapDispatch === 'initial')
          throw createSwapReviewSigningFailure(error);
        if (error && typeof error === 'object') this.wrapRelayErrors.add(error);
      }
      throw error;
    };
    const customRpcInfo = await this.backgroundApi.serviceCustomRpc
      .getCustomRpcForNetwork(networkId)
      .catch(failBeforeDispatch);
    logSolanaTxDiagnostic(signedTx.solanaTxDiagnostic, {
      stage: 'rpcSelected',
      status: 'succeeded',
      rpcMode:
        customRpcInfo?.rpc && customRpcInfo?.enabled && !useDefaultRpc
          ? 'custom'
          : 'default',
      preflightCommitment:
        customRpcInfo?.rpc && customRpcInfo?.enabled && !useDefaultRpc
          ? 'confirmed'
          : undefined,
    });
    let txid = '';
    // Use custom RPC only if it's enabled AND user hasn't chosen to use default RPC
    if (customRpcInfo?.rpc && customRpcInfo?.enabled && !useDefaultRpc) {
      const vault = await vaultFactory
        .getVault({ accountId, networkId })
        .catch(failBeforeDispatch);
      beforeDispatch();
      disableBroadcast = true;
      const result = await vault.broadcastTransactionFromCustomRpc({
        ...params,
        customRpcInfo,
      });

      try {
        const verified = await vault.verifyTxId({
          txid: result.txid,
          signedTx: result,
        });
        if (!verified) {
          throw new OneKeyLocalError('Invalid txid');
        }
      } catch (_error) {
        throw new OneKeyLocalError('Invalid txid');
      }

      txid = result.txid;
    }

    const hasEnergyRented =
      tronResourceRentalInfo?.isResourceRentalNeeded &&
      tronResourceRentalInfo?.isResourceRentalEnabled;

    const client = await this.getClient(EServiceEndpointEnum.Wallet).catch(
      failBeforeDispatch,
    );
    // Wallet-type header plus the OneKey ID login token of the current
    // session: Prime checks the member identity of a Gas Account quote at
    // execute time, so the token must match the one estimate-fee carried.
    const requestHeaders = await this.backgroundApi.serviceGas
      .getGasAccountRequestHeaders({ accountId })
      .catch(failBeforeDispatch);
    const requestStartedAt = Date.now();
    const requestDiagnostic = {
      stage: 'broadcastRequest' as const,
      reportingOnly: Boolean(disableBroadcast),
      rpcMode: disableBroadcast ? ('custom' as const) : ('default' as const),
    };
    // Axios prepares headers asynchronously after post(). For a migration,
    // guard the handoff to this client's adapter, never a custom RPC report.
    const migrationAdapter =
      !disableBroadcast && params.migrationRunId
        ? client.defaults?.adapter
        : undefined;
    if (!disableBroadcast && !migrationAdapter) {
      beforeDispatch();
    }
    logSolanaTxDiagnostic(signedTx.solanaTxDiagnostic, {
      ...requestDiagnostic,
      status: 'started',
    });
    const resp = await client
      .post<
        { data: { result: string } },
        IAxiosResponse<{ data: { result: string } }>
      >(
        '/wallet/v1/account/send-transaction',
        {
          networkId,
          accountAddress,
          tx: signedTx.rawTx,
          signature,
          rawTxType,
          disableBroadcast,
          disableAntiMev: signedTx.disableMev,
          hasEnergyRented,
          ...(isPrivateSend ? { isPrivateSend } : {}),
          ...(gasAccountUiState?.selectedPayer === 'gasAccount' &&
          gasAccountUiState.gasAccountQuote?.quoteId
            ? {
                quoteId: gasAccountUiState.gasAccountQuote.quoteId,
                idempotencyKey: gasAccountUiState.idempotencyKey,
              }
            : {}),
        },
        {
          timeout: timerUtils.getTimeDurationMs({ seconds: 10 }),
          headers: requestHeaders,
          ...(migrationAdapter && {
            adapter: (config) => {
              const dispatch = axios.getAdapter(migrationAdapter);
              beforeDispatch();
              return dispatch(config);
            },
          }),
        },
      )
      .then(
        (response) => {
          logSolanaTxDiagnostic(signedTx.solanaTxDiagnostic, {
            ...requestDiagnostic,
            status: 'succeeded',
            httpRequestId: response.$requestId,
            httpStatus: response.status,
            durationMs: Date.now() - requestStartedAt,
          });
          return response;
        },
        (error: unknown) => {
          // Capture the API's safe request identity before the vault normalizes
          // a blockhash error; custom RPC reports are not another chain broadcast.
          logSolanaTxDiagnostic(signedTx.solanaTxDiagnostic, {
            ...requestDiagnostic,
            status: 'failed',
            durationMs: Date.now() - requestStartedAt,
            ...getSolanaDiagnosticError(error),
          });
          if (
            params.twapWrapDispatch &&
            !disableBroadcast &&
            error instanceof OneKeyServerApiError &&
            TWAP_WRAP_ADMISSION_REFUSALS.has(error.code)
          ) {
            this.wrapRelayErrors.add(error);
          }
          throw error;
        },
      );
    if (!disableBroadcast) {
      txid = resp.data.data.result;
    }

    return txid;
  }

  @backgroundMethod()
  public async preCheckIsFeeInfoOverflow(params: IPreCheckFeeInfoParams) {
    const devSettings =
      await this.backgroundApi.serviceDevSetting.getDevSetting();

    if (devSettings.enabled && devSettings.settings?.enableMockHighTxFee) {
      return true;
    }

    if (
      await isLocalWalletNetwork({
        networkId: params.networkId,
      })
    ) {
      try {
        const tx =
          await this.backgroundApi.servicePrivacyChain.reviewLocalWalletTransaction(
            { networkId: params.networkId, encodedTx: params.encodedTx },
          );
        // Checked locally until the backend pre-send check supports privacy chains; only a fee other than the one
        // shown needs review, since each runtime already fixes or caps the fee.
        return !new BigNumber(tx.fee)
          .shiftedBy(-tx.decimals)
          .eq(params.feeAmount);
      } catch {
        return true;
      }
    }

    try {
      const isCustomNetwork =
        await this.backgroundApi.serviceNetwork.isCustomNetwork({
          networkId: params.networkId,
        });
      // custom network will skip pre-check
      if (isCustomNetwork) {
        return false;
      }
      const isLightningNetwork = networkUtils.isLightningNetworkByNetworkId(
        params.networkId,
      );
      if (isLightningNetwork) {
        return false;
      }
      const { networkId, feeAmount, feeTokenSymbol, encodedTx } = params;
      const privateTx = isStarknetPrivateTransaction(networkId, encodedTx);
      const client = await this.getClient(EServiceEndpointEnum.Wallet);
      // Redact address/payload for Starknet privacy txs while supplying the
      // required schema placeholders so the backend's real fee check runs.
      const resp = await client.post<{
        data: { success: boolean };
      }>(
        '/wallet/v1/account/pre-send-transaction',
        privateTx
          ? {
              networkId,
              feeTokenSymbol,
              feeAmount,
              accountAddress: '0x0',
              encodedTx: {},
            }
          : params,
        privateTx
          ? undefined
          : { headers: await this.getOneKeyIdAuthHeaders() },
      );

      return !resp.data.data.success;
    } catch {
      // pre-check failed, return true to show fee info alert by default
      return true;
    }
  }

  @backgroundMethod()
  public async broadcastTransactionLegacy(
    params: IBroadcastTransactionParams & { accountId: string },
  ) {
    const { networkId, accountId } = params;
    const vault = await vaultFactory.getVault({ networkId, accountId });
    return vault.broadcastTransaction(params);
  }

  @backgroundMethod()
  @toastIfError()
  public async signTransaction(
    params: ISendTxBaseParams &
      ISignTransactionParamsBase & {
        prefetchedCredentials?: ISignTransactionPrefetchedCredentials;
        migrationRunId?: string;
        /** Request-local background state; never a main/bg shared object. */
        diagnosticSendState?: ISolanaSendDiagnosticState;
        externalSendAttempt?: ISignTransactionParams['externalSendAttempt'];
        /** DeviceStage confirm channel: the fee the caller already
         * resolved, shown as the confirm card's fee row (OK-59934). */
        stageFeeInfo?: ISendSelectedFeeInfo;
        preserveBatchTxIds?: boolean;
      },
  ) {
    const { networkId, accountId, signOnly, stageFeeInfo } = params;
    const diagnostic = networkUtils.isSolanaNetworkByNetworkId(networkId)
      ? (params.unsignedTx.solanaTxDiagnostic ??
        createSolanaTxDiagnosticContext())
      : undefined;
    let diagnosticUnsignedTx = diagnostic
      ? { ...params.unsignedTx, solanaTxDiagnostic: diagnostic }
      : params.unsignedTx;
    logSolanaTxDiagnostic(diagnostic, {
      stage: 'auth',
      status: 'started',
      signOnly: Boolean(signOnly),
    });
    let activeDiagnostic = diagnostic;
    let diagnosticStage: 'auth' | 'refresh' | 'sign' = 'auth';
    try {
      assertAccountCanSign(accountId);
      const vault = await vaultFactory.getVault({ networkId, accountId });
      if (diagnostic) {
        activeDiagnostic =
          vault.getTxDiagnosticContext(diagnosticUnsignedTx) ?? diagnostic;
        diagnosticUnsignedTx = {
          ...diagnosticUnsignedTx,
          solanaTxDiagnostic: activeDiagnostic,
        };
        if (params.diagnosticSendState) {
          params.diagnosticSendState.context = activeDiagnostic;
        }
      }
      if (await isLocalWalletNetwork({ networkId })) {
        const { encodedTx } =
          await this.backgroundApi.servicePrivacyChain.reviewLocalWalletTransaction(
            { networkId, encodedTx: diagnosticUnsignedTx.encodedTx },
          );
        diagnosticUnsignedTx = {
          ...cloneDeep(diagnosticUnsignedTx),
          encodedTx,
        };
      }
      const { password, deviceParams } =
        params.prefetchedCredentials ??
        (await this.backgroundApi.servicePassword.promptPasswordVerifyByAccount(
          {
            accountId,
            reason: EReasonForNeedPassword.CreateTransaction,
          },
        ));
      logSolanaTxDiagnostic(activeDiagnostic, {
        stage: 'auth',
        status: 'succeeded',
      });
      diagnosticStage = 'refresh';
      // Re-stamp short-lived tx fields (e.g. the Solana blockhash) as late as
      // possible: the password prompt above and the hardware PIN/passphrase/
      // confirm below can outlive the validity window of a dApp- or
      // server-built tx (OK-63381). Sign-only requests hand the tx back to the
      // caller, so their payload stays byte-for-byte untouched.
      const unsignedTx = signOnly
        ? diagnosticUnsignedTx
        : await vault.refreshUnsignedTxBeforeSign(diagnosticUnsignedTx);
      if (
        params.preserveBatchTxIds &&
        diagnosticUnsignedTx.uuid &&
        unsignedTx.uuid !== diagnosticUnsignedTx.uuid
      ) {
        throw new OneKeyLocalError(
          'Transaction identity changed during signing preparation',
        );
      }
      activeDiagnostic = unsignedTx.solanaTxDiagnostic;
      if (params.diagnosticSendState) {
        params.diagnosticSendState.context = activeDiagnostic;
      }
      if (signOnly) {
        logSolanaTxDiagnostic(activeDiagnostic, {
          stage: 'refresh',
          status: 'skipped',
          reason: 'signOnly',
        });
      }
      // A Binance deposit is signed as its check before signing read it, or
      // not at all. Asked here, after the last step that may rewrite the
      // transaction; any other transaction passes untouched.
      await this.backgroundApi.serviceBinanceDeposit.assertSigningPayload({
        networkId,
        accountId,
        unsignedTx,
      });
      diagnosticStage = 'sign';
      logSolanaTxDiagnostic(activeDiagnostic, {
        stage: 'sign',
        status: 'started',
      });
      // signTransaction
      const tx =
        await this.backgroundApi.serviceHardwareUI.withHardwareProcessing(
          async () => {
            checkMigrationSend(params.migrationRunId);
            const signedTx = await vault.signTransaction({
              unsignedTx,
              password,
              deviceParams,
              signOnly,
              ...(params.externalSendAttempt && {
                externalSendAttempt: params.externalSendAttempt,
              }),
            });
            return signedTx;
          },
          {
            deviceParams,
            debugMethodName: 'serviceSend.signTransaction',
            stageConfirmContent: {
              ...buildStageConfirmContentForSignTx(unsignedTx, stageFeeInfo),
              // The device's prompt counts down to it (S6.6).
              expiresAt: unsignedTx.signValidUntil,
            },
          },
        );

      tx.swapInfo = unsignedTx.swapInfo;
      tx.stakingInfo = unsignedTx.stakingInfo;
      tx.disableMev = unsignedTx.disableMev;
      tx.uuid = unsignedTx.uuid;
      if (activeDiagnostic) tx.solanaTxDiagnostic = activeDiagnostic;
      logSolanaTxDiagnostic(tx.solanaTxDiagnostic, {
        stage: 'sign',
        status: 'succeeded',
      });
      if (!params.diagnosticSendState) {
        logSolanaTxDiagnostic(tx.solanaTxDiagnostic, {
          stage: 'finished',
          status: 'succeeded',
          reason: signOnly ? 'signOnly' : undefined,
          attempts: 0,
        });
      }
      return tx;
    } catch (error) {
      const details = getSolanaDiagnosticError(error);
      logSolanaTxDiagnostic(activeDiagnostic, {
        stage: diagnosticStage,
        status: details.errorCategory === 'cancelled' ? 'cancelled' : 'failed',
        ...details,
      });
      if (!params.diagnosticSendState) {
        logSolanaTxDiagnostic(activeDiagnostic, {
          stage: 'finished',
          status:
            details.errorCategory === 'cancelled' ? 'cancelled' : 'failed',
          attempts: 0,
          ...details,
        });
      }
      throw error;
    }
  }

  private async validatePrimeInfiniPaymentTransaction({
    networkId,
    accountId,
    accountAddress,
    encodedTx,
    unsignedTx,
    beforeBroadcastAction,
    transferPayload,
    ensureBroadcastDeadline,
    mode,
    originalTxid,
    originalHistoryId,
    originalNonce,
    originalHistoryTx,
  }: ISendTxBaseParams & {
    accountAddress: string;
    encodedTx: IEncodedTx | null;
    unsignedTx: IUnsignedTxPro;
    beforeBroadcastAction: IPrimeInfiniBeforeBroadcastAction;
    transferPayload?: IBatchSignTransactionParamsBase['transferPayload'];
    ensureBroadcastDeadline?: () => void;
    mode: 'initial' | 'speedUp';
    originalTxid?: string;
    originalHistoryId?: string;
    originalNonce?: number;
    originalHistoryTx?: IAccountHistoryTx;
  }) {
    // Preflight decodes the unsigned replacement; the broadcast path must
    // independently decode and verify the signed payload against fresh data.
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const paymentCacheKey = beforeBroadcastAction.paymentCacheKey;
    const ensurePrimePaymentUserIsCurrent = async () => {
      const currentPrimeUser =
        await this.backgroundApi.servicePrime.getLocalUserInfo();
      if (
        !currentPrimeUser.isLoggedIn ||
        currentPrimeUser.onekeyUserId !== paymentCacheKey.onekeyUserId
      ) {
        throw new OneKeyLocalError({
          message: 'Prime payment user changed before broadcast',
          autoToast: false,
        });
      }
    };
    if (encodedTx === null) {
      throw new OneKeyLocalError({
        message: 'Infini payment transaction cannot be verified',
        autoToast: false,
      });
    }
    const hasExpectedNativeTransactionShape =
      !networkUtils.isTronNetworkByNetworkId(networkId) ||
      (encodedTx as IEncodedTxTron).raw_data?.contract?.length === 1;
    if (!hasExpectedNativeTransactionShape) {
      throw new OneKeyLocalError({
        message: 'Infini payment transaction cannot be verified',
        autoToast: false,
      });
    }
    ensureBroadcastDeadline?.();
    await ensurePrimePaymentUserIsCurrent();
    const decodedTxPromise = vault
      .buildDecodedTx({
        unsignedTx: {
          ...unsignedTx,
          encodedTx,
        },
        transferPayload,
      })
      .catch(() => {
        throw new OneKeyLocalError({
          message: 'Infini payment transaction cannot be verified',
          autoToast: false,
        });
      });
    const preBroadcastSnapshotPromise =
      this.backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot({
        paymentId: paymentCacheKey.paymentId,
        expectedOneKeyUserId: paymentCacheKey.onekeyUserId,
        flowContext: beforeBroadcastAction.flowContext,
      });
    const [decodedTx, { payment: latestPayment, purchaseStatusSnapshot }] =
      await Promise.all([decodedTxPromise, preBroadcastSnapshotPromise]);
    const action = decodedTx.actions[0];
    const transfer = action?.assetTransfer?.sends[0];
    const isExpectedTransferAsset =
      isValidPrimeInfiniPaymentContract({
        chain: latestPayment.chain,
        networkId,
        token: latestPayment.token,
        contractAddress: paymentCacheKey.contractAddress,
      }) &&
      typeof transfer?.tokenIdOnNetwork === 'string' &&
      (paymentCacheKey.contractAddress === ''
        ? transfer.isNative === true && transfer.tokenIdOnNetwork === ''
        : transfer.isNative !== true &&
          Boolean(transfer.tokenIdOnNetwork.trim()));
    const isExpectedSingleAssetTransfer =
      decodedTx.networkId === networkId &&
      decodedTx.accountId === accountId &&
      isSamePrimeInfiniNetworkAddress({
        networkId,
        first: decodedTx.signer,
        second: accountAddress,
      }) &&
      decodedTx.actions.length === 1 &&
      (!decodedTx.outputActions || decodedTx.outputActions.length === 0) &&
      !decodedTx.approveInfo &&
      action.type === EDecodedTxActionType.ASSET_TRANSFER &&
      Boolean(action.assetTransfer) &&
      action.assetTransfer?.sends.length === 1 &&
      action.assetTransfer.receives.length === 0 &&
      Boolean(transfer) &&
      Boolean(transfer?.from.trim()) &&
      Boolean(transfer?.to.trim()) &&
      isExpectedTransferAsset &&
      new BigNumber(transfer?.amount ?? '').isFinite() &&
      new BigNumber(transfer?.amount ?? '').gt(0) &&
      transfer?.isNFT !== true &&
      (!transfer?.networkId || transfer.networkId === networkId) &&
      isSamePrimeInfiniNetworkAddress({
        networkId,
        first: action.assetTransfer?.from ?? '',
        second: accountAddress,
      }) &&
      isSamePrimeInfiniNetworkAddress({
        networkId,
        first: action.assetTransfer?.to ?? '',
        second: transfer?.to ?? '',
      });
    if (!isExpectedSingleAssetTransfer || !transfer) {
      throw new OneKeyLocalError({
        message: 'Infini payment transaction cannot be verified',
        autoToast: false,
      });
    }
    const transferClaim = {
      networkId,
      accountId,
      accountAddress,
      fromAddress: transfer.from,
      toAddress: transfer.to,
      contractAddress: transfer.tokenIdOnNetwork,
      amount: transfer.amount,
    };
    const quoteFailure = getPrimeInfiniPaymentValidationFailure({
      payment: latestPayment,
    });
    if (
      mode === 'speedUp' &&
      originalTxid &&
      originalHistoryId &&
      originalHistoryTx &&
      latestPayment.paymentId === paymentCacheKey.paymentId &&
      new BigNumber(transferClaim.amount).eq(latestPayment.amountDue) &&
      isSamePrimeInfiniNetworkAddress({
        networkId,
        first: transferClaim.toAddress,
        second: latestPayment.address,
      }) &&
      (quoteFailure === 'quoteExpired' ||
        (!quoteFailure &&
          isPrimeInfiniPaymentExplicitlyFailedSnapshot(latestPayment)))
    ) {
      // Hide only the original local pending entry. Its transfer can still
      // confirm on-chain, so retain the durable payment claim and server history.
      // A storage failure must not replace the payment validation error.
      try {
        // Persist the fence before hiding history; if storage fails, keep the
        // original binding available and still reject the payment below.
        await this.backgroundApi.simpleDb.prime.blockInfiniReplacement({
          accountId,
          networkId,
          historyId: originalHistoryId,
          accountAddress,
          nonce: originalNonce ?? NaN,
          historyTx: originalHistoryTx,
        });
        await this.backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId(
          {
            accountId,
            networkId,
            accountAddress,
            txid: originalTxid,
          },
        );
      } catch {
        // Preserve the validation error rather than replacing it with cleanup failure.
      }
      // Terminal failures take precedence over warnings and cleanup failures.
      // Replacement screens rely on the shared error toast for feedback.
      if (!quoteFailure) {
        throw new InfiniReplacementUnavailableError();
      }
    }
    if (
      quoteFailure ||
      hasUnconfirmedPrimeInfiniPaymentWarnings({
        payment: latestPayment,
        confirmedWarningsFingerprint:
          beforeBroadcastAction.confirmedWarningsFingerprint,
      })
    ) {
      defaultLogger.prime.subscription.primeCryptoPaymentFlow({
        ...beforeBroadcastAction.flowContext,
        stage: 'broadcast',
        status: 'blocked',
        paymentSource: 'preflightRefresh',
        paymentId: latestPayment.paymentId,
        failureReason: quoteFailure ?? 'transferSnapshotChanged',
        remainingMs: latestPayment.expiresAt - Date.now(),
      });
      // Replacement confirmations have no Prime payment screen to display
      // validation failures. Let the shared send error handler show expiry.
      if (mode === 'speedUp' && quoteFailure === 'quoteExpired') {
        throw new InfiniReplacementExpiredError({
          autoToast: true,
          data: { paymentValidationFailure: quoteFailure },
        });
      }
      throw createPrimeInfiniPaymentValidationError(
        quoteFailure ?? 'transferSnapshotChanged',
      );
    }
    ensureBroadcastDeadline?.();
    if (
      !isPrimeInfiniPaymentPreBroadcastSnapshotSendable({
        payment: latestPayment,
        paymentCacheKey,
        transferClaim,
      })
    ) {
      throw new OneKeyLocalError({
        message: 'Infini payment session is unavailable before broadcast',
        data:
          !new BigNumber(transferClaim.amount).eq(latestPayment.amountDue) ||
          !isSamePrimeInfiniNetworkAddress({
            networkId,
            first: transferClaim.toAddress,
            second: latestPayment.address,
          })
            ? { paymentValidationFailure: 'transferSnapshotChanged' }
            : undefined,
        autoToast: false,
      });
    }
    return {
      transferClaim,
      latestPayment,
      purchaseStatusSnapshot,
      ensurePrimePaymentUserIsCurrent,
    };
  }

  private async validatePrimeInfiniPaymentBeforeBroadcast(
    params: Parameters<
      ServiceSend['validatePrimeInfiniPaymentTransaction']
    >[0] & {
      ensureBroadcastDeadline: () => void;
    },
  ) {
    const {
      transferClaim,
      latestPayment,
      purchaseStatusSnapshot,
      ensurePrimePaymentUserIsCurrent,
    } = await this.validatePrimeInfiniPaymentTransaction(params);
    const paymentCacheKey = params.beforeBroadcastAction.paymentCacheKey;
    const markedSession =
      await this.backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted(
        {
          onekeyUserId: paymentCacheKey.onekeyUserId,
          paymentCacheKey,
          transferClaim,
          latestPayment,
          purchaseStatusSnapshot,
          mode: params.mode,
        },
      );
    await ensurePrimePaymentUserIsCurrent();
    return markedSession;
  }

  @backgroundMethod()
  public async signAndSendTransaction(
    params: ISendTxBaseParams &
      ISignTransactionParamsBase & {
        gasAccountUiState?: IBatchSignTransactionParamsBase['gasAccountUiState'];
        gasAccountSubmitId?: IBatchSignTransactionParamsBase['gasAccountSubmitId'];
        broadcastDeadline?: IBatchSignTransactionParamsBase['broadcastDeadline'];
        reviewQuoteValidUntil?: number;
        beforeBroadcastAction?: IBatchSignTransactionParamsBase['beforeBroadcastAction'];
        wcPayPreBroadcastRecord?: IBatchSignTransactionParamsBase['wcPayPreBroadcastRecord'];
        transferPayload?: IBatchSignTransactionParamsBase['transferPayload'];
        replaceTxInfo?: IReplaceTxInfo;
        isPrivateSend?: boolean;
        stageFeeInfo?: ISendSelectedFeeInfo;
        preserveBatchTxIds?: boolean;
        preserveBroadcastTxIdOnError?: boolean;
        isTwapWrap?: boolean;
        twapCancelOrderId?: string;
        // A retry after dispatch may only relay this exact signed payload.
        twapWrapReplayTxId?: string;
        // Set by the batch loop, which has already consulted the record.
        skipBroadcastRecordCheck?: boolean;
        // Set by the batch loop: the stored payload of an earlier attempt
        // with no verdict, to be sent again instead of signing a new tx.
        rebroadcastSignedTx?: ISignedTxPro;
        // Set by the batch loop: an earlier attempt of this uuid left the
        // device with no verdict, whether it is sent again or signed anew.
        hasEarlierAmbiguousAttempt?: boolean;
        // Set by the batch loop for a request the confirm page let through
        // on the terms that nothing is broadcast: no payload of this call,
        // newly signed or stored, goes out, and the call fails when the
        // developer setting no longer holds once the signature is back.
        devSignOnlyRequired?: IBatchSignTransactionParamsBase['devSignOnlyRequired'];
        migrationRunId?: string;
        // A local transfer that must not count a developer-only signature as a send.
        requireBroadcast?: boolean;
        // Optional in-memory credentials collected once by a batch caller
        // (e.g. ServiceKeylessMigration) and scrubbed in its finally block.
        prefetchedCredentials?: ISignTransactionPrefetchedCredentials;
      },
  ): Promise<
    ISignedTxPro & { primeInfiniPayment?: IPrimeInfiniBeforeBroadcastAction }
  > {
    const diagnosticState: ISolanaSendDiagnosticState = {
      context: networkUtils.isSolanaNetworkByNetworkId(params.networkId)
        ? (params.unsignedTx.solanaTxDiagnostic ??
          createSolanaTxDiagnosticContext())
        : undefined,
      attempts: 0,
      status: 'failed',
    };
    const submission: ISendSubmission = { diagnosticState };
    let errorDetails: ReturnType<typeof getSolanaDiagnosticError> | undefined;
    try {
      const submit = () =>
        this.withGasAccountSubmitAborter(params.gasAccountSubmitId, () =>
          this.signAndSendTransactionWithDiagnostics(params, submission),
        );
      if (params.twapCancelOrderId) {
        return await this.backgroundApi.serviceSwap.withTwapCancellation(
          params.twapCancelOrderId,
          params.networkId,
          params.accountId,
          (record) => {
            submission.recordTwapCancel = record;
            return submit();
          },
        );
      }
      const { perpsDepositInfo } = params.unsignedTx;
      if (perpsDepositInfo) {
        return await this.backgroundApi.serviceSwap.withPerpDeposit({
          deposit: perpsDepositInfo,
          pageSignal: this.getSubmitSignal(params.gasAccountSubmitId),
          submit,
        });
      }
      return await submit();
    } catch (error) {
      errorDetails = getSolanaDiagnosticError(error);
      diagnosticState.status =
        errorDetails.errorCategory === 'cancelled' ? 'cancelled' : 'failed';
      if (submission.twapWrapDispatch === 'initial') {
        throw createSwapReviewSigningFailure(error);
      }
      const safeError = sanitizeSwapReviewQuoteExpiredError(error);
      if (
        submission.twapWrapDispatch === 'relay' &&
        params.twapWrapReplayTxId
      ) {
        throw withBroadcastTxContext(safeError, {
          networkId: params.networkId,
          txId: params.twapWrapReplayTxId,
          replayTwapWrap: true,
        });
      }
      throw safeError;
    } finally {
      logSolanaTxDiagnostic(diagnosticState.context, {
        stage: 'finished',
        status: diagnosticState.status,
        reason: diagnosticState.reason,
        attempts: diagnosticState.attempts,
        ...errorDetails,
      });
    }
  }

  private async signAndSendTransactionWithDiagnostics(
    params: Parameters<ServiceSend['signAndSendTransaction']>[0],
    submission: ISendSubmission,
  ): Promise<
    ISignedTxPro & { primeInfiniPayment?: IPrimeInfiniBeforeBroadcastAction }
  > {
    const {
      networkId,
      accountId,
      unsignedTx,
      signOnly,
      rawTxType,
      tronResourceRentalInfo,
      gasAccountUiState,
      gasAccountSubmitId,
      broadcastDeadline,
      reviewQuoteValidUntil,
      beforeBroadcastAction: requestedBeforeBroadcastAction,
      replaceTxInfo,
      wcPayPreBroadcastRecord,
      transferPayload,
      isPrivateSend,
      useDefaultRpc,
      stageFeeInfo,
      preserveBatchTxIds,
      preserveBroadcastTxIdOnError,
      isTwapWrap,
      twapWrapReplayTxId,
      skipBroadcastRecordCheck,
      rebroadcastSignedTx,
      devSignOnlyRequired,
      prefetchedCredentials,
    } = params;
    let hasEarlierAmbiguousAttempt = Boolean(params.hasEarlierAmbiguousAttempt);
    const isExternalAccount = accountUtils.isExternalAccount({ accountId });
    // Only a fresh internal wrap has a provable pre-dispatch interval.
    // External wallets can submit while signing, and replays may already be live.
    let wrapRecord: IBroadcastRecord | undefined;
    if (
      isTwapWrap &&
      !isExternalAccount &&
      !hasEarlierAmbiguousAttempt &&
      !rebroadcastSignedTx &&
      !skipBroadcastRecordCheck &&
      unsignedTx.uuid
    ) {
      // A failed local read may be retried. A missing or mismatched record
      // below must still block the relay without falling back to signing.
      if (twapWrapReplayTxId) submission.twapWrapDispatch = 'relay';
      wrapRecord = await this.broadcastRecords.getRecord(unsignedTx.uuid);
      if (!wrapRecord && twapWrapReplayTxId === undefined) {
        submission.twapWrapDispatch = 'initial';
      }
    }
    // Never fall through to signing if the original was evicted, replaced
    // or belongs to another account. The vault checks its bytes before send.
    if (twapWrapReplayTxId !== undefined || wrapRecord) {
      if (
        !wrapRecord ||
        wrapRecord.uuid !== unsignedTx.uuid ||
        wrapRecord.networkId !== networkId ||
        wrapRecord.accountId !== accountId ||
        wrapRecord.supersededSignedTxs?.length ||
        !wrapRecord.signedTx?.txid ||
        (twapWrapReplayTxId !== undefined &&
          wrapRecord.signedTx.txid !== twapWrapReplayTxId)
      ) {
        submission.twapWrapDispatch = undefined;
        throw new OneKeyLocalError(
          ETranslations.swap_review_transaction_failed,
        );
      }
      if (wrapRecord.isBroadcast) {
        return { ...wrapRecord.signedTx, isReplayedPayload: true };
      }
      hasEarlierAmbiguousAttempt = true;
    }

    const { diagnosticState } = submission;
    const diagnostic = diagnosticState.context;
    const replacementContext = await this.getPrimeInfiniReplacementContext({
      accountId,
      networkId,
      replaceTxInfo,
      unsignedTxs: [unsignedTx],
    });
    const beforeBroadcastAction = replaceTxInfo
      ? replacementContext?.action
      : requestedBeforeBroadcastAction;
    if (
      requestedBeforeBroadcastAction &&
      replaceTxInfo?.replaceType === EReplaceTxType.SpeedUp &&
      !replacementContext
    ) {
      throw new OneKeyLocalError({
        message: 'Infini replacement payment binding is unavailable',
        autoToast: false,
      });
    }
    if (replacementContext) {
      this.assertPrimeInfiniReplacementTransaction({
        ...replacementContext,
        encodedTx: unsignedTx.encodedTx,
        networkId,
      });
    }

    const accountAddress =
      await this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      });

    const checkReservedNonce = async (
      encodedTx: IEncodedTx | null,
      fallbackNonce?: number,
    ) => {
      if (!networkUtils.isEvmNetwork({ networkId })) return;
      const nonce = new BigNumber(
        (encodedTx as IEncodedTxEvm | null)?.nonce ?? fallbackNonce ?? NaN,
      ).toNumber();
      if (!Number.isSafeInteger(nonce)) return;
      const reserved =
        await this.backgroundApi.simpleDb.prime.getInfiniReservedNonces({
          networkId,
          accountAddress,
        });
      if (reserved.includes(nonce)) {
        const tx = encodedTx as IEncodedTxEvm | null;
        // Recovery uses the explicit Cancel confirmation. Verify its actual
        // payload both before and after signing rather than trusting the label.
        if (
          replaceTxInfo?.replaceType === EReplaceTxType.Cancel &&
          tx &&
          isSamePrimeInfiniNetworkAddress({
            networkId,
            first: tx.from ?? '',
            second: accountAddress,
          }) &&
          isSamePrimeInfiniNetworkAddress({
            networkId,
            first: tx.to ?? '',
            second: accountAddress,
          }) &&
          new BigNumber(tx.value).eq(0) &&
          (tx.data ?? '0x').toLowerCase() === '0x'
        )
          return;
        throw new OneKeyLocalError({
          key: ETranslations.prime_close_and_try_again__desc,
          autoToast: true,
        });
      }
    };
    await checkReservedNonce(unsignedTx.encodedTx, unsignedTx.nonce);

    let staticBroadcastSkipReason: string | undefined;
    if (signOnly) {
      staticBroadcastSkipReason = 'requestedSignOnly';
    } else if (isExternalAccount) {
      staticBroadcastSkipReason = 'externalAccount';
    }

    // Direct callers (swap, perps deposit, market quick send) retry through
    // here rather than the batch loop; a tx that already reached the network
    // is handed back instead of being signed again (OK-65147), and one whose
    // fate is unknown is sent again as it was signed (OK-67090).
    let signedTxToRebroadcast = wrapRecord?.signedTx ?? rebroadcastSignedTx;
    if (
      !isTwapWrap &&
      !staticBroadcastSkipReason &&
      !skipBroadcastRecordCheck &&
      unsignedTx.uuid
    ) {
      const recordVault = await vaultFactory.getVault({ networkId, accountId });
      const broadcastRecord = await this.resolveBroadcastRecord({
        uuid: unsignedTx.uuid,
        vault: recordVault,
      });
      if (broadcastRecord?.isBroadcast) {
        return { ...broadcastRecord.signedTx, isReplayedPayload: true };
      }
      if (broadcastRecord) {
        if (params.migrationRunId) {
          markMigrationUncertain(params.migrationRunId);
          throw new OneKeyLocalError('Previous broadcast is unresolved.');
        }
        hasEarlierAmbiguousAttempt = true;
        signedTxToRebroadcast = await this.takeSignedTxToRebroadcast({
          record: broadcastRecord,
          unsignedTx,
          vault: recordVault,
          canRebroadcast: canRebroadcastStoredPayload({
            beforeBroadcastAction,
            wcPayPreBroadcastRecord,
            replaceTxInfo,
          }),
        });
      }
    }
    const isSwapReviewQuoteExpired = () =>
      reviewQuoteValidUntil !== undefined &&
      (!Number.isFinite(reviewQuoteValidUntil) ||
        Date.now() >= reviewQuoteValidUntil);
    if (isSwapReviewQuoteExpired()) {
      throw createSwapReviewQuoteExpiredError(!hasEarlierAmbiguousAttempt);
    }
    const primeBroadcastDiagnosticBase =
      beforeBroadcastAction?.type === 'primeInfiniPayment'
        ? {
            ...beforeBroadcastAction.flowContext,
            networkId,
            hasBeforeBroadcastAction: true,
            isSignOnlyRequested: Boolean(signOnly),
            isExternalAccount,
          }
        : undefined;

    if (primeBroadcastDiagnosticBase && staticBroadcastSkipReason) {
      defaultLogger.prime.subscription.primeCryptoPaymentFlow({
        ...primeBroadcastDiagnosticBase,
        stage: 'broadcast',
        status: 'blocked',
        reason: 'primeBroadcastDiagV1:pathDecision',
        failureReason: staticBroadcastSkipReason,
        hasCompletedBeforeBroadcastAction: false,
        hasAttemptedBroadcast: false,
      });
      throw new OneKeyLocalError({
        message: 'Prime Infini payment requires a real broadcast',
        autoToast: false,
        data: {
          primeInfiniBroadcastSkipReason: staticBroadcastSkipReason,
        },
      });
    }

    // The WC Pay pre-broadcast boundary requires the local
    // sign-then-broadcast pipeline below. An external account broadcasts
    // inside its connected wallet during the "signing" step, where no txid
    // can be durably recorded first — fail explicitly (before that signing
    // starts) instead of silently skipping the duplicate-payment boundary.
    if (wcPayPreBroadcastRecord && isExternalAccount) {
      throw new OneKeyLocalError({
        message: 'WalletConnect Pay does not support external accounts',
        autoToast: false,
      });
    }

    if (replacementContext && beforeBroadcastAction) {
      const { ensurePrimePaymentUserIsCurrent } =
        await this.validatePrimeInfiniPaymentTransaction({
          networkId,
          accountId,
          accountAddress,
          encodedTx: unsignedTx.encodedTx,
          unsignedTx,
          beforeBroadcastAction,
          transferPayload,
          mode: 'speedUp',
          originalTxid: replacementContext.originalTxid,
          originalHistoryId: replacementContext.originalHistoryId,
          originalNonce: replacementContext.nonce,
          originalHistoryTx: replacementContext.originalHistoryTx,
        });
      // Signing can be cancelled or take arbitrarily long. Leave session
      // admission and revision changes at the post-sign broadcast boundary.
      await ensurePrimePaymentUserIsCurrent();
    }

    // A disconnected wallet or a changed account can fail before any send.
    // Only a provider request with an uncertain outcome should block retry.
    const externalSendAttempt =
      isExternalAccount && !signOnly && submission.recordTwapCancel
        ? { dispatched: false }
        : undefined;
    // A stored payload is sent again as it is; nothing new is signed.
    checkMigrationSend(params.migrationRunId);
    const signedTx =
      signedTxToRebroadcast ??
      (await this.signTransaction({
        networkId,
        accountId,
        unsignedTx: diagnostic
          ? { ...unsignedTx, solanaTxDiagnostic: diagnostic }
          : unsignedTx,
        signOnly, // external account should send tx here
        ...(externalSendAttempt && { externalSendAttempt }),
        stageFeeInfo,
        preserveBatchTxIds,
        ...(params.migrationRunId
          ? { migrationRunId: params.migrationRunId }
          : {}),
        prefetchedCredentials,
        ...(diagnostic ? { diagnosticSendState: diagnosticState } : {}),
      }).catch(async (error: unknown) => {
        if (
          externalSendAttempt?.dispatched &&
          submission.recordTwapCancel &&
          !isExternalWalletRejection(error)
        ) {
          await submission.recordTwapCancel('');
        }
        if (
          isXmrSwapNetwork(networkId) &&
          unsignedTx.swapInfo &&
          !isExternalAccount &&
          !hasEarlierAmbiguousAttempt
        ) {
          throw createSwapReviewSigningFailure(error);
        }
        throw error;
      }));

    // An external wallet has already sent the transaction. Persist the
    // result before another nonce check or settings read can fail.
    if (isExternalAccount && !signOnly && submission.recordTwapCancel) {
      await submission.recordTwapCancel(signedTx.txid);
    }

    checkMigrationSend(params.migrationRunId);
    if (
      isExternalAccount &&
      !signOnly &&
      preserveBatchTxIds &&
      networkUtils.isEvmNetwork({ networkId }) &&
      unsignedTx.uuid &&
      unsignedTx.swapInfo &&
      !unsignedTx.approveInfo &&
      signedTx.txid?.trim() &&
      signedTx.encodedTx &&
      typeof signedTx.encodedTx === 'object' &&
      'from' in signedTx.encodedTx &&
      typeof signedTx.encodedTx.from === 'string'
    ) {
      // The wallet has already broadcast the swap. Failing the send here would
      // let the caller drop its claim and swap again; its own success path
      // still records the hash.
      try {
        await this.backgroundApi.serviceStaking.recordExternalEarnSwapAcceptance(
          {
            uuid: unsignedTx.uuid,
            accountId,
            networkId,
            senderAddress: signedTx.encodedTx.from,
            txid: signedTx.txid.trim(),
          },
        );
      } catch (error) {
        defaultLogger.staking.page.workflowDiagnostic(
          {
            flow: 'funding',
            step: 'recordExternalAcceptance',
            attemptId: unsignedTx.uuid,
            networkId,
            reason: 'recordFailed',
          },
          error,
        );
      }
    }

    diagnosticState.context = signedTx.solanaTxDiagnostic ?? diagnostic;
    await checkReservedNonce(signedTx.encodedTx, unsignedTx.nonce);
    if (replacementContext) {
      this.assertPrimeInfiniReplacementTransaction({
        ...replacementContext,
        encodedTx: signedTx.encodedTx,
        networkId,
      });
    }

    const devSetting =
      await this.backgroundApi.serviceDevSetting.getDevSetting();
    const isDevModeEnabled = Boolean(devSetting?.enabled);
    const isAlwaysSignOnlySendTxConfigured = Boolean(
      devSetting?.settings?.alwaysSignOnlySendTx,
    );
    const alwaysSignOnlySendTxInDev =
      isDevModeEnabled && isAlwaysSignOnlySendTxConfigured;
    // The setting is read after the signing, which can take as long as the
    // user needs. A request admitted as sign-only is not broadcast when the
    // setting was turned off in the meantime, and it is no success either:
    // a caller that marks what it sent would count a tx that is neither a
    // finished test nor on chain.
    if (devSignOnlyRequired && !alwaysSignOnlySendTxInDev) {
      throw new OneKeyLocalError(
        'Developer sign-only was turned off while this transaction was being signed. It was not sent.',
      );
    }
    const broadcastSkipReason = alwaysSignOnlySendTxInDev
      ? 'alwaysSignOnlySendTx'
      : staticBroadcastSkipReason;
    if (params.requireBroadcast && broadcastSkipReason && !isExternalAccount) {
      throw new OneKeyLocalError({
        message:
          'Sign-only mode is enabled. The transaction was not broadcast.',
        autoToast: false,
      });
    }
    const primeBroadcastDiagnosticContext = primeBroadcastDiagnosticBase
      ? {
          ...primeBroadcastDiagnosticBase,
          isDevModeEnabled,
          isAlwaysSignOnlySendTxConfigured,
        }
      : undefined;

    if (primeBroadcastDiagnosticContext) {
      defaultLogger.prime.subscription.primeCryptoPaymentFlow({
        ...primeBroadcastDiagnosticContext,
        stage: 'broadcast',
        status: broadcastSkipReason ? 'blocked' : 'started',
        reason: 'primeBroadcastDiagV1:pathDecision',
        failureReason: broadcastSkipReason,
        hasCompletedBeforeBroadcastAction: false,
        hasAttemptedBroadcast: false,
      });
    }

    if (primeBroadcastDiagnosticContext && broadcastSkipReason) {
      throw new OneKeyLocalError({
        message: 'Prime Infini payment requires a real broadcast',
        autoToast: false,
        data: {
          primeInfiniBroadcastSkipReason: broadcastSkipReason,
        },
      });
    }

    // A skipped broadcast would return a txid that was neither recorded at
    // the pre-broadcast boundary below nor sent; the executor would persist
    // it as a completed action and hand it to WalletConnect Pay as if it
    // were on chain. Same rule as Prime: fail loudly instead.
    if (wcPayPreBroadcastRecord && broadcastSkipReason) {
      throw new OneKeyLocalError({
        message: 'WalletConnect Pay requires a real broadcast',
        autoToast: false,
      });
    }

    // skip external account send, as rawTx is empty
    if (
      submission.recordTwapCancel &&
      broadcastSkipReason &&
      broadcastSkipReason !== 'externalAccount'
    ) {
      throw new OneKeyLocalError(ETranslations.swap_review_transaction_failed);
    }
    if (!broadcastSkipReason) {
      const vaultSettings =
        await this.backgroundApi.serviceNetwork.getVaultSettings({
          networkId,
        });
      const vault = await vaultFactory.getVault({
        networkId,
        accountId,
      });

      if (
        (isTwapWrap || submission.recordTwapCancel) &&
        !(await vault
          .verifyTxId({ txid: signedTx.txid, signedTx })
          .catch(() => false))
      ) {
        // A decoder error can contain the signed bytes. Never forward it.
        throw new OneKeyLocalError(
          ETranslations.swap_review_transaction_failed,
        );
      }

      let effectiveBroadcastDeadline = broadcastDeadline;
      let infiniPaymentExpiresAt: number | undefined;
      const ensureBroadcastDeadline = () => {
        if (
          effectiveBroadcastDeadline !== undefined &&
          Date.now() >= effectiveBroadcastDeadline
        ) {
          if (beforeBroadcastAction?.type === 'primeInfiniPayment') {
            const quoteExpired =
              infiniPaymentExpiresAt !== undefined &&
              Date.now() >= infiniPaymentExpiresAt;
            if (replacementContext && quoteExpired) {
              throw new InfiniReplacementExpiredError({
                autoToast: true,
                data: { paymentValidationFailure: 'quoteExpired' },
              });
            }
            throw new InvoiceExpiredError({
              data: {
                paymentValidationFailure: quoteExpired
                  ? 'quoteExpired'
                  : 'quoteValidityTooShort',
              },
            });
          }
          throw new InvoiceExpiredError();
        }
      };
      if (beforeBroadcastAction?.type === 'primeInfiniPayment') {
        const markedSession =
          await this.validatePrimeInfiniPaymentBeforeBroadcast({
            networkId,
            accountId,
            accountAddress,
            encodedTx: signedTx.encodedTx,
            unsignedTx,
            beforeBroadcastAction,
            transferPayload,
            ensureBroadcastDeadline,
            mode: replacementContext ? 'speedUp' : 'initial',
            originalTxid: replacementContext?.originalTxid,
            originalHistoryId: replacementContext?.originalHistoryId,
            originalNonce: replacementContext?.nonce,
            originalHistoryTx: replacementContext?.originalHistoryTx,
          });
        infiniPaymentExpiresAt = markedSession.payment.expiresAt;
        effectiveBroadcastDeadline = Math.min(
          effectiveBroadcastDeadline ?? markedSession.payment.expiresAt,
          markedSession.payment.expiresAt,
        );
        ensureBroadcastDeadline();
        defaultLogger.prime.subscription.primeCryptoPaymentFlow({
          ...primeBroadcastDiagnosticContext,
          stage: 'sessionPersistence',
          status: 'succeeded',
          reason: 'primeBroadcastDiagV1:beforeBroadcastActionCompleted',
          sendStarted: markedSession.sendStarted,
          hasCompletedBeforeBroadcastAction: true,
          hasAttemptedBroadcast: false,
        });
      }

      // WalletConnect Pay duplicate-payment boundary. The durable progress
      // store exists because the UI runtime can be reclaimed while a
      // broadcast is confirming, yet the executor-side record only lands
      // after the whole confirm round-trip settles in the UI. Record the
      // txid here instead — in the background, after signing (an EVM txid is
      // fixed by the signed bytes) and before broadcast — so a resumed
      // attempt always knows the transfer was already sent. The write is
      // awaited and any failure aborts the broadcast: failing closed costs
      // one retry, broadcasting unrecorded can charge a merchant payment
      // twice. Deliberately independent of the Prime hook above — its
      // threat model excludes externally supplied encodedTx, which is
      // exactly what WalletConnect Pay transactions are.
      if (wcPayPreBroadcastRecord) {
        ensureBroadcastDeadline();
        // sender + nonce give the phantom-txid recovery check a
        // propagation-independent criterion (confirmed on-chain tx count vs
        // this nonce). EVM signing guarantees the nonce on the signed
        // encodedTx (packTransaction requires it), and WC Pay broadcast
        // actions are EVM-only. The sender is deliberately NOT read from
        // encodedTx.from — that field is server-supplied, never validated
        // and never part of what gets signed (the actual sender is the key
        // behind accountId) — so the resolved signing account's address is
        // the one eth_getTransactionCount must be asked about.
        const wcPayEvmTxFields = signedTx.encodedTx as {
          nonce?: number | string;
        } | null;
        const wcPayBroadcastNonce = new BigNumber(
          wcPayEvmTxFields?.nonce ?? NaN,
        );
        await this.backgroundApi.serviceWalletConnectPay.recordPreBroadcastTxid(
          {
            record: wcPayPreBroadcastRecord,
            txid: signedTx.txid,
            broadcastMeta: wcPayBroadcastNonce.isInteger()
              ? {
                  sender: accountAddress,
                  nonce: wcPayBroadcastNonce.toNumber(),
                }
              : undefined,
          },
        );
      }

      // 90212 GasAccountAdmissionOverloaded is a transient, idempotent retry
      // signal. Prime + BFF guarantee that re-sending the same signedTx with
      // the same quoteId + idempotencyKey will not double-charge or consume
      // the quote, so we can deep-retry up to N times without re-signing and
      // without re-estimating. Only engage when the user actually picked the
      // gas account payer and we have a live quote.
      const isGasAccountSubmit =
        gasAccountUiState?.selectedPayer === 'gasAccount' &&
        !!gasAccountUiState.gasAccountQuote?.quoteId;

      // The controller registered for this submit before it was signed: the
      // confirm page aborts it via `serviceSend.abortGasAccountSubmit(submitId)`
      // to stop the first broadcast or break the retry sleep.
      const abortController =
        isGasAccountSubmit && gasAccountSubmitId
          ? this.gasAccountSubmitAborters.get(gasAccountSubmitId)
          : undefined;

      let hasAttemptedBroadcast = false;
      let hasUncertainBroadcast = false;
      // Track uncertainty in this submit separately. Cancellation can undo
      // its write only if none of its requests could have been accepted.
      // A later rejection must never erase an earlier ambiguous attempt.
      let hasAmbiguousAttemptThisSubmit = false;
      const isSponsoredReview =
        isGasAccountSubmit && reviewQuoteValidUntil !== undefined;
      const broadcastOnce = async () => {
        // A refused migration (e.g. Gas Account 90212) cannot land. Only a
        // request with a lost response must survive a local retry failure.
        if (params.migrationRunId) {
          hasAttemptedBroadcast = hasAmbiguousAttemptThisSubmit;
        }
        checkMigrationSend(params.migrationRunId);
        ensureBroadcastDeadline();
        if (isSwapReviewQuoteExpired()) {
          // A sponsor retry after an explicit admission refusal has not
          // submitted anything unless a previous attempt is still uncertain.
          throw createSwapReviewQuoteExpiredError(
            !hasEarlierAmbiguousAttempt &&
              (!hasAttemptedBroadcast ||
                (isSponsoredReview && !hasAmbiguousAttemptThisSubmit)),
          );
        }
        if (!hasAttemptedBroadcast && primeBroadcastDiagnosticContext) {
          defaultLogger.prime.subscription.primeCryptoPaymentFlow({
            ...primeBroadcastDiagnosticContext,
            stage: 'broadcast',
            status: 'started',
            reason: 'primeBroadcastDiagV1:vaultBroadcast',
            sendStarted: true,
            hasCompletedBeforeBroadcastAction: true,
            hasAttemptedBroadcast: true,
          });
        }
        // Persist the locally verified hash before dispatch, even if the
        // popup goes away or Wallet loses the acknowledgement. Only a local
        // pre-dispatch rejection may release the attempt.
        if (submission.recordTwapCancel && !hasAttemptedBroadcast) {
          await submission.recordTwapCancel(signedTx.txid);
          submission.twapWrapDispatch = 'initial';
        }
        const { twapWrapDispatch } = submission;
        submission.twapWrapDispatch = undefined;
        const migrationAttempt: IMigrationBroadcastContext['migrationAttempt'] =
          params.migrationRunId ? {} : undefined;
        diagnosticState.attempts += 1;
        const broadcastStartedAt = Date.now();
        logSolanaTxDiagnostic(diagnosticState.context, {
          stage: 'broadcast',
          status: 'started',
          attempt: diagnosticState.attempts,
        });
        try {
          const result = await vault.broadcastTransaction({
            ...(params.migrationRunId
              ? { migrationRunId: params.migrationRunId, migrationAttempt }
              : {}),
            ...(twapWrapDispatch && { twapWrapDispatch }),
            accountId,
            networkId,
            accountAddress,
            signedTx,
            rawTxType,
            tronResourceRentalInfo,
            gasAccountUiState,
            // The transport reads this submit's cancel once more as its last
            // step before the signed payload leaves.
            gasAccountSubmitId: isGasAccountSubmit
              ? gasAccountSubmitId
              : undefined,
            isPrivateSend,
            useDefaultRpc,
            reviewQuoteValidUntil,
          });
          logSolanaTxDiagnostic(diagnosticState.context, {
            stage: 'broadcast',
            status: 'succeeded',
            attempt: diagnosticState.attempts,
            durationMs: Date.now() - broadcastStartedAt,
          });
          return result;
        } catch (error) {
          if (
            error instanceof MigrationInterrupted ||
            migrationAttempt?.dispatched === false
          ) {
            throw error;
          }
          // A wrap uses the actual dispatch route above. The generic rejection
          // check can observe changed RPC settings or a consumed nonce.
          if (isTwapWrap || submission.recordTwapCancel) throw error;
          // Only the local transport throws this before dispatch. A network
          // error still needs a verdict even if the user cancelled in flight.
          if (
            isGasAccountSubmit &&
            error instanceof GasAccountSubmitCancelledError
          ) {
            throw error;
          }
          if (isLocallyCreatedSwapReviewQuoteExpiredError(error)) {
            throw createSwapReviewQuoteExpiredError(
              !hasEarlierAmbiguousAttempt && !hasAmbiguousAttemptThisSubmit,
            );
          }
          if (preserveBroadcastTxIdOnError && !isGasAccountSubmit) {
            // Provider-side fallback attempts are not exposed; use the reported rejection.
            const serverCode = getSendServerErrorCode(error);
            const isRejected =
              (serverCode !== undefined &&
                Object.values(SEND_TX_SERVER_ERROR_CODES).includes(
                  serverCode,
                )) ||
              (error instanceof JsonRPCResponseError &&
                this.isReplaceTxNonceAlreadyUsedRpcError(error));
            // A later rejection cannot disprove an earlier attempt with a lost response.
            hasUncertainBroadcast ||= !isRejected;
          }
          logSolanaTxDiagnostic(diagnosticState.context, {
            stage: 'broadcast',
            status: 'failed',
            attempt: diagnosticState.attempts,
            durationMs: Date.now() - broadcastStartedAt,
            ...getSolanaDiagnosticError(error),
          });
          if (
            (unsignedTx.uuid || isSponsoredReview) &&
            !(await vault
              .isSignedTxRejectedByBroadcast(error, {
                useDefaultRpc,
              })
              .catch((verificationError: unknown) => {
                if (!params.migrationRunId) throw verificationError;
                // The lookup itself failed. No definitive rejection was observed.
                return false;
              }))
          ) {
            hasAmbiguousAttemptThisSubmit = true;
            markMigrationUncertain(params.migrationRunId);
          }
          throw error;
        } finally {
          // Only a transport that observed its own preparation can rule out dispatch.
          hasAttemptedBroadcast ||= migrationAttempt?.dispatched !== false;
        }
      };

      const broadcastWithGasAccountRetry = async () => {
        let lastError: unknown;
        let emittedScheduled = false;
        const emitClearedIfNeeded = () => {
          if (emittedScheduled) {
            appEventBus.emit(
              EAppEventBusNames.GasAccountSubmitRetryCleared,
              undefined,
            );
          }
        };
        try {
          for (
            let attempt = 0;
            attempt <= MAX_GAS_ACCOUNT_RETRY_ATTEMPTS;
            attempt += 1
          ) {
            if (abortController?.signal.aborted) {
              throw new GasAccountSubmitCancelledError();
            }
            try {
              const result = await broadcastOnce();
              emitClearedIfNeeded();
              return result;
            } catch (error) {
              if (isGasAccountSubmitCancelledError(error)) {
                // abortableWait unwound mid-sleep; bubble straight up.
                emitClearedIfNeeded();
                throw error;
              }
              if (abortController?.signal.aborted) {
                emitClearedIfNeeded();
                throw new GasAccountSubmitCancelledError();
              }
              lastError = error;
              const code = getGasAccountErrorCode(error);
              const retryAfterSec = getGasAccountRetryAfterSec(error);
              const canRetry =
                attempt < MAX_GAS_ACCOUNT_RETRY_ATTEMPTS &&
                shouldDeepRetryGasAccount({ code, retryAfterSec });
              if (!canRetry) {
                emitClearedIfNeeded();
                throw error;
              }
              appEventBus.emit(
                EAppEventBusNames.GasAccountSubmitRetryScheduled,
                {
                  attempt: attempt + 1,
                  maxAttempts: MAX_GAS_ACCOUNT_RETRY_ATTEMPTS,
                  retryAfterSec: retryAfterSec as number,
                  scheduledAt: Date.now(),
                },
              );
              emittedScheduled = true;
              await abortableWait(
                (retryAfterSec as number) * 1000,
                abortController?.signal,
              );
            }
          }
          emitClearedIfNeeded();
          // Structurally unreachable — every loop iteration returns on success
          // or throws on exhaustion — but TS can't narrow `for` exit, so keep a
          // typed fallback for the linter.
          throw lastError instanceof Error
            ? lastError
            : new OneKeyLocalError(
                'Gas account broadcast failed after deep retry.',
              );
        } finally {
          if (gasAccountSubmitId) {
            this.gasAccountSubmitAborters.delete(gasAccountSubmitId);
          }
        }
      };

      // Gas account submit runs its own bounded deep-retry loop (3 × 90212).
      // We deliberately bypass the outer pRetry here: vault
      // checkShouldRetryBroadcastTx returns true for generic transient codes
      // (EVM 40001 SERVICE_BUSY, SOL BLOCK_HASH_NOT_FOUND, Algo follower-mode)
      // and would re-enter `broadcastWithGasAccountRetry` with its attempt
      // counter reset, amplifying the nominal 3-retry budget to
      // (pRetry.retries × inner.retries) ≈ 24 broadcasts and violating the
      // product contract with Prime/BFF on retry amplification.
      const runBroadcast = async () => {
        if (isGasAccountSubmit) {
          return broadcastWithGasAccountRetry();
        }
        return pRetry(broadcastOnce, {
          retries: vaultSettings.maxRetryBroadcastTxCount ?? 5,
          minTimeout:
            vaultSettings.minRetryBroadcastTxInterval ??
            timerUtils.getTimeDurationMs({ seconds: 3 }),
          shouldRetry: async (error) => {
            if (
              error instanceof InvoiceExpiredError ||
              error instanceof MigrationInterrupted ||
              isLocallyCreatedSwapReviewQuoteExpiredError(error) ||
              isLocallyCreatedSwapReviewSigningFailure(error)
            ) {
              return false;
            }
            return vault.checkShouldRetryBroadcastTx(error);
          },
        });
      };

      // Persist the signed payload before the broadcast leaves: if the
      // request fails ambiguously the node may still have it, and a retry
      // must ask the chain for this signature instead of signing a fresh tx.
      // Local-scan chains keep none at rest: their payload carries view keys
      // and spend details. A retry signs again and the chain refuses the
      // duplicate spend.
      // Nor does a Gas Account submit cancelled by now (while it was being
      // signed) leave one: its retry loop refuses it before the first
      // request, so there is nothing to ask the chain about.
      if (params.migrationRunId)
        await willBroadcastMigration(params.migrationRunId);
      const undoAttempt =
        !vaultSettings.localWallet && !abortController?.signal.aborted
          ? await this.rememberBroadcastAttempt({
              unsignedTx,
              signedTx,
              networkId,
              accountId,
            })
          : undefined;
      const withSignedHash = (error: unknown) =>
        withBroadcastTxContext(error, {
          networkId,
          txId: signedTx.txid,
          ...(isTwapWrap &&
            error !== null &&
            typeof error === 'object' &&
            this.wrapRelayErrors.has(error) && {
              replayTwapWrap: true as const,
            }),
        });
      const { txid } = await runBroadcast().catch(async (error) => {
        // Only Wallet's explicit first admission refusal can prove that no
        // attempt was accepted. A retry or a custom RPC report cannot.
        if (
          submission.recordTwapCancel &&
          !hasEarlierAmbiguousAttempt &&
          diagnosticState.attempts === 1 &&
          error &&
          typeof error === 'object' &&
          this.wrapRelayErrors.has(error)
        ) {
          await undoAttempt?.();
          throw createSwapReviewSigningFailure(error);
        }
        if (
          (isTwapWrap ||
            (submission.recordTwapCancel && hasAttemptedBroadcast)) &&
          !isLocallyCreatedSwapReviewSigningFailure(error)
        ) {
          throw withSignedHash(error);
        }
        // Undo only a local failure or cancellation before dispatch.
        // A generic rejection may clear a record only if no earlier send can land.
        const failedBeforeSend =
          ((params.migrationRunId && !hasAttemptedBroadcast) ||
            error instanceof MigrationInterrupted ||
            (isGasAccountSubmit &&
              error instanceof GasAccountSubmitCancelledError)) &&
          !hasAmbiguousAttemptThisSubmit;
        const mayHaveLanded =
          hasEarlierAmbiguousAttempt || hasAmbiguousAttemptThisSubmit;
        if (isTwapWrap || submission.recordTwapCancel || failedBeforeSend) {
          await undoAttempt?.();
        } else if (unsignedTx.uuid && !mayHaveLanded) {
          const expiredBeforeSend =
            (!hasAttemptedBroadcast || isSponsoredReview) &&
            isLocallyCreatedSwapReviewQuoteExpiredError(error);
          if (
            expiredBeforeSend ||
            (await vault.isSignedTxRejectedByBroadcast(error, {
              useDefaultRpc,
            }))
          ) {
            await this.forgetBroadcastAttempt({ unsignedTx });
          }
        }
        if (primeBroadcastDiagnosticContext) {
          defaultLogger.prime.subscription.primeCryptoPaymentFlow({
            ...primeBroadcastDiagnosticContext,
            stage: 'broadcast',
            status: 'failed',
            reason: 'primeBroadcastDiagV1:vaultBroadcastResult',
            failureReason: hasAttemptedBroadcast
              ? 'broadcastRejected'
              : 'broadcastNotAttempted',
            sendStarted: true,
            hasCompletedBeforeBroadcastAction: true,
            hasAttemptedBroadcast,
            hasBroadcastTxId: false,
            isWithoutBroadcastTxIdAllowed: Boolean(
              vaultSettings.withoutBroadcastTxId,
            ),
          });
        }
        if (
          preserveBroadcastTxIdOnError &&
          hasUncertainBroadcast &&
          !isGasAccountSubmit &&
          networkUtils.isEvmNetwork({ networkId }) &&
          /^0x[\da-f]{64}$/i.test(signedTx.txid)
        ) {
          throw withSignedHash(error);
        }
        throw error;
      });
      // A Wallet acknowledgement cannot replace the verified TWAP hash in
      // either the recovery record or the receipt used to permit a retry.
      if (
        (isTwapWrap || submission.recordTwapCancel) &&
        (typeof txid !== 'string' ||
          txid.toLowerCase() !== signedTx.txid.toLowerCase())
      ) {
        throw withSignedHash(
          new OneKeyLocalError(ETranslations.swap_review_transaction_failed),
        );
      }
      const isBroadcastResultAccepted =
        Boolean(txid) || Boolean(vaultSettings.withoutBroadcastTxId);
      if (primeBroadcastDiagnosticContext) {
        defaultLogger.prime.subscription.primeCryptoPaymentFlow({
          ...primeBroadcastDiagnosticContext,
          stage: 'broadcast',
          status: isBroadcastResultAccepted ? 'succeeded' : 'failed',
          reason: 'primeBroadcastDiagV1:vaultBroadcastResult',
          failureReason: isBroadcastResultAccepted
            ? undefined
            : 'broadcastMissingTxId',
          sendStarted: true,
          hasCompletedBeforeBroadcastAction: true,
          hasAttemptedBroadcast,
          hasBroadcastTxId: Boolean(txid),
          isWithoutBroadcastTxIdAllowed: Boolean(
            vaultSettings.withoutBroadcastTxId,
          ),
        });
      }
      // The batch loop settles its records itself once its bookkeeping ran.
      const isSettledOnAccept = !skipBroadcastRecordCheck;
      if (!txid) {
        if (vaultSettings.withoutBroadcastTxId) {
          await this.rememberBroadcastAccepted({
            unsignedTx,
            signedTx,
            isSettled: isSettledOnAccept,
            migrationRunId: params.migrationRunId,
          });
          diagnosticState.status = 'succeeded';
          return {
            ...signedTx,
            primeInfiniPayment: beforeBroadcastAction,
            ...(signedTxToRebroadcast ? { isReplayedPayload: true } : {}),
          };
        }
        markMigrationUncertain(params.migrationRunId);
        throw new OneKeyLocalError('Broadcast transaction failed.');
      }
      const broadcastedTx = {
        ...signedTx,
        txid,
        primeInfiniPayment: beforeBroadcastAction,
      };
      await this.rememberBroadcastAccepted({
        unsignedTx,
        signedTx: broadcastedTx,
        isSettled: isSettledOnAccept,
        migrationRunId: params.migrationRunId,
      });
      if (vaultSettings.localWallet) {
        void this.backgroundApi.servicePrivacyChain
          .onLocalWalletTransactionBroadcast({
            networkId,
            encodedTx: unsignedTx.encodedTx,
          })
          .catch(() => undefined);
      }
      diagnosticState.status = 'succeeded';
      // Marked on the result only, never on the stored record.
      return signedTxToRebroadcast
        ? { ...broadcastedTx, isReplayedPayload: true }
        : broadcastedTx;
    }

    diagnosticState.status = 'skipped';
    if (alwaysSignOnlySendTxInDev)
      diagnosticState.reason = 'alwaysSignOnlySendTx';
    else if (signOnly) diagnosticState.reason = 'signOnly';
    else diagnosticState.reason = 'externalAccount';
    return { ...signedTx, primeInfiniPayment: beforeBroadcastAction };
  }

  @backgroundMethod()
  @toastIfError()
  public async updateUnSignedTxBeforeSending({
    accountId,
    networkId,
    feeInfos: sendSelectedFeeInfos,
    nativeAmountInfo,
    unsignedTxs,
    tokenApproveInfo,
    nonceInfo,
    feeInfoEditable,
    tronResourceRentalInfo,
  }: ISendTxBaseParams & {
    unsignedTxs: IUnsignedTxPro[];
    tokenApproveInfo?: ITokenApproveInfo;
    feeInfos?: ISendSelectedFeeInfo[];
    nativeAmountInfo?: INativeAmountInfo;
    nonceInfo?: { nonce: number };
    feeInfoEditable?: boolean;
    tronResourceRentalInfo?: ITronResourceRentalInfo;
  }) {
    const newUnsignedTxs = [];
    for (let i = 0, len = unsignedTxs.length; i < len; i += 1) {
      const unsignedTx = unsignedTxs[i];
      const feeInfo = sendSelectedFeeInfos?.[i]?.feeInfo;

      const newUnsignedTx = await this.updateUnsignedTx({
        accountId,
        networkId,
        unsignedTx,
        feeInfo,
        nativeAmountInfo,
        tokenApproveInfo,
        nonceInfo,
        feeInfoEditable,
        tronResourceRentalInfo,
      });

      newUnsignedTxs.push(newUnsignedTx);
    }
    return newUnsignedTxs;
  }

  // Same rule as the broadcast skip in signAndSendTransaction.
  private async isAlwaysSignOnlySendTxInDev() {
    const devSetting =
      await this.backgroundApi.serviceDevSetting.getDevSetting();
    return Boolean(
      devSetting?.enabled && devSetting?.settings?.alwaysSignOnlySendTx,
    );
  }

  // The confirm page let this tx through without the funds to pay for it
  // because nothing would be broadcast. Hold the background to that before
  // any keyring is invoked: an external account's connector sends the tx
  // while signing it, a site gets the signed tx back and can send it, and
  // this runtime reads the setting on its own.
  private async assertDevSignOnlyInForce({
    accountId,
    sourceInfo,
  }: {
    accountId: string;
    sourceInfo: IBatchSignTransactionParamsBase['sourceInfo'];
  }) {
    if (
      sourceInfo ||
      accountUtils.isExternalAccount({ accountId }) ||
      !(await this.isAlwaysSignOnlySendTxInDev())
    ) {
      throw new OneKeyLocalError(
        'The insufficient balance check was skipped for a sign-only test, but this transaction would be sent.',
      );
    }
  }

  @backgroundMethod()
  @toastIfError()
  public async batchSignAndSendTransaction(
    params: ISendTxBaseParams & IBatchSignTransactionParamsBase,
  ) {
    try {
      return await this.withGasAccountSubmitAborter(
        params.gasAccountSubmitId,
        () => this.batchSignAndSendTransactionInternal(params),
      );
    } catch (error) {
      throw sanitizeSwapReviewQuoteExpiredError(error);
    }
  }

  private async batchSignAndSendTransactionInternal(
    params: ISendTxBaseParams & IBatchSignTransactionParamsBase,
  ) {
    const {
      networkId,
      accountId,
      unsignedTxs,
      signOnly,
      sourceInfo,
      feeInfos: sendSelectedFeeInfos,
      replaceTxInfo,
      transferPayload,
      sentTxsTrackingId,
      tronResourceRentalInfo,
      gasAccountUiState,
      gasAccountSubmitId,
      broadcastDeadline,
      reviewQuoteValidUntil,
      beforeBroadcastAction,
      wcPayPreBroadcastRecord,
      useDefaultRpc,
      freeTrialUsage,
      progressEventId,
      preserveBatchTxIds,
      devSignOnlyRequired,
      replayOnlyTxUuids,
    } = params;
    if (devSignOnlyRequired) {
      await this.assertDevSignOnlyInForce({ accountId, sourceInfo });
    }
    // Decided before any broadcast: nothing may throw after one. Developer
    // mode "always sign only" signs without broadcasting, so it uses nothing;
    // a request admitted as sign-only above stays one whatever the setting
    // reads later on.
    const broadcastUsage =
      freeTrialUsage &&
      !signOnly &&
      !devSignOnlyRequired &&
      !(await this.isAlwaysSignOnlySendTxInDev())
        ? freeTrialUsage
        : undefined;

    const isMultiTxs = unsignedTxs.length > 1;
    if (
      isMultiTxs &&
      (beforeBroadcastAction ||
        (await this.getPrimeInfiniReplacementContext({
          accountId,
          networkId,
          replaceTxInfo,
          unsignedTxs,
        })))
    ) {
      throw new OneKeyLocalError({
        message: 'Infini payment supports exactly one transaction',
        autoToast: false,
      });
    }
    // one durable slot records exactly one txid; a batch cannot share it
    if (wcPayPreBroadcastRecord && isMultiTxs) {
      throw new OneKeyLocalError({
        message: 'WalletConnect Pay supports exactly one transaction',
        autoToast: false,
      });
    }
    const isPrivateSend = transferPayload?.isPrivateSend === true;
    const vault = await vaultFactory.getVault({ networkId, accountId });

    // A Gas Account quote is bound to a single user tx (payloadHash + locked
    // nonce). In batch flows every iteration would otherwise reuse the same
    // quoteId/idempotencyKey. Private Send is always a single deposit
    // transfer, so its sponsor state passes through (OK-59993).
    const effectiveGasAccountUiState = isMultiTxs
      ? undefined
      : gasAccountUiState;
    // Only thread the submitId through when we're actually going to engage the
    // retry loop, to avoid registering a controller for paths that will never
    // abort it.
    const effectiveGasAccountSubmitId = isMultiTxs
      ? undefined
      : gasAccountSubmitId;

    // Replace (speed up / cancel) txs reuse the original pending tx's nonce.
    // Re-validate that nonce against the on-chain nonce at the last moment
    // before signing: if the original tx was already confirmed/replaced, abort
    // and clean up the stale local pending tx instead of broadcasting a doomed
    // tx (which the backend rejects with code 40024).
    if (replaceTxInfo && !isMultiTxs) {
      const replaceTargetNonce = unsignedTxs[0]?.nonce;
      if (!isNil(replaceTargetNonce)) {
        const { consumed } = await this.precheckReplaceTxNonceConsumed({
          accountId,
          networkId,
          targetNonce: replaceTargetNonce,
          useDefaultRpc,
        });
        if (consumed) {
          await this.cleanupStaleReplaceTxAndThrow({
            accountId,
            networkId,
            replaceHistoryId: replaceTxInfo.replaceHistoryId,
          });
        }
      }
    }

    const broadcastedTxs = sentTxsTrackingId
      ? this.getBatchBroadcastedTxs(sentTxsTrackingId)
      : undefined;
    // Refresh every tx built before another tx of this tracking id went out:
    // later txs of the batch, and the first one when a retry dropped txs
    // that are already on chain.
    const hasEarlierBroadcast = (broadcastedTxs?.size ?? 0) > 0;
    const hasDeFiAction = unsignedTxs.some(
      (tx) =>
        !!(tx.payload as { defiActionInfo?: unknown } | undefined)
          ?.defiActionInfo,
    );
    const shouldTrackDeFiTransactions =
      hasDeFiAction &&
      !signOnly &&
      !devSignOnlyRequired &&
      !(await this.isAlwaysSignOnlySendTxInDev().catch(() => {
        console.error('[ServiceDeFi] Unable to read the sign-only setting');
        return false;
      }));
    const result: ISendTxOnSuccessData[] = [];
    for (let i = 0, len = unsignedTxs.length; i < len; i += 1) {
      const txUuid = unsignedTxs[i].uuid;
      const broadcastedTx = txUuid ? broadcastedTxs?.get(txUuid) : undefined;
      if (broadcastedTx?.status === 'recorded') {
        // An earlier attempt already broadcast and recorded this tx.
        assertBatchTxMatchesConfirmation({
          txUuid,
          replayOnlyTxUuids,
          isReplayOnly: true,
        });
        if (broadcastedTx.returnedData) {
          result.push(broadcastedTx.returnedData);
        }
      } else {
        let unsignedTx = unsignedTxs[i];
        let feeInfo = sendSelectedFeeInfos?.[i];
        const resolvedRecord =
          !signOnly && unsignedTx.uuid
            ? await this.resolveBroadcastRecord({
                uuid: unsignedTx.uuid,
                vault,
              })
            : undefined;
        // The network holds this tx: its signed result is replayed.
        const broadcastRecord = resolvedRecord?.isBroadcast
          ? resolvedRecord
          : undefined;
        // An earlier attempt left the device and has no verdict.
        const ambiguousRecord = resolvedRecord?.isBroadcast
          ? undefined
          : resolvedRecord;
        assertBatchTxMatchesConfirmation({
          txUuid,
          replayOnlyTxUuids,
          isReplayOnly:
            broadcastedTx?.status === 'broadcasted' || Boolean(broadcastRecord),
        });
        let signedTx: IBatchSignedTx;
        // Signed by this call for a request that broadcasts nothing. A tx
        // that nobody sent is not a pending one: its history entry would
        // hold the nonce, and the next real send would wait behind it. A tx
        // that an earlier attempt did broadcast keeps its bookkeeping.
        let isDevSignedOnly = false;
        if (broadcastedTx?.status === 'broadcasted') {
          // An earlier attempt broadcast this tx and then failed; finish the
          // remaining steps with what was actually broadcast.
          ({ unsignedTx, feeInfo, signedTx } = broadcastedTx);
        } else {
          if (progressEventId) {
            appEventBus.emit(EAppEventBusNames.BatchSignTxProgress, {
              progressEventId,
              current: i + 1,
            });
          }
          const canRebroadcast = canRebroadcastStoredPayload({
            beforeBroadcastAction,
            wcPayPreBroadcastRecord,
            replaceTxInfo,
          });
          // The stored payload may be what spent the coins the refresh
          // needs. No new tx can be built to judge against it then, so the
          // stored payload is the one to send again.
          let isRefreshFailed = false;
          if (!broadcastRecord && (i > 0 || hasEarlierBroadcast)) {
            try {
              unsignedTx =
                await vault.refreshUnsignedTxBeforeBatchSign(unsignedTx);
            } catch (error) {
              if (!ambiguousRecord || !canRebroadcast) {
                throw error;
              }
              isRefreshFailed = true;
            }
          }
          if (preserveBatchTxIds && txUuid && unsignedTx.uuid !== txUuid) {
            throw new OneKeyLocalError(
              'Transaction identity changed during batch preparation',
            );
          }
          // Judged against the refreshed tx, the one a new signature would
          // cover: a refresh that re-selected inputs after the stored payload
          // reached the network no longer conflicts with it.
          let rebroadcastSignedTx: ISignedTxPro | undefined;
          if (ambiguousRecord) {
            rebroadcastSignedTx = isRefreshFailed
              ? ambiguousRecord.signedTx
              : await this.takeSignedTxToRebroadcast({
                  record: ambiguousRecord,
                  unsignedTx,
                  vault,
                  canRebroadcast,
                });
          }
          // Sent again or only replayed, the stored payload is the tx on
          // the wire, and the caller may hold a tx rebuilt since.
          const storedSignedTx =
            rebroadcastSignedTx ?? broadcastRecord?.signedTx;
          if (storedSignedTx) {
            unsignedTx = withSignedTxPayload(unsignedTx, storedSignedTx);
          }
          const buildSignedTx = () =>
            signOnly && !beforeBroadcastAction && !replaceTxInfo
              ? this.signTransaction({
                  unsignedTx,
                  accountId,
                  networkId,
                  signOnly: true,
                  stageFeeInfo: feeInfo,
                })
              : this.signAndSendTransaction({
                  unsignedTx,
                  networkId,
                  accountId,
                  signOnly: Boolean(signOnly),
                  stageFeeInfo: feeInfo,
                  tronResourceRentalInfo,
                  gasAccountUiState: effectiveGasAccountUiState,
                  gasAccountSubmitId: effectiveGasAccountSubmitId,
                  broadcastDeadline,
                  reviewQuoteValidUntil,
                  beforeBroadcastAction,
                  wcPayPreBroadcastRecord,
                  skipBroadcastRecordCheck: true,
                  rebroadcastSignedTx,
                  hasEarlierAmbiguousAttempt: Boolean(ambiguousRecord),
                  replaceTxInfo,
                  transferPayload,
                  isPrivateSend,
                  useDefaultRpc,
                  preserveBatchTxIds,
                  devSignOnlyRequired,
                });
          try {
            signedTx = broadcastRecord?.signedTx ?? (await buildSignedTx());
            isDevSignedOnly = Boolean(devSignOnlyRequired) && !broadcastRecord;
          } catch (error) {
            // Safety net for the residual race between the pre-broadcast nonce
            // check and the actual broadcast: the backend rejected the replace
            // because the nonce is already used. Clean up the stale pending tx
            // and surface a friendly message instead of the raw backend error.
            if (
              replaceTxInfo &&
              (this.isReplaceTxNonceAlreadyUsedServerError(error) ||
                this.isReplaceTxNonceAlreadyUsedRpcError(error))
            ) {
              await this.cleanupStaleReplaceTxAndThrow({
                accountId,
                networkId,
                replaceHistoryId: replaceTxInfo.replaceHistoryId,
              });
            }
            throw error;
          }
          if (!signOnly && !isDevSignedOnly && txUuid && broadcastedTxs) {
            // Record before the decode/history steps below, which can still
            // throw after a successful broadcast.
            broadcastedTxs.set(txUuid, {
              status: 'broadcasted',
              signedTx,
              unsignedTx,
              feeInfo,
            });
          }
          // Free-trial metering: this call just broadcast, so mark the usage
          // consumed before any later step (decode, history) can throw. A
          // retry that only finishes an earlier broadcast was marked then.
          // Never awaits the network and never alters the send result.
          if (broadcastUsage && !broadcastRecord) {
            await this.backgroundApi.servicePrimeFreeTrial.markBroadcastSuccess(
              broadcastUsage,
            );
          }
        }
        if (preserveBatchTxIds && txUuid && unsignedTx.uuid !== txUuid) {
          throw new OneKeyLocalError(
            'Transaction identity changed during batch execution',
          );
        }
        const isSent = !signOnly && !isDevSignedOnly;
        if (isSent && unsignedTx.uuid) {
          // The chunk is on chain from here on. Announce it before the local
          // bookkeeping below, which can still throw: the caller's sent list
          // never crosses the bridge and the result is withheld when the
          // batch rejects, so this event is what the confirm page marks the
          // chunk as sent from.
          appEventBus.emit(EAppEventBusNames.BatchSendTxBroadcasted, {
            uuid: unsignedTx.uuid,
            txid: signedTx.txid,
            networkId,
            accountId,
          });
        }
        if (isSent && unsignedTx.perpsDepositInfo) {
          // Does nothing for a deposit this call has sent. One that an earlier
          // call sent without learning so is only known from here on.
          await this.backgroundApi.serviceSwap.followPerpDeposit({
            deposit: unsignedTx.perpsDepositInfo,
            txId: signedTx.txid,
            pageSignal: this.getSubmitSignal(gasAccountSubmitId),
          });
        }
        const hasDeFiActionInfo = Boolean(
          (unsignedTx.payload as { defiActionInfo?: unknown } | undefined)
            ?.defiActionInfo,
        );
        try {
          const decodedTx = await this.buildDecodedTx({
            networkId,
            accountId,
            unsignedTx:
              networkUtils.getNetworkImpl({ networkId }) === IMPL_TON &&
              accountUtils.isHwAccount({ accountId }) &&
              signedTx.encodedTx
                ? { ...unsignedTx, encodedTx: signedTx.encodedTx }
                : unsignedTx,
            feeInfo,
            transferPayload,
            saveToLocalHistory: true,
          });
          if (isPrivateSend) {
            decodedTx.payload = {
              value:
                transferPayload?.amountToSend ?? decodedTx.payload?.value ?? '',
              label:
                decodedTx.payload?.label ?? EOnChainHistoryTxType.PrivateSend,
              type: EOnChainHistoryTxType.PrivateSend,
              privateSend: {
                ...transferPayload?.privateSend,
                originalRecipient: transferPayload?.originalRecipient,
              },
            };
            decodedTx.actions = decodedTx.actions.map((action) =>
              action.assetTransfer
                ? {
                    ...action,
                    assetTransfer: {
                      ...action.assetTransfer,
                      isInternalSwap: false,
                    },
                  }
                : action,
            );
            decodedTx.outputActions = decodedTx.outputActions?.map((action) =>
              action.assetTransfer
                ? {
                    ...action,
                    assetTransfer: {
                      ...action.assetTransfer,
                      isInternalSwap: false,
                    },
                  }
                : action,
            );
          }

          const data = {
            signedTx,
            decodedTx,
            feeInfo: feeInfo?.feeInfo,
            approveInfo: unsignedTx.approveInfo,
          };
          // For batch approve+swap/staking: only return the swap/staking tx result
          // For bulk send and DeFi portfolio action batches: return all business tx results
          const shouldReturnData = Boolean(
            !isMultiTxs ||
            unsignedTx.swapInfo ||
            unsignedTx.stakingInfo ||
            unsignedTx.transfersInfo ||
            hasDeFiActionInfo,
          );
          if (shouldReturnData) {
            result.push(data);
          }

          // A replayed tx whose first attempt already ran this bookkeeping
          // must not add a second signature record or history entry.
          if (!broadcastRecord?.isSettled) {
            await this.backgroundApi.serviceSignature.addItemFromSendProcess(
              data,
              sourceInfo,
            );
            if (signedTx && isSent) {
              await this.backgroundApi.serviceHistory.saveSendConfirmHistoryTxs(
                {
                  networkId,
                  accountId,
                  data: {
                    signedTx,
                    decodedTx,
                  },
                  replaceTxInfo,
                  primeInfiniPayment: signedTx.primeInfiniPayment,
                },
              );
              await this.markBroadcastRecordSettled({ unsignedTx });
            }
          }

          if (isSent && txUuid && broadcastedTxs) {
            broadcastedTxs.set(txUuid, {
              status: 'recorded',
              returnedData: shouldReturnData ? data : undefined,
            });
          }
        } finally {
          if (
            shouldTrackDeFiTransactions &&
            hasDeFiActionInfo &&
            signedTx.txid
          ) {
            try {
              this.backgroundApi.serviceDeFi.trackSubmittedDeFiTransaction({
                accountId,
                networkId,
                txid: signedTx.txid,
              });
            } catch (error) {
              // Tracking is advisory and must never change a broadcast result.
              console.error('[ServiceDeFi] transaction tracking failed', error);
            }
          }
        }
      }
    }

    return result;
  }

  private async restoreInfiniPendingTransaction({
    historyTx,
    accountAddress,
    nonce,
  }: {
    historyTx: IAccountHistoryTx;
    accountAddress: string;
    nonce: number;
  }): Promise<boolean> {
    const { accountId, networkId } = historyTx.decodedTx;
    const currentAddress = await this.backgroundApi.serviceAccount
      .getAccountAddressForApi({ accountId, networkId })
      .catch(() => undefined);
    if (
      !currentAddress ||
      !networkUtils.isEvmNetwork({ networkId }) ||
      !isSamePrimeInfiniNetworkAddress({
        networkId,
        first: currentAddress,
        second: accountAddress,
      })
    )
      return false;
    const confirmedNonce = await this.fetchReplaceTxOnChainNextNonce({
      accountId,
      networkId,
      // Permanent cleanup must use the default confirmed source even when a
      // custom node is enabled; its nonce view may be forked or bypassed.
      useDefaultRpc: true,
    }).catch(() => undefined);
    if (
      confirmedNonce !== undefined &&
      Number.isSafeInteger(confirmedNonce) &&
      confirmedNonce > nonce
    ) {
      await this.backgroundApi.simpleDb.prime.pruneInfiniConsumedNonces({
        networkId,
        accountAddress,
        confirmedNonce,
      });
      return false;
    }
    const current =
      await this.backgroundApi.serviceHistory.getLocalHistoryTxById({
        accountId,
        networkId,
        historyId: historyTx.id,
      });
    if (current) return false;
    // Restoring history is not evidence that a payment was dropped. Keep the
    // reservation, replacement fence and payment claim until confirmed nonce
    // consumption; the user can now open the existing Cancel confirmation.
    return this.backgroundApi.simpleDb.localHistory.restoreLocalHistoryPendingTx(
      { networkId, accountAddress, historyTx },
    );
  }

  @backgroundMethod()
  public async restoreInfiniPendingTransactions(): Promise<number> {
    const recoveries =
      await this.backgroundApi.simpleDb.prime.getInfiniPendingTransactionRecoveries();
    let restored = 0;
    for (const recovery of recoveries) {
      if (await this.restoreInfiniPendingTransaction(recovery)) restored += 1;
    }
    if (restored)
      appEventBus.emit(EAppEventBusNames.HistoryTxStatusChanged, undefined);
    return restored;
  }

  @backgroundMethod()
  public async getNextNonce({
    accountId,
    networkId,
    accountAddress,
    prefetchedOnChainNonce,
  }: {
    accountId: string;
    networkId: string;
    accountAddress: string;
    prefetchedOnChainNonce?: IBuildUnsignedTxParams['prefetchedOnChainNonce'];
  }) {
    const canUsePrefetchedNonce = Boolean(
      prefetchedOnChainNonce &&
      prefetchedOnChainNonce.accountId === accountId &&
      prefetchedOnChainNonce.networkId === networkId &&
      prefetchedOnChainNonce.accountAddress.toLowerCase() ===
        accountAddress.toLowerCase() &&
      Number.isSafeInteger(prefetchedOnChainNonce.nonce) &&
      prefetchedOnChainNonce.nonce >= 0 &&
      Date.now() - prefetchedOnChainNonce.fetchedAt >= 0 &&
      Date.now() - prefetchedOnChainNonce.fetchedAt <= 2000,
    );
    const onChainNextNonce = canUsePrefetchedNonce
      ? prefetchedOnChainNonce?.nonce
      : (
          await this.backgroundApi.serviceAccountProfile.fetchAccountDetails({
            networkId,
            accountId,
            withNonce: true,
          })
        ).nonce;
    if (isNil(onChainNextNonce)) {
      throw new OneKeyLocalError('Get on-chain nonce failed.');
    }

    const maxPendingNonce =
      await this.backgroundApi.simpleDb.localHistory.getMaxPendingNonce({
        accountAddress,
        networkId,
      });
    const pendingNonceList =
      await this.backgroundApi.simpleDb.localHistory.getPendingNonceList({
        accountAddress,
        networkId,
      });
    let reservedNonces = networkUtils.isEvmNetwork({ networkId })
      ? await this.backgroundApi.simpleDb.prime.getInfiniReservedNonces({
          networkId,
          accountAddress,
        })
      : [];
    if (reservedNonces.length) {
      // The allocation nonce can include pending transactions or come from the
      // UI's prefetch. Only the default confirmed source can permanently retire
      // protection, independently of this send's custom RPC selection.
      const confirmedNonce = await this.fetchReplaceTxOnChainNextNonce({
        accountId,
        networkId,
        useDefaultRpc: true,
      }).catch(() => undefined);
      if (
        confirmedNonce !== undefined &&
        Number.isSafeInteger(confirmedNonce) &&
        reservedNonces.some((nonce) => nonce < confirmedNonce)
      ) {
        await this.backgroundApi.simpleDb.prime.pruneInfiniConsumedNonces({
          networkId,
          accountAddress,
          confirmedNonce,
        });
        reservedNonces =
          await this.backgroundApi.simpleDb.prime.getInfiniReservedNonces({
            networkId,
            accountAddress,
          });
      }
    }
    // Chain nonce is the lower bound: consumed reservations cannot create holes
    // below it, while hidden pending transactions still occupy their nonce.
    const occupiedNonces = new Set([...pendingNonceList, ...reservedNonces]);
    let nextNonce = Math.max(
      isNil(maxPendingNonce) ? 0 : maxPendingNonce + 1,
      onChainNextNonce,
      reservedNonces.reduce(
        (highestReservedNextNonce, nonce) =>
          Math.max(highestReservedNextNonce, nonce + 1),
        0,
      ),
    );
    if (Number.isNaN(nextNonce)) {
      nextNonce = onChainNextNonce;
    }
    if (nextNonce > onChainNextNonce) {
      for (let i = onChainNextNonce; i < nextNonce; i += 1) {
        if (!occupiedNonces.has(i)) {
          nextNonce = i;
          break;
        }
      }
    }

    if (nextNonce < onChainNextNonce) {
      nextNonce = onChainNextNonce;
    }

    if (
      nextNonce - onChainNextNonce >=
      HISTORY_CONSTS.PENDING_QUEUE_MAX_LENGTH
    ) {
      throw new PendingQueueTooLong(HISTORY_CONSTS.PENDING_QUEUE_MAX_LENGTH);
    }

    return nextNonce;
  }

  // Re-validate a replace (speed up / cancel) tx's reused nonce against the
  // current on-chain nonce. Returns consumed=true when the target nonce has
  // already been used on-chain (original tx confirmed/replaced), meaning the
  // replacement would be rejected (backend code 40024, or a custom RPC node's
  // `nonce too low`).
  //
  // The nonce MUST be read from the same source the broadcast will use: when a
  // custom RPC is enabled for a built-in network (and the user has not opted
  // into the default RPC for this send), the tx is broadcast directly to that
  // node, whose nonce view can diverge from the wallet API. Reading the wallet
  // API nonce in that case could let the precheck pass while the node rejects
  // the broadcast with a raw error the backend-40024 catch does not recognize,
  // leaving the stale local pending uncleaned. Pass `useDefaultRpc` through so
  // the precheck mirrors the broadcast's RPC choice.
  //
  // Fail-open: any error (or non-nonce chain) returns consumed=false so a flaky
  // pre-check never blocks a legitimate replace; the backend 40024 is the safety
  // net. NEVER overwrite the nonce here — doing so would turn a replace into a
  // brand-new transaction.
  @backgroundMethod()
  public async precheckReplaceTxNonceConsumed({
    accountId,
    networkId,
    targetNonce,
    useDefaultRpc,
  }: {
    accountId: string;
    networkId: string;
    targetNonce: number;
    useDefaultRpc?: boolean;
  }): Promise<{ consumed: boolean; onChainNextNonce?: number }> {
    try {
      if (isNil(targetNonce)) {
        return { consumed: false };
      }
      const { nonceRequired } =
        await this.backgroundApi.serviceNetwork.getVaultSettings({ networkId });
      if (!nonceRequired) {
        return { consumed: false };
      }
      const onChainNextNonce = await this.fetchReplaceTxOnChainNextNonce({
        accountId,
        networkId,
        useDefaultRpc,
      });
      if (isNil(onChainNextNonce)) {
        return { consumed: false };
      }
      return {
        consumed: new BigNumber(targetNonce).lt(onChainNextNonce),
        onChainNextNonce,
      };
    } catch {
      return { consumed: false };
    }
  }

  // Read the on-chain nonce for the replace-tx precheck. This precheck needs the
  // CONFIRMED (latest) on-chain transaction count, NOT a "next usable" nonce:
  // the replace tx reuses the original pending tx's nonce, so it is only truly
  // consumed once the chain has confirmed that nonce.
  //
  // Source selection:
  // - Custom RPC enabled on a built-in network (and not bypassed via
  //   `useDefaultRpc`) -> read from that node so the precheck and the
  //   broadcast share one nonce view.
  // - Backend non-indexed networks (backendIndex === false) -> the wallet API
  //   has no index for these chains and proxies the node with the `pending`
  //   block tag, which counts the very pending tx being replaced (off-by-one).
  //   That made the precheck report a still-pending nonce as consumed and
  //   wrongly drop the pending tx (OK-57049), so the wallet API must NOT be
  //   used. And unless the broadcast itself goes to the custom RPC (first
  //   case), there is no trustworthy latest-nonce source either: the custom
  //   node is disabled, or the user explicitly bypassed it via `useDefaultRpc`
  //   because it is unusable — a lagging/forked bypassed node could misreport
  //   a still-replaceable pending as consumed and get it wrongly cleaned up.
  //   Skip the precheck explicitly (fail-open — broadcast-time backend 40024 /
  //   node `nonce too low` remains the safety net).
  // - Otherwise (backend-indexed networks) -> wallet API, whose indexed nonce
  //   reflects the confirmed count.
  //
  // Custom-RPC / network detection is defensive: only a positively
  // backend-indexed network may use the wallet API. If the index status cannot
  // be resolved, fail-open instead of risking the non-indexed wallet API's
  // pending-inclusive nonce false positive.
  private async fetchReplaceTxOnChainNextNonce({
    accountId,
    networkId,
    useDefaultRpc,
  }: {
    accountId: string;
    networkId: string;
    useDefaultRpc?: boolean;
  }): Promise<number | undefined> {
    let customRpcEnabled = false;
    try {
      const customRpcInfo =
        await this.backgroundApi.serviceCustomRpc.getCustomRpcForNetwork(
          networkId,
        );
      customRpcEnabled = Boolean(customRpcInfo?.rpc && customRpcInfo?.enabled);
    } catch {
      customRpcEnabled = false;
    }
    const broadcastViaCustomRpc = customRpcEnabled && !useDefaultRpc;

    if (!broadcastViaCustomRpc) {
      try {
        const network = await this.backgroundApi.serviceNetwork.getNetworkSafe({
          networkId,
        });
        if (network?.backendIndex === true) {
          const { nonce } =
            await this.backgroundApi.serviceAccountProfile.fetchAccountDetails({
              networkId,
              accountId,
              withNonce: true,
            });
          return isNil(nonce) ? undefined : nonce;
        }

        // Reaching here means the broadcast does NOT go through the custom RPC
        // (disabled, or bypassed via `useDefaultRpc`), and the network is not
        // positively known to be backend-indexed. For non-indexed networks the
        // wallet API's pending-inclusive nonce is exactly the OK-57049 false
        // positive; if the index status is missing or failed to load, choose
        // the same fail-open path and leave cleanup to broadcast-time 40024 /
        // node `nonce too low`.
        return undefined;
      } catch {
        return undefined;
      }
    }

    const vault = await vaultFactory.getVault({ networkId, accountId });
    const accountAddress =
      await this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      });
    const resp = await vault.fetchAccountDetailsByRpc({
      accountId,
      networkId,
      accountAddress,
      withNonce: true,
    });
    const rpcNonce = resp?.data?.data?.nonce;
    return isNil(rpcNonce) ? undefined : rpcNonce;
  }

  isReplaceTxNonceAlreadyUsedServerError(error: unknown): boolean {
    return (
      getSendServerErrorCode(error) ===
      SEND_TX_SERVER_ERROR_CODES.NONCE_ALREADY_USED
    );
  }

  // Custom-RPC counterpart to isReplaceTxNonceAlreadyUsedServerError. When a tx
  // is broadcast directly to a custom RPC node (built-in network with custom
  // RPC enabled), an already-consumed replace nonce surfaces as a raw JSON-RPC
  // error (`nonce too low`) rather than the backend 40024. Treat ONLY genuine
  // nonce-consumed messages as the cleanup trigger.
  //
  // Deliberately excludes `replacement transaction underpriced`: that means the
  // original tx is STILL pending and only the replacement fee was too low, so
  // the local pending must NOT be cleaned up.
  isReplaceTxNonceAlreadyUsedRpcError(error: unknown): boolean {
    const message = (
      (error as { message?: string } | undefined)?.message ?? ''
    ).toLowerCase();
    if (!message) {
      return false;
    }
    return (
      message.includes('nonce too low') ||
      message.includes('nonce is too low') ||
      message.includes('oldnonce')
    );
  }

  buildReplaceTxNonceConsumedError() {
    return new ReplaceTxNonceConsumedError({
      message: appLocale.intl.formatMessage({
        id: ETranslations.global_nonce_error_lower,
      }),
    });
  }

  // Drop the stale local pending tx (its nonce was already consumed on-chain)
  // and throw the friendly, localized replace-nonce-consumed error. Always
  // throws — shared by the pre-broadcast nonce check and the backend-40024
  // safety net so both paths clean up and surface the same message.
  private async cleanupStaleReplaceTxAndThrow({
    accountId,
    networkId,
    replaceHistoryId,
  }: {
    accountId: string;
    networkId: string;
    replaceHistoryId?: string;
  }): Promise<never> {
    await this.backgroundApi.serviceHistory.resolveStalePendingReplaceTx({
      accountId,
      networkId,
      replaceHistoryId,
    });
    throw this.buildReplaceTxNonceConsumedError();
  }

  @backgroundMethod()
  async getSendPrerequisiteProgress({
    accountId,
    networkId,
    txid,
  }: ISendTxBaseParams & { txid: string }) {
    const vault = await vaultFactory.getVault({ accountId, networkId });
    return vault.getSendPrerequisiteProgress(txid);
  }

  @backgroundMethod()
  @toastIfError()
  async prepareSendConfirmation({
    accountId,
    networkId,
    unsignedTxs,
    confirmPrerequisites = false,
  }: ISendTxBaseParams & {
    unsignedTxs: IUnsignedTxPro[];
    confirmPrerequisites?: boolean;
  }) {
    const vault = await vaultFactory.getVault({ accountId, networkId });
    return vault.prepareSendConfirmation(unsignedTxs, confirmPrerequisites);
  }

  @backgroundMethod()
  @toastIfError()
  async prepareSendConfirmUnsignedTx(
    params: ISendTxBaseParams &
      IBuildUnsignedTxParams & {
        // pin the tx to this exact nonce instead of deriving the next one;
        // used when re-executing a possibly-broadcast action so a
        // misjudged "never broadcast" can only produce a nonce conflict
        // (one tx lands), never a second payment at nonce+1
        nonceInfo?: { nonce: number };
      },
  ) {
    const {
      networkId,
      accountId,
      unsignedTx,
      encodedTx,
      approveInfo,
      transfersInfo,
      transferPayload,
      wrappedInfo,
      swapInfo,
      stakingInfo,
      perpsDepositInfo,
      specifiedFeeRate,
      prevNonce,
      feeInfo,
      isInternalSwap,
      isInternalTransfer,
      disableMev,
      withoutNonce,
      withUuid,
      nonceInfo,
      prefetchedOnChainNonce,
    } = params;

    let newUnsignedTx = unsignedTx;

    const account = await this.backgroundApi.serviceAccount.getAccount({
      accountId,
      networkId,
    });

    if (!newUnsignedTx) {
      newUnsignedTx = await this.buildUnsignedTx({
        networkId,
        accountId,
        encodedTx,
        approveInfo,
        transfersInfo,
        transferPayload,
        wrappedInfo,
        swapInfo,
        specifiedFeeRate,
        prevNonce,
        feeInfo,
      });
    }

    newUnsignedTx.isInternalSwap = isInternalSwap;
    newUnsignedTx.isInternalTransfer = isInternalTransfer;
    newUnsignedTx.disableMev = disableMev;

    if (swapInfo) {
      newUnsignedTx.swapInfo = swapInfo;
    }
    if (stakingInfo) {
      newUnsignedTx.stakingInfo = stakingInfo;
    }
    if (perpsDepositInfo) {
      newUnsignedTx.perpsDepositInfo = perpsDepositInfo;
    }

    if (approveInfo) {
      newUnsignedTx.approveInfo = approveInfo;
    }

    if (feeInfo) {
      newUnsignedTx.feeInfo = feeInfo;
    }

    // The vault marks a "Max" transfer with what the rebuilds before signing need to sweep the same coins.
    const isMaxSendMarkedByVault = newUnsignedTx.transfersInfo?.some(
      (transfer) => transfer.isMaxSend,
    );
    if (transfersInfo && !isMaxSendMarkedByVault) {
      newUnsignedTx.transfersInfo = transfersInfo;
    }

    const isNonceRequired = (
      await this.backgroundApi.serviceNetwork.getVaultSettings({
        networkId,
      })
    ).nonceRequired;

    if (isNonceRequired && !withoutNonce) {
      if (nonceInfo) {
        newUnsignedTx = await this.backgroundApi.serviceSend.updateUnsignedTx({
          accountId,
          networkId,
          unsignedTx: newUnsignedTx,
          nonceInfo,
        });
      } else if (new BigNumber(newUnsignedTx.nonce ?? 0).isZero()) {
        const nonce = await this.backgroundApi.serviceSend.getNextNonce({
          accountId,
          networkId,
          accountAddress: account.address,
          prefetchedOnChainNonce,
        });

        newUnsignedTx = await this.backgroundApi.serviceSend.updateUnsignedTx({
          accountId,
          networkId,
          unsignedTx: newUnsignedTx,
          nonceInfo: { nonce },
        });
      }
    }

    // Every tx that reaches a confirm page carries a uuid so that a retry of
    // the same tx can be matched against the background's broadcast record
    // (OK-65147). Callers that ask for a fresh uuid still get one.
    if (withUuid || !newUnsignedTx.uuid) {
      newUnsignedTx.uuid = generateUUID();
    }

    newUnsignedTx.accountId = accountId;
    newUnsignedTx.networkId = networkId;
    newUnsignedTx.indexedAccountId = account.indexedAccountId;

    return newUnsignedTx;
  }

  @backgroundMethod()
  async signMessage(params: ISignMessageOptions) {
    return this.signMessageInternal(params);
  }

  @toastIfError()
  async signMessageInternal(
    {
      unsignedMessage,
      networkId,
      accountId,
      useNonBlockingKdf,
    }: ISignMessageOptions,
    externalSignGuard?: IExternalSignGuard,
  ) {
    assertAccountCanSign(accountId);
    if (
      networkUtils.isBTCNetwork(networkId) &&
      unsignedMessage &&
      'message' in unsignedMessage
    )
      assertNoHardwareCloudSyncSigningRequest(unsignedMessage.message);
    const vault = await vaultFactory.getVault({
      networkId,
      accountId,
    });
    let validUnsignedMessage = unsignedMessage;
    if (unsignedMessage) {
      // TODO fix message format and params in vault
      validUnsignedMessage = getValidUnsignedMessage(unsignedMessage);
    }

    if (!validUnsignedMessage) {
      throw new OneKeyLocalError('Invalid unsigned message');
    }
    if (
      networkUtils.isBTCNetwork(networkId) &&
      'message' in validUnsignedMessage
    )
      assertNoHardwareCloudSyncSigningRequest(validUnsignedMessage.message);

    const kdfParams = useNonBlockingKdf
      ? getPbkdf2KdfParamsForNonDbTxNoCache()
      : undefined;

    const { password, deviceParams } =
      await this.backgroundApi.servicePassword.promptPasswordVerifyByAccount({
        accountId,
        reason: EReasonForNeedPassword.CreateTransaction,
        kdfParams,
      });
    const signedMessage =
      await this.backgroundApi.serviceHardwareUI.withHardwareProcessing(
        async () => {
          // A queued request can expire while another operation owns the lock.
          externalSignGuard?.assertActive();
          const signing = vault.keyring.signMessage({
            ...(externalSignGuard && { externalSignGuard }),
            messages: [validUnsignedMessage],
            password,
            deviceParams,
            ...kdfParams,
          });
          // Release the lock even when the provider never settles.
          const [_signedMessage] = await (externalSignGuard
            ? Promise.race([signing, externalSignGuard.interrupted])
            : signing);
          return _signedMessage;
        },
        {
          deviceParams,
          debugMethodName: 'serviceSend.signMessage',
          stageConfirmContent:
            buildStageConfirmContentForMessage(validUnsignedMessage),
        },
      );

    return signedMessage;
  }

  @backgroundMethod()
  async getRawTransactions({
    networkId,
    txids,
    retries = 5,
  }: {
    networkId: string;
    txids: string[];
    retries?: number;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Wallet);

    // Split txids into chunks to avoid timeout due to large data volume
    const chunkSize = 10;
    const txidsChunks = [];
    for (let i = 0; i < txids.length; i += chunkSize) {
      txidsChunks.push(txids.slice(i, i + chunkSize));
    }

    const concurrencyLimit = 5;
    const limit = pLimit(concurrencyLimit);

    // Process each chunk concurrently with retry mechanism
    const fetchChunk = async (chunk: string[]) => {
      const run = async () => {
        const resp = await client.post<{
          data: { transactionMap: Record<string, { rawTx: string }> };
        }>(
          '/wallet/v1/network/raw-transaction/list',
          {
            networkId,
            hashList: chunk,
          },
          {
            timeout: timerUtils.getTimeDurationMs({ minute: 1 }),
          },
        );
        return resp.data.data.transactionMap;
      };

      // Retry configuration: 5 retries (by default) with 3s interval
      return pRetry(run, {
        retries,
        minTimeout: timerUtils.getTimeDurationMs({ seconds: 3 }),
        onFailedAttempt: (error) => {
          defaultLogger.transaction.send.rawTxFetchFailed({
            network: networkId,
            txids: chunk,
            error: error.message,
            attemptNumber: error.attemptNumber,
            retriesLeft: error.retriesLeft,
          });
        },
      });
    };

    const limitedFetchTasks = txidsChunks.map((chunk) =>
      limit(() => fetchChunk(chunk)),
    );

    const results = await Promise.all(limitedFetchTasks);

    const transactionMap: Record<string, { rawTx: string }> = {};
    results.forEach((result) => {
      Object.assign(transactionMap, result);
    });

    return transactionMap;
  }

  @backgroundMethod()
  async getFrozenBalanceSetting({
    networkId,
    tokenDetails,
  }: {
    networkId: string;
    tokenDetails?: IFetchTokenDetailItem;
  }) {
    const vaultSettings =
      await this.backgroundApi.serviceNetwork.getVaultSettings({
        networkId,
      });
    if (!vaultSettings.hasFrozenBalance) {
      return false;
    }
    if (tokenDetails?.info) {
      return tokenDetails.info.isNative;
    }
    return vaultSettings.hasFrozenBalance;
  }

  @backgroundMethod()
  async checkAddressBeforeSending({
    networkId,
    fromAddress,
    toAddress,
  }: {
    fromAddress?: string;
    networkId: string;
    toAddress: string;
  }) {
    const { isContract, isScam } =
      await this.backgroundApi.serviceAccountProfile.getAddressAccountBadge({
        networkId,
        fromAddress,
        toAddress,
      });
    if (isContract || isScam) {
      await new Promise<boolean>((resolve, reject) => {
        const promiseId = this.backgroundApi.servicePromise.createCallback({
          resolve,
          reject,
        });
        appEventBus.emit(EAppEventBusNames.CheckAddressBeforeSending, {
          promiseId,
          type: isScam ? 'scam' : 'contract',
        });
      });
    }
  }

  @backgroundMethod()
  async releaseUnsignedTxs({
    networkId,
    accountId,
    unsignedTxs,
  }: {
    networkId: string;
    accountId: string;
    unsignedTxs: IUnsignedTxPro[];
  }): Promise<void> {
    const vault = await vaultFactory.getVault({ networkId, accountId });
    await Promise.all(
      unsignedTxs.map((unsignedTx) => vault.releaseUnsignedTx({ unsignedTx })),
    );
  }

  @backgroundMethod()
  @toastIfError()
  async precheckUnsignedTxs(params: {
    networkId: string;
    accountId: string;
    unsignedTxs: IUnsignedTxPro[];
    precheckTiming: ESendPreCheckTimingEnum;
    nativeAmountInfo?: INativeAmountInfo;
    feeInfos?: ISendSelectedFeeInfo[];
  }) {
    const vault = await vaultFactory.getVault({
      networkId: params.networkId,
      accountId: params.accountId,
    });
    for (let i = 0, len = params.unsignedTxs.length; i < len; i += 1) {
      const unsignedTx = params.unsignedTxs[i];
      await vault.precheckUnsignedTx({
        unsignedTx,
        precheckTiming: params.precheckTiming,
        nativeAmountInfo: params.nativeAmountInfo,
        feeInfo: params.feeInfos?.[i]?.feeInfo,
      });
    }
  }

  @backgroundMethod()
  async parseTransaction(params: {
    networkId: string;
    accountId: string;
    encodedTx: IEncodedTx;
    accountAddress?: string;
  }) {
    const { networkId, accountId, encodedTx } = params;
    if (
      isStarknetPrivateTransaction(networkId, encodedTx) ||
      (await isLocalWalletNetwork({ networkId }))
    ) {
      throw new OneKeyLocalError(
        'Privacy transactions must be reviewed locally',
      );
    }
    const vault = await vaultFactory.getVault({
      networkId,
      accountId,
    });
    let accountAddress = params.accountAddress;
    if (!accountAddress) {
      accountAddress =
        await this.backgroundApi.serviceAccount.getAccountAddressForApi({
          accountId,
          networkId,
        });
    }

    const { encodedTx: encodedTxToParse } =
      await vault.buildParseTransactionParams({
        encodedTx,
      });

    // parse-transaction is scoped to the xpub that built this encoded tx,
    // so here we always use the caller's own account xpub (not the merged
    // set in OK-52897 — those are other derive paths whose inputs are not
    // in this encodedTx). Failure to resolve the xpub is non-fatal: the
    // backend parses the tx from encodedTx regardless, xpub is only used
    // as an additional identity hint for the interaction-history check.
    let xpub: string | undefined;
    try {
      xpub =
        (await this.backgroundApi.serviceAccount.getAccountXpub({
          accountId,
          networkId,
        })) || undefined;
    } catch (error) {
      console.warn(
        'ServiceSend.parseTransaction: failed to resolve xpub, continuing without it',
        error,
      );
    }

    const client = await this.backgroundApi.serviceGas.getClient(
      EServiceEndpointEnum.Wallet,
    );
    const resp = await client.post<{ data: IParseTransactionResp }>(
      '/wallet/v1/account/parse-transaction',
      {
        networkId,
        accountAddress,
        encodedTx: encodedTxToParse,
        xpub,
      },
      {
        headers:
          await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
            accountId,
          }),
      },
    );
    return resp.data.data;
  }

  @backgroundMethod()
  async validateMemo(params: {
    networkId: string;
    accountId?: string;
    memo: string;
    tokenAddress?: string;
  }) {
    const { networkId, accountId, memo, tokenAddress } = params;
    if (accountId) {
      const vault = await vaultFactory.getVault({ networkId, accountId });
      return vault.validateMemo(memo, tokenAddress);
    }

    return (await vaultFactory.getChainOnlyVault({ networkId })).validateMemo(
      memo,
      tokenAddress,
    );
  }

  // Contract-based OneToMany bulk send (EVM/TRON): split recipients into
  // chunks so each tx stays under per-tx gas/energy limits. Nonces chain from
  // prevNonce (e.g. after approve txs); uuids let retries skip sent chunks.
  // The split rule of a OneToMany bulk send: the amounts page announces the
  // tx count with it and prepareBulkSendTransferTxs splits by it.
  @backgroundMethod()
  async getBulkSendMaxTransfersPerTx(params: {
    networkId: string;
    accountId: string;
    isNativeToken: boolean;
    isSameAmount: boolean;
  }): Promise<number | undefined> {
    const { networkId, accountId, isNativeToken, isSameAmount } = params;
    const vault = await vaultFactory.getVault({ networkId, accountId });
    return vault.getBulkSendMaxTransfersPerTx({ isNativeToken, isSameAmount });
  }

  // The txs of a bulk send are built together and signed one after another,
  // and a TRON tx is refused by the node about 11 minutes after it was built
  // (TRON_TX_EXPIRATION_TIME). Builds the transfer of an unsigned tx again
  // right before its turn; everything else of the tx stays, the uuid
  // included, so an earlier broadcast of it is still found.
  @backgroundMethod()
  async rebuildBulkSendTransferTx(params: {
    networkId: string;
    accountId: string;
    unsignedTx: IUnsignedTxPro;
  }): Promise<IUnsignedTxPro> {
    const { networkId, accountId, unsignedTx } = params;
    const { transfersInfo } = unsignedTx;
    if (!transfersInfo?.length) return unsignedTx;
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const encodedTx = await vault.buildEncodedTx({ transfersInfo });
    return { ...unsignedTx, encodedTx };
  }

  @backgroundMethod()
  @toastIfError()
  async prepareBulkSendTransferTxs(params: {
    networkId: string;
    accountId: string;
    transfersInfo: ITransferInfo[];
    prevNonce?: number;
    // Txs this tracking id broadcast but has not recorded in history hold
    // nonces the next-nonce lookup cannot see; new txs start above them.
    sentTxsTrackingId?: string;
    // Highest nonce of the txs the caller keeps as they are because their
    // broadcast outcome is unknown. No lookup can see it either.
    keptTxNonce?: number;
  }): Promise<IUnsignedTxPro[]> {
    const {
      networkId,
      accountId,
      transfersInfo,
      sentTxsTrackingId,
      keptTxNonce,
    } = params;
    let { prevNonce } = params;
    const usedNonce = max(
      [
        ...Array.from(
          (sentTxsTrackingId &&
            this.batchBroadcastedTxs.get(sentTxsTrackingId)?.values()) ||
            [],
          (tx) =>
            tx.status === 'broadcasted' ? tx.unsignedTx.nonce : undefined,
        ),
        keptTxNonce,
      ].filter(isNumber),
    );
    if (isNil(prevNonce) && !isNil(usedNonce)) {
      const account = await this.backgroundApi.serviceAccount.getAccount({
        accountId,
        networkId,
      });
      const nextNonce = await this.getNextNonce({
        accountId,
        networkId,
        accountAddress: account.address,
      });
      prevNonce = Math.max(usedNonce, nextNonce - 1);
    }
    const maxTransfersPerTx = await this.getBulkSendMaxTransfersPerTx({
      networkId,
      accountId,
      isNativeToken: Boolean(transfersInfo[0]?.tokenInfo?.isNative),
      isSameAmount: bulkSendUtils.isSameAmountTransfers(transfersInfo),
    });
    const [firstChunk, ...restChunks] = bulkSendUtils.chunkBulkSendTransfers(
      transfersInfo,
      maxTransfersPerTx,
    );
    if (!firstChunk) return [];
    const prepareChunk = (chunkTransfers: ITransferInfo[], nonce?: number) =>
      this.prepareSendConfirmUnsignedTx({
        networkId,
        accountId,
        transfersInfo: chunkTransfers,
        prevNonce: nonce,
        withUuid: true,
      });
    // Nonces chain per chunk; with a known prevNonce all chunks build in
    // parallel, otherwise the first build fetches the base nonce.
    const firstTxPromise = prepareChunk(firstChunk, prevNonce);
    const baseNonce = isNil(prevNonce)
      ? (await firstTxPromise).nonce
      : prevNonce + 1;
    const restTxs = Promise.all(
      restChunks.map((chunkTransfers, index) =>
        prepareChunk(
          chunkTransfers,
          isNil(baseNonce) ? undefined : baseNonce + index,
        ),
      ),
    );
    const [firstTx, otherTxs] = await Promise.all([firstTxPromise, restTxs]);
    return [firstTx, ...otherTxs];
  }

  @backgroundMethod()
  @toastIfError()
  async buildBulkSendUnsignedTxs(params: {
    networkId: string;
    accountId: string;
    transfersInfo: ITransferInfo[];
  }): Promise<{ unsignedTxs: IUnsignedTxPro[]; ataCount?: number }> {
    const { networkId, accountId, transfersInfo } = params;
    const vault = await vaultFactory.getVault({ networkId, accountId });

    const { encodedTxs, transfersInfoChunks, ataCount } =
      await vault.buildBulkSendEncodedTxs({ transfersInfo });

    const account = await this.backgroundApi.serviceAccount.getAccount({
      accountId,
      networkId,
    });

    const unsignedTxs: IUnsignedTxPro[] = [];
    for (let i = 0; i < encodedTxs.length; i += 1) {
      const unsignedTx = await vault.buildUnsignedTx({
        encodedTx: encodedTxs[i],
        transfersInfo: transfersInfoChunks[i],
      });
      // Ensure transfersInfo is set on the unsigned tx for all chains
      // (some vaults like SOL don't propagate it from buildUnsignedTx params)
      unsignedTx.transfersInfo = transfersInfoChunks[i];
      unsignedTx.accountId = accountId;
      unsignedTx.networkId = networkId;
      unsignedTx.indexedAccountId = account.indexedAccountId;
      unsignedTx.uuid = generateUUID();
      unsignedTxs.push(unsignedTx);
    }

    return { unsignedTxs, ataCount };
  }
}

export default ServiceSend;
