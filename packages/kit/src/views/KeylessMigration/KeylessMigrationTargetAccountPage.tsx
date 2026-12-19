import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useFocusEffect, useRoute } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import {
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
import { useKeylessMigrationProgressAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/keyless';
import {
  EAccountManagerStacksRoutes,
  type IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  EKeylessMigrationPhase,
  type IKeylessMigrationAccountOption,
} from '@onekeyhq/shared/types/keylessMigration';

import { openBatchCreateAccountsForWallet } from './keylessMigrationNavigation';
import { KeylessMigrationStepBar } from './KeylessMigrationStepBar';

import type { RouteProp } from '@react-navigation/native';

type IRouteProp = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationTargetAccount
>;

export function KeylessMigrationTargetAccountPage() {
  const intl = useIntl();
  const isZh = intl.locale.toLowerCase().startsWith('zh');
  const navigation = useAppNavigation();
  const route = useRoute<IRouteProp>();
  const {
    sourceWalletId,
    sourceIndexedAccountIds,
    targetWalletId,
    targetWalletName,
  } = route.params;

  const [progress] = useKeylessMigrationProgressAtom();
  const [accounts, setAccounts] = useState<IKeylessMigrationAccountOption[]>(
    [],
  );
  const [selectedAccountId, setSelectedAccountId] = useState<
    string | undefined
  >(undefined);
  const [loading, setLoading] = useState(true);
  const [openingBatchCreate, setOpeningBatchCreate] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const knownIdsRef = useRef<Set<string>>(new Set());

  const supportsBatchCreate =
    accountUtils.isHdWallet({ walletId: targetWalletId }) ||
    accountUtils.isHwWallet({ walletId: targetWalletId }) ||
    accountUtils.isQrWallet({ walletId: targetWalletId });

  const loadTargetAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const list =
        await backgroundApiProxy.serviceKeylessMigration.getWalletAccountOptions(
          {
            walletId: targetWalletId,
          },
        );
      const nextList = list ?? [];
      setAccounts(nextList);

      const prevKnown = knownIdsRef.current;
      const newlyCreated = nextList.find((acc) => !prevKnown.has(acc.id));
      knownIdsRef.current = new Set(nextList.map((acc) => acc.id));

      if (newlyCreated) {
        setSelectedAccountId(newlyCreated.id);
      } else {
        setSelectedAccountId((prev) =>
          prev && nextList.some((acc) => acc.id === prev)
            ? prev
            : nextList[0]?.id,
        );
      }
    } finally {
      setLoading(false);
    }
  }, [targetWalletId]);

  useFocusEffect(
    useCallback(() => {
      void loadTargetAccounts();
    }, [loadTargetAccounts]),
  );

  useEffect(
    () => () => {
      void backgroundApiProxy.serviceKeylessMigration.cancelScan();
    },
    [],
  );

  const handleOpenBatchCreate = useCallback(async () => {
    if (openingBatchCreate) return;
    setOpeningBatchCreate(true);
    try {
      await openBatchCreateAccountsForWallet({
        navigation,
        walletId: targetWalletId,
      });
    } catch (error) {
      Toast.error({
        title: isZh ? '打开管理账户失败' : 'Failed to open Manage Accounts',
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setOpeningBatchCreate(false);
    }
  }, [isZh, navigation, openingBatchCreate, targetWalletId]);

  const selectedAccount = accounts.find((a) => a.id === selectedAccountId);

  const handleStartScan = useCallback(async () => {
    if (!selectedAccount || isScanning) return;
    setIsScanning(true);
    try {
      const targetIndexedAccountId = selectedAccount.isIndexedAccount
        ? selectedAccount.id
        : undefined;
      const scanResult =
        await backgroundApiProxy.serviceKeylessMigration.scanSourceWalletAssets(
          {
            sourceWalletId,
            sourceIndexedAccountIds,
          },
        );
      const plan =
        await backgroundApiProxy.serviceKeylessMigration.buildMigrationPlan({
          sourceWalletId,
          sourceWalletName: scanResult.sourceWalletName,
          sourceAssets: scanResult.assets,
          targetWalletId,
          targetIndexedAccountId,
          nonDirectHoldings: scanResult.nonDirectHoldings,
        });
      navigation.push(EAccountManagerStacksRoutes.KeylessMigrationPreview, {
        sourceWalletId,
        sourceIndexedAccountIds,
        targetWalletId,
        targetIndexedAccountId:
          targetIndexedAccountId ?? plan.targetIndexedAccountId,
        planId: plan.planId,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.toLowerCase().includes('cancelled')) {
        Toast.error({
          title: isZh ? '扫描失败' : 'Scan failed',
          message,
        });
      }
    } finally {
      setIsScanning(false);
    }
  }, [
    isScanning,
    isZh,
    navigation,
    selectedAccount,
    sourceIndexedAccountIds,
    sourceWalletId,
    targetWalletId,
  ]);

  const scanProgressText = useMemo(() => {
    if (progress.phase !== EKeylessMigrationPhase.Scanning) {
      return isZh
        ? '正在准备全链资产扫描...'
        : 'Preparing multi-chain asset scan...';
    }
    const base = isZh
      ? `正在扫描链上资产 (${progress.scanScannedCount}/${progress.scanTotalCount})`
      : `Scanning on-chain assets (${progress.scanScannedCount}/${progress.scanTotalCount})`;
    return progress.scanCurrentNetworkName
      ? `${base} · ${progress.scanCurrentNetworkName}`
      : base;
  }, [
    isZh,
    progress.phase,
    progress.scanCurrentNetworkName,
    progress.scanScannedCount,
    progress.scanTotalCount,
  ]);

  const displayWalletName =
    targetWalletName || (isZh ? '目标钱包' : 'destination wallet');

  return (
    <Page scrollEnabled={false}>
      <Page.Header
        title={isZh ? '选择接收账户' : 'Select Receiving Account'}
        headerRight={() => null}
      />
      <KeylessMigrationStepBar currentStep={3} />
      <Page.Body>
        {isScanning ? (
          <YStack
            flex={1}
            alignItems="center"
            justifyContent="center"
            px="$6"
            gap="$4"
            testID="keyless-migration-scanning-view"
          >
            <Spinner size="large" />
            <SizableText size="$headingMd" textAlign="center">
              {isZh ? '正在扫描可转移资产' : 'Scanning Transferable Assets'}
            </SizableText>
            <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
              {scanProgressText}
            </SizableText>
            <Button
              variant="secondary"
              mt="$2"
              testID="keyless-migration-cancel-scan-btn"
              onPress={() => {
                void backgroundApiProxy.serviceKeylessMigration.cancelScan();
                setIsScanning(false);
              }}
            >
              {isZh ? '取消扫描' : 'Cancel Scan'}
            </Button>
          </YStack>
        ) : (
          <ScrollView flex={1} contentContainerStyle={{ padding: 20 }}>
            <YStack gap="$4">
              <YStack gap="$1.5">
                <SizableText size="$headingMd">
                  {isZh
                    ? `第三步：选择 ${displayWalletName} 下的接收账户`
                    : `Step 3: Choose Receiving Account in ${displayWalletName}`}
                </SizableText>
                <SizableText size="$bodyMd" color="$textSubdued">
                  {isZh
                    ? '选择该钱包下的某一个账户接收转出资产，也支持批量创建新账户。此步仅选择账户，若缺少对应链地址将在扫链后引导创建。'
                    : 'Choose one account in this wallet to receive all migrated assets. Missing chain addresses will be created after asset scanning.'}
                </SizableText>
              </YStack>

              {loading ? (
                <YStack py="$8" alignItems="center">
                  <Spinner size="large" />
                </YStack>
              ) : null}

              {!loading && accounts.length === 0 ? (
                <YStack
                  p="$4"
                  borderRadius="$3"
                  bg="$bgSubdued"
                  borderWidth={1}
                  borderColor="$border"
                  gap="$1.5"
                >
                  <SizableText size="$bodyMdMedium">
                    {isZh ? '该钱包暂无可用账户' : 'No accounts in this wallet'}
                  </SizableText>
                  <SizableText size="$bodySm" color="$textSubdued">
                    {isZh
                      ? '请先点击下方「管理账户 / 批量创建账户」创建接收账户。'
                      : 'Tap Manage Accounts below to create a receiving account.'}
                  </SizableText>
                </YStack>
              ) : null}

              {!loading && accounts.length > 0 ? (
                <YStack gap="$2.5">
                  {accounts.map((acc) => {
                    const isSelected = acc.id === selectedAccountId;
                    let countText = isZh
                      ? '缺失链地址将在扫链后引导创建'
                      : 'Missing chain addresses will be created after scan';
                    if (typeof acc.existingNetworkCount === 'number') {
                      countText = isZh
                        ? `当前已有 ${acc.existingNetworkCount} 条链地址（缺失链将在扫链后引导创建）`
                        : `${acc.existingNetworkCount} chain address(es) ready (missing chains will be created after scan)`;
                    }
                    return (
                      <XStack
                        key={acc.id}
                        p="$3.5"
                        borderRadius="$3"
                        borderWidth={1.5}
                        borderColor={isSelected ? '$borderActive' : '$border'}
                        bg={isSelected ? '$bgActive' : '$bgSubdued'}
                        alignItems="center"
                        justifyContent="space-between"
                        pressStyle={{ opacity: 0.85 }}
                        testID={`keyless-migration-target-account-${acc.id}`}
                        onPress={() => setSelectedAccountId(acc.id)}
                      >
                        <YStack flex={1} gap="$0.5" pr="$3">
                          <SizableText size="$bodyLgMedium">
                            {acc.name}
                          </SizableText>
                          <SizableText size="$bodySm" color="$textSubdued">
                            {countText}
                          </SizableText>
                        </YStack>
                        {isSelected ? (
                          <Icon
                            name="CheckRadioSolid"
                            color="$iconActive"
                            size="$5"
                          />
                        ) : null}
                      </XStack>
                    );
                  })}
                </YStack>
              ) : null}

              {supportsBatchCreate ? (
                <Button
                  variant="secondary"
                  size="large"
                  icon="ChecklistOutline"
                  loading={openingBatchCreate}
                  testID="keyless-migration-manage-target-accounts-btn"
                  onPress={() => {
                    void handleOpenBatchCreate();
                  }}
                >
                  {isZh
                    ? '管理账户 / 批量创建账户'
                    : 'Manage / Batch Create Accounts'}
                </Button>
              ) : null}
            </YStack>
          </ScrollView>
        )}
      </Page.Body>
      {!isScanning ? (
        <Page.Footer>
          <YStack px="$5" pb="$4" pt="$2">
            <Button
              variant="primary"
              size="large"
              disabled={!selectedAccount || loading}
              testID="keyless-migration-start-scan-btn"
              onPress={() => {
                void handleStartScan();
              }}
            >
              {isZh ? '开始扫描可转移资产' : 'Start Scanning Assets'}
            </Button>
          </YStack>
        </Page.Footer>
      ) : null}
    </Page>
  );
}

export default KeylessMigrationTargetAccountPage;
