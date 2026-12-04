// Turns a protocol's category groups into labelled blocks of table rows.
// Outside lending and debts, a row is a whole position, so its rewards stay in
// it; a lending or debt-bearing position is a block of its own, its assets
// listed by what they are to it.
import { isProtocolAssetValueUnavailable } from '@onekeyhq/kit/src/components/DeFi/protocolValueUtils';
import {
  type ILocalizedProtocolCategoryGroup,
  type ILocalizedProtocolPositionItem,
  type IProtocolUnifiedRow,
  getProtocolPositionDisplayName,
} from '@onekeyhq/kit/src/utils/defiPositionUtils';
import { normalizeCategoryForAction } from '@onekeyhq/shared/src/utils/defiActionUtils';
import {
  EDeFiAssetType,
  type IDeFiAsset,
  type IDeFiProtocol,
} from '@onekeyhq/shared/types/defi';

import { getPositionUsdState } from '../ProtocolUnifiedTableUtils';

type IPosition = IDeFiProtocol['positions'][number];

export type IProtocolCardAction = {
  placement: 'balance' | 'rewards' | 'debt';
  position: IPosition;
  manageAsset?: IDeFiAsset;
};

export type IProtocolCardRow = {
  key: string;
  // The symbol stands in, as a letter, for a missing logo.
  tokens: { logo?: string; symbol?: string }[];
  name: string;
  assets: IDeFiAsset[];
  rewards: IDeFiAsset[];
  // False when the name already is the asset's symbol.
  amountWithSymbol: boolean;
  // The rewards count in.
  value: number;
  isDebt: boolean;
  isUnavailable: boolean;
  isPartial: boolean;
  actions: IProtocolCardAction[];
};

export type IProtocolCardSection = {
  key: string;
  // What the assets are to a lending or debt-bearing position: supplied,
  // borrowed, rewards.
  title?: string;
  rows: IProtocolCardRow[];
};

// One block per category, or per position when it is a lending or debt-bearing
// one.
export type IProtocolCardBlock = {
  key: string;
  label: string;
  // A lending or debt-bearing position's; other positions are named by their
  // row.
  name?: string;
  healthFactor?: number;
  sections: IProtocolCardSection[];
};

// The same models the action buttons resolve elsewhere, so every button
// resolves the same action.
function buildSectionedActionPosition(
  position: ILocalizedProtocolPositionItem,
): IPosition {
  const pick = (...types: string[]) =>
    position.sections
      .filter((section) => types.includes(section.assetType))
      .flatMap((section) => section.assets);
  return {
    groupId: position.groupId,
    category: position.category,
    poolName: position.poolName ?? '',
    poolFullName: position.poolFullName ?? position.poolName ?? '',
    value: position.value,
    assets: pick('supplied', 'other'),
    debts: pick('borrowed'),
    rewards: pick('rewards'),
    sourcePositions: position.sourcePositions,
  };
}

function isRewardAsset(asset: IProtocolUnifiedRow['primaryAssets'][number]) {
  return (
    asset.type === EDeFiAssetType.REWARD ||
    normalizeCategoryForAction(asset.category) === 'reward'
  );
}

function isRewardsOnlyRow(row: IProtocolUnifiedRow) {
  return (
    row.rewardsExtraAssets.length === 0 &&
    row.primaryAssets.length > 0 &&
    row.primaryAssets.every(isRewardAsset)
  );
}

// "Pendle V2 Deposit" under a Pendle V2 header, in the Deposit category, tells
// nothing the header and the label don't.
export function isGenericPositionName(
  name: string,
  protocolName: string,
  group: Pick<ILocalizedProtocolCategoryGroup, 'category' | 'categoryLabel'>,
) {
  const normalized = name.toLowerCase();
  const protocol = protocolName.toLowerCase();
  return (
    normalized === protocol ||
    normalized ===
      `${protocol} ${group.category.replace(/_/g, ' ')}`.toLowerCase() ||
    normalized === `${protocol} ${group.categoryLabel}`.toLowerCase()
  );
}

function toToken(asset: IDeFiAsset) {
  return { logo: asset.meta?.logoUrl, symbol: asset.symbol };
}

