import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useRoute } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import {
  HeaderIconButton,
  Page,
  SizableText,
  Switch,
  Toast,
  XStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePrevious } from '@onekeyhq/kit/src/hooks/usePrevious';
import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useKeylessMigrationProgressAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/keyless';
import { isLocalSignCancellation } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EAccountManagerStacksRoutes,
  type IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';
import {
  buildApprovedFeeCaps,
  migrationFeeRisk,
  migrationFundingKey,
} from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import { migrationBlock } from '@onekeyhq/shared/src/utils/keylessMigrationSelection';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import {
  EKeylessMigrationItemStatus,
  EKeylessMigrationPhase,
  type IKeylessMigrationPlan,
  type IMigrationExecutionRequest,
} from '@onekeyhq/shared/types/keylessMigration';

import {
  type IKeylessMigrationPreTransferStage,
  type IQuoteNotice,
  KeylessMigrationPreTransferContent,
  useTransferReviewState,
} from './components/KeylessMigrationPreTransferContent';
import { KeylessMigrationCloseButton } from './KeylessMigrationCloseButton';
import { KeylessMigrationExitPrevent } from './KeylessMigrationExitPrevent';
import { KeylessMigrationStepBar } from './KeylessMigrationStepBar';
import { getKeylessMigrationCopy } from './keylessSunsetCopy';
import { getTransferCopy } from './transfer/transferCopy';
import {
  MIGRATION_QUOTE_TTL_MS,
  showNativeApproval,
} from './transfer/TransferReview';
import { useFeeSelection } from './transfer/useFeeSelection';
import { useMigrationSubsidyLogin } from './useMigrationSubsidy';

import type { RouteProp } from '@react-navigation/native';

type IRouteProp = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationPreTransfer
>;

type IMigrationServiceWithQuoteRefresh =
  typeof backgroundApiProxy.serviceKeylessMigration & {
    refreshMigrationPlanQuotes?: (params: {
      planId: string;
      itemIds?: string[];
      signOnly?: boolean;
      showProgress?: boolean;
    }) => Promise<IKeylessMigrationPlan | undefined>;
    cancelMigrationQuoteRefresh?: (params: { planId: string }) => Promise<void>;
  };

