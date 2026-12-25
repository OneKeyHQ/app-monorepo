import BigNumber from 'bignumber.js';

import {
  isShieldedAddress,
  isZcashTexAddress,
} from '@onekeyhq/core/src/chains/zcash/sdkZcash';
import { zatoshiToZec } from '@onekeyhq/core/src/chains/zcash/sdkZcash/amount';
import {
  ZCASH_CURRENT_SHIELDED_POOL,
  ZCASH_DECIMALS,
} from '@onekeyhq/core/src/chains/zcash/sdkZcash/constants';
import { readZcashRuntimeError } from '@onekeyhq/core/src/chains/zcash/sdkZcash/runtimeError';
import type {
  IZcashBalance,
  IZcashPoolDetail,
  IZcashSpendSource,
} from '@onekeyhq/core/src/chains/zcash/sdkZcash/types/sdk';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { LRUCache } from '@onekeyhq/shared/src/utils/cacheUtils';
import type { IPrivacyChainComposedBalance } from '@onekeyhq/shared/src/utils/privacyChainBalanceUtils';
import { composePrivacyChainBalance } from '@onekeyhq/shared/src/utils/privacyChainBalanceUtils';
import { PRIVACY_CHAIN_LIGHT_MIN_BLOCKS_LEFT } from '@onekeyhq/shared/src/utils/privacyChainSyncPolicy';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  IFetchServerAccountDetailsParams,
  IFetchServerAccountDetailsResponse,
} from '@onekeyhq/shared/types/address';
import type {
  IFetchServerTokenDetailParams,
  IFetchServerTokenDetailResponse,
  IFetchServerTokenListParams,
  IFetchServerTokenListResponse,
} from '@onekeyhq/shared/types/serverToken';

import { sumLocalWalletFrozen } from '../../localWallet/frozen';
import { fetchLocalWalletNativeTokenQuote } from '../../localWallet/nativeTokenPrice';
import {
  LOCAL_WALLET_DISPLAY_WAIT_MS,
  notifyLocalWalletBalanceChanged,
  readLastLocalWalletPublicBalance,
  readLocalWalletBalanceStaleFirst,
  readLocalWalletCacheEpoch,
  readLocalWalletForDisplay,
  saveLastLocalWalletPublicBalance,
} from '../../localWallet/privacyChainCacheStore';
import {
  buildLocalWalletNativeTokenList,
  getLocalWalletFiatValue,
  localWalletBalanceUnavailableError,
  toLocalWalletTokenPrice,
} from '../../localWallet/tokenList';

import {
  applyZcashBalanceToBackendTokenDetails,
  applyZcashBalanceToBackendTokenList,
} from './backendToken';
import {
  canReadZcashPrivateData,
  getZcashTransactionPolicy,
  isZcashSetupIncompleteError,
  isZcashTransparentPayable,
  zcashDescribeError,
} from './vaultUtils';

import type Vault from './Vault';
import type { IDBUtxoAccount } from '../../../dbs/local/types';
import type { ILocalWalletNativeQuote } from '../../localWallet/nativeTokenPrice';
import type { ILocalWalletBalanceRead } from '../../localWallet/privacyChainCacheStore';
import type {
  ILocalWalletAccountBalance,
  ILocalWalletFrozenPart,
  ILocalWalletFrozenReason,
  ILocalWalletPoolBalance,
  ILocalWalletSendPool,
} from '../../localWallet/types';

