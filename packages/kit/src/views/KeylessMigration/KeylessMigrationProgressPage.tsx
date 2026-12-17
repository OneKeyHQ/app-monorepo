import { useCallback, useEffect, useMemo, useRef } from 'react';

import { useRoute } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  Icon,
  Page,
  ScrollView,
  SizableText,
  Spinner,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAccountSelectorActions } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions';
import { useKeylessMigrationProgressAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/keyless';
import type {
  EAccountManagerStacksRoutes,
  IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';
import {
  EKeylessMigrationItemStatus,
  EKeylessMigrationPhase,
} from '@onekeyhq/shared/types/keylessMigration';

import type { RouteProp } from '@react-navigation/native';

type IRouteProp = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationProgress
>;

export function KeylessMigrationProgressPage() {
  const intl = useIntl();
  const isZh = intl.locale.toLowerCase().startsWith('zh');
  const navigation = useAppNavigation();
  const route = useRoute<IRouteProp>();
  const { planId, targetWalletId, includeNativeGasSweep } = route.params;

  const [progress] = useKeylessMigrationProgressAtom();
  const accountSelectorActions = useAccountSelectorActions();
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void backgroundApiProxy.serviceKeylessMigration
      .executeMigrationPlan({
        planId,
        includeNativeGasSweep,
      })
      .catch((error) => {
        Toast.error({
          title: isZh ? '批量转移中断' : 'Batch transfer interrupted',
          message: error instanceof Error ? error.message : String(error),
        });
      });
  }, [includeNativeGasSweep, isZh, planId]);

  const isRunning = progress.phase === EKeylessMigrationPhase.Executing;
  const isFinished =
    progress.phase === EKeylessMigrationPhase.Completed ||
    progress.phase === EKeylessMigrationPhase.Cancelled ||
    progress.phase === EKeylessMigrationPhase.Failed;
  const hasFailedItems = progress.failedCount > 0;

  const handleRetryFailed = useCallback(async () => {
    try {
      await backgroundApiProxy.serviceKeylessMigration.retryFailedItems({
        planId,
        includeNativeGasSweep,
      });
    } catch (error) {
      Toast.error({
        title: isZh ? '重试失败' : 'Retry failed',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }, [includeNativeGasSweep, isZh, planId]);

  const handleSwitchToNewWallet = useCallback(async () => {
    try {
      const { accounts: indexedAccounts } =
        await backgroundApiProxy.serviceAccount.getIndexedAccountsOfWallet({
          walletId: targetWalletId,
        });
      const firstIndexedAccount = indexedAccounts?.[0];
      await accountSelectorActions.current.updateSelectedAccountForHdOrHwAccount(
        {
          num: 0,
          walletId: targetWalletId,
          indexedAccountId: firstIndexedAccount?.id,
        },
      );
      Toast.success({
        title: isZh ? '已切换至新钱包' : 'Switched to new wallet',
      });
      navigation.popStack();
    } catch (error) {
      Toast.error({
        title: isZh ? '切换钱包失败' : 'Failed to switch wallet',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }, [accountSelectorActions, isZh, navigation, targetWalletId]);

  const statusBadge = useMemo(
    () => (status: EKeylessMigrationItemStatus) => {
      switch (status) {
        case EKeylessMigrationItemStatus.Succeeded:
          return (
            <Badge badgeType="success" badgeSize="sm">
              {isZh ? '已发送' : 'Sent'}
            </Badge>
          );
        case EKeylessMigrationItemStatus.Failed:
          return (
            <Badge badgeType="critical" badgeSize="sm">
              {isZh ? '失败' : 'Failed'}
            </Badge>
          );
        case EKeylessMigrationItemStatus.Skipped:
          return (
            <Badge badgeType="default" badgeSize="sm">
              {isZh ? '已跳过' : 'Skipped'}
            </Badge>
          );
        case EKeylessMigrationItemStatus.Building:
        case EKeylessMigrationItemStatus.Signing:
        case EKeylessMigrationItemStatus.Broadcasting:
          return (
            <Badge badgeType="info" badgeSize="sm">
              {isZh ? '处理中' : 'Sending'}
            </Badge>
          );
        default:
          return (
            <Badge badgeType="default" badgeSize="sm">
              {isZh ? '等待中' : 'Pending'}
            </Badge>
          );
      }
    },
    [isZh],
  );

  return (
    <Page scrollEnabled={false}>
      <Page.Header
        title={isZh ? '资产转移进度' : 'Transfer Progress'}
        headerRight={() => null}
      />
      <Page.Body>
        <ScrollView flex={1} contentContainerStyle={{ padding: 20 }}>
          <YStack gap="$4">
            <YStack
              p="$4"
              borderRadius="$3"
              bg="$bgSubdued"
              borderWidth={1}
              borderColor="$border"
              alignItems="center"
              gap="$2"
              testID="keyless-migration-progress-summary"
            >
              {isRunning ? (
                <Spinner size="large" />
              ) : (
                <Icon
                  name={hasFailedItems ? 'ErrorOutline' : 'CheckRadioSolid'}
                  size="$8"
                  color={hasFailedItems ? '$iconCaution' : '$iconSuccess'}
                />
              )}
              <SizableText size="$headingMd">
                {(() => {
                  if (isRunning) {
                    return isZh
                      ? `正在转移 (${progress.completedCount}/${progress.totalCount})`
                      : `Transferring (${progress.completedCount}/${progress.totalCount})`;
                  }
                  if (hasFailedItems) {
                    return isZh
                      ? `转移完成，${progress.failedCount} 笔失败`
                      : `Finished with ${progress.failedCount} failed`;
                  }
                  return isZh ? '资产转移已完成' : 'Asset Transfer Complete';
                })()}
              </SizableText>
              <SizableText size="$bodySm" color="$textSubdued">
                {isZh
                  ? `成功 ${progress.succeededCount} · 失败 ${progress.failedCount} · 跳过 ${progress.skippedCount}`
                  : `Succeeded ${progress.succeededCount} · Failed ${progress.failedCount} · Skipped ${progress.skippedCount}`}
              </SizableText>
            </YStack>

            <YStack gap="$2.5">
              {progress.items.map((item) => (
                <YStack
                  key={item.id}
                  p="$3"
                  borderRadius="$3"
                  bg="$bgSubdued"
                  borderWidth={1}
                  borderColor="$border"
                  gap="$1"
                >
                  <XStack alignItems="center" justifyContent="space-between">
                    <YStack flex={1}>
                      <SizableText size="$bodyMdMedium">
                        {item.balanceParsed} {item.symbol}
                      </SizableText>
                      <SizableText size="$bodySm" color="$textSubdued">
                        {item.networkName}
                      </SizableText>
                    </YStack>
                    {statusBadge(item.status)}
                  </XStack>
                  {item.txid ? (
                    <SizableText
                      size="$bodySm"
                      color="$textSubdued"
                      numberOfLines={1}
                    >
                      Tx: {item.txid}
                    </SizableText>
                  ) : null}
                  {item.errorMessage ? (
                    <SizableText size="$bodySm" color="$textCritical">
                      {item.errorMessage}
                    </SizableText>
                  ) : null}
                </YStack>
              ))}
            </YStack>
          </YStack>
        </ScrollView>
      </Page.Body>
      <Page.Footer>
        <YStack p="$4" gap="$2.5">
          {isRunning ? (
            <Button
              variant="secondary"
              size="large"
              testID="keyless-migration-stop-btn"
              onPress={() => {
                void backgroundApiProxy.serviceKeylessMigration.cancelMigration(
                  { planId },
                );
              }}
            >
              {isZh ? '停止后续队列' : 'Stop Remaining Queue'}
            </Button>
          ) : null}

          {isFinished && hasFailedItems ? (
            <Button
              variant="secondary"
              size="large"
              testID="keyless-migration-retry-btn"
              onPress={() => {
                void handleRetryFailed();
              }}
            >
              {isZh ? '重试失败项' : 'Retry Failed Items'}
            </Button>
          ) : null}

          {isFinished ? (
            <Button
              variant="primary"
              size="large"
              testID="keyless-migration-switch-wallet-btn"
              onPress={() => {
                void handleSwitchToNewWallet();
              }}
            >
              {isZh ? '切换至新钱包' : 'Switch to New Wallet'}
            </Button>
          ) : null}
        </YStack>
      </Page.Footer>
    </Page>
  );
}

export default KeylessMigrationProgressPage;
