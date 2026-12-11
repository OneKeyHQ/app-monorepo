import BigNumber from 'bignumber.js';

import {
  type IProtocolValueState,
  getProtocolPositionSectionsValueState,
  getProtocolValueState,
  isProtocolAssetValueUnavailable,
} from '@onekeyhq/kit/src/components/DeFi/protocolValueUtils';
import {
  type ILocalizedProtocolPositionItem,
  type IProtocolPositionSectionAssetType,
  buildLocalizedProtocolPositionItems,
} from '@onekeyhq/kit/src/utils/defiPositionUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import defiUtils from '@onekeyhq/shared/src/utils/defiUtils';
import type {
  IDeFiProtocol,
  IProtocolSummary,
} from '@onekeyhq/shared/types/defi';
import type {
  IEarnPortfolioPosition,
  IEarnPortfolioPositionsResponse,
  IEarnPositionAsset,
  IEarnPositionCategory,
  IEarnPositionEffectiveDeposit,
  IEarnPositionExtension,
  IEarnPositionManageTarget,
  IEarnPositionRewardAsset,
  IEarnPositionRewardClaim,
} from '@onekeyhq/shared/types/earn/portfolioPositions';
import type {
  IEarnActionIcon,
  IEarnTooltip,
} from '@onekeyhq/shared/types/staking';

import type { IEarnLendingReserveRef } from './earnLendingPositions';

/**
 * View model of the phone "My portfolio" DeFi Assets tab (OK-61377).
 *
 * The server sends one position per state of a holding (the staked
 * principal with its rewards, the principal out of its cooldown, one
 * position per withdrawal in progress), the way the wallet DeFi portfolio
 * keys positions. Product (10-12): one holding is one card, made of the
 * four things a position can hold — Deposited, Rewards, Pending withdrawal
 * (one row per withdrawal in progress) and Claimable (the principal out of
 * its cooldown). So the states of one holding — same protocol, network,
 * provider, symbol and vault — are folded into one card here, as those
 * sections. Product (10-14): the detail page's Balance and Rewards are this
 * very card, so each row carries the server position it came from and the
 * shared sections act on it in place (Redeem, Claim, Check, Cancel); the
 * card's header line opens the detail page.
 * The wallet DeFi Portfolio code still does the grouping and the valuation:
 * defiUtils.transformDeFiData groups positions into one protocol per
 * network, buildLocalizedProtocolPositionItems gives the health factor.
 */

type ITranslate = (id: ETranslations) => string;

export type IEarnPositionSectionKind =
  | 'deposited'
  /** principal still activating: in the holding, not earning yet (Everstake) */
  | 'pendingActivation'
  | 'supplied'
  | 'borrowed'
  | 'rewards'
  | 'pendingWithdrawal'
  | 'claimable';

export type IEarnPositionSectionAsset = IEarnPositionAsset & {
  /** the server position the row came from: its claim, cancel and identity */
  origin: IEarnPortfolioPosition;
  isReadOnly?: boolean;
  /**
   * the first row its server position put in the section: a claim or a
   * cancel acts on the whole position, so only that row carries the button
   */
  isOriginLead: boolean;
  /** ms; pending withdrawal rows whose provider knows when the funds free up */
  unlockAt?: number;
  /** ms; Pending activation rows whose provider knows when the stake starts earning */
  activatesAt?: number;
  /** reward rows: the claim the card runs, when the server attached one */
  claim?: IEarnPositionRewardClaim;
  /**
   * reward rows: `pending` when the user cannot claim the reward by itself
   * yet; a sent deposit's row (sentDeposits.utils): not read yet (D174)
   */
  status?: 'pending';
  /** reward rows: the detail row's explanation, opened from the Pending badge */
  tooltip?: IEarnTooltip;
  /**
   * Supplied and Borrowed rows the client read from a lending market (web,
   * demo 11-03): the row's reserve, what its Withdraw or Repay and its
   * collateral switch act on. It comes in with the token itself
   * (withLendingMarketPositions); the API's rows have none
   */
  lending?: IEarnLendingReserveRef;
};

/** A reward the card can collect: the reward row with the claim the server attached. */
export type IEarnClaimableReward = IEarnPositionRewardAsset & {
  claim: IEarnPositionRewardClaim;
};

