import BigNumber from 'bignumber.js';

import { getProtocolPositionSectionsValueState } from '@onekeyhq/kit/src/components/DeFi/protocolValueUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { IEarnPortfolioPosition } from '@onekeyhq/shared/types/earn/portfolioPositions';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';

import { positionPendingTag } from './myPortfolio.utils';

import type {
  IEarnPositionSectionAsset,
  IEarnPositionView,
  IEarnProtocolView,
} from './earnPositionModel';
import type { IStakePendingTx } from '../../../hooks/useStakingPendingTxs';

/**
 * A deposit sent into a holding My portfolio doesn't list yet. The positions
 * API has a holding once its provider's index does: seconds on Base, longer
 * where a provider keeps an index of its own. Till then the page shows what
 * was sent on a Pending card, which no total counts (D174)
 */
export type IEarnSentDeposit = {
  tx: IStakePendingTx;
  /** still in the wallet's pending list; else confirmed, its holding unread */
  isPending: boolean;
  /** ms; when the deposit was last seen pending */
  seenAt: number;
};

/** How long a confirmed deposit keeps its card while its holding is read */
export const SENT_DEPOSIT_RETAIN_MS = timerUtils.getTimeDurationMs({
  minute: 15,
});

// Marks the server position a Pending card is drawn from, which no read sent
const SENT_DEPOSIT_SOURCE = 'onekey-sent-deposit';

// A deposit, or a swap into a holding (a Pendle PT bought from the Earn
// panel): every first deposit gets its Pending card (P406)
const SENT_DEPOSIT_LABELS: ReadonlySet<EEarnLabels> = new Set([
  EEarnLabels.Stake,
  EEarnLabels.Buy,
]);

function isSentDepositTx(tx: IStakePendingTx): boolean {
  const { label, send, tags } = tx.stakingInfo;
  return SENT_DEPOSIT_LABELS.has(label) && Boolean(send) && tags.length > 0;
}

/**
 * A holding as pending txs name it: its stake tag on its network. The tag
 * alone (`morpho-usdc`) is the same on every network
 */
function holdingTagKey(networkId: string, tag: string): string {
  return `${networkId}|${tag}`;
}

export function positionHoldingTagKey(
  position: IEarnPortfolioPosition,
): string {
  return holdingTagKey(
    position.earn.manage.networkId,
    positionPendingTag(position),
  );
}

/**
 * The deposits a Pending card stands for, as the pending list and the
 * positions change: each pending deposit into a holding the positions don't
 * have, and each that has left the list since (confirmed) until its holding
 * is read or SENT_DEPOSIT_RETAIN_MS passes. A deposit into a holding the page
 * already shows is that card's pending count instead. `landedHoldings` are
 * the holdings (positionHoldingTagKey) whose deposits a read has just brought
 * in: their cards flash once (D173)
 */
export function trackSentDeposits({
  previous,
  pendingTxs,
  positions,
  failedTxIds,
  now,
}: {
  previous: IEarnSentDeposit[];
  pendingTxs: IStakePendingTx[];
  positions: IEarnPortfolioPosition[];
  /** deposits that left the list without going through */
  failedTxIds: ReadonlySet<string>;
  now: number;
}): { deposits: IEarnSentDeposit[]; landedHoldings: string[] } {
  const held = new Set(positions.map(positionHoldingTagKey));
  const heldTagOf = (tx: IStakePendingTx) =>
    tx.stakingInfo.tags
      .map((tag) => holdingTagKey(tx.decodedTx.networkId, tag))
      .find((key) => held.has(key));
  const pendingIds = new Set<string>();
  const deposits: IEarnSentDeposit[] = [];
  pendingTxs.forEach((tx) => {
    if (!isSentDepositTx(tx) || heldTagOf(tx) || failedTxIds.has(tx.id)) {
      return;
    }
    pendingIds.add(tx.id);
    deposits.push({ tx, isPending: true, seenAt: now });
  });
  const landedHoldings: string[] = [];
  previous.forEach((deposit) => {
    if (pendingIds.has(deposit.tx.id) || failedTxIds.has(deposit.tx.id)) {
      return;
    }
    const heldKey = heldTagOf(deposit.tx);
    if (heldKey) {
      landedHoldings.push(heldKey);
      return;
    }
    // Its wait for the holding starts when it leaves the list, however long
    // it was pending
    const kept = deposit.isPending
      ? { ...deposit, isPending: false, seenAt: now }
      : deposit;
    if (now - kept.seenAt > SENT_DEPOSIT_RETAIN_MS) {
      return;
    }
    deposits.push(kept);
  });
  return { deposits, landedHoldings };
}

