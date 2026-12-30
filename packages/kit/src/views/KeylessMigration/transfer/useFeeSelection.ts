import { useCallback, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  computeApprovedMaxFee,
  isMigrationSponsored,
  isMigrationSubmitted,
  migrationFeeRisk,
  migrationFundingKey,
  migrationSelfPay,
} from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import { getMigrationFeeOrder } from '@onekeyhq/shared/src/utils/keylessMigrationOrder';
import {
  evaluateMigrationSelection,
  migrationBlock,
  migrationCanCheck,
} from '@onekeyhq/shared/src/utils/keylessMigrationSelection';
import {
  type IKeylessMigrationAssetItem as IAsset,
  type IKeylessMigrationPlan as IPlan,
  type IKeylessMigrationProgress as IProgress,
  EKeylessMigrationItemStatus as Status,
} from '@onekeyhq/shared/types/keylessMigration';

export function estimatingRows(plan: IPlan, progress?: IProgress) {
  const completed = new Map(progress?.items.map((item) => [item.id, item]));
  const active = new Set(progress?.activeItemIds ?? []);
  if (progress?.currentItemId) active.add(progress.currentItemId);
  return getMigrationFeeOrder(plan.items).map(
    (item) =>
      completed.get(item.id) ?? {
        ...item,
        status: active.has(item.id) ? Status.Building : Status.Ready,
        payer: 'user' as const,
        sponsoredFee: undefined,
        usesTronEnergySubsidy: undefined,
        estimatedFeeNative: undefined,
        estimatedFeeFiat: undefined,
      },
  );
}

export type IUserFeeIntent = 'unchecked' | 'checked_normal' | 'checked_risk';

type IModeChoices = {
  intents: Map<string, IUserFeeIntent>;
  lockedUnselected: Set<string>;
};

export type IQuoteRefreshDiff = {
  downgradedIds: string[];
  improvedIds: string[];
};

function extractPlanInputs(plan: IPlan) {
  const completed = new Set(
    plan.previousItems?.filter(isMigrationSubmitted).map((row) => row.id),
  );
  const items = plan.items.filter((item) => !completed.has(item.id));
  const balances = new Map<string, string>();
  for (const chain of plan.chains) {
    const row = chain.items[0];
    if (row && chain.nativeBalance !== undefined)
      balances.set(migrationFundingKey(row), chain.nativeBalance);
  }
  return { items, balances };
}

function isItemDowngradedOnRefresh(before: IAsset | undefined, latest: IAsset) {
  if (!migrationCanCheck(latest, 'ready')) return true;
  if (!before) return false;
  const beforePay = migrationSelfPay(before);
  const latestPay = migrationSelfPay(latest);
  if (!beforePay || !latestPay) return true;
  // Lost sponsorship or 0-fee self-pay turned into paid fee.
  if (
    (isMigrationSponsored(before) && !isMigrationSponsored(latest)) ||
    (beforePay.isZero() && latestPay.gt(0))
  ) {
    return true;
  }
  // Newly uneconomic or newly unpriced risk.
  const beforeRisk = migrationFeeRisk(before);
  const latestRisk = migrationFeeRisk(latest);
  if (
    (latestRisk === 'uneconomic' && beforeRisk !== 'uneconomic') ||
    (!!latestRisk && !beforeRisk)
  ) {
    return true;
  }
  // Exceeded previously displayed approved max fee cap.
  const prevCap =
    before.approvedMaxFeeNative ??
    computeApprovedMaxFee(before)?.approvedMaxFeeNative;
  if (prevCap !== undefined && latestPay.gt(prevCap)) {
    return true;
  }
  return false;
}

const EMPTY_MODE_CHOICES: IModeChoices = {
  intents: new Map(),
  lockedUnselected: new Set(),
};

