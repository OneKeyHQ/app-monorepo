import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IEarnPortfolioPosition,
  IEarnPortfolioPositionsResponse,
} from '@onekeyhq/shared/types/earn/portfolioPositions';

import {
  buildEarnClaimableRewardGroups,
  buildEarnPendingRewardGroups,
  buildEarnPortfolioView,
  countEarnPositionsByNetwork,
  filterEarnProtocolsByNetworks,
  holdingKeyOf,
  sumEarnClaimableRewards,
  sumEarnDefiAssets,
} from './earnPositionModel';
import {
  ACCRUING_TOOLTIP,
  EARN_PORTFOLIO_POSITIONS_FIXTURE,
  LIDO_LATER_UNLOCK_AT,
  LIDO_UNLOCK_AT,
  LISTA_VAULT,
  NATIVE_UNLOCK_AT,
  NATIVE_USDT_VAULT,
  SETTLED_ON_REDEEM_TOOLTIP,
  SUSDE_VAULT,
  position as fixtureOf,
  token as tokenOf,
} from './earnPositionModel.fixtures';
import {
  canRedeemFromCard,
  holdingRowActionOf,
  isActivationPending,
} from './myPortfolio.utils';

import type { IEarnPositionView, IEarnProtocolView } from './earnPositionModel';

// Returns the key itself, so assertions read against ETranslations.

const translate = (id: ETranslations) => id as string;

const view = buildEarnPortfolioView({
  response: EARN_PORTFOLIO_POSITIONS_FIXTURE,
  translate,
});

function protocolRow(key: string): IEarnProtocolView {
  const row = view.protocols.find((protocol) => protocol.key === key);
  if (!row) {
    throw new OneKeyLocalError(`missing protocol row ${key}`);
  }
  return row;
}

function card(row: IEarnProtocolView, key: string): IEarnPositionView {
  const position = row.positions.find((item) => item.key === key);
  if (!position) {
    throw new OneKeyLocalError(`missing card ${key}`);
  }
  return position;
}

function fixturePosition(groupId: string): IEarnPortfolioPosition {
  const position = Object.values(EARN_PORTFOLIO_POSITIONS_FIXTURE.positions)
    .flat()
    .find((item) => item.groupId === groupId);
  if (!position) {
    throw new OneKeyLocalError(`fixture changed: ${groupId} missing`);
  }
  return position;
}

describe('earn position model: protocol rows', () => {
  it('has one row per protocol per network, like the wallet', () => {
    expect(view.protocols.map((protocol) => protocol.key).toSorted()).toEqual([
      'evm--1-ethena',
      'evm--1-everstake',
      'evm--1-lido',
      'evm--1-morpho',
      'evm--1-native',
      'evm--1-pendle',
      'evm--56-lista',
      'evm--8453-morpho',
      'evm--8453-pendle',
      'sol--101-stakefish',
    ]);
  });

  it('sorts rows by principal value and adds each row up from its cards, rewards excluded', () => {
    const values = view.protocols.map((protocol) => protocol.value.value);
    expect(values).toEqual(values.toSorted((a, b) => b - a));
    view.protocols.forEach((protocol) => {
      const cardSum = protocol.positions.reduce(
        (sum, position) => sum + position.value.value,
        0,
      );
      expect(protocol.value.value).toBeCloseTo(cardSum, 9);
    });
    // Everstake: 0.1 ETH staked + 0.05 ETH principal to collect (0.001 ETH reward excluded)
    expect(protocolRow('evm--1-everstake').value.value).toBeCloseTo(
      0.1 * 3150 + 0.05 * 3150,
      9,
    );
  });

  it('values a reward-only card at $0.00 available principal instead of unavailable', () => {
    const baseEverstake = fixturePosition('everstake:evm--1:eth');
    const rewardOnly: IEarnPortfolioPosition = {
      ...baseEverstake,
      assets: [],
      debts: [],
    };
    const built = buildEarnPortfolioView({
      response: {
        positions: { 'evm--1': [rewardOnly] },
        protocolSummaries: [],
        errors: [],
      },
      translate,
    });
    expect(built.protocols).toHaveLength(1);
    expect(built.protocols[0].value).toEqual({
      value: 0,
      hasAvailableValue: true,
      hasUnavailableValue: false,
    });
    expect(built.protocols[0].positions[0].value).toEqual({
      value: 0,
      hasAvailableValue: true,
      hasUnavailableValue: false,
    });
  });

  it('matches the header DeFi Assets figure to the protocol row principal sum, debts subtracted and rewards left out', () => {
    const rowSum = view.protocols.reduce(
      (sum, protocol) => sum + protocol.value.value,
      0,
    );
    const rewardSum = view.protocols
      .flatMap((protocol) => protocol.positions)
      .flatMap((position) => position.sections)
      .filter((section) => section.kind === 'rewards')
      .flatMap((section) => section.assets)
      .reduce((sum, asset) => sum + asset.value, 0);
    expect(rewardSum).toBeGreaterThan(0);
    expect(view.totalValue).toBeCloseTo(rowSum, 9);
    expect(sumEarnDefiAssets(view.protocols)).toBe(view.totalValue);
    // the loan: supplied minus borrowed, its MORPHO and KAT left out
    expect(
      sumEarnDefiAssets([
        {
          ...protocolRow('evm--1-morpho'),
          positions: [
            card(
              protocolRow('evm--1-morpho'),
              'morpho:evm--1:market:weth-usdc',
            ),
          ],
        },
      ]),
    ).toBeCloseTo(0.02 * 3150 - 20.01, 9);
  });

  it('filters by network exactly and counts cards per network', () => {
    const baseRows = filterEarnProtocolsByNetworks(view.protocols, [
      'evm--8453',
    ]);
    expect(baseRows.map((protocol) => protocol.key).toSorted()).toEqual([
      'evm--8453-morpho',
      'evm--8453-pendle',
    ]);
    expect(filterEarnProtocolsByNetworks(view.protocols, [])).toBe(
      view.protocols,
    );
    // one card per holding: Lido's four server positions are one card
    expect(countEarnPositionsByNetwork(view.protocols)).toEqual({
      'evm--1': 9,
      'evm--56': 1,
      'evm--8453': 2,
      'sol--101': 1,
    });
  });
});

