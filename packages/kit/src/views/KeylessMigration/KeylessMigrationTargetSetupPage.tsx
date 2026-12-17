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
  Stack,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { useKeylessMigrationProgressAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/keyless';
import {
  EAccountManagerStacksRoutes,
  EOnboardingPagesV2,
  EOnboardingV2Routes,
  ERootRoutes,
  type IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EKeylessMigrationPhase } from '@onekeyhq/shared/types/keylessMigration';

import type { RouteProp } from '@react-navigation/native';

type IRouteProp = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationTargetSetup
>;

function isEligibleTargetWallet(wallet: IDBWallet): boolean {
  if (!wallet?.id) return false;
  if (wallet.deprecated) return false;
  if (accountUtils.isKeylessWallet({ walletId: wallet.id })) return false;
  if (accountUtils.isWatchingWallet({ walletId: wallet.id })) return false;
  if (accountUtils.isExternalWallet({ walletId: wallet.id })) return false;
  if (accountUtils.isBotWallet({ walletId: wallet.id })) return false;
  if (accountUtils.isOthersWallet({ walletId: wallet.id })) {
    return accountUtils.isImportedWallet({ walletId: wallet.id });
  }
  return (
    accountUtils.isHdWallet({ walletId: wallet.id }) ||
    accountUtils.isHwWallet({ walletId: wallet.id }) ||
    accountUtils.isImportedWallet({ walletId: wallet.id })
  );
}

export function KeylessMigrationTargetSetupPage() {
  const intl = useIntl();
  const isZh = intl.locale.toLowerCase().startsWith('zh');
  const navigation = useAppNavigation();
  const route = useRoute<IRouteProp>();
  const { sourceWalletId } = route.params;

  const [progress] = useKeylessMigrationProgressAtom();
  const [eligibleWallets, setEligibleWallets] = useState<IDBWallet[]>([]);
  const [selectedWalletId, setSelectedWalletId] = useState<string | undefined>(
    undefined,
  );
  const [loadingWallets, setLoadingWallets] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [showAddOptions, setShowAddOptions] = useState(false);
  const knownWalletIdsRef = useRef<Set<string>>(new Set());

  const loadWallets = useCallback(async () => {
    setLoadingWallets(true);
    try {
      const wallets =
        await backgroundApiProxy.serviceKeylessMigration.getEligibleTargetWallets();
      const filtered = (wallets ?? []).filter(isEligibleTargetWallet);
      setEligibleWallets(filtered);

      // Auto-select any newly created/imported/connected wallet upon returning.
      const prevIds = knownWalletIdsRef.current;
      const newlyAdded = filtered.find((w) => !prevIds.has(w.id));
      knownWalletIdsRef.current = new Set(filtered.map((w) => w.id));

      if (newlyAdded) {
        setSelectedWalletId(newlyAdded.id);
      } else {
        setSelectedWalletId((prev) =>
          prev && filtered.some((w) => w.id === prev) ? prev : filtered[0]?.id,
        );
      }
    } finally {
      setLoadingWallets(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadWallets();
    }, [loadWallets]),
  );

  // Cancel any in-flight on-demand scan immediately if user leaves the page.
  useEffect(
    () => () => {
      void backgroundApiProxy.serviceKeylessMigration.cancelScan();
    },
    [],
  );

  const openOnboardingRoute = useCallback(
    (screen: EOnboardingPagesV2) => {
      navigation.navigate(ERootRoutes.Onboarding, {
        screen: EOnboardingV2Routes.OnboardingV2,
        params: {
          screen,
        },
      });
    },
    [navigation],
  );

  const handleStartScan = useCallback(async () => {
    if (!selectedWalletId || isScanning) return;
    setIsScanning(true);
    try {
      const scanResult =
        await backgroundApiProxy.serviceKeylessMigration.scanSourceWalletAssets(
          {
            sourceWalletId,
          },
        );
      const plan =
        await backgroundApiProxy.serviceKeylessMigration.buildMigrationPlan({
          sourceWalletId,
          sourceWalletName: scanResult.sourceWalletName,
          sourceAssets: scanResult.assets,
          targetWalletId: selectedWalletId,
          nonDirectHoldings: scanResult.nonDirectHoldings,
        });
      navigation.push(EAccountManagerStacksRoutes.KeylessMigrationPreview, {
        sourceWalletId,
        targetWalletId: selectedWalletId,
        targetIndexedAccountId: plan.targetIndexedAccountId,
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
  }, [isScanning, isZh, navigation, selectedWalletId, sourceWalletId]);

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

  const renderAddWalletCards = () => (
    <YStack gap="$3" testID="keyless-migration-add-wallet-options">
      <Button
        variant="secondary"
        size="large"
        icon="PlusCircleOutline"
        testID="keyless-migration-create-software-wallet"
        onPress={() => openOnboardingRoute(EOnboardingPagesV2.CreateNewWallet)}
      >
        {isZh ? '创建新软件钱包' : 'Create New Software Wallet'}
      </Button>
      <Button
        variant="secondary"
        size="large"
        icon="DownloadOutline"
        testID="keyless-migration-import-software-wallet"
        onPress={() =>
          openOnboardingRoute(EOnboardingPagesV2.ImportPhraseOrPrivateKey)
        }
      >
        {isZh ? '导入已有软件钱包' : 'Import Existing Wallet'}
      </Button>
      <Button
        variant="secondary"
        size="large"
        icon="HardwareWalletOutline"
        testID="keyless-migration-connect-hardware-wallet"
        onPress={() =>
          openOnboardingRoute(EOnboardingPagesV2.ConnectYourDevice)
        }
      >
        {isZh ? '连接硬件钱包' : 'Connect Hardware Wallet'}
      </Button>
    </YStack>
  );

  return (
    <Page scrollEnabled={false}>
      <Page.Header
        title={isZh ? '一键转移资产' : 'Transfer Assets'}
        headerRight={() => null}
      />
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
                    ? '第一步：选择或准备接收资产的目标钱包'
                    : 'Step 1: Choose or Prepare Destination Wallet'}
                </SizableText>
                <SizableText size="$bodyMd" color="$textSubdued">
                  {isZh
                    ? '为保护私钥安全，Keyless 助记词不会明文导出。请选择一个软件钱包或硬件钱包接收全部资产，确认后将开始按需扫描。'
                    : 'To keep your keys safe, Keyless recovery phrases are never exposed. Choose a software or hardware wallet to receive your assets, then start scanning.'}
                </SizableText>
              </YStack>

              {loadingWallets ? (
                <YStack py="$8" alignItems="center">
                  <Spinner size="large" />
                </YStack>
              ) : null}

              {!loadingWallets && eligibleWallets.length === 0 ? (
                <YStack gap="$3" pt="$2">
                  <SizableText size="$bodyMdMedium">
                    {isZh
                      ? '当前本地暂无其他可用钱包，请先准备一个目标钱包：'
                      : 'No eligible destination wallet found. Set up one first:'}
                  </SizableText>
                  {renderAddWalletCards()}
                </YStack>
              ) : null}

              {!loadingWallets && eligibleWallets.length > 0 ? (
                <YStack gap="$3">
                  <SizableText size="$bodyMdMedium">
                    {isZh ? '选择目标钱包' : 'Select destination wallet'}
                  </SizableText>
                  {eligibleWallets.map((wallet) => {
                    const isSelected = wallet.id === selectedWalletId;
                    const isHw = accountUtils.isHwWallet({
                      walletId: wallet.id,
                    });
                    let walletTypeLabel = isZh ? '软件钱包' : 'Software Wallet';
                    if (isHw) {
                      walletTypeLabel = isZh ? '硬件钱包' : 'Hardware Wallet';
                    }
                    return (
                      <XStack
                        key={wallet.id}
                        p="$3.5"
                        borderRadius="$3"
                        borderWidth={1.5}
                        borderColor={isSelected ? '$borderActive' : '$border'}
                        bg={isSelected ? '$bgActive' : '$bgSubdued'}
                        alignItems="center"
                        justifyContent="space-between"
                        pressStyle={{ opacity: 0.85 }}
                        testID={`keyless-migration-target-wallet-${wallet.id}`}
                        onPress={() => setSelectedWalletId(wallet.id)}
                      >
                        <YStack flex={1} gap="$0.5">
                          <SizableText size="$bodyLgMedium">
                            {wallet.name}
                          </SizableText>
                          <SizableText size="$bodySm" color="$textSubdued">
                            {walletTypeLabel}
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

                  <Stack pt="$2">
                    <Button
                      variant="tertiary"
                      testID="keyless-migration-toggle-add-options-btn"
                      onPress={() => setShowAddOptions((v) => !v)}
                    >
                      {(() => {
                        if (showAddOptions) {
                          return isZh
                            ? '收起新建 / 导入 / 连接钱包'
                            : 'Hide create / import / connect options';
                        }
                        return isZh
                          ? '+ 创建 / 导入 / 连接新钱包'
                          : '+ Create / Import / Connect New Wallet';
                      })()}
                    </Button>
                  </Stack>
                  {showAddOptions ? renderAddWalletCards() : null}
                </YStack>
              ) : null}
            </YStack>
          </ScrollView>
        )}
      </Page.Body>
      {!isScanning && eligibleWallets.length > 0 ? (
        <Page.Footer>
          <YStack p="$4">
            <Button
              variant="primary"
              size="large"
              disabled={!selectedWalletId}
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

export default KeylessMigrationTargetSetupPage;
