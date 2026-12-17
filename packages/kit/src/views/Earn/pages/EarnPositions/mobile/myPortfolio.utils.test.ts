import { buildBorrowMarketKey } from '@onekeyhq/kit/src/views/Borrow/borrowMarketKey';
import { resolvePortfolioClaimProtocolIdentity } from '@onekeyhq/kit/src/views/Earn/utils/portfolioClaimUtils';
import { buildLocalTxStatusSyncId } from '@onekeyhq/kit/src/views/Staking/utils/utils';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IEarnPortfolioPosition } from '@onekeyhq/shared/types/earn/portfolioPositions';
import { EClaimType, EStakingActionType } from '@onekeyhq/shared/types/staking';
import type {
  IEarnRewardsPortfolioGroup,
  IEarnRewardsPortfolioItem,
} from '@onekeyhq/shared/types/staking';

import { EARN_LENDING_MARKET_SOURCE } from './earnLendingPositions';
import { buildEarnPortfolioView } from './earnPositionModel';
import {
  CLAIM_BUTTON,
  EARN_PORTFOLIO_POSITIONS_FIXTURE,
  LISTA_VAULT,
  NATIVE_USDT_VAULT,
  SUSDE_VAULT,
  position as fixtureOf,
  token as tokenOf,
} from './earnPositionModel.fixtures';
import {
  buildClaimSourceCandidates,
  buildNetworkInfoMap,
  canRedeemFromCard,
  failedLendingMarketKeys,
  getEtherFiManagedRedeem,
  hasActivePrincipal,
  hasPositionDetailPage,
  holdingRowActionOf,
  isActivationPending,
  isFailedLendingMarketPosition,
  isLoanPositionCard,
  isPositiveAmountText,
  markFailedLendingCards,
  mergeRewardGroups,
  positionMatured,
  positionPendingTag,
  sellsEarly,
  sumRewardsHeaderFiat,
  toLedgerClaimAsset,
  toPositionCancel,
  toPositionClaim,
  toPositionRewardClaim,
} from './myPortfolio.utils';

import type {
  IEarnClaimableReward,
  IEarnPositionRewardGroup,
  IEarnPositionView,
} from './earnPositionModel';

const POSITIONS = Object.values(
  EARN_PORTFOLIO_POSITIONS_FIXTURE.positions,
).flat();
const lido = POSITIONS.find(
  (position) => position.groupId === 'lido:evm--1:steth',
);
const lidoClaimable = POSITIONS.find(
  (position) => position.groupId === 'lido:evm--1:steth:claimable',
);
const cooldown = POSITIONS.find(
  (position) => position.groupId === `ethena:evm--1:${SUSDE_VAULT}:cooldown`,
);
const everstake = POSITIONS.find(
  (position) => position.groupId === 'everstake:evm--1:eth',
);
const morphoLoan = POSITIONS.find(
  (position) => position.groupId === 'morpho:evm--1:market:weth-usdc',
);
if (!lido || !lidoClaimable || !cooldown || !everstake || !morphoLoan) {
  throw new OneKeyLocalError(
    'fixture changed: Lido, Ethena cooldown, Everstake or Morpho loan missing',
  );
}

function claimableReward(
  position: IEarnPortfolioPosition,
  index = 0,
): IEarnClaimableReward {
  const reward = position.rewards[index];
  if (!reward.claim) {
    throw new OneKeyLocalError('fixture changed: reward without a claim');
  }
  return { ...reward, claim: reward.claim };
}

describe('sumRewardsHeaderFiat', () => {
  it('adds the positions claimable rewards on top of the ledger total', () => {
    expect(
      sumRewardsHeaderFiat({
        ledgerRewardsFiatValue: '12.5',
        positionRewardsValue: 1.44,
      }),
    ).toBe('13.94');
  });

  it('is 0 with nothing loaded', () => {
    expect(
      sumRewardsHeaderFiat({
        ledgerRewardsFiatValue: undefined,
        positionRewardsValue: 0,
      }),
    ).toBe('0');
  });
});