export type IEarnPositionSectionView = {
  key: string;
  kind: IEarnPositionSectionKind;
  /** the wallet bucket the rows belong to; drives the value sign */
  assetType: IProtocolPositionSectionAssetType;
  title: string;
  assets: IEarnPositionSectionAsset[];
};

export type IEarnPositionMeta = {
  kind: 'healthFactor';
  healthFactor: number;
  /** the Borrow page's reading, where the position carries it */
  detail?: IEarnPositionExtension['healthFactorDetail'];
};

/** Manage, or Unstake where leaving is the only move, into the detail page. */
export type IEarnPositionAction = {
  kind: 'manage' | 'unstake';
  target: IEarnPositionManageTarget;
};

export type IEarnPositionView = {
  /** the holding's main server position's groupId */
  key: string;
  isReadOnly?: boolean;
  /**
   * A lending market's card whose account read failed this time: its rows
   * are the last ones read, so they stand read-only and the card says so
   * with a Retry of its own (PORT-06)
   */
  isLoadFailed?: boolean;
  name?: string;
  /** assets + rewards - debts, the wallet position value */
  value: IProtocolValueState;
  meta?: IEarnPositionMeta;
  sections: IEarnPositionSectionView[];
  /** the way into the detail page, where Withdraw, Cancel and Redeem live */
  action?: IEarnPositionAction;
  /**
   * Principal out of its cooldown: the server positions carrying
   * `earn.claim`. Redeemed on the detail page; the card runs the claim only
   * where the holding has no page to go to.
   */
  principalClaims: IEarnPortfolioPosition[];
  /**
   * The rewards the card's Claim collects: every reward row whose claim the
   * server sent enabled (figma 30490-21882: Claim shows only for those).
   */
  claimableRewards: IEarnClaimableReward[];
  /**
   * The part of the deposit that came through OneKey, under a campaign paid
   * only on that part (Spark); the Deposited panel shows it under the tokens.
   */
  effectiveDeposit?: IEarnPositionEffectiveDeposit;
  /** what the holding holds, for the PnL line and the row actions */
  hasDeposit: boolean;
  hasRewards: boolean;
  hasPendingWithdrawal: boolean;
  hasClaimable: boolean;
  /** the holding's main server position: the staked one, else the one with rewards, else the first */
  source: IEarnPortfolioPosition;
  /** every server position folded into the card */
  sources: IEarnPortfolioPosition[];
};

export type IEarnProtocolView = {
  /** `${networkId}-${protocol}`, the wallet protocol key */
  key: string;
  protocol: string;
  networkId: string;
  name: string;
  logoURI?: string;
  /** sum of its positions */
  value: IProtocolValueState;
  positions: IEarnPositionView[];
};

const EARN_CATEGORIES: ReadonlySet<string> = new Set<IEarnPositionCategory>([
  'yield',
  'staked',
  'lending',
]);

// Pending withdrawal reuses the status the detail page prints on these very
// rows ("Withdrawal requested"); a dedicated "Pending withdrawal" key is
// still on the OK-61377 i18n list. The principal out of its withdrawal,
// waiting to be claimed, reads Withdrawal ready (product 10-15): Redeemable
// clashed with the deposit's Redeem, and Claimable with the rewards.
const SECTION_TITLE_IDS: Record<IEarnPositionSectionKind, ETranslations> = {
  deposited: ETranslations.earn_deposited,
  pendingActivation: ETranslations.earn_pending_activation,
  supplied: ETranslations.wallet_defi_asset_type_supplied,
  borrowed: ETranslations.wallet_defi_asset_type_borrowed,
  rewards: ETranslations.wallet_defi_position_module_rewards,
  pendingWithdrawal: ETranslations.earn_withdrawal_requested,
  claimable: ETranslations.defi_position_status_withdrawal_ready__title,
};

const SECTION_ASSET_TYPES: Record<
  IEarnPositionSectionKind,
  IProtocolPositionSectionAssetType
> = {
  deposited: 'supplied',
  pendingActivation: 'supplied',
  supplied: 'supplied',
  borrowed: 'borrowed',
  rewards: 'rewards',
  pendingWithdrawal: 'supplied',
  claimable: 'supplied',
};

// Product (10-12): what sits in the vault first, its debt with it, then what
// it has earned, then what is on its way out and what is ready to take. A
// stake still activating sits right under what earns (D394).
const SECTION_ORDER: IEarnPositionSectionKind[] = [
  'deposited',
  'pendingActivation',
  'supplied',
  'borrowed',
  'rewards',
  'pendingWithdrawal',
  'claimable',
];