// Reached through the chain-only vault (accountId ''), so the account arrives as a parameter, never this.accountId.
export async function listLocalWalletSendPools(
  vault: Vault,
  {
    accountId,
    toAddress,
  }: {
    accountId: string;
    toAddress?: string;
  },
): Promise<ILocalWalletSendPool[] | undefined> {
  const privacyActive = await vault.zcashPrivacyModeIsActive(accountId);
  // Null while privacy is active means the scanner couldn't answer; private pools stay listed with no balance.
  const balance = privacyActive
    ? await vault.getLocalWalletBalance({ accountId, fresh: true })
    : null;
  // Transparent spendable comes from the indexer's UTXO set, the same input the transparent builder selects from.
  let transparentSpendable: string | undefined;
  let transparentTotal: string | undefined;
  try {
    const dbAccount = (await vault.backgroundApi.serviceAccount.getDBAccount({
      accountId,
    })) as IDBUtxoAccount;
    const indexer = await vault.zcashGetIndexerTransparentBalance({
      account: dbAccount,
    });
    transparentSpendable = indexer.spendable?.toFixed(0);
    transparentTotal = indexer.total?.toFixed(0);
  } catch (e) {
    console.error('[zcash] transparent send pool balance failed', {
      ...zcashDescribeError(e),
    });
  }
  const toParsed = (value: string) => zatoshiToZec(value);
  const pool = (
    key: 'transparent' | IZcashSpendSource,
    label: string,
    spendable: string | undefined,
    isDefault?: boolean,
    total?: string,
    eligible?: boolean,
    hintId?: ILocalWalletSendPool['hintId'],
  ): ILocalWalletSendPool => ({
    key,
    label,
    spendable,
    spendableParsed: spendable === undefined ? undefined : toParsed(spendable),
    isDefault,
    ...(eligible === undefined ? {} : { eligible }),
    ...(total === undefined ? {} : { total, totalParsed: toParsed(total) }),
    ...(hintId === undefined ? {} : { hintId }),
  });
  if (!privacyActive) {
    const state =
      await vault.backgroundApi.simpleDb.privacyChainState.getZcashPrivacyModeState(
        { accountId },
      );
    const paused =
      state.intent !== 'on' &&
      state.operation === undefined &&
      state.resumeFromHeight !== undefined;
    return [
      ...(paused
        ? [
            {
              ...pool(
                ZCASH_CURRENT_SHIELDED_POOL,
                'Ironwood',
                undefined,
                false,
                undefined,
                !toAddress || !isZcashTexAddress(toAddress),
              ),
              disabledReason: 'paused' as const,
            },
          ]
        : []),
      pool(
        'transparent',
        'Transparent',
        transparentSpendable,
        true,
        transparentTotal,
        !toAddress || isZcashTransparentPayable(toAddress),
      ),
    ];
  }
  // An unfinished scan gives a floor and Max spends it as a total; say so once the gap is big enough to matter.
  let partialScanHint: ILocalWalletSendPool['hintId'];
  if (balance?.isComplete === false) {
    const progress = await vault.backgroundApi.servicePrivacyChain
      .getLocalWalletSyncProgress({ networkId: vault.networkId, accountId })
      .catch(() => undefined);
    const scanned = progress?.backfillScannedHeight;
    const target = progress?.backfillTargetHeight;
    const remaining =
      typeof scanned === 'number' && typeof target === 'number'
        ? Math.max(0, target - scanned)
        : undefined;
    if (
      remaining === undefined ||
      remaining >= PRIVACY_CHAIN_LIGHT_MIN_BLOCKS_LEFT
    ) {
      partialScanHint = ETranslations.global_syncing;
    }
  }
  // A transparent recipient defaults to transparent inputs; unified recipients can also use transparent UTXOs.
  const transparentRecipient = !!toAddress && !isShieldedAddress(toAddress);
  // ZIP-320: a TEX address (exchange deposits) accepts transparent funds only.
  const texRecipient = !!toAddress && isZcashTexAddress(toAddress);
  const transparentEligible =
    !toAddress || transparentRecipient || toAddress.startsWith('u1');
  const shieldedSpendable =
    balance?.poolsDetail[ZCASH_CURRENT_SHIELDED_POOL].spendable;
  // The recipient picks the source the send page starts on. A source known to hold no more than the smallest fee
  // gives way to the other one when that one can pay this recipient and holds more. An unknown balance is not empty.
  let transparentDefault = transparentRecipient;
  const [preferred, other, otherEligible] = transparentRecipient
    ? [transparentSpendable, shieldedSpendable, !texRecipient]
    : [shieldedSpendable, transparentSpendable, transparentEligible];
  if (
    otherEligible &&
    preferred !== undefined &&
    other !== undefined &&
    new BigNumber(other).gt(preferred)
  ) {
    // With no fee policy in time, only a zero balance counts as empty.
    const smallestFee = (await readZcashSmallestFee(vault)) ?? '0';
    if (
      new BigNumber(preferred).lte(smallestFee) &&
      new BigNumber(other).gt(smallestFee)
    ) {
      transparentDefault = !transparentRecipient;
    }
  }
  const shieldedDefault = (key: IZcashSpendSource) =>
    !transparentDefault && ZCASH_CURRENT_SHIELDED_POOL === key;
  return [
    pool(
      'ironwood',
      'Ironwood',
      // Its own funds only: the figure shown is exactly what Max sends.
      balance?.poolsDetail.ironwood.spendable,
      shieldedDefault('ironwood'),
      undefined,
      !texRecipient,
      partialScanHint,
    ),
    pool(
      'transparent',
      'Transparent',
      transparentSpendable,
      transparentDefault,
      transparentTotal,
      transparentEligible,
    ),
  ];
}