function buildUnifiedBlock(
  group: Extract<ILocalizedProtocolCategoryGroup, { kind: 'unified' }>,
  protocolName: string,
): IProtocolCardBlock {
  const nameCount = new Map<string, number>();
  for (const row of group.rows) {
    const { text } = row.positionDisplay;
    nameCount.set(text, (nameCount.get(text) ?? 0) + 1);
  }
  const isRewardsGroup =
    normalizeCategoryForAction(group.category) === 'reward';

  const rows = group.rows.map<IProtocolCardRow>((row) => {
    const rewardsOnly = isRewardsOnlyRow(row);
    const { text } = row.positionDisplay;
    const position: IPosition = {
      groupId: row.groupId,
      poolName: text,
      poolFullName: text,
      category: row.category,
      assets: rewardsOnly ? [] : row.primaryAssets,
      debts: [],
      rewards: rewardsOnly ? row.primaryAssets : row.rewardsExtraAssets,
      value: '0',
      sourcePositions: row.sourcePositions,
    };
    // Positions that share a name, or only repeat the header's, are told apart
    // by what they hold.
    const symbols = row.primaryAssets.map((asset) => asset.symbol).join(' + ');
    const usesSymbols =
      symbols.length > 0 &&
      ((nameCount.get(text) ?? 0) > 1 ||
        isGenericPositionName(text, protocolName, group));
    const name = usesSymbols ? symbols : text;
    const state = getPositionUsdState(
      row.primaryAssets,
      row.rewardsExtraAssets,
    );
    const placements: IProtocolCardAction['placement'][] = rewardsOnly
      ? []
      : ['balance'];
    if (position.rewards.length > 0) placements.push('rewards');
    // Where the label already says rewards, they are the position's balance.
    const isLabelledRewards = rewardsOnly && isRewardsGroup;
    return {
      key: row.rowKey,
      tokens: row.primaryAssets.map(toToken),
      name,
      assets: rewardsOnly && !isLabelledRewards ? [] : row.primaryAssets,
      rewards: isLabelledRewards ? [] : position.rewards,
      amountWithSymbol: !(
        row.primaryAssets.length === 1 && row.primaryAssets[0].symbol === name
      ),
      value: state.value,
      isDebt: false,
      isUnavailable: !state.hasAvailableValue,
      isPartial: state.hasAvailableValue && state.hasUnavailableValue,
      actions: placements.map((placement) => ({ placement, position })),
    };
  });
  return {
    key: group.groupKey,
    label: group.categoryLabel,
    sections: [{ key: group.groupKey, rows }],
  };
}

const SECTION_PLACEMENT = {
  supplied: 'balance',
  other: 'balance',
  borrowed: 'debt',
  rewards: 'rewards',
} as const;

function buildSectionedBlock({
  group,
  position,
  protocolName,
}: {
  group: Extract<ILocalizedProtocolCategoryGroup, { kind: 'sectioned' }>;
  position: ILocalizedProtocolPositionItem;
  protocolName: string;
}): IProtocolCardBlock {
  const actionPosition = buildSectionedActionPosition(position);
  return {
    key: position.positionKey,
    label: group.categoryLabel,
    // Always named: markets of one protocol are told apart here.
    name: getProtocolPositionDisplayName(position) ?? protocolName,
    healthFactor: position.healthFactor ?? undefined,
    sections: position.sections
      .filter((section) => section.assets.length > 0)
      .map((section) => ({
        key: section.key,
        title: section.title,
        rows: section.assets.map<IProtocolCardRow>((asset, index) => ({
          key: `${section.key}-${asset.address}-${index}`,
          tokens: [toToken(asset)],
          name: asset.symbol,
          assets: [asset],
          rewards: [],
          amountWithSymbol: false,
          value: asset.value,
          isDebt: section.assetType === 'borrowed',
          isUnavailable: isProtocolAssetValueUnavailable(asset),
          isPartial: false,
          actions: [
            {
              placement: SECTION_PLACEMENT[section.assetType],
              position: actionPosition,
              manageAsset: asset,
            },
          ],
        })),
      })),
  };
}

export function buildProtocolCardBlocks({
  groups,
  protocolName,
}: {
  groups: ILocalizedProtocolCategoryGroup[];
  protocolName: string;
}): IProtocolCardBlock[] {
  return groups.flatMap((group) =>
    group.kind === 'sectioned'
      ? group.positions.map((position) =>
          buildSectionedBlock({ group, position, protocolName }),
        )
      : [buildUnifiedBlock(group, protocolName)],
  );
}

export function hasCardRewards(blocks: IProtocolCardBlock[]) {
  return blocks.some((block) =>
    block.sections.some((section) =>
      section.rows.some((row) => row.rewards.length > 0),
    ),
  );
}