describe('isPositiveAmountText', () => {
  it('reads a server amount above zero as a gain', () => {
    expect(isPositiveAmountText('+0.216 USDT')).toBe(true);
    expect(isPositiveAmountText('1,204.5 USDC')).toBe(true);
    expect(isPositiveAmountText('< 0.0001 U')).toBe(true);
    expect(isPositiveAmountText('+< 0.0001 U')).toBe(true);
  });

  // QA 094: "+0.0₅182 WBTC" kept the plain color beside the green ones
  it('reads a small gain written with its zeros counted', () => {
    expect(isPositiveAmountText('+0.0<subscripts>5</subscripts>182 WBTC')).toBe(
      true,
    );
    expect(isPositiveAmountText('0.0₅182 WBTC')).toBe(true);
    expect(isPositiveAmountText('-0.0<subscripts>5</subscripts>182 WBTC')).toBe(
      false,
    );
  });

  it('reads a loss, a zero or no amount as no gain', () => {
    expect(isPositiveAmountText('-0.5 USDT')).toBe(false);
    expect(isPositiveAmountText('< -0.0001 U')).toBe(false);
    expect(isPositiveAmountText('0 LISTA')).toBe(false);
    expect(isPositiveAmountText('+0.00 USDT')).toBe(false);
    expect(isPositiveAmountText('USDT')).toBe(false);
    expect(isPositiveAmountText('')).toBe(false);
  });
});

describe('positionPendingTag', () => {
  it('tags a position with the id the detail page stamps on its txs', () => {
    expect(positionPendingTag(lido)).toBe(
      buildLocalTxStatusSyncId({
        providerName: 'lido',
        tokenSymbol: 'ETH',
        protocolVault: undefined,
      }),
    );
  });
});

describe('hasPositionDetailPage', () => {
  it('only the Pendle USDe row without buttons has no page, wherever it is filed', () => {
    expect(hasPositionDetailPage(lido)).toBe(true);
    expect(hasPositionDetailPage(lidoClaimable)).toBe(true);
    expect(hasPositionDetailPage(cooldown)).toBe(false);
    expect(
      hasPositionDetailPage({
        ...cooldown,
        earn: {
          ...cooldown.earn,
          investment: {
            ...cooldown.earn.investment,
            buttons: [
              { type: 'manage', text: { text: 'Manage' }, disabled: false },
            ],
          },
        },
      }),
    ).toBe(true);
  });
});

describe('toPositionClaim', () => {
  it('runs the detail row claim as a normal asset keyed on the protocol symbol and vault', () => {
    const claim = toPositionClaim({
      ...lidoClaimable,
      earn: {
        ...lidoClaimable.earn,
        vault: '0xsteth',
        investment: {
          ...lidoClaimable.earn.investment,
          rewardAssets: [
            {
              kind: 'claimablePrincipal',
              title: { text: '0.5 ETH' },
              description: { text: '($1575)' },
              button: CLAIM_BUTTON,
            },
          ],
        },
      },
    });
    expect(claim).toMatchObject({
      asset: {
        token: { info: { symbol: 'ETH' } },
        metadata: {
          protocol: {
            vault: '0xsteth',
            providerDetail: { code: 'lido', name: 'Lido' },
          },
          network: { networkId: 'evm--1' },
        },
      },
      reward: { title: { text: '0.5 ETH' }, button: CLAIM_BUTTON },
      rewardSymbol: 'ETH',
    });
    expect(claim?.asset).not.toHaveProperty('airdropAssets');
    expect(claim?.reward).not.toHaveProperty('claimType');
  });

  it('runs the Ethena cooldown claim as a Pendle airdrop row, whatever protocol the card is filed under', () => {
    const claim = toPositionClaim(cooldown);
    expect(cooldown.protocol).toBe('ethena');
    expect(claim).toMatchObject({
      asset: {
        token: { info: { symbol: 'USDe' } },
        airdropAssets: [{ claimType: 'airdrop', button: CLAIM_BUTTON }],
        metadata: {
          protocol: {
            vault: SUSDE_VAULT,
            providerDetail: { code: 'pendle', name: 'Ethena' },
          },
          network: { networkId: 'evm--1' },
        },
      },
      reward: { claimType: 'airdrop', button: CLAIM_BUTTON },
      rewardSymbol: 'USDe',
    });
  });

  it('yields nothing for a position without a claim of its own', () => {
    expect(toPositionClaim(lido)).toBeUndefined();
  });
});

