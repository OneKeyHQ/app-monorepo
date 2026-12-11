import type { IKeyOfIcons } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import {
  ESubsidyGaAmountStatus,
  ESubsidyRecordKind,
  ESubsidyTronOperation,
  ESubsidyTronState,
} from '@onekeyhq/shared/types/subsidy';
import type {
  ISubsidyFiatAmount,
  ISubsidyGaRecord,
  ISubsidyRecord,
  ISubsidySummary,
  ISubsidyTronRecord,
  ISubsidyUsdAmount,
} from '@onekeyhq/shared/types/subsidy';

// Records shown on the overview.
export const SUBSIDY_RECENT_RECORD_LIMIT = 6;
// The server accepts 1-50 records per page.
export const SUBSIDY_PAGE_SIZE_MAX = 50;

// How many rows of `rowHeight` fit a list area of `height`: the page size of
// the full list, so a page never needs to scroll.
export function getSubsidyPageSize(height: number, rowHeight: number): number {
  const rows = Math.floor(height / rowHeight);
  return Math.min(SUBSIDY_PAGE_SIZE_MAX, Math.max(1, rows));
}

// Undefined when the total is unknown, in which case only previous / next
// can be offered.
export function getSubsidyPageCount(
  total: number | null | undefined,
  pageSize: number | undefined,
): number | undefined {
  if (typeof total !== 'number' || !pageSize) {
    return undefined;
  }
  return Math.max(1, Math.ceil(total / pageSize));
}

// Whether the requested page lies beyond the last one, in which case the
// list returns to page 1 (records can leave the 90-day window between two
// requests). Only a settled answer for that very page counts: a cached copy
// is still being refreshed, and an empty page that is partial (a source
// failed) or has a successor is not the end, so it keeps its place and its
// retry.
export function isSubsidyPagePastEnd({
  page,
  isSettled,
  itemCount,
  isPartial,
  hasMore,
}: {
  page: number;
  // The response for this page has arrived and nothing is in flight.
  isSettled: boolean;
  itemCount: number | undefined;
  isPartial: boolean | undefined;
  hasMore: boolean | undefined;
}): boolean {
  return page > 1 && isSettled && itemCount === 0 && !isPartial && !hasMore;
}

// Cache message IDs, not translated text, so existing records follow locale changes.
export const subsidyRecordCopy = {
  gaTitleDefault: ETranslations.subsidy_network_fee__title,
  gaTitleSend: ETranslations.subsidy_transfer_fee__title,
  gaTitleSwap: ETranslations.subsidy_swap_fee__title,
  tronTitleFreeClaim: ETranslations.subsidy_free_claim__title,
  tronTitleCodeRedeem: ETranslations.subsidy_code_energy__title,
  otherTitle: ETranslations.subsidy_other__title,
  settling: ETranslations.subsidy_settling__title,
  tronDispatching: ETranslations.global_processing,
  tronAccepted: ETranslations.subsidy_claimed__title,
  tronRejected: ETranslations.subsidy_not_accepted__title,
  tronUnknown: ETranslations.subsidy_unconfirmed__title,
  otherState: ETranslations.global_others,
  noValue: '--',
};

export type ISubsidyAmount = {
  value: string;
  // The currency the server answered in, lowercase. Undefined only for a zero
  // the server gave no amount for, which is shown in the user's own currency.
  currency?: string;
};

export type ISubsidyRecordRow = {
  id: string;
  icon: IKeyOfIcons;
  titleId: ETranslations;
  networkId: string;
  accountLabel?: string;
  createdAt: string;
  // A row shows either an amount or a status label, never both.
  amount?: ISubsidyAmount;
  statusId?: ETranslations;
  // The record has not reached its final state on the server: a settlement in
  // its queue, an issuance on its way to the supplier. The server sends no
  // signal when it does, so a list that shows such a row asks again.
  isPending?: boolean;
};

export const desktopRecordHeight = 52;
export const pagedDateHeaderHeight = 20;
export const dateGroupGap = 16;

