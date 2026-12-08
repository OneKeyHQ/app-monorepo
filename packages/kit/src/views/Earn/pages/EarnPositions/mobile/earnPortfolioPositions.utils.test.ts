import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IEarnAvailableAssetV2 } from '@onekeyhq/shared/types/earn';
import type { IEarnPortfolioPositionsResponse } from '@onekeyhq/shared/types/earn/portfolioPositions';

import {
  buildPositionsRequests,
  holdingPositionsOf,
  keepFailedVaultPositions,
  mergePortfolioPositionsResponses,
  positionsScopeKey,
} from './earnPortfolioPositions.utils';
import { buildEarnPortfolioView, buildHoldingView } from './earnPositionModel';
import {
  CANCEL_BUTTON,
  EARN_PORTFOLIO_POSITIONS_FIXTURE,
  position as fixturePosition,
  token,
} from './earnPositionModel.fixtures';
import { holdingRowActionOf } from './myPortfolio.utils';

const asset = (
  networkId: string,
  provider: string,
  extra: Partial<IEarnAvailableAssetV2> = {},
): IEarnAvailableAssetV2 => ({
  type: 'normal',
  networkId,
  provider,
  symbol: 'X',
  ...extra,
});

describe('buildPositionsRequests', () => {
  it('makes one request per account, network and provider, never per vault', () => {
    const requests = buildPositionsRequests({
      accountId: 'acc',
      assets: [
        asset('evm--1', 'lido', { symbol: 'ETH' }),
        asset('evm--1', 'morpho', { vault: '0xa' }),
        asset('evm--1', 'morpho', { vault: '0xb' }),
        asset('evm--8453', 'morpho', { vault: '0xc' }),
        asset('sol--101', 'stakefish', { symbol: 'SOL' }),
      ],
      accounts: [
        { networkId: 'evm--1', accountAddress: '0x1' },
        { networkId: 'evm--8453', accountAddress: '0x1' },
      ],
    });
    expect(
      requests.map((request) => [request.networkId, request.provider]),
    ).toEqual([
      ['evm--1', 'lido'],
      ['evm--1', 'morpho'],
      ['evm--8453', 'morpho'],
    ]);
    expect(requests[0]).toEqual({
      key: 'evm--1_lido_0x1_',
      accountId: 'acc',
      accountAddress: '0x1',
      networkId: 'evm--1',
      provider: 'lido',
    });
  });

  it('skips airdrop entries and carries the public key when the account has one', () => {
    const requests = buildPositionsRequests({
      accountId: 'acc',
      assets: [
        asset('btc--0', 'babylon', { symbol: 'BTC' }),
        asset('evm--1', 'native', { type: 'airdrop' }),
      ],
      accounts: [
        { networkId: 'btc--0', accountAddress: 'bc1', publicKey: 'pub' },
        { networkId: 'evm--1', accountAddress: '0x1' },
      ],
    });
    expect(requests).toEqual([
      {
        key: 'btc--0_babylon_bc1_pub',
        accountId: 'acc',
        accountAddress: 'bc1',
        networkId: 'btc--0',
        provider: 'babylon',
        publicKey: 'pub',
      },
    ]);
  });
});

describe('mergePortfolioPositionsResponses', () => {
  it('concatenates positions per network, summaries and errors', () => {
    const [eth, ...rest] = EARN_PORTFOLIO_POSITIONS_FIXTURE.positions['evm--1'];
    const a: IEarnPortfolioPositionsResponse = {
      positions: { 'evm--1': [eth] },
      protocolSummaries: [
        EARN_PORTFOLIO_POSITIONS_FIXTURE.protocolSummaries[0],
      ],
      errors: [],
    };
    const b: IEarnPortfolioPositionsResponse = {
      positions: { 'evm--1': rest, 'evm--8453': [] },
      protocolSummaries: [
        EARN_PORTFOLIO_POSITIONS_FIXTURE.protocolSummaries[1],
      ],
      errors: [{ vault: '0xv', symbol: 'USDC', errorCode: 'INTERNAL_ERROR' }],
    };
    const merged = mergePortfolioPositionsResponses([a, b]);
    expect(merged.positions['evm--1']).toEqual(
      EARN_PORTFOLIO_POSITIONS_FIXTURE.positions['evm--1'],
    );
    expect(merged.positions['evm--8453']).toEqual([]);
    expect(merged.protocolSummaries).toHaveLength(2);
    expect(merged.errors).toHaveLength(1);
  });
});