export function isSameSentDeposits(
  a: IEarnSentDeposit[],
  b: IEarnSentDeposit[],
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (deposit, index) =>
        deposit.tx.id === b[index].tx.id &&
        deposit.isPending === b[index].isPending,
    )
  );
}

/** The protocol a sent deposit's card is filed under, as the positions key it */
function sentProtocolOf(tx: IStakePendingTx): string {
  return tx.stakingInfo.protocol.toLowerCase();
}

/**
 * The sent value, where the wallet priced the transfer in the page's currency
 * (a row priced in another currency is left unpriced)
 */
function sentPriceOf(tx: IStakePendingTx, currencyId?: string): BigNumber {
  const { send } = tx.stakingInfo;
  if (
    !send ||
    (tx.fiatCurrency && currencyId && tx.fiatCurrency !== currencyId)
  ) {
    return new BigNumber(0);
  }
  const address = send.token.address.toLowerCase();
  const transfer = tx.decodedTx.actions
    .flatMap((action) => action.assetTransfer?.sends ?? [])
    .find(
      (item) =>
        (address && item.tokenIdOnNetwork?.toLowerCase() === address) ||
        item.symbol === send.token.symbol,
    );
  const price = new BigNumber(transfer?.price ?? Number.NaN);
  return price.isFinite() && price.gt(0) ? price : new BigNumber(0);
}

/**
 * Each sent deposit as the card its holding will have (D174): the provider's
 * name and logo on its network, one holding per vault with a Deposited row of
 * what was sent, marked Pending. Read-only: no Withdraw, no page to open. The
 * value is the sent amount at the price the wallet had for it, else unknown
 */
