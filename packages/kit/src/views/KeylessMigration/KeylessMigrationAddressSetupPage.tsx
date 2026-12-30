import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useRoute } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import { Dialog, Page } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { setGlobalShowDeviceProgressDialogEnabled } from '@onekeyhq/kit/src/provider/Container/HardwareUiStateContainer/HardwareUiStateContainer';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import type { IAppEventBusPayload } from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { buildKeylessMigrationLogError } from '@onekeyhq/shared/src/logger/scopes/wallet/scenes/keylessMigration';
import {
  EAccountManagerStacksRoutes,
  type IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';
import type {
  IKeylessMigrationMissingAddressesSummary,
  IKeylessMigrationWalletMissingAddresses,
} from '@onekeyhq/shared/types/keylessMigration';

import {
  AddressCreateProgressDialog,
  type IAddressCreateProgress,
} from './components/AddressCreateProgressDialog';
import {
  AddressSetupFooter,
  KeylessMigrationAddressSetupContent,
} from './components/KeylessMigrationAddressSetupContent';
import { KeylessMigrationCloseButton } from './KeylessMigrationCloseButton';
import { KeylessMigrationExitPrevent } from './KeylessMigrationExitPrevent';
import { KeylessMigrationStepBar } from './KeylessMigrationStepBar';
import { getKeylessMigrationCopy } from './keylessSunsetCopy';
import { useMigrationScanTransition } from './useMigrationScanTransition';

import type { RouteProp } from '@react-navigation/native';

type IRouteProp = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationAddressSetup
>;

type IProgressController = {
  getState: () => IAddressCreateProgress;
  subscribe: (listener: (state: IAddressCreateProgress) => void) => () => void;
  update: (patch: Partial<IAddressCreateProgress>) => void;
};

function createProgressController(
  initial: IAddressCreateProgress,
): IProgressController {
  let state = initial;
  const listeners = new Set<(next: IAddressCreateProgress) => void>();
  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    update: (patch) => {
      state = { ...state, ...patch };
      listeners.forEach((l) => l(state));
    },
  };
}

function AddressCreateProgressDialogContent({
  controller,
  onCancelFlow,
  onRetryFlow,
}: {
  controller: IProgressController;
  onCancelFlow: () => Promise<void>;
  onRetryFlow: () => Promise<void>;
}) {
  const [state, setState] = useState<IAddressCreateProgress>(() =>
    controller.getState(),
  );

  useEffect(() => controller.subscribe(setState), [controller]);

  return (
    <AddressCreateProgressDialog
      state={state}
      onCancelFlow={onCancelFlow}
      onRetryFlow={onRetryFlow}
    />
  );
}