const ZCASH_TRANSPARENT_DISPLAY_WAIT_MS = 3000;
const ZCASH_TRANSPARENT_DISPLAY_RAW_TX_RETRIES = 1;
const ZCASH_TRANSPARENT_LANDED_REUSE_MS = 5000;
const ZCASH_TRANSPARENT_LAST_READ_MAX_AGE_MS = 60_000;

type IZcashTransparentDisplay = {
  total?: BigNumber;
  spendable?: BigNumber;
  // Saved from an earlier read; the fresh one has not answered yet.
  stale?: boolean;
};

type IZcashTransparentDisplayRead = {
  value: IZcashTransparentDisplay;
  at: number;
};

type IZcashTransparentDisplayEntry = {
  // The account epoch the reads were started under (see privacyChainState);
  // an entry from another epoch is a miss.
  epoch: string | undefined;
  running?: Promise<IZcashTransparentDisplay>;
  // A result that answered after its page gave up on it.
  landed?: IZcashTransparentDisplayRead;
  // The last complete result, late or not.
  lastRead?: IZcashTransparentDisplayRead;
  // The indexer's total once it answers; it needs no runtime, unlike the spendable set.
  indexerTotal?: { value?: BigNumber };
};

const ZCASH_TRANSPARENT_DISPLAY_KINDS = ['spendable', 'all'] as const;

// Keyed by network, account and read kind; only the most recent accounts.
const zcashTransparentDisplayReads = new LRUCache<
  string,
  IZcashTransparentDisplayEntry
>({ max: 32 });

function zcashTransparentDisplayKey(
  networkId: string,
  accountId: string,
  kind: (typeof ZCASH_TRANSPARENT_DISPLAY_KINDS)[number],
) {
  return `${networkId}:${accountId}:${kind}`;
}

// Every account's when none is named.
export function forgetZcashTransparentDisplayReads({
  networkId,
  accountIds,
}: {
  networkId: string;
  accountIds?: string[];
}) {
  if (!accountIds) {
    zcashTransparentDisplayReads.clear();
    return;
  }
  for (const accountId of accountIds) {
    for (const kind of ZCASH_TRANSPARENT_DISPLAY_KINDS) {
      zcashTransparentDisplayReads.delete(
        zcashTransparentDisplayKey(networkId, accountId, kind),
      );
    }
  }
}

function zcashTransparentPair(value: IZcashTransparentDisplay) {
  return value.total && value.spendable
    ? { total: value.total.toFixed(0), spendable: value.spendable.toFixed(0) }
    : undefined;
}

function zcashTransparentDisplayComplete(
  value: IZcashTransparentDisplay,
  spendableOnly: boolean,
): boolean {
  return spendableOnly
    ? value.spendable !== undefined
    : zcashTransparentPair(value) !== undefined;
}

function zcashTransparentDisplaySame(
  left: IZcashTransparentDisplay,
  right: IZcashTransparentDisplay,
): boolean {
  return (
    left.total?.toFixed(0) === right.total?.toFixed(0) &&
    left.spendable?.toFixed(0) === right.spendable?.toFixed(0)
  );
}

