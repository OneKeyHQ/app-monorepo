import { useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';
import { useWindowDimensions } from 'react-native';

import {
  Button,
  Dialog,
  Divider,
  Icon,
  SegmentControl,
  SizableText,
  Skeleton,
  Toast,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useIsMounted } from '@onekeyhq/kit/src/hooks/useIsMounted';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useHyperLiquidAgentPasswordStatusAtom,
  usePerpsAccountLoadingInfoAtom,
  usePerpsActiveAccountAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IHex } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector/atoms';
import { useEnableTradingWithDepositFallback } from '../hooks/useEnableTradingWithDepositFallback';
import { useIsPerpsAccountSelectionResolved } from '../hooks/usePerpsAccountScopedCacheAddress';
import { PerpsAccountSelectorProviderMirror } from '../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../PerpsProviderMirror';
import { getTradingButtonStyleValues } from '../utils/styleUtils';

import { usePerpDialogButtonSize } from './PerpDialogLayout';

import type { IntlShape } from 'react-intl';

type ISigningMode = 'agent' | 'main';
type ISigningView = 'main' | 'replace' | 'list';

const formatShortAddress = (address?: string) =>
  address ? `${address.slice(0, 8)}…${address.slice(-6)}` : '--';

const OPTIONS: {
  value: ISigningMode;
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

function PerpSigningManagementContent({
  isDialogClosedRef,
}: {
  isDialogClosedRef: { current: boolean };
}) {
  const [{ accountId, accountAddress }] = usePerpsActiveAccountAtom();
  const [{ selectAccountLoading }] = usePerpsAccountLoadingInfoAtom();
  const { activeAccount: selectedAccount } = useActiveAccount({ num: 0 });
  const selectionResolved = useIsPerpsAccountSelectionResolved();
  const isAccountResolving =
    !selectionResolved &&
    Boolean(
      !selectedAccount.ready ||
      selectAccountLoading ||
      (accountId && accountAddress),
    );
  return (
    <PerpSigningManagementAccountContent
      key={`${accountId ?? ''}:${accountAddress ?? ''}`}
      accountId={selectionResolved ? (accountId ?? undefined) : undefined}
      accountAddress={
        selectionResolved ? (accountAddress ?? undefined) : undefined
      }
      isAccountResolving={isAccountResolving}
      isDialogClosedRef={isDialogClosedRef}
    />
  );
}

function PerpSigningManagementAccountContent({
  accountId,
  accountAddress,
  isAccountResolving,
  isDialogClosedRef,
}: {
  accountId?: string;
  accountAddress?: IHex;
  isAccountResolving: boolean;
  isDialogClosedRef: { current: boolean };
}) {
  const intl = useIntl();
  const { md } = useMedia();
  const { height: windowHeight } = useWindowDimensions();
  const dialogButtonSize = usePerpDialogButtonSize();
  const cardLabelSize = md ? '$bodySm' : '$bodyMd';
  const cardValueSize = md ? '$bodySmMedium' : '$bodyMdMedium';
  const listScrollMaxHeight = Math.min(420, Math.round(windowHeight * 0.52));
  const mainScrollMaxHeight = Math.min(420, Math.round(windowHeight * 0.55));
  const [passwordStatus] = useHyperLiquidAgentPasswordStatusAtom();
  const locked = passwordStatus.requiresPasswordSetupOrVerify;
  const isMounted = useIsMounted();
  const [selected, setSelected] = useState<ISigningMode>('agent');
  // Preview only: this selection never changes the trading signer.
  const [previewMode, setPreviewMode] = useState<ISigningMode | null>(null);
  const [view, setView] = useState<ISigningView>('main');
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const [revokingKey, setRevokingKey] = useState<string | null>(null);
  const [revokeAllProgress, setRevokeAllProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const forceRefreshExtraAgentsRef = useRef(false);
  // null while the new agent is being generated, 'error' if generation failed.
  const [rotationPreview, setRotationPreview] = useState<
    { token: string; nextAgentAddress: IHex } | 'error' | null
  >(null);
  const preparedRotation = rotationPreview === 'error' ? null : rotationPreview;
  const prepareRotationError = rotationPreview === 'error';
  const [rotationAttempt, setRotationAttempt] = useState(0);
  const [contentMinHeight, setContentMinHeight] = useState(0);
  const lastContentWidthRef = useRef(0);
  const enableTrading = useEnableTradingWithDepositFallback();
  const { result, isLoading, run } = usePromiseResult(
    async () => {
      if (!accountId || !accountAddress || locked)
        return { agent: null, error: false };
      try {
        const status =
          await backgroundApiProxy.servicePassword.refreshHyperLiquidAgentPasswordStatus();
        if (status.requiresPasswordSetupOrVerify)
          return { agent: null, error: false };
        const agent =
          await backgroundApiProxy.serviceHyperliquid.getActiveAgentInfo({
            accountId,
            accountAddress,
          });
        return { agent, error: false };
      } catch {
        return { agent: null, error: true };
      }
    },
    [accountId, accountAddress, locked],
    {
      watchLoading: true,
      undefinedResultIfReRun: view !== 'replace',
    },
  );
  const hasAccount = Boolean(accountId && accountAddress);
  const agent = locked || !hasAccount ? null : result?.agent;
  const agentName = agent?.agentName;
  const agentAddress = agent?.agentAddress;
  const validUntil = agent?.validUntil ?? null;

  useEffect(() => {
    if (view === 'replace' && !isLoading && result && !agent) {
      setView('main');
    }
  }, [view, isLoading, result, agent]);

  useEffect(() => {
    setRotationPreview(null);
    if (
      view !== 'replace' ||
      !accountId ||
      !accountAddress ||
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
    rotationAttempt,
    isDialogClosedRef,
  ]);

  const {
    result: extraAgentsResult,
    isLoading: extraAgentsLoading,
    run: runExtraAgents,
  } = usePromiseResult(
    async () => {
      if (!accountId || !accountAddress) {
        return undefined;
      }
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
      watchLoading: true,
      undefinedResultIfReRun: false,
    },
  );

  const refreshExtraAgents = async (forceRefresh = true) => {
    forceRefreshExtraAgentsRef.current = forceRefresh;
    await runExtraAgents();
  };

  const expired = validUntil !== null && validUntil <= Date.now();
  let enableDisabled = Boolean(
    !hasAccount || pending || (!locked && (agent || isLoading || !result)),
  );
  if (selected !== 'agent' || previewMode !== null) {
    enableDisabled = pending || !hasAccount || selected === previewMode;
  }
  const buttonStyles = getTradingButtonStyleValues('long');

  const handleUnlock = async () => {
    if (!hasAccount || pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    try {
      await errorToastUtils.withErrorAutoToast(async () => {
        await backgroundApiProxy.servicePassword.promptHyperLiquidAgentPasswordSetupOrVerify();
        await backgroundApiProxy.servicePassword.ensureHyperLiquidAgentPasswordSessionReady();
      });
      if (isMounted.current) await run();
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
      !accountId ||
      !accountAddress ||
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

  const handleRevoke = async (item: { name: string; address: IHex }) => {
    if (!accountId || !accountAddress || pendingRef.current) return;
    const key = `${item.name}:${item.address.toLowerCase()}`;
    pendingRef.current = true;
    setRevokingKey(key);
    try {
      await backgroundApiProxy.serviceHyperliquid.revokeExtraAgent({
        accountId,
        accountAddress,
        agentName: item.name,
        agentAddress: item.address,
      });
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

  const handleRevokeAll = async (items: { name: string; address: IHex }[]) => {
    if (!accountId || !accountAddress || !items.length || pendingRef.current) {
      return;
    }
    pendingRef.current = true;
    let revokedCount = 0;
    try {
      for (let index = 0; index < items.length; index += 1) {
        if (!isMounted.current || isDialogClosedRef.current) break;
        const item = items[index];
        const key = `${item.name}:${item.address.toLowerCase()}`;
        setRevokingKey(key);
        setRevokeAllProgress({
          current: index + 1,
          total: items.length,
        });
        await backgroundApiProxy.serviceHyperliquid.revokeExtraAgent({
          accountId,
          accountAddress,
          agentName: item.name,
          agentAddress: item.address,
        });
        revokedCount += 1;
      }
    } catch {
      // Stop on cancellation or error.
    } finally {
      if (isMounted.current) {
        if (revokedCount === items.length) {
          Toast.success({
            title: intl.formatMessage({
              id: ETranslations.perp_agents_revoked__msg,
            }),
          });
        } else if (revokedCount > 0) {
          Toast.success({
            title: intl.formatMessage(
              { id: ETranslations.perp_agents_revoked_count__msg },
              { count: revokedCount, total: items.length },
            ),
          });
        }
        await Promise.all([refreshExtraAgents(false), run()]);
        if (isMounted.current) {
          setRevokingKey(null);
          setRevokeAllProgress(null);
        }
      }
      pendingRef.current = false;
    }
  };

  const isReplacing = Boolean(view === 'replace' && agent);
  const isListing = view === 'list';
  const subViewTitle = intl.formatMessage({
    id: isReplacing
      ? ETranslations.perp_replace_agent__title
      : ETranslations.perp_all_agents__title,
  });
  const subViewHeader = useMemo(
    () => (
      <XStack
        testID="perp-signing-subview-back"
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
        onPress={() => setView('main')}
      >
        <Icon name="ChevronLeftSmallOutline" size="$5" color="$icon" />
        <Dialog.Title>{subViewTitle}</Dialog.Title>
      </XStack>
    ),
    [intl, subViewTitle],
  );
  const dialogHeader =
    isReplacing || isListing ? (
      <Dialog.Header>{subViewHeader}</Dialog.Header>
    ) : (
      <Dialog.Header
        title={intl.formatMessage({
          id: ETranslations.perp_trade_signing__title,
        })}
      />
    );

  const segmentOptions = useMemo(
    () =>
      OPTIONS.map((option) => {
        const text = intl.formatMessage({ id: option.labelId });
        return {
          value: option.value,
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
    [intl, md],
  );

  if (isListing) {
    const agents = extraAgentsResult?.agents ?? [];
    // Only show skeleton on initial load or retry after an error; keep the
    // existing list mounted during post-revoke refreshes to avoid sheet bounce.
    const listLoading =
      !hasAccount ||
      !extraAgentsResult ||
      (extraAgentsResult.error && extraAgentsLoading);
    let listBody = (
      <Dialog.ScrollView
        maxHeight={listScrollMaxHeight}
        showsVerticalScrollIndicator={false}
      >
        <YStack gap="$3">
          {agents.map((item) => {
            const itemKey = `${item.name}:${item.address.toLowerCase()}`;
            const isCurrentActive = Boolean(
              agent &&
              agent.agentAddress.toLowerCase() === item.address.toLowerCase() &&
              agent.agentName === item.name,
            );
            const isRevokingThis = revokingKey === itemKey;
            const isRevokeDisabled =
              !hasAccount || Boolean(revokingKey) || pending;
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
                      id: isRevokingThis
                        ? ETranslations.perp_revoking_agent__msg
                        : ETranslations.global_revoke,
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
    const isAnyRevoking = Boolean(revokingKey) || Boolean(revokeAllProgress);
    return (
      <>
        {dialogHeader}
        <YStack gap="$4">
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.perp_authorized_agents__desc,
            })}
          </SizableText>
          {listBody}
          {!listLoading && !extraAgentsResult.error && agents.length > 0 ? (
            <Button
              testID="perp-signing-revoke-all"
              size={dialogButtonSize}
              variant="secondary"
              loading={Boolean(revokeAllProgress)}
              disabled={!hasAccount || isAnyRevoking || pending}
              onPress={() => {
                void handleRevokeAll(agents);
              }}
            >
              {revokeAllProgress
                ? intl.formatMessage(
                    { id: ETranslations.perp_revoke_agents_progress__msg },
                    {
                      current: revokeAllProgress.current,
                      total: revokeAllProgress.total,
                    },
                  )
                : intl.formatMessage(
                    { id: ETranslations.perp_revoke_all_agents__action },
                    { count: agents.length },
                  )}
            </Button>
          ) : null}
        </YStack>
      </>
    );
  }

  if (view === 'replace' && agent) {
    const replaceDisabled =
      pending || !hasAccount || isLoading || !preparedRotation;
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

  let enableLabelId: ETranslations =
    ETranslations.perp_switch_main_signing__action;
  if (selected === 'agent' && previewMode === null) {
    enableLabelId = ETranslations.perp_trade_button_enable_trading;
    if (agent && !expired) enableLabelId = ETranslations.global_enabled;
    if (expired) enableLabelId = ETranslations.perp_agent_expired__msg;
    if (!hasAccount) {
      enableLabelId = isAccountResolving
        ? ETranslations.tray_loading_title
        : ETranslations.global_select_wallet;
    }
    if (hasAccount && (isLoading || !result))
      enableLabelId = ETranslations.tray_loading_title;
    if (result?.error) enableLabelId = ETranslations.explore_reload;
    if (locked && hasAccount)
      enableLabelId = ETranslations.perp_unlock_to_view__action;
  } else {
    if (selected === 'agent')
      enableLabelId = ETranslations.perp_switch_agent_signing__action;
    if (selected === previewMode) enableLabelId = ETranslations.global_enabled;
    if (!hasAccount) {
      enableLabelId = isAccountResolving
        ? ETranslations.tray_loading_title
        : ETranslations.global_select_wallet;
    }
  }

  return (
    <>
      {dialogHeader}
      <YStack gap="$5">
        <SegmentControl
          testID="perp-signing-mode-segment"
          alignSelf="flex-start"
          value={selected}
          onChange={(value) => {
            setSelected(value as ISigningMode);
            if (value === 'agent') setPreviewMode(null);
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
          maxHeight={mainScrollMaxHeight}
          showsVerticalScrollIndicator={false}
        >
          <YStack minHeight={contentMinHeight || undefined}>
            <YStack
              gap="$4"
              onLayout={(event) => {
                const { width, height } = event.nativeEvent.layout;
                if (height <= 0) return;
                if (Math.abs(width - lastContentWidthRef.current) > 1) {
                  lastContentWidthRef.current = width;
                  setContentMinHeight(height);
                  return;
                }
                setContentMinHeight((previous) =>
                  height > previous ? height : previous,
                );
              }}
            >
              {selected === 'agent' ? (
                <YStack gap="$3">
                  <YStack p="$4" gap="$3.5" borderRadius="$3" bg="$bgSubdued">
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
                        <SizableText size={cardValueSize} textAlign="right">
                          {formatShortAddress(agent?.agentAddress)}
                        </SizableText>
                        {agent || locked ? (
                          <SizableText
                            testID="perp-signing-agent-action"
                            size={cardValueSize}
                            color={
                              hasAccount && !pending && !isLoading
                                ? '$textInfo'
                                : '$textDisabled'
                            }
                            cursor={
                              hasAccount && !pending && !isLoading
                                ? 'pointer'
                                : 'not-allowed'
                            }
                            userSelect="none"
                            textDecorationLine="underline"
                            accessibilityRole="button"
                            accessibilityState={{
                              disabled:
                                !hasAccount || pending || Boolean(isLoading),
                            }}
                            onPress={async () => {
                              if (!hasAccount || pending || isLoading) return;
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
                  {hasAccount ? (
                    <XStack
                      testID="perp-signing-all-agents"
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
                      onPress={() => setView('list')}
                    >
                      <SizableText size={cardLabelSize} color="$text">
                        {intl.formatMessage({
                          id: ETranslations.perp_manage_agents__action,
                        })}
                      </SizableText>
                      <XStack alignItems="center" gap="$1.5">
                        {extraAgentsResult && !extraAgentsResult.error ? (
                          <SizableText
                            size={cardValueSize}
                            color="$textSubdued"
                          >
                            {extraAgentsResult.agents.length}
                          </SizableText>
                        ) : null}
                        <Icon
                          name="ChevronRightOutline"
                          size="$4"
                          color="$iconSubdued"
                        />
                      </XStack>
                    </XStack>
                  ) : null}
                </YStack>
              ) : (
                <YStack p="$4" gap="$3.5" borderRadius="$3" bg="$bgSubdued">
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
            </YStack>
          </YStack>
        </Dialog.ScrollView>

        <YStack gap="$3">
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
              pending ? { opacity: 1, bg: buttonStyles.bg } : undefined
            }
            opacity={pending ? 1 : undefined}
            loading={pending}
            onPress={async () => {
              if (!hasAccount || pendingRef.current) return;
              if (selected !== 'agent' || previewMode !== null) {
                setPreviewMode(selected);
                return;
              }
              if (locked) {
                await handleUnlock();
                return;
              }
              if (result?.error) {
                // Start the forced list read before reusing its cache for the active agent.
                await Promise.all([refreshExtraAgents(), run()]);
                return;
              }
              pendingRef.current = true;
              setPending(true);
              try {
                await enableTrading();
              } finally {
                pendingRef.current = false;
                if (isMounted.current) {
                  setPending(false);
                  await Promise.all([refreshExtraAgents(), run()]);
                }
              }
            }}
          >
            {intl.formatMessage({ id: enableLabelId })}
          </Button>
        </YStack>
      </YStack>
    </>
  );
}

export function showPerpSigningManagementDialog(intl: IntlShape) {
  const isDialogClosedRef = { current: false };
  return Dialog.show({
    onCloseStart: () => {
      isDialogClosedRef.current = true;
    },
    title: intl.formatMessage({
      id: ETranslations.perp_trade_signing__title,
    }),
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