describe('earn position model: one card per holding', () => {
  it('keys a holding on where it is filed and what it manages, so its states share a card', () => {
    const staked = fixturePosition('lido:evm--1:steth');
    const claimable = fixturePosition('lido:evm--1:steth:claimable');
    const locked = fixturePosition('lido:evm--1:steth:unstaking:0');
    expect(holdingKeyOf(staked)).toBe('lido|evm--1|lido|ETH|');
    expect(holdingKeyOf(claimable)).toBe(holdingKeyOf(staked));
    expect(holdingKeyOf(locked)).toBe(holdingKeyOf(staked));
    // Bitway's U and USDT share a contract and stay apart by symbol; the
    // USDe cooling down at Ethena is filed under Ethena, managed through Pendle
    const cooldown = fixturePosition(`ethena:evm--1:${SUSDE_VAULT}:cooldown`);
    expect(holdingKeyOf(cooldown)).toBe(
      `ethena|evm--1|pendle|USDe|${SUSDE_VAULT}`,
    );
  });

  it('folds the staked principal, each withdrawal in progress and the principal to redeem into one Lido card', () => {
    const lido = protocolRow('evm--1-lido');
    expect(lido.positions.map((position) => position.key)).toEqual([
      'lido:evm--1:steth',
    ]);
    const [deposit] = lido.positions;
    // no type badge on the card (PORT-10)
    expect(deposit).not.toHaveProperty('badgeLabel');
    expect(deposit.name).toBe('Lido staked ETH');
    expect(
      deposit.sections.map((section) => [
        section.kind,
        section.title,
        section.assets.map((asset) => asset.amount),
      ]),
    ).toEqual([
      ['deposited', ETranslations.earn_deposited, ['4']],
      // soonest unlock first
      [
        'pendingWithdrawal',
        ETranslations.earn_withdrawal_requested,
        ['0.25', '0.3'],
      ],
      [
        'claimable',
        ETranslations.defi_position_status_withdrawal_ready__title,
        ['0.5'],
      ],
    ]);
    const pending = deposit.sections.find(
      (section) => section.kind === 'pendingWithdrawal',
    );
    expect(pending?.assets.map((asset) => asset.unlockAt)).toEqual([
      LIDO_UNLOCK_AT,
      LIDO_LATER_UNLOCK_AT,
    ]);
    expect(deposit.value.value).toBeCloseTo((4 + 0.5 + 0.25 + 0.3) * 3150, 6);
    // the way into the detail page, where the principal is redeemed
    expect(deposit.action).toEqual({
      kind: 'manage',
      target: { networkId: 'evm--1', provider: 'lido', symbol: 'ETH' },
    });
    expect(deposit.principalClaims.map((source) => source.groupId)).toEqual([
      'lido:evm--1:steth:claimable',
    ]);
    expect(deposit.claimableRewards).toEqual([]);
    expect(deposit.sources).toHaveLength(4);
    expect(deposit.source.groupId).toBe('lido:evm--1:steth');
    expect([
      deposit.hasDeposit,
      deposit.hasRewards,
      deposit.hasPendingWithdrawal,
      deposit.hasClaimable,
    ]).toEqual([true, false, true, true]);
  });

  it('dates the pending withdrawal row on a staked holding', () => {
    const native = card(
      protocolRow('evm--1-native'),
      `native:evm--1:${NATIVE_USDT_VAULT}`,
    );
    expect(native.sections.map((section) => section.kind)).toEqual([
      'deposited',
      'rewards',
      'pendingWithdrawal',
    ]);
    const [row] =
      native.sections.find((section) => section.kind === 'pendingWithdrawal')
        ?.assets ?? [];
    expect(row.unlockAt).toBe(NATIVE_UNLOCK_AT);
    // the row carries no Cancel: the detail page runs it
    expect(row).not.toHaveProperty('cancelSource');
    // still a staked holding: its Deposited section leads
    expect(native.hasDeposit).toBe(true);
  });

  it('shows a holding that is nothing but withdrawals in progress by its section alone', () => {
    const locked = fixturePosition('lido:evm--1:steth:unstaking:0');
    const response: IEarnPortfolioPositionsResponse = {
      positions: { 'evm--1': [locked] },
      protocolSummaries: [],
      errors: [],
    };
    const [lido] = buildEarnPortfolioView({ response, translate }).protocols;
    expect(lido.positions).toHaveLength(1);
    // no Locked badge (PORT-10): the Withdrawal requested section says it
    expect(lido.positions[0]).not.toHaveProperty('badgeLabel');
    expect(lido.positions[0].sections.map((section) => section.kind)).toEqual([
      'pendingWithdrawal',
    ]);
    expect(lido.positions[0].hasDeposit).toBe(false);
    expect(lido.positions[0].principalClaims).toEqual([]);
  });

  it('files the USDe cooled down at Ethena under Ethena, redeemable through Pendle', () => {
    const ethena = protocolRow('evm--1-ethena');
    expect(ethena.positions.map((position) => position.key)).toEqual([
      'ethena:evm--1:USDe',
      `ethena:evm--1:${SUSDE_VAULT}:cooldown`,
    ]);
    const cooldown = card(ethena, `ethena:evm--1:${SUSDE_VAULT}:cooldown`);
    expect(cooldown.sections.map((section) => section.kind)).toEqual([
      'claimable',
    ]);
    expect(cooldown.hasDeposit).toBe(false);
    expect(cooldown.principalClaims.map((source) => source.groupId)).toEqual([
      `ethena:evm--1:${SUSDE_VAULT}:cooldown`,
    ]);
    expect(cooldown.source.earn.manage.provider).toBe('pendle');
    expect(cooldown.value.value).toBeCloseTo(0.045_88 * 0.9993, 9);
  });

  it('keeps Manage on the Ethena card, as the detail page has it', () => {
    const ethena = card(protocolRow('evm--1-ethena'), 'ethena:evm--1:USDe');
    expect(ethena.action).toEqual({
      kind: 'manage',
      target: { networkId: 'evm--1', provider: 'ethena', symbol: 'USDe' },
    });
  });

  it('gives each Pendle market its own card, named after its maturity', () => {
    const pendle = protocolRow('evm--1-pendle');
    expect(pendle.positions.map((position) => position.name)).toEqual([
      'PT-USDG-28MAY2026',
      'PT-USD3-17DEC2026',
    ]);
  });

  it('shows a loan as Supplied / Borrowed / Rewards with its health factor, debt subtracted', () => {
    const loan = card(
      protocolRow('evm--1-morpho'),
      'morpho:evm--1:market:weth-usdc',
    );
    expect(loan).not.toHaveProperty('badgeLabel');
    expect(loan.sections.map((section) => section.title)).toEqual([
      ETranslations.wallet_defi_asset_type_supplied,
      ETranslations.wallet_defi_asset_type_borrowed,
      ETranslations.wallet_defi_position_module_rewards,
    ]);
    expect(loan.meta).toEqual({ kind: 'healthFactor', healthFactor: 1.62 });
    // 0.02 WETH * 3150 - 20.01 USDC (MORPHO and KAT rewards excluded from principal)
    expect(loan.value.value).toBeCloseTo(42.99, 9);
  });

  it('keeps the rewards and the principal to redeem on the one Everstake card', () => {
    const everstake = protocolRow('evm--1-everstake');
    expect(everstake.positions.map((position) => position.key)).toEqual([
      'everstake:evm--1:eth',
    ]);
    const [eth] = everstake.positions;
    expect(eth.sections.map((section) => section.kind)).toEqual([
      'deposited',
      'rewards',
      'claimable',
    ]);
    expect(eth.action?.kind).toBe('manage');
    expect(eth.principalClaims.map((source) => source.groupId)).toEqual([
      'everstake:evm--1:eth:claimable',
    ]);
    expect(
      eth.claimableRewards.map((reward) => [
        reward.symbol,
        reward.claim.claimSource,
      ]),
    ).toEqual([['ETH', 'investment']]);
  });

  it('hands the card the rewards whose claim the server sent enabled', () => {
    // two campaign tokens on one market: the sheet
    const loan = card(
      protocolRow('evm--1-morpho'),
      'morpho:evm--1:market:weth-usdc',
    );
    expect(loan.claimableRewards.map((reward) => reward.symbol)).toEqual([
      'MORPHO',
      'KAT',
    ]);
    // a claim the server sent disabled (under the floor) is no Claim on the card
    const stakefish = card(
      protocolRow('sol--101-stakefish'),
      'stakefish:sol--101:SOL',
    );
    expect(stakefish.source.rewards[0].claim?.button).toMatchObject({
      disabled: true,
    });
    expect(stakefish.claimableRewards).toEqual([]);
    expect(stakefish.principalClaims).toHaveLength(1);
    // no rewards, no claim
    expect(
      card(protocolRow('evm--1-pendle'), 'pendle:evm--1:0xusdg')
        .claimableRewards,
    ).toEqual([]);
  });

  it('shows a reward the user cannot claim yet on the card, marked pending with its explanation, and never on its Claim', () => {
    const native = card(
      protocolRow('evm--1-native'),
      `native:evm--1:${NATIVE_USDT_VAULT}`,
    );
    const rewards = native.sections.find(
      (section) => section.kind === 'rewards',
    );
    expect(
      rewards?.assets.map((asset) => [
        asset.symbol,
        asset.amount,
        asset.status,
        asset.tooltip?.type,
      ]),
    ).toEqual([['USDT', '0.0026', 'pending', 'text']]);
    expect(native.hasRewards).toBe(true);
    expect(native.claimableRewards).toEqual([]);
    // the card's principal value excludes rewards while keeping withdrawals in progress
    expect(native.value.value).toBeCloseTo((2 + 0.112) * 0.9992, 9);
    const base = card(
      protocolRow('evm--8453-morpho'),
      'morpho:evm--8453:0xbase',
    );
    expect(base.sections.map((section) => section.kind)).toEqual([
      'deposited',
      'rewards',
    ]);
    expect(base.claimableRewards).toEqual([]);
  });

  it('hands the card the effective deposit the server sends, and nothing without one', () => {
    const usd3 = fixturePosition('pendle:evm--1:0xusd3');
    const effectiveDeposit = {
      amount: '20.2148',
      symbol: 'USDC',
      fiatValue: '20.21',
      label: { text: 'Effective deposits' },
      tooltip: {
        type: 'text' as const,
        data: {
          title: { text: 'Effective deposits' },
          description: { text: 'Only these earn the platform bonus.' },
        },
      },
    };
    const response: IEarnPortfolioPositionsResponse = {
      positions: {
        'evm--1': [{ ...usd3, earn: { ...usd3.earn, effectiveDeposit } }],
      },
      protocolSummaries: [],
      errors: [],
    };
    const [protocol] = buildEarnPortfolioView({
      response,
      translate,
    }).protocols;
    expect(protocol.positions[0].effectiveDeposit).toEqual(effectiveDeposit);
    expect(
      card(protocolRow('evm--1-pendle'), 'pendle:evm--1:0xusd3')
        .effectiveDeposit,
    ).toBeUndefined();
  });

  it('carries the server PnL on the card it belongs to', () => {
    const usd3 = card(protocolRow('evm--1-pendle'), 'pendle:evm--1:0xusd3');
    expect(usd3.source.earn.pnl).toEqual({
      amount: '0.0205',
      symbol: 'USD3',
      fiatValue: '0.02',
      percent: '1.84',
    });
    expect(
      card(protocolRow('evm--1-pendle'), 'pendle:evm--1:0xusdg').source.earn
        .pnl,
    ).toBeUndefined();
  });
});

