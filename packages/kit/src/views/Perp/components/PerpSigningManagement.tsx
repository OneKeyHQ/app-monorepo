import {
  type ComponentProps,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';
import { useWindowDimensions } from 'react-native';

import {
  Button,
  Dialog,
  Divider,
  Empty,
  HeightTransition,
  type IDeferredPromise,
  Icon,
  LottieView,
  NavBackButton,
  Progress,
  SegmentControl,
  SizableText,
  Skeleton,
  Spinner,
  Toast,
  XStack,
  YStack,
  buildDeferredPromise,
  useDialogInstance,
  useMedia,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorCreateAddressButton } from '@onekeyhq/kit/src/components/AccountSelector/AccountSelectorCreateAddressButton';
import { useAccountSelectorTrigger } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorTrigger';
import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import { useIsMounted } from '@onekeyhq/kit/src/hooks/useIsMounted';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import {
  type IPerpsActiveAccountStatusAtom,
  type IPerpsSigningMode,
  useHyperLiquidAgentPasswordStatusAtom,
  usePerpsAccountLoadingInfoAtom,
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountStatusAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { isWalletSignRejection } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IHex } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { useToOnBoardingPage } from '../../Onboarding/hooks/useToOnBoardingPage';
import {
  useEnableTradingWithDepositFallback,
  useHandleEnableTradingPostStatus,
} from '../hooks/useEnableTradingWithDepositFallback';
import { useIsPerpsAccountSelectionResolved } from '../hooks/usePerpsAccountScopedCacheAddress';
import { PerpsAccountSelectorProviderMirror } from '../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../PerpsProviderMirror';
import { getTradingButtonStyleValues } from '../utils/styleUtils';

import { usePerpDialogButtonSize } from './PerpDialogLayout';

import type { IntlShape } from 'react-intl';

type ISigningView = 'main' | 'replace' | 'list' | 'switch';
type ISigningDialogRef = { current: boolean };
type IAgentTarget = { name: string; address: IHex };
type IRevocationBatch = {
  items: IAgentTarget[];
  // A subset of items that has not yet received a successful response.
  queue: IAgentTarget[];
  confirmedCount: number;
  phase: 'switching' | 'signing' | 'stopping' | 'checking' | 'done';
  interruption?: 'canceled' | 'stopped' | 'failed';
};

function SigningStep({
  step,
  children,
}: {
  step: 'main' | 'list' | 'switch' | 'progress' | 'result';
  children: ReactNode;
}) {
  const { height } = useWindowDimensions();
  const container = useRef<TamaguiElement>(null);
  const previousStep = useRef(step);
  useLayoutEffect(() => {
    const changed = previousStep.current !== step;
    previousStep.current = step;
    if (
      changed &&
      !platformEnv.isNative &&
      container.current instanceof HTMLElement
    ) {
      container.current.focus({ preventScroll: true });
    }
  }, [step]);
  const { bottom } = useSafeAreaInsets();
  const fullWidthList = step === 'list' || step === 'switch';
  // Allow for the dialog header, outer padding and sheet inset. On short
  // screens leave room for the question and the buttons before shrinking the list.
  const availableHeight = fullWidthList
    ? Math.max(200, Math.floor(height * 0.65) - 100 - bottom)
    : Math.max(176, height - 198);
  return (
    <YStack
      ref={container}
      tabIndex={-1}
      maxHeight={availableHeight}
      overflow="hidden"
      mx={fullWidthList ? '$-5' : undefined}
      gap={fullWidthList ? 0 : '$4'}
    >
      {children}
    </YStack>
  );
}

function AgentWalletList({
  children,
  footer,
  footerSpacing = '$4',
  ...scrollProps
}: ComponentProps<typeof Dialog.ScrollView> & {
  footer: ReactNode;
  footerSpacing?: '$4' | '$5';
}) {
  const [viewportHeight, setViewportHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const canScroll = viewportHeight > 0 && contentHeight > viewportHeight + 1;

  return (
    <>
      <Dialog.ScrollView
        {...scrollProps}
        mx="$5"
        onLayout={(event) => setViewportHeight(event.nativeEvent.layout.height)}
        onContentSizeChange={(_, height) => setContentHeight(height)}
      >
        {children}
      </Dialog.ScrollView>
      {footer ? (
        <YStack
          flexShrink={0}
          borderTopWidth="$px"
          borderTopColor={canScroll ? '$borderSubdued' : '$transparent'}
          px="$5"
          pt={footerSpacing}
          gap={footerSpacing}
        >
          {footer}
        </YStack>
      ) : null}
    </>
  );
}

const revokeButtonProps = {
  size: 'small',
  variant: 'secondary',
  childrenAsText: false,
  minHeight: 24,
  pl: '$2.5',
  pr: '$2.5',
  py: '$px',
  hitSlop: 12,
} as const;

const getSigningTitle = (intl: IntlShape) =>
  intl.formatMessage({ id: ETranslations.perp_trade_signing__title });

const agentKey = (name: string, address: string) =>
  `${name}:${address.toLowerCase()}`;

const formatShortAddress = (address?: string) =>
  address ? `${address.slice(0, 8)}…${address.slice(-6)}` : '--';

// Reuse recent display data. Mutations and explicit retries still refresh.
const isRecentTabRead = (loadedAt?: number) =>
  loadedAt !== undefined && Date.now() - loadedAt < 30_000;

// Only the last dialog's public display fields. Never seed either action
// query with these values: reopening must still check the live account.
let lastSigningPreview:
  | {
      accountId: string;
      accountAddress: IHex;
      activeMode: IPerpsSigningMode;
      loadedAt: number;
      count: number;
      agent: { agentAddress: string; validUntil: number | null } | null;
    }
  | undefined;

const OPTIONS: {
  value: IPerpsSigningMode;
  labelId: ETranslations;
}[] = [
  {
    value: 'agent',
    labelId: ETranslations.perp_agent_wallet__title,
  },
  {
    value: 'main',
    labelId: ETranslations.perp_main_wallet__title,
  },
];

function RevocationBatchStep({
  batch,
  agents,
  waitingForAgents,
  onStop,
  onContinue,
  onRefresh,
  onDone,
}: {
  batch: IRevocationBatch;
  agents: IAgentTarget[] | undefined;
  waitingForAgents: boolean;
  onStop: () => void;
  onContinue: (items: IAgentTarget[], confirmedCount: number) => void;
  onRefresh: () => void;
  onDone: () => void;
}) {
  const intl = useIntl();
  const buttonSize = usePerpDialogButtonSize();
  const { items, queue, phase, interruption } = batch;
  const finished = phase === 'done' && !waitingForAgents;
  const checking =
    phase === 'checking' || (phase === 'done' && waitingForAgents);
  const canStop = phase === 'signing' && queue.length > 1;
  const signing = phase === 'signing' || phase === 'stopping';

  // Verify the entire original batch, even after a lost response or a retry.
  // Only the unacknowledged queue can be signed again.
  const authorized =
    finished && agents
      ? new Set(agents.map((item) => agentKey(item.name, item.address)))
      : undefined;
  // A replacement wallet can still have access even when all targets are gone.
  if (authorized?.size === 0) {
    return (
      <>
        <Dialog.Header />
        <SigningStep step="result">
          <Dialog.ScrollView flexGrow={0} flexShrink={1} minHeight={0}>
            <YStack alignItems="center" px="$2" pb="$3" gap="$4">
              <LottieView
                source={require('@onekeyhq/kit/assets/animations/lottie-swap-done.json')}
                width={110}
                height={110}
                autoPlay
                loop={false}
              />
              <Dialog.Title textAlign="center" accessibilityLiveRegion="polite">
                {intl.formatMessage({
                  id:
                    items.length === 1
                      ? ETranslations.perp_agent_revoked__msg
                      : ETranslations.perp_agents_revoked__msg,
                })}
              </Dialog.Title>
            </YStack>
          </Dialog.ScrollView>
          <Button
            testID="perp-signing-revoke-done"
            size={buttonSize}
            variant="primary"
            onPress={onDone}
          >
            {intl.formatMessage({ id: ETranslations.global_done })}
          </Button>
        </SigningStep>
      </>
    );
  }
  const stillAuthorized = (item: IAgentTarget) =>
    authorized?.has(agentKey(item.name, item.address));
  const remaining = items.filter(stillAuthorized);
  const retryable = queue.filter(stillAuthorized);
  const otherCount = authorized ? authorized.size - remaining.length : 0;
  const total = items.length;
  // The live list supersedes individual confirmations, including lost responses.
  const revoked = authorized ? total - remaining.length : batch.confirmedCount;
  const needsRefresh =
    finished && (!authorized || (remaining.length > 0 && !retryable.length));

  let progress: string;
  if (phase === 'switching') {
    progress = intl.formatMessage({
      id: ETranslations.perp_switching_signer__msg,
    });
  } else if (checking) {
    progress = intl.formatMessage({ id: ETranslations.global_checking });
  } else if (signing) {
    progress = intl.formatMessage(
      { id: ETranslations.perp_revoke_agents_progress__msg },
      { current: revoked, total },
    );
  } else if (!authorized) {
    progress = intl.formatMessage({
      id: ETranslations.perp_revoke_verification_failed__msg,
    });
  } else {
    let id = ETranslations.perp_agents_revoked_count__msg;
    if (remaining.length && interruption === 'stopped') {
      id = ETranslations.perp_revoke_stopped__msg;
    } else if (remaining.length && interruption === 'failed') {
      id = ETranslations.perp_revoke_incomplete__msg;
    }
    progress = intl.formatMessage({ id }, { count: revoked, total });
  }

  let stopLabelId = ETranslations.global_processing;
  if (canStop) stopLabelId = ETranslations.perp_stop_after_wallet__action;
  if (phase === 'stopping')
    stopLabelId = ETranslations.perp_revoke_stopping__msg;

  const percent = Math.round((revoked / total) * 100);

  return (
    <>
      <Dialog.Header>
        <Dialog.Title>
          {intl.formatMessage({ id: ETranslations.global_revoke })}
        </Dialog.Title>
      </Dialog.Header>
      <SigningStep step={finished ? 'result' : 'progress'}>
        <Dialog.ScrollView flexGrow={0} flexShrink={1} minHeight={0}>
          <YStack gap="$4">
            <YStack gap="$3">
              <SizableText
                testID="perp-signing-progress"
                size="$bodyMdMedium"
                accessibilityLiveRegion="polite"
              >
                {progress}
              </SizableText>
              {phase !== 'done' || authorized ? (
                <Progress
                  w="100%"
                  height="$1.5"
                  size="medium"
                  animated={false}
                  indicatorColor="$bgAccent"
                  value={percent}
                  accessibilityLabel={progress}
                />
              ) : null}
            </YStack>
            {needsRefresh ? (
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.perp_agent_revoke_unconfirmed__msg,
                })}
              </SizableText>
            ) : null}
            {otherCount > 0 ? (
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage(
                  { id: ETranslations.perp_other_agents_authorized__msg },
                  { count: otherCount },
                )}
              </SizableText>
            ) : null}
          </YStack>
        </Dialog.ScrollView>
        {finished ? (
          <XStack gap="$3">
            <Button
              testID="perp-signing-revoke-done"
              size={buttonSize}
              flex={1}
              minWidth={0}
              variant={
                needsRefresh || retryable.length ? 'secondary' : 'primary'
              }
              onPress={onDone}
            >
              {intl.formatMessage({ id: ETranslations.global_done })}
            </Button>
            {needsRefresh ? (
              <Button
                testID="perp-signing-main-list-retry"
                size={buttonSize}
                variant="primary"
                flex={1}
                minWidth={0}
                onPress={onRefresh}
              >
                {intl.formatMessage({ id: ETranslations.global_refresh })}
              </Button>
            ) : null}
            {retryable.length ? (
              <Button
                testID="perp-signing-continue-revoke"
                size={buttonSize}
                $md={{ pl: '$2', pr: '$2' }}
                variant="primary"
                flex={1}
                minWidth={0}
                onPress={() => onContinue(retryable, revoked)}
              >
                {intl.formatMessage(
                  { id: ETranslations.perp_continue_revoke__action },
                  { count: retryable.length },
                )}
              </Button>
            ) : null}
          </XStack>
        ) : (
          <Button
            testID="perp-signing-stop-revoke"
            size={buttonSize}
            variant="secondary"
            disabled={!canStop}
            onPress={onStop}
          >
            {intl.formatMessage({ id: stopLabelId })}
          </Button>
        )}
      </SigningStep>
    </>
  );
}