describe('keepFailedVaultPositions', () => {
  const position = (vault: string, symbol: string, amount: string) =>
    ({
      networkId: 'evm--1',
      owner: '0xme',
      protocol: 'morpho',
      protocolName: 'Morpho',
      chain: 'evm',
      category: 'yield',
      groupId: `morpho:evm--1:${symbol}:${vault}`,
      name: `Morpho ${symbol}`,
      assets: [
        {
          symbol,
          address: '',
          amount,
          value: Number(amount),
          price: 1,
          category: 'deposit',
          meta: { decimals: 6, isVerified: true },
        },
      ],
      debts: [],
      rewards: [],
      metrics: { healthFactor: null },
      source: {
        provider: 'onekey-earn',
        fetchedAt: '2026-09-28T00:00:00.000Z',
        ttl: 60,
        cached: false,
      },
      earn: {
        manage: { networkId: 'evm--1', provider: 'morpho', symbol, vault },
        symbol,
        vault,
        network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
        investment: { totalFiatValue: amount, earnings24hFiatValue: '0' },
        action: 'manage',
      },
    }) as unknown as IEarnPortfolioPositionsResponse['positions'][string][number];
  const summary = (protocol: string) =>
    ({
      protocol,
      protocolName: protocol,
      networkIds: ['evm--1'],
      logoURI: '',
      totalValue: 0,
      positionCount: 1,
    }) as unknown as IEarnPortfolioPositionsResponse['protocolSummaries'][number];
  const previous: IEarnPortfolioPositionsResponse = {
    positions: {
      'evm--1': [position('0xA', 'USDC', '1'), position('0xB', 'USDT', '2')],
    },
    protocolSummaries: [summary('morpho')],
    errors: [],
  };

  it('keeps the positions of a vault whose read failed, from what the scope showed before', () => {
    const response: IEarnPortfolioPositionsResponse = {
      positions: { 'evm--1': [position('0xB', 'USDT', '3')] },
      protocolSummaries: [summary('morpho')],
      errors: [{ vault: '0xa', symbol: 'USDC', errorCode: 'READ_FAILED' }],
    };
    const kept = keepFailedVaultPositions({ previous, response });
    expect(
      kept.positions['evm--1'].map((p) => [p.earn.vault, p.assets[0].amount]),
    ).toEqual([
      ['0xB', '3'],
      ['0xA', '1'],
    ]);
    expect(kept.protocolSummaries).toHaveLength(1);
  });

  it('retains one generation of the failed desktop vault across repeated partial responses', () => {
    const old = {
      ...previous.positions['evm--1'][0],
      rewards: [
        {
          ...token({ symbol: 'USDC', amount: '4', price: 1 }),
          category: 'reward' as const,
        },
      ],
    };
    const fresh = position('0xB', 'USDT', '3');
    const partial: IEarnPortfolioPositionsResponse = {
      positions: { 'evm--1': [position('0xa', 'USDC', '9'), fresh] },
      protocolSummaries: previous.protocolSummaries,
      errors: [{ vault: '0xa', symbol: 'USDC', errorCode: 'INTERNAL_ERROR' }],
    };
    const preserved = keepFailedVaultPositions({
      previous: { ...previous, positions: { 'evm--1': [old] } },
      response: partial,
      keepVaultSnapshot: true,
    });
    expect(preserved.positions['evm--1']).toEqual([fresh, old]);
    expect(
      keepFailedVaultPositions({
        previous: preserved,
        response: partial,
        keepVaultSnapshot: true,
      }),
    ).toEqual(preserved);
    const recovered = { ...partial, errors: [] };
    expect(
      keepFailedVaultPositions({
        previous: preserved,
        response: recovered,
        keepVaultSnapshot: true,
      }),
    ).toBe(recovered);
  });

  it('brings the protocol summary along when every vault of the protocol failed', () => {
    const response: IEarnPortfolioPositionsResponse = {
      positions: {},
      protocolSummaries: [],
      errors: [
        { vault: '0xA', symbol: 'USDC', errorCode: 'READ_FAILED' },
        { vault: '0xB', symbol: 'USDT', errorCode: 'READ_FAILED' },
      ],
    };
    const kept = keepFailedVaultPositions({ previous, response });
    expect(kept.positions['evm--1']).toHaveLength(2);
    expect(kept.protocolSummaries.map((s) => s.protocol)).toEqual(['morpho']);
  });

  it('leaves a response without errors, or without matching positions before, as it is', () => {
    const clean: IEarnPortfolioPositionsResponse = {
      positions: {},
      protocolSummaries: [],
      errors: [],
    };
    expect(keepFailedVaultPositions({ previous, response: clean })).toBe(clean);
    const unknown: IEarnPortfolioPositionsResponse = {
      positions: {},
      protocolSummaries: [],
      errors: [{ vault: '0xC', symbol: 'DAI', errorCode: 'READ_FAILED' }],
    };
    expect(keepFailedVaultPositions({ previous, response: unknown })).toBe(
      unknown,
    );
  });
});