it('keeps an unavailable vault visible in Assets and Rewards without actionable rows', () => {
  const response = EARN_PORTFOLIO_POSITIONS_FIXTURE;
  const old = response.positions['evm--1'].find(
    (position) =>
      position.groupId ===
      'morpho:evm--1:0xa71d08a159258553a5ac190d60fa919425ff02ea',
  );
  if (!old) throw new OneKeyLocalError('missing Morpho vault fixture');
  const { protocols } = buildEarnPortfolioView({
    response,
    translate,
    readOnlyPositions: new Set([old]),
  });
  const rewards = buildEarnClaimableRewardGroups(protocols).find(
    (group) => group.key === 'evm--1-morpho',
  )?.rows;
  const stale = rewards?.find((row) => row.position.key === old.groupId);
  if (!stale) throw new OneKeyLocalError('missing retained reward row');
  expect(stale.asset.symbol).toBe('MORPHO');
  expect(stale.position.isReadOnly).toBe(true);
  expect(stale.position.action).toBeUndefined();
  expect(canRedeemFromCard(stale.position)).toBe(false);
  for (const section of stale.position.sections) {
    for (const asset of section.assets) {
      expect(
        holdingRowActionOf({ kind: section.kind, asset, redeemable: true }),
      ).toBeUndefined();
    }
  }
  const healthy = rewards?.find((row) => row.position.key !== old.groupId);
  expect(healthy?.position.isReadOnly).toBe(false);
  expect(healthy?.position.action).toBeDefined();
});