function PerpSigningManagementContent({
  isDialogClosedRef,
}: {
  isDialogClosedRef: ISigningDialogRef;
}) {
  const intl = useIntl();
  const { close } = useDialogInstance();
  const dialogButtonSize = usePerpDialogButtonSize();
  const { activeAccount, showAccountSelector } = useAccountSelectorTrigger({
    num: 0,
    editable: true,
    keepAllOtherAccounts: true,
    showConnectWalletModalInDappMode: true,
  });
  const toOnBoardingPage = useToOnBoardingPage();
  const [account] = usePerpsActiveAccountAtom();
  const { accountId, accountAddress, indexedAccountId } = account;
  const [accountStatus] = usePerpsActiveAccountStatusAtom();
  const [{ selectAccountLoading, enableTradingStatusPending }] =
    usePerpsAccountLoadingInfoAtom();
  const selectionResolved = useIsPerpsAccountSelectionResolved();
  const retrying = useRef(false);
  const selectedId =
    activeAccount.indexedAccount?.id ?? activeAccount.account?.id;
  const unavailable =
    selectedId && account.unavailableForAccountId === selectedId;
  const resolving =
    !activeAccount.ready ||
    selectAccountLoading ||
    (!selectionResolved && !unavailable);
  const accountKey = `${accountId}:${accountAddress}`;
  // Keep the requested tab mounted while this account's status is republished.
  const [agentActivation, setAgentActivation] = useState<{
    accountKey: string;
    initialMode: IPerpsSigningMode;
  }>();
  const activation =
    agentActivation?.accountKey === accountKey ? agentActivation : undefined;
  const resolvedKey = useRef<string | undefined>(undefined);
  const refreshing =
    resolvedKey.current === accountKey &&
    (selectAccountLoading || (Boolean(activation) && !activeAccount.ready));
  const accountAvailable =
    (refreshing || (selectionResolved && !resolving)) &&
    accountId &&
    accountAddress &&
    !accountStatus.accountNotSupport;
  useLayoutEffect(() => {
    if (agentActivation && (!activation || !accountAvailable)) {
      setAgentActivation(undefined);
    }
    if (!refreshing) {
      resolvedKey.current =
        !resolving && selectionResolved ? accountKey : undefined;
    }
  }, [
    accountKey,
    refreshing,
    resolving,
    selectionResolved,
    agentActivation,
    activation,
    accountAvailable,
  ]);
  const header = <Dialog.Header title={getSigningTitle(intl)} />;

  if (resolving && !refreshing) {
    return (
      <>
        {header}
        <Spinner size="small" />
      </>
    );
  }

  if (accountAvailable) {
    // Native can deliver the account before its status. A failed check also
    // leaves activation unknown and must not default to agent signing.
    const activeMode =
      accountStatus.details?.signingMode ?? activation?.initialMode;
    if (
      !activeMode ||
      (!activation && accountStatus.details?.activatedOk === undefined)
    ) {
      return (
        <>
          {header}
          {enableTradingStatusPending ? (
            <Spinner size="small" />
          ) : (
            <YStack gap="$5">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.referral_perks_load_failed__msg,
                })}
              </SizableText>
              <Button
                testID="perp-signing-status-retry"
                size={dialogButtonSize}
                onPress={async () => {
                  if (isDialogClosedRef.current || retrying.current) return;
                  retrying.current = true;
                  try {
                    await errorToastUtils.withErrorAutoToast(() =>
                      backgroundApiProxy.serviceHyperliquid.checkPerpsAccountStatus(),
                    );
                  } catch {
                    // Keep retry available after the error is displayed.
                  } finally {
                    retrying.current = false;
                  }
                }}
              >
                {intl.formatMessage({ id: ETranslations.global_retry })}
              </Button>
            </YStack>
          )}
        </>
      );
    }
    return (
      <PerpSigningManagementAccountContent
        key={accountKey}
        activeMode={activeMode}
        enablingAgent={Boolean(activation)}
        onAgentActivationChange={(busy) =>
          setAgentActivation(
            busy ? { accountKey, initialMode: activeMode } : undefined,
          )
        }
        refreshing={refreshing}
        accountId={accountId}
        accountAddress={accountAddress}
        accountStatus={accountStatus}
        statusPending={enableTradingStatusPending}
        isDialogClosedRef={isDialogClosedRef}
      />
    );
  }

  const { wallet } = activeAccount;
  const walletAccountId = accountId ?? activeAccount.account?.id;
  const watching =
    walletAccountId &&
    accountUtils.isWatchingAccount({ accountId: walletAccountId });
  const canCreateAddress =
    !watching &&
    accountStatus.canCreateAddress &&
    indexedAccountId &&
    wallet?.id;
  const needsWallet =
    !watching &&
    accountUtils.hasNoUsableWallet({
      wallet,
      account: activeAccount.account,
    });
  let message = ETranslations.global_switch_supported_accounts_wallets;
  let action = ETranslations.global_select_wallet;
  if (canCreateAddress) {
    message = ETranslations.network_enable_or_create_address;
  } else if (needsWallet) {
    message = ETranslations.connect_wallet_to_access_perps_trading__desc;
    action = platformEnv.isWebDappMode
      ? ETranslations.global_connect_wallet
      : ETranslations.onboarding_create_or_import_wallet;
  }

  return (
    <>
      {header}
      <YStack gap="$5" testID="perp-signing-wallet-prompt">
        <YStack gap="$1">
          {watching ? (
            <SizableText size="$bodyMdMedium">
              {intl.formatMessage({
                id: ETranslations.tx_confirm_watch_only_cant_sign__title,
              })}
            </SizableText>
          ) : null}
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({ id: message })}
          </SizableText>
        </YStack>
        {canCreateAddress ? (
          <AccountSelectorCreateAddressButton
            num={0}
            autoCreateAddress={false}
            account={{
              walletId: wallet.id,
              indexedAccountId,
              deriveType: account.deriveType,
              networkId: getNetworkIdsMap().onekeyall,
            }}
            buttonRender={(props) => (
              <Button
                size={dialogButtonSize}
                variant="primary"
                {...props}
                testID="perp-signing-create-address"
              />
            )}
          />
        ) : (
          <Button
            testID="perp-signing-select-wallet"
            size={dialogButtonSize}
            variant="primary"
            onPress={async () => {
              if (isDialogClosedRef.current) return;
              await close();
              if (needsWallet) {
                await toOnBoardingPage();
              } else {
                showAccountSelector();
              }
            }}
          >
            {intl.formatMessage({ id: action })}
          </Button>
        )}
      </YStack>
    </>
  );
}