describe('mobile position action identity', () => {
  it.each([
    ['lido', 'receipt-token'],
    ['etherfi', 'ETH'],
  ])(
    'resolves %s action identity through claim, reward and cancel adapters',
    (provider, expectedSymbol) => {
      const position: IEarnPortfolioPosition = {
        ...lidoClaimable,
        earn: {
          ...lidoClaimable.earn,
          symbol: 'receipt-token',
          vault: '0xsteth',
          manage: { ...lidoClaimable.earn.manage, symbol: 'ETH', provider },
          cancel: {
            type: EStakingActionType.CancelWithdrawal,
            disabled: false,
            text: { text: 'Cancel' },
          },
        },
      };
      const actions = [
        toPositionClaim(position),
        toPositionRewardClaim(position, claimableReward(everstake)),
        toPositionCancel(position),
      ];

      for (const action of actions) {
        if (!action || 'airdropAssets' in action.asset) {
          throw new OneKeyLocalError('expected a normal position action');
        }
        const { protocol } = action.asset.metadata;
        expect(
          resolvePortfolioClaimProtocolIdentity({
            isAirdrop: false,
            providerName: protocol.providerDetail.code,
            assetSymbol: action.asset.token.info.symbol,
            protocolSymbol: protocol.symbol,
            assetVault: protocol.vault,
          }),
        ).toEqual({ symbol: expectedSymbol, vault: '0xsteth' });
      }
    },
  );
});

describe('toPositionRewardClaim', () => {
  it('runs a yield row claim as a normal asset keyed on the position, the row as the reward', () => {
    const claim = toPositionRewardClaim(everstake, claimableReward(everstake));
    expect(claim).toMatchObject({
      asset: {
        token: { info: { symbol: 'ETH' } },
        metadata: {
          protocol: {
            providerDetail: { code: 'everstake', name: 'Everstake' },
          },
          network: { networkId: 'evm--1' },
        },
      },
      reward: { title: { text: '0.001 ETH' }, button: CLAIM_BUTTON },
      rewardSymbol: 'ETH',
    });
    expect(claim.asset).not.toHaveProperty('airdropAssets');
  });

  it('runs a campaign row claim as an airdrop row that names the position as its claim source', () => {
    const claim = toPositionRewardClaim(
      morphoLoan,
      claimableReward(morphoLoan, 1),
    );
    expect(claim).toMatchObject({
      asset: {
        token: { info: { symbol: 'KAT' } },
        airdropAssets: [
          {
            title: { text: '3 KAT' },
            button: CLAIM_BUTTON,
            claimType: 'normal',
          },
        ],
        metadata: {
          protocol: {
            vault: 'market:weth-usdc',
            claimSymbol: 'WETH',
            providerDetail: { code: 'morpho', name: 'Morpho' },
          },
          network: { networkId: 'evm--1' },
        },
      },
      reward: { title: { text: '3 KAT' }, button: CLAIM_BUTTON },
      rewardSymbol: 'KAT',
    });
  });

  it('matches the pending claim on the token the button pays out when it names one', () => {
    const reward = claimableReward(morphoLoan);
    const claim = toPositionRewardClaim(morphoLoan, {
      ...reward,
      claim: {
        ...reward.claim,
        button: {
          ...CLAIM_BUTTON,
          data: {
            balance: '1.2',
            token: {
              price: '1.2',
              info: { symbol: 'MORPHO-V2' } as never,
            },
          },
        },
      },
    });
    expect(claim.rewardSymbol).toBe('MORPHO-V2');
  });
});

