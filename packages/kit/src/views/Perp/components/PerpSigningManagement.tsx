import {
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
import Animated, {
  FadeIn,
  LayoutAnimationConfig,
} from 'react-native-reanimated';

import {
  Button,
  Dialog,
  Divider,
  HeightTransition,
  type IDeferredPromise,
  Icon,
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
} from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorCreateAddressButton } from '@onekeyhq/kit/src/components/AccountSelector/AccountSelectorCreateAddressButton';
import { useAccountSelectorTrigger } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorTrigger';
import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import { useIsMounted } from '@onekeyhq/kit/src/hooks/useIsMounted';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { MOTION_MICRO_MS } from '@onekeyhq/kit/src/utils/motionTokens';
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

type ISigningView = 'main' | 'replace' | 'list';
type ISigningDialogRef = { current: boolean };
type IAgentTarget = { name: string; address: IHex };
type IRevocationBatch = {
  items: IAgentTarget[];
  completed: number;
  phase: 'switching' | 'signing' | 'stopping' | 'checking' | 'done';
  interruption?: 'canceled' | 'stopped' | 'failed';
};

const AGENT_ROWS_FADE_MS = 160;
const AGENT_HINT_ENTERING =
  FadeIn.delay(AGENT_ROWS_FADE_MS).duration(MOTION_MICRO_MS);

