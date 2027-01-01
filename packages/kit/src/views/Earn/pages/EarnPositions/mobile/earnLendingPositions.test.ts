import type { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IEarnPortfolioPositionsResponse } from '@onekeyhq/shared/types/earn/portfolioPositions';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import type {
  IBorrowAlert,
  IBorrowEModeStatus,
  IBorrowHealthFactor,
  IBorrowMarketItem,
  IBorrowReserveItem,
  IBorrowRewards,
  IEarnRepayActionData,
  IEarnWithdrawActionData,
} from '@onekeyhq/shared/types/staking';

import {
  buildLendingMarketSummary,
  filterHomeLendingSupplies,
  getPortfolioEarnings24h,
  isLendingPendingHistoryAvailable,
  lendingPendingAccountTargets,
  lendingPendingTxsOf,
  lendingRewardsOf,
  lendingSupplyPositionOf,
  withLendingMarketPositions,
} from './earnLendingPositions';
import {
  buildEarnPortfolioView,
  buildHoldingView,
  sumEarnDefiAssets,
} from './earnPositionModel';
import { position, token } from './earnPositionModel.fixtures';
import {
  findLendingMarketCardKey,
  holdingRowActionOf,
  isLoanPositionCard,
  lendingCollateralOf,
  lendingEModeLabelOf,
  lendingMarketOf,
} from './myPortfolio.utils';

import type { IEarnLendingMarketRef } from './earnLendingPositions';
import type {
  IEarnPositionSectionKind,
  IEarnPositionView,
} from './earnPositionModel';
import type { IEarnDesktopAccountMarket } from '../../../components/desktopHome/useEarnDesktopHomeData';
import type { IStakePendingTx } from '../../../hooks/useStakingPendingTxs';

const AAVE_CORE: IBorrowMarketItem = {
  provider: 'aave',
  networkId: 'evm--1',
  name: 'Aave Core Market',
  logoURI: 'https://logo/aave.png',
  marketAddress: '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2',
  network: {
    networkId: 'evm--1',
    name: 'Ethereum',
    logoURI: 'https://logo/eth-network.png',
  } as IBorrowMarketItem['network'],
};

const borrowToken = (symbol: string) => ({
  networkId: 'evm--1',
  address: `0x${symbol.toLowerCase()}`,
  name: symbol,
  symbol,
  decimals: 18,
  logoURI: `https://logo/${symbol}.png`,
});

const balance = (number: string, fiatValue: string) => ({
  number,
  fiatValue,
  title: { text: '' },
  description: { text: '' },
});

function reserves({
  supplied,
  borrowed = [],
}: {
  supplied: Array<[string, string, string]>;
  borrowed?: Array<[string, string, string]>;
}) {
  return {
    supplied: {
      assets: supplied.map(([symbol, number, fiat]) => ({
        reserveAddress: `0x${symbol.toLowerCase()}`,
        token: borrowToken(symbol),
        suppliedAmount: balance(number, fiat),
      })),
    },
    borrowed: {
      assets: borrowed.map(([symbol, number, fiat]) => ({
        reserveAddress: `0x${symbol.toLowerCase()}`,
        token: borrowToken(symbol),
        borrowedAmount: balance(number, fiat),
      })),
    },
  } as unknown as IBorrowReserveItem;
}

const HEALTH = {
  healthFactor: {
    text: { text: '1.59', color: '$textSuccess' },
    button: {
      type: 'healthFactorRiskDetail',
      disabled: false,
      text: { text: '' },
      data: {
        healthFactorDetail: {
          value: '1.59',
          valueColor: '$textSuccess',
          status: { tag: 'Healthy', badge: 'success' },
        },
      },
    },
  },
} as unknown as IBorrowHealthFactor;

const EMPTY: IEarnPortfolioPositionsResponse = {
  positions: {},
  protocolSummaries: [],
  errors: [],
};

const translate = (id: ETranslations) => id as string;

