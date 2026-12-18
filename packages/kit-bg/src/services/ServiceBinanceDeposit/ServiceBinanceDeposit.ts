import { Semaphore } from 'async-mutex';
import BigNumber from 'bignumber.js';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import {
  BINANCE_DEPOSIT_API_PREFIX,
  BINANCE_DEPOSIT_POLL_INTERVAL_MS,
  BINANCE_DEPOSIT_RETRY_INTERVAL_MS,
  BINANCE_DEPOSIT_TOKEN_REGEX,
  EBinanceDepositLocalErrorCode,
} from '@onekeyhq/shared/src/consts/binanceDepositConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import secureStorageInstance from '@onekeyhq/shared/src/storage/instance/secureStorageInstance';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  findBinanceDepositAsset,
  generateBinanceDepositSessionKey,
  getBinanceDepositPhase,
  getBinanceDepositReturnDeadline,
  isAllowedBinanceDepositLink,
  isBinanceDepositAwaitingReturn,
  isBinanceDepositNetwork,
  isBinanceDepositResumable,
  isSameBinanceDepositAddress,
  isSameBinanceDepositDestination,
  normalizeBinanceDepositTxHash,
} from '@onekeyhq/shared/src/utils/binanceDepositUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import {
  EBinanceDepositErrorCode,
  EBinanceDepositSessionStatus,
} from '@onekeyhq/shared/types/binanceDeposit';
import type {
  IBinanceDepositAsset,
  IBinanceDepositAuthorizedDestination,
  IBinanceDepositFailReason,
  IBinanceDepositLocalSession,
  IBinanceDepositSessionView,
  IBinanceDepositSnapshot,
} from '@onekeyhq/shared/types/binanceDeposit';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import { EDecodedTxStatus, EReplaceTxType } from '@onekeyhq/shared/types/tx';

import { devSettingsPersistAtom } from '../../states/jotai/atoms';
import { vaultFactory } from '../../vaults/factory';
import ServiceBase from '../ServiceBase';

import {
  isBinanceDepositTransferFor,
  readBinanceDepositTransfer,
} from './binanceDepositPreparedTransfer';
import {
  PENDING_VIEW_STATUSES,
  isRecord,
  mergeView,
  parseSessionView,
} from './binanceDepositSessionView';

import type { IBinanceDepositTransfer } from './binanceDepositPreparedTransfer';

// expo-secure-store only accepts keys matching ^[\w.-]+$.
const SESSION_KEY_STORAGE_PREFIX = 'onekey_bcd_sk.';
// The local ids of the session keys held in secure storage, kept in secure
// storage too. It outlives the clearing of app storage, so a key whose
// erasure failed is still found by the next App Reset.
const SESSION_KEY_INDEX_STORAGE_KEY = 'onekey_bcd_sk_index';
// A local id becomes part of a storage key name.
const SESSION_KEY_LOCAL_ID_REGEX = /^[\w-]{1,64}$/;
// Create may wait on two upstream calls of 30 seconds each.
const CREATE_TIMEOUT_MS = 75_000;
const REPORT_RETRY_DELAYS_MS = [0, 5000, 15_000, 45_000, 120_000, 300_000];
// How long a transfer that can still be replaced is followed to the hash it
// confirms under, and how often it is looked at: closely at first, as most
// confirm within a minute.
const REPORT_CONFIRM_WINDOW_MS = 30 * 60 * 1000;
const REPORT_CONFIRM_DELAYS_MS = [
  5000, 5000, 10_000, 10_000, 15_000, 15_000, 30_000, 30_000, 60_000,
];
// A transfer is replaced a few times at most; the chain is never followed
// further than this.
const REPORT_REPLACEMENT_CHAIN_MAX = 16;

type IRequestResult =
  | { ok: true; data: unknown }
  // `code` is absent when no business verdict came back.
  | { ok: false; code?: number };

type IReleaseCheck =
  // The server still releases the address the session holds; `minAmount` is
  // the minimum it names now.
  | { stands: true; minAmount?: string }
  // The session was closed for this reason.
  | { stands: false; failReason: IBinanceDepositFailReason }
  // Nothing was decided about the address: no answer, or a refusal that says
  // nothing about it (a pause, the rate limit, a service error).
  | { stands: false; failReason?: undefined; code?: number };

// What became of a broadcast deposit: still open, confirmed under `txid`, or
// over without a deposit to report (`txid` absent).
type IDepositTxOutcome = { settled: false } | { settled: true; txid?: string };

@backgroundClass()
class ServiceBinanceDeposit extends ServiceBase {
  // Memory only: the link is a bearer credential and is never persisted.
  private memoryLink: { localId: string; link: string } | undefined;

  // A bind is running or about to start; further returns are dropped.
  private bindPending = false;

  // The transaction the latest check before signing was for, by its uuid,
  // and the transfer that check passed, for the signing step to hold the
  // final payload against. Without a transfer the check has not passed, and
  // the transaction is not signed. Memory only; the next check replaces it.
  private signGuard:
    | {
        localId: string;
        accountId: string;
        uuid: string;
        networkId?: string;
        transfer?: IBinanceDepositTransfer;
      }
    | undefined;

  private lastQueryAt = 0;

  // Starts and retries run one after another, so a tap after a cancel can't
  // race a create that is still running.
  private createLock = new Semaphore(1);

  // The session key index is read, changed and written back as one step,
  // and a key is stored under the same lock: App Reset erases under it.
  private keyIndexLock = new Semaphore(1);

  // Keys an App Reset could not erase, for its retry in this process.
  private unerasedKeyIds: string[] = [];

  // The start running for an asset. A start that arrives while it runs is
  // the same tap twice, or a tap after a cancel: it gets the same answer.
  private runningStarts = new Map<string, Promise<IBinanceDepositSnapshot>>();

  // Throws when the list can't be fetched, so the caller can keep what it
  // has; undefined means Binance doesn't accept the token. The list is
  // fetched on its own whenever Send opens, so the error carries no toast.
  @backgroundMethod()
  async getDepositAsset(params: {
    networkId: string;
    symbol: string;
    contractAddress?: string;
    isNative: boolean;
  }): Promise<IBinanceDepositAsset | undefined> {
    const assets = await this.backgroundApi.serviceToken
      .getBinanceSupportedAssets()
      .catch(() => {
        throw this.buildError(EBinanceDepositLocalErrorCode.RequestFailed);
      });
    return findBinanceDepositAsset({ assets, ...params });
  }

