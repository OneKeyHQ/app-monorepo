import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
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
  EKeylessMigrationPhase,
  type IKeylessMigrationProgress,
  type IKeylessMigrationScanResult,
} from '@onekeyhq/shared/types/keylessMigration';

import {
  KeylessMigrationScanningContent,
  KeylessMigrationScanningFooter,
} from './components/KeylessMigrationScanningContent';
import { KeylessMigrationCloseButton } from './KeylessMigrationCloseButton';
import { bypassKeylessMigrationExitPreventOnce } from './KeylessMigrationExitPrevent';
import { KeylessMigrationStepBar } from './KeylessMigrationStepBar';
import { getKeylessMigrationCopy } from './keylessSunsetCopy';
import { useMigrationWallet } from './MigrationAccountList';
import { groupFailedScans } from './migrationResults';

import type { NavigationProp, RouteProp } from '@react-navigation/native';

type IRouteProp = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationScanning
>;

type IPreviewParams =
  IAccountManagerStacksParamList[EAccountManagerStacksRoutes.KeylessMigrationPreview];

type IRemoveAction = Readonly<{
  type: string;
  payload?: object | undefined;
  source?: string | undefined;
  target?: string | undefined;
}>;

type IScanMode = 'initial' | 'restart' | 'remaining' | 'retry';

type IScanState =
  | {
      stage: 'scanning' | 'stopping';
      readyAtStart?: IKeylessMigrationProgress;
      previous?: IKeylessMigrationScanResult;
      restart?: boolean;
    }
  | {
      stage: 'stopped' | 'completed';
      result: IKeylessMigrationScanResult;
      retried: boolean;
    }
  | { stage: 'failed'; retried: boolean };

function successfulChecks(result: IKeylessMigrationScanResult) {
  // Multiple accounts can fail on one network. Count checks before grouping.
  return Math.max(
    0,
    (result.scannedCount ?? 0) - (result.failedScans?.length ?? 0),
  );
}