describe('mergeRewardGroups', () => {
  const positionGroup: IEarnPositionRewardGroup = {
    key: 'evm--1-morpho',
    protocol: 'morpho',
    networkId: 'evm--1',
    name: 'Morpho',
    logoURI: 'm.png',
    value: { value: 1.5, hasAvailableValue: true, hasUnavailableValue: false },
    rows: [],
  };
  const ledgerGroup = (
    overrides: Partial<IEarnRewardsPortfolioGroup>,
  ): IEarnRewardsPortfolioGroup => ({
    provider: 'morpho',
    providerName: 'Morpho',
    providerLogoURI: 'l.png',
    networkId: 'evm--1',
    total: { fiatValue: '2' },
    items: [
      { token: { info: { symbol: 'MORPHO' } } } as IEarnRewardsPortfolioItem,
    ],
    ...overrides,
  });

  it("puts a protocol's position rewards and ledger rewards in one group, highest first", () => {
    const groups = mergeRewardGroups({
      positionGroups: [positionGroup],
      ledgerGroups: [
        ledgerGroup({}),
        ledgerGroup({
          provider: 'native',
          providerName: 'OneKey',
          total: { fiatValue: '9' },
        }),
      ],
    });
    expect(
      groups.map((group) => [group.key, group.name, group.value.value]),
    ).toEqual([
      ['evm--1|native', 'OneKey', 9],
      ['evm--1|morpho', 'Morpho', 3.5],
    ]);
    const [, morpho] = groups;
    // the protocol row's name and logo win; the ledger rows follow the positions'
    expect(morpho.logoURI).toBe('m.png');
    expect(morpho.ledgerItems).toHaveLength(1);
    expect(morpho.value).toEqual({
      value: 3.5,
      hasAvailableValue: true,
      hasUnavailableValue: false,
    });
  });

  it('shows a ledger group nothing priced by its token amount', () => {
    const [group] = mergeRewardGroups({
      positionGroups: [],
      ledgerGroups: [
        ledgerGroup({
          total: { fiatValue: '0', amount: '12', symbol: 'MORPHO' },
        }),
      ],
    });
    expect(group.amountOnly).toEqual({ amount: '12', symbol: 'MORPHO' });
    expect(group.value).toEqual({
      value: 0,
      hasAvailableValue: false,
      hasUnavailableValue: true,
    });
    expect(mergeRewardGroups({ positionGroups: [], ledgerGroups: [] })).toEqual(
      [],
    );
  });
});

describe('buildClaimSourceCandidates / buildNetworkInfoMap', () => {
  it('lists every held position as a claim source, by the provider that reads it', () => {
    expect(buildClaimSourceCandidates([lido, cooldown])).toEqual([
      {
        networkId: 'evm--1',
        providerName: 'lido',
        symbol: 'ETH',
        vault: undefined,
      },
      {
        networkId: 'evm--1',
        providerName: 'pendle',
        symbol: 'USDe',
        vault: SUSDE_VAULT,
      },
    ]);
  });

  it('names each network once, as the positions name it', () => {
    const map = buildNetworkInfoMap(POSITIONS);
    expect(map.get('evm--1')?.name).toBe(lido.earn.network.name);
    expect(map.size).toBe(
      new Set(POSITIONS.map((position) => position.networkId)).size,
    );
  });
});

describe('toLedgerClaimAsset', () => {
  const group: IEarnRewardsPortfolioGroup = {
    provider: 'native',
    providerName: 'OneKey',
    providerLogoURI: 'p.png',
    networkId: 'evm--1',
    total: { fiatValue: '3' },
    items: [],
  };
  const item = {
    title: { text: '1 USDC' },
    description: { text: '$1' },
    token: { info: { symbol: 'USDC', logoURI: 'u.png', address: '0xusdc' } },
    buttons: [
      { type: EClaimType.ClaimOrder, text: { text: 'Claim' }, disabled: false },
    ],
    stage: 'claimable',
    vault: '0xvault',
  } as unknown as IEarnRewardsPortfolioItem;

  it('wraps a ledger row into the airdrop-asset shape the claim button understands', () => {
    const asset = toLedgerClaimAsset({
      group,
      item,
      networkName: 'Ethereum',
      networkLogoURI: 'e.png',
    });
    expect(asset).toMatchObject({
      token: { info: { symbol: 'USDC', address: '0xusdc' } },
      airdropAssets: [{ claimType: 'airdrop', button: item.buttons?.[0] }],
      metadata: {
        protocol: { vault: '0xvault', providerDetail: { code: 'native' } },
        network: { networkId: 'evm--1', name: 'Ethereum', logoURI: 'e.png' },
      },
    });
  });

  it("claims the product's token where the product list names one", () => {
    const asset = toLedgerClaimAsset({
      group,
      item,
      networkName: 'Ethereum',
      networkLogoURI: 'e.png',
      claimSymbol: 'USDT',
    });
    expect(asset?.metadata.protocol).toMatchObject({
      vault: '0xvault',
      claimSymbol: 'USDT',
      claimSymbolStatus: 'matched',
    });
    const plain = toLedgerClaimAsset({
      group,
      item,
      networkName: 'Ethereum',
      networkLogoURI: 'e.png',
    });
    expect(plain?.metadata.protocol.claimSymbol).toBeUndefined();
    expect(plain?.metadata.protocol.claimSymbolStatus).toBeUndefined();
  });

  it('yields nothing for a row without a button', () => {
    expect(
      toLedgerClaimAsset({
        group,
        item: { ...item, buttons: [] },
        networkName: '',
        networkLogoURI: '',
      }),
    ).toBeUndefined();
  });
});