describe('withLendingMarketPositions', () => {
  const loan: IEarnDesktopAccountMarket = {
    market: AAVE_CORE,
    reserves: reserves({
      supplied: [
        ['ETH', '0.001214', '2.84'],
        ['DAI', '0.7527', '0.75'],
      ],
      borrowed: [['cbBTC', '0.00001847', '1.49']],
    }),
    healthFactor: HEALTH,
  };

  it('keeps supplied and borrowed quantities when their fiat prices are unavailable', () => {
    const response = withLendingMarketPositions({
      response: EMPTY,
      entries: [
        {
          ...loan,
          reserves: reserves({
            supplied: [['ETH', '2', '0']],
            borrowed: [['USDC', '4', '']],
          }),
        },
      ],
    });
    const [unpriced] = response.positions['evm--1'];
    expect(unpriced.assets[0].amount).toBe('2');
    expect(unpriced.debts[0].amount).toBe('4');
    const { protocols } = buildEarnPortfolioView({ response, translate });
    expect(protocols[0].value.hasUnavailableValue).toBe(true);
  });

  it('keeps a missing or conflicting market owner unverified', () => {
    const bound = { ...loan, accountId: 'id', accountAddress: '0xAaA' };
    expect(
      lendingPendingAccountTargets([
        bound,
        { ...bound, accountAddress: '0xaaa' },
      ]),
    ).toEqual({
      'evm--1': { accountId: 'id', accountAddress: '0xaaa' },
    });
    expect(
      lendingPendingAccountTargets([
        bound,
        { ...bound, accountAddress: '0xbbb' },
        bound,
      ]),
    ).toEqual({ 'evm--1': null });
    expect(
      lendingPendingAccountTargets([
        bound,
        { ...bound, accountAddress: undefined },
      ]),
    ).toEqual({ 'evm--1': null });
  });

  it('only enables actions for a resolved target with verified history', () => {
    const targets = {
      'evm--1': { accountId: 'id', accountAddress: '0xowner' },
      'evm--42161': null,
    };
    const check = (
      networkId: string,
      verified: boolean,
      failedNetworkIds: string[],
    ) =>
      isLendingPendingHistoryAvailable({
        networkId,
        targets,
        verified,
        failedNetworkIds,
      });
    expect(check('evm--1', false, [])).toBe(false);
    expect(check('evm--1', true, [])).toBe(true);
    expect(check('evm--42161', true, [])).toBe(false);
    expect(check('evm--10', true, [])).toBe(false);
    expect(check('evm--1', false, ['evm--42161'])).toBe(true);
    expect(check('evm--1', false, ['evm--1'])).toBe(false);
  });

  it("adds a market's supply and loan as one lending position", () => {
    const merged = withLendingMarketPositions({
      response: EMPTY,
      entries: [loan],
    });
    const [added] = merged.positions['evm--1'];
    expect(added.category).toBe('lending');
    expect(added.name).toBe('Aave Core');
    expect(added.protocolName).toBe('Aave');
    expect(added.assets.map((asset) => [asset.symbol, asset.value])).toEqual([
      ['ETH', 2.84],
      ['DAI', 0.75],
    ]);
    expect(added.debts.map((debt) => [debt.symbol, debt.value])).toEqual([
      ['cbBTC', 1.49],
    ]);
    expect(added.metrics.healthFactor).toBe(1.59);
    expect(added.earn.healthFactorDetail?.status.tag).toBe('Healthy');
    expect(added.earn.vault).toBe(AAVE_CORE.marketAddress);
  });

  it("groups Morpho's markets with its vaults, each under its own name", () => {
    const market: IBorrowMarketItem = {
      ...AAVE_CORE,
      provider: 'morpho-market',
      name: 'cbBTC / USDC · 86%',
      marketAddress: '0xcbbtc',
    };
    const api: IEarnPortfolioPositionsResponse = {
      ...EMPTY,
      positions: {
        'evm--1': [
          position({
            networkId: 'evm--1',
            chain: 'evm',
            protocol: 'morpho',
            protocolName: 'Morpho',
            category: 'staked',
            groupId: 'morpho:evm--1:usdc',
            name: 'Gauntlet USDC Prime',
            assets: [token({ symbol: 'USDC', amount: '5', price: 1 })],
          }),
        ],
      },
    };
    const { protocols } = buildEarnPortfolioView({
      response: withLendingMarketPositions({
        response: api,
        entries: [
          { ...loan, accountId: 'account-1', market },
          {
            ...loan,
            accountId: 'account-1',
            market: {
              ...market,
              name: 'WETH / USDC · 86%',
              marketAddress: '0xweth',
            },
          },
        ],
      }),
      translate,
    });
    expect(protocols).toHaveLength(1);
    expect(protocols[0].positions).toHaveLength(3);
    expect(
      protocols[0].positions
        .map((card) => lendingMarketOf(card)?.market.name)
        .filter(Boolean),
    ).toEqual(['cbBTC / USDC · 86%', 'WETH / USDC · 86%']);
  });

  it('keeps the address that owns the market reserves on the lending position', () => {
    const merged = withLendingMarketPositions({
      response: EMPTY,
      entries: [{ ...loan, accountId: 'account-1', accountAddress: '0xOwner' }],
    });
    const { protocols } = buildEarnPortfolioView({
      response: merged,
      translate,
    });
    const [card] = protocols.flatMap((protocol) => protocol.positions);
    expect(lendingMarketOf(card)?.accountAddress).toBe('0xOwner');
  });

  it('totals as the home does: the API, plus the supply, less the loan', () => {
    const api: IEarnPortfolioPositionsResponse = {
      ...EMPTY,
      positions: {
        'evm--1': [
          position({
            networkId: 'evm--1',
            chain: 'evm',
            protocol: 'lido',
            protocolName: 'Lido',
            category: 'staked',
            groupId: 'lido:evm--1:steth',
            name: 'Lido staked ETH',
            assets: [token({ symbol: 'ETH', amount: '0.01', price: 1000 })],
          }),
        ],
      },
    };
    const { protocols } = buildEarnPortfolioView({
      response: withLendingMarketPositions({ response: api, entries: [loan] }),
      translate,
    });
    expect(sumEarnDefiAssets(protocols)).toBeCloseTo(10 + 2.84 + 0.75 - 1.49);
  });

  it('leaves out what the API reports already', () => {
    const api: IEarnPortfolioPositionsResponse = {
      ...EMPTY,
      positions: {
        'evm--1': [
          position({
            networkId: 'evm--1',
            chain: 'evm',
            protocol: 'aave',
            protocolName: 'Aave',
            category: 'lending',
            groupId: 'aave:evm--1:eth',
            name: 'Aave ETH',
            assets: [token({ symbol: 'ETH', amount: '0.001214', price: 2340 })],
            debts: [
              token({ symbol: 'cbBTC', amount: '0.00001847', price: 80_000 }),
            ],
          }),
        ],
      },
    };
    const merged = withLendingMarketPositions({
      response: api,
      entries: [loan],
    });
    const added = merged.positions['evm--1'][1];
    expect(added.assets.map((asset) => asset.symbol)).toEqual(['DAI']);
    expect(added.debts).toEqual([]);
    expect(added.earn.healthFactorDetail).toBeUndefined();
  });

  describe('when the API reports a position of one market', () => {
    const AAVE_PRIME: IBorrowMarketItem = {
      ...AAVE_CORE,
      name: 'Aave Prime Market',
      marketAddress: '0x4e033931ad43597d96d6bcc25c280717730b58b1',
    };
    const reportedCore = position({
      networkId: 'evm--1',
      chain: 'evm',
      protocol: 'aave',
      protocolName: 'Aave',
      category: 'lending',
      groupId: 'aave:core:eth',
      name: 'Aave ETH',
      assets: [token({ symbol: 'ETH', amount: '0.001214', price: 2340 })],
      debts: [token({ symbol: 'cbBTC', amount: '0.00001847', price: 80_000 })],
      // The market's address as a server may write it, in mixed case
      earn: { vault: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2' },
    });
    const api: IEarnPortfolioPositionsResponse = {
      ...EMPTY,
      positions: { 'evm--1': [reportedCore] },
    };
    const symbols = (assets: Array<{ symbol: string }>) =>
      assets.map((asset) => asset.symbol);

    it("still adds another market's supply and loan of the same provider", () => {
      const merged = withLendingMarketPositions({
        response: api,
        entries: [loan, { ...loan, market: AAVE_PRIME }],
      });
      const supplies = filterHomeLendingSupplies(
        [reportedCore],
        [loan, { ...loan, market: AAVE_PRIME }],
      );
      expect(
        supplies.map((entry) =>
          entry.reserves?.supplied?.assets.map((asset) => asset.token.symbol),
        ),
      ).toEqual([['DAI'], ['ETH', 'DAI']]);
      const [, core, prime] = merged.positions['evm--1'];
      expect(symbols(core.assets)).toEqual(['DAI']);
      expect(core.debts).toEqual([]);
      expect(symbols(prime.assets)).toEqual(['ETH', 'DAI']);
      expect(symbols(prime.debts)).toEqual(['cbBTC']);
    });

    it("leaves another account's rows in, and the account's own out", () => {
      const bound = { ...loan, accountId: 'id' };
      const [, other] = withLendingMarketPositions({
        response: api,
        entries: [
          {
            ...bound,
            accountAddress: '0x00000000000000000000000000000000000000aa',
          },
        ],
      }).positions['evm--1'];
      expect(symbols(other.assets)).toEqual(['ETH', 'DAI']);
      expect(symbols(other.debts)).toEqual(['cbBTC']);
      const [, own] = withLendingMarketPositions({
        response: api,
        entries: [{ ...bound, accountAddress: reportedCore.owner }],
      }).positions['evm--1'];
      expect(symbols(own.assets)).toEqual(['DAI']);
      expect(own.debts).toEqual([]);
    });

    it("estimates the other market's supply in the 24h earnings", () => {
      const reported = {
        ...reportedCore,
        earn: {
          ...reportedCore.earn,
          investment: { totalFiatValue: '2.84', earnings24hFiatValue: '0.05' },
        },
      };
      const coreSupply = reserves({ supplied: [['ETH', '1', '3500']] });
      coreSupply.supplied.assets[0].apyDetail = { apy: '100' };
      const primeSupply = reserves({ supplied: [['ETH', '1', '3500']] });
      primeSupply.supplied.assets[0].apyDetail = { apy: '3.65' };
      expect(
        getPortfolioEarnings24h(
          { ...EMPTY, positions: { 'evm--1': [reported] } },
          [
            { market: AAVE_CORE, reserves: coreSupply },
            { market: AAVE_PRIME, reserves: primeSupply },
          ],
        ),
      ).toBe('0.4');
    });
  });

  it('counts each investment once per owner and adds only supply missing from the positions API', () => {
    const deposit = position({
      networkId: 'evm--1',
      chain: 'evm',
      protocol: 'aave',
      protocolName: 'Aave',
      category: 'lending',
      groupId: 'active',
      name: 'ETH',
      assets: [token({ symbol: 'ETH', amount: '1', price: 3500 })],
    });
    deposit.earn.investment.earnings24hFiatValue = '0.08';
    const cooldown = { ...deposit, groupId: 'unstaking' };
    const airdrop = {
      ...deposit,
      groupId: 'airdrop',
      earn: {
        ...deposit.earn,
        airdropRows: [{ kind: 'unstaking' as const, title: { text: '' } }],
        investment: { totalFiatValue: '125', earnings24hFiatValue: '0' },
      },
    };
    const otherOwner = { ...deposit, owner: 'second-account' };
    const earned = {
      ...deposit,
      groupId: 'second-vault',
      earn: {
        ...deposit.earn,
        manage: { ...deposit.earn.manage, vault: 'second' },
        investment: { totalFiatValue: '1', earnings24hFiatValue: '0.02' },
        airdropRows: [{ kind: 'reward' as const, title: { text: '' } }],
      },
    };
    const otherSupply = reserves({
      supplied: [
        ['ETH', '1', '3500'],
        ['DAI', '365', '365'],
      ],
      borrowed: [['USDC', '100', '100']],
    });
    otherSupply.supplied.assets[0].apyDetail = { apy: '100' };
    otherSupply.supplied.assets[1].apyDetail = { apy: '1' };
    const response = {
      ...EMPTY,
      positions: { 'evm--1': [airdrop, cooldown, deposit, otherOwner, earned] },
    };
    const entry = { ...loan, reserves: otherSupply };
    expect(getPortfolioEarnings24h(response, [entry])).toBe('0.19');
    // What the loan costs in a day comes off (the user, 11-30: earnings
    // count the interest paid on debt; QA 047)
    otherSupply.borrowed.assets[0].apyDetail = { apy: '3.65' };
    expect(getPortfolioEarnings24h(response, [entry])).toBe('0.18');
    otherSupply.borrowed.assets[0].apyDetail = { apy: '' };
    // A supply at no stated rate earns nothing known: it does not leave the
    // whole estimate unknown (QA 046)
    otherSupply.supplied.assets[1].apyDetail.apy = '';
    expect(getPortfolioEarnings24h(response, [entry])).toBe('0.18');
    expect(
      getPortfolioEarnings24h(response, [
        { ...entry, accountIdentityUnverified: true },
      ]),
    ).toBeUndefined();
    // A vault the server could not read fails that vault, not the estimate
    // of every other position (QA 046, 052)
    expect(
      getPortfolioEarnings24h(
        {
          ...response,
          errors: [{ vault: '', symbol: 'ETH', errorCode: 'failed' }],
        },
        [],
      ),
    ).toBe('0.18');
    expect(
      getPortfolioEarnings24h(
        {
          ...EMPTY,
          positions: {
            'evm--1': [
              deposit,
              {
                ...deposit,
                earn: {
                  ...deposit.earn,
                  investment: {
                    ...deposit.earn.investment,
                    earnings24hFiatValue: '0.09',
                  },
                },
              },
            ],
          },
        },
        [],
      ),
    ).toBeUndefined();
  });

  it('adds nothing for markets the account holds nothing in', () => {
    const merged = withLendingMarketPositions({
      response: EMPTY,
      entries: [
        { market: AAVE_CORE, reserves: reserves({ supplied: [] }) },
        { market: AAVE_CORE },
      ],
    });
    expect(merged).toBe(EMPTY);
  });

  it("is the market's own card, a supply alone included", () => {
    const supplyOnly: IEarnDesktopAccountMarket = {
      market: AAVE_CORE,
      reserves: reserves({ supplied: [['USDC', '5', '5']] }),
    };
    const { protocols } = buildEarnPortfolioView({
      response: withLendingMarketPositions({
        response: EMPTY,
        entries: [supplyOnly],
      }),
      translate,
    });
    const [card] = protocols.flatMap((protocol) => protocol.positions);
    expect(isLoanPositionCard(card)).toBe(true);
  });

  it("hands the card its market's summary", () => {
    const { protocols } = buildEarnPortfolioView({
      response: withLendingMarketPositions({
        response: EMPTY,
        entries: [
          {
            market: AAVE_CORE,
            accountId: 'account-1',
            reserves: {
              ...reserves({ supplied: [['USDC', '5', '5']] }),
              alerts: [{ title: { text: 'Paused' }, badge: 'warning' }],
            } as IBorrowReserveItem,
            healthFactor: {
              ...HEALTH,
              alerts: [{ title: { text: 'Close to liquidation' } }],
            } as unknown as IBorrowHealthFactor,
          },
        ],
      }),
      translate,
    });
    const [card] = protocols.flatMap((protocol) => protocol.positions);
    expect(
      lendingMarketOf(card)?.summary?.alerts.map((alert) => alert.title.text),
    ).toEqual(['Paused', 'Close to liquidation']);
  });
});

describe('buildLendingMarketSummary', () => {
  const liquidation: IBorrowAlert = {
    title: { text: 'Close to liquidation' },
    description: { text: 'Add collateral or repay part of the loan.' },
    badge: 'warning',
  };

  it('shows the liquidation warning only once when both responses carry it', () => {
    const market = reserves({ supplied: [['USDC', '5', '5']] });
    const summary = buildLendingMarketSummary({
      reserves: { ...market, alerts: [liquidation] },
      healthFactor: {
        healthFactor: { text: { text: '1.07' } },
        alerts: [{ ...liquidation, title: { ...liquidation.title } }],
      },
    });
    expect(summary.alerts).toEqual([liquidation]);
  });

  it('keeps distinct warnings and actions even when the titles match', () => {
    const receive: IBorrowAlert = {
      ...liquidation,
      buttons: [{ type: 'receive', text: { text: 'Receive' } }],
    };
    const critical: IBorrowAlert = { ...liquidation, badge: 'critical' };
    const frozen = { ...liquidation, description: { text: 'Reserve frozen' } };
    const summary = buildLendingMarketSummary({
      reserves: { ...reserves({ supplied: [] }), alerts: [liquidation] },
      healthFactor: { ...HEALTH, alerts: [receive, critical, frozen] },
    });
    expect(summary.alerts).toEqual([liquidation, receive, critical, frozen]);
  });

  const withRates = ({
    supplyApy,
    borrowApy,
    overview,
  }: {
    supplyApy: string;
    borrowApy: string;
    overview?: Partial<IBorrowReserveItem['overview']>;
  }) =>
    ({
      overview,
      supplied: {
        assets: [
          {
            token: borrowToken('USDC'),
            suppliedAmount: balance('100', '100'),
            apyDetail: { apy: supplyApy },
          },
        ],
      },
      borrowed: {
        assets: [
          {
            token: borrowToken('ETH'),
            borrowedAmount: balance('0.01', '40'),
            apyDetail: { apy: borrowApy },
          },
        ],
      },
    }) as unknown as IBorrowReserveItem;

  it("works the Net APY out from the position's own rows", () => {
    // 100 at 4% less 40 at 2.5%, over the 60 the position is worth
    expect(
      buildLendingMarketSummary({
        reserves: withRates({ supplyApy: '4', borrowApy: '2.5' }),
      }).netApyText,
    ).toBe('5.00%');
  });

  it("falls back on the server's figure, and on nothing for a dash", () => {
    const worthless = (netApy: string) =>
      buildLendingMarketSummary({
        reserves: {
          ...reserves({ supplied: [] }),
          overview: { netApy: { text: netApy } },
        } as unknown as IBorrowReserveItem,
      }).netApyText;
    expect(worthless('1.56%')).toBe('1.56%');
    expect(worthless('-')).toBeUndefined();
  });

  it('lists History unless the server says there is nothing', () => {
    const hasHistory = (overview?: Partial<IBorrowReserveItem['overview']>) =>
      buildLendingMarketSummary({
        reserves: withRates({ supplyApy: '1', borrowApy: '1', overview }),
      }).hasHistory;
    expect(hasHistory()).toBe(true);
    expect(
      hasHistory({
        history: { type: 'history', disabled: false, text: { text: '' } },
      }),
    ).toBe(true);
    expect(
      hasHistory({
        history: { type: 'history', disabled: true, text: { text: '' } },
      }),
    ).toBe(false);
  });
});

describe('lendingPendingTxsOf', () => {
  const market: IEarnLendingMarketRef = {
    market: AAVE_CORE,
    accountId: 'account-1',
  };
  const tx = ({
    networkId = 'evm--1',
    accountId = 'account-1',
    tags,
  }: {
    networkId?: string;
    accountId?: string;
    tags: string[];
  }) =>
    ({
      decodedTx: { networkId, accountId },
      stakingInfo: { label: EEarnLabels.Borrow, tags },
    }) as unknown as IStakePendingTx;

  it("counts the account's transactions in the market", () => {
    const pendingTxs = [
      tx({ tags: [EEarnLabels.Borrow, 'borrow:aave:repay'] }),
      // One tagged with the bare label is the network's market's
      tx({ tags: [EEarnLabels.Borrow] }),
      tx({ tags: ['borrow:morpho:repay'] }),
      tx({ networkId: 'evm--42161', tags: ['borrow:aave:repay'] }),
      tx({ accountId: 'account-2', tags: ['borrow:aave:repay'] }),
    ];
    expect(lendingPendingTxsOf({ pendingTxs, market })).toEqual([
      pendingTxs[0],
      pendingTxs[1],
    ]);
  });

  it('filters scoped pending transactions by market and retains legacy provider tags', () => {
    const pendingTxs = [
      tx({ tags: ['borrow:aave:claim:reward:v1:evm--1:0xaaa'] }),
      tx({ tags: ['borrow:aave:claim:reward:v1:evm--1:0xbbb'] }),
      tx({ tags: ['borrow:aave:repay'] }),
    ];
    const scopedMarket = {
      ...market,
      market: { ...market.market, marketAddress: '0xAAA' },
    };
    expect(lendingPendingTxsOf({ pendingTxs, market: scopedMarket })).toEqual([
      pendingTxs[0],
      pendingTxs[2],
    ]);
  });

  it('does not let a legacy collateral tag override the scoped market', () => {
    const pending = tx({
      tags: [
        'borrow:aave:setCollateral',
        'borrow:aave:setCollateral:v1:evm--1:0xbbb:0xreserve',
      ],
    });
    const scopedMarket = {
      ...market,
      market: { ...market.market, marketAddress: '0xaaa' },
    };
    expect(
      lendingPendingTxsOf({ pendingTxs: [pending], market: scopedMarket }),
    ).toEqual([]);
  });

  it('keeps non-EVM market addresses case sensitive', () => {
    const pending = tx({
      networkId: 'sol--101',
      tags: ['borrow:kamino:claim:reward:v1:sol--101:PoolABC'],
    });
    const solMarket = {
      ...market,
      market: {
        ...market.market,
        networkId: 'sol--101',
        provider: 'kamino',
        marketAddress: 'poolabc',
      },
    };
    expect(
      lendingPendingTxsOf({ pendingTxs: [pending], market: solMarket }),
    ).toEqual([]);
  });
});

describe('lendingRewardsOf', () => {
  const item = (symbol: string, amount: string, id = `claim-${symbol}`) => ({
    id,
    title: { text: amount },
    description: { text: '< $0.01' },
    token: borrowToken(symbol),
  });
  const rewards = ({
    disabled = false,
    claimable,
    unclaimable = [],
  }: {
    disabled?: boolean;
    claimable: ReturnType<typeof item>[];
    unclaimable?: ReturnType<typeof item>[];
  }) =>
    ({
      title: { text: 'Rewards' },
      description: { text: '$1.23' },
      button: {
        type: 'rewardsDetails',
        disabled,
        text: { text: 'Claim' },
        data: {
          rewardsDetail: {
            claimable: [{ items: claimable }],
            unclaimable: unclaimable.length
              ? [{ title: { text: 'Elsewhere' }, items: unclaimable }]
              : undefined,
          },
        },
      },
    }) as unknown as IBorrowRewards;

  it('has no section while the server has the claim off or lists nothing', () => {
    expect(lendingRewardsOf(null)).toBeUndefined();
    expect(
      lendingRewardsOf(
        rewards({ disabled: true, claimable: [item('ARB', '1.2 ARB')] }),
      ),
    ).toBeUndefined();
    expect(lendingRewardsOf(rewards({ claimable: [] }))).toBeUndefined();
  });

  it('lists a reward with its amount and what it is worth', () => {
    expect(
      lendingRewardsOf(rewards({ claimable: [item('ARB', '1.2 ARB')] })),
    ).toEqual({
      title: 'Rewards',
      buttonText: 'Claim',
      rows: [
        {
          key: 'claim:0:claim-ARB',
          claimId: 'claim-ARB',
          symbol: 'ARB',
          logoURI: 'https://logo/ARB.png',
          amount: { text: '1.2 ARB' },
          value: { text: '< $0.01' },
          isElsewhere: false,
        },
      ],
    });
  });

  it("keeps a line per reward where two share a name and a claim (Aave's aTokens)", () => {
    const section = lendingRewardsOf(
      rewards({
        claimable: [
          item('aEthUSDe', '0.001002 aEthUSDe', 'rewards_aave'),
          item('aEthUSDe', '0.0009232 aEthUSDe', 'rewards_aave'),
        ],
      }),
    );
    expect(section?.rows.map((row) => row.amount.text)).toEqual([
      '0.001002 aEthUSDe',
      '0.0009232 aEthUSDe',
    ]);
    expect(section?.rows.map((row) => row.claimId)).toEqual([
      'rewards_aave',
      'rewards_aave',
    ]);
    expect(new Set(section?.rows.map((row) => row.key)).size).toBe(2);
  });

  it("lists the rewards claimed on the protocol's own site after the others, and marks unlinked unclaimable rewards as accruing", () => {
    const externalKmno = {
      ...item('KMNO', '5 KMNO'),
      button: {
        type: 'link',
        data: { link: 'https://app.kamino.finance/season-5' },
      },
    };
    const pendingUsde = item('USDe', '100 USDe');
    const section = lendingRewardsOf(
      rewards({
        claimable: [item('ARB', '1.2 ARB')],
        unclaimable: [externalKmno, pendingUsde],
      }),
    );
    expect(
      section?.rows.map((row) => [
        row.symbol,
        row.isElsewhere,
        Boolean(row.isAccruing),
      ]),
    ).toEqual([
      ['ARB', false, false],
      ['KMNO', true, false],
      ['USDe', false, true],
    ]);
  });
});

describe('lendingSupplyPositionOf', () => {
  // The account's Aave Core rows as the market reads them: ETH backs the
  // cbBTC loan, DAI is supplied with its collateral switch off
  const entry = (): IEarnDesktopAccountMarket => {
    const read = reserves({
      supplied: [
        ['ETH', '0.001214', '2.80'],
        ['DAI', '0.7527', '0.75'],
        ['ARB', '0.0000075', '0'],
      ],
      borrowed: [['cbBTC', '0.00001847', '1.47']],
    });
    read.supplied.assets[0].apyDetail = { apy: '1.32' };
    read.supplied.assets[0].usageAsCollateral = true;
    read.supplied.assets[1].usageAsCollateral = false;
    return { market: AAVE_CORE, reserves: read, healthFactor: HEALTH };
  };

  it("gives a supply that backs the market's loan the market's health factor", () => {
    const supply = lendingSupplyPositionOf({
      entry: entry(),
      reserveAddress: '0xETH',
    });
    expect(supply?.assets.map((asset) => [asset.symbol, asset.value])).toEqual([
      ['ETH', 2.8],
    ]);
    expect(supply?.debts).toEqual([]);
    expect(supply?.metrics.healthFactor).toBe(1.59);
    expect(supply?.groupId).toBe(
      'aave:evm--1:0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2:0xeth',
    );
    // A day at 1.32%: 2.80 * 0.0132 / 365
    expect(
      Number(supply?.earn.investment.earnings24hFiatValue).toFixed(6),
    ).toBe('0.000101');
  });

  it("leaves the health factor off a supply the market doesn't count as collateral", () => {
    const supply = lendingSupplyPositionOf({
      entry: entry(),
      reserveAddress: '0xdai',
    });
    expect(supply?.assets[0].symbol).toBe('DAI');
    expect(supply?.metrics.healthFactor).toBeNull();
  });

  it('keeps dust worth less than a cent, and has nothing where nothing is supplied', () => {
    expect(
      lendingSupplyPositionOf({ entry: entry(), reserveAddress: '0xarb' })
        ?.assets[0].symbol,
    ).toBe('ARB');
    expect(
      lendingSupplyPositionOf({ entry: entry(), reserveAddress: '0xusdc' }),
    ).toBeUndefined();
  });

  it('draws as a Supplied row with its way out where the page gives one', () => {
    const supply = lendingSupplyPositionOf({
      entry: entry(),
      reserveAddress: '0xeth',
    });
    const view = buildHoldingView({
      sources: supply ? [supply] : [],
      provider: 'aave',
      translate,
    });
    expect(view?.sections.map((section) => section.kind)).toEqual(['supplied']);
    expect(view?.meta?.healthFactor).toBe(1.59);
    const [row] = view?.sections[0].assets ?? [];
    expect(
      holdingRowActionOf({ kind: 'supplied', asset: row, redeemable: true }),
    ).toEqual({ kind: 'redeem' });
    expect(
      holdingRowActionOf({ kind: 'supplied', asset: row, redeemable: false }),
    ).toBeUndefined();
  });
});

describe("a market's rows read from the market (demo 11-03)", () => {
  const ACCOUNT_ID = "hd-1--m/44'/60'/0'/0/0";
  const INDEXED_ACCOUNT_ID = 'hd-1--0';
  const offButton = { disabled: true, text: { text: '' } };
  // The account's Aave Core rows: ETH backs the cbBTC loan, DAI is supplied
  // with its switch off, GHO the market never takes as collateral
  const entry = (): IEarnDesktopAccountMarket => {
    const read = reserves({
      supplied: [
        ['ETH', '0.001214', '2.84'],
        ['DAI', '0.7527', '0.75'],
        ['GHO', '1', '1'],
      ],
      borrowed: [['cbBTC', '0.00001847', '1.49']],
    });
    const [eth, dai, gho] = read.supplied.assets;
    eth.usageAsCollateral = true;
    eth.canBeCollateral = true;
    dai.usageAsCollateral = false;
    dai.canBeCollateral = true;
    gho.usageAsCollateral = false;
    gho.canBeCollateral = false;
    return {
      market: AAVE_CORE,
      accountId: ACCOUNT_ID,
      reserves: read,
      healthFactor: HEALTH,
    };
  };
  const viewOf = (
    entries: IEarnDesktopAccountMarket[],
    indexedAccountId?: string,
    supply?: { isCurrent: boolean },
  ) =>
    buildEarnPortfolioView({
      response: withLendingMarketPositions({
        response: EMPTY,
        entries,
        indexedAccountId,
        supply,
      }),
      translate,
    });
  const cardOf = (
    entries: IEarnDesktopAccountMarket[],
    indexedAccountId?: string,
  ): IEarnPositionView => {
    const [card] = viewOf(entries, indexedAccountId).protocols.flatMap(
      (protocol) => protocol.positions,
    );
    return card;
  };
  const rowsOf = (card: IEarnPositionView, kind: IEarnPositionSectionKind) =>
    card.sections.find((section) => section.kind === kind)?.assets ?? [];
  const actionOf = (
    card: IEarnPositionView,
    kind: IEarnPositionSectionKind,
    symbol: string,
  ) => {
    const asset = rowsOf(card, kind).find((row) => row.symbol === symbol);
    return asset
      ? holdingRowActionOf({ kind, asset, redeemable: false })
      : undefined;
  };

  it("carries each row's reserve and the account the market was read for", () => {
    const card = cardOf([entry()], INDEXED_ACCOUNT_ID);
    const read = (kind: IEarnPositionSectionKind) =>
      rowsOf(card, kind).map((row) => [
        row.symbol,
        row.lending?.side,
        row.lending?.reserve.reserveAddress,
      ]);
    expect(read('supplied')).toEqual([
      ['ETH', 'supplied', '0xeth'],
      ['DAI', 'supplied', '0xdai'],
      ['GHO', 'supplied', '0xgho'],
    ]);
    expect(read('borrowed')).toEqual([['cbBTC', 'borrowed', '0xcbbtc']]);
    // With what the market's own page showed over its tables
    expect(lendingMarketOf(card)).toEqual({
      market: AAVE_CORE,
      accountId: ACCOUNT_ID,
      indexedAccountId: INDEXED_ACCOUNT_ID,
      summary: expect.objectContaining({ alerts: [], hasHistory: true }),
    });
  });

  it('gives no market controls where the market was read without an account', () => {
    const { accountId: _accountId, ...withoutAccount } = entry();
    const card = cardOf([withoutAccount]);
    expect(
      card.sections.flatMap((section) =>
        section.assets.map((asset) => asset.lending),
      ),
    ).toEqual([undefined, undefined, undefined, undefined]);
    expect(lendingMarketOf(card)).toBeUndefined();
    expect(actionOf(card, 'supplied', 'ETH')).toBeUndefined();
    expect(actionOf(card, 'borrowed', 'cbBTC')).toBeUndefined();
  });

  it('withdraws a supply and repays a loan through the market', () => {
    const card = cardOf([entry()]);
    expect(actionOf(card, 'supplied', 'ETH')).toMatchObject({
      kind: 'lending',
      disabled: false,
      lending: { side: 'supplied', reserve: { reserveAddress: '0xeth' } },
    });
    expect(actionOf(card, 'borrowed', 'cbBTC')).toMatchObject({
      kind: 'lending',
      disabled: false,
      lending: { side: 'borrowed', reserve: { reserveAddress: '0xcbbtc' } },
    });
  });

  describe('adding to a supply from its row, in the desktop app', () => {
    // 1 weETH supplied, none in the wallet, and the market lists the reserve
    const supplyEntry = (
      networkId = AAVE_CORE.networkId,
      reserveAddress = '0xAbC',
    ) => {
      const read = reserves({ supplied: [['weETH', '1', '2']] });
      const [asset] = read.supplied.assets;
      asset.reserveAddress = reserveAddress;
      asset.token.networkId = networkId;
      const listed: IBorrowReserveItem['supply']['assets'][number] = {
        reserveAddress: reserveAddress.toLowerCase(),
        token: { ...asset.token },
        supplyButton: { type: 'supply', disabled: false, text: { text: '' } },
        walletBalance: balance('0', '0'),
        apyDetail: { apy: '1' },
        categories: [],
        canBeCollateral: true,
      };
      read.supply = { assets: [listed] };
      return {
        accountId: ACCOUNT_ID,
        accountAddress: '0xowner',
        market: {
          ...AAVE_CORE,
          networkId,
          network: { ...AAVE_CORE.network, networkId },
        },
        reserves: read,
        listed,
      };
    };
    const CURRENT = { isCurrent: true };
    // Each market's one supplied row
    const supplyOf = (
      entries: IEarnDesktopAccountMarket[],
      supply?: { isCurrent: boolean },
    ) =>
      viewOf(entries, INDEXED_ACCOUNT_ID, supply)
        .protocols.flatMap((protocol) => protocol.positions)
        .map((card) => {
          const [row] = rowsOf(card, 'supplied');
          return row.lending?.side === 'supplied'
            ? row.lending.supply
            : undefined;
        });

    it("reads the row's own reserve in its own market, by address", () => {
      expect(supplyOf([supplyEntry()], CURRENT)).toEqual([{ disabled: false }]);

      // Prime lists the very same reserve, turned off
      const prime = supplyEntry();
      prime.market.marketAddress = '0xprime';
      prime.listed.supplyButton.disabled = true;
      // The other network's weETH is another reserve, which it doesn't list
      const otherNetwork = supplyEntry('evm--42161', '0xdef');
      otherNetwork.listed.reserveAddress = '0xabc';
      // The other account's own answer lists nothing
      const otherAccount = supplyEntry();
      otherAccount.accountId = 'other';
      otherAccount.accountAddress = '0xother';
      otherAccount.market.marketAddress = '0xother-market';
      otherAccount.reserves.supply.assets = [];
      expect(
        supplyOf([supplyEntry(), prime, otherAccount, otherNetwork], CURRENT),
      ).toEqual([
        { disabled: false },
        { disabled: true },
        undefined,
        undefined,
      ]);
    });

    it('is left out where the page does not ask for it', () => {
      expect(supplyOf([supplyEntry()])).toEqual([undefined]);
    });

    it('keeps its place, turned off, while the rows are an earlier read', () => {
      const core = supplyEntry();
      const off = [{ disabled: true }];
      expect(supplyOf([core], { isCurrent: false })).toEqual(off);
      expect(
        supplyOf([{ ...core, accountDataUnavailable: true }], CURRENT),
      ).toEqual(off);
      expect(
        supplyOf([{ ...core, accountIdentityUnverified: true }], CURRENT),
      ).toEqual(off);
    });

    it('is left out where the market does not say it can be done', () => {
      const listedTwice = supplyEntry();
      listedTwice.reserves.supply.assets.push({
        ...listedTwice.listed,
        reserveAddress: '0xABC',
      });
      const noButton = supplyEntry();
      Reflect.deleteProperty(noButton.listed, 'supplyButton');
      const noFlag = supplyEntry();
      Reflect.deleteProperty(noFlag.listed.supplyButton, 'disabled');
      const otherNetworkToken = supplyEntry();
      otherNetworkToken.listed.token.networkId = 'evm--8453';
      const otherProvider = supplyEntry();
      otherProvider.market.provider = 'kamino';
      expect(supplyOf([listedTwice], CURRENT)).toEqual([undefined]);
      expect(supplyOf([noButton], CURRENT)).toEqual([undefined]);
      expect(supplyOf([noFlag], CURRENT)).toEqual([undefined]);
      expect(supplyOf([otherNetworkToken], CURRENT)).toEqual([undefined]);
      expect(supplyOf([otherProvider], CURRENT)).toEqual([undefined]);
    });

    it("is left out for a row that isn't on its market's network", () => {
      // Neither network's own coin has an address, so both sides look alike
      const native = supplyEntry('evm--1', '');
      expect(supplyOf([native], CURRENT)).toEqual([{ disabled: false }]);
      const [row] = native.reserves.supplied.assets;
      row.token = { ...row.token, networkId: 'evm--137' };
      expect(native.listed.token.networkId).toBe('evm--1');
      expect(supplyOf([native], CURRENT)).toEqual([undefined]);
    });

    it("doesn't depend on another row of the market", () => {
      const read = supplyEntry();
      read.reserves.borrowed.hasDroppedAssets = true;
      read.reserves.supplied.hasDroppedAssets = true;
      expect(supplyOf([read], CURRENT)).toEqual([{ disabled: false }]);
    });

    it("is off for a network's own coin without a gateway, as Withdraw is", () => {
      // Ethereum has a gateway; Polygon has none
      expect(supplyOf([supplyEntry('evm--1', '')], CURRENT)).toEqual([
        { disabled: false },
      ]);
      expect(supplyOf([supplyEntry('evm--137', '')], CURRENT)).toEqual([
        { disabled: true },
      ]);
    });

    it('is on or off apart from Withdraw, for the same account and reserve', () => {
      const read = supplyEntry();
      read.reserves.supplied.assets[0].withdrawButton =
        offButton as unknown as IEarnWithdrawActionData;
      const [card] = viewOf([read], INDEXED_ACCOUNT_ID, CURRENT).protocols[0]
        .positions;
      expect(actionOf(card, 'supplied', 'weETH')).toMatchObject({
        kind: 'lending',
        disabled: true,
        lending: {
          supply: { disabled: false },
          reserve: { reserveAddress: '0xAbC' },
          market: {
            accountId: ACCOUNT_ID,
            indexedAccountId: INDEXED_ACCOUNT_ID,
            market: { marketAddress: AAVE_CORE.marketAddress },
          },
        },
      });
      const [row] = rowsOf(card, 'supplied');
      expect(
        holdingRowActionOf({
          kind: 'supplied',
          asset: { ...row, isReadOnly: true },
          redeemable: true,
        }),
      ).toBeUndefined();
    });
  });

  it('turns Withdraw and Repay off where the market page has them off', () => {
    const read = entry();
    const reserve = read.reserves as IBorrowReserveItem;
    reserve.supplied.assets[0].withdrawButton =
      offButton as unknown as IEarnWithdrawActionData;
    reserve.borrowed.assets[0].repayButton =
      offButton as unknown as IEarnRepayActionData;
    const card = cardOf([read]);
    expect(actionOf(card, 'supplied', 'ETH')).toMatchObject({
      kind: 'lending',
      disabled: true,
    });
    expect(actionOf(card, 'supplied', 'DAI')).toMatchObject({
      kind: 'lending',
      disabled: false,
    });
    expect(actionOf(card, 'borrowed', 'cbBTC')).toMatchObject({
      kind: 'lending',
      disabled: true,
    });
  });

  it("turns them off on Aave's own coin where its market has no gateway for it", () => {
    const onNetwork = (networkId: string) => {
      const read = entry();
      const market = { ...AAVE_CORE, networkId };
      const reserve = read.reserves as IBorrowReserveItem;
      // Aave lists a network's own coin without an address
      reserve.supplied.assets[0].reserveAddress = '';
      reserve.borrowed.assets[0].reserveAddress = '';
      return cardOf([{ ...read, market }]);
    };
    // Polygon has no gateway; Ethereum has one
    expect(actionOf(onNetwork('evm--137'), 'supplied', 'ETH')).toMatchObject({
      disabled: true,
    });
    expect(actionOf(onNetwork('evm--137'), 'borrowed', 'cbBTC')).toMatchObject({
      disabled: true,
    });
    expect(actionOf(onNetwork('evm--1'), 'supplied', 'ETH')).toMatchObject({
      disabled: false,
    });
  });

  it('hangs the collateral switch under a supply the market says counts or not, and the mark where it never can', () => {
    const card = cardOf([entry()]);
    const collateral = rowsOf(card, 'supplied').map((row) => [
      row.symbol,
      lendingCollateralOf(row)?.state,
    ]);
    expect(collateral).toEqual([
      ['ETH', 'switch'],
      ['DAI', 'switch'],
      ['GHO', 'unavailable'],
    ]);
    // A loan's row has none, and a market that doesn't say (Kamino) none
    expect(lendingCollateralOf(rowsOf(card, 'borrowed')[0])).toBeUndefined();
    const kamino = entry();
    (kamino.reserves as IBorrowReserveItem).supplied.assets.forEach((asset) => {
      delete asset.usageAsCollateral;
    });
    expect(
      rowsOf(cardOf([kamino]), 'supplied').map((row) =>
        lendingCollateralOf(row),
      ),
    ).toEqual([undefined, undefined, undefined]);
  });

  it('hangs no switch under a read-only supply, which acts on nothing', () => {
    const [row] = rowsOf(cardOf([entry()]), 'supplied');
    expect(lendingCollateralOf({ ...row, isReadOnly: true })).toBeUndefined();
  });

  it("finds the card a Your loans card opens, by the market's key", () => {
    const { protocols } = viewOf([entry()]);
    expect(
      findLendingMarketCardKey(
        protocols,
        `aave:evm--1:${AAVE_CORE.marketAddress}`,
      ),
    ).toBe(protocols[0].key);
    expect(
      findLendingMarketCardKey(protocols, 'aave:evm--42161:0xother'),
    ).toBeUndefined();
  });
});

describe('lendingEModeLabelOf', () => {
  const status = (eModeId: number): IBorrowEModeStatus =>
    ({
      eModeId,
      originalLtv: '80',
      categories: [
        { eModeId: 1, label: 'ETH_correlated', ltv: '93', disabled: false },
        { eModeId: 2, label: 'Stablecoins', ltv: '90', disabled: false },
      ],
    }) as unknown as IBorrowEModeStatus;

  it('names the category on, or Off, as the market page does', () => {
    expect(lendingEModeLabelOf(status(0), 'Off')).toBe('Off');
    expect(lendingEModeLabelOf(status(1), 'Off')).toBe('ETH correlated');
    // A category the market no longer lists reads Off
    expect(lendingEModeLabelOf(status(9), 'Off')).toBe('Off');
  });

  it('has nothing where the market has no categories or nothing is read', () => {
    expect(
      lendingEModeLabelOf({ ...status(0), categories: [] }, 'Off'),
    ).toBeUndefined();
    expect(lendingEModeLabelOf(null, 'Off')).toBeUndefined();
    expect(lendingEModeLabelOf(undefined, 'Off')).toBeUndefined();
  });
});

it('retains one reward-only card after the final withdrawal with no new balance', () => {
  const source = {
    provider: AAVE_CORE.provider,
    networkId: AAVE_CORE.networkId,
    accountAddress: '0xabc',
    marketAddresses: [AAVE_CORE.marketAddress, '0xsecond'],
    rewards: {
      title: { text: 'Rewards' },
      description: { text: '$1.23' },
      button: {
        type: 'rewardsDetails' as const,
        text: { text: 'Claim' },
        disabled: false,
        data: {
          rewardsDetail: {
            claimable: [
              {
                items: [
                  {
                    id: 'merit',
                    title: { text: '1 ARB' },
                    token: borrowToken('ARB'),
                  },
                ],
              },
            ],
          },
        },
      },
    },
  };
  const entries = source.marketAddresses.map((marketAddress) => ({
    market: { ...AAVE_CORE, marketAddress },
    accountId: 'id',
    accountAddress: source.accountAddress,
    reserves: reserves({ supplied: [] }),
  }));
  const response = withLendingMarketPositions({
    response: EMPTY,
    entries,
    getRewards: () => source,
  });
  const view = buildEarnPortfolioView({ response, translate });
  expect(view.totalValue).toBe(0);
  expect(view.protocols[0].positions).toHaveLength(1);
  expect(lendingMarketOf(view.protocols[0].positions[0])).toMatchObject({
    market: AAVE_CORE,
    accountId: 'id',
  });
});