export async function zcashReadTransparentForDisplay(
  vault: Vault,
  {
    account,
    spendableOnly = false,
  }: {
    account: IDBUtxoAccount;
    // The total comes from the backend token list already; no extra request.
    spendableOnly?: boolean;
  },
): Promise<IZcashTransparentDisplay> {
  const key = zcashTransparentDisplayKey(
    vault.networkId,
    account.id,
    spendableOnly ? 'spendable' : 'all',
  );
  const epoch = await readLocalWalletCacheEpoch({
    backgroundApi: vault.backgroundApi,
    accountId: account.id,
  });
  const stored = zcashTransparentDisplayReads.get(key);
  const previous = stored?.epoch === epoch ? stored : undefined;
  if (
    previous?.landed &&
    Date.now() - previous.landed.at < ZCASH_TRANSPARENT_LANDED_REUSE_MS
  ) {
    return previous.landed.value;
  }
  const lastRead = previous?.lastRead;
  let running = previous?.running;
  let indexerTotal = previous?.indexerTotal;
  if (!running) {
    if (spendableOnly) {
      running = vault
        .zcashFetchFreshTransparentUtxos({
          account,
          rawTxRetries: ZCASH_TRANSPARENT_DISPLAY_RAW_TX_RETRIES,
        })
        .then((fresh) => ({
          spendable: fresh.utxos.reduce(
            (sum, utxo) => sum.plus(utxo.valueZat),
            new BigNumber(0),
          ),
        }));
    } else {
      const arrived: { value?: BigNumber } = {};
      indexerTotal = arrived;
      running = vault.zcashGetIndexerTransparentBalance({
        account,
        rawTxRetries: ZCASH_TRANSPARENT_DISPLAY_RAW_TX_RETRIES,
        onIndexerTotal: (total) => {
          arrived.value = total;
        },
      });
    }
    if (!spendableOnly) {
      // Only a complete pair is saved, so a saved total and spendable come from one read.
      void running.then(
        async (value) => {
          const pair = zcashTransparentPair(value);
          if (!pair) return;
          await saveLastLocalWalletPublicBalance({
            backgroundApi: vault.backgroundApi,
            networkId: vault.networkId,
            accountId: account.id,
            epoch,
            value: pair,
          });
        },
        () => undefined,
      );
    }
    zcashTransparentDisplayReads.set(key, {
      epoch,
      running,
      lastRead,
      indexerTotal,
    });
  }
  let shown: IZcashTransparentDisplay | undefined;
  if (!spendableOnly) {
    if (
      lastRead &&
      Date.now() - lastRead.at <= ZCASH_TRANSPARENT_LAST_READ_MAX_AGE_MS
    ) {
      shown = lastRead.value;
    } else {
      const savedRecord = await readLastLocalWalletPublicBalance({
        backgroundApi: vault.backgroundApi,
        networkId: vault.networkId,
        accountId: account.id,
        epoch,
      });
      shown = savedRecord && {
        total: new BigNumber(savedRecord.total),
        spendable: new BigNumber(savedRecord.spendable),
        stale: true,
      };
    }
  }
  const outcome = await Promise.race([
    running.then(
      (value) => ({ settled: true as const, value }),
      (error: unknown) => {
        console.error('[zcash] transparent display read failed', {
          ...zcashDescribeError(error),
        });
        return { settled: true as const, value: {} };
      },
    ),
    timerUtils
      .wait(
        shown
          ? LOCAL_WALLET_DISPLAY_WAIT_MS
          : ZCASH_TRANSPARENT_DISPLAY_WAIT_MS,
      )
      .then(() => ({ settled: false as const })),
  ]);
  if (outcome.settled) {
    const current = zcashTransparentDisplayReads.get(key);
    if (current?.running === running) {
      zcashTransparentDisplayReads.set(key, {
        epoch,
        lastRead: zcashTransparentDisplayComplete(outcome.value, spendableOnly)
          ? { value: outcome.value, at: Date.now() }
          : current.lastRead,
      });
    }
    return outcome.value;
  }
  const pending = running;
  void pending.then(
    (value) => {
      const current = zcashTransparentDisplayReads.get(key);
      if (current?.running !== pending) return;
      // A partial read is worse than a complete pair already on screen.
      if (shown && !zcashTransparentDisplayComplete(value, spendableOnly)) {
        zcashTransparentDisplayReads.set(key, {
          epoch,
          lastRead: current.lastRead,
        });
        return;
      }
      const landed = { value, at: Date.now() };
      zcashTransparentDisplayReads.set(key, {
        epoch,
        landed,
        lastRead: zcashTransparentDisplayComplete(value, spendableOnly)
          ? landed
          : current.lastRead,
      });
      const changed = !shown || !zcashTransparentDisplaySame(shown, value);
      if (changed || shown?.stale) {
        notifyLocalWalletBalanceChanged({
          backgroundApi: vault.backgroundApi,
          networkId: vault.networkId,
          accountId: account.id,
          invalidateDisplay: false,
          refreshTokenList: changed,
        });
      }
    },
    () => {
      const current = zcashTransparentDisplayReads.get(key);
      if (current?.running === pending) {
        zcashTransparentDisplayReads.set(key, {
          epoch,
          lastRead: current.lastRead,
        });
      }
    },
  );
  // Nothing saved to show: the indexer's total stands in until the spendable set, which waits on a
  // busy runtime, lands.
  const total = indexerTotal?.value;
  return shown ?? (total ? { total } : {});
}

// The fee policy comes from the runtime; with no answer in time the caller goes without it until a later read
// (Shield stays off, the send default counts only a zero balance as empty).
function readZcashSmallestFee(vault: Vault): Promise<string | undefined> {
  return readLocalWalletForDisplay({
    key: `${vault.networkId}:feePolicy`,
    read: async () => (await getZcashTransactionPolicy(vault)).minimumFeeZat,
  });
}