describe('holding sections: row actions', () => {
  const translate = (id: ETranslations) => id as string;
  const cards = buildEarnPortfolioView({
    response: EARN_PORTFOLIO_POSITIONS_FIXTURE,
    translate,
  }).protocols.flatMap((protocol) => protocol.positions);
  const holding = (key: string): IEarnPositionView => {
    const found = cards.find((card) => card.key === key);
    if (!found) {
      throw new OneKeyLocalError(`fixture changed: ${key} missing`);
    }
    return found;
  };
  const actionsOf = (view: IEarnPositionView, redeemable = true) =>
    view.sections.map((section) => [
      section.kind,
      section.assets.map((asset) => {
        const action = holdingRowActionOf({
          kind: section.kind,
          asset,
          redeemable,
        });
        if (!action) {
          return null;
        }
        return action.kind === 'button'
          ? action.claim.reward.button.type
          : action.kind;
      }),
    ]);

  it('gives the deposit Redeem, a withdrawal in progress nothing, and the principal to collect its claim (Lido)', () => {
    expect(actionsOf(holding('lido:evm--1:steth'))).toEqual([
      ['deposited', ['redeem']],
      ['pendingWithdrawal', [null, null]],
      ['claimable', ['claimOrder']],
    ]);
  });

  it('leaves the deposit without Redeem where none is offered', () => {
    expect(actionsOf(holding('lido:evm--1:steth'), false)[0]).toEqual([
      'deposited',
      [null],
    ]);
  });

  it('marks a reward the user cannot claim yet Pending, and runs the cancel the server sent on its withdrawal in progress (Native)', () => {
    expect(actionsOf(holding(`native:evm--1:${NATIVE_USDT_VAULT}`))).toEqual([
      ['deposited', ['redeem']],
      ['rewards', ['pending']],
      ['pendingWithdrawal', ['cancelWithdrawal']],
    ]);
  });

  it("offers Lista's Check on its zero reward row", () => {
    expect(actionsOf(holding(`lista:evm--56:USDT:${LISTA_VAULT}`))).toEqual([
      ['deposited', ['redeem']],
      ['rewards', ['listaCheck']],
    ]);
  });

  it('claims each reward of a vault on its own row, through the airdrop read it came from (Morpho)', () => {
    const morpho = holding(
      'morpho:evm--1:0xa71d08a159258553a5ac190d60fa919425ff02ea',
    );
    const rewards = morpho.sections.find(
      (section) => section.kind === 'rewards',
    );
    const action = rewards
      ? holdingRowActionOf({
          kind: 'rewards',
          asset: rewards.assets[0],
          redeemable: true,
        })
      : undefined;
    expect(
      action?.kind === 'button' && 'airdropAssets' in action.claim.asset,
    ).toBe(true);
  });
});