  // Local read: a start for this asset would pick up an address already
  // released that no Send page has been handed yet, after asking the server
  // whether it still stands.
  @backgroundMethod()
  async hasResumableAddress(asset: IBinanceDepositAsset): Promise<boolean> {
    const existing =
      await this.backgroundApi.simpleDb.binanceDeposit.getSession();
    return (
      existing?.status === EBinanceDepositSessionStatus.AUTHORIZED &&
      isBinanceDepositResumable(existing, asset, Date.now())
    );
  }

  @backgroundMethod()
  async startSession(
    asset: IBinanceDepositAsset,
  ): Promise<IBinanceDepositSnapshot> {
    const key = [
      asset.networkId,
      asset.cryptoCurrency,
      asset.contractAddress ?? '',
    ].join(':');
    const running = this.runningStarts.get(key);
    if (running) {
      return running;
    }
    const start = this.createLock
      .runExclusive(() => this.startSessionNow(asset))
      .finally(() => {
        if (this.runningStarts.get(key) === start) {
          this.runningStarts.delete(key);
        }
      });
    this.runningStarts.set(key, start);
    return start;
  }

  // A new session gets a new key. One still waiting for its authorization
  // is picked up for the same asset instead, and so is a released address no
  // Send page has been handed yet. An address that was on a page is not: the
  // entry authorizes again, as the user may mean another Binance account by
  // now.
  private async startSessionNow(
    asset: IBinanceDepositAsset,
  ): Promise<IBinanceDepositSnapshot> {
    // The entry is only offered on these networks; a start for another one
    // did not come from it.
    if (!isBinanceDepositNetwork(asset.networkId)) {
      throw this.buildError(EBinanceDepositLocalErrorCode.InvalidState);
    }
    const existing =
      await this.backgroundApi.simpleDb.binanceDeposit.getSession();
    if (existing && isBinanceDepositResumable(existing, asset, Date.now())) {
      if (existing.status === 'LOCAL_PENDING_CREATE') {
        // Still waiting for its create. The start before this one has
        // finished and a Try again would use the same key, so the create is
        // sent again with it; the server maps it to the same session.
        // Without the key the session starts over.
        const sessionKey = await this.readSessionKey(existing.localId);
        if (sessionKey) {
          return this.runCreate(existing, sessionKey);
        }
      } else if (existing.status === EBinanceDepositSessionStatus.AUTHORIZED) {
        // A released address is picked up only while the server still
        // stands by it. Without a verdict it is picked up too, and the
        // pre-sign check asks again. A conflict ends here as one; any other
        // end goes back to Binance.
        const check = await this.checkReleasedAddress(existing);
        if (
          check.stands ||
          !check.failReason ||
          check.failReason === 'conflict'
        ) {
          // Handed to the page that started this: picked up once.
          return this.toSnapshot(await this.markDestinationSeen(existing));
        }
      } else {
        return this.toSnapshot(existing);
      }
    }
    await this.discardSession();
    const localId = generateUUID();
    const sessionKey = generateBinanceDepositSessionKey();
    if (!(await this.storeSessionKey(localId, sessionKey))) {
      throw this.buildError(EBinanceDepositLocalErrorCode.StorageUnavailable);
    }
    const now = Date.now();
    const session: IBinanceDepositLocalSession = {
      localId,
      networkId: asset.networkId,
      cryptoCurrency: asset.cryptoCurrency,
      contractAddress: asset.contractAddress,
      requiresAddressTag: asset.requiresAddressTag,
      status: 'LOCAL_PENDING_CREATE',
      createdAt: now,
      updatedAt: now,
    };
    await this.backgroundApi.simpleDb.binanceDeposit.setSession(session);
    return this.runCreate(session, sessionKey);
  }

  // Reuses the key of the first attempt, so a create that timed out here but
  // landed on the server maps to that same session.
  @backgroundMethod()
  async retryCreate(localId: string): Promise<IBinanceDepositSnapshot> {
    return this.createLock.runExclusive(async () => {
      const session = await this.getSession(localId);
      if (!session) {
        throw this.buildError(EBinanceDepositLocalErrorCode.InvalidState);
      }
      if (session.status !== 'LOCAL_PENDING_CREATE') {
        return this.toSnapshot(session);
      }
      const sessionKey = await this.readSessionKey(localId);
      if (!sessionKey) {
        throw this.buildError(EBinanceDepositLocalErrorCode.StorageUnavailable);
      }
      return this.runCreate(session, sessionKey);
    });
  }

  private async runCreate(
    session: IBinanceDepositLocalSession,
    sessionKey: string,
  ): Promise<IBinanceDepositSnapshot> {
    const { localId } = session;
    // The server's clock starts when a create lands, which may be this one:
    // an earlier attempt may never have reached it.
    await this.updateSession(localId, (s) => ({
      ...s,
      createFailed: false,
      createdAt: Date.now(),
    }));
    const body: Record<string, string> = {
      sessionKey,
      networkId: session.networkId,
      cryptoCurrency: session.cryptoCurrency,
    };
    if (session.contractAddress) {
      body.contractAddress = session.contractAddress;
    }
    const result = await this.request(
      '/deposit/sessions',
      body,
      CREATE_TIMEOUT_MS,
    );
    const view = result.ok ? parseSessionView(result.data) : undefined;
    if (
      !view &&
      (result.ok ||
        result.code === undefined ||
        result.code === EBinanceDepositErrorCode.ServiceError)
    ) {
      // No verdict: the session and its key stay for a retry.
      return this.toSnapshot(
        await this.updateSession(localId, (s) => ({
          ...s,
          createFailed: true,
        })),
      );
    }
    if (!view) {
      await this.discardSession(localId);
      // The list that offered this asset is out of date.
      if (
        !result.ok &&
        (result.code === EBinanceDepositErrorCode.CapabilityStale ||
          result.code === EBinanceDepositErrorCode.FeatureDisabled ||
          result.code === EBinanceDepositErrorCode.DepositDisabled)
      ) {
        void this.backgroundApi.serviceToken._getBinanceSupportedAssetsMemo.clear();
      }
      throw this.buildError(result.ok ? undefined : result.code);
    }
    return this.toSnapshot(await this.applyView(localId, view));
  }