describe('earn position model: rewards claimable stage', () => {
  const claimable = buildEarnClaimableRewardGroups(view.protocols);

  it('lists one row per priced reward under its protocol, valued at the rewards alone', () => {
    const morpho = claimable.find((group) => group.key === 'evm--1-morpho');
    expect(
      morpho?.rows.map((row) => [row.position.key, row.asset.symbol]),
    ).toEqual([
      ['morpho:evm--1:0xa71d08a159258553a5ac190d60fa919425ff02ea', 'MORPHO'],
      ['morpho:evm--1:market:weth-usdc', 'MORPHO'],
      ['morpho:evm--1:market:weth-usdc', 'KAT'],
    ]);
    // 0.0213 MORPHO + 1.2 MORPHO at $1.2, 3 KAT at $0.05
    expect(morpho?.value.value).toBeCloseTo(
      1.2 * 1.2 + 0.0213 * 1.2 + 3 * 0.05,
      9,
    );
    // each row keeps the claim the server attached, so it claims in place
    expect(morpho?.rows.map((row) => row.asset.claim?.claimSource)).toEqual([
      'airdrop',
      'airdrop',
      'airdrop',
    ]);
    // principal to collect is a DeFi Assets card, never a reward; a reward
    // under its claim floor still lists, with the claim disabled
    expect(claimable.map((group) => group.key).toSorted()).toEqual([
      'evm--1-everstake',
      'evm--1-morpho',
      'evm--56-lista',
      'sol--101-stakefish',
    ]);
    expect(sumEarnClaimableRewards(view.protocols)).toBeCloseTo(
      1.2 * 1.2 + 0.0213 * 1.2 + 3 * 0.05 + 0.001 * 3150 + 0.0001 * 110,
      9,
    );
  });

  it('lists the rewards the server marked pending on the Pending stage, with their explanation, and keeps them off Claimable', () => {
    const pending = buildEarnPendingRewardGroups(view.protocols);
    expect(
      pending.map((group) => [
        group.key,
        group.rows.map((row) => [
          row.position.key,
          row.asset.symbol,
          row.asset.amount,
          row.asset.tooltip,
        ]),
      ]),
    ).toEqual([
      [
        'evm--1-native',
        [
          [
            `native:evm--1:${NATIVE_USDT_VAULT}`,
            'USDT',
            '0.0026',
            SETTLED_ON_REDEEM_TOOLTIP,
          ],
        ],
      ],
      [
        'evm--8453-morpho',
        [['morpho:evm--8453:0xbase', 'KAT', '0.05938', ACCRUING_TOOLTIP]],
      ],
    ]);
    // nothing to press on a pending row
    expect(
      pending.flatMap((group) => group.rows).every((row) => !row.asset.claim),
    ).toBe(true);
    expect(pending[0].value.value).toBeCloseTo(0.0026 * 0.9992, 9);
    expect(pending[1].value.value).toBeCloseTo(0.059_38 * 0.0046, 9);
    // Pending rewards stay out of the claimable list.
    expect(claimable.map((group) => group.key)).not.toContain('evm--1-native');
    expect(claimable.map((group) => group.key)).not.toContain(
      'evm--8453-morpho',
    );
  });

  it("offers Lista's Check on the card's row and on the list, its button the only way to the amount", () => {
    const key = `lista:evm--56:USDT:${LISTA_VAULT}`;
    const lista = card(protocolRow('evm--56-lista'), key);
    // the card's rows act like the detail page's: the zero row carries the Check
    expect(lista.sections.map((section) => section.kind)).toEqual([
      'deposited',
      'rewards',
    ]);
    const rewards = lista.sections.find(
      (section) => section.kind === 'rewards',
    );
    expect(
      rewards?.assets.map((asset) => [asset.amount, asset.claim?.button.type]),
    ).toEqual([['0', 'listaCheck']]);
    // it is never one of the rewards a claim collects
    expect(lista.claimableRewards).toEqual([]);
    expect(lista.action?.kind).toBe('manage');
    // the list offers the Check on the row, at zero, adding nothing to the header
    const group = claimable.find((item) => item.key === 'evm--56-lista');
    expect(
      group?.rows.map((row) => [
        row.position.key,
        row.asset.amount,
        row.asset.claim?.button.type,
      ]),
    ).toEqual([[key, '0', 'listaCheck']]);
    expect(group?.value.value).toBe(0);
  });

  it('leaves a reward without an amount yet off the list', () => {
    const morpho = fixturePosition('morpho:evm--1:market:weth-usdc');
    // another holding of the same market shape, its rewards not amounted yet
    const zeroAmount: IEarnPortfolioPosition = {
      ...morpho,
      groupId: 'morpho:evm--1:zeroAmount',
      earn: {
        ...morpho.earn,
        vault: 'market:zero',
        manage: { ...morpho.earn.manage, vault: 'market:zero' },
      },
      rewards: morpho.rewards.map((reward) => ({
        ...reward,
        amount: '0',
        value: 0,
      })),
    };
    const response: IEarnPortfolioPositionsResponse = {
      positions: { 'evm--1': [morpho, zeroAmount] },
      protocolSummaries: [],
      errors: [],
    };
    const { protocols } = buildEarnPortfolioView({ response, translate });
    expect(protocols[0].positions).toHaveLength(2);
    const [group] = buildEarnClaimableRewardGroups(protocols);
    expect(group.rows.map((row) => row.position.key)).toEqual([
      morpho.groupId,
      morpho.groupId,
    ]);
  });

  it('keeps the priced principal subtotal distinct from an unpriced staking position', () => {
    const priced = fixturePosition('everstake:evm--1:eth');
    const unpriced: IEarnPortfolioPosition = {
      ...priced,
      groupId: 'unpriced',
      assets: priced.assets.map((asset) => ({
        ...asset,
        amount: '1',
        value: 0,
        price: 0,
      })),
    };
    const withValues = (positions: IEarnPortfolioPosition[]) =>
      buildEarnPortfolioView({
        response: {
          positions: { 'evm--1': positions },
          protocolSummaries: [],
          errors: [],
        },
        translate,
      }).principalValue;
    const known = withValues([priced]);
    expect(known.hasAvailableValue).toBe(true);
    expect(known.value).toBeGreaterThan(0);
    expect(withValues([priced, unpriced])).toEqual({
      ...known,
      hasUnavailableValue: true,
    });
    expect(withValues([unpriced])).toEqual({
      value: 0,
      hasAvailableValue: false,
      hasUnavailableValue: true,
    });
  });

  it('keeps a failed source visible while omitting its cached principal and rewards from the header', () => {
    const position = fixturePosition('everstake:evm--1:eth');
    const response: IEarnPortfolioPositionsResponse = {
      positions: { 'evm--1': [position] },
      protocolSummaries: [],
      errors: [],
    };
    const fresh = buildEarnPortfolioView({ response, translate });
    const stale = buildEarnPortfolioView({
      response,
      translate,
      readOnlyPositions: new Set([position]),
    });
    expect(fresh.principalValue.value).toBeGreaterThan(0);
    expect(stale.principalValue.hasAvailableValue).toBe(false);
    expect(stale.protocols[0].positions[0].value.value).toBeGreaterThan(0);
    expect(sumEarnClaimableRewards(stale.protocols)).toBe(0);
  });

  it('leaves a reward the server has not priced on the DeFi Assets card, not in the list', () => {
    const everstake = fixturePosition('everstake:evm--1:eth');
    const unpriced: IEarnPortfolioPosition = {
      ...everstake,
      groupId: 'everstake:evm--1:unpriced',
      earn: {
        ...everstake.earn,
        vault: '0xunpriced',
        manage: { ...everstake.earn.manage, vault: '0xunpriced' },
      },
      rewards: everstake.rewards.map((reward) => ({
        ...reward,
        price: 0,
        value: 0,
      })),
    };
    const response: IEarnPortfolioPositionsResponse = {
      positions: { 'evm--1': [everstake, unpriced] },
      protocolSummaries: [],
      errors: [],
    };
    const { protocols } = buildEarnPortfolioView({ response, translate });
    expect(protocols[0].positions).toHaveLength(2);
    const [group] = buildEarnClaimableRewardGroups(protocols);
    expect(group.rows.map((row) => row.position.key)).toEqual([
      everstake.groupId,
    ]);
  });

  it("shows the ledger's rewards on the card and its Claim, and leaves them to the ledger lists and header", () => {
    const native = fixturePosition(`native:evm--1:${NATIVE_USDT_VAULT}`);
    const ledgerClaim = {
      button: {
        type: 'claimAirdrop',
        disabled: false,
        text: { text: 'Claim' },
        data: { balance: '4' },
      },
      claimSource: 'airdrop' as const,
      row: { title: { text: '4 USDT' }, claimType: 'airdrop' as const },
    };
    const withLedger: IEarnPortfolioPosition = {
      ...native,
      rewards: [
        ...native.rewards,
        {
          ...native.rewards[0],
          amount: '4',
          value: 4,
          price: 1,
          status: undefined,
          tooltip: undefined,
          source: 'ledger',
          claim: ledgerClaim,
        } as IEarnPortfolioPosition['rewards'][number],
        {
          ...native.rewards[0],
          amount: '2',
          value: 2,
          price: 1,
          source: 'ledger',
          status: 'pending',
          tooltip: undefined,
        },
      ],
    };
    const response: IEarnPortfolioPositionsResponse = {
      positions: { 'evm--1': [withLedger] },
      protocolSummaries: [],
      errors: [],
    };
    const { protocols } = buildEarnPortfolioView({ response, translate });
    const [holding] = protocols[0].positions;
    const rewards = holding.sections.find(
      (section) => section.kind === 'rewards',
    );
    expect(rewards?.assets.map((asset) => asset.amount)).toEqual([
      '0.0026',
      '4',
      '2',
    ]);
    expect(holding.claimableRewards.map((reward) => reward.amount)).toEqual([
      '4',
    ]);
    // the ledger endpoint lists these rows and adds them to the header
    expect(buildEarnClaimableRewardGroups(protocols)).toEqual([]);
    expect(
      buildEarnPendingRewardGroups(protocols).flatMap((group) =>
        group.rows.map((row) => row.asset.amount),
      ),
    ).toEqual(['0.0026']);
    expect(sumEarnClaimableRewards(protocols)).toBe(0);
  });
});