describe('canRedeemFromCard', () => {
  const translate = (id: ETranslations) => id as string;
  const cardOf = (positions: IEarnPortfolioPosition[]) =>
    buildEarnPortfolioView({
      response: {
        positions: { 'evm--1': positions },
        protocolSummaries: [],
        errors: [],
      },
      translate,
    }).protocols[0].positions[0];
  const byId = (groupId: string) => {
    const found = POSITIONS.find((position) => position.groupId === groupId);
    if (!found) {
      throw new OneKeyLocalError(`fixture changed: ${groupId} missing`);
    }
    return found;
  };
  // The fixture's maturity is a fixed date. Read the clock a day before it,
  // so a test about a market before maturity keeps passing after that date.
  const setClockBeforeMaturity = (position: IEarnPortfolioPosition) => {
    const { maturityAt } = position.earn;
    if (maturityAt === undefined) {
      throw new OneKeyLocalError(
        `fixture changed: ${position.groupId} has no maturity`,
      );
    }
    jest.useFakeTimers();
    jest.setSystemTime(maturityAt - 24 * 60 * 60 * 1000);
  };

  afterEach(() => {
    jest.useRealTimers();
  });

  const etherFiPosition = (groupId: string, disabled = false) => {
    const original = byId(groupId);
    return {
      ...original,
      protocol: 'etherfi',
      earn: {
        ...original.earn,
        manage: { ...original.earn.manage, provider: 'etherfi' },
        redeem: { disabled },
      },
    };
  };

  it('enables the managed EtherFi detail redeem for deposited shares', () => {
    const position = cardOf([etherFiPosition('lido:evm--1:steth')]);
    const actions = [
      { type: 'manage' as const, text: { text: 'Manage' }, disabled: false },
    ];
    expect(
      getEtherFiManagedRedeem({ provider: 'etherfi', position, actions }),
    ).toEqual({ disabled: false });
  });

  it('keeps a disabled EtherFi redemption or manage action disabled', () => {
    const enabled = cardOf([etherFiPosition('lido:evm--1:steth')]);
    const disabled = cardOf([etherFiPosition('lido:evm--1:steth', true)]);
    const manage = {
      type: 'manage' as const,
      text: { text: 'Manage' },
      disabled: false,
    };
    expect(
      getEtherFiManagedRedeem({
        provider: 'etherfi',
        position: disabled,
        actions: [manage],
      }),
    ).toEqual({ disabled: true });
    expect(
      getEtherFiManagedRedeem({
        provider: 'etherfi',
        position: enabled,
        actions: [{ ...manage, disabled: true }],
      }),
    ).toEqual({ disabled: true });
  });

  it('does not offer the managed EtherFi shortcut for pending-only holdings or unrelated providers', () => {
    const pending = cardOf([etherFiPosition('lido:evm--1:steth:unstaking:0')]);
    const active = cardOf([etherFiPosition('lido:evm--1:steth')]);
    const actions = [
      { type: 'manage' as const, text: { text: 'Manage' }, disabled: false },
    ];
    expect(
      getEtherFiManagedRedeem({
        provider: 'etherfi',
        position: pending,
        actions,
      }),
    ).toBeUndefined();
    expect(
      getEtherFiManagedRedeem({
        provider: 'native',
        position: active,
        actions,
      }),
    ).toBeUndefined();
    expect(
      getEtherFiManagedRedeem({
        provider: 'etherfi',
        position: active,
        actions: [],
      }),
    ).toBeUndefined();
    expect(
      getEtherFiManagedRedeem({
        provider: 'etherfi',
        position: undefined,
        actions,
      }),
    ).toBeUndefined();
  });

  it('redeems a holding with principal and a page to go to, a Pendle market included', () => {
    expect(canRedeemFromCard(cardOf([byId('lido:evm--1:steth')]))).toBe(true);
    expect(canRedeemFromCard(cardOf([byId('pendle:evm--1:0xusd3')]))).toBe(
      true,
    );
  });

  it("offers none for Ethena's USDe, a loan, or a holding with no principal left", () => {
    expect(canRedeemFromCard(cardOf([byId('ethena:evm--1:USDe')]))).toBe(false);
    expect(
      canRedeemFromCard(cardOf([byId('morpho:evm--1:market:weth-usdc')])),
    ).toBe(false);
    expect(
      canRedeemFromCard(cardOf([byId('lido:evm--1:steth:claimable')])),
    ).toBe(false);
  });

  it('sells a Pendle PT early until its market matures, then redeems it', () => {
    const pendle = byId('pendle:evm--1:0xusd3');
    setClockBeforeMaturity(pendle);
    expect(sellsEarly(pendle)).toBe(true);
    expect(
      sellsEarly({ ...pendle, earn: { ...pendle.earn, matured: true } }),
    ).toBe(false);
    expect(
      sellsEarly({
        ...pendle,
        earn: { ...pendle.earn, matured: undefined, maturityAt: 1 },
      }),
    ).toBe(false);
    expect(sellsEarly(byId('lido:evm--1:steth'))).toBe(false);
  });

  it('reads whether a dated position has matured from the flag, else its date, and nothing for an undated one', () => {
    const pendle = byId('pendle:evm--1:0xusd3');
    setClockBeforeMaturity(pendle);
    expect(positionMatured(pendle)).toBe(false);
    expect(
      positionMatured({ ...pendle, earn: { ...pendle.earn, matured: true } }),
    ).toBe(true);
    expect(
      positionMatured({
        ...pendle,
        earn: { ...pendle.earn, matured: undefined, maturityAt: 1 },
      }),
    ).toBe(true);
    expect(positionMatured(byId('lido:evm--1:steth'))).toBeUndefined();
  });
});

