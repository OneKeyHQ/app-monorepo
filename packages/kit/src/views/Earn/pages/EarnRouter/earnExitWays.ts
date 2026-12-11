import { useEffect, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ECheckAmountActionType } from '@onekeyhq/shared/types/staking';
import type {
  IEarnText,
  IStakeEarnDetail,
  IStakeTransactionConfirmation,
} from '@onekeyhq/shared/types/staking';

/**
 * How the money comes back out of an offer, said before it goes in (12-11):
 * each way a line, when it arrives and what it costs. A vault with a fast
 * way and a free one (Bitway: at once for 0.5%, or about 7 days for nothing)
 * shows both, so neither is read without the other.
 */
export type IEarnExitRow = {
  key: string;
  // When it arrives
  lead: IEarnText;
  // What it costs
  trail?: IEarnText;
};

export type IEarnExitParams = {
  networkId: string;
  symbol: string;
  provider: string;
  vault?: string;
};

const hasText = (text?: IEarnText): text is IEarnText =>
  Boolean(text?.text?.trim());

/**
 * The ways out as the withdraw window itself lists them: its quote for the
 * vault, read for no amount in particular, so the deposit card and the
 * withdraw window say the same thing in the same words. Only the time and
 * the cost of each way are kept; what an amount would bring is the withdraw
 * window's to say
 */
export function readEarnExitRows(
  confirmation: IStakeTransactionConfirmation | undefined,
): IEarnExitRow[] {
  const boxes = confirmation?.withdrawPath?.data?.confirmBoxes ?? [];
  return boxes.flatMap((box, index) => {
    const lead = hasText(box.subtitle) ? box.subtitle : undefined;
    const trail = hasText(box.subtitleDescription)
      ? box.subtitleDescription
      : undefined;
    // A way that names only its cost leads with it
    const first = lead ?? trail;
    if (!first) return [];
    return [
      {
        key: box.withdrawType ?? `way-${index}`,
        lead: first,
        trail: lead ? trail : undefined,
      },
    ];
  });
}

/**
 * A staking protocol's wait, where it has one way out and its page's rules
 * name the period ("Unstaking period: Up to 4 days"): the rule by the app's
 * own name for it, so no other rule is taken for it
 */
export function readEarnUnstakingPeriod(
  detail: Pick<IStakeEarnDetail, 'rules'> | undefined,
  periodTitle: string,
): { label: string; row: IEarnExitRow } | undefined {
  const wanted = periodTitle.trim().toLowerCase();
  const rule = detail?.rules?.items?.find(
    (item) => item.title?.text?.trim().toLowerCase() === wanted,
  );
  if (!rule || !hasText(rule.description)) return undefined;
  return {
    label: rule.title.text.trim(),
    row: { key: 'period', lead: rule.description },
  };
}

// Any amount: the ways' times and costs don't turn on it
const EXIT_QUOTE_AMOUNT = '1';
const EXIT_TTL_MS = 10 * 60 * 1000;

type IExitEntry = { at: number; rows: IEarnExitRow[] };
const exitCache = new Map<string, IExitEntry>();
const exitRequests = new Map<string, Promise<IEarnExitRow[]>>();

const buildExitKey = (params: IEarnExitParams, locale: string) =>
  [
    params.networkId,
    params.symbol.toLowerCase(),
    params.provider.toLowerCase(),
    params.vault?.toLowerCase() ?? '',
    locale,
  ].join('|');

async function fetchEarnExitRows({
  params,
  accountId,
  indexedAccountId,
}: {
  params: IEarnExitParams;
  accountId?: string;
  indexedAccountId?: string;
}): Promise<IEarnExitRow[] | undefined> {
  try {
    const account = await backgroundApiProxy.serviceStaking.getEarnAccount({
      accountId: accountId ?? '',
      indexedAccountId,
      networkId: params.networkId,
      btcOnlyTaproot: true,
    });
    const accountAddress = account?.accountAddress;
    // No account on its network: nothing to ask with, and nothing kept
    if (!accountAddress) return undefined;
    const confirmation =
      await backgroundApiProxy.serviceStaking.getTransactionConfirmation({
        networkId: params.networkId,
        provider: params.provider,
        symbol: params.symbol,
        vault: params.vault ?? '',
        accountAddress,
        action: ECheckAmountActionType.UNSTAKING,
        amount: EXIT_QUOTE_AMOUNT,
      });
    return readEarnExitRows(confirmation);
  } catch (error) {
    // Read ahead of any press: a protocol that can't quote a way out shows
    // none, and says nothing
    errorToastUtils.toastIfErrorDisable(error);
    return [];
  }
}

const isExitFresh = (key: string) => {
  const cached = exitCache.get(key);
  return Boolean(cached && Date.now() - cached.at < EXIT_TTL_MS);
};

// One read a vault at a time, whoever asks: the card picked, or the one
// under the pointer
function requestEarnExitRows({
  key,
  params,
  accountId,
  indexedAccountId,
}: {
  key: string;
  params: IEarnExitParams;
  accountId?: string;
  indexedAccountId?: string;
}) {
  let request = exitRequests.get(key);
  if (!request) {
    request = fetchEarnExitRows({ params, accountId, indexedAccountId })
      .then((rows) => {
        if (rows) exitCache.set(key, { at: Date.now(), rows });
        return rows ?? [];
      })
      .finally(() => exitRequests.delete(key));
    exitRequests.set(key, request);
  }
  return request;
}

/**
 * Reads an offer's ways out ahead, for the card under the pointer, so a pick
 * shows them with the card and not a moment after it
 */
export function warmEarnExitRows({
  params,
  accountId,
  indexedAccountId,
  locale,
}: {
  params: IEarnExitParams;
  accountId?: string;
  indexedAccountId?: string;
  locale: string;
}) {
  if (!accountId && !indexedAccountId) return;
  const key = buildExitKey(params, locale);
  if (isExitFresh(key)) return;
  void requestEarnExitRows({ key, params, accountId, indexedAccountId });
}

/**
 * The picked offer's ways out, read once it is shown and kept while the app
 * runs, so picking it again shows them at once. Undefined until read
 */
export function useEarnExitRows({
  params,
  accountId,
  indexedAccountId,
  locale,
  enabled,
}: {
  params: IEarnExitParams | undefined;
  accountId?: string;
  indexedAccountId?: string;
  locale: string;
  enabled: boolean;
}): IEarnExitRow[] | undefined {
  const key = params ? buildExitKey(params, locale) : '';
  const hasAccount = Boolean(accountId || indexedAccountId);
  const [, setVersion] = useState(0);
  useEffect(() => {
    if (!enabled || !params || !key || !hasAccount) return undefined;
    if (isExitFresh(key)) return undefined;
    let isCurrent = true;
    void requestEarnExitRows({
      key,
      params,
      accountId,
      indexedAccountId,
    }).then(() => {
      if (isCurrent) setVersion((version) => version + 1);
    });
    return () => {
      isCurrent = false;
    };
    // The params are read through their key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, enabled, hasAccount, indexedAccountId, key]);
  return key ? exitCache.get(key)?.rows : undefined;
}

/** For tests: every offer is read again */
export function resetEarnExitRows() {
  exitCache.clear();
  exitRequests.clear();
}