// OK-61790, Unitas: a claim on the USDT vault pays USDu, which the server
// converts back. The cooldown that ended and USDu awaiting a new conversion
// are two claimable positions (a Claim each, the second with its note); USDu
// being converted is a withdrawal in progress the totals leave out.
describe('earn position model: rows with a note and rows outside the totals', () => {
  const VAULT = '0xe9e8573bb351da16c6ee7ddac0cbc70b7f9784ae';
  const bnb = { networkId: 'evm--56', chain: 'evm' };
  const unitas = (
    groupId: string,
    asset: IEarnPortfolioPosition['assets'][number],
    earn: Partial<IEarnPortfolioPosition['earn']> = {},
  ) =>
    fixtureOf({
      ...bnb,
      protocol: 'unitas',
      protocolName: 'Unitas',
      category: 'yield',
      groupId,
      name: 'Unitas USDu Vault',
      assets: [asset],
      earn: {
        manage: {
          networkId: bnb.networkId,
          provider: 'unitas',
          symbol: 'USDT',
          vault: VAULT,
        },
        symbol: 'USDT',
        vault: VAULT,
        ...earn,
      },
    });
  const unfinished = { text: 'Conversion to USDT didn’t finish. Claim again.' };
  const awaiting = { text: 'Awaiting conversion to USDT' };
  const claim = {
    type: 'claimOrder',
  } as IEarnPortfolioPosition['earn']['claim'];
  const positions = [
    unitas(
      'unitas:evm--56:USDT',
      tokenOf({ symbol: 'USDT', amount: '3000', price: 1 }),
    ),
    unitas(
      'unitas:evm--56:USDT:claimable',
      tokenOf({
        symbol: 'USDu',
        amount: '1000',
        price: 1,
        category: 'claimable',
      }),
      { action: 'claim', claim, claimSource: 'investment' },
    ),
    unitas(
      'unitas:evm--56:USDT:claimable:1',
      {
        ...tokenOf({
          symbol: 'USDu',
          amount: '500',
          price: 1,
          category: 'claimable',
        }),
        note: unfinished,
      },
      { action: 'claim', claim, claimSource: 'investment' },
    ),
    unitas(
      'unitas:evm--56:USDT:unstaking:0',
      {
        ...tokenOf({
          symbol: 'USDu',
          amount: '1000',
          price: 1,
          category: 'unstaking',
        }),
        note: awaiting,
        excludedFromTotals: true,
      },
      { unstaking: {} },
    ),
  ];
  const response: IEarnPortfolioPositionsResponse = {
    positions: { [bnb.networkId]: positions },
    // as the server sends it: the amount being converted is in no total
    protocolSummaries: [
      {
        protocol: 'unitas',
        protocolName: 'Unitas',
        totalValue: 4500,
        totalDebt: 0,
        totalReward: 0,
        netWorth: 4500,
        networkIds: [bnb.networkId],
        positionCount: 4,
        positionIndices: [],
        protocolLogo: '',
        protocolUrl: '',
      },
    ],
    errors: [],
  };
  const built = buildEarnPortfolioView({ response, translate });
  const [protocol] = built.protocols;
  const [holding] = protocol.positions;
  const section = (kind: string) => {
    const found = holding.sections.find((item) => item.kind === kind);
    if (!found) {
      throw new OneKeyLocalError(`missing section ${kind}`);
    }
    return found;
  };

  it('folds the four server positions into one card', () => {
    expect(built.protocols).toHaveLength(1);
    expect(protocol.positions).toHaveLength(1);
    expect(holding.sections.map((item) => item.kind)).toEqual([
      'deposited',
      'pendingWithdrawal',
      'claimable',
    ]);
  });

  it('gives each claimable row its own Claim and hangs the note under the one that has it', () => {
    const rows = section('claimable').assets;
    expect(rows.map((row) => [row.amount, row.symbol])).toEqual([
      ['1000', 'USDu'],
      ['500', 'USDu'],
    ]);
    // a server position each, so both rows lead and both carry the button
    expect(rows.map((row) => row.isOriginLead)).toEqual([true, true]);
    expect(rows.map((row) => row.note)).toEqual([undefined, unfinished]);
    expect(holding.principalClaims).toHaveLength(2);
  });

  it('shows the amount being converted as a withdrawal in progress with its own value', () => {
    const [row] = section('pendingWithdrawal').assets;
    expect(row).toMatchObject({
      symbol: 'USDu',
      amount: '1000',
      value: 1000,
      note: awaiting,
      excludedFromTotals: true,
    });
    // nothing to wait a date for, and nothing to press
    expect(row.unlockAt).toBeUndefined();
  });

  it('leaves that amount out of the card, the protocol row and the header', () => {
    // 3,000 deposited + 1,000 + 500 to claim; the 1,000 being converted is shown only
    expect(holding.value.value).toBe(4500);
    expect(protocol.value.value).toBe(4500);
    expect(built.totalValue).toBe(4500);
    expect(sumEarnDefiAssets(built.protocols)).toBe(4500);
  });

  it('counts every row again once nothing is marked as left out', () => {
    const counted = buildEarnPortfolioView({
      response: {
        ...response,
        positions: {
          [bnb.networkId]: positions.map((item) => ({
            ...item,
            assets: item.assets.map(
              ({ excludedFromTotals: _excluded, ...asset }) => asset,
            ),
          })),
        },
        protocolSummaries: [
          {
            ...response.protocolSummaries[0],
            totalValue: 5500,
            netWorth: 5500,
          },
        ],
      },
      translate,
    });
    expect(counted.totalValue).toBe(5500);
    expect(counted.protocols[0].positions[0].value.value).toBe(5500);
  });
});