function SigningStep({
  step,
  children,
  fixedHeight = false,
}: {
  step: 'main' | 'progress' | 'result';
  children: ReactNode;
  fixedHeight?: boolean;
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
  const availableHeight = Math.max(176, height - 198);
  // Expand into the space vacated by the actions without resizing the sheet every frame.
  const mainHeight =
    step === 'main' ? Math.min(280, availableHeight) : undefined;
  return (
    <YStack
      ref={container}
      tabIndex={-1}
      minHeight={mainHeight}
      maxHeight={fixedHeight ? mainHeight : availableHeight}
      overflow="hidden"
      gap="$4"
    >
      {children}
    </YStack>
  );
}

const getSigningTitle = (intl: IntlShape) =>
  intl.locale === 'zh-CN'
    ? '交易签名'
    : intl.formatMessage({ id: ETranslations.perp_trade_signing__title });

const agentKey = (name: string, address: string) =>
  `${name}:${address.toLowerCase()}`;

const formatShortAddress = (address?: string) =>
  address ? `${address.slice(0, 8)}…${address.slice(-6)}` : '--';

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

function AgentRows({
  items,
  completed,
  checking,
}: {
  items: IAgentTarget[];
  completed?: number;
  checking?: boolean;
}) {
  const intl = useIntl();
  return (
    <YStack gap={completed === undefined ? '$0.5' : '$2'}>
      {items.map((item, index) => (
        <XStack
          key={`${item.name}:${item.address}`}
          gap="$2"
          alignItems="center"
        >
          {completed !== undefined &&
            (index === completed && !checking ? (
              <XStack
                width="$5"
                height="$5"
                justifyContent="center"
                alignItems="center"
              >
                <Spinner size="small" />
              </XStack>
            ) : (
              <Icon
                name={
                  index < completed
                    ? 'CheckRadioSolid'
                    : 'ClockTimeHistoryOutline'
                }
                color={index < completed ? '$iconSuccess' : '$iconSubdued'}
                size="$5"
              />
            ))}
          <SizableText flex={1} numberOfLines={1} size="$bodySmMedium">
            {item.name ||
              intl.formatMessage({
                id: ETranslations.perp_agent_wallet__title,
              })}
          </SizableText>
          <SizableText size="$bodySm" color="$textSubdued">
            {formatShortAddress(item.address)}
          </SizableText>
        </XStack>
      ))}
    </YStack>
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
  const resolvedKey = useRef<string | undefined>(undefined);
  const refreshing = selectAccountLoading && resolvedKey.current === accountKey;
  useLayoutEffect(() => {
    if (!refreshing) {
      resolvedKey.current =
        !resolving && selectionResolved ? accountKey : undefined;
    }
  }, [accountKey, refreshing, resolving, selectionResolved]);
  const header = <Dialog.Header title={getSigningTitle(intl)} />;

  if (resolving && !refreshing) {
    return (
      <>
        {header}
        <Spinner size="small" />
      </>
    );
  }

  if (
    (selectionResolved || refreshing) &&
    accountId &&
    accountAddress &&
    !accountStatus.accountNotSupport
  ) {
    // Native can deliver the account before its status. A failed check also
    // leaves activation unknown and must not default to agent signing.
    if (
      !accountStatus.details?.signingMode ||
      accountStatus.details.activatedOk === undefined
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
  accountStatus,
  statusPending,
  isDialogClosedRef,
}: {
  accountId: string;
  accountAddress: IHex;
  refreshing: boolean;
  accountStatus: IPerpsActiveAccountStatusAtom;
  statusPending: boolean;
  isDialogClosedRef: ISigningDialogRef;
}) {
  const intl = useIntl();
  const { md } = useMedia();
  const { close } = useDialogInstance();
  const { height: windowHeight } = useWindowDimensions();
  const dialogButtonSize = usePerpDialogButtonSize();
  const cardLabelSize = md ? '$bodySm' : '$bodyMd';
  const cardValueSize = md ? '$bodySmMedium' : '$bodyMdMedium';
  const listScrollMaxHeight = Math.min(420, Math.round(windowHeight * 0.52));
  const [passwordStatus] = useHyperLiquidAgentPasswordStatusAtom();
  const locked = passwordStatus.requiresPasswordSetupOrVerify;
  const isMounted = useIsMounted();
  const activeMode = accountStatus.details?.signingMode ?? 'agent';
  const [selection, setSelection] = useState<IPerpsSigningMode>();
  const selected = selection ?? activeMode;
  const needsDeposit = accountStatus.details?.activatedOk === false;
  const [agentsExpanded, setAgentsExpanded] = useState(false);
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
  const [pending, setPending] = useState(false);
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
        return { activeMode, agent, error: false };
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
  const validUntil = agent?.validUntil ?? null;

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
        return { agents, error: false };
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

  const expired = validUntil !== null && validUntil <= Date.now();
  const isEnabled =
    selected === activeMode &&
    accountStatus.canTrade === true &&
    (selected === 'main' || (Boolean(agent) && !expired));
  const agents = extraAgentsResult?.agents ?? [];
  const switchingToMain = selected === 'main' && activeMode !== 'main';
  const waitingForAgents = !extraAgentsResult || Boolean(extraAgentsLoading);
  const checkingMainSwitch =
    switchingToMain && !needsDeposit && waitingForAgents;
  const showListLoading = useDebounce(checkingMainSwitch, 300);
  const showAgentChoices =
    switchingToMain &&
    !needsDeposit &&
    !extraAgentsResult?.error &&
    agents.length > 0;
  const inlineBatch = view === 'main' ? batch : undefined;
  const showAgentPanel = showAgentChoices || Boolean(inlineBatch);
  const revocationVerified =
    !refreshing &&
    batch?.phase === 'done' &&
    !waitingForAgents &&
    !extraAgentsResult?.error;
  const closeAfterRevoke = Boolean(
    inlineBatch && revocationVerified && agents.length === 0,
  );
  useEffect(() => {
    if (closeAfterRevoke && !isDialogClosedRef.current) void close();
  }, [close, closeAfterRevoke, isDialogClosedRef]);
  const isZhCN = intl.locale === 'zh-CN';
  const showMainDiscount =
    selected === 'main' && isEnabled && view === 'main' && !batch;
  const { result: canClaimDiscount, run: refreshDiscount } =
    usePromiseResult(async () => {
      if (!showMainDiscount) return false;
      const eligibility = await backgroundApiProxy.serviceHyperliquidReferral
        .checkBannerReferralEligibility({ accountId })
        .catch(() => undefined);
      return (
        eligibility?.shouldShow &&
        eligibility.resolvedAddress === accountAddress?.toLowerCase()
      );
    }, [accountId, accountAddress, showMainDiscount]);
  const claimDiscount = async () => {
    if (!showMainDiscount || pendingRef.current || isDialogClosedRef.current)
      return;
    pendingRef.current = true;
    setPending(true);
    try {
      const claimed = await errorToastUtils.withErrorAutoToast(() =>
        backgroundApiProxy.serviceHyperliquid.claimMainWalletReferral({
          accountId,
          accountAddress,
        }),
      );
      if (claimed && isMounted.current && !isDialogClosedRef.current) {
        Toast.success({
          title: intl.formatMessage({
            id: ETranslations.perps__fee_discount_activated__msg,
          }),
        });
      }
    } catch {
      // The shared error handler suppresses user cancellations.
    } finally {
      if (isMounted.current) {
        setPending(false);
        void refreshDiscount();
      }
      pendingRef.current = false;
    }
  };
  const enableDisabled =
    statusPending ||
    pending ||
    (selected === 'agent' &&
      !needsDeposit &&
      !locked &&
      (isLoading || !result)) ||
    checkingMainSwitch ||
    isEnabled;
  const buttonStyles = getTradingButtonStyleValues('long');

  const handleUnlock = async () => {
    if (pendingRef.current || isDialogClosedRef.current) return;
    pendingRef.current = true;
    setPending(true);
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
      if (isMounted.current) setPending(false);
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
    setPending(true);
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
          setPending(false);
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

  const handleRevokeAll = async (items: IAgentTarget[]) => {
    if (!items.length || pendingRef.current || isDialogClosedRef.current)
      return;
    pendingRef.current = true;
    stopRevoking.current = false;
    let completed = 0;
    let interruption: IRevocationBatch['interruption'];
    const closed = () => !isMounted.current || isDialogClosedRef.current;
    const canContinue = async () => {
      while (selectionGate.current) {
        if (!(await selectionGate.current.promise)) return false;
      }
      return !closed();
    };
    try {
      for (const item of items) {
        if (!(await canContinue()) || stopRevoking.current) break;
        setBatch({ items, completed, phase: 'signing' });
        await revokeAgent(item);
        completed += 1;
      }
      if (stopRevoking.current && completed < items.length)
        interruption = 'stopped';
    } catch (error) {
      interruption = errorToastUtils.isUserCancelStyleError(error)
        ? 'canceled'
        : 'failed';
    } finally {
      if (await canContinue()) {
        setBatch({ items, completed, phase: 'checking' });
        await Promise.all([refreshExtraAgents(), run()]);
        if (!closed())
          setBatch({ items, completed, phase: 'done', interruption });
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
  const showBack = !batch && (isReplacing || isListing);
  const title =
    isReplacing || isListing
      ? intl.formatMessage({
          id: isReplacing
            ? ETranslations.perp_replace_agent__title
            : ETranslations.perp_all_agents__title,
        })
      : getSigningTitle(intl);
  const dialogHeader = useMemo(
    () => (
      <Dialog.Header>
        {showBack ? (
          <XStack
            testID="perp-signing-subview-back"
            hitSlop={8}
            alignSelf="flex-start"
            alignItems="center"
            gap="$2"
            cursor="pointer"
            userSelect="none"
            hoverStyle={{ opacity: 0.8 }}
            pressStyle={{ opacity: 0.6 }}
            accessibilityRole="button"
            accessibilityLabel={intl.formatMessage({
              id: ETranslations.global_back,
            })}
            accessibilityState={{ disabled: pending }}
            onPress={goBack}
          >
            <Icon name="ChevronLeftSmallOutline" size="$5" color="$icon" />
            <Dialog.Title>{title}</Dialog.Title>
          </XStack>
        ) : (
          <Dialog.Title>{title}</Dialog.Title>
        )}
      </Dialog.Header>
    ),
    [goBack, intl, pending, showBack, title],
  );

  const lockedMode = inlineBatch || pending ? selected : undefined;
  const segmentOptions = useMemo(
    () =>
      OPTIONS.map((option) => {
        const text = intl.formatMessage({ id: option.labelId });
        return {
          value: option.value,
          disabled: Boolean(lockedMode) && option.value !== lockedMode,
          testID: `perp-signing-mode-${option.value}`,
          label: md
            ? ({ color }: { color: string }) => (
                <SizableText
                  size="$bodySmMedium"
                  textAlign="center"
                  numberOfLines={1}
                  color={color}
                >
                  {text}
                </SizableText>
              )
            : text,
        };
      }),
    [intl, lockedMode, md],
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

  if (refreshing && (!batch || batch.phase === 'done')) {
    return (
      <>
        {dialogHeader}
        <Spinner size="small" />
      </>
    );
  }

  let batchBody: ReactNode;
  let batchActions: ReactNode;
  let batchProgress: string | undefined;
  if (batch) {
    const { items, completed, phase } = batch;
    const finished = phase === 'done';
    // A response may be lost even though the agent was removed. Reconcile
    // every original target, but never retry an acknowledged or replaced one.
    const remaining = revocationVerified
      ? items.filter((item) =>
          agents.some(
            (row) =>
              row.name === item.name &&
              row.address.toLowerCase() === item.address.toLowerCase(),
          ),
        )
      : [];
    const retryable = items
      .slice(completed)
      .filter((item) => remaining.includes(item));
    const verifiedCount = items.length - remaining.length;
    if (phase === 'switching') {
      batchProgress = isZhCN ? '切换中…' : 'Switching…';
    } else if (phase === 'checking' || (finished && waitingForAgents)) {
      batchProgress = intl.formatMessage({ id: ETranslations.global_checking });
    } else if (finished && !revocationVerified) {
      batchProgress = isZhCN ? '核验失败' : 'Unable to verify';
    } else if (revocationVerified) {
      const count = `${verifiedCount}/${items.length}`;
      if (remaining.length && batch.interruption === 'canceled') {
        batchProgress = isZhCN
          ? `已取消 · 已撤销 ${count}`
          : `Canceled · ${count}`;
      } else if (remaining.length && batch.interruption === 'stopped') {
        batchProgress = isZhCN
          ? `已停止 · 已撤销 ${count}`
          : `Stopped · ${count}`;
      } else if (remaining.length && batch.interruption === 'failed') {
        batchProgress = isZhCN
          ? `未完成 · 已撤销 ${count}`
          : `Incomplete · ${count}`;
      } else if (inlineBatch) {
        batchProgress = isZhCN ? `已撤销 ${count}` : `Revoked ${count}`;
      } else {
        batchProgress = intl.formatMessage(
          { id: ETranslations.perp_agents_revoked_count__msg },
          { count: verifiedCount, total: items.length },
        );
      }
    } else {
      batchProgress = intl.formatMessage(
        { id: ETranslations.perp_revoke_agents_progress__msg },
        { current: completed + 1, total: items.length },
      );
    }
    batchBody = (
      <AgentRows
        items={items}
        completed={completed}
        checking={finished || phase === 'checking' || phase === 'switching'}
      />
    );
    if (finished && !closeAfterRevoke) {
      batchBody = listError || <Spinner size="small" />;
      if (revocationVerified) {
        let remainingLabel = intl.formatMessage({
          id: ETranslations.perp_authorized_agents__desc,
        });
        if (inlineBatch) {
          remainingLabel = isZhCN
            ? `已切换到主钱包，仍有 ${agents.length} 个代理钱包可交易`
            : `Switched to the main wallet. ${agents.length} agent wallets still have access.`;
          if (!isZhCN && agents.length === 1) {
            remainingLabel =
              'Switched to the main wallet. One agent wallet still has access.';
          }
        }
        batchBody = agents.length ? (
          <YStack gap="$3">
            <SizableText size="$bodySm" color="$textSubdued">
              {remainingLabel}
            </SizableText>
            <AgentRows items={agents} />
          </YStack>
        ) : (
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.perp_no_authorized_agents__msg,
            })}
          </SizableText>
        );
      }
    }
    if (finished && !closeAfterRevoke && !waitingForAgents) {
      batchActions = (
        <>
          {retryable.length ? (
            <Button
              testID="perp-signing-continue-revoke"
              size={dialogButtonSize}
              variant="secondary"
              onPress={() => void handleRevokeAll(retryable)}
            >
              {isZhCN
                ? `继续撤销（${retryable.length}）`
                : `Continue revoking (${retryable.length})`}
            </Button>
          ) : null}
          <Button
            testID="perp-signing-revoke-done"
            size={dialogButtonSize}
            variant="primary"
            onPress={() => {
              if (inlineBatch) void close();
              else setBatch(undefined);
            }}
          >
            {intl.formatMessage({ id: ETranslations.global_done })}
          </Button>
        </>
      );
    } else if (isListing && !finished) {
      const canStop = phase === 'signing' && completed + 1 < items.length;
      let stopLabel = isZhCN ? '停止后续撤销' : 'Stop after this wallet';
      if (phase === 'stopping') {
        stopLabel = isZhCN ? '正在停止…' : 'Stopping…';
      } else if (!canStop) {
        stopLabel = intl.formatMessage({ id: ETranslations.global_confirming });
      }
      batchActions = (
        <Button
          testID="perp-signing-stop-revoke"
          size={dialogButtonSize}
          variant="secondary"
          disabled={!canStop}
          loading={phase === 'checking'}
          onPress={() => {
            stopRevoking.current = true;
            setBatch((current) =>
              current?.phase === 'signing'
                ? { ...current, phase: 'stopping' }
                : current,
            );
          }}
        >
          {stopLabel}
        </Button>
      );
    }
    if (isListing) {
      return (
        <>
          {dialogHeader}
          <SigningStep step={finished ? 'result' : 'progress'}>
            <Dialog.ScrollView flexGrow={0} flexShrink={1} minHeight={0}>
              <YStack gap="$4">
                {activeMode === 'main' && accountStatus.canTrade ? (
                  <XStack gap="$2" alignItems="center">
                    <Icon
                      name="CheckRadioSolid"
                      size="$5"
                      color="$iconSuccess"
                    />
                    <SizableText size="$bodyMdMedium">
                      {intl.formatMessage({
                        id: ETranslations.perp_main_wallet__title,
                      })}
                      {' · '}
                      {intl.formatMessage({ id: ETranslations.global_enabled })}
                    </SizableText>
                  </XStack>
                ) : null}
                <SizableText
                  size="$bodyMdMedium"
                  accessibilityLiveRegion="polite"
                >
                  {batchProgress}
                </SizableText>
                {batchBody}
              </YStack>
            </Dialog.ScrollView>
            {batchActions}
          </SigningStep>
        </>
      );
    }
  }

  if (isListing) {
    // Only show skeleton on initial load or retry after an error; keep the
    // existing list mounted during post-revoke refreshes to avoid sheet bounce.
    const listLoading =
      !extraAgentsResult || (extraAgentsResult.error && extraAgentsLoading);
    let listBody = (
      <Dialog.ScrollView
        maxHeight={listScrollMaxHeight}
        showsVerticalScrollIndicator={false}
      >
        <YStack gap="$3">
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
            let revokeTextColor:
              | '$textCritical'
              | '$textSubdued'
              | '$textDisabled' = '$textCritical';
            if (isRevokingThis) {
              revokeTextColor = '$textSubdued';
            } else if (isRevokeDisabled) {
              revokeTextColor = '$textDisabled';
            }
            return (
              <YStack
                key={itemKey}
                p="$4"
                gap="$2.5"
                borderRadius="$3"
                bg="$bgSubdued"
              >
                <XStack
                  justifyContent="space-between"
                  alignItems="center"
                  gap="$2"
                >
                  <XStack gap="$2" alignItems="center" flex={1} minWidth={0}>
                    <SizableText size={cardValueSize} numberOfLines={1}>
                      {formatShortAddress(item.address)}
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
                  <SizableText
                    testID={`perp-signing-revoke-${item.name || 'default'}`}
                    size={cardValueSize}
                    color={revokeTextColor}
                    cursor={isRevokeDisabled ? 'not-allowed' : 'pointer'}
                    userSelect="none"
                    hoverStyle={
                      !isRevokeDisabled ? { opacity: 0.75 } : undefined
                    }
                    pressStyle={
                      !isRevokeDisabled ? { opacity: 0.55 } : undefined
                    }
                    accessibilityRole="button"
                    accessibilityState={{
                      disabled: isRevokeDisabled,
                    }}
                    onPress={() => {
                      if (isRevokeDisabled) return;
                      void handleRevoke(item);
                    }}
                  >
                    {intl.formatMessage({
                      id: revokeAction,
                    })}
                  </SizableText>
                </XStack>
                {item.name ? (
                  <XStack
                    justifyContent="space-between"
                    alignItems="flex-start"
                    gap="$3"
                  >
                    <SizableText
                      size={cardLabelSize}
                      color="$textSubdued"
                      flexShrink={0}
                    >
                      {intl.formatMessage({ id: ETranslations.global_name })}
                    </SizableText>
                    <SizableText
                      size={cardValueSize}
                      flex={1}
                      minWidth={0}
                      textAlign="right"
                    >
                      {item.name}
                    </SizableText>
                  </XStack>
                ) : null}
                <XStack
                  justifyContent="space-between"
                  alignItems="flex-start"
                  gap="$3"
                >
                  <SizableText
                    size={cardLabelSize}
                    color="$textSubdued"
                    flexShrink={0}
                  >
                    {intl.formatMessage({
                      id: ETranslations.tx_confirm_order_valid_until__title,
                    })}
                  </SizableText>
                  <SizableText
                    size={cardValueSize}
                    flex={1}
                    minWidth={0}
                    textAlign="right"
                  >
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
      </Dialog.ScrollView>
    );
    if (listLoading) {
      listBody = (
        <YStack gap="$3">
          {[0, 1].map((index) => (
            <YStack
              key={index}
              p="$4"
              gap="$2.5"
              borderRadius="$3"
              bg="$bgSubdued"
            >
              <XStack
                justifyContent="space-between"
                alignItems="center"
                gap="$2"
              >
                <Skeleton width={132} height={18} />
                <Skeleton width={36} height={18} />
              </XStack>
              <XStack
                justifyContent="space-between"
                alignItems="center"
                gap="$2"
              >
                <Skeleton width={40} height={16} />
                <Skeleton width={88} height={16} />
              </XStack>
              <XStack
                justifyContent="space-between"
                alignItems="center"
                gap="$2"
              >
                <Skeleton width={56} height={16} />
                <Skeleton width={120} height={16} />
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
          bg="$bgSubdued"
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
        <YStack p="$5" borderRadius="$3" bg="$bgSubdued" alignItems="center">
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.perp_no_authorized_agents__msg,
            })}
          </SizableText>
        </YStack>
      );
    }
    return (
      <>
        {dialogHeader}
        <YStack gap="$4">
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.perp_authorized_agents__desc,
            })}
          </SizableText>
          {activeMode === 'main' && accountStatus.canTrade ? (
            <SizableText size="$bodyMdMedium" color="$textSuccess">
              {intl.formatMessage({
                id: ETranslations.perp_main_wallet__title,
              })}
              {' · '}
              {intl.formatMessage({ id: ETranslations.global_enabled })}
            </SizableText>
          ) : null}
          {listBody}
          {!listLoading && !extraAgentsResult.error && agents.length > 0 ? (
            <Button
              testID="perp-signing-revoke-all"
              size={dialogButtonSize}
              variant="secondary"
              disabled={Boolean(revokingKey) || pending || extraAgentsLoading}
              onPress={() => {
                void handleRevokeAll(agents);
              }}
            >
              {intl.formatMessage(
                { id: ETranslations.perp_revoke_all_agents__action },
                { count: agents.length },
              )}
            </Button>
          ) : null}
        </YStack>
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
            <YStack bg="$bgSubdued" borderRadius="$3" overflow="hidden">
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
                      bg="$bgSubdued"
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

  let enableLabelId: ETranslations = ETranslations.global_switch;
  if (
    selected === activeMode ||
    (selected === 'agent' && (!agent || expired))
  ) {
    enableLabelId = isEnabled
      ? ETranslations.global_enabled
      : ETranslations.perp_trade_button_enable_trading;
  }
  if (needsDeposit) {
    enableLabelId =
      selected === activeMode
        ? ETranslations.perp_trade_deposit_to_trade__action
        : ETranslations.global_switch;
  } else if (selected === 'agent') {
    if (!result) enableLabelId = ETranslations.tray_loading_title;
    if (result?.error) enableLabelId = ETranslations.global_retry;
    if (locked) enableLabelId = ETranslations.perp_unlock_to_view__action;
  }
  if (statusPending && !pending)
    enableLabelId = ETranslations.tray_loading_title;
  let agentNotice: string | undefined;
  if (selected === 'agent' && result) {
    if (result.error) {
      agentNotice = intl.formatMessage({
        id: ETranslations.perp_agents_load_failed__msg,
      });
    } else if (expired) {
      agentNotice = intl.formatMessage({
        id: ETranslations.perp_agent_expired__msg,
      });
    } else if (!agent && extraAgentsResult && !extraAgentsResult.error) {
      agentNotice = agents.length
        ? 'No agent wallet is ready to sign on this device.'
        : intl.formatMessage({
            id: ETranslations.perp_no_authorized_agents__msg,
          });
    }
  }
  const loadingFirstAgent = !locked && !needsDeposit && !result;
  const addressNotice = !agent ? agentNotice : undefined;
  const showDiscountAction = showMainDiscount && canClaimDiscount;
  // Keep the management entry aligned when both tabs use the same card layout.
  const agentCardHeight = md ? 108 : 120;
  const cardMinHeight =
    showDiscountAction || needsDeposit ? undefined : agentCardHeight;
  const mainCardPadding = showDiscountAction ? '$3' : '$4';
  let agentOptions = null;
  if (showAgentPanel) {
    const expanded = agentsExpanded || Boolean(inlineBatch);
    let hint = isZhCN
      ? '未撤销的代理钱包仍可交易'
      : 'Authorized agent wallets can still trade after switching.';
    if (accountUtils.isHwAccount({ accountId })) {
      hint = isZhCN
        ? `仅切换会保留授权，撤销需在设备上确认 ${agents.length} 次`
        : `Switch keeps access. Revoking requires ${agents.length} device confirmation${agents.length === 1 ? '' : 's'}.`;
    }
    agentOptions = (
      <YStack>
        <YStack bg="$bgSubdued" borderRadius="$3" px="$4">
          <XStack
            testID="perp-signing-main-agents"
            alignItems="center"
            gap="$1.5"
            py="$2.5"
            cursor={inlineBatch ? 'default' : 'pointer'}
            userSelect="none"
            accessibilityRole={inlineBatch ? undefined : 'button'}
            accessibilityState={
              inlineBatch ? undefined : { expanded, disabled: pending }
            }
            onPress={
              inlineBatch
                ? undefined
                : () => {
                    if (!pendingRef.current) setAgentsExpanded((open) => !open);
                  }
            }
          >
            <SizableText size={cardLabelSize} flex={1}>
              {intl.formatMessage({ id: ETranslations.perp_all_agents__title })}
            </SizableText>
            {inlineBatch ? (
              <SizableText
                testID="perp-signing-progress"
                size={cardValueSize}
                accessibilityLiveRegion="polite"
              >
                {batchProgress}
              </SizableText>
            ) : (
              <>
                <SizableText size={cardValueSize} color="$textSubdued">
                  {agents.length}
                </SizableText>
                <XStack
                  transition="quick"
                  rotate={expanded ? '180deg' : '0deg'}
                >
                  <Icon
                    name="ChevronDownSmallOutline"
                    size="$4"
                    color="$iconSubdued"
                  />
                </XStack>
              </>
            )}
          </XStack>
          <HeightTransition
            hide={!expanded}
            duration={AGENT_ROWS_FADE_MS + MOTION_MICRO_MS}
            opacityDuration={AGENT_ROWS_FADE_MS}
            roundHeightToNearestPixel
          >
            <YStack
              pb={inlineBatch ? '$3' : '$2'}
              aria-hidden={!expanded}
              accessibilityElementsHidden={!expanded}
              importantForAccessibility={
                expanded ? 'auto' : 'no-hide-descendants'
              }
            >
              {batchBody ?? <AgentRows items={agents} />}
            </YStack>
          </HeightTransition>
        </YStack>
        <LayoutAnimationConfig skipEntering>
          {expanded ? null : (
            <Animated.View entering={AGENT_HINT_ENTERING}>
              <SizableText pt="$2" size="$bodySm" color="$textSubdued">
                {hint}
              </SizableText>
            </Animated.View>
          )}
        </LayoutAnimationConfig>
      </YStack>
    );
  } else if (selected === 'agent' || (!needsDeposit && agents.length > 0)) {
    agentOptions = (
      <XStack
        testID={
          selected === 'agent'
            ? 'perp-signing-all-agents'
            : 'perp-signing-main-agents'
        }
        px="$4"
        py="$3"
        borderRadius="$3"
        bg="$bgSubdued"
        alignItems="center"
        justifyContent="space-between"
        gap="$2"
        cursor="pointer"
        userSelect="none"
        hoverStyle={{ bg: '$bgHover' }}
        pressStyle={{ bg: '$bgActive' }}
        accessibilityRole="button"
        accessibilityState={{ disabled: pending }}
        onPress={() => {
          if (!pendingRef.current) setView('list');
        }}
      >
        <SizableText size={cardLabelSize} color="$text" flexShrink={1}>
          {intl.formatMessage({
            id: ETranslations.perp_manage_agents__action,
          })}
        </SizableText>
        <XStack alignItems="center" gap="$1.5">
          {extraAgentsResult && !extraAgentsResult.error ? (
            <SizableText size={cardValueSize} color="$textSubdued">
              {agents.length}
            </SizableText>
          ) : null}
          <Icon name="ChevronRightOutline" size="$4" color="$iconSubdued" />
        </XStack>
      </XStack>
    );
  } else if (!needsDeposit && listError) {
    agentOptions = listError;
  } else if (activeMode === 'main' && !needsDeposit) {
    if (!extraAgentsResult) {
      agentOptions = <Skeleton width="75%" height={18} />;
    } else {
      agentOptions = (
        <SizableText size="$bodySm" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.perp_no_authorized_agents__msg,
          })}
        </SizableText>
      );
    }
  }

  const handleEnable = async (revokeAll = false) => {
    if (
      batch ||
      (revokeAll && !showAgentChoices) ||
      pendingRef.current ||
      isDialogClosedRef.current ||
      enableDisabled ||
      Date.now() < nextPressAt.current
    )
      return;
    const shouldRefreshAgent = !needsDeposit && selected === 'agent';
    if (shouldRefreshAgent && locked) {
      await handleUnlock();
      return;
    }
    const closed = () => !isMounted.current || isDialogClosedRef.current;
    pendingRef.current = true;
    setPending(true);
    if (revokeAll) {
      setBatch({ items: agents, completed: 0, phase: 'switching' });
    }
    try {
      // A failed lookup only needs the refresh in finally.
      if (shouldRefreshAgent && result?.error) return;
      const options = {
        beforeDeposit: () => void close(),
        shouldIgnoreResult: closed,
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
          if (!closed()) await close();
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
      if (revokeAll) {
        // Switch first so a stopped batch never leaves a revoked agent as the signer.
        pendingRef.current = false;
        await handleRevokeAll(agents);
      } else if (selected !== activeMode) {
        await close();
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
        setPending(false);
      }
    }
  };

  return (
    <>
      {dialogHeader}
      <SigningStep step="main" fixedHeight={showAgentPanel && !batchActions}>
        <SegmentControl
          testID="perp-signing-mode-segment"
          alignSelf="flex-start"
          value={selected}
          onChange={(value) => {
            if (pendingRef.current || batch || value === selected) return;
            setAgentsExpanded(false);
            setSelection(value as IPerpsSigningMode);
            if (value === 'agent' && hasVisitedAgent && !isLoading) void run();
            if (
              value === 'main' &&
              activeMode !== 'main' &&
              !needsDeposit &&
              !extraAgentsLoading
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

        <Dialog.ScrollView
          flexGrow={1}
          flexShrink={1}
          minHeight={0}
          showsVerticalScrollIndicator
        >
          <YStack gap={showAgentPanel ? '$2.5' : '$3'}>
            {selected === 'agent' ? (
              <YStack
                minHeight={cardMinHeight}
                justifyContent="space-evenly"
                px="$4"
                py="$3"
                gap="$2"
                borderRadius="$3"
                bg="$bgSubdued"
              >
                <XStack
                  justifyContent="space-between"
                  alignItems="flex-start"
                  gap="$3"
                >
                  <SizableText
                    size={cardLabelSize}
                    color="$textSubdued"
                    flexShrink={0}
                  >
                    {intl.formatMessage({
                      id: ETranslations.perp_agent_wallet__title,
                    })}
                  </SizableText>
                  <XStack
                    gap="$2"
                    alignItems="center"
                    justifyContent="flex-end"
                    flexWrap="wrap"
                    flex={1}
                    minWidth={0}
                  >
                    {loadingFirstAgent ? (
                      <Skeleton width={112} height={md ? 16 : 20} />
                    ) : (
                      <SizableText
                        size={addressNotice ? cardLabelSize : cardValueSize}
                        color={addressNotice ? '$textSubdued' : '$text'}
                        textAlign="right"
                      >
                        {addressNotice ??
                          formatShortAddress(agent?.agentAddress)}
                      </SizableText>
                    )}
                    {canReplaceAgent || (locked && !needsDeposit) ? (
                      <SizableText
                        testID="perp-signing-agent-action"
                        size={cardValueSize}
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
                </XStack>
                {agent || loadingFirstAgent ? (
                  <XStack
                    alignItems="flex-start"
                    justifyContent="space-between"
                    gap="$3"
                  >
                    <SizableText
                      size={cardLabelSize}
                      color="$textSubdued"
                      flexShrink={0}
                    >
                      {intl.formatMessage({
                        id: ETranslations.tx_confirm_order_valid_until__title,
                      })}
                    </SizableText>
                    <SizableText
                      size={cardValueSize}
                      flex={1}
                      minWidth={0}
                      textAlign="right"
                    >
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
                  </XStack>
                ) : null}
                {agent && expired ? (
                  <SizableText size={cardLabelSize} color="$textCritical">
                    {agentNotice}
                  </SizableText>
                ) : null}
                <XStack
                  alignItems="flex-start"
                  justifyContent="space-between"
                  gap="$3"
                >
                  <SizableText
                    size={cardLabelSize}
                    color="$textSubdued"
                    flexShrink={0}
                  >
                    {intl.formatMessage({
                      id: ETranslations.perp_signing_method__title,
                    })}
                  </SizableText>
                  <SizableText
                    size={cardValueSize}
                    flex={1}
                    minWidth={0}
                    textAlign="right"
                  >
                    {intl.formatMessage({
                      id: ETranslations.perp_agent_signing__desc,
                    })}
                  </SizableText>
                </XStack>
              </YStack>
            ) : (
              <YStack
                minHeight={showAgentPanel ? undefined : cardMinHeight}
                justifyContent="center"
                px="$4"
                py={showAgentPanel ? '$2.5' : mainCardPadding}
                gap={showAgentPanel ? '$2' : '$3'}
                borderRadius="$3"
                bg="$bgSubdued"
              >
                <XStack
                  alignItems="flex-start"
                  justifyContent="space-between"
                  gap="$3"
                >
                  <SizableText
                    size={cardLabelSize}
                    color="$textSubdued"
                    flexShrink={0}
                  >
                    {intl.formatMessage({
                      id: ETranslations.perp_main_wallet__title,
                    })}
                  </SizableText>
                  <SizableText
                    size={cardValueSize}
                    flex={1}
                    minWidth={0}
                    textAlign="right"
                  >
                    {formatShortAddress(accountAddress)}
                  </SizableText>
                </XStack>
                <XStack
                  alignItems="flex-start"
                  justifyContent="space-between"
                  gap="$3"
                >
                  <SizableText
                    size={cardLabelSize}
                    color="$textSubdued"
                    flexShrink={0}
                  >
                    {intl.formatMessage({
                      id: ETranslations.perp_signing_method__title,
                    })}
                  </SizableText>
                  <SizableText
                    size={cardValueSize}
                    flex={1}
                    minWidth={0}
                    textAlign="right"
                  >
                    {intl.formatMessage({
                      id: ETranslations.perp_main_signing__desc,
                    })}
                  </SizableText>
                </XStack>
              </YStack>
            )}
            {agentOptions}
            {needsDeposit ? (
              <SizableText size="$bodySm" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.perp_trade_first_deposit_ready__desc,
                })}
              </SizableText>
            ) : null}
            {showDiscountAction ? (
              <Button
                testID="perp-signing-claim-discount"
                size="small"
                variant="secondary"
                disabled={pending}
                onPress={claimDiscount}
              >
                {intl.formatMessage({
                  id: ETranslations.perps__claim_fee_discount__title,
                })}
              </Button>
            ) : null}
          </YStack>
        </Dialog.ScrollView>

        {inlineBatch ? (
          batchActions && <YStack gap="$2">{batchActions}</YStack>
        ) : (
          <XStack gap="$2.5" flexWrap="wrap">
            {showAgentChoices ? (
              <Button
                testID="perp-signing-switch-revoke"
                size={dialogButtonSize}
                flexGrow={1}
                flexBasis={172}
                px="$3"
                variant="secondary"
                disabled={enableDisabled}
                opacity={checkingMainSwitch ? 1 : undefined}
                onPress={() => handleEnable(true)}
              >
                {isZhCN ? '撤销全部并切换' : 'Revoke all & switch'}
              </Button>
            ) : null}
            <Button
              testID="perp-signing-enable"
              flexGrow={1}
              flexBasis={100}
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
                pending || checkingMainSwitch
                  ? { opacity: 1, bg: buttonStyles.bg }
                  : undefined
              }
              opacity={pending || checkingMainSwitch ? 1 : undefined}
              loading={pending || (checkingMainSwitch && showListLoading)}
              onPress={() => handleEnable()}
            >
              {intl.formatMessage({ id: enableLabelId })}
            </Button>
          </XStack>
        )}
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
