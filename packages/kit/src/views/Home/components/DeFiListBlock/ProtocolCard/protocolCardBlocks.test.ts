import { buildLocalizedProtocolCategoryGroups } from '@onekeyhq/kit/src/utils/defiPositionUtils';
import type { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EDeFiAssetType,
  type IDeFiProtocol,
} from '@onekeyhq/shared/types/defi';

import { buildProtocolCardBlocks, hasCardRewards } from './protocolCardBlocks';

type IPosition = IDeFiProtocol['positions'][number];
type IAsset = IPosition['assets'][number];

function makeAsset({
  address,
  symbol,
  value,
  type = EDeFiAssetType.ASSET,
}: {
  address: string;
  symbol: string;
  value: number;
  type?: EDeFiAssetType;
}): IAsset {
  return {
    address,
    symbol,
    value,
    amount: String(value),
    price: 1,
    type,
    category: 'asset',
    meta: { decimals: 18, isVerified: true },
  };
}

function makePosition({
  groupId,
  category,
  poolName,
  assets = [],
  debts = [],
  rewards = [],
}: {
  groupId: string;
  category: string;
  poolName: string;
  assets?: IAsset[];
  debts?: IAsset[];
  rewards?: IAsset[];
}): IPosition {
  return {
    groupId,
    category,
    poolName,
    poolFullName: poolName,
    value: '0',
    assets,
    debts,
    rewards,
  };
}

function buildBlocks(positions: IPosition[], protocolName = 'Pendle V2') {
  const protocol = {
    protocol: 'protocol',
    networkId: 'evm--1',
    owner: '0x1',
    categories: [],
    positions,
  } as IDeFiProtocol;
  const groups = buildLocalizedProtocolCategoryGroups({
    protocol,
    translate: (id: ETranslations) => id,
  });
  return buildProtocolCardBlocks({ groups, protocolName });
}

describe('buildProtocolCardBlocks', () => {
  it('gives a lending position its own block, named, with a table per kind', () => {
    const blocks = buildBlocks(
      [
        makePosition({
          groupId: 'lend',
          category: 'lending',
          poolName: 'Aave V3 Lending',
          assets: [makeAsset({ address: '0xa', symbol: 'WETH', value: 3.82 })],
          debts: [
            makeAsset({
              address: '0xd',
              symbol: 'cbBTC',
              value: 1.1,
              type: EDeFiAssetType.DEBT,
            }),
          ],
        }),
      ],
      'Aave V3',
    );
    expect(blocks).toHaveLength(1);
    const [block] = blocks;
    expect(block.name).toBe('Aave V3 Lending');
    expect(block.sections).toHaveLength(2);
    const [supplied, borrowed] = block.sections;
    expect(supplied.rows[0]).toMatchObject({
      name: 'WETH',
      isDebt: false,
      amountWithSymbol: false,
    });
    expect(supplied.rows[0].actions[0]).toMatchObject({ placement: 'balance' });
    expect(supplied.rows[0].actions[0].manageAsset?.symbol).toBe('WETH');
    expect(borrowed.rows[0]).toMatchObject({ name: 'cbBTC', isDebt: true });
    expect(borrowed.rows[0].actions[0]).toMatchObject({ placement: 'debt' });
  });

  it('names positions by their tokens when they share a name', () => {
    const [block] = buildBlocks([
      makePosition({
        groupId: 'a',
        category: 'deposit',
        poolName: 'Vault',
        assets: [makeAsset({ address: '0x1', symbol: 'PT-A', value: 1 })],
      }),
      makePosition({
        groupId: 'b',
        category: 'deposit',
        poolName: 'Vault',
        assets: [makeAsset({ address: '0x2', symbol: 'PT-B', value: 2 })],
      }),
    ]);
    expect(block.sections[0].rows.map((row) => row.name)).toEqual([
      'PT-A',
      'PT-B',
    ]);
    // The name is the symbol already.
    expect(block.sections[0].rows[0].amountWithSymbol).toBe(false);
  });

  it('names a position by its tokens when its name only repeats the header', () => {
    const [block] = buildBlocks([
      makePosition({
        groupId: 'a',
        category: 'deposit',
        poolName: 'Pendle V2 Deposit',
        assets: [makeAsset({ address: '0x1', symbol: 'PT-sUSDE', value: 1 })],
      }),
    ]);
    expect(block.sections[0].rows[0].name).toBe('PT-sUSDE');
  });

  it('keeps a position name that tells it apart', () => {
    const [block] = buildBlocks([
      makePosition({
        groupId: 'a',
        category: 'yield',
        poolName: 'Locked until 2026-10-12',
        assets: [makeAsset({ address: '0x1', symbol: 'USDT', value: 0.11 })],
      }),
    ]);
    expect(block.sections[0].rows[0]).toMatchObject({
      name: 'Locked until 2026-10-12',
      amountWithSymbol: true,
    });
  });

  it('keeps rewards in their position, with both actions', () => {
    const blocks = buildBlocks([
      makePosition({
        groupId: 'a',
        category: 'yield',
        poolName: 'Pool',
        assets: [makeAsset({ address: '0x1', symbol: 'crvUSD', value: 0.5 })],
        rewards: [
          makeAsset({
            address: '0x2',
            symbol: 'CRV',
            value: 0.01,
            type: EDeFiAssetType.REWARD,
          }),
        ],
      }),
    ]);
    const row = blocks[0].sections[0].rows[0];
    expect(row.rewards.map((asset) => asset.symbol)).toEqual(['CRV']);
    expect(row.actions.map((action) => action.placement)).toEqual([
      'balance',
      'rewards',
    ]);
    expect(hasCardRewards(blocks)).toBe(true);
  });

  it('has no rewards column without rewards', () => {
    const blocks = buildBlocks([
      makePosition({
        groupId: 'a',
        category: 'staking',
        poolName: 'Pool',
        assets: [makeAsset({ address: '0x1', symbol: 'ETH', value: 1.5 })],
      }),
    ]);
    expect(hasCardRewards(blocks)).toBe(false);
  });
});