describe('earn position model: a stake still activating (STAKE-01)', () => {
  const solana = { networkId: 'sol--101', chain: 'sol' };
  const SOL_PRICE = 135.3;
  const ACTIVATES_AT = Date.parse('2026-12-02T00:00:00Z');
  const everstakeSol = (
    amount: string,
    earn: Partial<IEarnPortfolioPosition['earn']> = {},
  ) =>
    fixtureOf({
      ...solana,
      protocol: 'everstake',
      protocolName: 'Everstake',
      category: 'staked',
      groupId: 'everstake:sol--101:SOL',
      name: 'Everstake SOL',
      assets: [tokenOf({ symbol: 'SOL', amount, price: SOL_PRICE })],
      earn: { redeem: { disabled: false, byOrder: true }, ...earn },
    });
  const build = (positions: IEarnPortfolioPosition[]) => {
    const built = buildEarnPortfolioView({
      response: {
        positions: { [solana.networkId]: positions },
        protocolSummaries: [],
        errors: [],
      },
      translate,
    });
    const [protocol] = built.protocols;
    return { built, protocol, holding: protocol.positions[0] };
  };
  const rowsOf = (holding: IEarnPositionView) =>
    holding.sections.map((section) => [
      section.kind,
      section.title,
      section.assets.map((asset) => asset.amount),
    ]);
  const sectionOf = (holding: IEarnPositionView, kind: string) => {
    const found = holding.sections.find((section) => section.kind === kind);
    if (!found) {
      throw new OneKeyLocalError(`missing section ${kind}`);
    }
    return found;
  };

  it('keeps a stake that is all still activating out of Deposited, in its own section with its start day (D392)', () => {
    const { built, protocol, holding } = build([
      everstakeSol('1', {
        pendingActivation: {
          amount: '1',
          fiatValue: '135.3',
          activatesAt: ACTIVATES_AT,
        },
      }),
    ]);
    expect(rowsOf(holding)).toEqual([
      ['pendingActivation', ETranslations.earn_pending_activation, ['1']],
    ]);
    const [row] = sectionOf(holding, 'pendingActivation').assets;
    expect(row.activatesAt).toBe(ACTIVATES_AT);
    expect(row.value).toBeCloseTo(135.3, 9);
    // the card, its protocol row and the header still count the stake
    expect(holding.value.value).toBeCloseTo(135.3, 9);
    expect(protocol.value.value).toBeCloseTo(holding.value.value, 9);
    expect(built.totalValue).toBeCloseTo(135.3, 9);
    // principal in the protocol: the PnL line, but no Withdraw on the card or
    // on the row
    expect(holding.hasDeposit).toBe(true);
    expect(isActivationPending(holding)).toBe(true);
    expect(canRedeemFromCard(holding)).toBe(false);
    expect(
      holdingRowActionOf({
        kind: 'pendingActivation',
        asset: row,
        redeemable: true,
      }),
    ).toBeUndefined();
  });

  it('cuts a deposit that is partly activating into what earns and what does not, adding up to it (D394)', () => {
    const { built, protocol, holding } = build([
      everstakeSol('2.0012', {
        pendingActivation: { amount: '1', fiatValue: '135.3' },
      }),
    ]);
    expect(rowsOf(holding)).toEqual([
      ['deposited', ETranslations.earn_deposited, ['1.0012']],
      ['pendingActivation', ETranslations.earn_pending_activation, ['1']],
    ]);
    const [active] = sectionOf(holding, 'deposited').assets;
    const [pending] = sectionOf(holding, 'pendingActivation').assets;
    expect(active.value).toBeCloseTo(1.0012 * SOL_PRICE, 9);
    expect(pending.value).toBeCloseTo(135.3, 9);
    expect(holding.value.value).toBeCloseTo(2.0012 * SOL_PRICE, 9);
    expect(protocol.value.value).toBeCloseTo(holding.value.value, 9);
    expect(built.totalValue).toBeCloseTo(holding.value.value, 9);
    // no day from the server: the slot stays empty
    expect(pending.activatesAt).toBeUndefined();
    // the part that earns can leave
    expect(isActivationPending(holding)).toBe(false);
    expect(canRedeemFromCard(holding)).toBe(true);
    expect(
      holdingRowActionOf({
        kind: 'deposited',
        asset: active,
        redeemable: true,
      }),
    ).toEqual({ kind: 'redeem' });
  });

  it("takes the server's own count of what earns where it sends one (B2), the rows still adding up", () => {
    const { holding } = build([
      everstakeSol('2.5', {
        pendingActivation: {
          amount: '1',
          fiatValue: '135.3',
          activeAmount: '1.4',
          activeFiatValue: '189.42',
        },
      }),
    ]);
    const [active] = sectionOf(holding, 'deposited').assets;
    const [pending] = sectionOf(holding, 'pendingActivation').assets;
    expect([active.amount, pending.amount]).toEqual(['1.4', '1']);
    expect(active.value).toBeCloseTo(189.42, 9);
    expect(active.value + pending.value).toBeCloseTo(2.5 * SOL_PRICE, 9);
  });

  it("reads the stake off the investment's Pending activation rows when the position does not carry it", () => {
    const datedRow = {
      kind: 'pendingActivation' as const,
      amount: '1',
      fiatValue: '135.3',
      title: { text: 'Pending activation' },
      description: { text: '1 SOL' },
      activatesAt: ACTIVATES_AT,
    };
    const { holding } = build([
      everstakeSol('1.5', {
        investment: {
          totalFiatValue: '202.95',
          earnings24hFiatValue: '0',
          assetsStatus: [
            {
              kind: 'active',
              amount: '0.5',
              fiatValue: '67.65',
              title: { text: 'Active' },
              description: { text: '0.5 SOL' },
            },
            datedRow,
          ],
        },
      }),
    ]);
    expect(rowsOf(holding)).toEqual([
      ['deposited', ETranslations.earn_deposited, ['0.5']],
      ['pendingActivation', ETranslations.earn_pending_activation, ['1']],
    ]);
    expect(sectionOf(holding, 'pendingActivation').assets[0]).toMatchObject({
      amount: '1',
      activatesAt: ACTIVATES_AT,
    });
  });

  it('counts an activating holding with a withdrawal in progress as principal', () => {
    const { holding } = build([
      everstakeSol('1', {
        pendingActivation: { amount: '1', fiatValue: '135.3' },
      }),
      fixtureOf({
        ...solana,
        protocol: 'everstake',
        protocolName: 'Everstake',
        category: 'staked',
        groupId: 'everstake:sol--101:SOL:unstaking:0',
        name: 'Everstake SOL',
        assets: [
          tokenOf({
            symbol: 'SOL',
            amount: '0.5',
            price: SOL_PRICE,
            category: 'unstaking',
          }),
        ],
      }),
    ]);
    expect(holding.sections.map((section) => section.kind)).toEqual([
      'pendingActivation',
      'pendingWithdrawal',
    ]);
    expect(holding.hasDeposit).toBe(true);
  });

  it('leaves a deposit whole when nothing activates or the stake cannot be placed, and every other holding as it was', () => {
    const none = build([
      everstakeSol('1', { pendingActivation: { amount: '0', fiatValue: '0' } }),
    ]).holding;
    expect(rowsOf(none)).toEqual([
      ['deposited', ETranslations.earn_deposited, ['1']],
    ]);
    // two deposit tokens, neither the protocol's own: no guess at which one
    const pair = build([
      fixtureOf({
        ...solana,
        protocol: 'everstake',
        protocolName: 'Everstake',
        category: 'staked',
        groupId: 'everstake:sol--101:pair',
        name: 'Everstake pair',
        assets: [
          tokenOf({ symbol: 'mSOL', amount: '1', price: 150 }),
          tokenOf({ symbol: 'jitoSOL', amount: '1', price: 160 }),
        ],
        earn: {
          symbol: 'SOL',
          pendingActivation: { amount: '1', fiatValue: '135.3' },
        },
      }),
    ]).holding;
    expect(pair.sections.map((section) => section.kind)).toEqual(['deposited']);
    expect(
      view.protocols
        .flatMap((protocol) => protocol.positions)
        .flatMap((position) => position.sections)
        .some((section) => section.kind === 'pendingActivation'),
    ).toBe(false);
  });
});