  @backgroundMethod()
  async prepareOpenLink(localId: string): Promise<{ link: string }> {
    let session = await this.getSession(localId);
    if (
      session?.status === EBinanceDepositSessionStatus.INIT &&
      this.memoryLink?.localId !== localId
    ) {
      // Lost with a background restart; the INIT view carries it again.
      session = await this.querySession(session);
    }
    const link =
      this.memoryLink?.localId === localId ? this.memoryLink.link : undefined;
    if (
      !session ||
      session.status !== EBinanceDepositSessionStatus.INIT ||
      session.failReason ||
      !link
    ) {
      throw this.buildError(EBinanceDepositLocalErrorCode.InvalidState);
    }
    if (session.linkExpireTime && session.linkExpireTime <= Date.now()) {
      await this.failSession(localId, 'expired');
      throw this.buildError(EBinanceDepositLocalErrorCode.InvalidState);
    }
    // Recorded before the link leaves: only then is a return accepted.
    await this.updateSession(localId, (s) => ({
      ...s,
      linkOpenedAt: s.linkOpenedAt ?? Date.now(),
    }));
    return { link };
  }

  // Resolves with the asset of the session the return was taken for.
  @backgroundMethod()
  async handleDepositReturn({
    returnNonce,
  }: {
    returnNonce: string;
  }): Promise<
    | Pick<IBinanceDepositLocalSession, 'networkId' | 'cryptoCurrency'>
    | undefined
  > {
    if (!BINANCE_DEPOSIT_TOKEN_REGEX.test(returnNonce) || this.bindPending) {
      return undefined;
    }
    this.bindPending = true;
    let handedOff = false;
    try {
      const session =
        await this.backgroundApi.simpleDb.binanceDeposit.getSession();
      if (!session || !isBinanceDepositAwaitingReturn(session, Date.now())) {
        return undefined;
      }
      // Not awaited: the bind may be retried for minutes.
      handedOff = true;
      void this.runBind(session.localId, returnNonce).finally(() => {
        this.bindPending = false;
      });
      return {
        networkId: session.networkId,
        cryptoCurrency: session.cryptoCurrency,
      };
    } finally {
      if (!handedOff) {
        this.bindPending = false;
      }
    }
  }

  private async runBind(localId: string, returnNonce: string): Promise<void> {
    for (;;) {
      const session = await this.getSession(localId);
      if (!session?.sessionId || session.destination || session.failReason) {
        return;
      }
      if (Date.now() >= getBinanceDepositReturnDeadline(session)) {
        await this.failSession(localId, 'expired');
        return;
      }
      const sessionKey = await this.readSessionKey(localId);
      const result = sessionKey
        ? await this.request(`/deposit/sessions/${session.sessionId}/bind`, {
            sessionKey,
            returnNonce,
          })
        : undefined;
      if (result?.ok) {
        const view = parseSessionView(result.data, session.sessionId);
        if (view) {
          await this.applyView(localId, view);
          // INIT: the authorization is not confirmed yet; the same nonce is
          // tried again after the server's cooldown.
          if (!PENDING_VIEW_STATUSES.has(view.status)) {
            return;
          }
        }
      } else if (result?.code === EBinanceDepositErrorCode.BindProofInvalid) {
        // The server holds no such nonce for this session: it came with an
        // older return, or the session is over. Only the session's own
        // status tells the two apart, so the key stays until the server
        // says the session ended. One still waiting takes the return that
        // belongs to it; this nonce is not tried again.
        await this.querySession(session);
        return;
      } else if (
        result?.code !== undefined &&
        result.code !== EBinanceDepositErrorCode.DepositDisabled &&
        result.code !== EBinanceDepositErrorCode.ServiceError
      ) {
        await this.failSession(localId, 'session_lost');
        return;
      }
      // An INIT view, 14002 (the nonce stays valid), a service error or no
      // verdict: try again until the deadline.
      await timerUtils.wait(BINANCE_DEPOSIT_RETRY_INTERVAL_MS);
    }
  }

  // Local read; asks the server at most every few seconds while the session
  // waits for the authorization.
  @backgroundMethod()
  async getSnapshot(
    localId: string,
  ): Promise<IBinanceDepositSnapshot | undefined> {
    let session = await this.getSession(localId);
    if (session?.sessionId && !session.failReason && !session.destination) {
      const now = Date.now();
      if (now >= getBinanceDepositReturnDeadline(session)) {
        session = await this.failSession(localId, 'expired');
      } else if (
        !this.bindPending &&
        now - this.lastQueryAt >= BINANCE_DEPOSIT_POLL_INTERVAL_MS
      ) {
        session = await this.querySession(session);
      }
    }
    // Only a Send page following the session asks for it: the address is on
    // that page from here on.
    return session
      ? this.toSnapshot(await this.markDestinationSeen(session))
      : undefined;
  }

  // Records that a released address was handed to a Send page. From then on
  // a new entry authorizes again instead of picking the address up.
  private async markDestinationSeen(
    session: IBinanceDepositLocalSession,
  ): Promise<IBinanceDepositLocalSession | undefined> {
    const current = await this.getSession(session.localId);
    if (
      current?.status !== EBinanceDepositSessionStatus.AUTHORIZED ||
      !current.destination ||
      current.failReason ||
      current.destinationSeenAt
    ) {
      return current;
    }
    return this.updateSession(session.localId, (s) => ({
      ...s,
      destinationSeenAt: s.destinationSeenAt ?? Date.now(),
    }));
  }