function PerpSigningManagementAccountContent({
  accountId,
  accountAddress,
  refreshing,
  activeMode,
  enablingAgent,
  onAgentActivationChange,
  accountStatus,
  statusPending,
  isDialogClosedRef,
}: {
  accountId: string;
  accountAddress: IHex;
  refreshing: boolean;
  activeMode: IPerpsSigningMode;
  enablingAgent: boolean;
  onAgentActivationChange: (busy: boolean) => void;
  accountStatus: IPerpsActiveAccountStatusAtom;
  statusPending: boolean;
  isDialogClosedRef: ISigningDialogRef;
}) {
  const intl = useIntl();
  const { md } = useMedia();
  const { close } = useDialogInstance();
  const dialogButtonSize = usePerpDialogButtonSize();
  const isDarkTheme = useThemeVariant() === 'dark';
  const cardBg = isDarkTheme ? '$bgStrong' : '$bgSubdued';
  const [passwordStatus] = useHyperLiquidAgentPasswordStatusAtom();
  const locked = passwordStatus.requiresPasswordSetupOrVerify;
  const isMounted = useIsMounted();
  const [selection, setSelection] = useState<IPerpsSigningMode>();
  const selected = selection ?? activeMode;
  const needsDeposit = accountStatus.details?.activatedOk === false;
  const [initialPreview] = useState(() => {
    const preview = lastSigningPreview;
    return !locked &&
      !needsDeposit &&
      preview?.accountId === accountId &&
      preview.accountAddress === accountAddress &&
      preview.activeMode === activeMode &&
      isRecentTabRead(preview.loadedAt)
      ? preview
      : undefined;
  });
  const [batch, setBatch] = useState<IRevocationBatch>();
  // Selection refreshes also happen for the same wallet. Keep its batch mounted
  // but never advance to another signature until the account key is confirmed.
  const selectionGate = useRef<IDeferredPromise<boolean> | undefined>(
    undefined,
  );
  useLayoutEffect(() => {
    if (refreshing) {
      selectionGate.current = buildDeferredPromise<boolean>();
    } else {
      selectionGate.current?.resolve(true);
      selectionGate.current = undefined;
    }
  }, [refreshing]);
  useLayoutEffect(() => () => selectionGate.current?.resolve(false), []);
  const nextPressAt = useRef(0);
  const stopRevoking = useRef(false);
  const [view, setView] = useState<ISigningView>('main');
  const [pendingAction, setPendingAction] = useState(false);
  const pending = pendingAction || enablingAgent;
  const pendingRef = useRef(false);
  const [revokingKey, setRevokingKey] = useState<string | null>(null);
  const forceRefreshExtraAgentsRef = useRef(true);
  // null while the new agent is being generated, 'error' if generation failed.
  const [rotationPreview, setRotationPreview] = useState<
    { token: string; nextAgentAddress: IHex } | 'error' | null
  >(null);
  const preparedRotation = rotationPreview === 'error' ? null : rotationPreview;
  const prepareRotationError = rotationPreview === 'error';
  const [rotationAttempt, setRotationAttempt] = useState(0);
  const enableTrading = useEnableTradingWithDepositFallback();
  const handleDeposit = useHandleEnableTradingPostStatus();
  // Both tabs share this account-scoped result. With main signing, defer the
  // first read until the user actually visits the agent tab.
  const hasVisitedAgent = activeMode === 'agent' || selection !== undefined;
  const {
    result: agentResult,
    isLoading,
    run,
  } = usePromiseResult(
    async () => {
      if (needsDeposit || locked || !hasVisitedAgent) return undefined;
      try {
        const status =
          await backgroundApiProxy.servicePassword.refreshHyperLiquidAgentPasswordStatus();
        if (status.requiresPasswordSetupOrVerify) return undefined;
        const agent =
          await backgroundApiProxy.serviceHyperliquid.getActiveAgentInfo({
            accountId,
            accountAddress,
            forceRefresh: activeMode === 'main',
          });
        return { activeMode, agent, error: false, loadedAt: Date.now() };
      } catch {
        return { activeMode, agent: null, error: true };
      }
    },
    [
      accountId,
      accountAddress,
      needsDeposit,
      locked,
      hasVisitedAgent,
      activeMode,
    ],
    {
      // A signing prompt can still cover the dialog when enablement returns.
      checkIsFocused: false,
      watchLoading: true,
      undefinedResultIfReRun: false,
    },
  );
  const result =
    !locked && !needsDeposit && agentResult?.activeMode === activeMode
      ? agentResult
      : undefined;
  const agent = result?.agent ?? undefined;
  const canReplaceAgent = activeMode === 'agent' && Boolean(agent);
  const agentName = agent?.agentName;
  const agentAddress = agent?.agentAddress;
  // An updated mode starts a new lookup. Retain the previous card only for
  // display while controls are locked, never for signer or replacement checks.
  const cardResult =
    enablingAgent && !locked && !needsDeposit ? agentResult : result;

  useEffect(() => {
    if (view === 'replace' && !isLoading && result && !canReplaceAgent) {
      setView('main');
    }
  }, [view, isLoading, result, canReplaceAgent]);

  useEffect(() => {
    setRotationPreview(null);
    if (
      view !== 'replace' ||
      !canReplaceAgent ||
      !agentName ||
      !agentAddress ||
      isDialogClosedRef.current
    ) {
      return;
    }
    let active = true;
    let createdToken: string | undefined;
    const clearRotation = (token: string) => {
      void backgroundApiProxy.serviceHyperliquid
        .clearPendingAgentRotation({ accountId, accountAddress, token })
        .catch(() => undefined);
    };
    void backgroundApiProxy.serviceHyperliquid
      .prepareAgentRotation({
        accountId,
        accountAddress,
        agentName,
        agentAddress,
      })
      .then((prepared) => {
        if (!active || isDialogClosedRef.current) {
          clearRotation(prepared.token);
          return;
        }
        createdToken = prepared.token;
        setRotationPreview(prepared);
      })
      .catch(() => {
        if (active && !isDialogClosedRef.current) setRotationPreview('error');
      });
    return () => {
      active = false;
      if (createdToken) clearRotation(createdToken);
    };
  }, [
    view,
    accountId,
    accountAddress,
    agentName,
    agentAddress,
    canReplaceAgent,
    rotationAttempt,
    isDialogClosedRef,
  ]);

  const {
    result: extraAgentsResult,
    isLoading: extraAgentsLoading,
    run: runExtraAgents,
  } = usePromiseResult(
    async () => {
      const forceRefresh = forceRefreshExtraAgentsRef.current;
      forceRefreshExtraAgentsRef.current = false;
      try {
        const agents =
          await backgroundApiProxy.serviceHyperliquid.listExtraAgents({
            accountId,
            accountAddress,
            forceRefresh,
          });
        return { agents, error: false, loadedAt: Date.now() };
      } catch {
        return { agents: [], error: true };
      }
    },
    [accountId, accountAddress],
    {
      // Hardware prompts can temporarily blur the dialog during verification.
      checkIsFocused: false,
      watchLoading: true,
      undefinedResultIfReRun: false,
    },
  );

  const refreshExtraAgents = async (forceRefresh = true) => {
    forceRefreshExtraAgentsRef.current = forceRefresh;
    await runExtraAgents();
  };

  // The list may arrive before the local signer check. Drop the preview
  // immediately if the address is no longer authorized.
  const cachedAddress = initialPreview?.agent?.agentAddress.toLowerCase();
  const previewInvalid =
    locked ||
    needsDeposit ||
    initialPreview?.activeMode !== activeMode ||
    Boolean(
      cachedAddress &&
      extraAgentsResult &&
      !extraAgentsResult.agents.some(
        (item) => item.address.toLowerCase() === cachedAddress,
      ),
    );
  const preview = previewInvalid ? undefined : initialPreview;
  const cardAgent = cardResult ? cardResult.agent : preview?.agent;
  const validUntil = cardAgent?.validUntil ?? null;

  useLayoutEffect(() => {
    if (
      locked ||
      needsDeposit ||
      pending ||
      revokingKey ||
      (!result && previewInvalid) ||
      (batch && batch.phase !== 'done') ||
      result?.error ||
      extraAgentsResult?.error
    ) {
      lastSigningPreview = undefined;
    } else if (result?.loadedAt && extraAgentsResult?.loadedAt) {
      lastSigningPreview = {
        accountId,
        accountAddress,
        activeMode,
        loadedAt: Math.min(result.loadedAt, extraAgentsResult.loadedAt),
        count: extraAgentsResult.agents.length,
        agent: agent
          ? { agentAddress: agent.agentAddress, validUntil: agent.validUntil }
          : null,
      };
    }
  }, [
    accountId,
    accountAddress,
    activeMode,
    agent,
    batch,
    extraAgentsResult,
    locked,
    needsDeposit,
    pending,
    previewInvalid,
    result,
    revokingKey,
  ]);

  const expired = validUntil !== null && validUntil <= Date.now();
  const isEnabled =
    selected === activeMode &&
    accountStatus.canTrade === true &&
    (selected === 'main' || (Boolean(agent) && !expired));
  const agents = extraAgentsResult?.agents ?? [];
  const displayCount = extraAgentsResult ? agents.length : preview?.count;
  const switchingToMain = selected === 'main' && activeMode !== 'main';
  const waitingForAgents = !extraAgentsResult || Boolean(extraAgentsLoading);
  const checkingMainSwitch =
    switchingToMain && !needsDeposit && waitingForAgents;
  const checkingAgent =
    selected === 'agent' && !needsDeposit && !locked && (isLoading || !result);
  const checking = Boolean(
    statusPending || checkingAgent || checkingMainSwitch,
  );
  const checkingSwitch = checking && selected !== activeMode;
  const showChecking = useDebounce(checkingSwitch, 300);
  const busy = pending || checking;
  const needsSwitchReview =
    switchingToMain &&
    !needsDeposit &&
    !waitingForAgents &&
    !extraAgentsResult?.error &&
    agents.length > 0;
  const reviewingSwitch = view === 'switch' && needsSwitchReview && !batch;
  const enableDisabled = busy || isEnabled;
  const buttonStyles = getTradingButtonStyleValues('long');

  const handleUnlock = async () => {
    if (pendingRef.current || isDialogClosedRef.current) return;
    pendingRef.current = true;
    setPendingAction(true);
    try {
      await errorToastUtils.withErrorAutoToast(async () => {
        await backgroundApiProxy.servicePassword.promptHyperLiquidAgentPasswordSetupOrVerify();
        await backgroundApiProxy.servicePassword.ensureHyperLiquidAgentPasswordSessionReady();
      });
      // The password status change refreshes agent information via the hook.
    } catch {
      // Cancellation keeps the information hidden; other errors are toasted.
    } finally {
      pendingRef.current = false;
      if (isMounted.current) setPendingAction(false);
    }
  };

  const handleRotate = async () => {
    if (
      !agent ||
      !canReplaceAgent ||
      !preparedRotation ||
      pendingRef.current ||
      isDialogClosedRef.current
    ) {
      return;
    }
    pendingRef.current = true;
    setPendingAction(true);
    let succeeded = false;
    try {
      await backgroundApiProxy.serviceHyperliquid.rotateActiveAgent({
        accountId,
        accountAddress,
        agentName: agent.agentName,
        agentAddress: agent.agentAddress,
        ...preparedRotation,
      });
      succeeded = true;
      if (isMounted.current && !isDialogClosedRef.current) {
        setView('main');
        Toast.success({
          title: intl.formatMessage({
            id: ETranslations.perp_agent_replaced__msg,
          }),
        });
      }
    } catch {
      // The background method displays signing and authorization errors.
    } finally {
      if (isMounted.current && !isDialogClosedRef.current) {
        await Promise.all([run(), refreshExtraAgents(false)]);
        if (isMounted.current && !isDialogClosedRef.current) {
          if (!succeeded) {
            setRotationPreview(null);
            setRotationAttempt((previous) => previous + 1);
          }
          setPendingAction(false);
        }
      }
      pendingRef.current = false;
    }
  };

  const revokeAgent = async (item: IAgentTarget) => {
    await backgroundApiProxy.serviceHyperliquid.revokeExtraAgent({
      accountId,
      accountAddress,
      agentName: item.name,
      agentAddress: item.address,
    });
  };

  const handleRevoke = async (item: IAgentTarget) => {
    if (pendingRef.current || isDialogClosedRef.current) return;
    const key = agentKey(item.name, item.address);
    pendingRef.current = true;
    setRevokingKey(key);
    try {
      await revokeAgent(item);
      if (isMounted.current) {
        Toast.success({
          title: intl.formatMessage({
            id: ETranslations.perp_agent_revoked__msg,
          }),
        });
      }
    } catch {
      // The background method displays signing and revocation errors.
    } finally {
      if (isMounted.current) {
        await Promise.all([refreshExtraAgents(false), run()]);
        if (isMounted.current) {
          setRevokingKey(null);
        }
      }
      pendingRef.current = false;
    }
  };

  const handleRevokeAll = async (
    items: IAgentTarget[],
    targets = items,
    initialCount = 0,
  ) => {
    if (!targets.length || pendingRef.current || isDialogClosedRef.current)
      return;
    pendingRef.current = true;
    stopRevoking.current = false;
    let queue = targets;
    // On retry, excluded wallets are not necessarily confirmed removals.
    let confirmedCount = initialCount;
    let interruption: IRevocationBatch['interruption'];
    const closed = () => !isMounted.current || isDialogClosedRef.current;
    const canContinue = async () => {
      while (selectionGate.current) {
        if (!(await selectionGate.current.promise)) return false;
      }
      return !closed();
    };
    try {
      while (queue.length) {
        if (!(await canContinue()) || stopRevoking.current) break;
        setBatch({ items, queue, confirmedCount, phase: 'signing' });
        await revokeAgent(queue[0]);
        confirmedCount += 1;
        queue = queue.slice(1);
      }
      if (stopRevoking.current && queue.length) interruption = 'stopped';
    } catch (error) {
      interruption =
        errorToastUtils.isUserCancelStyleError(error) ||
        isWalletSignRejection(error)
          ? 'canceled'
          : 'failed';
    } finally {
      if (await canContinue()) {
        setBatch({ items, queue, confirmedCount, phase: 'checking' });
        await Promise.all([refreshExtraAgents(), run()]);
        if (!closed())
          setBatch({
            items,
            queue,
            confirmedCount,
            phase: 'done',
            interruption,
          });
      }
      pendingRef.current = false;
    }
  };

  const goBack = useCallback(() => {
    if (pendingRef.current || isDialogClosedRef.current) return false;
    setView('main');
    nextPressAt.current = Date.now() + 200;
    return true;
  }, [isDialogClosedRef]);

  const isReplacing = view === 'replace' && canReplaceAgent;
  const isListing = view === 'list';
  const showBack = !batch && (isReplacing || isListing || reviewingSwitch);
  const backDisabled = pending || Boolean(revokingKey);
  let title = getSigningTitle(intl);
  if (reviewingSwitch) {
    title = intl.formatMessage({
      id: ETranslations.perp_switch_main_signing__action,
    });
  } else if (isReplacing || isListing) {
    title = intl.formatMessage({
      id: isReplacing
        ? ETranslations.perp_replace_agent__title
        : ETranslations.perp_all_agents__title,
    });
  }
  const dialogHeader = useMemo(
    () => (
      <Dialog.Header>
        {showBack ? (
          <XStack alignItems="center" gap="$3">
            <NavBackButton
              accessibilityLabel={intl.formatMessage({
                id: ETranslations.global_back,
              })}
              hitSlop={4}
              hotKey
              disabled={backDisabled}
              onPress={goBack}
            />
            <Dialog.Title flexShrink={1}>{title}</Dialog.Title>
          </XStack>
        ) : (
          <Dialog.Title>{title}</Dialog.Title>
        )}
      </Dialog.Header>
    ),
    [backDisabled, goBack, intl, showBack, title],
  );

  const lockedMode = pending ? selected : undefined;
  const isExternal = accountUtils.isExternalAccount({ accountId });
  const segmentOptions = useMemo(
    () =>
      OPTIONS.map((option) => ({
        value: option.value,
        disabled: Boolean(lockedMode) && option.value !== lockedMode,
        testID: `perp-signing-mode-${option.value}`,
        label: intl.formatMessage({ id: option.labelId }),
      })),
    [intl, lockedMode],
  );

  const listError = extraAgentsResult?.error ? (
    <XStack gap="$3" alignItems="center">
      <SizableText size="$bodySm" color="$textSubdued" flex={1}>
        {intl.formatMessage({ id: ETranslations.perp_agents_load_failed__msg })}
      </SizableText>
      <Button
        testID="perp-signing-main-list-retry"
        variant="secondary"
        size="small"
        loading={extraAgentsLoading}
        disabled={extraAgentsLoading || pending}
        onPress={() => void refreshExtraAgents()}
      >
        {intl.formatMessage({ id: ETranslations.global_retry })}
      </Button>
    </XStack>
  ) : null;

  if (refreshing && !enablingAgent && (!batch || batch.phase === 'done')) {
    return (
      <>
        {dialogHeader}
        <Spinner size="small" />
      </>
    );
  }

  if (batch) {
    return (
      <RevocationBatchStep
        batch={batch}
        agents={
          extraAgentsResult?.error ? undefined : extraAgentsResult?.agents
        }
        waitingForAgents={waitingForAgents}
        onStop={() => {
          stopRevoking.current = true;
          setBatch((current) =>
            current?.phase === 'signing'
              ? { ...current, phase: 'stopping' }
              : current,
          );
        }}
        onContinue={(targets, confirmedCount) =>
          void handleRevokeAll(batch.items, targets, confirmedCount)
        }
        onRefresh={() => void refreshExtraAgents()}
        onDone={() => setBatch(undefined)}
      />
    );
  }

  const labelProps = { size: '$bodyMd', color: '$textSubdued' } as const;
  const valueProps = {
    size: '$bodyMdMedium',
    color: '$text',
    textAlign: 'right',
  } as const;
  // About 2.5 cards including the two gaps. The management cards have
  // a taller first row for the individual revoke button.
  const lineHeight = 20;
  const revokeButtonHeight = revokeButtonProps.minHeight;
  const cardHeight =
    32 + 20 + (isListing ? revokeButtonHeight : lineHeight) + 2 * lineHeight;
  const agentListProps = {
    testID: 'perp-signing-agent-list',
    maxHeight: cardHeight * 2.5 + 24,
    flexGrow: 0,
    flexShrink: 1,
    minHeight: 0,
    showsVerticalScrollIndicator: false,
  } as const;
  const renderAgentCards = () => (
    <YStack gap="$3" pb={isListing ? '$4' : undefined}>
      {agents.map((item) => {
        const itemKey = agentKey(item.name, item.address);
        const isCurrentActive = Boolean(
          activeMode === 'agent' &&
          accountStatus.details?.agentOk &&
          agent &&
          agent.agentAddress.toLowerCase() === item.address.toLowerCase() &&
          agent.agentName === item.name,
        );
        const isRevokingThis = revokingKey === itemKey;
        const revokeAction = isRevokingThis
          ? ETranslations.perp_revoking_agent__msg
          : ETranslations.global_revoke;
        const isRevokeDisabled = Boolean(revokingKey) || pending;
        return (
          <YStack key={itemKey} p="$4" gap="$2.5" borderRadius="$3" bg={cardBg}>
            <XStack justifyContent="space-between" alignItems="center" gap="$2">
              <XStack gap="$2" alignItems="center" flex={1} minWidth={0}>
                <SizableText
                  size={valueProps.size}
                  numberOfLines={1}
                  flexShrink={1}
                >
                  {item.name ||
                    intl.formatMessage({
                      id: ETranslations.perp_agent_wallet__title,
                    })}
                </SizableText>
                {isCurrentActive ? (
                  <YStack
                    px="$1.5"
                    py="$0.5"
                    borderRadius="$1.5"
                    bg="$bgSuccess"
                    flexShrink={0}
                  >
                    <SizableText size="$bodySmMedium" color="$textSuccess">
                      {intl.formatMessage({
                        id: ETranslations.global_current,
                      })}
                    </SizableText>
                  </YStack>
                ) : null}
              </XStack>
              {isListing ? (
                <Button
                  {...revokeButtonProps}
                  {...(isDarkTheme &&
                    (isRevokingThis || !isRevokeDisabled) && {
                      bg: '$neutral5',
                    })}
                  {...(isDarkTheme &&
                    !isRevokeDisabled && {
                      hoverStyle: { bg: '$neutral6' },
                      pressStyle: { bg: '$neutral7' },
                    })}
                  testID={`perp-signing-revoke-${item.name || 'default'}`}
                  disabled={isRevokeDisabled}
                  loading={isRevokingThis}
                  onPress={() => void handleRevoke(item)}
                >
                  <SizableText
                    size="$bodySmMedium"
                    color="$text"
                    textAlign="center"
                  >
                    {intl.formatMessage({ id: revokeAction })}
                  </SizableText>
                </Button>
              ) : null}
            </XStack>
            <XStack
              justifyContent="space-between"
              alignItems="flex-start"
              gap="$3"
            >
              <SizableText {...labelProps} flexShrink={0}>
                {intl.formatMessage({ id: ETranslations.global_address })}
              </SizableText>
              <SizableText {...valueProps} flex={1} minWidth={0}>
                {formatShortAddress(item.address)}
              </SizableText>
            </XStack>
            <XStack
              justifyContent="space-between"
              alignItems="flex-start"
              gap="$3"
            >
              <SizableText {...labelProps} flexShrink={0}>
                {intl.formatMessage({
                  id: ETranslations.tx_confirm_order_valid_until__title,
                })}
              </SizableText>
              <SizableText {...valueProps} flex={1} minWidth={0}>
                {item.validUntil !== null
                  ? intl.formatDate(item.validUntil, {
                      year: 'numeric',
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '--'}
              </SizableText>
            </XStack>
          </YStack>
        );
      })}
    </YStack>
  );

  if (isListing) {
    // Only show skeleton on initial load or retry after an error; keep the
    // existing list mounted during post-revoke refreshes to avoid sheet bounce.
    const listLoading =
      !extraAgentsResult || (extraAgentsResult.error && extraAgentsLoading);
    let listBody: ReactNode;
    if (listLoading) {
      listBody = (
        <YStack gap="$3">
          {[0, 1].map((index) => (
            <YStack key={index} p="$4" gap="$2.5" borderRadius="$3" bg={cardBg}>
              <XStack
                justifyContent="space-between"
                alignItems="center"
                gap="$2"
              >
                <Skeleton width={88} height={lineHeight} />
                <Skeleton
                  width={68}
                  height={revokeButtonHeight}
                  borderRadius="$full"
                />
              </XStack>
              <XStack
                justifyContent="space-between"
                alignItems="center"
                gap="$2"
              >
                <Skeleton width={40} height={lineHeight} />
                <Skeleton width={132} height={lineHeight} />
              </XStack>
              <XStack
                justifyContent="space-between"
                alignItems="center"
                gap="$2"
              >
                <Skeleton width={56} height={lineHeight} />
                <Skeleton width={120} height={lineHeight} />
              </XStack>
            </YStack>
          ))}
        </YStack>
      );
    } else if (extraAgentsResult.error) {
      listBody = (
        <YStack
          p="$5"
          gap="$3"
          borderRadius="$3"
          bg={cardBg}
          alignItems="center"
        >
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.perp_agents_load_failed__msg,
            })}
          </SizableText>
          <Button
            testID="perp-signing-list-retry"
            size="small"
            variant="secondary"
            onPress={() => {
              void refreshExtraAgents();
            }}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        </YStack>
      );
    } else if (agents.length === 0) {
      listBody = (
        <Empty
          px="$2"
          pt="$2"
          pb="$6"
          illustration="WalletOpen"
          illustrationProps={{ size: 112, mb: '$1' }}
          title={intl.formatMessage({
            id: ETranslations.perp_no_authorized_agents__msg,
          })}
          titleProps={{ size: '$headingMd', mb: 0 }}
        />
      );
    } else {
      listBody = renderAgentCards();
    }
    return (
      <>
        {dialogHeader}
        <SigningStep step="list">
          {agents.length > 0 ? (
            <SizableText mx="$5" mb="$4" size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.perp_manage_agents__desc,
              })}
            </SizableText>
          ) : null}
          <AgentWalletList
            {...agentListProps}
            footer={
              !listLoading && !extraAgentsResult.error && agents.length > 0 ? (
                <Button
                  testID="perp-signing-revoke-all"
                  size={dialogButtonSize}
                  variant="secondary"
                  disabled={
                    Boolean(revokingKey) || pending || extraAgentsLoading
                  }
                  onPress={() => {
                    void handleRevokeAll(agents);
                  }}
                >
                  {intl.formatMessage(
                    { id: ETranslations.perp_revoke_all_agents__action },
                    { count: agents.length },
                  )}
                </Button>
              ) : null
            }
          >
            {listBody}
          </AgentWalletList>
        </SigningStep>
      </>
    );
  }

  if (view === 'replace' && canReplaceAgent && agent) {
    const replaceDisabled = pending || isLoading || !preparedRotation;
    const nextAgentLabel = preparedRotation
      ? formatShortAddress(preparedRotation.nextAgentAddress)
      : intl.formatMessage({
          id: prepareRotationError
            ? ETranslations.perp_agent_generation_failed__msg
            : ETranslations.perp_agent_generating__msg,
        });
    return (
      <>
        {dialogHeader}
        <YStack gap="$5">
          <YStack gap="$4">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.perp_replace_agent__desc,
              })}
            </SizableText>
            <YStack bg={cardBg} borderRadius="$3" overflow="hidden">
              <XStack
                p="$4"
                gap="$3"
                justifyContent="space-between"
                alignItems="center"
              >
                <SizableText size="$bodyMd" color="$textSubdued" flex={1}>
                  {intl.formatMessage({
                    id: ETranslations.perp_current_agent__title,
                  })}
                </SizableText>
                <SizableText
                  size="$bodyMdMedium"
                  textAlign="right"
                  flexShrink={1}
                >
                  {formatShortAddress(agent.agentAddress)}
                </SizableText>
              </XStack>
              <YStack>
                <Divider
                  borderColor="$bg"
                  borderBottomWidth="$0.5"
                  maxHeight="$0.5"
                />
                <YStack
                  position="absolute"
                  top={0}
                  bottom={0}
                  left={0}
                  right={0}
                  alignItems="center"
                  justifyContent="center"
                  pointerEvents="none"
                >
                  <YStack p="$0.5" bg="$bg" borderRadius="$3" flexShrink={0}>
                    <YStack
                      width="$7"
                      height="$6"
                      bg={cardBg}
                      borderRadius="$2.5"
                      alignItems="center"
                      justifyContent="center"
                    >
                      <Icon
                        name="ArrowBottomOutline"
                        size="$3.5"
                        color="$iconSubdued"
                      />
                    </YStack>
                  </YStack>
                </YStack>
              </YStack>
              <XStack
                p="$4"
                gap="$3"
                justifyContent="space-between"
                alignItems="center"
              >
                <SizableText size="$bodyMd" color="$textSubdued" flex={1}>
                  {intl.formatMessage({
                    id: ETranslations.perp_new_agent__title,
                  })}
                </SizableText>
                <XStack gap="$2" alignItems="center" flexShrink={1}>
                  <SizableText size="$bodyMdMedium" textAlign="right">
                    {nextAgentLabel}
                  </SizableText>
                  {prepareRotationError ? (
                    <SizableText
                      size="$bodyMdMedium"
                      color="$textInfo"
                      cursor="pointer"
                      userSelect="none"
                      textDecorationLine="underline"
                      accessibilityRole="button"
                      onPress={() => {
                        setRotationPreview(null);
                        setRotationAttempt((previous) => previous + 1);
                      }}
                    >
                      {intl.formatMessage({ id: ETranslations.global_retry })}
                    </SizableText>
                  ) : null}
                </XStack>
              </XStack>
            </YStack>
          </YStack>
          <XStack gap="$3">
            <Button
              testID="perp-signing-create-cancel"
              size={dialogButtonSize}
              flex={1}
              flexBasis={0}
              minWidth={0}
              disabled={pending}
              onPress={() => setView('main')}
            >
              {intl.formatMessage({ id: ETranslations.global_cancel })}
            </Button>
            <Button
              testID="perp-signing-create-confirm"
              size={dialogButtonSize}
              flex={1}
              flexBasis={0}
              minWidth={0}
              variant="primary"
              color={buttonStyles.textColor}
              bg={buttonStyles.bg}
              hoverStyle={
                !replaceDisabled ? { bg: buttonStyles.hoverBg } : undefined
              }
              pressStyle={
                !replaceDisabled ? { bg: buttonStyles.pressBg } : undefined
              }
              disabledStyle={
                pending ? { opacity: 1, bg: buttonStyles.bg } : undefined
              }
              opacity={pending ? 1 : undefined}
              loading={pending}
              disabled={replaceDisabled}
              onPress={handleRotate}
            >
              {intl.formatMessage({
                id: ETranslations.global_confirm,
              })}
            </Button>
          </XStack>
        </YStack>
      </>
    );
  }

  let enableLabel = intl.formatMessage({
    id: ETranslations.perp_switch_and_enable__action,
  });
  if (enablingAgent) {
    enableLabel = intl.formatMessage({
      id: ETranslations.perp_enabling_agent_signing__msg,
    });
  } else if (needsDeposit) {
    enableLabel = intl.formatMessage({
      id:
        selected === activeMode
          ? ETranslations.perp_trade_deposit_to_trade__action
          : ETranslations.global_switch,
    });
  } else if (selected === 'agent' && locked) {
    enableLabel = intl.formatMessage({
      id: ETranslations.perp_unlock_to_view__action,
    });
  } else if (selected === 'agent' && result?.error) {
    enableLabel = intl.formatMessage({ id: ETranslations.global_retry });
  } else if (selected === activeMode) {
    const showEnabled =
      isEnabled ||
      (checkingAgent && !result && !expired && accountStatus.canTrade);
    enableLabel = intl.formatMessage({
      id: showEnabled
        ? ETranslations.global_enabled
        : ETranslations.perp_trade_button_enable_trading,
    });
  }
  let agentNotice: string | undefined;
  if (selected === 'agent' && (cardResult || preview)) {
    if (cardResult?.error) {
      agentNotice = intl.formatMessage({
        id: ETranslations.perp_agents_load_failed__msg,
      });
    } else if (expired) {
      agentNotice = intl.formatMessage({
        id: ETranslations.perp_agent_expired__msg,
      });
    } else if (
      !cardAgent &&
      displayCount !== undefined &&
      !extraAgentsResult?.error
    ) {
      agentNotice = intl.formatMessage({
        id: displayCount
          ? ETranslations.perp_no_local_agent__msg
          : ETranslations.perp_no_authorized_agents__msg,
      });
    }
  }
  const loadingFirstAgent = !locked && !needsDeposit && !cardResult && !preview;
  const loadingKnownAgent =
    loadingFirstAgent &&
    activeMode === 'agent' &&
    accountStatus.details?.agentOk &&
    displayCount !== 0;
  const addressNotice = !cardAgent ? agentNotice : undefined;
  const cardProps = {
    px: '$4',
    py: '$3',
    gap: '$2',
    borderRadius: '$3',
    bg: cardBg,
  } as const;
  const isAgent = selected === 'agent';
  let agentOptions = null;
  if (isAgent) {
    agentOptions = (
      <XStack
        testID="perp-signing-all-agents"
        px="$4"
        py="$3"
        borderRadius="$3"
        bg={cardBg}
        alignItems="center"
        justifyContent="space-between"
        gap="$2"
        cursor="pointer"
        userSelect="none"
        hoverStyle={{ bg: isDarkTheme ? '$bgStrongHover' : '$bgHover' }}
        pressStyle={{ bg: isDarkTheme ? '$bgStrongActive' : '$bgActive' }}
        accessibilityRole="button"
        accessibilityState={{ disabled: pending }}
        onPress={() => {
          if (!pendingRef.current) setView('list');
        }}
      >
        <SizableText {...labelProps} flexShrink={1}>
          {intl.formatMessage({
            id: ETranslations.perp_manage_agents__action,
          })}
        </SizableText>
        <XStack alignItems="center" gap="$1.5">
          {displayCount === undefined ? (
            <Skeleton width={16} height={16} />
          ) : null}
          {displayCount !== undefined && !extraAgentsResult?.error ? (
            <SizableText {...valueProps}>{displayCount}</SizableText>
          ) : null}
          <Icon name="ChevronRightOutline" size="$4" color="$iconSubdued" />
        </XStack>
      </XStack>
    );
  } else if (switchingToMain && !needsDeposit) {
    agentOptions = listError;
  }

  const handleEnable = async (choice?: 'keep' | 'revoke') => {
    if (
      (choice && !reviewingSwitch) ||
      pendingRef.current ||
      isDialogClosedRef.current ||
      enableDisabled ||
      Date.now() < nextPressAt.current
    )
      return;
    if (needsSwitchReview && !choice) {
      setView('switch');
      return;
    }
    const revokeAll = choice === 'revoke';
    const shouldRefreshAgent = !needsDeposit && selected === 'agent';
    if (shouldRefreshAgent && locked) {
      await handleUnlock();
      return;
    }
    const closed = () => !isMounted.current || isDialogClosedRef.current;
    pendingRef.current = true;
    const activatingAgent = shouldRefreshAgent && !result?.error;
    if (activatingAgent) {
      setSelection('agent');
      onAgentActivationChange(true);
    } else {
      setPendingAction(true);
    }
    if (revokeAll) {
      setBatch({
        items: agents,
        queue: agents,
        confirmedCount: 0,
        phase: 'switching',
      });
    }
    try {
      // A failed lookup only needs the refresh in finally.
      if (shouldRefreshAgent && result?.error) return;
      const options = {
        beforeDeposit: () => void close(),
        shouldIgnoreResult: () =>
          closed() || (activatingAgent && Boolean(selectionGate.current)),
      };
      const signing = { accountId, accountAddress, mode: selected };
      if (needsDeposit) {
        if (selected === activeMode) {
          await handleDeposit(accountStatus, options);
        } else {
          // A preference change must not authorize trading or start a deposit.
          await errorToastUtils.withErrorAutoToast(() =>
            backgroundApiProxy.serviceHyperliquid.checkPerpsAccountStatus({
              signing,
            }),
          );
        }
        return;
      }
      const { shouldContinue, status } = await enableTrading({
        signing,
        ...options,
      });
      if (
        closed() ||
        !shouldContinue ||
        status?.details?.signingMode !== selected
      )
        return;
      Toast.success({
        title: intl.formatMessage({
          id:
            selected === 'agent'
              ? ETranslations.perp_agent_signing_enabled__msg
              : ETranslations.perp_main_signing_enabled__msg,
        }),
      });
      if (choice) setView('main');
      if (revokeAll) {
        // Switch first so a stopped batch never leaves a revoked agent as the signer.
        pendingRef.current = false;
        await handleRevokeAll(agents);
      }
    } catch {
      // Keep the dialog open on failed changes and canceled prompts.
    } finally {
      // Approval can succeed before client setup or saving the signing mode fails.
      if (shouldRefreshAgent && !closed()) {
        await Promise.allSettled([refreshExtraAgents(), run()]);
      }
      pendingRef.current = false;
      if (!closed()) {
        if (revokeAll) {
          setBatch((current) =>
            current?.phase === 'switching' ? undefined : current,
          );
        }
        if (activatingAgent) {
          onAgentActivationChange(false);
        } else {
          setPendingAction(false);
        }
      }
    }
  };

  if (reviewingSwitch) {
    const count = agents.length;
    return (
      <>
        {dialogHeader}
        <SigningStep step="switch">
          <AgentWalletList
            {...agentListProps}
            footerSpacing="$5"
            footer={
              <>
                <SizableText size="$bodyMd" color="$textSubdued">
                  {intl.formatMessage(
                    { id: ETranslations.perp_switch_main_revoke__desc },
                    { count },
                  )}
                </SizableText>
                <XStack gap="$3">
                  <Button
                    testID="perp-signing-switch-keep"
                    size={dialogButtonSize}
                    $md={{ pl: '$2', pr: '$2' }}
                    flex={1}
                    flexBasis={0}
                    minWidth={0}
                    variant="secondary"
                    disabled={enableDisabled}
                    loading={pending}
                    onPress={() => handleEnable('keep')}
                  >
                    {intl.formatMessage({
                      id: ETranslations.perp_keep_agent_access__action,
                    })}
                  </Button>
                  <Button
                    testID="perp-signing-switch-revoke"
                    size={dialogButtonSize}
                    $md={{ pl: '$2', pr: '$2' }}
                    flex={1}
                    flexBasis={0}
                    minWidth={0}
                    variant="primary"
                    disabled={enableDisabled}
                    onPress={() => handleEnable('revoke')}
                  >
                    {intl.formatMessage({
                      id:
                        count === 1
                          ? ETranslations.perp_revoke_agent_access__action
                          : ETranslations.perp_revoke_all_access__action,
                    })}
                  </Button>
                </XStack>
              </>
            }
          >
            {renderAgentCards()}
          </AgentWalletList>
        </SigningStep>
      </>
    );
  }

  return (
    <>
      {dialogHeader}
      <SigningStep step="main">
        {isExternal ? (
          // TODO(i18n): add a translation key once the copy is confirmed.
          <SizableText size="$bodyMd" color="$textSubdued">
            External wallets can only trade through an agent wallet.
          </SizableText>
        ) : (
          <SegmentControl
            testID="perp-signing-mode-segment"
            alignSelf="flex-start"
            value={selected}
            onChange={(value) => {
              if (pendingRef.current || batch || value === selected) return;
              setSelection(value as IPerpsSigningMode);
              if (
                value === 'agent' &&
                hasVisitedAgent &&
                !isLoading &&
                !isRecentTabRead(result?.loadedAt)
              ) {
                void run();
              }
              if (
                value === 'main' &&
                activeMode !== 'main' &&
                !needsDeposit &&
                !extraAgentsLoading &&
                !isRecentTabRead(extraAgentsResult?.loadedAt)
              ) {
                void refreshExtraAgents();
              }
            }}
            options={segmentOptions}
            segmentControlItemStyleProps={{
              minWidth: md ? 80 : 88,
              py: 0,
              justifyContent: 'center',
              alignItems: 'center',
            }}
          />
        )}

        <Dialog.ScrollView
          flexGrow={0}
          flexShrink={1}
          minHeight={0}
          showsVerticalScrollIndicator
        >
          <HeightTransition skipInitialAnimation roundHeightToNearestPixel>
            {/* Reserve the three-row agent card and management link on both tabs. */}
            <YStack gap="$3" minHeight={156}>
              <YStack {...cardProps}>
                <XStack
                  alignItems="flex-start"
                  justifyContent="space-between"
                  gap="$3"
                >
                  <SizableText {...labelProps} flexShrink={0}>
                    {intl.formatMessage({
                      id: isAgent
                        ? ETranslations.perp_agent_wallet__title
                        : ETranslations.perp_main_wallet__title,
                    })}
                  </SizableText>
                  {isAgent ? (
                    <XStack
                      gap="$2"
                      alignItems="center"
                      justifyContent="flex-end"
                      flexWrap="wrap"
                      flex={1}
                      minWidth={0}
                    >
                      {loadingFirstAgent ? (
                        <Skeleton width={112} height={lineHeight} />
                      ) : (
                        <SizableText {...valueProps} flexShrink={1}>
                          {addressNotice ??
                            formatShortAddress(cardAgent?.agentAddress)}
                        </SizableText>
                      )}
                      {canReplaceAgent || (locked && !needsDeposit) ? (
                        <SizableText
                          testID="perp-signing-agent-action"
                          size={valueProps.size}
                          color={pending ? '$textDisabled' : '$textInfo'}
                          cursor={
                            !pending && !isLoading ? 'pointer' : 'not-allowed'
                          }
                          userSelect="none"
                          textDecorationLine="underline"
                          accessibilityRole="button"
                          accessibilityState={{
                            disabled: pending || Boolean(isLoading),
                          }}
                          onPress={async () => {
                            if (pending || isLoading) return;
                            if (agent) {
                              setView('replace');
                            } else {
                              await handleUnlock();
                            }
                          }}
                        >
                          {intl.formatMessage({
                            id: agent
                              ? ETranslations.perp_replace_agent__action
                              : ETranslations.perp_unlock_to_view__action,
                          })}
                        </SizableText>
                      ) : null}
                    </XStack>
                  ) : (
                    <SizableText {...valueProps} flex={1} minWidth={0}>
                      {formatShortAddress(accountAddress)}
                    </SizableText>
                  )}
                </XStack>
                {isAgent && (cardAgent || loadingKnownAgent) ? (
                  <XStack
                    alignItems="flex-start"
                    justifyContent="space-between"
                    gap="$3"
                  >
                    <SizableText {...labelProps} flexShrink={0}>
                      {intl.formatMessage({
                        id: ETranslations.tx_confirm_order_valid_until__title,
                      })}
                    </SizableText>
                    {loadingFirstAgent ? (
                      <Skeleton width={120} height={lineHeight} />
                    ) : (
                      <SizableText {...valueProps} flex={1} minWidth={0}>
                        {validUntil !== null
                          ? intl.formatDate(validUntil, {
                              year: 'numeric',
                              month: '2-digit',
                              day: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : '--'}
                      </SizableText>
                    )}
                  </XStack>
                ) : null}
                {isAgent && cardAgent && expired ? (
                  <SizableText size={labelProps.size} color="$textCritical">
                    {agentNotice}
                  </SizableText>
                ) : null}
                <XStack
                  alignItems="flex-start"
                  justifyContent="space-between"
                  gap="$3"
                >
                  <SizableText {...labelProps} flexShrink={0}>
                    {intl.formatMessage({
                      id: ETranslations.perp_signing_method__title,
                    })}
                  </SizableText>
                  <SizableText {...valueProps} flex={1} minWidth={0}>
                    {intl.formatMessage({
                      id: isAgent
                        ? ETranslations.perp_agent_signing__desc
                        : ETranslations.perp_main_signing__desc,
                    })}
                  </SizableText>
                </XStack>
              </YStack>
              {agentOptions}
              {needsDeposit ? (
                <SizableText size="$bodySm" color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.perp_trade_first_deposit_ready__desc,
                  })}
                </SizableText>
              ) : null}
            </YStack>
          </HeightTransition>
        </Dialog.ScrollView>

        <Button
          testID="perp-signing-enable"
          size={dialogButtonSize}
          variant="primary"
          color={buttonStyles.textColor}
          bg={buttonStyles.bg}
          hoverStyle={
            !enableDisabled ? { bg: buttonStyles.hoverBg } : undefined
          }
          pressStyle={
            !enableDisabled ? { bg: buttonStyles.pressBg } : undefined
          }
          disabled={enableDisabled}
          disabledStyle={
            pending || checkingSwitch
              ? { opacity: 1, bg: buttonStyles.bg }
              : undefined
          }
          opacity={pending || checkingSwitch ? 1 : undefined}
          loading={pending || (checkingSwitch && showChecking)}
          onPress={() => handleEnable()}
        >
          {enableLabel}
        </Button>
      </SigningStep>
    </>
  );
}

export function showPerpSigningManagementDialog(intl: IntlShape) {
  const isDialogClosedRef: ISigningDialogRef = { current: false };
  return Dialog.show({
    onCloseStart: () => {
      isDialogClosedRef.current = true;
    },
    title: getSigningTitle(intl),
    showFooter: false,
    sheetDragArea: 'header',
    renderContent: (
      <PerpsAccountSelectorProviderMirror>
        <PerpsProviderMirror>
          <PerpSigningManagementContent isDialogClosedRef={isDialogClosedRef} />
        </PerpsProviderMirror>
      </PerpsAccountSelectorProviderMirror>
    ),
  });
}
