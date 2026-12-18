import { useCallback, useEffect, useMemo, useState } from 'react';

import { useRoute } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  Dialog,
  Icon,
  Page,
  ScrollView,
  SizableText,
  Spinner,
  Toast,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import {
  EAccountManagerStacksRoutes,
  type IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';
import {
  EKeylessMigrationItemStatus,
  type IKeylessMigrationChainPlan,
  type IKeylessMigrationPlan,
} from '@onekeyhq/shared/types/keylessMigration';

import type { RouteProp } from '@react-navigation/native';

type IRouteProp = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationPreview
>;

export function KeylessMigrationPreviewPage() {
  const intl = useIntl();
  const isZh = intl.locale.toLowerCase().startsWith('zh');
  const navigation = useAppNavigation();
  const route = useRoute<IRouteProp>();
  const {
    sourceWalletId,
    sourceIndexedAccountIds,
    targetWalletId,
    targetIndexedAccountId,
    planId,
  } = route.params;
  const { loginOneKeyId } = useOneKeyAuth();
  const { copyText } = useClipboard();

  const [plan, setPlan] = useState<IKeylessMigrationPlan | undefined>(
    undefined,
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadPlan = useCallback(async (id: string) => {
    setLoading(true);
    try {
      const loaded =
        await backgroundApiProxy.serviceKeylessMigration.getMigrationPlan({
          planId: id,
        });
      setPlan(loaded);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlan(planId);
  }, [loadPlan, planId]);

  const handleRebuildPlan = useCallback(async () => {
    setRefreshing(true);
    try {
      const scanResult =
        await backgroundApiProxy.serviceKeylessMigration.scanSourceWalletAssets(
          {
            sourceWalletId,
            sourceIndexedAccountIds,
          },
        );
      const rebuilt =
        await backgroundApiProxy.serviceKeylessMigration.buildMigrationPlan({
          sourceWalletId,
          sourceWalletName: scanResult.sourceWalletName,
          sourceAssets: scanResult.assets,
          targetWalletId,
          targetIndexedAccountId,
          nonDirectHoldings: scanResult.nonDirectHoldings,
        });
      setPlan(rebuilt);
    } catch (error) {
      Toast.error({
        title: isZh ? '刷新迁移计划失败' : 'Failed to refresh migration plan',
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setRefreshing(false);
    }
  }, [
    isZh,
    sourceIndexedAccountIds,
    sourceWalletId,
    targetIndexedAccountId,
    targetWalletId,
  ]);

  const handleLoginForSubsidy = useCallback(async () => {
    try {
      await loginOneKeyId();
      await handleRebuildPlan();
    } catch (error) {
      Toast.error({
        title: isZh ? '登录失败' : 'Sign-in failed',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }, [handleRebuildPlan, isZh, loginOneKeyId]);

  // Narrow, strictly-controlled emergency gas top-up dialog with two-stage risk confirmation.
  // Only reachable when a chain has pending non-native tokens + insufficient native gas +
  // no Gas Account or TRON energy subsidy available. Never opens global receive/copy bypass.
  const handleOpenEmergencyGasTopUp = useCallback(
    (chain: IKeylessMigrationChainPlan) => {
      const amountDisplay = `${chain.requiredEmergencyNativeGasAmount ?? '0'} ${
        chain.nativeSymbol || ''
      }`.trim();

      const firstDialog = Dialog.confirm({
        tone: 'warning',
        title: isZh ? '补充微量 Gas 风险确认' : 'Emergency Gas Top-Up Warning',
        description: isZh
          ? `该链（${chain.networkName}）当前原生 Gas 不足且无法使用迁移代付。仅限向该旧钱包转入约 ${amountDisplay} 用于支付迁出手续费，切勿转入其他任何资产或大额资金。`
          : `${chain.networkName} lacks native gas and is ineligible for subsidy. Only deposit ~${amountDisplay} to cover exit gas fees. NEVER deposit any other assets or large funds.`,
        confirmButtonProps: {
          variant: 'primary',
          testID: 'keyless-emergency-gas-stage1-confirm',
        },
        onConfirmText: isZh
          ? '我已知晓，查看救急地址'
          : 'I Understand, Show Address',
        onConfirm: () => {
          void firstDialog.close();
          const addressDialog = Dialog.show({
            title: isZh
              ? `救急补给地址（${chain.networkName}）`
              : `Emergency Gas Address (${chain.networkName})`,
            renderContent: (
              <YStack gap="$3" pt="$2" testID="keyless-emergency-gas-stage2">
                <YStack
                  p="$3"
                  borderRadius="$3"
                  bg="$bgCautionSubdued"
                  borderWidth={1}
                  borderColor="$borderCaution"
                  gap="$1"
                >
                  <SizableText size="$bodyMdMedium" color="$textCaution">
                    {isZh
                      ? `建议仅转入：${amountDisplay}`
                      : `Recommended top-up only: ${amountDisplay}`}
                  </SizableText>
                  <SizableText size="$bodySm" color="$textSubdued">
                    {isZh
                      ? '仅限补充上述微量原生 Gas 用于迁出手续费，切勿转入其他任何资产或大额资金。'
                      : 'Only send the minimal native gas shown above to pay exit fees. Do not send other tokens or large amounts.'}
                  </SizableText>
                </YStack>
                <YStack
                  p="$3"
                  borderRadius="$3"
                  bg="$bgSubdued"
                  borderWidth={1}
                  borderColor="$border"
                  gap="$2"
                >
                  <SizableText size="$bodySm" color="$textSubdued">
                    {isZh ? '源钱包地址' : 'Source Wallet Address'}
                  </SizableText>
                  <SizableText size="$bodyMd" selectable>
                    {chain.sourceAddress}
                  </SizableText>
                  <Button
                    size="small"
                    variant="secondary"
                    icon="Copy1Outline"
                    testID="keyless-emergency-gas-copy-btn"
                    onPress={() => {
                      copyText(chain.sourceAddress);
                      Toast.success({
                        title: isZh ? '已复制救急地址' : 'Address copied',
                      });
                    }}
                  >
                    {isZh ? '复制救急地址' : 'Copy Address'}
                  </Button>
                </YStack>
              </YStack>
            ),
            onConfirmText: isZh
              ? '我已转入，刷新余额'
              : 'I Have Deposited, Refresh',
            onCancelText: isZh ? '关闭' : 'Close',
            onConfirm: async () => {
              await addressDialog.close();
              await handleRebuildPlan();
            },
          });
        },
      });
    },
    [copyText, handleRebuildPlan, isZh],
  );

  const navigateToExecution = useCallback(
    (includeNativeGasSweep: boolean) => {
      if (!plan) return;
      navigation.push(EAccountManagerStacksRoutes.KeylessMigrationProgress, {
        planId: plan.planId,
        sourceWalletId: plan.sourceWalletId,
        targetWalletId: plan.targetWalletId,
        includeNativeGasSweep,
      });
    },
    [navigation, plan],
  );

  // Secondary confirmation before sweeping native gas tokens to protect users
  // who may still have assets locked in external DApps / DeFi protocols.
  const handleConfirmTransfer = useCallback(() => {
    if (!plan) return;
    if (!plan.hasNativeGasItems) {
      navigateToExecution(false);
      return;
    }

    const dialog = Dialog.show({
      tone: 'warning',
      title: isZh ? '是否一并清空原生 Gas 代币？' : 'Sweep Native Gas Tokens?',
      description: isZh
        ? '若你在外部 DApp 网站或 DeFi 协议中仍存有未取回的资产，清空原生 Gas 代币（如 ETH / BNB / SOL / TRX 等）后，后续将因缺乏手续费而无法从协议中取回资产。请确认是否一并清空原生 Gas 代币？'
        : 'If you still have unclaimed assets in external DApps or DeFi protocols, sweeping native gas tokens (ETH / BNB / SOL / TRX, etc.) may leave you unable to pay gas fees to withdraw them later. Would you like to sweep native gas tokens now?',
      renderContent: (
        <YStack gap="$2.5" pt="$3" testID="keyless-native-gas-confirm-dialog">
          <Button
            variant="primary"
            size="large"
            testID="keyless-confirm-sweep-with-native-gas"
            onPress={() => {
              void dialog.close();
              navigateToExecution(true);
            }}
          >
            {isZh
              ? '确认无外部协议资产，一并清空原生 Gas'
              : 'No external assets, sweep native gas too'}
          </Button>
          <Button
            variant="secondary"
            size="large"
            testID="keyless-confirm-keep-native-gas"
            onPress={() => {
              void dialog.close();
              if (!plan.hasNonNativeTokenItems) {
                Toast.message({
                  title: isZh
                    ? '已保留原生 Gas 代币，你可先前往外部协议取回资产'
                    : 'Native gas retained so you can withdraw from external protocols first',
                });
                return;
              }
              navigateToExecution(false);
            }}
          >
            {isZh
              ? '仅转出其他代币，暂保留原生 Gas'
              : 'Transfer other tokens only, keep native gas'}
          </Button>
        </YStack>
      ),
      showFooter: false,
    });
  }, [isZh, navigateToExecution, plan]);

  const canExecuteAny = useMemo(
    () => Boolean(plan && plan.readyItemCount > 0),
    [plan],
  );

  return (
    <Page scrollEnabled={false}>
      <Page.Header
        title={isZh ? '确认待转移资产' : 'Review Assets to Transfer'}
        headerRight={() => (
          <Button
            size="small"
            variant="tertiary"
            loading={refreshing}
            testID="keyless-migration-refresh-btn"
            onPress={() => {
              void handleRebuildPlan();
            }}
          >
            {isZh ? '刷新' : 'Refresh'}
          </Button>
        )}
      />
      <Page.Body>
        {loading ? (
          <YStack flex={1} alignItems="center" justifyContent="center">
            <Spinner size="large" />
          </YStack>
        ) : null}

        {!loading && !plan ? (
          <YStack
            flex={1}
            alignItems="center"
            justifyContent="center"
            px="$6"
            gap="$3"
          >
            <SizableText size="$bodyLg">
              {isZh ? '迁移计划已失效，请重新扫描' : 'Migration plan expired'}
            </SizableText>
            <Button
              testID="keyless-migration-back-to-scan-btn"
              onPress={() => navigation.pop()}
            >
              {isZh ? '返回重新扫描' : 'Back to Scan'}
            </Button>
          </YStack>
        ) : null}

        {!loading && plan ? (
          <ScrollView flex={1} contentContainerStyle={{ padding: 20 }}>
            <YStack gap="$4">
              {/* Source -> Target header */}
              <XStack
                p="$3.5"
                borderRadius="$3"
                bg="$bgSubdued"
                borderWidth={1}
                borderColor="$border"
                alignItems="center"
                justifyContent="space-between"
                gap="$2"
              >
                <YStack flex={1}>
                  <SizableText size="$bodySm" color="$textSubdued">
                    {isZh ? '源钱包' : 'From'}
                  </SizableText>
                  <SizableText size="$bodyMdMedium" numberOfLines={1}>
                    {plan.sourceWalletName}
                  </SizableText>
                </YStack>
                <Icon name="ArrowRightOutline" size="$5" color="$iconSubdued" />
                <YStack flex={1} alignItems="flex-end">
                  <SizableText size="$bodySm" color="$textSubdued">
                    {isZh ? '目标钱包' : 'To'}
                  </SizableText>
                  <SizableText size="$bodyMdMedium" numberOfLines={1}>
                    {plan.targetWalletName}
                  </SizableText>
                </YStack>
              </XStack>

              {/* OneKey ID sign-in prompt when any chain needs subsidy */}
              {plan.requiresOneKeyIdLoginForSubsidy ? (
                <YStack
                  p="$3.5"
                  borderRadius="$3"
                  bg="$bgInfoSubdued"
                  borderWidth={1}
                  borderColor="$borderInfo"
                  gap="$2"
                  testID="keyless-migration-login-subsidy-card"
                >
                  <SizableText size="$bodyMdMedium">
                    {isZh
                      ? '登录 OneKey ID 以申请迁移 Gas 补贴'
                      : 'Sign in to OneKey ID for Migration Gas Subsidy'}
                  </SizableText>
                  <SizableText size="$bodySm" color="$textSubdued">
                    {isZh
                      ? '检测到部分链原生 Gas 不足。使用本地 Keyless 凭证一键登录 OneKey ID 后，可免费使用迁移 Gas 代付（符合风控配额的代币清仓）。'
                      : 'Some chains lack native gas. Sign in to OneKey ID with your local Keyless session to unlock gas sponsorship for eligible token sweeps.'}
                  </SizableText>
                  <Button
                    size="small"
                    variant="primary"
                    alignSelf="flex-start"
                    testID="keyless-migration-login-subsidy-btn"
                    onPress={() => {
                      void handleLoginForSubsidy();
                    }}
                  >
                    {isZh ? '一键登录 OneKey ID' : 'Sign in to OneKey ID'}
                  </Button>
                </YStack>
              ) : null}

              {/* Non-direct holdings reminder (DeFi / Perps / NFT) */}
              {plan.nonDirectHoldings.hasAny ? (
                <YStack
                  p="$3.5"
                  borderRadius="$3"
                  bg="$bgCautionSubdued"
                  borderWidth={1}
                  borderColor="$borderCaution"
                  gap="$1.5"
                  testID="keyless-migration-non-direct-holdings-card"
                >
                  <SizableText size="$bodyMdMedium" color="$textCaution">
                    {isZh
                      ? '检测到需先手动取回的特殊持仓'
                      : 'Special Holdings Require Manual Withdrawal'}
                  </SizableText>
                  <SizableText size="$bodySm" color="$textSubdued">
                    {isZh
                      ? `DeFi/Earn 估值约 $${plan.nonDirectHoldings.defiFiatValue} · Perps 合约权益约 $${plan.nonDirectHoldings.perpsEquityUsd} · NFT ${plan.nonDirectHoldings.nftCount} 件。请先赎回/提现至钱包余额后再清仓。`
                      : `DeFi/Earn: ~$${plan.nonDirectHoldings.defiFiatValue} · Perps: ~$${plan.nonDirectHoldings.perpsEquityUsd} · NFTs: ${plan.nonDirectHoldings.nftCount}. Please withdraw them to your wallet balance first.`}
                  </SizableText>
                </YStack>
              ) : null}

              {/* Empty assets state */}
              {plan.chains.length === 0 ? (
                <YStack py="$8" alignItems="center" gap="$2">
                  <Icon name="CheckRadioSolid" size="$8" color="$iconSuccess" />
                  <SizableText size="$headingSm">
                    {isZh
                      ? '未发现可转移的链上代币余额'
                      : 'No Transferable Token Balances Found'}
                  </SizableText>
                  <SizableText
                    size="$bodyMd"
                    color="$textSubdued"
                    textAlign="center"
                  >
                    {isZh
                      ? '当前 Keyless 钱包内已无可转移余额，你可以安全切换至新钱包。'
                      : 'Your Keyless wallet has no remaining transferable balances.'}
                  </SizableText>
                </YStack>
              ) : (
                plan.chains.map((chain) => (
                  <YStack
                    key={chain.groupKey}
                    p="$3.5"
                    borderRadius="$3"
                    bg="$bgSubdued"
                    borderWidth={1}
                    borderColor="$border"
                    gap="$2.5"
                    testID={`keyless-migration-chain-${chain.networkId}`}
                  >
                    <XStack
                      alignItems="center"
                      justifyContent="space-between"
                      gap="$2"
                    >
                      <YStack flex={1}>
                        <SizableText size="$bodyLgMedium">
                          {chain.networkName}
                        </SizableText>
                        <SizableText size="$bodySm" color="$textSubdued">
                          {chain.sourceAccountName}
                        </SizableText>
                      </YStack>
                      {(() => {
                        if (chain.unsupportedTarget) {
                          return (
                            <Badge badgeType="critical" badgeSize="sm">
                              {isZh ? '目标钱包不支持' : 'Unsupported Target'}
                            </Badge>
                          );
                        }
                        if (chain.insufficientGas) {
                          return (
                            <Badge badgeType="warning" badgeSize="sm">
                              {isZh ? 'Gas 不足' : 'Insufficient Gas'}
                            </Badge>
                          );
                        }
                        if (chain.usesSubsidy) {
                          return (
                            <Badge badgeType="success" badgeSize="sm">
                              {isZh ? '已启用迁移补贴' : 'Gas Subsidized'}
                            </Badge>
                          );
                        }
                        return (
                          <Badge badgeType="default" badgeSize="sm">
                            {isZh ? '就绪' : 'Ready'}
                          </Badge>
                        );
                      })()}
                    </XStack>

                    {chain.items.map((item) => (
                      <XStack
                        key={item.id}
                        alignItems="center"
                        justifyContent="space-between"
                        py="$1"
                      >
                        <YStack flex={1}>
                          <XStack alignItems="center" gap="$1.5">
                            <SizableText size="$bodyMdMedium">
                              {item.symbol}
                            </SizableText>
                            <Badge badgeType="default" badgeSize="sm">
                              {item.isNativeMaxSweep ? 'Max' : '100%'}
                            </Badge>
                            {item.payer === 'gasAccount' ||
                            item.usesTronEnergySubsidy ? (
                              <Badge badgeType="success" badgeSize="sm">
                                {isZh ? '免 Gas 补贴' : 'Sponsored'}
                              </Badge>
                            ) : null}
                          </XStack>
                          <SizableText size="$bodySm" color="$textSubdued">
                            {(() => {
                              if (
                                item.status ===
                                EKeylessMigrationItemStatus.InsufficientGas
                              ) {
                                return isZh
                                  ? '原生 Gas 不足，需补充微量 Gas'
                                  : 'Insufficient native gas';
                              }
                              if (
                                item.status ===
                                EKeylessMigrationItemStatus.UnsupportedTarget
                              ) {
                                return isZh
                                  ? '目标钱包不支持此网络'
                                  : 'Target wallet does not support this chain';
                              }
                              return isZh
                                ? `预估手续费：${item.estimatedFeeNative ?? '0'} ${item.estimatedFeeSymbol ?? ''}`
                                : `Est. fee: ${item.estimatedFeeNative ?? '0'} ${item.estimatedFeeSymbol ?? ''}`;
                            })()}
                          </SizableText>
                        </YStack>
                        <YStack alignItems="flex-end">
                          <SizableText size="$bodyMdMedium">
                            {item.balanceParsed}
                          </SizableText>
                          <SizableText size="$bodySm" color="$textSubdued">
                            ${item.fiatValue}
                          </SizableText>
                        </YStack>
                      </XStack>
                    ))}

                    {/* Controlled emergency gas top-up button ONLY for blocked insufficient_gas chains */}
                    {chain.insufficientGas && !chain.unsupportedTarget ? (
                      <XStack
                        pt="$2"
                        borderTopWidth={1}
                        borderTopColor="$borderSubdued"
                        alignItems="center"
                        justifyContent="space-between"
                        gap="$2"
                      >
                        <SizableText
                          size="$bodySm"
                          color="$textCaution"
                          flex={1}
                        >
                          {isZh
                            ? `需约 ${chain.requiredEmergencyNativeGasAmount ?? '0'} ${chain.nativeSymbol} 作为迁出手续费`
                            : `Needs ~${chain.requiredEmergencyNativeGasAmount ?? '0'} ${chain.nativeSymbol} for exit gas`}
                        </SizableText>
                        <Button
                          size="small"
                          variant="secondary"
                          testID={`keyless-emergency-gas-btn-${chain.networkId}`}
                          onPress={() => handleOpenEmergencyGasTopUp(chain)}
                        >
                          {isZh ? '补充微量 Gas' : 'Top Up Minimal Gas'}
                        </Button>
                      </XStack>
                    ) : null}
                  </YStack>
                ))
              )}
            </YStack>
          </ScrollView>
        ) : null}
      </Page.Body>
      {plan && plan.chains.length > 0 ? (
        <Page.Footer>
          <YStack p="$4" gap="$2">
            <Button
              variant="primary"
              size="large"
              disabled={!canExecuteAny || refreshing}
              testID="keyless-migration-confirm-transfer-btn"
              onPress={handleConfirmTransfer}
            >
              {isZh
                ? `确认并一键转出 (${plan.readyItemCount}/${plan.totalItemCount})`
                : `Confirm & Transfer (${plan.readyItemCount}/${plan.totalItemCount})`}
            </Button>
          </YStack>
        </Page.Footer>
      ) : null}
    </Page>
  );
}

export default KeylessMigrationPreviewPage;
