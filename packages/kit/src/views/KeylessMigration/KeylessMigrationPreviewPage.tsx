import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  CommonActions,
  useFocusEffect,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import { isEqual } from 'lodash';
import { useIntl } from 'react-intl';

import { Dialog, Page, Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EAccountManagerStacksRoutes,
  type IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';
import {
  EKeylessMigrationItemStatus,
  type IKeylessMigrationPlan,
} from '@onekeyhq/shared/types/keylessMigration';

import { KeylessMigrationPreviewContent } from './components/KeylessMigrationPreviewContent';
import { PreviewFooter } from './components/PreviewFooter';
import { KeylessMigrationCloseButton } from './KeylessMigrationCloseButton';
import { KeylessMigrationExitPrevent } from './KeylessMigrationExitPrevent';
import { KeylessMigrationStepBar } from './KeylessMigrationStepBar';
import { getKeylessMigrationCopy } from './keylessSunsetCopy';
import {
  requestMigrationSubsidyChoice,
  useMigrationSubsidyLogin,
} from './useMigrationSubsidy';
import { usePreviewSelection } from './usePreviewSelection';

import type { NavigationProp, RouteProp } from '@react-navigation/native';

type IRouteProp = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationPreview
>;

type IScanRoute = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationScanning
>;

export function KeylessMigrationPreviewPage() {
  const intl = useIntl();
  const copy = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );
  const navigation = useAppNavigation();
  const stack = useNavigation<NavigationProp<IAccountManagerStacksParamList>>();
  const route = useRoute<IRouteProp>();
  const {
    sourceWalletId,
    sourceIndexedAccountIds,
    networkIds,
    targetWalletId,
    targetIndexedAccountId,
    planId,
    remainingNetworkIds,
    nativeConfirmation,
  } = route.params;

  const [plan, setPlan] = useState<IKeylessMigrationPlan | undefined>(
    undefined,
  );
  const selection = usePreviewSelection(plan);
  const { resetFilter } = selection;
  const loginForSubsidy = useMigrationSubsidyLogin();
  const proceedingRef = useRef(false);
  const selectedRef = useRef(selection.selected);
  selectedRef.current = selection.selected;
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const focusedRef = useRef(false);
  const hasLoadedPlanRef = useRef(false);
  const activePlanIdRef = useRef(planId);

  useEffect(() => {
    activePlanIdRef.current = planId;
    hasLoadedPlanRef.current = false;
  }, [planId]);

  const loadPlan = useCallback(
    async (id: string, silent = false) => {
      if (!silent) {
        setLoading(true);
      }
      try {
        const loaded =
          await backgroundApiProxy.serviceKeylessMigration.getMigrationPlan({
            planId: id,
            forPreview: true,
            ...(nativeConfirmation
              ? { nativeReviewId: nativeConfirmation.reviewId }
              : undefined),
          });
        if (!focusedRef.current || id !== activePlanIdRef.current) return;
        if (!loaded) {
          defaultLogger.wallet.keylessMigration.previewUserAction({
            planId: id,
            action: 'planExpired',
          });
        }
        hasLoadedPlanRef.current = true;
        // Selection edits belong to the current plan object. A refocus after
        // closing Gallery can return a fresh copy of the same preview.
        setPlan((current) =>
          silent && isEqual(current, loaded) ? current : loaded,
        );
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [nativeConfirmation],
  );

  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      void loadPlan(planId, hasLoadedPlanRef.current);
      return () => {
        focusedRef.current = false;
      };
    }, [loadPlan, planId]),
  );

  // Back returns to the scan results. Keep any unchecked assets excluded
  // when the user opens a fresh preview after scanning more networks.
  useEffect(() => {
    if (nativeConfirmation || !plan || plan.planId !== planId) return;
    const state = stack.getState();
    const previous = state.routes.find(
      (item, index): item is IScanRoute =>
        index === state.index - 1 &&
        item.name === EAccountManagerStacksRoutes.KeylessMigrationScanning,
    );
    if (
      !previous ||
      previous.params.sourceWalletId !== sourceWalletId ||
      previous.params.targetWalletId !== targetWalletId
    )
      return;
    const saved = previous.params.excludedItemIds ?? [];
    if (
      saved.length === selection.excluded.size &&
      saved.every((id) => selection.excluded.has(id))
    )
      return;
    stack.dispatch({
      ...CommonActions.setParams({
        excludedItemIds: Array.from(selection.excluded),
      }),
      source: previous.key,
    });
  }, [
    nativeConfirmation,
    plan,
    planId,
    selection.excluded,
    sourceWalletId,
    stack,
    targetWalletId,
  ]);

  const pushToPreTransfer = useCallback(
    async (
      targetPlan: IKeylessMigrationPlan,
      acknowledgedSkippedUnsupportedCount?: number,
    ) => {
      const isCurrent = () =>
        focusedRef.current &&
        activePlanIdRef.current === targetPlan.planId &&
        selectedRef.current === selection.selected;
      if (proceedingRef.current || !selection.selected.length || !isCurrent())
        return;
      proceedingRef.current = true;
      setBusy(true);
      try {
        let skipSubsidy = false;
        const signedIn = await backgroundApiProxy.servicePrime
          .isLoggedIn()
          .catch(() => false);
        if (!isCurrent()) return;
        if (!signedIn) {
          const choice = await requestMigrationSubsidyChoice(intl);
          if (!choice || !isCurrent()) return;
          if (choice === 'login') {
            if (!(await loginForSubsidy(targetPlan.planId)) || !isCurrent())
              return;
          } else {
            skipSubsidy = true;
            defaultLogger.wallet.keylessMigration.previewUserAction({
              planId: targetPlan.planId,
              action: 'skipSubsidyLogin',
            });
          }
        }
        await backgroundApiProxy.serviceKeylessMigration.selectMigrationItems({
          planId: targetPlan.planId,
          selectedItemIds: selection.selected.map((item) => item.id),
          ...(nativeConfirmation
            ? { nativeConfirmation, signOnly: targetPlan.signOnly }
            : undefined),
          ...(skipSubsidy ? { skipSubsidy } : undefined),
        });
      } catch {
        if (isCurrent()) Toast.error({ title: copy.preview.selectionError });
        return;
      } finally {
        proceedingRef.current = false;
        setBusy(false);
      }
      if (!isCurrent()) return;
      defaultLogger.wallet.keylessMigration.previewUserAction({
        planId: targetPlan.planId,
        action: 'proceedToPreTransfer',
      });
      resetFilter();
      const nextParams = {
        ...(nativeConfirmation ? { nativeConfirmation } : undefined),
        planId: targetPlan.planId,
        sourceWalletId: targetPlan.sourceWalletId,
        sourceIndexedAccountIds,
        networkIds,
        targetWalletId: targetPlan.targetWalletId,
        targetIndexedAccountId:
          targetPlan.targetIndexedAccountId ?? targetIndexedAccountId,
        remainingNetworkIds: remainingNetworkIds ?? [],
        ...(acknowledgedSkippedUnsupportedCount
          ? { acknowledgedSkippedUnsupportedCount }
          : undefined),
      };
      if (nativeConfirmation) {
        // Keep the original full inventory immediately below this sub-flow.
        navigation.replace(
          EAccountManagerStacksRoutes.KeylessMigrationPreTransfer,
          nextParams,
        );
      } else {
        navigation.push(
          EAccountManagerStacksRoutes.KeylessMigrationPreTransfer,
          nextParams,
        );
      }
    },
    [
      nativeConfirmation,
      navigation,
      networkIds,
      intl,
      loginForSubsidy,
      resetFilter,
      selection.selected,
      copy.preview.selectionError,
      remainingNetworkIds,
      sourceIndexedAccountIds,
      targetIndexedAccountId,
    ],
  );

  const handleProceedToPreTransfer = useCallback(() => {
    if (!plan) return;
    const skippedUnsupportedCount = selection.unavailable.filter(
      (item) => item.status === EKeylessMigrationItemStatus.UnsupportedTarget,
    ).length;

    if (skippedUnsupportedCount > 0) {
      const dialog = Dialog.show({
        tone: 'warning',
        title: copy.preview.skippedDialogTitle,
        description: copy.preview.unavailableSummary(skippedUnsupportedCount),
        onCancelText: copy.preview.reviewUnavailable,
        cancelButtonProps: { testID: 'keyless-preview-review-unavailable' },
        onCancel: () => {
          selection.resetFilter(true);
        },
        onConfirmText: intl.formatMessage({
          id: ETranslations.global_continue,
        }),
        confirmButtonProps: {
          variant: 'primary',
          testID: 'keyless-preview-skipped-continue-btn',
        },
        onConfirm: async () => {
          await dialog.close();
          await pushToPreTransfer(plan, skippedUnsupportedCount);
        },
      });
      return;
    }

    void pushToPreTransfer(plan);
  }, [copy.preview, intl, plan, pushToPreTransfer, selection]);

  return (
    <Page scrollEnabled={false}>
      <Page.Header
        title={copy.preview.title}
        headerRight={() => <KeylessMigrationCloseButton galleryStep="step6b" />}
      />
      <KeylessMigrationStepBar currentStep={6} />
      <Page.Body>
        <KeylessMigrationPreviewContent
          loading={loading}
          selection={selection}
          plan={plan}
          incompleteScan={
            !!(route.params.hasFailedScans || remainingNetworkIds?.length)
          }
        />
      </Page.Body>
      {!loading && !plan ? (
        <Page.Footer
          onConfirm={() => navigation.pop()}
          onConfirmText={copy.preview.backToScan}
          confirmButtonProps={{ testID: 'keyless-migration-back-to-scan-btn' }}
        />
      ) : null}
      {plan && plan.chains.length > 0 ? (
        <Page.Footer>
          <PreviewFooter
            selection={selection}
            busy={busy}
            onNext={handleProceedToPreTransfer}
          />
        </Page.Footer>
      ) : null}
      <KeylessMigrationExitPrevent />
    </Page>
  );
}

export default KeylessMigrationPreviewPage;