function PreTransferPlan({ params }: { params: IRouteProp['params'] }) {
  const intl = useIntl();
  const labels = useMemo(() => getTransferCopy(intl.locale), [intl.locale]);
  const copy = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );
  const navigation = useAppNavigation();
  const {
    planId,
    sourceIndexedAccountIds,
    networkIds,
    targetIndexedAccountId,
    remainingNetworkIds,
    afterSimulation,
    retryAfterFeeChange,
    nativeConfirmation,
  } = params;
  const loginForSubsidy = useMigrationSubsidyLogin();

  const [plan, setPlan] = useState<IKeylessMigrationPlan | undefined>(
    undefined,
  );
  const [loading, setLoading] = useState(true);
  const [stage, setStage] =
    useState<IKeylessMigrationPreTransferStage>('ready');
  const [progress] = useKeylessMigrationProgressAtom();
  const [retryItemIds, setRetryItemIds] = useState<string[]>();
  const estimating = stage === 'estimating' || !!retryItemIds;
  const previous = usePrevious(estimating ? progress : undefined);
  // Ready reaches the UI before the plan promise resolves. Its counters
  // describe execution, so keep the completed fee pass visible for this frame.
  const finishing =
    progress.phase === EKeylessMigrationPhase.Ready &&
    previous?.phase === EKeylessMigrationPhase.Estimating &&
    previous.planId === progress.planId;
  const feeProgress =
    estimating &&
    (!retryItemIds ||
      (!!progress.estimateId && progress.totalCount === retryItemIds.length)) &&
    (progress.phase === EKeylessMigrationPhase.Estimating || finishing) &&
    progress.planId === plan?.planId
      ? progress
      : undefined;
  const estimateId = feeProgress?.estimateId;
  const mountedRef = useRef(true);
  const startLock = useRef<
    | {
        id: string;
        entered: boolean;
        enter: () => void;
      }
    | undefined
  >(undefined);
  useEffect(() => {
    const pending = startLock.current;
    if (
      pending &&
      progress.planId === planId &&
      progress.authorizedRequestId === pending.id
    ) {
      pending.enter();
    }
  }, [planId, progress.planId, progress.authorizedRequestId]);
  const [pausedEstimate, setPausedEstimate] = useState<string>();
  const isEstimatePaused = !!estimateId && pausedEstimate === estimateId;
  // A delayed cleanup from the previous page cannot cancel a newer estimate.
  useEffect(() => {
    if (!estimateId) return;
    return () => {
      void backgroundApiProxy.serviceKeylessMigration
        .controlMigrationEstimate({ planId, estimateId, action: 'cancel' })
        .catch(() => undefined);
    };
  }, [estimateId, planId]);
  const toggleEstimate = () => {
    if (!estimateId) return;
    const action = isEstimatePaused ? 'resume' : 'pause';
    setPausedEstimate(isEstimatePaused ? undefined : estimateId);
    void backgroundApiProxy.serviceKeylessMigration
      .controlMigrationEstimate({
        planId,
        estimateId,
        action,
      })
      .catch(() => {
        if (mountedRef.current) {
          setPausedEstimate(isEstimatePaused ? estimateId : undefined);
          Toast.error({ title: copy.progress.batchInterrupted });
        }
      });
  };
  const [refreshingSubsidy, setRefreshingSubsidy] = useState(false);
  const [refreshingGasTopUp, setRefreshingGasTopUp] = useState(false);
  const [estimateErrorMessage, setEstimateErrorMessage] = useState<
    string | undefined
  >(undefined);
  const [devSettings] = useDevSettingsPersistAtom();
  const forceSignOnly = Boolean(
    devSettings.enabled && devSettings.settings?.alwaysSignOnlySendTx,
  );
  const [simulate, setSimulate] = useState(true);
  const signOnly =
    forceSignOnly || (!!platformEnv.isLocalDevelopmentBuild && simulate);

  const forcedMode = useRef(forceSignOnly);
  forcedMode.current = forceSignOnly;
  const modeRef = useRef(signOnly);
  modeRef.current = signOnly;
  const estimateRun = useRef(0);
  const lastSkipSubsidyRef = useRef(false);
  const [quotedAt, setQuotedAt] = useState<number | undefined>(undefined);
  const [quoteStale, setQuoteStale] = useState(false);
  const [refreshingQuotes, setRefreshingQuotes] = useState(false);
  const [awaitingQuoteRefresh, setAwaitingQuoteRefresh] = useState(false);
  const [quoteNotice, setQuoteNotice] = useState<IQuoteNotice | undefined>(
    undefined,
  );
  const quoteRefreshSeqRef = useRef(0);
  const pendingNativeReview = useRef<string | undefined>(undefined);
  const interruptNativeReview = useCallback(() => {
    const reviewRequestId = pendingNativeReview.current;
    if (!reviewRequestId) return;
    pendingNativeReview.current = undefined;
    void backgroundApiProxy.serviceKeylessMigration
      .pauseMigration({ planId, reviewRequestId })
      .catch(() => undefined);
  }, [planId]);
  const quoteRefreshTaskRef = useRef<
    | Promise<{ downgradedCount: number; plan?: IKeylessMigrationPlan }>
    | undefined
  >(undefined);

  const cancelQuoteRefresh = useCallback((targetPlanId: string) => {
    quoteRefreshSeqRef.current += 1;
    quoteRefreshTaskRef.current = undefined;
    setRefreshingQuotes(false);
    const service =
      backgroundApiProxy.serviceKeylessMigration as IMigrationServiceWithQuoteRefresh;
    void service
      .cancelMigrationQuoteRefresh?.({ planId: targetPlanId })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      interruptNativeReview();
      const pending = startLock.current;
      startLock.current = undefined;
      if (pending && !pending.entered) {
        void backgroundApiProxy.serviceKeylessMigration
          .cancelMigration({ planId, startRequestId: pending.id })
          .catch(() => undefined);
      }
      estimateRun.current += 1;
      cancelQuoteRefresh(planId);
    };
  }, [cancelQuoteRefresh, interruptNativeReview, planId]);

  const runFeeEstimation = useCallback(
    async (
      targetPlanId: string,
      skipSubsidy: boolean,
      options?: {
        refresh?: () => Promise<IKeylessMigrationPlan | undefined>;
        retryIds?: string[];
        onRefreshed?: (estimate: IKeylessMigrationPlan) => void;
      },
    ) => {
      if (!mountedRef.current || startLock.current) return;
      cancelQuoteRefresh(targetPlanId);
      setQuoteNotice(undefined);
      estimateRun.current += 1;
      const run = estimateRun.current;
      lastSkipSubsidyRef.current = skipSubsidy;
      setEstimateErrorMessage(undefined);
      const ids = options?.retryIds;
      setRetryItemIds(ids);
      if (!ids) setStage('estimating');
      try {
        const estimated = options?.refresh
          ? await options.refresh()
          : await backgroundApiProxy.serviceKeylessMigration.estimateMigrationPlanFees(
              {
                planId: targetPlanId,
                skipSubsidy,
                ...(ids ? { retryItemIds: ids } : undefined),
                ...(platformEnv.isLocalDevelopmentBuild
                  ? { signOnly: modeRef.current }
                  : {}),
              },
            );
        if (run !== estimateRun.current) return;
        setPlan(estimated);
        if (estimated) {
          setQuotedAt(estimated.feeEstimatedAt ?? Date.now());
          setQuoteStale(false);
          options?.onRefreshed?.(estimated);
        }
        setStage('ready');
      } catch (error) {
        if (run !== estimateRun.current) return;
        const message = error instanceof Error ? error.message : String(error);
        if (ids) {
          Toast.error({ title: labels.estimateFailed, message });
          return;
        }
        setEstimateErrorMessage(message);
        setStage('estimate_failed');
      } finally {
        if (ids && run === estimateRun.current) setRetryItemIds(undefined);
      }
    },
    [cancelQuoteRefresh, labels.estimateFailed],
  );

  useEffect(() => {
    let active = true;
    const loadPlan = async () => {
      setLoading(true);
      try {
        const loaded =
          await backgroundApiProxy.serviceKeylessMigration.getMigrationPlan({
            planId,
          });
        if (!active) return;
        if (!loaded) {
          defaultLogger.wallet.keylessMigration.previewUserAction({
            planId,
            action: 'planExpired',
          });
          setPlan(undefined);
          return;
        }
        setPlan(loaded);

        if (
          (retryAfterFeeChange || nativeConfirmation) &&
          platformEnv.isLocalDevelopmentBuild
        ) {
          // The background owns the previous mode. A fresh migration still
          // defaults to simulation and route params cannot enable broadcasting.
          modeRef.current = forcedMode.current || loaded.signOnly !== false;
          setSimulate(modeRef.current);
        }
        if (afterSimulation) {
          // Rebuild from the original selection, never from signed transactions.
          setLoading(false);
          await runFeeEstimation(loaded.planId, loaded.skipSubsidy ?? false);
          return;
        }

        if (loaded.isFeeEstimated === false) {
          if (!loaded.skipSubsidy) {
            const isPrimeLoggedIn = await backgroundApiProxy.servicePrime
              .isLoggedIn()
              .catch(() => false);
            if (!active) return;
            if (!isPrimeLoggedIn) {
              setStage('login_gate');
              return;
            }
            setLoading(false);
            await runFeeEstimation(loaded.planId, false);
            return;
          }
          // The user explicitly opted out of subsidy for this selection.
          setLoading(false);
          await runFeeEstimation(loaded.planId, true);
          return;
        }

        setStage('ready');
        setQuotedAt(loaded.feeEstimatedAt ?? Date.now());
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadPlan();
    return () => {
      active = false;
    };
  }, [
    afterSimulation,
    nativeConfirmation,
    planId,
    retryAfterFeeChange,
    runFeeEstimation,
  ]);

  const handleLoginForSubsidy = useCallback(async () => {
    const activePlanId = plan?.planId ?? planId;
    const wasLoginGate = stage === 'login_gate';
    setRefreshingSubsidy(true);
    try {
      if (!(await loginForSubsidy(activePlanId)) || !mountedRef.current) return;
      if (wasLoginGate) {
        setRefreshingSubsidy(false);
        await runFeeEstimation(activePlanId, false);
        return;
      }
      await runFeeEstimation(activePlanId, false, {
        refresh: () =>
          backgroundApiProxy.serviceKeylessMigration.refreshMigrationPlanSubsidy(
            {
              planId: activePlanId,
            },
          ),
      });
    } finally {
      if (mountedRef.current) {
        setRefreshingSubsidy(false);
      }
    }
  }, [loginForSubsidy, plan?.planId, planId, runFeeEstimation, stage]);

  const handleSkipLoginForSubsidy = useCallback(() => {
    const activePlanId = plan?.planId ?? planId;
    defaultLogger.wallet.keylessMigration.previewUserAction({
      planId: activePlanId,
      action: 'skipSubsidyLogin',
    });
    void runFeeEstimation(activePlanId, true);
  }, [plan?.planId, planId, runFeeEstimation]);

  const reviewState = useTransferReviewState();
  const { setReview } = reviewState;
  const fees = useFeeSelection(plan, signOnly);
  const { reconcileQuoteRefresh, unlockItems } = fees;
  const [preparing, setPreparing] = useState(false);
  const planRef = useRef(plan);
  planRef.current = plan;
  const chosenRef = useRef(fees.chosen);
  chosenRef.current = fees.chosen;

  // A simulated payment reserves a different balance from a live payment.
  // Ordinary checkbox changes never trigger a new fee pass.
  const modeChanged =
    platformEnv.isLocalDevelopmentBuild &&
    plan?.hasModeHistory &&
    plan.signOnly !== signOnly;
  useEffect(() => {
    if (modeChanged && plan && stage === 'ready' && !loading)
      void runFeeEstimation(plan.planId, plan.skipSubsidy ?? false);
  }, [loading, modeChanged, plan, runFeeEstimation, stage]);
  const ready =
    !!plan &&
    !loading &&
    !modeChanged &&
    stage === 'ready' &&
    plan.isFeeEstimated !== false;
  const readyRef = useRef(ready);
  readyRef.current = ready;
  const disabled =
    !ready ||
    !fees.chosen.length ||
    !!retryItemIds ||
    refreshingSubsidy ||
    refreshingGasTopUp ||
    preparing ||
    awaitingQuoteRefresh;

  useEffect(() => {
    if (!ready || quotedAt === undefined) {
      setQuoteStale(false);
      return;
    }
    const elapsed = Date.now() - quotedAt;
    if (elapsed >= MIGRATION_QUOTE_TTL_MS) {
      setQuoteStale(true);
      return;
    }
    setQuoteStale(false);
    const timer = setTimeout(() => {
      if (mountedRef.current) setQuoteStale(true);
    }, MIGRATION_QUOTE_TTL_MS - elapsed);
    return () => clearTimeout(timer);
  }, [quotedAt, ready]);

  // Expiry only reveals the footer action. Its confirmation supplies the
  // explicit scope to refresh, independent of the signing-time fee check.
  const refreshRequestedQuotes = useCallback(
    (itemIds: string[]) => {
      const currentPlan = planRef.current;
      const service =
        backgroundApiProxy.serviceKeylessMigration as IMigrationServiceWithQuoteRefresh;
      if (
        !mountedRef.current ||
        startLock.current ||
        !readyRef.current ||
        !currentPlan ||
        !service.refreshMigrationPlanQuotes ||
        !itemIds.length ||
        estimating ||
        preparing ||
        refreshingGasTopUp ||
        refreshingSubsidy
      ) {
        return undefined;
      }
      if (quoteRefreshTaskRef.current) return quoteRefreshTaskRef.current;
      quoteRefreshSeqRef.current += 1;
      const seq = quoteRefreshSeqRef.current;
      setRefreshingQuotes(true);
      setQuoteNotice(undefined);
      setRetryItemIds(itemIds);
      const task = service
        .refreshMigrationPlanQuotes({
          planId: currentPlan.planId,
          itemIds,
          signOnly: modeRef.current,
          showProgress: true,
        })
        .then((refreshed) => {
          if (!mountedRef.current || seq !== quoteRefreshSeqRef.current) {
            return { downgradedCount: 0, plan: undefined };
          }
          if (!refreshed) {
            Toast.error({ title: labels.estimateFailed });
            return { downgradedCount: 0, plan: undefined };
          }
          const diff = reconcileQuoteRefresh(refreshed);
          if (diff.downgradedIds.length) setReview(undefined);
          setPlan(refreshed);
          setQuotedAt(refreshed.feeEstimatedAt ?? Date.now());
          setQuoteStale(false);
          if (diff.downgradedIds.length > 0 || diff.improvedIds.length > 0) {
            setQuoteNotice({
              downgradedCount: diff.downgradedIds.length,
              improvedCount: diff.improvedIds.length,
            });
          } else {
            setQuoteNotice(undefined);
          }
          const targets = new Set(itemIds);
          const failed = refreshed.items.filter(
            (item) =>
              targets.has(item.id) &&
              item.status === EKeylessMigrationItemStatus.FeeEstimateFailed,
          ).length;
          Toast.message({
            title: labels.refreshedFees(
              targets.size,
              failed,
              diff.downgradedIds.length,
            ),
          });
          return {
            downgradedCount: diff.downgradedIds.length,
            plan: refreshed,
          };
        })
        .catch(() => {
          if (mountedRef.current && seq === quoteRefreshSeqRef.current)
            Toast.error({ title: labels.estimateFailed });
          return { downgradedCount: 0, plan: undefined };
        })
        .finally(() => {
          if (quoteRefreshTaskRef.current === task) {
            quoteRefreshTaskRef.current = undefined;
          }
          if (mountedRef.current && seq === quoteRefreshSeqRef.current) {
            setRefreshingQuotes(false);
            setRetryItemIds(undefined);
          }
        });
      quoteRefreshTaskRef.current = task;
      return task;
    },
    [
      estimating,
      labels,
      preparing,
      reconcileQuoteRefresh,
      refreshingGasTopUp,
      refreshingSubsidy,
      setReview,
    ],
  );

  const refreshFunding = async (
    requestedIds: string[],
    origin: 'review' | 'list' | 'low',
  ) => {
    const currentPlan = planRef.current;
    if (
      !currentPlan ||
      currentPlan.planId !== planId ||
      !mountedRef.current ||
      !readyRef.current ||
      modeRef.current !== signOnly ||
      startLock.current ||
      estimating ||
      preparing ||
      refreshingGasTopUp
    )
      return;
    // A deposit dialog can outlive its plan. Recheck only the same sources
    // that are still selected.
    // A single low-balance retry intentionally starts from an unchecked row.
    let itemIds = requestedIds;
    if (currentPlan !== plan) {
      const requested = new Set(requestedIds);
      const sources = new Map(
        fees.rows.map((row) => [row.id, migrationFundingKey(row)]),
      );
      const currentRows =
        origin === 'low' ? currentPlan.items : chosenRef.current;
      itemIds = currentRows
        .filter(
          (row) =>
            requested.has(row.id) &&
            sources.get(row.id) === migrationFundingKey(row) &&
            (origin !== 'low' || migrationBlock(row) === 'low'),
        )
        .map((row) => row.id);
    }
    if (!itemIds.length) return;
    setRefreshingGasTopUp(true);
    try {
      await runFeeEstimation(planId, currentPlan.skipSubsidy ?? false, {
        retryIds: itemIds,
        refresh: () =>
          backgroundApiProxy.serviceKeylessMigration.refreshMigrationPlanAfterGasTopUp(
            {
              planId,
              itemIds,
              signOnly,
            },
          ),
        onRefreshed: (estimate) => {
          if (origin === 'low') return;
          // A deposit can also change prices or sponsorship. Do not add
          // unchecked rows or silently accept a new economic risk.
          const diff = reconcileQuoteRefresh(estimate);
          if (diff.downgradedIds.length) {
            setReview(undefined);
            setQuoteNotice({
              downgradedCount: diff.downgradedIds.length,
              improvedCount: diff.improvedIds.length,
            });
            return;
          }
          if (origin === 'review') setReview('refreshed');
        },
      });
    } finally {
      if (mountedRef.current) setRefreshingGasTopUp(false);
    }
  };
  const retryEstimate = (retryIds?: string[]) => {
    if (
      retryIds?.length === 1 &&
      fees.rows.some(
        (row) => row.id === retryIds[0] && migrationBlock(row) === 'low',
      )
    ) {
      void refreshFunding(retryIds, 'low');
      return;
    }
    if (
      !refreshingGasTopUp &&
      !refreshingSubsidy &&
      !estimating &&
      !preparing &&
      mountedRef.current
    )
      void runFeeEstimation(
        planId,
        plan?.skipSubsidy ?? lastSkipSubsidyRef.current,
        { retryIds },
      );
  };
  const start = (request: IMigrationExecutionRequest) => {
    if (
      !plan ||
      !mountedRef.current ||
      startLock.current ||
      disabled ||
      modeRef.current !== request.signOnly
    )
      return;
    const id = generateUUID();
    const enter = () => {
      const pending = startLock.current;
      if (!mountedRef.current || pending?.id !== id || pending.entered) return;
      pending.entered = true;
      defaultLogger.wallet.keylessMigration.previewUserAction({
        planId,
        action: request.includeNativeGasSweep
          ? 'sweepWithNative'
          : 'keepNativeGas',
      });
      navigation.replace(EAccountManagerStacksRoutes.KeylessMigrationProgress, {
        planId,
        signOnly: !!request.signOnly,
        includeNativeGasSweep: request.includeNativeGasSweep,
        sourceWalletId: plan.sourceWalletId,
        sourceIndexedAccountIds,
        networkIds,
        targetWalletId: plan.targetWalletId,
        targetIndexedAccountId:
          plan.targetIndexedAccountId ?? targetIndexedAccountId,
        remainingNetworkIds,
      });
    };
    const release = () => {
      const pending = startLock.current;
      if (pending?.id !== id || pending.entered) return;
      startLock.current = undefined;
      setPreparing(false);
    };
    startLock.current = { id, enter, entered: false };
    setPreparing(true);
    // The progress atom signals authorization before the first item. The final
    // snapshot also covers fast batches whose intermediate renders were batched.
    void backgroundApiProxy.serviceKeylessMigration
      .executeMigrationPlan({ ...request, startRequestId: id })
      .then((result) => {
        if (result.planId === planId && result.authorizedRequestId === id) {
          enter();
        } else {
          release();
        }
      })
      .catch((error) => {
        if (startLock.current?.id !== id) return;
        release();
        if (isLocalSignCancellation(error)) return;
        Toast.error({
          title: copy.progress.batchInterrupted,
          message: error instanceof Error ? error.message : String(error),
        });
      });
  };
  const handleConfirmStart = useCallback(() => {
    if (
      disabled ||
      !plan ||
      planRef.current !== plan ||
      chosenRef.current !== fees.chosen
    )
      return;
    cancelQuoteRefresh(planId);
    const chosen = fees.payable;
    if (
      !chosen.length ||
      (fees.shortfalls.length && !chosen.some((row) => !row.isNative))
    )
      return;
    const selectedItemIds = chosen.map((row) => row.id);
    if (
      !mountedRef.current ||
      startLock.current ||
      modeRef.current !== signOnly
    )
      return;
    if (plan.nonDirectHoldings.hasAny) {
      defaultLogger.wallet.keylessMigration.previewUserAction({
        planId,
        action: 'confirmNonDirectHoldings',
      });
    }
    if (nativeConfirmation) {
      if (chosen.some((row) => !row.isNative) || signOnly !== plan.signOnly)
        return;
      start({
        planId,
        signOnly,
        selectedItemIds,
        includeNativeGasSweep: true,
        approvedFeeCaps: buildApprovedFeeCaps(chosen),
        nativeConfirmation,
      });
      return;
    }
    if (chosen.some((row) => !row.isNative)) {
      start({
        planId,
        signOnly,
        selectedItemIds,
        includeNativeGasSweep: false,
        approvedRiskIds: chosen
          .filter((item) => migrationFeeRisk(item))
          .map((row) => row.id),
        approvedFeeCaps: buildApprovedFeeCaps(chosen),
      });
      return;
    }
    const prepareReview = async () => {
      if (!mountedRef.current || modeRef.current !== signOnly) return undefined;
      const reviewRequestId = generateUUID();
      pendingNativeReview.current = reviewRequestId;
      try {
        const review =
          await backgroundApiProxy.serviceKeylessMigration.prepareMigrationNativeReview(
            { planId, selectedItemIds, signOnly, reviewRequestId },
          );
        return pendingNativeReview.current === reviewRequestId
          ? review
          : undefined;
      } catch (error) {
        if (pendingNativeReview.current === reviewRequestId) throw error;
        return undefined;
      } finally {
        if (pendingNativeReview.current === reviewRequestId)
          pendingNativeReview.current = undefined;
      }
    };
    setPreparing(true);
    void prepareReview()
      .then((review) => {
        if (!review || !mountedRef.current || modeRef.current !== signOnly)
          return;
        if (review.reconciled?.length) {
          const accepted = new Map(
            review.reconciled.map((row) => [row.id, row]),
          );
          setPlan(
            (current) =>
              current && {
                ...current,
                previousItems: [
                  ...(current.previousItems ?? []).filter(
                    (row) => !accepted.has(row.id),
                  ),
                  ...accepted.values(),
                ],
                retainedNative: current.retainedNative?.filter(
                  (row) => !accepted.has(row.id),
                ),
              },
          );
        }
        showNativeApproval({
          copy: labels,
          review,
          onBack: () => navigation.pop(),
          onCloseStart: interruptNativeReview,
          onRefreshReview: prepareReview,
          onApprove: (checks, latestReview = review) =>
            start({
              planId,
              signOnly,
              includeNativeGasSweep: true,
              selectedItemIds: latestReview.send.map((row) => row.id),
              approvedFeeCaps: buildApprovedFeeCaps(latestReview.send),
              nativeConfirmation: { reviewId: latestReview.id, checks },
            }),
        });
      })
      .catch((error) =>
        Toast.error({
          title: copy.progress.batchInterrupted,
          message: error instanceof Error ? error.message : String(error),
        }),
      )
      .finally(() => {
        if (mountedRef.current) setPreparing(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    cancelQuoteRefresh,
    copy.progress.batchInterrupted,
    disabled,
    fees.chosen,
    fees.payable,
    fees.shortfalls,
    interruptNativeReview,
    labels,
    nativeConfirmation,
    navigation,
    plan,
    planId,
    signOnly,
  ]);

  const handleRequestConfirm = useCallback((openReview: () => void) => {
    const inFlight = quoteRefreshTaskRef.current;
    if (!inFlight) {
      openReview();
      return;
    }
    setAwaitingQuoteRefresh(true);
    void inFlight
      .then((outcome) => {
        if (!mountedRef.current) return;
        setAwaitingQuoteRefresh(false);
        if (outcome.downgradedCount > 0) return;
        openReview();
      })
      .catch(() => {
        if (mountedRef.current) setAwaitingQuoteRefresh(false);
      });
  }, []);
  const funding = reviewState.review === 'funding' && ready;
  const backToReview = useCallback(() => setReview('refreshed'), [setReview]);
  const fundingBack = useCallback(
    () => (
      <HeaderIconButton
        icon="ChevronLeftOutline"
        testID="migration-funding-back"
        accessibilityLabel={labels.returnToReview}
        onPress={backToReview}
      />
    ),
    [backToReview, labels.returnToReview],
  );
  const backToNativePreview = useCallback(() => {
    navigation.replace(EAccountManagerStacksRoutes.KeylessMigrationPreview, {
      planId,
      sourceWalletId: params.sourceWalletId,
      sourceIndexedAccountIds,
      networkIds,
      targetWalletId: params.targetWalletId,
      targetIndexedAccountId,
      remainingNetworkIds,
      nativeConfirmation,
    });
  }, [
    nativeConfirmation,
    navigation,
    networkIds,
    params.sourceWalletId,
    params.targetWalletId,
    planId,
    remainingNetworkIds,
    sourceIndexedAccountIds,
    targetIndexedAccountId,
  ]);
  const backToSelection = nativeConfirmation ? backToNativePreview : undefined;
  const title = estimating ? labels.estimating : labels.ready;
  return (
    <Page scrollEnabled={false}>
      <Page.Header
        title={funding ? labels.fundingTitle : title}
        headerLeft={funding ? fundingBack : undefined}
        headerBackVisible={funding ? false : undefined}
        headerRight={() => (
          <KeylessMigrationCloseButton
            galleryStep="step7"
            onRequestExit={interruptNativeReview}
            devActions={
              platformEnv.isLocalDevelopmentBuild &&
              ready &&
              !funding &&
              !nativeConfirmation ? (
                <XStack gap="$1" alignItems="center" pr="$1">
                  <SizableText size="$bodyXs" color="$textSubdued">
                    {labels.simulate}
                  </SizableText>
                  <Switch
                    size="small"
                    disabled={
                      forceSignOnly ||
                      estimating ||
                      preparing ||
                      refreshingGasTopUp ||
                      refreshingSubsidy
                    }
                    testID="keyless-pre-transfer-sign-only"
                    accessibilityLabel={labels.simulate}
                    value={signOnly}
                    onChange={(next) => {
                      if (!forceSignOnly) setSimulate(next);
                    }}
                  />
                </XStack>
              ) : undefined
            }
          />
        )}
      />
      {funding ? null : <KeylessMigrationStepBar currentStep={7} />}
      <KeylessMigrationPreTransferContent
        nativeOnly={!!nativeConfirmation}
        reviewState={reviewState}
        loading={loading}
        plan={plan}
        stage={stage}
        fees={fees}
        feeProgress={feeProgress}
        estimatePaused={isEstimatePaused}
        onToggleEstimate={estimateId ? toggleEstimate : undefined}
        preparing={preparing || refreshingGasTopUp || awaitingQuoteRefresh}
        refreshingSubsidy={refreshingSubsidy}
        estimateErrorMessage={estimateErrorMessage}
        retryItemIds={retryItemIds}
        quoteStale={quoteStale}
        refreshingQuotes={refreshingQuotes}
        quoteNotice={quoteNotice}
        onRefreshQuotes={
          typeof (
            backgroundApiProxy.serviceKeylessMigration as IMigrationServiceWithQuoteRefresh
          ).refreshMigrationPlanQuotes === 'function'
            ? (ids) => {
                if (planRef.current === plan && modeRef.current === signOnly)
                  void refreshRequestedQuotes(ids);
              }
            : undefined
        }
        onDismissQuoteNotice={() => setQuoteNotice(undefined)}
        onRetryFailedFees={retryEstimate}
        onRefreshFunding={refreshFunding}
        onLoginForSubsidy={() => {
          unlockItems();
          void handleLoginForSubsidy();
        }}
        onSkipLoginForSubsidy={handleSkipLoginForSubsidy}
        onRetryEstimate={() => retryEstimate()}
        onConfirmStart={handleConfirmStart}
        onRequestConfirm={handleRequestConfirm}
      />
      {!loading && !plan ? (
        <Page.Footer
          onConfirm={() => navigation.pop()}
          onConfirmText={copy.preview.backToScan}
          confirmButtonProps={{
            testID: 'keyless-migration-pre-transfer-back-btn',
          }}
        />
      ) : null}
      <KeylessMigrationExitPrevent
        onStepBack={funding ? backToReview : backToSelection}
      />
    </Page>
  );
}

export function KeylessMigrationPreTransferPage() {
  const { params } = useRoute<IRouteProp>();
  // A new plan must not inherit a pending estimate or a previous risk acknowledgement.
  return <PreTransferPlan key={params.planId} params={params} />;
}

export default KeylessMigrationPreTransferPage;