function isEarnCategory(category: string): category is IEarnPositionCategory {
  return EARN_CATEGORIES.has(category);
}

/**
 * The holding a server position belongs to: the protocol it is filed under
 * and the detail page it manages (network, provider, symbol, vault). Every
 * state of one holding — staked, claimable, each withdrawal in progress —
 * shares it, so the wallet grouping folds them into one card. Bitway's U
 * and USDT run on one contract and stay apart by symbol; the USDe cooling
 * down at Ethena is filed under Ethena and managed through Pendle, apart
 * from Pendle's own markets by symbol and vault.
 */
export function holdingKeyOf(position: IEarnPortfolioPosition): string {
  const { manage } = position.earn;
  return [
    position.protocol,
    manage.networkId,
    manage.provider,
    manage.symbol,
    manage.vault ?? '',
  ].join('|');
}

function hasDepositAsset(position: IEarnPortfolioPosition): boolean {
  return position.assets.some(
    (asset) => asset.category !== 'claimable' && asset.category !== 'unstaking',
  );
}

/** A claim button the server sent disabled (a reward under its claim floor) is no Claim on the card. */
function isClaimEnabled(button: IEarnActionIcon): boolean {
  return !('disabled' in button && button.disabled);
}

/**
 * Lista's Check row: a zero reward whose button is the signature that
 * reveals the amount. The rows offer it the way the detail page does; it is
 * never one of the rewards a claim collects.
 */
export function isCheckRow(reward: IEarnPositionRewardAsset): boolean {
  return reward.claim?.button.type === 'listaCheck';
}

function hasEnabledClaim(
  reward: IEarnPositionRewardAsset,
): reward is IEarnClaimableReward {
  return (
    reward.claim !== undefined &&
    !isCheckRow(reward) &&
    isClaimEnabled(reward.claim.button)
  );
}

/** A stake still activating inside a position's deposit asset. */
type IEarnActivation = {
  /** token units */
  amount: BigNumber;
  /** request currency, when the server priced it */
  fiatValue?: number;
  /** ms */
  activatesAt?: number;
  /** the server's own count of what earns (B2), preferred over the remainder */
  activeAmount?: BigNumber;
  activeFiatValue?: number;
};

function finiteNumberOf(text: string | undefined): number | undefined {
  if (!text) {
    return undefined;
  }
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}

function nonNegativeAmountOf(text: string | undefined): BigNumber | undefined {
  if (text === undefined) {
    return undefined;
  }
  const amount = new BigNumber(text);
  return amount.isFinite() && amount.gte(0) ? amount : undefined;
}

