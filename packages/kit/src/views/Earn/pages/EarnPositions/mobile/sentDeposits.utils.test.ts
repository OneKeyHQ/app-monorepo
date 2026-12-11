import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IEarnPortfolioPosition } from '@onekeyhq/shared/types/earn/portfolioPositions';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import type { IToken } from '@onekeyhq/shared/types/token';
import {
  EDecodedTxActionType,
  EDecodedTxStatus,
} from '@onekeyhq/shared/types/tx';

import {
  position as fixtureOf,
  token as tokenOf,
} from './earnPositionModel.fixtures';
import {
  canRedeemFromCard,
  holdingRowActionOf,
  positionPendingTag,
} from './myPortfolio.utils';
import {
  SENT_DEPOSIT_RETAIN_MS,
  buildSentDepositProtocols,
  landedCardKeys,
  positionHoldingTagKey,
  sentDepositPendingCounts,
  trackSentDeposits,
  withSentDepositCards,
} from './sentDeposits.utils';

import type { IEarnPositionView, IEarnProtocolView } from './earnPositionModel';
import type { IEarnSentDeposit } from './sentDeposits.utils';
import type { IStakePendingTx } from '../../../hooks/useStakingPendingTxs';

const BASE = 'evm--8453';
const NOW = Date.parse('2026-12-06T08:00:00Z');
const NO_IDS: ReadonlySet<string> = new Set();
const translate = (id: ETranslations) => id;

const USDC: IToken = {
  decimals: 6,
  name: 'USD Coin',
  symbol: 'USDC',
  address: '0xUSDC',
  logoURI: 'https://logo/USDC.png',
  isNative: false,
};

// A Morpho vault the wallet holds on Base, and the one a first deposit goes
// into there
const heldMorpho = fixtureOf({
  networkId: BASE,
  chain: 'base',
  protocol: 'morpho',
  protocolName: 'Morpho',
  category: 'yield',
  groupId: 'morpho:base:steakweth',
  name: 'Steakhouse WETH',
  assets: [tokenOf({ symbol: 'WETH', amount: '0.01', price: 1000 })],
  earn: { vault: '0xsteak' },
});
// The same vault's tag on another network is another holding
const usdcOnEthereum = fixtureOf({
  networkId: 'evm--1',
  chain: 'eth',
  protocol: 'morpho',
  protocolName: 'Morpho',
  category: 'yield',
  groupId: 'morpho:eth:usdc',
  name: 'Gauntlet USDC',
  assets: [tokenOf({ symbol: 'USDC', amount: '5', price: 1 })],
  earn: { vault: '0xgauntlet' },
});
const landedMorpho = fixtureOf({
  networkId: BASE,
  chain: 'base',
  protocol: 'morpho',
  protocolName: 'Morpho',
  category: 'yield',
  groupId: 'morpho:base:pangolins',
  name: 'Pangolins USDC',
  assets: [tokenOf({ symbol: 'USDC', amount: '50', price: 1 })],
  earn: { vault: '0xpangolins' },
});
const HELD_TAG = positionPendingTag(heldMorpho);
const NEW_TAG = positionPendingTag(landedMorpho);

function sentTx({
  id = 'tx-1',
  tag = NEW_TAG,
  label = EEarnLabels.Stake,
  amount = '50',
  price,
  fiatCurrency,
}: {
  id?: string;
  tag?: string;
  label?: EEarnLabels;
  amount?: string;
  price?: string;
  fiatCurrency?: string;
}): IStakePendingTx {
  return {
    id,
    fiatCurrency,
    decodedTx: {
      txid: `0x${id}`,
      owner: '0xowner',
      signer: '0xowner',
      actions:
        price === undefined
          ? []
          : [
              {
                type: EDecodedTxActionType.ASSET_TRANSFER,
                assetTransfer: {
                  from: '0xowner',
                  to: '0xvault',
                  sends: [
                    {
                      from: '0xowner',
                      to: '0xvault',
                      amount,
                      icon: '',
                      name: 'USD Coin',
                      symbol: 'USDC',
                      tokenIdOnNetwork: '0xusdc',
                      price,
                    },
                  ],
                  receives: [],
                },
              },
            ],
      status: EDecodedTxStatus.Pending,
      networkId: BASE,
      accountId: 'hd-1--evm',
      extraInfo: null,
    },
    stakingInfo: {
      protocol: 'Morpho',
      protocolLogoURI: 'https://logo/morpho.png',
      label,
      tags: [tag],
      send: { amount, token: USDC },
    },
  };
}