  // Runs on the confirm page right before signing: the transfer has to go to
  // the destination the user saw, and the server has to still release it.
  // What the amount page handed over says what the user saw; what is signed
  // is the prepared transaction, so the recipient, the tag, the asset and
  // the amount are read from that transaction and held against the
  // destination as well. The error code tells a conflict (VerifyFailed) from
  // an address that is simply gone (DestinationInvalid), from a pause or the
  // rate limit (the server's code) and from no answer or a transaction that
  // could not be read (VerifyUnavailable); the last two leave the session as
  // it is, and so does a transaction that sends another amount than the one
  // approved.
  @backgroundMethod()
  async verifyBeforeSign({
    localId,
    toAddress,
    memo,
    accountId,
    unsignedTx,
    isPreSign,
    amount,
    nativeMaxSendAmount,
  }: {
    localId: string;
    toAddress: string;
    memo?: string;
    // The transaction as the confirm page is about to sign it.
    accountId?: string;
    unsignedTx?: IUnsignedTxPro;
    // The last check before the signature: it does not pass without that
    // transaction. An earlier check, such as the one before a paid TRON
    // energy rental, has none yet.
    isPreSign?: boolean;
    // The amount the amount page put in the transfer.
    amount?: string;
    // What a native Max send carries once the confirm page took the fee out.
    nativeMaxSendAmount?: string;
  }): Promise<void> {
    // A new check stands in for the one before it. Until this one passes,
    // the transaction it is for is not signed.
    if (this.signGuard?.localId === localId) {
      this.signGuard = undefined;
    }
    if (isPreSign && accountId && unsignedTx?.uuid) {
      this.signGuard = { localId, accountId, uuid: unsignedTx.uuid };
    }
    const session = await this.getSession(localId);
    const shown = session?.destination;
    if (!session || !shown) {
      throw this.buildError(
        session?.failReason === 'conflict'
          ? EBinanceDepositLocalErrorCode.VerifyFailed
          : EBinanceDepositLocalErrorCode.DestinationInvalid,
      );
    }
    if (
      !(await this.isSameTargetAddress(
        session.networkId,
        toAddress,
        shown.address,
      )) ||
      (memo ?? '') !== (shown.addressTag ?? '')
    ) {
      await this.failSession(localId, 'conflict');
      throw this.buildError(EBinanceDepositLocalErrorCode.VerifyFailed);
    }
    let transfer: IBinanceDepositTransfer | undefined;
    if (isPreSign || (accountId && unsignedTx)) {
      // Before signing, the transaction also needs the uuid the signing step
      // knows it by: that step holds the payload it signs against this check.
      if (accountId && unsignedTx && (!isPreSign || unsignedTx.uuid)) {
        transfer = await this.readPreparedTransfer({
          session,
          accountId,
          unsignedTx,
        });
      }
      if (!transfer) {
        // Not read is not signed: the user confirms again.
        throw this.buildError(EBinanceDepositLocalErrorCode.VerifyUnavailable);
      }
      if (!(await this.isTransferToDestination(session, transfer))) {
        await this.failSession(localId, 'conflict');
        throw this.buildError(EBinanceDepositLocalErrorCode.VerifyFailed);
      }
      // The transaction may have been rebuilt by a remote service after the
      // user approved the send: a TRON transfer is, once energy was rented
      // for it or its Max amount was set. It has to send the amount the
      // user approved: what the confirm page left of a native Max send, or
      // else what the amount page put in the transfer. Nothing is wrong
      // with the address, so the session stays.
      const approvedAmount =
        !session.contractAddress && nativeMaxSendAmount !== undefined
          ? nativeMaxSendAmount
          : amount;
      if (
        isPreSign &&
        approvedAmount !== undefined &&
        !transfer.amount.eq(approvedAmount)
      ) {
        throw this.buildError(EBinanceDepositLocalErrorCode.VerifyFailed);
      }
    }
    const check = await this.checkReleasedAddress(session);
    if (check.stands) {
      // After the server's answer: it carries the minimum that holds now.
      this.assertMinimum({
        session,
        minAmount: check.minAmount,
        transfer,
        amount,
        nativeMaxSendAmount,
      });
      if (isPreSign && transfer && accountId && unsignedTx?.uuid) {
        this.signGuard = {
          localId,
          accountId,
          uuid: unsignedTx.uuid,
          networkId: session.networkId,
          transfer,
        };
      }
      return;
    }
    if (!check.failReason) {
      throw this.buildError(
        check.code === EBinanceDepositErrorCode.FeatureDisabled ||
          check.code === EBinanceDepositErrorCode.DepositDisabled ||
          check.code === EBinanceDepositErrorCode.RateLimited
          ? check.code
          : EBinanceDepositLocalErrorCode.VerifyUnavailable,
      );
    }
    throw this.buildError(
      check.failReason === 'conflict'
        ? EBinanceDepositLocalErrorCode.VerifyFailed
        : EBinanceDepositLocalErrorCode.DestinationInvalid,
    );
  }

  // Called by the send service with the transaction as it goes to the
  // signer, after every step that may still rewrite it. A transaction the
  // check before signing was asked about is signed as that check read it, or
  // not at all: the check passed, and the payload has the same recipient,
  // asset, tag and amount, for a session that still holds its address. Any
  // other transaction is left alone.
  async assertSigningPayload({
    networkId,
    accountId,
    unsignedTx,
  }: {
    networkId: string;
    accountId: string;
    unsignedTx: IUnsignedTxPro;
  }): Promise<void> {
    const guard = this.signGuard;
    if (!guard || !unsignedTx.uuid || unsignedTx.uuid !== guard.uuid) {
      return;
    }
    const checked = guard.transfer;
    const session = checked ? await this.getSession(guard.localId) : undefined;
    const transfer =
      session?.destination &&
      guard.networkId === networkId &&
      guard.accountId === accountId
        ? await this.readPreparedTransfer({ session, accountId, unsignedTx })
        : undefined;
    if (
      !checked ||
      !transfer ||
      transfer.to !== checked.to ||
      transfer.contractAddress !== checked.contractAddress ||
      transfer.tag !== checked.tag ||
      !transfer.amount.eq(checked.amount)
    ) {
      // Thrown inside the send, past the confirm page's own check: it has to
      // say what happened by itself.
      throw new OneKeyLocalError({
        code: EBinanceDepositLocalErrorCode.VerifyFailed,
        message: appLocale.intl.formatMessage({
          id: ETranslations.binance_deposit_verify_failed__title,
        }),
      });
    }
  }

  // The amount page holds the amount against Binance's minimum, and two
  // things can change after it. The minimum itself may have been raised: the
  // one the server names at this check is the one that counts. And the
  // amount can differ from the one that page put in the transfer: the confirm
  // page takes the fee out of a native Max send, a vault may do so on its
  // own, and a token amount is only what the form says until it is read back
  // from the prepared transaction. So the amount that transaction sends is
  // the one held against the minimum. A token amount the form also named
  // counts for no more than the smaller of the two; before there is a
  // transaction, the form's amount is all there is.
  private assertMinimum({
    session,
    minAmount,
    transfer,
    amount,
    nativeMaxSendAmount,
  }: {
    session: IBinanceDepositLocalSession;
    minAmount?: string;
    transfer?: IBinanceDepositTransfer;
    amount?: string;
    nativeMaxSendAmount?: string;
  }): void {
    const minimum = new BigNumber(minAmount ?? 0);
    if (!minimum.isFinite() || !minimum.gt(0)) {
      return;
    }
    const isNative = !session.contractAddress;
    let sent: BigNumber | undefined;
    if (transfer) {
      sent =
        isNative || amount === undefined
          ? transfer.amount
          : BigNumber.min(transfer.amount, amount);
    } else if (amount !== undefined) {
      sent = new BigNumber(amount);
    } else {
      // Nothing was handed over to hold against the minimum.
      return;
    }
    // No more than what the confirm page left of a Max send is sent,
    // whatever a vault's decode made of the transaction.
    if (isNative && nativeMaxSendAmount !== undefined) {
      sent = BigNumber.min(sent, nativeMaxSendAmount);
    }
    if (!sent.isFinite()) {
      // Not read is not checked: the user confirms again.
      throw this.buildError(EBinanceDepositLocalErrorCode.VerifyUnavailable);
    }
    if (sent.lt(minimum)) {
      // Names the minimum the amount was held against, for the message and
      // for the amount page.
      throw this.buildError(EBinanceDepositLocalErrorCode.BelowMinimum, {
        minAmount: minimum.toFixed(),
      });
    }
  }