export function getRecordDay(record: ISubsidyRecordRow) {
  return formatDate(record.createdAt, { hideTimeForever: true });
}

export function getDesktopRecordPages(
  items: ISubsidyRecordRow[],
  height: number,
) {
  const pages: ISubsidyRecordRow[][] = [];
  let rows: ISubsidyRecordRow[] = [];
  let occupied = 0;
  let lastDay: string | undefined;
  for (const item of items) {
    const day = getRecordDay(item);
    const heading = day === lastDay ? 0 : pagedDateHeaderHeight;
    const gap = heading && rows.length ? dateGroupGap : 0;
    const nextHeight = occupied + heading + gap + desktopRecordHeight;
    if (rows.length && nextHeight > height) {
      pages.push(rows);
      rows = [];
      occupied = pagedDateHeaderHeight + desktopRecordHeight;
    } else {
      occupied = nextHeight;
    }
    rows.push(item);
    lastDay = day;
  }
  if (rows.length) pages.push(rows);
  return pages;
}

// The label tables are Maps, read with a server value the App may not know:
// on a plain object a value such as `constructor` would find the inherited
// member, skip the fallback and reach `formatMessage` as a message ID.

// The server names scenarios after the Gas Account scenario codes the App
// sends with estimate-fee. Only transfers and swaps have a dedicated title;
// every other or unknown scenario falls back to the generic one.
const gaScenarioTitles = new Map<string, ETranslations>([
  ['send', subsidyRecordCopy.gaTitleSend],
  ['swap', subsidyRecordCopy.gaTitleSwap],
]);

const tronOperationTitles = new Map<string, ETranslations>([
  [ESubsidyTronOperation.FreeClaim, subsidyRecordCopy.tronTitleFreeClaim],
  [ESubsidyTronOperation.CodeRedeem, subsidyRecordCopy.tronTitleCodeRedeem],
]);

const tronStateLabels = new Map<string, ETranslations>([
  [ESubsidyTronState.Dispatching, subsidyRecordCopy.tronDispatching],
  [ESubsidyTronState.SupplierAccepted, subsidyRecordCopy.tronAccepted],
  [ESubsidyTronState.SupplierRejected, subsidyRecordCopy.tronRejected],
  [ESubsidyTronState.Unknown, subsidyRecordCopy.tronUnknown],
]);

const USD = 'usd';

// The sponsor cost in the currency the server answered in: the one of the
// request, or USD when it could not convert. A server that does not convert
// yet sends the USD cost alone.
function getSponsorCost(
  ga:
    | {
        sponsorCostUsd?: ISubsidyUsdAmount | null;
        sponsorCostFiat?: ISubsidyFiatAmount | null;
      }
    | undefined,
): ISubsidyAmount | undefined {
  const fiat = ga?.sponsorCostFiat;
  if (fiat?.value && typeof fiat.currency === 'string' && fiat.currency) {
    return { value: fiat.value, currency: fiat.currency.toLowerCase() };
  }
  const usd = ga?.sponsorCostUsd?.value;
  return usd ? { value: usd, currency: USD } : undefined;
}

// The symbol of an amount. It follows the currency of the amount, not the
// user's setting: an amount the server left in USD would otherwise be shown
// as that many of the user's currency.
export function getSubsidyCurrencyUnit({
  currency,
  currencyMap,
  userCurrency,
}: {
  currency: string | undefined;
  currencyMap: Record<string, { unit?: string } | undefined>;
  userCurrency: { id: string; symbol: string } | undefined;
}): string {
  const id = currency ?? userCurrency?.id ?? USD;
  const unit = Object.prototype.hasOwnProperty.call(currencyMap, id)
    ? currencyMap[id]?.unit
    : undefined;
  if (unit) {
    return unit;
  }
  // The currency list is not loaded yet; the setting keeps its own symbol.
  if (id === userCurrency?.id && userCurrency.symbol) {
    return userCurrency.symbol;
  }
  return id === USD ? '$' : id.toUpperCase();
}