export function KeylessMigrationAddressSetupPage() {
  const intl = useIntl();
  const copy = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );
  const navigation = useAppNavigation();
  const route = useRoute<IRouteProp>();
  const {
    sourceWalletId,
    sourceIndexedAccountIds,
    networkIds,
    targetWalletId,
    targetIndexedAccountId,
    initialMissingSummary,
  } = route.params;

  const [checking, setChecking] = useState(!initialMissingSummary);
  const [summary, setSummary] = useState<
    IKeylessMigrationMissingAddressesSummary | undefined
  >(initialMissingSummary);
  const [sourceWallet, setSourceWallet] = useState<IDBWallet | undefined>(
    undefined,
  );
  const [targetWallet, setTargetWallet] = useState<IDBWallet | undefined>(
    undefined,
  );
  const [hasAttempted, setHasAttempted] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const { opening, start } = useMigrationScanTransition();

  const mountedRef = useRef(true);
  const cancelledRef = useRef(false);
  const batchRunningRef = useRef(false);
  const checkAddresses = useCallback(
    () =>
      backgroundApiProxy.serviceKeylessMigration.checkMissingMigrationAddresses(
        {
          sourceWalletId,
          sourceIndexedAccountIds,
          targetWalletId,
          targetIndexedAccountId,
          networkIds,
        },
      ),
    [
      sourceWalletId,
      sourceIndexedAccountIds,
      targetWalletId,
      targetIndexedAccountId,
      networkIds,
    ],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const loadWallets = async () => {
      const [srcWallet, dstWallet] = await Promise.all([
        backgroundApiProxy.serviceAccount
          .getWalletSafe({ walletId: sourceWalletId })
          .catch(() => undefined),
        backgroundApiProxy.serviceAccount
          .getWalletSafe({ walletId: targetWalletId })
          .catch(() => undefined),
      ]);
      if (!active) return;
      setSourceWallet(srcWallet);
      setTargetWallet(dstWallet);
    };
    void loadWallets();
    return () => {
      active = false;
    };
  }, [sourceWalletId, targetWalletId]);

  useEffect(() => {
    if (!checking) return;
    let active = true;
    const load = async () => {
      try {
        const result = await checkAddresses();
        if (active) setSummary(result);
      } catch (error) {
        if (!active) return;
        defaultLogger.wallet.keylessMigration.missingAddressesCheckFailed({
          stage: 'step5Load',
          ...buildKeylessMigrationLogError(error),
        });
        setSummary(undefined);
      } finally {
        if (active) setChecking(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [checkAddresses, checking]);

  const displayCards = useMemo(() => {
    const list: IKeylessMigrationWalletMissingAddresses[] = [];
    if (summary?.source) {
      list.push(summary.source);
    }
    if (summary?.target) {
      list.push(summary.target);
    }
    return list;
  }, [summary]);

  const pendingTasks = useMemo(
    () => displayCards.filter((task) => task.missingPairCount > 0),
    [displayCards],
  );

  const hasRemainingMissing = Boolean(
    summary?.hasMissing && pendingTasks.length > 0,
  );

  const latestTasksRef = useRef<IKeylessMigrationWalletMissingAddresses[]>([]);
  latestTasksRef.current = pendingTasks;

  const runBatchTasksInController = useCallback(
    async (
      controller: IProgressController,
      targetTasks: IKeylessMigrationWalletMissingAddresses[],
    ) => {
      if (batchRunningRef.current) return;
      batchRunningRef.current = true;
      cancelledRef.current = false;
      setIsRunning(true);

      const executableTasks = targetTasks.filter(
        (task) => task.missingPairCount > 0,
      );
      const totalExpected = executableTasks.reduce(
        (acc, task) => acc + task.missingPairCount,
        0,
      );
      controller.update({
        phase: 'running',
        current: 0,
        total: totalExpected,
        createdCount: 0,
        failedCount: 0,
        errorMessages: [],
      });

      let completedBase = 0;
      let currentTaskWeight = 0;
      const onBatchProgress = (
        payload: IAppEventBusPayload[EAppEventBusNames.BatchCreateAccount],
      ) => {
        if (cancelledRef.current) return;
        if (
          typeof payload?.progressCurrent === 'number' &&
          typeof payload?.progressTotal === 'number' &&
          payload.progressTotal > 0 &&
          currentTaskWeight > 0
        ) {
          const taskScaled = Math.min(
            currentTaskWeight,
            Math.round(
              (payload.progressCurrent / payload.progressTotal) *
                currentTaskWeight,
            ),
          );
          controller.update({
            current: Math.min(totalExpected, completedBase + taskScaled),
          });
        }
      };
      appEventBus.on(EAppEventBusNames.BatchCreateAccount, onBatchProgress);

      const errorMessages: string[] = [];

      try {
        for (const task of executableTasks) {
          if (cancelledRef.current || !mountedRef.current) {
            break;
          }
          currentTaskWeight = task.missingPairCount;

          let taskIndexedAccountIds: string[] | undefined;
          if (task.role === 'source') {
            taskIndexedAccountIds = sourceIndexedAccountIds;
          } else if (targetIndexedAccountId) {
            taskIndexedAccountIds = [targetIndexedAccountId];
          }

          try {
            // eslint-disable-next-line no-await-in-loop
            const result =
              await backgroundApiProxy.serviceKeylessMigration.completeMissingAddressesForWallet(
                {
                  walletId: task.walletId,
                  role: task.role,
                  indexedAccountIds: taskIndexedAccountIds,
                  networkIds: task.missingNetworkIds,
                },
              );
            if (result.errorMessage) {
              errorMessages.push(`${task.walletName}: ${result.errorMessage}`);
            }
          } catch (error) {
            if (!cancelledRef.current) {
              const msg =
                error instanceof Error ? error.message : String(error);
              errorMessages.push(`${task.walletName}: ${msg}`);
            }
          }

          completedBase += task.missingPairCount;
          if (!cancelledRef.current) {
            controller.update({
              current: Math.min(totalExpected, completedBase),
            });
          }
        }

        const latestSummary = await checkAddresses().catch((error) => {
          defaultLogger.wallet.keylessMigration.missingAddressesCheckFailed({
            stage: 'postCreateRecheck',
            ...buildKeylessMigrationLogError(error),
          });
          return undefined;
        });

        if (!latestSummary) {
          // A failed recheck says nothing about how many addresses were created.
          // Retry the read before offering more creation.
          if (mountedRef.current) {
            setSummary(undefined);
            setHasAttempted(true);
          }
          controller.update({ phase: 'checkFailed', errorMessages: [] });
          return;
        }
        const remainingCount = latestSummary.totalMissingPairCount;
        const createdCount = Math.max(0, totalExpected - remainingCount);

        if (mountedRef.current) {
          setSummary(latestSummary);
          latestTasksRef.current = [
            latestSummary.source,
            latestSummary.target,
          ].filter(
            (task): task is IKeylessMigrationWalletMissingAddresses =>
              !!task && task.missingPairCount > 0,
          );
          setHasAttempted(true);
        }

        if (cancelledRef.current) {
          controller.update({
            phase: 'cancelled',
            createdCount,
            failedCount: remainingCount,
            errorMessages,
          });
        } else if (remainingCount > 0 || errorMessages.length > 0) {
          controller.update({
            phase: 'partial',
            current: totalExpected,
            createdCount,
            failedCount: remainingCount,
            errorMessages,
          });
        } else {
          controller.update({
            phase: 'done',
            current: totalExpected,
            createdCount,
            failedCount: 0,
            errorMessages: [],
          });
        }
      } finally {
        batchRunningRef.current = false;
        appEventBus.off(EAppEventBusNames.BatchCreateAccount, onBatchProgress);
        if (mountedRef.current) {
          setIsRunning(false);
        }
      }
    },
    [checkAddresses, sourceIndexedAccountIds, targetIndexedAccountId],
  );

  const handleCreateAddresses = useCallback(async () => {
    const initialTasks = latestTasksRef.current;
    if (batchRunningRef.current || initialTasks.length === 0) return;

    const totalExpected = initialTasks.reduce(
      (acc, task) => acc + task.missingPairCount,
      0,
    );
    const controller = createProgressController({
      phase: 'running',
      current: 0,
      total: totalExpected,
      createdCount: 0,
      failedCount: 0,
      errorMessages: [],
    });

    const handleCancelFlow = async () => {
      cancelledRef.current = true;
      defaultLogger.wallet.keylessMigration.addressSetupUserAction({
        action: 'cancel',
        remainingCount: summary?.totalMissingPairCount,
      });
      controller.update({ phase: 'cancelled' });
      await backgroundApiProxy.serviceBatchCreateAccount
        .cancelBatchCreateAccountsFlow()
        .catch(() => undefined);
    };

    const handleRetryFlow = async () => {
      const remainingTasks = latestTasksRef.current;
      defaultLogger.wallet.keylessMigration.addressSetupUserAction({
        action: 'retry',
        remainingCount: remainingTasks.reduce(
          (acc, task) => acc + task.missingPairCount,
          0,
        ),
      });
      if (remainingTasks.length === 0) {
        controller.update({ phase: 'done', failedCount: 0, errorMessages: [] });
        return;
      }
      await runBatchTasksInController(controller, remainingTasks);
    };

    setGlobalShowDeviceProgressDialogEnabled(false);
    Dialog.show({
      showExitButton: false,
      dismissOnOverlayPress: false,
      onClose: () => {
        setGlobalShowDeviceProgressDialogEnabled(true);
      },
      renderContent: (
        <AddressCreateProgressDialogContent
          controller={controller}
          onCancelFlow={handleCancelFlow}
          onRetryFlow={handleRetryFlow}
        />
      ),
    });

    await runBatchTasksInController(controller, initialTasks);
  }, [runBatchTasksInController, summary?.totalMissingPairCount]);

  return (
    <Page scrollEnabled>
      <Page.Header
        title={
          hasRemainingMissing
            ? copy.addressSetup.title
            : copy.addressSetup.reviewTitle
        }
        headerRight={() => <KeylessMigrationCloseButton galleryStep="step5" />}
      />
      <KeylessMigrationExitPrevent />
      <KeylessMigrationStepBar currentStep={5} />
      <Page.Body>
        <KeylessMigrationAddressSetupContent
          checking={checking}
          cards={displayCards}
          sourceWallet={sourceWallet}
          targetWallet={targetWallet}
          sourceIndexedAccountIds={sourceIndexedAccountIds}
          targetIndexedAccountId={targetIndexedAccountId}
        />
      </Page.Body>
      <AddressSetupFooter
        disabled={checking || isRunning || opening}
        loading={opening}
        attempted={hasAttempted}
        onRetryCheck={
          !displayCards.length && !checking
            ? () => setChecking(true)
            : undefined
        }
        missingSource={summary?.source?.missingPairCount ?? 0}
        missingTarget={summary?.target?.missingPairCount ?? 0}
        onCreate={handleCreateAddresses}
        onNext={() => {
          void start(() => {
            if (hasRemainingMissing) {
              defaultLogger.wallet.keylessMigration.addressSetupUserAction({
                action: 'continueWithMissing',
                remainingCount: summary?.totalMissingPairCount ?? 0,
              });
            }
            navigation.replace(
              EAccountManagerStacksRoutes.KeylessMigrationScanning,
              {
                sourceWalletId,
                sourceIndexedAccountIds,
                networkIds,
                targetWalletId,
                targetIndexedAccountId,
                skipAutoCreateMissingAccounts: true,
              },
            );
          });
        }}
      />
    </Page>
  );
}

export default KeylessMigrationAddressSetupPage;