  // The one transfer the prepared transaction makes, as the network it is
  // signed on decodes it, or nothing when it could not be read as one.
  private async readPreparedTransfer({
    session,
    accountId,
    unsignedTx,
  }: {
    session: IBinanceDepositLocalSession;
    accountId: string;
    unsignedTx: IUnsignedTxPro;
  }): Promise<IBinanceDepositTransfer | undefined> {
    const { networkId } = session;
    try {
      // The decode reads the transaction's fields. Where the signer signs a
      // digest the transaction carries, that digest has to cover them.
      const vault = await vaultFactory.getVault({ networkId, accountId });
      if (!(await vault.verifyUnsignedTxDigest(unsignedTx))) {
        return undefined;
      }
      const decodedTx = await this.backgroundApi.serviceSend.buildDecodedTx({
        networkId,
        accountId,
        unsignedTx,
      });
      return readBinanceDepositTransfer({
        networkId,
        decodedTx,
        unsignedTx,
        expectsTag: !!session.destination?.addressTag,
      });
    } catch {
      return undefined;
    }
  }

  // The transfer sends the session's asset to the address the session
  // holds, with the tag that address was released with.
  private async isTransferToDestination(
    session: IBinanceDepositLocalSession,
    transfer: IBinanceDepositTransfer,
  ): Promise<boolean> {
    const { networkId, destination } = session;
    return (
      !!destination &&
      isBinanceDepositTransferFor({
        transfer,
        networkId,
        contractAddress: session.contractAddress,
        addressTag: destination.addressTag,
      }) &&
      this.isSameTargetAddress(networkId, transfer.to, destination.address)
    );
  }

  // Best effort, after the broadcast, while the app runs; the transaction
  // itself is never sent again. The server keeps only the first hash it is
  // given, so the hash reported is the one the deposit confirmed under.
  @backgroundMethod()
  async reportDeposit({
    localId,
    txid,
    senderAddress,
    accountId,
  }: {
    localId: string;
    txid: string;
    senderAddress: string;
    // The account that signed, for following the transfer in its history.
    accountId?: string;
  }): Promise<void> {
    const session = await this.getSession(localId);
    const sessionKey = await this.readSessionKey(localId);
    if (!session?.sessionId || !session.destination || !sessionKey || !txid) {
      return;
    }
    // A sign-only transaction id is not on chain.
    const devSettings = await devSettingsPersistAtom.get();
    if (devSettings.enabled && devSettings.settings?.alwaysSignOnlySendTx) {
      return;
    }
    // Everything the report needs is taken now: by the time the transfer
    // confirms, a new deposit may have replaced this session and its key.
    void this.runReport({
      localId,
      sessionId: session.sessionId,
      sessionKey,
      destination: session.destination,
      senderAddress,
      accountId,
      txid,
    }).catch(() => undefined);
  }

  private async runReport({
    localId,
    sessionId,
    sessionKey,
    destination,
    senderAddress,
    accountId,
    txid,
  }: {
    localId: string;
    sessionId: string;
    sessionKey: string;
    destination: IBinanceDepositAuthorizedDestination;
    senderAddress: string;
    accountId?: string;
    txid: string;
  }) {
    const confirmedTxid = await this.resolveConfirmedTxid({
      destination,
      accountId,
      txid,
    }).catch(() => undefined);
    if (confirmedTxid) {
      const body = {
        sessionKey,
        txHash: normalizeBinanceDepositTxHash({
          networkId: destination.networkId,
          txid: confirmedTxid,
        }),
        senderAddress,
      };
      for (const delayMs of REPORT_RETRY_DELAYS_MS) {
        if (delayMs) {
          await timerUtils.wait(delayMs);
        }
        const result = await this.request(
          `/deposit/sessions/${sessionId}/report`,
          body,
        );
        const isRetryable =
          !result.ok &&
          (result.code === undefined ||
            result.code === EBinanceDepositErrorCode.ServiceError);
        // Accepted, or a final verdict such as 14005.
        if (!isRetryable) {
          break;
        }
      }
    }
    await this.discardSession(localId);
  }

  // The hash the deposit confirmed under, or nothing when there is no
  // deposit to report. On a network whose transactions cannot be replaced
  // that is the broadcast hash, at once. Where a speed-up or a cancel can
  // replace the transfer under another hash, the transfer and the
  // replacements this app made of it are followed until one of them
  // confirms.
  private async resolveConfirmedTxid({
    destination,
    accountId,
    txid,
  }: {
    destination: IBinanceDepositAuthorizedDestination;
    accountId?: string;
    txid: string;
  }): Promise<string | undefined> {
    const { networkId } = destination;
    const vaultSettings =
      await this.backgroundApi.serviceNetwork.getVaultSettings({ networkId });
    if (!vaultSettings.replaceTxEnabled) {
      return txid;
    }
    if (!accountId) {
      return undefined;
    }
    const deadline = Date.now() + REPORT_CONFIRM_WINDOW_MS;
    for (let round = 0; ; round += 1) {
      // A look that failed is a look that saw nothing: the next one may.
      const outcome = await this.readDepositTxOutcome({
        destination,
        accountId,
        txid,
      }).catch((): IDepositTxOutcome => ({ settled: false }));
      if (outcome.settled) {
        return outcome.txid;
      }
      // Looked at once more after a pause that outlasted the window, as when
      // the system suspended the app.
      if (Date.now() >= deadline) {
        return undefined;
      }
      await timerUtils.wait(
        REPORT_CONFIRM_DELAYS_MS[
          Math.min(round, REPORT_CONFIRM_DELAYS_MS.length - 1)
        ],
      );
    }
  }