export function useFeeSelection(plan: IPlan | undefined, signOnly?: boolean) {
  const [choicesByMode, updateChoices] = useState<{
    live?: IModeChoices;
    simulation?: IModeChoices;
  }>({});
  const mode = signOnly ? 'simulation' : 'live';
  const modeState = choicesByMode[mode] ?? EMPTY_MODE_CHOICES;
  const modeStateRef = useRef(modeState);
  modeStateRef.current = modeState;

  const { rows, selected, payable, shortfalls } = useMemo(() => {
    if (!plan) return evaluateMigrationSelection([]);
    const { items, balances } = extractPlanInputs(plan);
    const backendChoices = new Map(
      plan.feeChoices?.map((row) => [row.id, row.checked]),
    );
    const choices = new Map<string, boolean>();
    for (const item of items) {
      const intent = modeState.intents.get(item.id);
      if (intent === 'unchecked' || modeState.lockedUnselected.has(item.id)) {
        choices.set(item.id, false);
      } else if (intent === 'checked_risk') {
        choices.set(item.id, true);
      } else if (intent === 'checked_normal') {
        choices.set(item.id, !migrationFeeRisk(item));
      } else if (backendChoices.has(item.id)) {
        const saved = backendChoices.get(item.id);
        choices.set(item.id, !!saved);
      }
    }
    return evaluateMigrationSelection(items, choices, balances);
  }, [modeState, plan]);

  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const payableRef = useRef(payable);
  payableRef.current = payable;

  const change = useCallback(
    (items: IAsset[], checked: boolean) => {
      if (!plan || !items.length) return;
      const touchedIds = new Set(items.map((row) => row.id));
      const releasedFundingKeys = !checked
        ? new Set(items.map(migrationFundingKey))
        : undefined;
      updateChoices((previous) => {
        const current = previous[mode] ?? EMPTY_MODE_CHOICES;
        const nextIntents = new Map(current.intents);
        const nextLocked = new Set(current.lockedUnselected);

        // Releasing a shared fee budget can make other underfunded rows on the
        // same source address eligible; keep them unselected until explicitly picked.
        if (releasedFundingKeys?.size) {
          for (const row of rowsRef.current) {
            if (
              !touchedIds.has(row.id) &&
              !selectedRef.current.has(row.id) &&
              releasedFundingKeys.has(migrationFundingKey(row))
            ) {
              nextLocked.add(row.id);
            }
          }
        }

        for (const item of items) {
          if (checked) {
            nextLocked.delete(item.id);
            nextIntents.set(
              item.id,
              migrationFeeRisk(item) ? 'checked_risk' : 'checked_normal',
            );
          } else {
            nextLocked.delete(item.id);
            nextIntents.set(item.id, 'unchecked');
          }
        }
        return {
          ...previous,
          [mode]: { intents: nextIntents, lockedUnselected: nextLocked },
        };
      });
      if (signOnly === undefined) return;
      void backgroundApiProxy.serviceKeylessMigration.rememberMigrationFeeChoices(
        {
          planId: plan.planId,
          signOnly,
          ids: items.map((row) => row.id),
          checked,
        },
      );
    },
    [mode, plan, signOnly],
  );

  const unlockItems = useCallback(
    (ids?: string[]) => {
      updateChoices((previous) => {
        const current = previous[mode];
        if (!current || !current.lockedUnselected.size) return previous;
        const nextLocked = new Set(current.lockedUnselected);
        if (!ids) {
          nextLocked.clear();
        } else {
          for (const id of ids) nextLocked.delete(id);
        }
        return {
          ...previous,
          [mode]: {
            intents: current.intents,
            lockedUnselected: nextLocked,
          },
        };
      });
    },
    [mode],
  );

  const reconcileQuoteRefresh = useCallback(
    (nextPlan: IPlan): IQuoteRefreshDiff => {
      const prevRows = rowsRef.current;
      const prevSelected = selectedRef.current;
      const prevPayableIds = new Set(payableRef.current.map((row) => row.id));
      const prevById = new Map(prevRows.map((row) => [row.id, row]));
      const { items: nextItems, balances: nextBalances } =
        extractPlanInputs(nextPlan);
      const current = modeStateRef.current;
      const nextIntents = new Map(current.intents);
      const nextLocked = new Set(current.lockedUnselected);

      const candidateChoices = new Map<string, boolean>();
      for (const item of nextItems) {
        if (!prevSelected.has(item.id)) {
          candidateChoices.set(item.id, false);
        } else if (isItemDowngradedOnRefresh(prevById.get(item.id), item)) {
          candidateChoices.set(item.id, false);
        } else {
          candidateChoices.set(item.id, true);
        }
      }

      const evaluated = evaluateMigrationSelection(
        nextItems,
        candidateChoices,
        nextBalances,
      );

      const nextPayableIds = new Set(evaluated.payable.map((row) => row.id));
      const downgradedIds: string[] = [];
      for (const id of prevSelected) {
        const stillPresent = nextItems.some((row) => row.id === id);
        const itemDowngraded = !evaluated.selected.has(id);
        const newlyUnderfunded =
          prevPayableIds.has(id) && !nextPayableIds.has(id);
        if (stillPresent && (itemDowngraded || newlyUnderfunded)) {
          downgradedIds.push(id);
          if (nextIntents.get(id) !== 'unchecked') {
            nextIntents.delete(id);
          }
          nextLocked.add(id);
        }
      }

      // Compute remaining budget per source after keeping safe selected items,
      // to identify previously risky/blocked unselected items that became economical
      // without silently auto-selecting them.
      const remainingByFunding = new Map<string, BigNumber>();
      for (const [key, bal] of nextBalances) {
        remainingByFunding.set(key, new BigNumber(bal));
      }
      for (const item of evaluated.payable) {
        if (!item.isNative) {
          const fee = migrationSelfPay(item);
          const key = migrationFundingKey(item);
          if (fee && remainingByFunding.has(key)) {
            remainingByFunding.set(
              key,
              BigNumber.max(
                0,
                (remainingByFunding.get(key) ?? new BigNumber(0)).minus(fee),
              ),
            );
          }
        }
      }

      const improvedIds: string[] = [];
      for (const item of nextItems) {
        if (!prevSelected.has(item.id)) {
          const intent = nextIntents.get(item.id);
          if (intent !== 'unchecked') {
            // Strict one-way safety: never silently auto-select previously unselected items.
            nextLocked.add(item.id);
            const prev = prevById.get(item.id);
            const wasBlockedOrRisky =
              !!prev &&
              (!migrationCanCheck(prev, 'ready') ||
                !!migrationBlock(prev) ||
                !!migrationFeeRisk(prev));
            const nowCleanAndCheckable =
              migrationCanCheck(item, 'ready') &&
              !migrationBlock(item) &&
              !migrationFeeRisk(item);
            if (wasBlockedOrRisky && nowCleanAndCheckable) {
              const fee = migrationSelfPay(item);
              const key = migrationFundingKey(item);
              const budgetOk =
                item.isNative ||
                !fee ||
                !remainingByFunding.has(key) ||
                fee.lte(remainingByFunding.get(key) ?? 0);
              if (budgetOk) improvedIds.push(item.id);
            }
          }
        }
      }

      const nextState = {
        intents: nextIntents,
        lockedUnselected: nextLocked,
      };
      modeStateRef.current = nextState;
      updateChoices((previous) => ({
        ...previous,
        [mode]: nextState,
      }));

      if (signOnly !== undefined && downgradedIds.length > 0) {
        void backgroundApiProxy.serviceKeylessMigration.rememberMigrationFeeChoices(
          {
            planId: nextPlan.planId,
            signOnly,
            ids: downgradedIds,
            checked: false,
          },
        );
      }

      return { downgradedIds, improvedIds };
    },
    [mode, signOnly],
  );

  const chosen = useMemo(
    () => rows.filter((item) => selected.has(item.id)),
    [rows, selected],
  );

  return {
    rows,
    selected,
    payable,
    shortfalls,
    change,
    unlockItems,
    reconcileQuoteRefresh,
    chosen,
  };
}