export async function getLocalWalletAccountBalance(
  vault: Vault,
  {
    accountId,
  }: {
    accountId: string;
  },
): Promise<ILocalWalletAccountBalance | null> {
  const [balance, transparent, shieldingThreshold] = await Promise.all([
    // Gate covers the private half only; gating transparent too would hide funds the account can still spend.
    (async () => {
      const state =
        await vault.backgroundApi.simpleDb.privacyChainState.getZcashPrivacyModeState(
          { accountId },
        );
      // Pausing stops scheduling and spending, but retains the scanned balance.
      return state.operation === undefined && canReadZcashPrivateData(state)
        ? vault.getLocalWalletBalance({
            accountId,
            liveWaitMs: LOCAL_WALLET_DISPLAY_WAIT_MS,
          })
        : null;
    })(),
    (async () => {
      try {
        const account = (await vault.backgroundApi.serviceAccount.getDBAccount({
          accountId,
        })) as IDBUtxoAccount;
        return await zcashReadTransparentForDisplay(vault, { account });
      } catch (e) {
        console.error('[zcash] transparent pool balance failed', {
          ...zcashDescribeError(e),
        });
        return {};
      }
    })(),
    readZcashSmallestFee(vault),
  ]);
  const zat = (value: string | undefined) => new BigNumber(value ?? '0');
  const parsed = (value: string | undefined) => zatoshiToZec(value ?? '0');
  const frozenPart = (
    reason: ILocalWalletFrozenReason,
    amount: BigNumber,
  ): ILocalWalletFrozenPart[] =>
    amount.gt(0) ? [{ reason, amountParsed: parsed(amount.toFixed(0)) }] : [];
  const poolFrozen = (detail: IZcashPoolDetail): ILocalWalletFrozenPart[] => [
    ...frozenPart('pendingSend', zat(detail.locked)),
    ...frozenPart(
      'confirming',
      zat(detail.pendingChange).plus(detail.pendingSpendable),
    ),
    ...frozenPart('smallChange', zat(detail.uneconomic)),
  ];

  const transparentSpendable = transparent.spendable;
  const transparentTotal = transparent.total;
  const transparentFrozen =
    transparentTotal && transparentSpendable
      ? frozenPart('confirming', transparentTotal.minus(transparentSpendable))
      : [];
  const privatePool = (
    key: IZcashSpendSource,
    total: string | undefined,
    detail: IZcashPoolDetail | undefined,
    extraHints: string[],
  ): ILocalWalletPoolBalance => ({
    key,
    total,
    totalParsed: total === undefined ? undefined : parsed(total),
    spendable: detail?.spendable,
    spendableParsed:
      detail === undefined ? undefined : parsed(detail.spendable),
    hints: extraHints,
    frozen: detail ? poolFrozen(detail) : [],
    move: {
      type: 'withdraw',
      amountParsed:
        detail && zat(detail.spendable).gt(0)
          ? parsed(detail.spendable)
          : undefined,
      enabled: !!detail && zat(detail.spendable).gt(0),
    },
  });
  const pools: ILocalWalletPoolBalance[] = [
    {
      key: 'transparent',
      total: transparentTotal?.toFixed(0),
      totalParsed:
        transparentTotal === undefined
          ? undefined
          : parsed(transparentTotal.toFixed(0)),
      spendable: transparentSpendable?.toFixed(0),
      spendableParsed:
        transparentSpendable === undefined
          ? undefined
          : parsed(transparentSpendable.toFixed(0)),
      hints: [],
      frozen: transparentFrozen,
      move: {
        type: 'shield',
        amountParsed: transparentSpendable?.gt(0)
          ? parsed(transparentSpendable.toFixed(0))
          : undefined,
        // Dust below the threshold is rejected by the sweep proposer; a saved pair is display only.
        enabled:
          !transparent.stale &&
          shieldingThreshold !== undefined &&
          (transparentSpendable?.gte(shieldingThreshold) ?? false),
      },
    },
    privatePool(
      'ironwood',
      balance?.ironwoodBalance,
      balance?.poolsDetail.ironwood,
      [],
    ),
  ];
  return {
    total: balance?.isComplete
      ? transparentTotal?.plus(balance.ironwoodBalance).toFixed(0)
      : undefined,
    totalParsed:
      !balance?.isComplete || transparentTotal === undefined
        ? undefined
        : parsed(transparentTotal.plus(balance.ironwoodBalance).toFixed(0)),
    spendable: balance
      ? transparentSpendable
          ?.plus(balance.poolsDetail.ironwood.spendable)
          .toFixed(0)
      : undefined,
    pools,
    frozen: sumLocalWalletFrozen(pools),
  };
}

// A saved figure may predate funds the scanner has since found.
function zcashBalanceFromRead(
  result: ILocalWalletBalanceRead<IZcashBalance> | null,
): IZcashBalance | null {
  if (!result) return null;
  return result.stale ? { ...result.value, isComplete: false } : result.value;
}