  // Local history links a speed-up or a cancel to the transaction it
  // replaced. Any of them may be the one that lands, the first included, so
  // each is asked about until one is final.
  private async readDepositTxOutcome({
    destination,
    accountId,
    txid,
  }: {
    destination: IBinanceDepositAuthorizedDestination;
    accountId: string;
    txid: string;
  }): Promise<IDepositTxOutcome> {
    const { networkId } = destination;
    const [accountAddress, xpub] = await Promise.all([
      this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      }),
      this.backgroundApi.serviceAccount.getAccountXpub({
        accountId,
        networkId,
      }),
    ]);
    const scope = { networkId, accountAddress, xpub };
    let historyId: string | undefined = accountUtils.buildLocalHistoryId({
      ...scope,
      txid,
    });
    const seen = new Set<string>();
    while (
      historyId &&
      !seen.has(historyId) &&
      seen.size < REPORT_REPLACEMENT_CHAIN_MAX
    ) {
      seen.add(historyId);
      const isBroadcast = seen.size === 1;
      const row =
        await this.backgroundApi.simpleDb.localHistory.getLocalHistoryTxById({
          ...scope,
          historyId,
        });
      // The row of the broadcast may not be saved yet, or may be gone.
      const candidateTxid = row?.decodedTx.txid ?? (isBroadcast ? txid : '');
      if (!candidateTxid) {
        break;
      }
      let status = row?.decodedTx.status;
      if (
        status !== EDecodedTxStatus.Confirmed &&
        status !== EDecodedTxStatus.Failed
      ) {
        // Not final in local history, which only moves while a page reads
        // it. `Dropped` there means replaced here, not that it cannot land.
        const details =
          await this.backgroundApi.serviceHistory.fetchHistoryTxDetails({
            accountId,
            networkId,
            txid: candidateTxid,
          });
        if (details?.data.status === EOnChainHistoryTxStatus.Success) {
          status = EDecodedTxStatus.Confirmed;
        } else if (details?.data.status === EOnChainHistoryTxStatus.Failed) {
          status = EDecodedTxStatus.Failed;
        }
      }
      if (status === EDecodedTxStatus.Failed) {
        // Landed without moving anything, and its nonce is spent.
        return { settled: true };
      }
      if (status === EDecodedTxStatus.Confirmed) {
        // A replacement is reported only as the deposit it replaced: a
        // speed-up that still sends the asset to the deposit address. A
        // cancel moved nothing there.
        if (isBroadcast) {
          return { settled: true, txid: candidateTxid };
        }
        const transfer =
          row && row.replacedType === EReplaceTxType.SpeedUp
            ? readBinanceDepositTransfer({
                networkId,
                decodedTx: row.decodedTx,
              })
            : undefined;
        const isDeposit =
          !!transfer &&
          isBinanceDepositTransferFor({
            transfer,
            networkId,
            contractAddress: destination.contractAddress,
          }) &&
          (await this.isSameTargetAddress(
            networkId,
            transfer.to,
            destination.address,
          ));
        return { settled: true, txid: isDeposit ? candidateTxid : undefined };
      }
      historyId = row?.replacedNextId;
    }
    return { settled: false };
  }

  @backgroundMethod()
  async discardSession(localId?: string): Promise<void> {
    // Compared and cleared in one write: a report that finishes while a new
    // deposit starts must not erase the session that replaced its own.
    const removed =
      await this.backgroundApi.simpleDb.binanceDeposit.clearSession(localId);
    if (!removed) {
      return;
    }
    if (this.memoryLink?.localId === removed.localId) {
      this.memoryLink = undefined;
    }
    await this.removeSessionKey(removed.localId);
  }

  // App Reset. Erases every session key secure storage still holds, those
  // whose earlier erasure failed included, and throws while one is left: the
  // reset then fails and is retried until the key is gone. The session is
  // dropped either way.
  async eraseForReset(): Promise<void> {
    const { binanceDeposit } = this.backgroundApi.simpleDb;
    // Gone already on a retry that comes after app storage was cleared.
    const session = await binanceDeposit.getSession().catch(() => undefined);
    this.memoryLink = undefined;
    this.signGuard = undefined;
    try {
      // Only a phone ever stores a session key.
      if (platformEnv.isNative) {
        await this.eraseSessionKeys(session?.localId);
      }
    } finally {
      // App storage refuses writes while a reset runs. Removing the record
      // is not one, with or without a session in it.
      await binanceDeposit.clearRawData();
    }
  }

  // Holds the lock every key is stored under, so a start cannot store one
  // behind it; from here on `storeSessionKey` refuses, as a reset is running.
  private async eraseSessionKeys(sessionLocalId?: string): Promise<void> {
    await this.keyIndexLock.runExclusive(async () => {
      if (await this.eraseAndroidSessionKeyEntries()) {
        this.unerasedKeyIds = [];
        return;
      }
      let index: string[] | undefined;
      try {
        index = await this.readKeyIndex();
      } catch {
        // Not read: what it names is not known to this attempt.
      }
      const localIds = new Set([...(index ?? []), ...this.unerasedKeyIds]);
      if (sessionLocalId && SESSION_KEY_LOCAL_ID_REGEX.test(sessionLocalId)) {
        if (index && !index.includes(sessionLocalId)) {
          // Named in the index before anything is erased: app storage, and
          // the session with it, is cleared after this stage either way.
          await this.writeKeyIndex([...index, sessionLocalId]).catch(
            () => undefined,
          );
        }
        localIds.add(sessionLocalId);
      }
      const left: string[] = [];
      for (const localId of localIds) {
        try {
          await secureStorageInstance.removeSecureItem(
            `${SESSION_KEY_STORAGE_PREFIX}${localId}`,
          );
        } catch {
          // Not logged: a native storage error may quote what it was given.
          left.push(localId);
        }
      }
      // Kept in memory too, for a retry in this process when the index
      // cannot take them.
      this.unerasedKeyIds = left;
      // An index that could not be read is not overwritten: it may name keys
      // this attempt never saw.
      if (index) {
        await this.writeKeyIndex(left);
      }
      if (!index || left.length) {
        throw new OneKeyLocalError({
          message: 'Binance deposit session key erasure failed',
          autoToast: false,
        });
      }
    });
  }

  // Android keeps the name of every entry in the clear, so the session keys
  // are removed by their names in the store: an index that cannot be read,
  // now or ever, leaves no key behind it. The index goes only after them.
  // False where the store has no such removal (another platform, Travel
  // Mode, a native build older than it): the index then leads to the keys.
  private async eraseAndroidSessionKeyEntries(): Promise<boolean> {
    if (!platformEnv.isNativeAndroid) {
      return false;
    }
    try {
      const removed =
        await secureStorageInstance.removeStoredSecureItemsWithPrefix?.(
          SESSION_KEY_STORAGE_PREFIX,
        );
      if (!removed) {
        return false;
      }
      await secureStorageInstance.removeSecureItem(
        SESSION_KEY_INDEX_STORAGE_KEY,
      );
      return true;
    } catch {
      // Not logged: a native storage error may quote what it was given.
      throw new OneKeyLocalError({
        message: 'Binance deposit session key erasure failed',
        autoToast: false,
      });
    }
  }

  // ---- internals ----

  // Asks the server whether it still releases the address the session holds,
  // and closes the session when it no longer does: as declined, expired or
  // lost when the server says so, as a conflict for any other answer.
  private async checkReleasedAddress(
    session: IBinanceDepositLocalSession,
  ): Promise<IReleaseCheck> {
    const { localId } = session;
    const shown = session.destination;
    const sessionKey = await this.readSessionKey(localId);
    if (!session.sessionId || !shown || !sessionKey) {
      await this.failSession(localId, 'session_lost');
      return { stands: false, failReason: 'session_lost' };
    }
    const result = await this.request(
      `/deposit/sessions/${session.sessionId}/query`,
      { sessionKey },
    );
    if (!result.ok) {
      // `session not found`: the server no longer knows this key.
      if (result.code === EBinanceDepositErrorCode.InvalidParams) {
        await this.failSession(localId, 'session_lost');
        return { stands: false, failReason: 'session_lost' };
      }
      if (result.code === EBinanceDepositErrorCode.SecurityConflict) {
        await this.failSession(localId, 'conflict');
        return { stands: false, failReason: 'conflict' };
      }
      return { stands: false, code: result.code };
    }
    const view = parseSessionView(result.data, session.sessionId);
    if (
      view?.status === EBinanceDepositSessionStatus.AUTHORIZED &&
      view.authorizedDestination &&
      isSameBinanceDepositDestination(view.authorizedDestination, shown)
    ) {
      // The minimum is not part of what identifies the address and may be
      // raised while the session lasts. The latest one named is kept: for
      // the check before signing, and for the amount page when the user goes
      // back. An answer that names none leaves the one already held.
      const minAmount = view.authorizedDestination.minAmount ?? shown.minAmount;
      if (minAmount !== shown.minAmount) {
        await this.updateSession(localId, (s) =>
          s.destination
            ? { ...s, destination: { ...s.destination, minAmount } }
            : s,
        );
      }
      return { stands: true, minAmount };
    }
    // A decline or an expiry closes the session as such; a changed
    // destination, a status that went back or an answer that can't be read
    // closes it as a conflict.
    const merged = view ? await this.applyView(localId, view) : undefined;
    if (merged?.failReason && merged.failReason !== 'conflict') {
      return { stands: false, failReason: merged.failReason };
    }
    await this.failSession(localId, 'conflict');
    return { stands: false, failReason: 'conflict' };
  }

  // The amount page validates the recipient again, which can re-encode it (a
  // TON bounce flag, a BCH address prefix). A difference in text alone is
  // settled by the network's normalized form.
  private async isSameTargetAddress(
    networkId: string,
    a: string,
    b: string,
  ): Promise<boolean> {
    if (isSameBinanceDepositAddress({ networkId, a, b })) {
      return true;
    }
    const [first, second] = await Promise.all(
      [a, b].map((address) =>
        this.backgroundApi.serviceValidator
          .localValidateAddress({ networkId, address })
          .catch(() => undefined),
      ),
    );
    return (
      !!first?.isValid &&
      !!second?.isValid &&
      !!first.normalizedAddress &&
      first.normalizedAddress === second.normalizedAddress
    );
  }

  private async querySession(
    session: IBinanceDepositLocalSession,
  ): Promise<IBinanceDepositLocalSession | undefined> {
    const sessionKey = await this.readSessionKey(session.localId);
    if (!session.sessionId || !sessionKey) {
      return session;
    }
    this.lastQueryAt = Date.now();
    const result = await this.request(
      `/deposit/sessions/${session.sessionId}/query`,
      { sessionKey },
    );
    if (result.ok) {
      const view = parseSessionView(result.data, session.sessionId);
      return view ? this.applyView(session.localId, view) : session;
    }
    // `session not found`: the server no longer knows this key.
    if (result.code === EBinanceDepositErrorCode.InvalidParams) {
      return this.failSession(session.localId, 'session_lost');
    }
    return session;
  }

  private async applyView(
    localId: string,
    view: IBinanceDepositSessionView,
  ): Promise<IBinanceDepositLocalSession | undefined> {
    // The tag becomes the transfer's memo without passing through the memo
    // field, so the chain's own memo rule is applied to it here.
    if (
      view.status === EBinanceDepositSessionStatus.AUTHORIZED &&
      view.authorizedDestination?.addressTag &&
      !(await this.isValidDestinationTag(view.authorizedDestination))
    ) {
      return this.failSession(localId, 'conflict');
    }
    const session = await this.updateSession(localId, (s) =>
      mergeView(s, view),
    );
    // Only an INIT view's link that passed the host check is kept: a stale
    // view leaves mergeView before its check.
    if (
      session?.status === EBinanceDepositSessionStatus.INIT &&
      !session.failReason &&
      view.status === EBinanceDepositSessionStatus.INIT &&
      view.link &&
      isAllowedBinanceDepositLink(view.link)
    ) {
      this.memoryLink = { localId, link: view.link };
    } else if (this.memoryLink?.localId === localId) {
      this.memoryLink = undefined;
    }
    if (session?.failReason) {
      await this.removeSessionKey(localId);
    }
    return session;
  }

  private async isValidDestinationTag(
    destination: IBinanceDepositAuthorizedDestination,
  ): Promise<boolean> {
    try {
      const { isValid } = await this.backgroundApi.serviceSend.validateMemo({
        networkId: destination.networkId,
        memo: destination.addressTag ?? '',
        tokenAddress: destination.contractAddress,
      });
      return isValid;
    } catch {
      // A tag that could not be checked is not sent.
      return false;
    }
  }

  private async failSession(
    localId: string,
    failReason: IBinanceDepositFailReason,
  ): Promise<IBinanceDepositLocalSession | undefined> {
    if (this.memoryLink?.localId === localId) {
      this.memoryLink = undefined;
    }
    const session = await this.updateSession(localId, (s) =>
      s.failReason ? s : { ...s, destination: undefined, failReason },
    );
    await this.removeSessionKey(localId);
    return session;
  }

  private async getSession(
    localId: string,
  ): Promise<IBinanceDepositLocalSession | undefined> {
    const session =
      await this.backgroundApi.simpleDb.binanceDeposit.getSession();
    return session?.localId === localId ? session : undefined;
  }

  private updateSession(
    localId: string,
    updater: (
      session: IBinanceDepositLocalSession,
    ) => IBinanceDepositLocalSession,
  ) {
    return this.backgroundApi.simpleDb.binanceDeposit.updateSession(
      localId,
      updater,
    );
  }

  private toSnapshot(
    session: IBinanceDepositLocalSession | undefined,
  ): IBinanceDepositSnapshot {
    if (!session) {
      throw this.buildError(EBinanceDepositLocalErrorCode.InvalidState);
    }
    const phase = getBinanceDepositPhase(session, this.bindPending);
    return {
      localId: session.localId,
      phase,
      status: session.status,
      networkId: session.networkId,
      cryptoCurrency: session.cryptoCurrency,
      destination: phase === 'authorized' ? session.destination : undefined,
      failReason: session.failReason,
    };
  }

  // Every deposit call goes through here. The body carries the session key
  // or the return nonce, so neither the body nor a caught error is logged or
  // put into an error message.
  private async request(
    path: string,
    body: Record<string, string>,
    timeout?: number,
  ): Promise<IRequestResult> {
    try {
      const client = await this.getClient(EServiceEndpointEnum.Wallet);
      // Keeps the interceptor from turning a business code into a toast.
      const config: { autoHandleError: boolean; timeout?: number } = {
        autoHandleError: false,
      };
      if (timeout) {
        config.timeout = timeout;
      }
      const resp = await client.post<unknown>(
        `${BINANCE_DEPOSIT_API_PREFIX}${path}`,
        body,
        config,
      );
      const envelope = resp.data;
      if (!isRecord(envelope) || typeof envelope.code !== 'number') {
        return { ok: false };
      }
      return envelope.code === 0
        ? { ok: true, data: envelope.data }
        : { ok: false, code: envelope.code };
    } catch {
      return { ok: false };
    }
  }

  // Fixed messages only; the UI shows its own copy by `code`.
  private buildError(code: number | undefined, data?: { minAmount: string }) {
    return new OneKeyLocalError({
      code,
      message: 'Binance deposit request failed',
      autoToast: false,
      data,
    });
  }

  private async storeSessionKey(
    localId: string,
    sessionKey: string,
  ): Promise<boolean> {
    try {
      return await this.keyIndexLock.runExclusive(async () => {
        // A reset owns the keys from its start: nothing is stored behind
        // the erasure.
        if (resetUtils.getIsResetting()) {
          return false;
        }
        // The name goes into the index first: a stop between the two writes
        // leaves a name without a key, never a key nothing names.
        const index = await this.readKeyIndex();
        if (!index.includes(localId)) {
          await this.writeKeyIndex([...index, localId]);
        }
        // setSecureItem is skipped silently in Travel Mode.
        if (!(await this.readKeyIndex()).includes(localId)) {
          return false;
        }
        const storageKey = `${SESSION_KEY_STORAGE_PREFIX}${localId}`;
        await secureStorageInstance.setSecureItem(storageKey, sessionKey);
        return (
          (await secureStorageInstance.getSecureItem(storageKey)) === sessionKey
        );
      });
    } catch {
      // Not logged: a native storage error may quote what it was given.
      return false;
    }
  }

  // Throws when the index could not be read for now: its names are then
  // unknown, and it is neither taken for empty nor written over. An index
  // that cannot be parsed names nothing.
  private async readKeyIndex(): Promise<string[]> {
    // Travel Mode keeps no session key and reaches none.
    if (secureStorageInstance.isPersistenceAvailable?.() === false) {
      return [];
    }
    let raw = await secureStorageInstance.getSecureItem(
      SESSION_KEY_INDEX_STORAGE_KEY,
    );
    if (!raw && platformEnv.isNativeAndroid) {
      raw = await this.readAndroidKeyIndexAgain();
    }
    if (typeof raw !== 'string' || !raw) {
      return [];
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter(
            (item): item is string =>
              typeof item === 'string' && SESSION_KEY_LOCAL_ID_REGEX.test(item),
          )
        : [];
    } catch {
      return [];
    }
  }

  // On Android a stored item reads as null while its Keystore key is not
  // available. Nothing stored: the index is empty. Stored: it is read once
  // more when the Keystore works, and a read that still gives nothing
  // fails. The Keystore check runs on another alias and says nothing certain
  // about this one, so an index that is present is never dropped on a read,
  // whether its key comes back or, as after a phone transfer that copied the
  // item without its key, never does. App Reset erases the keys without it.
  private async readAndroidKeyIndexAgain(): Promise<string | null> {
    const stored = await secureStorageInstance.hasStoredSecureItem?.(
      SESSION_KEY_INDEX_STORAGE_KEY,
    );
    if (stored === false) {
      return null;
    }
    if (
      stored === true &&
      (await secureStorageInstance
        .verifySecureStorageOperational?.()
        .catch(() => false))
    ) {
      const retried = await secureStorageInstance.getSecureItem(
        SESSION_KEY_INDEX_STORAGE_KEY,
      );
      if (retried) {
        return retried;
      }
    }
    throw new OneKeyLocalError({
      message: 'Binance deposit session key index is unavailable',
      autoToast: false,
    });
  }

  private async writeKeyIndex(localIds: string[]): Promise<void> {
    if (!localIds.length) {
      await secureStorageInstance.removeSecureItem(
        SESSION_KEY_INDEX_STORAGE_KEY,
      );
      return;
    }
    await secureStorageInstance.setSecureItem(
      SESSION_KEY_INDEX_STORAGE_KEY,
      JSON.stringify(localIds),
    );
  }

  private async readSessionKey(localId: string): Promise<string | undefined> {
    try {
      const value = await secureStorageInstance.getSecureItem(
        `${SESSION_KEY_STORAGE_PREFIX}${localId}`,
      );
      return typeof value === 'string' &&
        BINANCE_DEPOSIT_TOKEN_REGEX.test(value)
        ? value
        : undefined;
    } catch {
      return undefined;
    }
  }

  private async removeSessionKey(localId: string) {
    try {
      await secureStorageInstance.removeSecureItem(
        `${SESSION_KEY_STORAGE_PREFIX}${localId}`,
      );
    } catch {
      // The key is unusable without its session, and its name stays in the
      // index: App Reset finds it there and erases it.
      return;
    }
    try {
      await this.keyIndexLock.runExclusive(async () => {
        const index = await this.readKeyIndex();
        if (index.includes(localId)) {
          await this.writeKeyIndex(index.filter((item) => item !== localId));
        }
      });
    } catch {
      // A name left in the index for a key already gone costs the reset one
      // erasure that finds nothing.
    }
  }
}

export default ServiceBinanceDeposit;