describe('isLoanPositionCard', () => {
  const translate = (id: ETranslations) => id as string;
  const { protocols } = buildEarnPortfolioView({
    response: EARN_PORTFOLIO_POSITIONS_FIXTURE,
    translate,
  });
  const cardOf = (groupId: string) => {
    const card = protocols
      .flatMap((protocol) => protocol.positions)
      .find((position) => position.key === groupId);
    if (!card) {
      throw new OneKeyLocalError(`fixture changed: ${groupId} missing`);
    }
    return card;
  };

  it('tells a card that holds a loan', () => {
    expect(isLoanPositionCard(cardOf('morpho:evm--1:market:weth-usdc'))).toBe(
      true,
    );
  });

  it('leaves a holding without a loan its detail page', () => {
    expect(isLoanPositionCard(cardOf('everstake:evm--1:eth'))).toBe(false);
  });
});

describe('a stake still activating (STAKE-01)', () => {
  const SOL_PRICE = 135.3;
  const translate = (id: ETranslations) => id as string;
  const cardOf = (positions: IEarnPortfolioPosition[]) =>
    buildEarnPortfolioView({
      response: {
        positions: { [positions[0].networkId]: positions },
        protocolSummaries: [],
        errors: [],
      },
      translate,
    }).protocols[0].positions[0];
  const everstakeSol = (amount: string, activating?: string) =>
    fixtureOf({
      networkId: 'sol--101',
      chain: 'sol',
      protocol: 'everstake',
      protocolName: 'Everstake',
      category: 'staked',
      groupId: 'everstake:sol--101:SOL',
      name: 'Everstake SOL',
      assets: [tokenOf({ symbol: 'SOL', amount, price: SOL_PRICE })],
      earn: {
        // the server leaves Withdraw on for a stake that is all activating
        redeem: { disabled: false, byOrder: true },
        ...(activating
          ? {
              pendingActivation: {
                amount: activating,
                fiatValue: String(Number(activating) * SOL_PRICE),
              },
            }
          : {}),
      },
    });

  it('offers no Withdraw while all of the principal is still activating', () => {
    const card = cardOf([everstakeSol('1', '1')]);
    expect(hasActivePrincipal(card)).toBe(false);
    expect(isActivationPending(card)).toBe(true);
    expect(canRedeemFromCard(card)).toBe(false);
  });

  it('offers Withdraw once part of the stake earns, as for a stake that earns in full', () => {
    const partly = cardOf([everstakeSol('2', '1')]);
    expect([
      hasActivePrincipal(partly),
      isActivationPending(partly),
      canRedeemFromCard(partly),
    ]).toEqual([true, false, true]);
    const earning = cardOf([everstakeSol('2')]);
    expect([
      hasActivePrincipal(earning),
      isActivationPending(earning),
      canRedeemFromCard(earning),
    ]).toEqual([true, false, true]);
  });

  it('reads a holding with only a withdrawal in progress as neither earning nor activating', () => {
    const locked = cardOf([
      fixtureOf({
        networkId: 'sol--101',
        chain: 'sol',
        protocol: 'everstake',
        protocolName: 'Everstake',
        category: 'staked',
        groupId: 'everstake:sol--101:SOL:unstaking:0',
        name: 'Everstake SOL',
        assets: [
          tokenOf({
            symbol: 'SOL',
            amount: '1',
            price: SOL_PRICE,
            category: 'unstaking',
          }),
        ],
      }),
    ]);
    expect(hasActivePrincipal(locked)).toBe(false);
    expect(isActivationPending(locked)).toBe(false);
    expect(canRedeemFromCard(locked)).toBe(false);
  });

  // Babylon takes no deposits any more: Withdraw is its only way out and
  // stays on the card, whatever stake rows the server lists beside it
  it('keeps Withdraw on a Babylon holding that earns, with or without a stake still activating', () => {
    const babylon = (
      assetsStatus?: NonNullable<
        IEarnPortfolioPosition['earn']['investment']['assetsStatus']
      >,
    ) =>
      fixtureOf({
        networkId: 'btc--0',
        chain: 'btc',
        protocol: 'babylon',
        protocolName: 'Babylon',
        category: 'staked',
        groupId: 'babylon:btc--0:BTC',
        name: 'Babylon BTC',
        assets: [tokenOf({ symbol: 'BTC', amount: '0.5', price: 90_000 })],
        earn: {
          redeem: { disabled: false, byOrder: true },
          investment: {
            totalFiatValue: '45000',
            earnings24hFiatValue: '0',
            ...(assetsStatus ? { assetsStatus } : {}),
          },
        },
      });
    const earning = cardOf([babylon()]);
    expect(earning.sections.map((section) => section.kind)).toEqual([
      'deposited',
    ]);
    expect(canRedeemFromCard(earning)).toBe(true);

    const beside = cardOf([
      babylon([
        {
          kind: 'active',
          amount: '0.4',
          fiatValue: '36000',
          title: { text: 'Active' },
          description: { text: '0.4 BTC' },
        },
        {
          kind: 'pendingActivation',
          amount: '0.1',
          fiatValue: '9000',
          title: { text: 'Pending activation' },
          description: { text: '0.1 BTC' },
        },
      ]),
    ]);
    expect(
      beside.sections.map((section) => [
        section.kind,
        section.assets.map((asset) => asset.amount),
      ]),
    ).toEqual([
      ['deposited', ['0.4']],
      ['pendingActivation', ['0.1']],
    ]);
    expect(isActivationPending(beside)).toBe(false);
    expect(canRedeemFromCard(beside)).toBe(true);
  });
});