// Server payloads are untyped at runtime: only a positive finite date counts
function activatesAtOf(facts: { activatesAt?: unknown }): number | undefined {
  const value = facts.activatesAt;
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

/**
 * The stake a position still has activating (Everstake; dev-doc 4.8):
 * `earn.pendingActivation`, else the investment's Pending activation rows,
 * the ones the detail page lists. Either is already inside the deposit
 * asset. Nothing when the stake earns in full or the amount is unreadable.
 */
function activationOf(
  source: IEarnPortfolioPosition,
): IEarnActivation | undefined {
  const { pendingActivation, investment } = source.earn;
  if (pendingActivation) {
    const amount = nonNegativeAmountOf(pendingActivation.amount);
    if (!amount?.gt(0)) {
      return undefined;
    }
    const activeAmount = nonNegativeAmountOf(pendingActivation.activeAmount);
    return {
      amount,
      fiatValue: finiteNumberOf(pendingActivation.fiatValue),
      activatesAt: activatesAtOf(pendingActivation),
      activeAmount,
      activeFiatValue: activeAmount
        ? finiteNumberOf(pendingActivation.activeFiatValue)
        : undefined,
    };
  }
  const rows = (investment.assetsStatus ?? []).filter(
    (row) => row.kind === 'pendingActivation',
  );
  const amounts = rows.map((row) => nonNegativeAmountOf(row.amount));
  if (rows.length === 0 || amounts.some((amount) => amount === undefined)) {
    return undefined;
  }
  const amount = amounts.reduce<BigNumber>(
    (sum, item) => (item ? sum.plus(item) : sum),
    new BigNumber(0),
  );
  if (!amount.gt(0)) {
    return undefined;
  }
  const fiatValues = rows.map((row) => finiteNumberOf(row.fiatValue));
  const dates = rows
    .map((row) => activatesAtOf(row))
    .filter((date): date is number => date !== undefined);
  return {
    amount,
    fiatValue: fiatValues.every((value) => value !== undefined)
      ? fiatValues.reduce<number>((sum, value) => sum + (value ?? 0), 0)
      : undefined,
    // One row for all of it: dated when the last of it starts earning
    activatesAt: dates.length > 0 ? Math.max(...dates) : undefined,
  };
}

/** The deposit asset holding the activating stake: the protocol's token, else the only deposit asset. */
function activatingAssetOf(
  source: IEarnPortfolioPosition,
): IEarnPositionAsset | undefined {
  const deposits = source.assets.filter(
    (asset) => asset.category !== 'claimable' && asset.category !== 'unstaking',
  );
  const symbol = source.earn.symbol.toUpperCase();
  return (
    deposits.find((asset) => asset.symbol.toUpperCase() === symbol) ??
    (deposits.length === 1 ? deposits[0] : undefined)
  );
}

/**
 * The deposit asset cut in two (D392, D394): what earns, Deposited, and the
 * stake still activating, Pending activation. The two values add up to the
 * asset's, so the card, its protocol row and the header keep their totals;
 * an unpriced asset leaves both unpriced. Nothing earns yet when the
 * activating stake is all of it.
 */
function splitActivation(
  asset: IEarnPositionAsset,
  activation: IEarnActivation,
):
  | {
      active?: IEarnPositionAsset;
      pending: IEarnPositionAsset & { activatesAt?: number };
    }
  | undefined {
  const total = nonNegativeAmountOf(asset.amount);
  if (!total?.gt(0)) {
    return undefined;
  }
  // Rounding can put the activating stake a hair over the deposit
  const pendingAmount = BigNumber.min(activation.amount, total);
  const activeAmount = activation.activeAmount
    ? BigNumber.min(activation.activeAmount, total)
    : total.minus(pendingAmount);
  const { value } = asset;
  let activeValue = value;
  let pendingValue = value;
  if (Number.isFinite(value)) {
    const clamp = (part: number) => Math.min(Math.max(part, 0), value);
    if (activation.activeAmount && activation.activeFiatValue !== undefined) {
      activeValue = clamp(activation.activeFiatValue);
      pendingValue = value - activeValue;
    } else {
      pendingValue = clamp(
        activation.fiatValue ??
          new BigNumber(value).times(pendingAmount).div(total).toNumber(),
      );
      activeValue = value - pendingValue;
    }
  }
  const { note, ...base } = asset;
  const active = activeAmount.gt(0)
    ? {
        ...base,
        ...(note ? { note } : {}),
        amount: activeAmount.toFixed(),
        value: activeValue,
      }
    : undefined;
  return {
    active,
    pending: {
      ...base,
      // The row's line stays with what earns, else moves with the stake
      ...(note && !active ? { note } : {}),
      amount: pendingAmount.toFixed(),
      value: pendingValue,
      ...(activation.activatesAt
        ? { activatesAt: activation.activatesAt }
        : {}),
    },
  };
}

/**
 * The card's sections, from every state of the holding: the staked
 * principal (Supplied on a loan) with its debts, the stake still activating
 * apart from what earns, the rewards (Lista's Check row included, its
 * button being the way to the amount), each withdrawal in progress dated
 * when the provider knows (soonest first), and the principal out of its
 * cooldown, ready to claim. Each row keeps its server position so the
 * shared sections can act on it.
 */
function buildSections({
  sources,
  category,
  translate,
  readOnlyPositions,
}: {
  readOnlyPositions?: ReadonlySet<IEarnPortfolioPosition>;
  sources: IEarnPortfolioPosition[];
  category: IEarnPositionCategory;
  translate: ITranslate;
}): IEarnPositionSectionView[] {
  const byKind = new Map<
    IEarnPositionSectionKind,
    IEarnPositionSectionAsset[]
  >();
  const leads = new Set<string>();
  const push = (
    kind: IEarnPositionSectionKind,
    source: IEarnPortfolioPosition,
    asset: Omit<IEarnPositionSectionAsset, 'origin' | 'isOriginLead'>,
  ) => {
    const leadKey = `${kind}|${source.groupId}`;
    const isOriginLead = !leads.has(leadKey);
    leads.add(leadKey);
    const row: IEarnPositionSectionAsset = {
      ...asset,
      origin: source,
      isReadOnly: readOnlyPositions?.has(source),
      isOriginLead,
    };
    const list = byKind.get(kind);
    if (list) {
      list.push(row);
    } else {
      byKind.set(kind, [row]);
    }
  };
  const principalKind: IEarnPositionSectionKind =
    category === 'lending' ? 'supplied' : 'deposited';
  sources.forEach((source) => {
    const activation = activationOf(source);
    const activatingAsset = activation ? activatingAssetOf(source) : undefined;
    source.assets.forEach((asset) => {
      switch (asset.category) {
        case 'claimable':
          push('claimable', source, asset);
          break;
        case 'unstaking':
          push('pendingWithdrawal', source, {
            ...asset,
            unlockAt: source.earn.unstaking?.unlockAt,
          });
          break;
        default: {
          const split =
            activation && asset === activatingAsset
              ? splitActivation(asset, activation)
              : undefined;
          if (!split) {
            push(principalKind, source, asset);
            break;
          }
          if (split.active) {
            push(principalKind, source, split.active);
          }
          push('pendingActivation', source, split.pending);
        }
      }
    });
    source.debts.forEach((asset) => push('borrowed', source, asset));
    source.rewards.forEach((asset) => push('rewards', source, asset));
  });
  const pending = byKind.get('pendingWithdrawal');
  if (pending) {
    // Soonest unlock first; rows without a date (Bitway) after the dated ones.
    byKind.set(
      'pendingWithdrawal',
      pending.toSorted(
        (a, b) =>
          (a.unlockAt ?? Number.MAX_SAFE_INTEGER) -
          (b.unlockAt ?? Number.MAX_SAFE_INTEGER),
      ),
    );
  }
  return SECTION_ORDER.filter((kind) => byKind.has(kind)).map((kind) => ({
    key: kind,
    kind,
    assetType: SECTION_ASSET_TYPES[kind],
    title: translate(SECTION_TITLE_IDS[kind]),
    assets: byKind.get(kind) ?? [],
  }));
}

/**
 * The holding's main server position: the staked one carries the name, the
 * detail page, the PnL and the rewards; without one, the position with
 * rewards (principal withdrawn, yield left), else the first.
 */
function primaryOf(sources: IEarnPortfolioPosition[]): IEarnPortfolioPosition {
  return (
    sources.find(hasDepositAsset) ??
    sources.find((source) => source.rewards.length > 0) ??
    sources[0]
  );
}

/** The server positions of each holding, in the server's order, keyed by holdingKeyOf. */
type ISourcesByHolding = Map<string, IEarnPortfolioPosition[]>;

function buildPositionView({
  item,
  sourcesByHolding,
  translate,
  readOnlyPositions,
}: {
  readOnlyPositions?: ReadonlySet<IEarnPortfolioPosition>;
  item: ILocalizedProtocolPositionItem;
  sourcesByHolding: ISourcesByHolding;
  translate: ITranslate;
}): IEarnPositionView | undefined {
  // The wallet grouping keyed the item by the holding; the server positions
  // behind it, untouched, come from the same key.
  const sources = sourcesByHolding.get(item.groupId) ?? [];
  if (sources.length === 0) {
    return undefined;
  }
  const source = primaryOf(sources);
  const isReadOnly = readOnlyPositions?.has(source);
  const category = isEarnCategory(source.category)
    ? source.category
    : undefined;
  const sections = buildSections({
    sources,
    readOnlyPositions,
    category: category ?? 'yield',
    translate,
  });
  const has = (kind: IEarnPositionSectionKind) =>
    sections.some((section) => section.kind === kind);
  // A stake still activating is principal in the protocol too
  const hasDeposit =
    has('deposited') || has('supplied') || has('pendingActivation');
  const hasRewards = has('rewards');
  const hasPendingWithdrawal = has('pendingWithdrawal');
  const hasClaimable = has('claimable');
  return {
    key: source.groupId,
    isReadOnly,
    name: source.name || undefined,
    value: getProtocolPositionSectionsValueState(countedSections(sections)),
    meta:
      typeof item.healthFactor === 'number'
        ? {
            kind: 'healthFactor',
            healthFactor: item.healthFactor,
            detail: source.earn.healthFactorDetail,
          }
        : undefined,
    sections,
    action: isReadOnly
      ? undefined
      : {
          kind: source.earn.action === 'unstake' ? 'unstake' : 'manage',
          target: source.earn.manage,
        },
    principalClaims: sources.filter(
      (entry) => entry.earn.claim && !readOnlyPositions?.has(entry),
    ),
    claimableRewards: isReadOnly ? [] : source.rewards.filter(hasEnabledClaim),
    ...(source.earn.effectiveDeposit
      ? { effectiveDeposit: source.earn.effectiveDeposit }
      : {}),
    hasDeposit,
    hasRewards,
    hasPendingWithdrawal,
    hasClaimable,
    source,
    sources,
  };
}

function buildProtocolView({
  protocol,
  summary,
  sourcesByHolding,
  translate,
  readOnlyPositions,
}: {
  readOnlyPositions?: ReadonlySet<IEarnPortfolioPosition>;
  protocol: IDeFiProtocol;
  summary: IProtocolSummary | undefined;
  sourcesByHolding: ISourcesByHolding;
  translate: ITranslate;
}): IEarnProtocolView {
  // Wallet order inside a protocol: value, highest first.
  const positions = buildLocalizedProtocolPositionItems({ protocol, translate })
    .map((item) =>
      buildPositionView({
        item,
        sourcesByHolding,
        translate,
        readOnlyPositions,
      }),
    )
    .filter((view): view is IEarnPositionView => Boolean(view));
  return {
    key: defiUtils.buildProtocolMapKey({
      protocol: protocol.protocol,
      networkId: protocol.networkId,
    }),
    protocol: protocol.protocol,
    networkId: protocol.networkId,
    name:
      summary?.protocolName ||
      positions[0]?.source.protocolName ||
      protocol.protocol,
    logoURI:
      summary?.protocolLogo ||
      positions[0]?.source.earn.providerLogoURI ||
      undefined,
    value: getProtocolValueState(protocol),
    positions,
  };
}

function byValueDesc(a: IEarnProtocolView, b: IEarnProtocolView) {
  return b.value.value - a.value.value;
}

/**
 * The sections as the totals count them: a row the server marked as left out
 * (OK-61790, the USDu Unitas is converting back to USDT) stays on the card
 * with its own value and adds to no figure, since the amount has already
 * left the position.
 */
function countedSections<T extends { assets: IEarnPositionSectionAsset[] }>(
  sections: T[],
): T[] {
  return sections.map((section) =>
    section.assets.some((asset) => asset.excludedFromTotals)
      ? {
          ...section,
          assets: section.assets.filter((asset) => !asset.excludedFromTotals),
        }
      : section,
  );
}

/**
 * Header "DeFi Assets": what the user holds, debts subtracted and rewards
 * left out (figma 30490-21882: the cards and protocol rows include their
 * rewards, the header figure does not — $58.28 = $68.90 − $10.62).
 */
function getEarnDefiAssetsValue(protocols: IEarnProtocolView[]) {
  return getProtocolPositionSectionsValueState(
    countedSections(
      protocols
        .flatMap((protocol) => protocol.positions)
        .flatMap((position) => position.sections)
        .filter((section) => section.kind !== 'rewards')
        .map((section) => ({
          ...section,
          // An empty leg does not establish a priced holding for a partial
          // subtotal. Keep unpriced legs so the price error remains visible.
          assets: section.assets.filter(
            (asset) =>
              !asset.isReadOnly &&
              (asset.value !== 0 || isProtocolAssetValueUnavailable(asset)),
          ),
        })),
    ),
  );
}

export function sumEarnDefiAssets(protocols: IEarnProtocolView[]): number {
  return getEarnDefiAssetsValue(protocols).value;
}

/**
 * DeFi Assets tab: protocol rows (one per protocol per network) and the
 * header total. The wallet protocols behind the rows, in the rows' order,
 * and their summaries come along for the wide layout's allocation overview,
 * the wallet DeFi Portfolio's own.
 */
export function buildEarnPortfolioView({
  response,
  translate,
  readOnlyPositions,
}: {
  readOnlyPositions?: ReadonlySet<IEarnPortfolioPosition>;
  response: IEarnPortfolioPositionsResponse;
  translate: ITranslate;
}): {
  protocols: IEarnProtocolView[];
  totalValue: number;
  principalValue: ReturnType<typeof getEarnDefiAssetsValue>;
  deFiProtocols: IDeFiProtocol[];
  protocolMap: Record<string, IProtocolSummary>;
} {
  // One holding is one card: the server's per-state positions take the
  // holding as their groupId, and the wallet grouping folds them together.
  const sourcesByHolding: ISourcesByHolding = new Map();
  const positions = Object.fromEntries(
    Object.entries(response.positions).map(([networkId, list]) => [
      networkId,
      list.map((position) => {
        const groupId = holdingKeyOf(position);
        const sources = sourcesByHolding.get(groupId);
        if (sources) {
          sources.push(position);
        } else {
          sourcesByHolding.set(groupId, [position]);
        }
        // The wallet grouping values a protocol from these copies: a row left
        // out of the totals goes in at zero, so the protocol line agrees
        // with the card. The card's rows read the untouched server position.
        return {
          ...position,
          groupId,
          assets: position.assets.map((asset) =>
            asset.excludedFromTotals ? { ...asset, value: 0 } : asset,
          ),
        };
      }),
    ]),
  );
  const { protocols, protocolMap } = defiUtils.transformDeFiData({
    positions,
    protocolSummaries: response.protocolSummaries,
  });
  const rows = protocols
    .map((protocol) => ({
      protocol,
      view: buildProtocolView({
        protocol,
        summary:
          protocolMap[
            defiUtils.buildProtocolMapKey({
              protocol: protocol.protocol,
              networkId: protocol.networkId,
            })
          ],
        sourcesByHolding,
        translate,
        readOnlyPositions,
      }),
    }))
    .filter(({ view }) => view.positions.length > 0)
    .toSorted((a, b) => byValueDesc(a.view, b.view));
  const views = rows.map(({ view }) => view);
  const principalValue = getEarnDefiAssetsValue(views);
  return {
    protocols: views,
    totalValue: principalValue.value,
    principalValue,
    deFiProtocols: rows.map(({ protocol }) => protocol),
    protocolMap,
  };
}

/**
 * The card of one holding, for the detail page that manages it: the same
 * view the DeFi Assets tab builds, from the holding's server positions. A
 * holding filed under another protocol as well (the USDe cooling down at
 * Ethena, managed through Pendle) yields one card per protocol; the one
 * under the page's own provider wins.
 */
export function buildHoldingView({
  sources,
  provider,
  translate,
}: {
  sources: IEarnPortfolioPosition[];
  provider: string;
  translate: ITranslate;
}): IEarnPositionView | undefined {
  if (sources.length === 0) {
    return undefined;
  }
  const positions: IEarnPortfolioPositionsResponse['positions'] = {};
  sources.forEach((position) => {
    (positions[position.networkId] ??= []).push(position);
  });
  const cards = buildEarnPortfolioView({
    response: { positions, protocolSummaries: [], errors: [] },
    translate,
  }).protocols.flatMap((protocol) => protocol.positions);
  return (
    cards.find(
      (card) => card.source.protocol.toLowerCase() === provider.toLowerCase(),
    ) ?? cards[0]
  );
}

/** One reward on the Rewards tab (Claimable or Pending): the row, and the card it came from. */
export type IEarnPositionRewardRow = {
  /** `${position key}:${index}` */
  key: string;
  position: IEarnPositionView;
  asset: IEarnPositionRewardAsset;
};

export type IEarnPositionRewardGroup = {
  /** the protocol row key, `${networkId}-${protocol}` */
  key: string;
  protocol: string;
  networkId: string;
  name: string;
  logoURI?: string;
  /** sum of its rows */
  value: IProtocolValueState;
  rows: IEarnPositionRewardRow[];
};

/** A reward the server marked pending: accruing, or settled with the principal; never claimed here. */
function isPendingReward(asset: IEarnPositionRewardAsset): boolean {
  return asset.status === 'pending';
}

/** Priced and amounted: the rows the header figure can add up (product rule, see below). */
function isPricedAmount(asset: IEarnPositionRewardAsset): boolean {
  return (
    !isProtocolAssetValueUnavailable(asset) && new BigNumber(asset.amount).gt(0)
  );
}

/**
 * One stage of the Rewards tab, the protocol part: the positions' reward
 * rows the stage picks, one row each, under one group per protocol per
 * network (figma 30490-21537), highest group first. From the server rewards
 * of the holding's main position, not the card's sections: the card leaves
 * Lista's Check row out, the list is where its button lives.
 */
function buildEarnRewardGroups(
  protocols: IEarnProtocolView[],
  pick: (asset: IEarnPositionRewardAsset) => boolean,
): IEarnPositionRewardGroup[] {
  return protocols
    .map((protocol) => {
      const rows = protocol.positions.flatMap((position) =>
        position.source.rewards
          .map((asset, index) => ({
            key: `${position.key}:${index}`,
            position,
            asset,
          }))
          // Ledger rows (Spark, Native) are listed from the rewards
          // portfolio already; counting the holding's copy too would show
          // them twice and double the header.
          .filter((row) => row.asset.source !== 'ledger' && pick(row.asset)),
      );
      return {
        key: protocol.key,
        protocol: protocol.protocol,
        networkId: protocol.networkId,
        name: protocol.name,
        logoURI: protocol.logoURI,
        value: getProtocolPositionSectionsValueState([
          { assetType: 'rewards', assets: rows.map((row) => row.asset) },
        ]),
        rows,
      };
    })
    .filter((group) => group.rows.length > 0)
    .toSorted((a, b) => b.value.value - a.value.value);
}

/**
 * Rewards tab, Claimable stage (the protocol part; ledger rewards come from
 * their own endpoint): every reward the user claims by hand, claimed in
 * place with the claim the server attached to it. Claimable principal is
 * part of the position on DeFi Assets and never shows up here, and a reward
 * the server marked pending sits on the Pending stage. Product rule: the
 * header Rewards figure equals what the lists add up to, so a reward the
 * server has not priced or amounted stays on the DeFi Assets card and out
 * of the lists. Lista's Check row is the one zero row listed: its button is
 * the way to the amount.
 */
export function buildEarnClaimableRewardGroups(
  protocols: IEarnProtocolView[],
): IEarnPositionRewardGroup[] {
  return buildEarnRewardGroups(
    protocols,
    (asset) =>
      !isPendingReward(asset) && (isCheckRow(asset) || isPricedAmount(asset)),
  );
}

/**
 * Rewards tab, Pending stage (the protocol part): the rewards the server
 * marked pending — accruing until the next settlement (Morpho, Lista) or
 * settled together with the principal (Bitway) — one row each with the
 * explanation the detail page shows, nothing to press. Same pricing rule as
 * Claimable, so the header adds up to the lists.
 */
export function buildEarnPendingRewardGroups(
  protocols: IEarnProtocolView[],
): IEarnPositionRewardGroup[] {
  return buildEarnRewardGroups(
    protocols,
    (asset) => isPendingReward(asset) && isPricedAmount(asset),
  );
}

function sumGroups(groups: IEarnPositionRewardGroup[]): number {
  return groups
    .flatMap((group) => group.rows)
    .filter(
      (row) =>
        !row.position.isReadOnly && !isProtocolAssetValueUnavailable(row.asset),
    )
    .reduce((sum, row) => sum.plus(row.asset.value), new BigNumber(0))
    .toNumber();
}

/**
 * Header "Rewards", protocol part: what the Claimable stage lists from the
 * positions, so the figure never carries a reward the list does not show.
 */
export function sumEarnClaimableRewards(
  protocols: IEarnProtocolView[],
): number {
  return sumGroups(buildEarnClaimableRewardGroups(protocols));
}

/** Header "Rewards", the other protocol part: what the Pending stage lists from the positions. */
export function sumEarnPendingRewards(protocols: IEarnProtocolView[]): number {
  return sumGroups(buildEarnPendingRewardGroups(protocols));
}

/** Network filter: protocol rows are per network, so the match is exact. */
export function filterEarnProtocolsByNetworks(
  protocols: IEarnProtocolView[],
  networkIds: string[],
): IEarnProtocolView[] {
  if (networkIds.length === 0) {
    return protocols;
  }
  const selected = new Set(networkIds);
  return protocols.filter((protocol) => selected.has(protocol.networkId));
}

/** Network filter options: the networks with positions, and how many each holds. */
export function countEarnPositionsByNetwork(
  protocols: IEarnProtocolView[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  protocols.forEach((protocol) => {
    counts[protocol.networkId] =
      (counts[protocol.networkId] ?? 0) + protocol.positions.length;
  });
  return counts;
}