async function readZcashRuntimeBalance(vault: Vault, accountId: string) {
  const account = await vault.zcashGetWalletAccount({ accountId });
  const api = await vault.zcashGetApi();
  return api.getBalance(account);
}

export async function getLocalWalletBalance(
  vault: Vault,
  {
    accountId,
    liveWaitMs,
    fresh = false,
  }: {
    accountId: string;
    liveWaitMs?: number;
    // Send paths: a failed scanner read is unavailable, never the saved value.
    fresh?: boolean;
  },
): Promise<IZcashBalance | null> {
  try {
    const result = await readLocalWalletBalanceStaleFirst<IZcashBalance>({
      backgroundApi: vault.backgroundApi,
      networkId: vault.networkId,
      accountId,
      liveWaitMs: fresh ? undefined : liveWaitMs,
      read: async () => {
        try {
          return await readZcashRuntimeBalance(vault, accountId);
        } catch (e) {
          if (readZcashRuntimeError(e)?.code !== 'ACCOUNT_NOT_FOUND') {
            console.error('[zcash] getLocalWalletBalance failed', {
              accountId,
              ...zcashDescribeError(e),
            });
          }
          throw e;
        }
      },
    });
    if (fresh && result?.stale) return null;
    return zcashBalanceFromRead(result);
  } catch {
    return null;
  }
}

export async function zcashGetBalanceSafe(
  vault: Vault,
): Promise<IZcashBalance | null> {
  // accountId '' (chain-only vault, or UI still settling) must bail here, not reach the auto-repair path.
  if (!vault.accountId) {
    return null;
  }
  const privacyModeState =
    await vault.backgroundApi.simpleDb.privacyChainState.getZcashPrivacyModeState(
      {
        accountId: vault.accountId,
      },
    );
  if (!canReadZcashPrivateData(privacyModeState)) {
    return null;
  }
  try {
    return await readZcashRuntimeBalance(vault, vault.accountId);
  } catch (e) {
    const code = readZcashRuntimeError(e)?.code;
    if (code === 'NOT_SYNCED' || code === 'ACCOUNT_NOT_FOUND') return null;
    // No key: unknown, not an empty wallet. The account is being turned off (zcashGetAccountUfvk).
    if (isZcashSetupIncompleteError(e)) {
      return null;
    }
    // Transient carrier failures keep the previous cached snapshot instead of replacing it with nothing.
    throw e;
  }
}

export async function fetchAccountDetails(
  vault: Vault,
  params: IFetchServerAccountDetailsParams,
): Promise<IFetchServerAccountDetailsResponse> {
  const privacyModeState =
    await vault.backgroundApi.simpleDb.privacyChainState.getZcashPrivacyModeState(
      {
        accountId: params.accountId || vault.accountId,
      },
    );
  if (!canReadZcashPrivateData(privacyModeState)) {
    return vault.baseFetchAccountDetails(params);
  }
  // A failed transparent half fails the read, as on other chains.
  const serverResponse = await vault.baseFetchAccountDetails(params);
  const balance = await vault.zcashGetComposedBalanceSafe(
    serverResponse.data.data.balance,
  );
  // Same split as the other chains: the balance-details dialog labels `balance` as spendable.
  const { total, spendable, frozen } = balance;
  return {
    data: {
      data: {
        ...serverResponse.data.data,
        address: params.accountAddress,
        balance: spendable,
        balanceParsed: spendable === '' ? '' : zatoshiToZec(spendable),
        totalBalance: total,
        totalBalanceParsed: total === '' ? '' : zatoshiToZec(total),
        frozenBalance: frozen,
        frozenBalanceParsed: frozen === '' ? '' : zatoshiToZec(frozen),
      },
    },
  };
}

export async function fetchTokenList(
  vault: Vault,
  params: IFetchServerTokenListParams,
): Promise<IFetchServerTokenListResponse> {
  const privacyModeState =
    await vault.backgroundApi.simpleDb.privacyChainState.getZcashPrivacyModeState(
      {
        accountId: params.accountId || vault.accountId,
      },
    );
  if (!canReadZcashPrivateData(privacyModeState)) {
    return vault.baseFetchTokenList(params);
  }
  const network = await vault.getNetwork();
  const serverResponse = await vault.baseFetchTokenList(params);

  const serverNativeToken = serverResponse.data.data.tokens.data.find(
    (token) => token.isNative || token.address === '',
  );
  const serverNativeFiat = serverNativeToken
    ? serverResponse.data.data.tokens.map[serverNativeToken.$key]
    : undefined;
  const balance = await vault.zcashGetComposedBalanceSafe(
    serverNativeFiat?.balance,
  );
  const total = balance.total;
  const balanceParsed = total === '' ? '' : zatoshiToZec(total);

  if (
    applyZcashBalanceToBackendTokenList({
      response: serverResponse,
      balance,
      decimals: ZCASH_DECIMALS,
    })
  ) {
    return serverResponse;
  }

  const quote = await zcashFetchNativeTokenQuote(vault, params.requestCurrency);
  return buildLocalWalletNativeTokenList({
    network,
    ...params.requestApiParams,
    balance: total,
    balanceParsed,
    price: quote.price,
    price24h: quote.price24h,
  });
}

