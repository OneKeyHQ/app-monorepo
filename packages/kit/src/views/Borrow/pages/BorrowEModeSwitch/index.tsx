import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Notice,
  Page,
  SizableText,
  Skeleton,
  YStack,
} from '@onekeyhq/components';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { useHandleAppStateActive } from '@onekeyhq/kit/src/hooks/useHandleAppStateActive';
import { usePrevious } from '@onekeyhq/kit/src/hooks/usePrevious';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useBorrowEModeStatus } from '@onekeyhq/kit/src/views/Borrow/hooks/useBorrowEModeStatus';
import { useBorrowHealthFactor } from '@onekeyhq/kit/src/views/Borrow/hooks/useBorrowHealthFactor';
import { useStakingPendingTxsByInfo } from '@onekeyhq/kit/src/views/Earn/hooks/useStakingPendingTxs';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalStakingParamList } from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { DiscoveryBrowserProviderMirror } from '../../../Discovery/components/DiscoveryBrowserProviderMirror';
import { EarnProviderMirror } from '../../../Earn/EarnProviderMirror';
import {
  EARN_FULL_WIDTH_BUTTONS,
  EARN_HALF_BUTTON,
} from '../../../Staking/components/EarnFormFooter';
import { useEarnAccount } from '../../../Staking/hooks/useEarnAccount';

import { EModeAssetsTable } from './EModeAssetsTable';
import { EModeCategorySelect } from './EModeCategorySelect';
import { EModeImpactSection } from './EModeImpactSection';
import {
  E_MODE_PENDING_GUARD_ACTIONS,
  buildEModeRows,
  buildNeedActionItems,
  isEModeBorrowActionTag,
  isEModeFocusActivationPending,
  isEModePendingGuardActive,
  reconcileEModeSelection,
  resolveEModeViewState,
} from './emodeUtils';
import { useEModeSwitch } from './useEModeSwitch';

type IPendingPickerSelection = {
  scopeKey: string;
  target: number;
  refreshed: boolean;
};