function holdingOf(source: IEarnPortfolioPosition): IEarnPositionView {
  return {
    key: source.groupId,
    value: { value: 0, hasAvailableValue: false, hasUnavailableValue: false },
    sections: [],
    principalClaims: [],
    claimableRewards: [],
    hasDeposit: true,
    hasRewards: false,
    hasPendingWithdrawal: false,
    hasClaimable: false,
    source,
    sources: [source],
  };
}

function cardOf(
  sources: IEarnPortfolioPosition[],
  value = 10,
): IEarnProtocolView {
  return {
    key: `${BASE}-morpho`,
    protocol: 'morpho',
    networkId: BASE,
    name: 'Morpho',
    value: { value, hasAvailableValue: true, hasUnavailableValue: false },
    positions: sources.map(holdingOf),
  };
}

describe('trackSentDeposits', () => {
  it('tracks a pending deposit into a holding the page does not have, and nothing else', () => {
    const { deposits, landedHoldings } = trackSentDeposits({
      previous: [],
      pendingTxs: [
        sentTx({ id: 'first' }),
        sentTx({ id: 'more', tag: HELD_TAG }),
        sentTx({ id: 'out', label: EEarnLabels.Withdraw }),
      ],
      // Morpho USDC held on Ethereum is not the Base vault's holding
      positions: [heldMorpho, usdcOnEthereum],
      failedTxIds: NO_IDS,
      now: NOW,
    });
    expect(deposits.map((deposit) => deposit.tx.id)).toEqual(['first']);
    expect(deposits[0]).toMatchObject({ isPending: true, seenAt: NOW });
    expect(landedHoldings).toEqual([]);
  });

  it('tracks a holding bought from the Earn panel as a deposit (P406)', () => {
    const { deposits } = trackSentDeposits({
      previous: [],
      pendingTxs: [
        sentTx({ id: 'pt', label: EEarnLabels.Buy }),
        sentTx({ id: 'sold', label: EEarnLabels.Sell }),
      ],
      positions: [heldMorpho],
      failedTxIds: NO_IDS,
      now: NOW,
    });
    expect(deposits.map((deposit) => deposit.tx.id)).toEqual(['pt']);
  });

  it('keeps a confirmed deposit on its card until its holding is read', () => {
    const previous: IEarnSentDeposit[] = [
      { tx: sentTx({}), isPending: true, seenAt: NOW },
    ];
    const waiting = trackSentDeposits({
      previous,
      pendingTxs: [],
      positions: [heldMorpho],
      failedTxIds: NO_IDS,
      now: NOW + 60_000,
    });
    // Its wait for the holding starts as it leaves the list
    expect(waiting.deposits).toEqual([
      { tx: previous[0].tx, isPending: false, seenAt: NOW + 60_000 },
    ]);
    const landed = trackSentDeposits({
      previous: waiting.deposits,
      pendingTxs: [],
      positions: [heldMorpho, landedMorpho],
      failedTxIds: NO_IDS,
      now: NOW + 120_000,
    });
    expect(landed.deposits).toEqual([]);
    expect(landed.landedHoldings).toEqual([
      positionHoldingTagKey(landedMorpho),
    ]);
  });

  it('lets a confirmed deposit go once its wait is over, or when it failed', () => {
    const previous: IEarnSentDeposit[] = [
      { tx: sentTx({}), isPending: false, seenAt: NOW },
    ];
    expect(
      trackSentDeposits({
        previous,
        pendingTxs: [],
        positions: [],
        failedTxIds: NO_IDS,
        now: NOW + SENT_DEPOSIT_RETAIN_MS + 1,
      }),
    ).toEqual({ deposits: [], landedHoldings: [] });
    expect(
      trackSentDeposits({
        previous,
        pendingTxs: [],
        positions: [],
        failedTxIds: new Set(['tx-1']),
        now: NOW + 1,
      }).deposits,
    ).toEqual([]);
  });
});