// For when no backend row carries a quote; the request has no address.
async function zcashFetchNativeTokenQuote(
  vault: Vault,
  requestCurrency?: string,
): Promise<ILocalWalletNativeQuote> {
  return fetchLocalWalletNativeTokenQuote({
    backgroundApi: vault.backgroundApi,
    networkId: vault.networkId,
    requestCurrency,
  });
}

// The only transparent balance source: indexer total, plus the eligible UTXO sum as spendable.
export async function zcashGetIndexerTransparentBalance(
  vault: Vault,
  {
    account,
    rawTxRetries,
    onIndexerTotal,
  }: {
    account: IDBUtxoAccount;
    rawTxRetries?: number;
    // The indexer's total as soon as it answers, before the spendable set (parsed by the runtime).
    onIndexerTotal?: (total: BigNumber) => void;
  },
): Promise<{
  total?: BigNumber;
  spendable?: BigNumber;
}> {
  const totalRead = vault
    .baseFetchTokenDetails({
      accountId: account.id,
      accountAddress: account.address,
      xpub: account.xpubSegwit || account.xpub,
      networkId: vault.networkId,
      contractList: [''],
    })
    .then((response) => {
      const nativeToken = response.data.data.find(
        (token) => token.info.isNative || token.info.address === '',
      );
      const indexerTotal = new BigNumber(nativeToken?.balance ?? '');
      return indexerTotal.isFinite() && indexerTotal.gte(0)
        ? indexerTotal
        : undefined;
    });
  void totalRead.then(
    (total) => {
      if (total) onIndexerTotal?.(total);
    },
    () => undefined,
  );
  const [utxosResult, totalResult] = await Promise.allSettled([
    vault.zcashFetchFreshTransparentUtxos({ account, rawTxRetries }),
    totalRead,
  ]);
  let spendable: BigNumber | undefined;
  let total: BigNumber | undefined;
  if (utxosResult.status === 'fulfilled') {
    spendable = utxosResult.value.utxos.reduce(
      (sum, utxo) => sum.plus(utxo.valueZat),
      new BigNumber(0),
    );
  } else {
    console.error('[zcash] indexer transparent spendable failed', {
      ...zcashDescribeError(utxosResult.reason),
    });
  }
  if (totalResult.status === 'fulfilled') {
    const indexerTotal = totalResult.value;
    if (indexerTotal) {
      total =
        spendable === undefined
          ? indexerTotal
          : BigNumber.max(indexerTotal, spendable);
    }
  } else {
    console.error('[zcash] indexer transparent total failed', {
      ...zcashDescribeError(totalResult.reason),
    });
  }
  return { total, spendable };
}

// Indexer balance counts every confirmation, but the builder only spends UTXOs past the trust threshold.
export async function zcashFetchTransparentTokenDetails(
  vault: Vault,
  params: IFetchServerTokenDetailParams,
  fetched?: IFetchServerTokenDetailResponse,
): Promise<IFetchServerTokenDetailResponse> {
  const serverResponse = fetched ?? (await vault.baseFetchTokenDetails(params));
  const nativeToken = serverResponse.data.data.find(
    (token) => token.info.isNative || token.info.address === '',
  );
  if (!nativeToken) {
    return serverResponse;
  }
  // Also fetched by account-less (network-level) vaults, where there's no spendable sum to compute.
  if (!vault.accountId) {
    return serverResponse;
  }
  let spendable: BigNumber;
  try {
    const fresh = await vault.zcashFetchFreshTransparentUtxos();
    spendable = fresh.utxos.reduce(
      (sum, utxo) => sum.plus(utxo.valueZat),
      new BigNumber(0),
    );
  } catch (e) {
    console.error('[zcash] transparent spendable fetch failed', {
      ...zcashDescribeError(e),
    });
    return serverResponse;
  }
  const total = new BigNumber(nativeToken.balance ?? '0');
  if (!total.isFinite() || spendable.gt(total)) {
    return serverResponse;
  }
  applyZcashBalanceToBackendTokenDetails({
    response: serverResponse,
    balance: {
      total: total.toFixed(0),
      spendable: spendable.toFixed(0),
      frozen: total.minus(spendable).toFixed(0),
    },
    decimals: ZCASH_DECIMALS,
  });
  return serverResponse;
}