describe('a lending market whose read failed (PORT-06)', () => {
  const translate = (id: ETranslations) => id as string;
  const market = {
    provider: 'aave',
    networkId: 'evm--1',
    marketAddress: '0xPOOL',
    name: 'Core',
    logoURI: '',
    network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
  };
  const otherMarket = { ...market, marketAddress: '0xOTHER' };
  const marketKey = buildBorrowMarketKey(market);
  const otherKey = buildBorrowMarketKey(otherMarket);
  const lendingHolding = (groupId: string, name: string) => {
    const holding = fixtureOf({
      networkId: 'evm--1',
      chain: 'evm',
      protocol: 'aave',
      protocolName: 'Aave',
      category: 'lending',
      groupId,
      name,
      assets: [tokenOf({ symbol: 'USDC', amount: '10', price: 1 })],
      // each market its own holding
      earn: { vault: groupId },
    });
    return {
      ...holding,
      source: { ...holding.source, provider: EARN_LENDING_MARKET_SOURCE },
    };
  };

  it('keys the markets whose account data or identity could not be read, and no others', () => {
    const keys = failedLendingMarketKeys([
      { market, accountDataUnavailable: true },
      { market: otherMarket },
      {
        market: { ...market, marketAddress: '0xUNVERIFIED' },
        accountIdentityUnverified: true,
      },
    ]);
    expect([...keys]).toEqual([
      marketKey,
      buildBorrowMarketKey({ ...market, marketAddress: '0xUNVERIFIED' }),
    ]);
    expect(failedLendingMarketKeys([{ market: otherMarket }]).size).toBe(0);
  });

  it('matches only the failed market read from the markets, not a vault under the same id', () => {
    const keys = new Set([marketKey]);
    expect(
      isFailedLendingMarketPosition(lendingHolding(marketKey, 'Core'), keys),
    ).toBe(true);
    expect(
      isFailedLendingMarketPosition(lendingHolding(otherKey, 'Other'), keys),
    ).toBe(false);
    const vault = fixtureOf({
      networkId: 'evm--1',
      chain: 'evm',
      protocol: 'aave',
      protocolName: 'Aave',
      category: 'lending',
      groupId: marketKey,
      name: 'Core',
    });
    expect(isFailedLendingMarketPosition(vault, keys)).toBe(false);
  });

  it("marks the failed market's card for its own Retry and leaves the others and an all-read list as they are", () => {
    const { protocols } = buildEarnPortfolioView({
      response: {
        positions: {
          'evm--1': [
            lendingHolding(marketKey, 'Core'),
            lendingHolding(otherKey, 'Other'),
          ],
        },
        protocolSummaries: [],
        errors: [],
      },
      translate,
    });
    const flags = markFailedLendingCards(protocols, new Set([marketKey]))
      .flatMap((protocol) => protocol.positions)
      .map((card) => [card.name, Boolean(card.isLoadFailed)]);
    expect(flags).toEqual(
      expect.arrayContaining([
        ['Core', true],
        ['Other', false],
      ]),
    );
    expect(flags).toHaveLength(2);
    expect(markFailedLendingCards(protocols, new Set())).toBe(protocols);
    expect(
      markFailedLendingCards(protocols, new Set(['aave:evm--1:0xnone']))[0],
    ).toBe(protocols[0]);
  });
});