function buildGaRow(record: ISubsidyGaRecord): ISubsidyRecordRow {
  const row: ISubsidyRecordRow = {
    id: record.id,
    icon: 'GasOutline',
    titleId:
      gaScenarioTitles.get(record.ga?.scenario ?? '') ??
      subsidyRecordCopy.gaTitleDefault,
    networkId: record.networkId,
    createdAt: record.createdAt,
  };
  // A missing amount is "not evidenced", never 0: only a pending settlement
  // has a status of its own, anything else stays blank.
  const amount = getSponsorCost(record.ga);
  if (amount) {
    row.amount = amount;
  } else if (record.ga?.amountStatus === ESubsidyGaAmountStatus.Pending) {
    row.statusId = subsidyRecordCopy.settling;
    row.isPending = true;
  }
  return row;
}

// A TRON record is an issuance attempt and carries no amount, so the row
// reports how far the attempt got instead.
function buildTronRow(record: ISubsidyTronRecord): ISubsidyRecordRow {
  const row: ISubsidyRecordRow = {
    id: record.id,
    icon: 'FlashSolid',
    titleId:
      tronOperationTitles.get(record.operation) ?? subsidyRecordCopy.otherTitle,
    networkId: record.networkId,
    createdAt: record.createdAt,
    statusId: tronStateLabels.get(record.state) ?? subsidyRecordCopy.otherState,
  };
  if (record.state === ESubsidyTronState.Dispatching) {
    row.isPending = true;
  }
  return row;
}

export function buildSubsidyRecordRow(
  record: ISubsidyRecord,
): ISubsidyRecordRow {
  // `kind` is read as a plain string: the server may add kinds without a
  // version bump, and such a record must render instead of failing the list.
  const kind: string = record.kind;
  if (kind === ESubsidyRecordKind.GaSponsorship) {
    return buildGaRow(record as ISubsidyGaRecord);
  }
  if (kind === ESubsidyRecordKind.TronEnergy) {
    return buildTronRow(record as ISubsidyTronRecord);
  }
  return {
    id: record.id,
    icon: 'GiftOutline',
    titleId: subsidyRecordCopy.otherTitle,
    networkId: record.networkId,
    createdAt: record.createdAt,
  };
}

export function hasPendingSubsidyRecord(
  items: ISubsidyRecordRow[] | undefined,
): boolean {
  return Boolean(items?.some((item) => item.isPending));
}

export type ISubsidySummaryView = {
  // A null total is displayed as zero; a missing source stays unknown.
  sponsorCost: ISubsidyAmount | undefined;
  gaSettledCount: number | undefined;
  tronAcceptedCount: number | undefined;
};

function toCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

// A state the breakdown does not list has no attempts, so it counts 0. Only a
// missing or unreadable breakdown leaves the count unknown.
function toTronStateCount(
  byState: unknown,
  state: ESubsidyTronState,
): number | undefined {
  if (!byState || typeof byState !== 'object') {
    return undefined;
  }
  const count = (byState as Partial<Record<ESubsidyTronState, unknown>>)[state];
  return count === undefined ? 0 : toCount(count);
}

export function buildSubsidySummaryView(
  summary: ISubsidySummary | undefined,
): ISubsidySummaryView {
  const zeroCost = summary?.ga?.sponsorCostUsd === null ? '0' : undefined;
  return {
    sponsorCost:
      getSponsorCost(summary?.ga) ??
      (zeroCost ? { value: zeroCost } : undefined),
    gaSettledCount: toCount(summary?.ga?.sponsoredCount),
    tronAcceptedCount: toTronStateCount(
      summary?.tron?.byState,
      ESubsidyTronState.SupplierAccepted,
    ),
  };
}

export function formatSubsidyCount(count: number | undefined): string {
  return count === undefined ? subsidyRecordCopy.noValue : String(count);
}