function BorrowEModeSwitchView() {
  const route = useAppRoute<
    IModalStakingParamList,
    EModalStakingRoutes.BorrowEModeSwitch
  >();
  const {
    accountId: routeAccountId,
    indexedAccountId,
    networkId,
    provider,
    marketAddress,
    providerLogoURI,
  } = route.params;
  const intl = useIntl();
  const navigation = useAppNavigation();
  const isFocused = useRouteIsFocused();
  const [userSelection, setUserSelection] = useState<number | null>(null);
  const [pendingPickerSelection, setPendingPickerSelection] =
    useState<IPendingPickerSelection | null>(null);
  const pickerScopeRef = useRef<string | null>(null);
  // Whether the picker reported a pick before it popped. Its onSelect fires
  // ahead of the pop, so the answer is known by the time this page refocuses.
  const pickerPickedRef = useRef(false);
  const clearPickerScope = useCallback(() => {
    pickerScopeRef.current = null;
  }, []);
  useHandleAppStateActive(clearPickerScope);
  const { earnAccount } = useEarnAccount({
    networkId,
    accountId: routeAccountId,
    indexedAccountId,
  });
  const accountId = earnAccount?.account?.id || routeAccountId || '';

  const scopeKey = JSON.stringify([
    networkId,
    provider.toLowerCase(),
    marketAddress,
    accountId,
  ]);
  const returningFromPicker = isFocused && pickerScopeRef.current === scopeKey;
  const pendingSelection =
    pendingPickerSelection?.scopeKey === scopeKey
      ? pendingPickerSelection
      : null;

  const {
    eModeStatus,
    isInitialLoading,
    isLoading: statusLoading,
    isError,
    refresh,
  } = useBorrowEModeStatus({
    networkId,
    provider,
    marketAddress,
    accountId,
    enabled: !!accountId,
    revalidateOnFocus: !returningFromPicker,
  });
  const currentEModeId = eModeStatus?.eModeId ?? null;
  const {
    healthFactorData,
    isLoading: currentHealthFactorLoading,
    refresh: refreshHealthFactor,
  } = useBorrowHealthFactor({
    networkId,
    provider,
    marketAddress,
    accountId,
    enabled: !!accountId,
  });
  const rows = useMemo(
    () =>
      buildEModeRows(
        eModeStatus,
        intl.formatMessage({ id: ETranslations.defi_emode_off }),
      ),
    [eModeStatus, intl],
  );
  const getCategoryLabel = useCallback(
    (id: number) => rows.find((row) => row.eModeId === id)?.displayLabel,
    [rows],
  );

  const {
    check,
    isChecking,
    isSubmitting,
    runCheck,
    resetTarget,
    confirmSwitch,
  } = useEModeSwitch({
    networkId,
    accountId,
    provider,
    marketAddress,
    providerLogoURI,
    onSwitched: () => {
      void refresh();
      navigation.pop();
    },
    getCategoryLabel,
  });

  const availableIds = useMemo(() => rows.map((row) => row.eModeId), [rows]);
  const selection = useMemo(
    () =>
      pendingSelection
        ? {
            effectiveSelection: pendingSelection.target,
            userSelection: pendingSelection.target,
            resetTarget: false,
          }
        : reconcileEModeSelection({
            statusCurrentId: currentEModeId,
            userSelection,
            availableIds,
          }),
    [availableIds, currentEModeId, pendingSelection, userSelection],
  );

  const retainedTargetRef = useRef(selection.userSelection);
  retainedTargetRef.current = selection.userSelection;
  const refreshManagementState = useCallback(async () => {
    const selectedTarget = retainedTargetRef.current;
    await Promise.all([
      refresh(),
      refreshHealthFactor(),
      selectedTarget === null ? Promise.resolve() : runCheck(selectedTarget),
    ]);
  }, [refresh, refreshHealthFactor, runCheck]);
  const pendingTagMatcher = useCallback(
    (tag: string) =>
      isEModeBorrowActionTag({
        tag,
        provider,
        actions: E_MODE_PENDING_GUARD_ACTIONS,
      }),
    [provider],
  );
  const {
    pendingCount,
    isLoading: pendingHistoryLoading,
    isPendingHistoryVerified,
    refreshPending,
  } = useStakingPendingTxsByInfo({
    networkIds: [networkId],
    accountId,
    indexedAccountId,
    tagMatcher: pendingTagMatcher,
    onRefresh: refreshManagementState,
    onRefreshDelayMs: 3000,
    revalidateOnFocus: !returningFromPicker,
  });
  const previousIsFocused = usePrevious(isFocused);
  const focusActivationPending = isEModeFocusActivationPending({
    isFocused,
    previousIsFocused,
  });
  useEffect(() => {
    if (!focusActivationPending) {
      return;
    }
    // Both refs describe one trip to the picker and this focus return ends it,
    // so consume them together: whatever comes back next is judged on its own.
    const pickedInPicker = pickerPickedRef.current;
    const cancelledPicker = returningFromPicker && !pickedInPicker;
    pickerScopeRef.current = null;
    pickerPickedRef.current = false;
    if (cancelledPicker) {
      // A cancelled picker reported nothing, yet its own request may have seen
      // a newer status than this page holds. Refresh the status alone: a moved
      // current id re-runs the retained check through the revalidation effect
      // below, while the pending-history reload, which is what locks the
      // footer, stays skipped because no transaction could have started while
      // the picker was up.
      void refresh();
      return;
    }
    if (
      !returningFromPicker &&
      // Resuming the app drops the picker scope, so a pick made afterwards
      // comes back here looking like a plain focus return. It already ran its
      // own check on the way out; running a second one here would only issue
      // an identical request for the same target.
      !pickedInPicker &&
      !pendingSelection &&
      selection.userSelection !== null
    ) {
      void runCheck(selection.userSelection);
    }
  }, [
    focusActivationPending,
    pendingSelection,
    refresh,
    returningFromPicker,
    runCheck,
    selection.userSelection,
  ]);
  const pendingGuardActive = isEModePendingGuardActive({
    pendingHistoryLoading,
    isPendingHistoryVerified,
    pendingCount,
    focusRevalidating: focusActivationPending && !returningFromPicker,
  });
  // A pending-transaction read that failed or timed out says so and offers
  // Retry: the footer stays closed, with no spinner that never ends
  const pendingHistoryFailed =
    pendingHistoryLoading === false && !isPendingHistoryVerified;

  useEffect(() => {
    if (selection.resetTarget && userSelection !== null) {
      setUserSelection(null);
      resetTarget();
    }
  }, [resetTarget, selection.resetTarget, userSelection]);

  const previousCurrentIdRef = useRef<number | null>(null);
  const requiresRevalidation =
    !pendingSelection &&
    currentEModeId !== null &&
    previousCurrentIdRef.current !== null &&
    previousCurrentIdRef.current !== currentEModeId &&
    selection.userSelection !== null &&
    !selection.resetTarget;
  useEffect(() => {
    previousCurrentIdRef.current = currentEModeId;
    if (requiresRevalidation && selection.userSelection !== null) {
      void runCheck(selection.userSelection);
    }
  }, [currentEModeId, requiresRevalidation, runCheck, selection.userSelection]);

  // A disagreeing picker snapshot must not be reconciled against stale page
  // data. Keep the target until the explicit refresh has committed its result.
  useEffect(() => {
    if (
      !pendingSelection?.refreshed ||
      statusLoading !== false ||
      isError ||
      !eModeStatus
    ) {
      return;
    }
    setPendingPickerSelection(null);
    if (
      pendingSelection.target === currentEModeId ||
      !availableIds.includes(pendingSelection.target)
    ) {
      setUserSelection(null);
      resetTarget();
      return;
    }
    void runCheck(pendingSelection.target);
  }, [
    availableIds,
    currentEModeId,
    eModeStatus,
    isError,
    pendingSelection,
    resetTarget,
    runCheck,
    statusLoading,
  ]);

  const previousScopeRef = useRef(scopeKey);
  useEffect(() => {
    if (previousScopeRef.current !== scopeKey) {
      previousScopeRef.current = scopeKey;
      pickerScopeRef.current = null;
      pickerPickedRef.current = false;
      setPendingPickerSelection(null);
      setUserSelection(null);
      resetTarget();
    }
  }, [resetTarget, scopeKey]);

  // Route callbacks retain their opening scope and forward to current handlers.
  const selectCategoryRef = useRef<
    (
      eModeId: number,
      observedCurrentEModeId: number | null,
      openedScope: string,
    ) => void
  >(() => {});
  useEffect(() => {
    selectCategoryRef.current = (
      eModeId,
      observedCurrentEModeId,
      openedScope,
    ) => {
      if (openedScope !== scopeKey) {
        return;
      }
      if (
        observedCurrentEModeId !== null &&
        observedCurrentEModeId !== currentEModeId
      ) {
        const request: IPendingPickerSelection = {
          scopeKey,
          target: eModeId,
          refreshed: false,
        };
        setUserSelection(eModeId);
        setPendingPickerSelection(request);
        void refresh().then(() => {
          setPendingPickerSelection((current) =>
            current === request ? { ...request, refreshed: true } : current,
          );
        });
        return;
      }
      setPendingPickerSelection(null);
      if (eModeId === currentEModeId) {
        setUserSelection(null);
        resetTarget();
        return;
      }
      setUserSelection(eModeId);
      void runCheck(eModeId);
    };
  }, [currentEModeId, refresh, resetTarget, runCheck, scopeKey]);

  const onSelectCategory = useCallback(
    (eModeId: number, observedCurrentEModeId: number | null) => {
      pickerPickedRef.current = true;
      selectCategoryRef.current(eModeId, observedCurrentEModeId, scopeKey);
    },
    [scopeKey],
  );
  const onOpenCategoryPicker = useCallback(() => {
    pickerScopeRef.current = scopeKey;
    pickerPickedRef.current = false;
  }, [scopeKey]);

  const categorySelectScope = useMemo(
    () => ({ networkId, provider, marketAddress, accountId }),
    [accountId, marketAddress, networkId, provider],
  );

  const openNeedAction = useCallback(
    (eModeId: number, label: string) => {
      navigation.push(EModalStakingRoutes.BorrowEModeNeedAction, {
        accountId,
        indexedAccountId,
        networkId,
        provider,
        marketAddress,
        providerLogoURI,
        targetEModeId: eModeId,
        categoryLabel: label,
      });
    },
    [
      accountId,
      indexedAccountId,
      marketAddress,
      navigation,
      networkId,
      provider,
      providerLogoURI,
    ],
  );

  const effectiveSelection = selection.effectiveSelection;
  const selectedRow = rows.find((row) => row.eModeId === effectiveSelection);
  // A pending pick outran the page's status, so the check still in hand
  // belongs to the previous target. Nothing may render from it while the pick
  // is unresolved — not the blocked alert, which would caption the old
  // category's numbers with the new label, and not the check-retry alert,
  // whose retry re-checks against the very status the pick is waiting to
  // replace. This holds through a failed refresh too: the status alert above
  // owns the retry until the refresh lands.
  const activeCheck = pendingSelection ? null : check;
  const viewState = pendingSelection
    ? 'checking'
    : resolveEModeViewState({
        effectiveSelection,
        currentEModeId,
        isChecking,
        requiresRevalidation,
        check: activeCheck,
      });
  const blockerItems = buildNeedActionItems(activeCheck);
  const blockerTitle = blockerItems.length
    ? intl.formatMessage(
        { id: ETranslations.defi_emode_resolve_count },
        { count: blockerItems.length },
      )
    : intl.formatMessage(
        { id: ETranslations.defi_emode_need_action_subtitle },
        { category: selectedRow?.displayLabel ?? '' },
      );

  const onRetryCheck = useCallback(() => {
    if (effectiveSelection !== null) {
      void runCheck(effectiveSelection);
    }
  }, [effectiveSelection, runCheck]);

  const onFooterConfirm = useCallback(() => {
    if (!selectedRow || pendingGuardActive) {
      return;
    }
    if (viewState === 'blocked') {
      openNeedAction(selectedRow.eModeId, selectedRow.displayLabel);
      return;
    }
    if (viewState === 'switchable') {
      void confirmSwitch();
    }
  }, [
    confirmSwitch,
    openNeedAction,
    pendingGuardActive,
    selectedRow,
    viewState,
  ]);

  let footerText = intl.formatMessage({
    id: ETranslations.defi_emode_switch_to,
  });
  if (viewState === 'current') {
    footerText = intl.formatMessage({
      id: ETranslations.defi_emode_current,
    });
  } else if (viewState === 'blocked') {
    footerText = intl.formatMessage({
      id: ETranslations.defi_emode_resolve_requirements,
    });
  } else if (viewState === 'switchable') {
    footerText = selectedRow?.isOff
      ? intl.formatMessage({ id: ETranslations.defi_emode_turn_off })
      : intl.formatMessage(
          { id: ETranslations.defi_emode_switch_to__action },
          { category: selectedRow?.displayLabel ?? '' },
        );
  }

  if (isError && !eModeStatus && accountId) {
    return (
      <Page scrollEnabled>
        <Page.Header
          title={intl.formatMessage({ id: ETranslations.manage_e_mode__title })}
        />
        <Page.Body px="$5">
          <YStack gap="$4" py="$8" ai="center">
            <SizableText size="$bodyLg" color="$textSubdued">
              {intl.formatMessage({ id: ETranslations.defi_emode_load_error })}
            </SizableText>
            <Button
              size="medium"
              variant="secondary"
              testID="borrow-e-mode-retry"
              onPress={() => void refresh()}
            >
              {intl.formatMessage({ id: ETranslations.global_retry })}
            </Button>
          </YStack>
        </Page.Body>
      </Page>
    );
  }

  const showInitialSkeleton = isInitialLoading || !eModeStatus;
  const showFooter = !showInitialSkeleton && !!selectedRow;
  const footerDisabled =
    isError ||
    isSubmitting ||
    pendingGuardActive ||
    (viewState !== 'blocked' && viewState !== 'switchable');

  return (
    <Page scrollEnabled>
      <Page.Header
        title={intl.formatMessage({ id: ETranslations.manage_e_mode__title })}
      />
      <Page.Body px="$5" gap="$5">
        {isError && eModeStatus ? (
          <Notice
            type="critical"
            title={intl.formatMessage({
              id: ETranslations.defi_emode_load_error,
            })}
            action={{
              primary: intl.formatMessage({ id: ETranslations.global_retry }),
              primaryTestID: 'borrow-e-mode-retry',
              onPrimaryPress: () => void refresh(),
            }}
          />
        ) : null}
        {pendingHistoryFailed && !isError ? (
          <Notice
            type="critical"
            title={intl.formatMessage({
              id: ETranslations.defi_emode_load_error,
            })}
            action={{
              primary: intl.formatMessage({ id: ETranslations.global_retry }),
              primaryTestID: 'borrow-e-mode-pending-retry',
              onPrimaryPress: () => void refreshPending(),
            }}
          />
        ) : null}
        {showInitialSkeleton ? (
          <YStack gap="$3" py="$4">
            <Skeleton h="$12" w="100%" borderRadius="$3" />
            <Skeleton h="$24" w="100%" borderRadius="$3" />
          </YStack>
        ) : null}
        {!showInitialSkeleton && selectedRow ? (
          <>
            {/* The verdict on the selected category belongs to the selector, so
                it sits right under it on the selector's own tighter spacing
                rather than out in the page's rhythm. */}
            <YStack gap="$2">
              <EModeCategorySelect
                rows={rows}
                scope={categorySelectScope}
                currentEModeId={currentEModeId ?? 0}
                value={effectiveSelection}
                userSelection={selection.userSelection}
                disabled={isSubmitting || pendingGuardActive}
                onChange={onSelectCategory}
                onOpen={onOpenCategoryPicker}
              />
              {viewState === 'error' ? (
                <Notice
                  type="critical"
                  announce
                  title={intl.formatMessage({
                    id: ETranslations.defi_emode_load_error,
                  })}
                  action={{
                    primary: intl.formatMessage({
                      id: ETranslations.global_retry,
                    }),
                    primaryTestID: 'borrow-e-mode-check-retry',
                    onPrimaryPress: onRetryCheck,
                  }}
                />
              ) : null}
              {viewState === 'blocked' ? (
                <Notice type="warning" announce title={blockerTitle} />
              ) : null}
            </YStack>
            <EModeImpactSection
              isCurrent={viewState === 'current'}
              check={viewState === 'current' ? null : activeCheck}
              isChecking={viewState === 'checking'}
              currentMaxLtv={eModeStatus?.originalLtv}
              currentHealthFactor={healthFactorData?.healthFactor?.text}
              currentHealthFactorLoading={!!currentHealthFactorLoading}
            />
            <EModeAssetsTable row={selectedRow} />
          </>
        ) : null}
      </Page.Body>
      {showFooter ? (
        <Page.Footer>
          <Page.FooterActions
            onConfirmText={footerText}
            buttonContainerProps={EARN_FULL_WIDTH_BUTTONS}
            confirmButtonProps={{
              ...EARN_HALF_BUTTON,
              testID: 'borrow-e-mode-footer-confirm',
              onPress: onFooterConfirm,
              loading:
                viewState === 'checking' ||
                isSubmitting ||
                (pendingGuardActive && !pendingHistoryFailed),
              disabled: footerDisabled,
            }}
          />
        </Page.Footer>
      ) : null}
    </Page>
  );
}

function BorrowEModeSwitch() {
  return (
    <AccountSelectorProviderMirror
      config={{ sceneName: EAccountSelectorSceneName.home, sceneUrl: '' }}
      enabledNum={[0]}
    >
      <EarnProviderMirror storeName={EJotaiContextStoreNames.earn}>
        <DiscoveryBrowserProviderMirror>
          <BorrowEModeSwitchView />
        </DiscoveryBrowserProviderMirror>
      </EarnProviderMirror>
    </AccountSelectorProviderMirror>
  );
}

export default BorrowEModeSwitch;
