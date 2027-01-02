import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  CommonActions,
  useIsFocused,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import { useIntl } from 'react-intl';

import { Dialog, Page, Toast, usePreventRemove } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useKeylessMigrationProgressAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/keyless';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EAccountManagerStacksRoutes,
  type IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';
import {
  buildApprovedFeeCaps,
  migrationFeeRisk,
} from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import {
  EKeylessMigrationPhase,
  type IKeylessMigrationAssetItem as IAsset,
  type IKeylessMigrationProgress as IProgress,
} from '@onekeyhq/shared/types/keylessMigration';

import { KeylessMigrationCloseButton } from './KeylessMigrationCloseButton';
import { isKeylessMigrationExitBypassed } from './KeylessMigrationExitPrevent';
import { KeylessMigrationStepBar } from './KeylessMigrationStepBar';
import { getKeylessMigrationCopy } from './keylessSunsetCopy';
import { getTransferCopy } from './transfer/transferCopy';
import { TransferProgress } from './transfer/TransferProgress';
import {
  reviewTokenSelection,
  showNativeApproval,
} from './transfer/TransferReview';
import { useNativeReview } from './transfer/useNativeReview';

import type { NavigationProp, RouteProp } from '@react-navigation/native';

type IRouteProp = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationProgress
>;

type IPreviewRoute = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationPreview
>;

type IScanRoute = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationScanning
>;

type IReviewStep =
  | {
      nativeConfirmation: NonNullable<
        IPreviewRoute['params']['nativeConfirmation']
      >;
    }
  | { retryAfterFeeChange: true };