// Backend supplies transparent funds and pricing; the product supports only Ironwood private funds.
export async function fetchTokenDetails(
  vault: Vault,
  params: IFetchServerTokenDetailParams,
): Promise<IFetchServerTokenDetailResponse> {
  const privacyModeState =
    await vault.backgroundApi.simpleDb.privacyChainState.getZcashPrivacyModeState(
      {
        accountId: params.accountId || vault.accountId,
      },
    );
  if (!canReadZcashPrivateData(privacyModeState)) {
    return zcashFetchTransparentTokenDetails(vault, params);
  }
  const network = await vault.getNetwork();
  const serverResponse = await vault.baseFetchTokenDetails(params);
  const serverNativeToken = serverResponse.data.data.find(
    (token) => token.info.isNative || token.info.address === '',
  );
  let balance: IPrivacyChainComposedBalance;
  try {
    balance = await vault.zcashGetComposedBalanceSafe(
      serverNativeToken?.balance,
    );
  } catch (e) {
    // Sends read these figures (the token page shows pool tabs instead):
    // while the private side is unread, only transparent funds can be spent.
    console.error('[zcash] token details without the private balance', {
      ...zcashDescribeError(e),
    });
    return zcashFetchTransparentTokenDetails(vault, params, serverResponse);
  }
  const total = new BigNumber(balance.total);
  // Account availability includes transparent funds; Send Max uses the explicitly selected pool, not this aggregate.
  const spendable = new BigNumber(balance.spendable);
  const frozen = new BigNumber(balance.frozen);
  const toParsed = (v: BigNumber) => (v.isFinite() ? zatoshiToZec(v) : '');
  const totalParsed = toParsed(total);
  if (
    applyZcashBalanceToBackendTokenDetails({
      response: serverResponse,
      balance,
      decimals: ZCASH_DECIMALS,
    })
  ) {
    return serverResponse;
  }
  const quote = await zcashFetchNativeTokenQuote(vault, params.requestCurrency);
  const { price } = quote;
  return {
    data: {
      data: [
        {
          info: {
            decimals: network.decimals,
            name: network.name,
            symbol: network.symbol,
            address: '',
            logoURI: network.logoURI,
            isNative: true,
          },
          price: toLocalWalletTokenPrice(price),
          price24h: quote.price24h,
          balance: balance.spendable,
          balanceParsed: toParsed(spendable),
          frozenBalance: balance.frozen,
          frozenBalanceParsed: toParsed(frozen),
          totalBalance: balance.total,
          totalBalanceParsed: totalParsed,
          fiatValue: getLocalWalletFiatValue({
            amountParsed: toParsed(spendable),
            price,
          }),
          frozenBalanceFiatValue: getLocalWalletFiatValue({
            amountParsed: toParsed(frozen),
            price,
          }),
          totalBalanceFiatValue: getLocalWalletFiatValue({
            amountParsed: totalParsed,
            price,
          }),
        },
      ],
    },
  };
}

// One composed balance for every surface; transparent spendable is the builder's validated UTXO set, private the runtime's.
export async function zcashGetComposedBalanceSafe(
  vault: Vault,
  publicSideBackend?: string,
): Promise<IPrivacyChainComposedBalance> {
  const [balance, transparent] = await Promise.all([
    vault.accountId
      ? readLocalWalletBalanceStaleFirst<IZcashBalance>({
          backgroundApi: vault.backgroundApi,
          networkId: vault.networkId,
          accountId: vault.accountId,
          liveWaitMs: LOCAL_WALLET_DISPLAY_WAIT_MS,
          read: () => vault.zcashGetBalanceSafe(),
        }).then(zcashBalanceFromRead)
      : null,
    (async () => {
      try {
        const account = (await vault.getAccount()) as IDBUtxoAccount;
        return await zcashReadTransparentForDisplay(vault, {
          account,
          spendableOnly: true,
        });
      } catch (e) {
        console.error('[zcash] account transparent availability failed', {
          ...zcashDescribeError(e),
        });
        return {};
      }
    })(),
  ]);
  // Not read yet (setting up, rescanning, not synced): a transparent-only
  // total would read as lost funds.
  if (!balance) throw localWalletBalanceUnavailableError('zcash');
  return composePrivacyChainBalance({
    privateSide: balance.ironwoodBalance,
    privateSideComplete: balance.isComplete,
    publicSideIndexer: publicSideBackend,
    spendable: transparent.spendable
      ?.plus(balance.poolsDetail.ironwood.spendable)
      .toFixed(0),
  });
}