export function buildSentDepositProtocols({
  deposits,
  translate,
  currencyId,
}: {
  deposits: IEarnSentDeposit[];
  translate: (id: ETranslations) => string;
  currencyId?: string;
}): IEarnProtocolView[] {
  const cards = new Map<string, IEarnProtocolView>();
  deposits.forEach(({ tx }) => {
    const { stakingInfo, decodedTx } = tx;
    const { send } = stakingInfo;
    if (!send) {
      return;
    }
    const { networkId } = decodedTx;
    const protocol = sentProtocolOf(tx);
    const cardKey = `${networkId}-${protocol}`;
    const card: IEarnProtocolView = cards.get(cardKey) ?? {
      key: cardKey,
      protocol,
      networkId,
      name: stakingInfo.protocol,
      logoURI: stakingInfo.protocolLogoURI,
      value: { value: 0, hasAvailableValue: false, hasUnavailableValue: false },
      positions: [],
    };
    cards.set(cardKey, card);

    const holdingKey = `${SENT_DEPOSIT_SOURCE}-${networkId}-${stakingInfo.tags[0]}`;
    const price = sentPriceOf(tx, currencyId);
    const amount = new BigNumber(send.amount);
    const value = price.times(amount);
    const existing = card.positions.find(
      (position) => position.key === holdingKey,
    );
    const sameToken = existing?.sections[0].assets.find(
      (asset) => asset.symbol === send.token.symbol,
    );
    if (sameToken) {
      // A second deposit into the same vault adds to its row, priced only
      // while every part of it is
      sameToken.amount = amount.plus(sameToken.amount).toFixed();
      const isPriced = sameToken.price > 0 && price.gt(0);
      sameToken.value = isPriced ? sameToken.value + value.toNumber() : 0;
      sameToken.price = isPriced ? sameToken.price : 0;
    } else {
      const source: IEarnPortfolioPosition = existing?.source ?? {
        networkId,
        owner: decodedTx.owner,
        protocol,
        protocolName: stakingInfo.protocol,
        protocolLogo: stakingInfo.protocolLogoURI,
        chain: networkId,
        category: 'yield',
        assets: [],
        debts: [],
        rewards: [],
        metrics: { healthFactor: null },
        source: {
          provider: SENT_DEPOSIT_SOURCE,
          fetchedAt: '',
          ttl: 0,
          cached: false,
        },
        groupId: holdingKey,
        name: send.token.symbol,
        earn: {
          manage: { networkId, provider: protocol, symbol: send.token.symbol },
          symbol: send.token.symbol,
          network: { networkId, name: '', logoURI: '' },
          investment: { totalFiatValue: '0', earnings24hFiatValue: '0' },
        },
      };
      const asset: IEarnPositionSectionAsset = {
        symbol: send.token.symbol,
        address: send.token.address,
        amount: amount.toFixed(),
        price: price.toNumber(),
        value: value.toNumber(),
        category: 'deposit',
        meta: {
          decimals: send.token.decimals,
          logoUrl: send.token.logoURI,
          isVerified: true,
        },
        origin: source,
        isReadOnly: true,
        isOriginLead: true,
        status: 'pending',
      };
      if (existing) {
        existing.sections[0].assets.push(asset);
      } else {
        const position: IEarnPositionView = {
          key: holdingKey,
          isReadOnly: true,
          name: send.token.symbol,
          value: {
            value: 0,
            hasAvailableValue: false,
            hasUnavailableValue: false,
          },
          sections: [
            {
              key: `${holdingKey}-deposited`,
              kind: 'deposited',
              assetType: 'supplied',
              title: translate(ETranslations.earn_deposited),
              assets: [asset],
            },
          ],
          principalClaims: [],
          claimableRewards: [],
          hasDeposit: true,
          hasRewards: false,
          hasPendingWithdrawal: false,
          hasClaimable: false,
          source,
          sources: [source],
        };
        card.positions.push(position);
      }
    }
  });
  // Each holding's and card's value, from the rows: an unpriced row reads as
  // an unknown value, as an unpriced position's does
  cards.forEach((card) => {
    card.positions.forEach((position) => {
      position.value = getProtocolPositionSectionsValueState(position.sections);
    });
    card.value = getProtocolPositionSectionsValueState(
      card.positions.flatMap((position) => position.sections),
    );
  });
  return Array.from(cards.values());
}

/**
 * The cards with the sent deposits in: one into a protocol the page already
 * shows on that network joins its card as one more holding, the card's total
 * left as it is; any other comes first, on a card of its own
 */
export function withSentDepositCards(
  protocols: IEarnProtocolView[],
  sentCards: IEarnProtocolView[],
): IEarnProtocolView[] {
  if (!sentCards.length) {
    return protocols;
  }
  const sentByKey = new Map(sentCards.map((card) => [card.key, card]));
  const merged = protocols.map((card) => {
    const sent = sentByKey.get(card.key);
    if (!sent) {
      return card;
    }
    sentByKey.delete(card.key);
    return { ...card, positions: [...sent.positions, ...card.positions] };
  });
  return [...sentByKey.values(), ...merged];
}

/**
 * The in-flight count each sent deposit adds to its card's header, by the
 * card's key (its protocol on its network, as buildSentDepositProtocols keys it)
 */
export function sentDepositPendingCounts(
  deposits: IEarnSentDeposit[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  deposits.forEach(({ tx, isPending }) => {
    if (isPending) {
      const cardKey = `${tx.decodedTx.networkId}-${sentProtocolOf(tx)}`;
      counts[cardKey] = (counts[cardKey] ?? 0) + 1;
    }
  });
  return counts;
}

/** The cards holding what a read has just brought in */
export function landedCardKeys(
  protocols: IEarnProtocolView[],
  landedHoldings: string[],
): string[] {
  if (!landedHoldings.length) {
    return [];
  }
  const landed = new Set(landedHoldings);
  return protocols
    .filter((card) =>
      card.positions.some((position) =>
        position.sources.some((source) =>
          landed.has(positionHoldingTagKey(source)),
        ),
      ),
    )
    .map((card) => card.key);
}