export function KeylessMigrationProgressPage() {
  const intl = useIntl();
  const copy = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );
  const navigation = useAppNavigation();
  const reactNavigation =
    useNavigation<NavigationProp<IAccountManagerStacksParamList>>();
  const isFocused = useIsFocused();
  const route = useRoute<IRouteProp>();
  const {
    planId,
    sourceWalletId,
    sourceIndexedAccountIds,
    targetWalletId,
    targetIndexedAccountId,
    includeNativeGasSweep,
    remainingNetworkIds,
    networkIds,
  } = route.params;

  const [snapshot] = useKeylessMigrationProgressAtom();
  // The atom is shared across routes. A stale screen cannot inspect or
  // resume another plan, even if it is still mounted during navigation.
  const current = snapshot.planId === planId;
  const signOnly = current
    ? (snapshot.signOnly ?? route.params.signOnly !== false)
    : true;
  const progress: IProgress = current
    ? { ...snapshot, signOnly }
    : {
        planId,
        signOnly,
        phase: EKeylessMigrationPhase.Failed,
        errorMessage: copy.progress.batchInterrupted,
        scanScannedCount: 0,
        scanTotalCount: 0,
        items: [],
        completedCount: 0,
        totalCount: 0,
        succeededCount: 0,
        failedCount: 0,
        skippedCount: 0,
      };
  const [pausing, setPausing] = useState(false);
  const labels = useMemo(() => getTransferCopy(intl.locale), [intl.locale]);
  const [retrying, setRetrying] = useState(false);
  const {
    prepare,
    interrupt,
    preparing: preparingNative,
    remaining,
  } = useNativeReview(planId);
  const busy = retrying || preparingNative;
  const focusedRef = useRef(isFocused);
  useEffect(() => {
    focusedRef.current = isFocused;
    return () => {
      focusedRef.current = false;
    };
  }, [isFocused]);
  const isExitDialogOpenRef = useRef(false);
  const [isExitConfirmed, setIsExitConfirmed] = useState(false);
  const pendingRemoveActionRef = useRef<
    | Readonly<{
        type: string;
        payload?: object | undefined;
        source?: string | undefined;
        target?: string | undefined;
      }>
    | undefined
  >(undefined);
  const pendingCloseWholeModalRef = useRef(false);

  // Only a user action can start signing. Reopening a progress route just
  // reads the current job, including when authorization was cancelled.
  const execute = () => {
    if (
      progress.phase !== EKeylessMigrationPhase.Paused ||
      progress.planId !== planId
    )
      return;
    void backgroundApiProxy.serviceKeylessMigration
      .executeMigrationPlan({
        planId,
        includeNativeGasSweep:
          progress.includeNativeGasSweep ?? includeNativeGasSweep,
        selectedItemIds: progress.runItemIds,
        signOnly: progress.signOnly ?? signOnly,
      })
      .catch((error) =>
        Toast.error({
          title: copy.progress.batchInterrupted,
          message: error instanceof Error ? error.message : String(error),
        }),
      );
  };

  const isRunning = progress.phase === EKeylessMigrationPhase.Executing;
  const isPaused = progress.phase === EKeylessMigrationPhase.Paused;
  const isWaitingAuth =
    progress.phase === EKeylessMigrationPhase.Ready ||
    progress.phase === EKeylessMigrationPhase.Idle;

  useEffect(() => {
    if (!isRunning && !isWaitingAuth) setPausing(false);
  }, [isRunning, isWaitingAuth]);

  const handlePause = useCallback(async () => {
    if (pausing) return;
    setPausing(true);
    try {
      await backgroundApiProxy.serviceKeylessMigration.pauseMigration({
        planId,
      });
    } catch (error) {
      setPausing(false);
      Toast.error({
        title: error instanceof Error ? error.message : String(error),
      });
    }
  }, [pausing, planId]);

  // Guard browser / desktop window refresh or close while batch transfers are in flight.
  useEffect(() => {
    if (
      (!isRunning && !isWaitingAuth) ||
      !platformEnv.isRuntimeBrowser ||
      platformEnv.isExtensionUiPopup
    ) {
      return;
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      void handlePause();
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isRunning, isWaitingAuth, handlePause]);

  useEffect(() => {
    if (!isExitConfirmed) {
      return;
    }
    const shouldCloseWhole = pendingCloseWholeModalRef.current;
    pendingCloseWholeModalRef.current = false;
    const action = pendingRemoveActionRef.current;
    pendingRemoveActionRef.current = undefined;
    if (shouldCloseWhole) {
      navigation.popStack();
    } else if (action) {
      reactNavigation.dispatch(action);
    }
    const timer = setTimeout(() => {
      setIsExitConfirmed(false);
    }, 1000);
    return () => clearTimeout(timer);
  }, [isExitConfirmed, navigation, reactNavigation]);

  const handlePreventRemove = useCallback(
    ({
      data,
    }: {
      data: {
        action: Readonly<{
          type: string;
          payload?: object | undefined;
          source?: string | undefined;
          target?: string | undefined;
        }>;
      };
    }) => {
      if (isKeylessMigrationExitBypassed()) {
        pendingCloseWholeModalRef.current = true;
        setIsExitConfirmed(true);
        return;
      }
      if (isExitDialogOpenRef.current) {
        return;
      }
      isExitDialogOpenRef.current = true;
      if (isRunning || isWaitingAuth) void handlePause();
      Dialog.show({
        tone: 'warning',
        title: copy.exitConfirm.title,
        description: copy.exitConfirm.description,
        onConfirmText: copy.exitConfirm.continueText,
        onCancelText: intl.formatMessage({ id: ETranslations.global_quit }),
        cancelButtonProps: { variant: 'destructive' },
        disableDrag: true,
        dismissOnOverlayPress: false,
        onCancel: async (close) => {
          try {
            defaultLogger.wallet.keylessMigration.flowExitedByUser({
              stepOrPhase: 'executing',
              planId,
            });
            await backgroundApiProxy.serviceKeylessMigration
              .cancelMigration({ planId })
              .catch(() => undefined);
            isExitDialogOpenRef.current = false;
            pendingRemoveActionRef.current = data.action;
            setIsExitConfirmed(true);
          } finally {
            await close?.();
          }
        },
        onClose: () => {
          isExitDialogOpenRef.current = false;
        },
      });
    },
    [copy.exitConfirm, intl, planId, isRunning, isWaitingAuth, handlePause],
  );

  // The next screen can publish Ready while this route is animating out.
  usePreventRemove(
    isFocused && (isRunning || isPaused || isWaitingAuth) && !isExitConfirmed,
    handlePreventRemove,
  );
  const showError = (error: unknown) =>
    Toast.error({
      title: copy.progress.retryFailed,
      message: error instanceof Error ? error.message : String(error),
    });
  const openReview = (step?: IReviewStep) => {
    if (!focusedRef.current) return;
    const preview = EAccountManagerStacksRoutes.KeylessMigrationPreview;
    const { routes, index, key } = reactNavigation.getState();
    const previous = routes.find(
      (item, i): item is IPreviewRoute =>
        i === index - 1 && item.name === preview,
    );
    const hasInventory =
      previous &&
      previous.params.planId === planId &&
      !previous.params.nativeConfirmation;
    if (hasInventory && !step) {
      navigation.pop();
      return;
    }
    const params: IPreviewRoute['params'] = {
      planId,
      sourceWalletId,
      sourceIndexedAccountIds,
      networkIds,
      targetWalletId,
      targetIndexedAccountId,
      remainingNetworkIds,
    };
    const name =
      step && 'retryAfterFeeChange' in step
        ? EAccountManagerStacksRoutes.KeylessMigrationPreTransfer
        : preview;
    // Resuming an active batch can open the modal directly on Progress.
    // Keep the full inventory underneath a native-only picker or a fee retry.
    if (index === 0 && step) {
      reactNavigation.dispatch({
        ...CommonActions.reset({
          index: 1,
          routes: [
            { name: preview, params },
            { name, params: { ...params, ...step } },
          ],
        }),
        target: key,
      });
      return;
    }
    navigation.replace(name, { ...params, ...step });
  };

  const handleRetryFailed = (items: IAsset[]) => {
    if (busy || !items.length || !isFocused) return;
    const ids = items.map((row) => row.id);
    if (
      items.some(
        (row) =>
          row.failureReason &&
          [
            'higher',
            'subsidy',
            'quote',
            'balance',
            'feeUnpriced',
            'assetUnpriced',
            'uneconomic',
          ].includes(row.failureReason),
      )
    ) {
      const dialog = Dialog.show({
        title: labels.recheckTitle,
        description: `${labels.count(ids.length)} · ${labels.recheckReason}`,
        onConfirmText: labels.recheck,
        onCancelText: labels.cancel,
        onConfirm: async () => {
          await dialog.close();
          if (!focusedRef.current) return;
          setRetrying(true);
          try {
            await backgroundApiProxy.serviceKeylessMigration.selectMigrationItems(
              {
                planId,
                selectedItemIds: ids,
                signOnly,
              },
            );
            openReview({ retryAfterFeeChange: true });
          } catch (error) {
            showError(error);
          } finally {
            setRetrying(false);
          }
        },
      });
      return;
    }
    reviewTokenSelection(items, new Set(ids), labels, () => {
      if (!focusedRef.current) return;
      setRetrying(true);
      void backgroundApiProxy.serviceKeylessMigration
        .retryFailedItems({
          planId,
          includeNativeGasSweep: false,
          selectedItemIds: ids,
          signOnly,
          approvedRiskIds: items
            .filter((row) => migrationFeeRisk(row))
            .map((row) => row.id),
          approvedFeeCaps: buildApprovedFeeCaps(items),
        })
        .catch(showError)
        .finally(() => setRetrying(false));
    });
  };
  const handleNative = (items: IAsset[]) => {
    if (busy || !items.length || !isFocused) return;
    const selectedItemIds = items.map((row) => row.id);
    void prepare({ signOnly, selectedItemIds, risksOnly: true })
      .then((review) => {
        if (!focusedRef.current || !review) return;
        showNativeApproval({
          copy: labels,
          review,
          risksOnly: true,
          onBack: () => openReview(),
          onApprove: (checks) =>
            openReview({ nativeConfirmation: { reviewId: review.id, checks } }),
        });
      })
      .catch((error) => {
        if (focusedRef.current) showError(error);
      });
  };

  const activeTitle =
    isRunning || isWaitingAuth ? labels.executing : labels.result;
  return (
    <Page scrollEnabled={false}>
      <Page.Header
        title={isPaused ? labels.paused : activeTitle}
        headerRight={() => (
          <KeylessMigrationCloseButton
            galleryStep="step8"
            onRequestExit={() => {
              interrupt();
              if (isRunning || isWaitingAuth) void handlePause();
            }}
            onBeforeExit={async () => {
              if (isRunning || isPaused || isWaitingAuth || preparingNative) {
                await backgroundApiProxy.serviceKeylessMigration
                  .cancelMigration({ planId })
                  .catch(() => undefined);
              }
              setIsExitConfirmed(true);
            }}
          />
        )}
      />
      <KeylessMigrationStepBar currentStep={8} />
      <TransferProgress
        key={planId}
        progress={progress}
        pausing={pausing}
        busy={busy}
        waitingTokens={remaining}
        onPause={handlePause}
        onResume={execute}
        onRetry={handleRetryFailed}
        onNative={handleNative}
        onBack={() => openReview()}
        remainingCount={remainingNetworkIds?.length ?? 0}
        onScanRemaining={() => {
          if (!remainingNetworkIds?.length) return;
          const scan = reactNavigation
            .getState()
            .routes.filter(
              (item): item is IScanRoute =>
                item.name ===
                EAccountManagerStacksRoutes.KeylessMigrationScanning,
            )
            .findLast(
              ({ params }) =>
                params.sourceWalletId === sourceWalletId &&
                params.targetWalletId === targetWalletId &&
                (!params.targetIndexedAccountId ||
                  params.targetIndexedAccountId === targetIndexedAccountId),
            );
          navigation.replace(
            EAccountManagerStacksRoutes.KeylessMigrationScanning,
            {
              sourceWalletId,
              sourceIndexedAccountIds,
              networkIds: remainingNetworkIds,
              fullNetworkIds: networkIds,
              scanRemainingOnly: true,
              skipAutoCreateMissingAccounts:
                route.params.skipAutoCreateMissingAccounts ??
                progress.scanScope?.skipAutoCreateMissingAccounts ??
                scan?.params.skipAutoCreateMissingAccounts,
              targetWalletId,
              targetIndexedAccountId,
            },
          );
        }}
      />
    </Page>
  );
}

export default KeylessMigrationProgressPage;