describe('buildSentDepositProtocols', () => {
  it('draws what was sent on a read-only Pending card (D174)', () => {
    const [card] = buildSentDepositProtocols({
      deposits: [{ tx: sentTx({ price: '1' }), isPending: true, seenAt: NOW }],
      translate,
      currencyId: 'usd',
    });
    expect(card).toMatchObject({
      key: `${BASE}-morpho`,
      protocol: 'morpho',
      name: 'Morpho',
      logoURI: 'https://logo/morpho.png',
      value: { value: 50, hasAvailableValue: true, hasUnavailableValue: false },
    });
    const [holding] = card.positions;
    expect(holding).toMatchObject({ isReadOnly: true, name: 'USDC' });
    expect(holding.action).toBeUndefined();
    expect(canRedeemFromCard(holding)).toBe(false);
    const [section] = holding.sections;
    expect(section).toMatchObject({
      kind: 'deposited',
      title: ETranslations.earn_deposited,
    });
    const [row] = section.assets;
    expect(row).toMatchObject({
      symbol: 'USDC',
      amount: '50',
      value: 50,
      isReadOnly: true,
      status: 'pending',
    });
    expect(
      holdingRowActionOf({ kind: 'deposited', asset: row, redeemable: true }),
    ).toEqual({ kind: 'pending' });
  });

  it('leaves the value unknown where the wallet had no price in this currency', () => {
    const [unpriced] = buildSentDepositProtocols({
      deposits: [{ tx: sentTx({}), isPending: true, seenAt: NOW }],
      translate,
      currencyId: 'usd',
    });
    expect(unpriced.value).toEqual({
      value: 0,
      hasAvailableValue: false,
      hasUnavailableValue: true,
    });
    const [otherCurrency] = buildSentDepositProtocols({
      deposits: [
        {
          tx: sentTx({ price: '1', fiatCurrency: 'eur' }),
          isPending: true,
          seenAt: NOW,
        },
      ],
      translate,
      currencyId: 'usd',
    });
    expect(otherCurrency.value.hasAvailableValue).toBe(false);
  });

  it('adds a second deposit into the same vault to its row', () => {
    const [card] = buildSentDepositProtocols({
      deposits: [
        { tx: sentTx({ price: '1' }), isPending: true, seenAt: NOW },
        {
          tx: sentTx({ id: 'tx-2', amount: '25', price: '1' }),
          isPending: true,
          seenAt: NOW,
        },
      ],
      translate,
      currencyId: 'usd',
    });
    expect(card.positions).toHaveLength(1);
    expect(card.positions[0].sections[0].assets).toMatchObject([
      { amount: '75', value: 75 },
    ]);
    expect(card.value.value).toBe(75);
  });
});

describe('withSentDepositCards', () => {
  const [sentCard] = buildSentDepositProtocols({
    deposits: [{ tx: sentTx({ price: '1' }), isPending: true, seenAt: NOW }],
    translate,
    currencyId: 'usd',
  });

  it('puts a deposit into a protocol already shown on its card, its total left as it is', () => {
    const held = cardOf([heldMorpho]);
    const [merged] = withSentDepositCards([held], [sentCard]);
    expect(merged.positions.map((holding) => holding.key)).toEqual([
      sentCard.positions[0].key,
      heldMorpho.groupId,
    ]);
    expect(merged.value).toEqual(held.value);
  });

  it('puts any other first, on a card of its own', () => {
    const aave: IEarnProtocolView = { ...cardOf([]), key: 'evm--1-aave' };
    expect(
      withSentDepositCards([aave], [sentCard]).map((card) => card.key),
    ).toEqual([sentCard.key, 'evm--1-aave']);
    expect(withSentDepositCards([aave], [])).toEqual([aave]);
  });
});

it('counts the deposits still in flight on their card headers, a card per network', () => {
  const onEthereum = sentTx({ id: 'tx-3' });
  onEthereum.decodedTx.networkId = 'evm--1';
  expect(
    sentDepositPendingCounts([
      { tx: sentTx({}), isPending: true, seenAt: NOW },
      { tx: sentTx({ id: 'tx-2' }), isPending: false, seenAt: NOW },
      { tx: onEthereum, isPending: true, seenAt: NOW },
    ]),
  ).toEqual({ [`${BASE}-morpho`]: 1, 'evm--1-morpho': 1 });
});

it('finds the card a landed holding is on', () => {
  const landed = [positionHoldingTagKey(landedMorpho)];
  expect(landedCardKeys([cardOf([heldMorpho, landedMorpho])], landed)).toEqual([
    `${BASE}-morpho`,
  ]);
  expect(landedCardKeys([cardOf([heldMorpho])], landed)).toEqual([]);
  expect(landedCardKeys([cardOf([landedMorpho])], [])).toEqual([]);
});