export function KeylessMigrationScanningPage() {
  const intl = useIntl();
  const copy = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );
  const navigation = useAppNavigation();
  const focused = useIsFocused();
  const reactNavigation =
    useNavigation<NavigationProp<IAccountManagerStacksParamList>>();
  const route = useRoute<IRouteProp>();
  const {
    sourceWalletId,
    sourceIndexedAccountIds,
    networkIds,
    fullNetworkIds,
    scanRemainingOnly,
    targetWalletId,
    targetIndexedAccountId,
    skipAutoCreateMissingAccounts,
    mergeWithPreviousScan,
    excludedItemIds,
  } = route.params;

  const sourceWallet = useMigrationWallet(sourceWalletId);
  const [progress] = useKeylessMigrationProgressAtom();
  const ready =
    progress.phase === EKeylessMigrationPhase.Ready ? progress : undefined;
  const [scan, setScan] = useState<IScanState>({
    stage: 'scanning',
  });
  const isScanning = scan.stage === 'scanning' || scan.stage === 'stopping';
  const result = 'result' in scan ? scan.result : undefined;
  const remainingNetworkIds = useMemo(
    () => Array.from(new Set(result?.remainingNetworkIds)),
    [result?.remainingNetworkIds],
  );
  // Count and retry each network once, but keep every failed account for review.
  const failedNetworks = useMemo(
    () => groupFailedScans(result?.failedScans),
    [result?.failedScans],
  );
  const completeWithAssets =
    scan.stage === 'completed' &&
    !!result?.assets.length &&
    !result.isPartial &&
    // Keep the result visible when the user has exclusions to review.
    !result.filteredRiskyTokens?.length &&
    !result.filteredRiskyCount &&
    !failedNetworks.size &&
    !remainingNetworkIds.length;
  const [autoPreview, setAutoPreview] = useState<IPreviewParams | 'failed'>();
  const [exitDialogOpen, setExitDialogOpen] = useState(false);
  const autoStep = useRef<'preparing' | 'navigated' | undefined>(undefined);
  const autoAdvancing = completeWithAssets && autoPreview !== 'failed';
  const displayStage = autoAdvancing ? 'scanning' : scan.stage;
  const [openingPreview, setOpeningPreview] = useState(false);
  const openingPreviewRef = useRef(false);
  const [approvedRemovalAction, setApprovedRemovalAction] = useState<
    IRemoveAction | undefined
  >(undefined);
  const [shouldCloseWholeModal, setShouldCloseWholeModal] = useState(false);

  const mountedRef = useRef(true);
  const startedRef = useRef(false);
  const allowLeaveRef = useRef(false);
  const closeWholeModalRef = useRef(false);
  const isExitDialogOpenRef = useRef(false);
  const activeScanRef = useRef<{ stopRequested: boolean } | undefined>(
    undefined,
  );
  const dispatchedActionRef = useRef<IRemoveAction | undefined>(undefined);

  const runScan = useCallback(
    async (mode: IScanMode = 'initial') => {
      if (
        !mountedRef.current ||
        activeScanRef.current ||
        openingPreviewRef.current
      )
        return;
      const incremental = mode === 'remaining' || mode === 'retry';
      let requestedNetworks = networkIds;
      let scanMode: 'remaining' | 'retry' | undefined;
      if (incremental) {
        scanMode = mode;
        requestedNetworks =
          mode === 'remaining'
            ? remainingNetworkIds
            : Array.from(failedNetworks.keys());
        if (!result || !requestedNetworks.length) return;
      } else if (mode === 'restart') {
        requestedNetworks = fullNetworkIds ?? networkIds;
      } else if (scanRemainingOnly) {
        scanMode = 'remaining';
      }
      const run = { stopRequested: false };
      activeScanRef.current = run;
      allowLeaveRef.current = false;
      autoStep.current = undefined;
      setAutoPreview(undefined);
      setScan({
        stage: 'scanning',
        readyAtStart: ready,
        previous: result,
        restart: mode === 'restart',
      });

      try {
        const scanResult =
          await backgroundApiProxy.serviceKeylessMigration.scanSourceWalletAssets(
            {
              sourceWalletId,
              sourceIndexedAccountIds,
              networkIds: requestedNetworks,
              ...(scanMode ? { scanMode } : undefined),
              skipAutoCreateMissingAccounts,
              mergeWithPreviousScan:
                mode === 'initial' ? mergeWithPreviousScan : incremental,
            },
          );
        if (activeScanRef.current !== run) return;
        // A retry can still have unscanned networks even when it finished normally.
        setScan({
          stage:
            scanResult.remainingNetworkIds?.length ||
            (run.stopRequested && scanResult.isPartial !== false)
              ? 'stopped'
              : 'completed',
          result: scanResult,
          retried: mode === 'retry',
        });
      } catch {
        if (activeScanRef.current !== run) return;
        // An interrupted retry must not discard earlier balances or block Next.
        if ('result' in scan) {
          setScan({ ...scan, retried: mode === 'retry' || scan.retried });
          if (mode !== 'retry') Toast.error({ title: copy.step3.scanFailed });
        } else {
          setScan({ stage: 'failed', retried: mode === 'restart' });
        }
      } finally {
        if (activeScanRef.current === run) activeScanRef.current = undefined;
      }
    },
    [
      copy.step3.scanFailed,
      failedNetworks,
      remainingNetworkIds,
      ready,
      result,
      scan,
      scanRemainingOnly,
      fullNetworkIds,
      mergeWithPreviousScan,
      networkIds,
      skipAutoCreateMissingAccounts,
      sourceIndexedAccountIds,
      sourceWalletId,
    ],
  );

  const handleStopScan = useCallback(async () => {
    const run = activeScanRef.current;
    if (!run || run.stopRequested) return;
    run.stopRequested = true;
    setScan({ stage: 'stopping' });
    try {
      await backgroundApiProxy.serviceKeylessMigration.stopScanWithPartialResults();
    } catch (error) {
      if (activeScanRef.current !== run) return;
      run.stopRequested = false;
      setScan({ stage: 'scanning' });
      Toast.error({
        title: error instanceof Error ? error.message : String(error),
      });
    }
  }, []);

  const handleNext = useCallback(async () => {
    if (
      !result?.assets.length ||
      openingPreviewRef.current ||
      activeScanRef.current
    )
      return;
    openingPreviewRef.current = true;
    setOpeningPreview(true);
    try {
      const scanScope = {
        sourceIndexedAccountIds,
        networkIds: fullNetworkIds ?? networkIds,
        remainingNetworkIds: result.remainingNetworkIds,
      };
      const plan =
        await backgroundApiProxy.serviceKeylessMigration.prepareScannedAssetPreview(
          {
            ...scanScope,
            sourceWalletId,
            sourceWalletName: result.sourceWalletName,
            sourceAccountCount: sourceIndexedAccountIds?.length,
            sourceAssets: result.assets,
            networkIssues: result.networkIssues?.map((issue) => {
              const failures = failedNetworks.get(issue.networkId);
              return issue.failed && failures
                ? { ...issue, failedScans: failures }
                : issue;
            }),
            ...(excludedItemIds ? { excludedItemIds } : undefined),
            targetWalletId,
            targetIndexedAccountId,
            nonDirectHoldings: result.nonDirectHoldings,
            skipAutoCreateMissingAccounts,
          },
        );
      if (!mountedRef.current || allowLeaveRef.current) return;
      const params: IPreviewParams = {
        ...scanScope,
        sourceWalletId,
        targetWalletId,
        targetIndexedAccountId:
          targetIndexedAccountId ?? plan.targetIndexedAccountId,
        planId: plan.planId,
        ...(result.failedScans?.length ? { hasFailedScans: true } : undefined),
      };
      if (completeWithAssets) setAutoPreview(params);
      else
        navigation.push(
          EAccountManagerStacksRoutes.KeylessMigrationPreview,
          params,
        );
    } catch (error) {
      if (!mountedRef.current || allowLeaveRef.current) return;
      if (completeWithAssets) setAutoPreview('failed');
      Toast.error({
        title: copy.preview.refreshFailed,
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      openingPreviewRef.current = false;
      if (mountedRef.current) setOpeningPreview(false);
    }
  }, [
    completeWithAssets,
    copy.preview.refreshFailed,
    excludedItemIds,
    failedNetworks,
    fullNetworkIds,
    navigation,
    networkIds,
    result,
    skipAutoCreateMissingAccounts,
    sourceIndexedAccountIds,
    sourceWalletId,
    targetIndexedAccountId,
    targetWalletId,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (activeScanRef.current) {
        startedRef.current = false;
        activeScanRef.current = undefined;
        void backgroundApiProxy.serviceKeylessMigration.cancelScan();
      }
    };
  }, []);

  useEffect(() => {
    if (!startedRef.current) {
      startedRef.current = true;
      void runScan();
    }
  }, [runScan]);

  // Guard browser / desktop window refresh or close while scanning.
  useEffect(() => {
    if (
      !isScanning ||
      !platformEnv.isRuntimeBrowser ||
      platformEnv.isExtensionUiPopup
    ) {
      return;
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isScanning]);

  useEffect(() => {
    if (!shouldCloseWholeModal) {
      return;
    }
    bypassKeylessMigrationExitPreventOnce();
    navigation.popStack();
  }, [navigation, shouldCloseWholeModal]);

  // Dispatch the approved removal action once after `usePreventRemove` has been
  // disabled by setting `approvedRemovalAction`.
  useEffect(() => {
    if (
      !approvedRemovalAction ||
      dispatchedActionRef.current === approvedRemovalAction
    ) {
      return;
    }
    dispatchedActionRef.current = approvedRemovalAction;
    reactNavigation.dispatch(approvedRemovalAction);
  }, [approvedRemovalAction, reactNavigation]);

  const openExitConfirm = useCallback(
    (options: { removalAction?: IRemoveAction; closeWholeModal?: boolean }) => {
      if (isExitDialogOpenRef.current) {
        return;
      }
      isExitDialogOpenRef.current = true;
      setExitDialogOpen(true);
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
              stepOrPhase: 'scanning',
            });
            allowLeaveRef.current = true;
            activeScanRef.current = undefined;
            await backgroundApiProxy.serviceKeylessMigration
              .cancelScan()
              .catch(() => undefined);
            isExitDialogOpenRef.current = false;
            if (!mountedRef.current) return;
            if (options.closeWholeModal) {
              closeWholeModalRef.current = true;
              setShouldCloseWholeModal(true);
            } else if (options.removalAction) {
              setApprovedRemovalAction(options.removalAction);
            }
          } finally {
            await close?.();
          }
        },
        onClose: () => {
          isExitDialogOpenRef.current = false;
          if (mountedRef.current) setExitDialogOpen(false);
        },
      });
    },
    [copy.exitConfirm, intl],
  );

  const handlePreventRemove = useCallback(
    ({ data }: { data: { action: IRemoveAction } }) => {
      if (allowLeaveRef.current) {
        if (closeWholeModalRef.current) {
          setShouldCloseWholeModal(true);
        } else {
          reactNavigation.dispatch(data.action);
        }
        return;
      }
      openExitConfirm({ removalAction: data.action });
    },
    [openExitConfirm, reactNavigation],
  );

  usePreventRemove(
    isScanning && !approvedRemovalAction && !shouldCloseWholeModal,
    handlePreventRemove,
  );

  // Wait for the final scan result and for any exit decision. Replacing only
  // clean results keeps Back useful without reopening an automatic step.
  useEffect(() => {
    if (
      !completeWithAssets ||
      autoPreview === 'failed' ||
      !focused ||
      exitDialogOpen ||
      allowLeaveRef.current ||
      autoStep.current === 'navigated'
    )
      return;
    if (!autoPreview) {
      if (autoStep.current === 'preparing') return;
      autoStep.current = 'preparing';
      void handleNext();
    } else {
      autoStep.current = 'navigated';
      navigation.replace(
        EAccountManagerStacksRoutes.KeylessMigrationPreview,
        autoPreview,
      );
    }
  }, [
    completeWithAssets,
    autoPreview,
    exitDialogOpen,
    focused,
    handleNext,
    navigation,
  ]);

  // Ready is published before the scan promise resolves. Use that final frame
  // instead of briefly reverting to the previous batch's starting progress.
  const running = progress.phase === EKeylessMigrationPhase.Scanning;
  const current = running ? progress : undefined;
  const finishing = isScanning && ready && ready !== scan.readyAtStart;
  const preparing =
    scan.stage === 'scanning' && !running && !finishing ? scan : undefined;
  const snapshot = result ?? preparing?.previous;
  const foundAssetCount =
    preparing?.restart || scan.stage === 'failed'
      ? 0
      : (snapshot?.assets.length ??
        (running || finishing ? progress.items.length : 0));
  const successCount = snapshot
    ? successfulChecks(snapshot)
    : progress.scanScannedCount;

  const restartScan = () => void runScan('restart');
  const closeEmptyResult = () => {
    if (
      activeScanRef.current ||
      openingPreviewRef.current ||
      closeWholeModalRef.current
    )
      return;
    closeWholeModalRef.current = true;
    setShouldCloseWholeModal(true);
  };
  const reselectNetworks = () => {
    if (
      activeScanRef.current ||
      openingPreviewRef.current ||
      closeWholeModalRef.current
    )
      return;
    const screen = EAccountManagerStacksRoutes.KeylessMigrationNetworks;
    const { routes, index } = reactNavigation.getState();
    // Reuse the network picker (including its previous selections) on both
    // the normal path and the remaining-networks path after a transfer.
    if (routes[index - 1]?.name === screen) {
      navigation.pop();
      return;
    }
    const params = {
      sourceWalletId,
      sourceIndexedAccountIds,
      targetWalletId,
      targetIndexedAccountId,
    };
    if (routes.slice(0, index).some((item) => item.name === screen)) {
      navigation.navigate(screen, params, { pop: true, merge: true });
    } else {
      navigation.replace(screen, params);
    }
  };
  const onEmptyClose = foundAssetCount ? undefined : closeEmptyResult;
  let title = copy.step5.title;
  if (isScanning || autoAdvancing) title = copy.step5.scanning;
  else if (scan.stage === 'stopped') title = copy.step5.stopped;
  else if (foundAssetCount && !failedNetworks.size)
    title = copy.step5.completed;

  return (
    <Page scrollEnabled={false}>
      <Page.Header
        title={title}
        headerRight={() => (
          <KeylessMigrationCloseButton
            galleryStep="step6a"
            onPress={
              isScanning
                ? () => {
                    openExitConfirm({ closeWholeModal: true });
                  }
                : onEmptyClose
            }
          />
        )}
      />
      <KeylessMigrationStepBar currentStep={6} />
      <Page.Body>
        <KeylessMigrationScanningContent
          stage={displayStage}
          remainingNetworkIds={remainingNetworkIds}
          failedScans={result?.failedScans ?? []}
          networkIssues={result?.networkIssues}
          openingPreview={openingPreview}
          onScanRemainingNetworks={() => void runScan('remaining')}
          onRetryFailedNetworks={() => void runScan('retry')}
          onRetryScan={restartScan}
          retried={'retried' in scan && scan.retried}
          nonDirectHoldings={result?.nonDirectHoldings}
          filteredRiskyCount={result?.filteredRiskyCount}
          filteredRiskyTokens={result?.filteredRiskyTokens}
          phase={
            autoAdvancing || finishing || preparing?.previous?.scanTotalCount
              ? EKeylessMigrationPhase.Scanning
              : progress.phase
          }
          scanScannedCount={preparing?.restart ? 0 : successCount}
          scanTotalCount={
            snapshot
              ? (snapshot.scanTotalCount ?? snapshot.scannedCount ?? 0)
              : progress.scanTotalCount
          }
          sourceWallet={sourceWallet}
          scanCurrentAccountName={current?.scanCurrentAccountName}
          scanCurrentIndexedAccountId={current?.scanCurrentIndexedAccountId}
          scanCurrentAccountIdHash={current?.scanCurrentAccountIdHash}
          scanCurrentImportedAddress={current?.scanCurrentImportedAddress}
          scanCurrentNetworkName={current?.scanCurrentNetworkName}
          scanCurrentNetworkId={current?.scanCurrentNetworkId}
          scanCurrentNetworkLogoURI={current?.scanCurrentNetworkLogoURI}
          foundAssetCount={foundAssetCount}
        />
      </Page.Body>
      <Page.Footer>
        <KeylessMigrationScanningFooter
          stage={displayStage}
          canStop={
            scan.stage === 'scanning' &&
            running &&
            (progress.scanPendingCount ??
              progress.scanTotalCount - progress.scanScannedCount) > 0
          }
          foundAssetCount={foundAssetCount}
          openingPreview={openingPreview}
          hasFailedScans={failedNetworks.size > 0}
          onStopScan={handleStopScan}
          onNext={handleNext}
          onRetryScan={restartScan}
          onClose={closeEmptyResult}
          onReselectNetworks={reselectNetworks}
        />
      </Page.Footer>
    </Page>
  );
}

export default KeylessMigrationScanningPage;