describe('detail page holding', () => {
  const translate = (id: ETranslations) => id as string;

  it.each([true, false])(
    'shows a liquidUSD withdrawal in both portfolio views when active shares exist: %s',
    (hasActiveShares) => {
      const vault = '0xabc123';
      const manage = {
        networkId: 'evm--1',
        provider: 'etherfi',
        symbol: 'USDC',
        vault,
      };
      const base = {
        networkId: 'evm--1',
        chain: 'evm',
        protocol: 'etherfi',
        protocolName: 'ether.fi',
        category: 'yield' as const,
        name: 'liquidUSD',
      };
      const active = fixturePosition({
        ...base,
        groupId: 'etherfi:usd:active',
        assets: [token({ symbol: 'liquidUSD', amount: '3', price: 1 })],
        earn: { symbol: 'USDC', vault, manage },
      });
      const pending = fixturePosition({
        ...base,
        groupId: 'etherfi:usd:unstaking:0',
        assets: [
          token({
            symbol: 'liquidUSD',
            amount: '2',
            price: 1,
            category: 'unstaking',
          }),
        ],
        earn: {
          symbol: 'USDC',
          vault,
          manage,
          action: 'cancel',
          cancel: CANCEL_BUTTON,
          unstaking: {},
        },
      });
      const otherVault = fixturePosition({
        ...base,
        groupId: 'etherfi:btc:active',
        name: 'liquidBTC',
        assets: [token({ symbol: 'liquidBTC', amount: '1', price: 1 })],
        earn: {
          symbol: 'BTC',
          vault: '0xdef456',
          manage: { ...manage, symbol: 'BTC', vault: '0xdef456' },
        },
      });
      const response: IEarnPortfolioPositionsResponse = {
        positions: {
          'evm--1': [...(hasActiveShares ? [active] : []), pending, otherVault],
        },
        protocolSummaries: [],
        errors: [],
      };
      const overview = buildEarnPortfolioView({ response, translate });
      const usdCard = overview.protocols
        .flatMap((protocol) => protocol.positions)
        .find((card) => card.sources.some((source) => source === pending));
      const detail = buildHoldingView({
        sources: holdingPositionsOf([response], manage),
        provider: 'etherfi',
        translate,
      });
      for (const card of [usdCard, detail]) {
        expect(card).toBeDefined();
        expect(card?.sources).toHaveLength(hasActiveShares ? 2 : 1);
        expect(card?.sections.map((section) => section.kind)).toEqual(
          hasActiveShares
            ? ['deposited', 'pendingWithdrawal']
            : ['pendingWithdrawal'],
        );
        const row = card?.sections.find(
          (section) => section.kind === 'pendingWithdrawal',
        )?.assets[0];
        expect(row).toEqual(
          expect.objectContaining({
            symbol: 'liquidUSD',
            amount: '2',
            origin: pending,
          }),
        );
        if (!row) throw new OneKeyLocalError('Missing pending withdrawal row');
        expect(
          holdingRowActionOf({
            kind: 'pendingWithdrawal',
            asset: row,
            redeemable: false,
          }),
        ).toMatchObject({
          kind: 'button',
          claim: {
            asset: { metadata: { protocol: { vault } } },
            reward: { button: CANCEL_BUTTON },
          },
        });
        expect(card?.value.value).toBe(hasActiveShares ? 5 : 2);
      }
    },
  );

  it('keys a scope the way the page caches it', () => {
    expect(
      positionsScopeKey({
        networkId: 'evm--1',
        provider: 'lido',
        accountAddress: '0xme',
      }),
    ).toBe('evm--1_lido_0xme_');
  });

  it("picks every state of the page's holding, and folds them into the card the page shows", () => {
    const sources = holdingPositionsOf([EARN_PORTFOLIO_POSITIONS_FIXTURE], {
      networkId: 'evm--1',
      provider: 'LIDO',
      symbol: 'eth',
    });
    expect(sources.map((source) => source.groupId)).toEqual([
      'lido:evm--1:steth',
      'lido:evm--1:steth:claimable',
      'lido:evm--1:steth:unstaking:0',
      'lido:evm--1:steth:unstaking:1',
    ]);
    const view = buildHoldingView({ sources, provider: 'lido', translate });
    expect(view?.key).toBe('lido:evm--1:steth');
    expect(view?.sections.map((section) => section.kind)).toEqual([
      'deposited',
      'pendingWithdrawal',
      'claimable',
    ]);
  });

  it('matches the vault without case, and keeps a holding filed under another protocol (the USDe cooling down at Ethena)', () => {
    const cooldown = Object.values(EARN_PORTFOLIO_POSITIONS_FIXTURE.positions)
      .flat()
      .find((position) => position.groupId.endsWith(':cooldown'));
    const sources = holdingPositionsOf([EARN_PORTFOLIO_POSITIONS_FIXTURE], {
      networkId: 'evm--1',
      provider: 'pendle',
      symbol: 'USDe',
      vault: cooldown?.earn.manage.vault?.toUpperCase(),
    });
    expect(sources.map((source) => source.groupId)).toEqual([
      cooldown?.groupId,
    ]);
    const view = buildHoldingView({ sources, provider: 'pendle', translate });
    expect(view?.source.protocol).toBe('ethena');
  });

  it('yields no card for a holding the wallet does not have', () => {
    expect(
      holdingPositionsOf([EARN_PORTFOLIO_POSITIONS_FIXTURE], {
        networkId: 'evm--1',
        provider: 'lido',
        symbol: 'ETH',
        vault: '0xother',
      }),
    ).toEqual([]);
    expect(
      buildHoldingView({ sources: [], provider: 'lido', translate }),
    ).toBeUndefined();
  });
});
