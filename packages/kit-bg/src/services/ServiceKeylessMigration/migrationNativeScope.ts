import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  migrationNetAsset,
  migrationSpendable,
} from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import { migrationNativeRisks } from '@onekeyhq/shared/src/utils/keylessMigrationSelection';
import {
  type IKeylessMigrationAssetItem as IAsset,
  type IKeylessMigrationPlan,
  type IMigrationExecutionRequest,
  type IMigrationNativeReview,
  EKeylessMigrationItemStatus as Status,
} from '@onekeyhq/shared/types/keylessMigration';

import { sumTotalFiatValue } from './keylessMigrationHelpers';
import {
  type MigrationSession,
  checkedSelection,
  sameDestinationAndAsset,
} from './migrationSession';

import type { IStoredMigrationPlanState } from './migrationBatch';

// The risk acknowledgement opens an inventory. It is not a signing request.
// Only the subsequent fee pass can supply the amounts and caps to authorize.
export type IMigrationNativeScope = {
  id: string;
  signOnly: boolean;
  required: IMigrationNativeReview['required'];
  reviewedFailures: ReadonlySet<IAsset>;
  coins: Map<string, IAsset>;
  excludedItemIds?: string[];
};

export function nativePreview(
  state: IStoredMigrationPlanState,
  reviewId: string,
): IKeylessMigrationPlan | undefined {
  const { preview, nativeScope: scope } = state;
  if (!scope || scope.id !== reviewId || !preview) return;
  const session = scope.signOnly
    ? state.sessions.simulation
    : state.sessions.live;
  const chains = session
    .nativeChains(preview)
    .map((chain) => ({
      ...chain,
      items: chain.items.filter((row) => {
        const coin = scope.coins.get(row.id);
        return row.isNative && coin && sameDestinationAndAsset(row, coin);
      }),
    }))
    .filter((chain) => chain.items.length > 0);
  const items = chains.flatMap((chain) => chain.items);
  if (items.length !== scope.coins.size) return;
  return {
    ...preview,
    chains,
    items,
    signOnly: scope.signOnly,
    excludedItemIds: scope.excludedItemIds ?? [],
    hasNativeGasItems: true,
    hasNonNativeTokenItems: false,
    totalItemCount: items.length,
    readyItemCount: items.length,
    unsupportedChainCount: 0,
    totalFiatValue: sumTotalFiatValue(items),
  };
}

export function checkNativeScope(
  scope: IMigrationNativeScope | undefined,
  confirmation: IMigrationExecutionRequest['nativeConfirmation'],
  signOnly: boolean,
) {
  if (
    !scope ||
    !confirmation ||
    scope.id !== confirmation.reviewId ||
    scope.signOnly !== signOnly ||
    !scope.required.every((check) => confirmation.checks.includes(check))
  ) {
    throw new OneKeyLocalError('Confirm the native transfers before signing.');
  }
  return scope;
}

export function confirmedNativeItems(
  state: IStoredMigrationPlanState,
  session: MigrationSession,
  request: IMigrationExecutionRequest,
) {
  const scope = checkNativeScope(
    state.nativeScope,
    request.nativeConfirmation,
    request.signOnly !== false,
  );
  if (
    !scope.excludedItemIds ||
    state.execution ||
    state.plan.signOnly !== scope.signOnly
  ) {
    throw new OneKeyLocalError('Review the native transfer selection again.');
  }
  const selected = checkedSelection(
    state.plan.items,
    request.selectedItemIds ?? [],
    (row) => {
      const coin = scope.coins.get(row.id);
      return (
        !!coin &&
        sameDestinationAndAsset(row, coin) &&
        row.isNative &&
        row.isNativeMaxSweep &&
        row.status === Status.Ready &&
        !!row.targetAddress &&
        !!migrationSpendable(row) &&
        !session.completed(row)
      );
    },
  );
  const { required } = migrationNativeRisks(
    selected,
    session.nativeAssets(state),
    session.history,
  );
  // A new failure holds only its own sweep in the execution queue.
  if (
    !required.every(
      (check) => check === 'failed' || scope.required.includes(check),
    )
  ) {
    throw new OneKeyLocalError('Review the remaining tokens again.');
  }
  return selected.map((row) => ({
    ...migrationNetAsset(row),
    approvedGrossBalance: row.approvedGrossBalance ?? row.balanceParsed,
  }));
}
