import { useCallback, useRef, useState } from 'react';

import { useFocusEffect, useRoute } from '@react-navigation/native';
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
import { getManualBackupMnemonic } from '@onekeyhq/kit/src/components/WalletBackup/getManualBackupMnemonic';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  EAccountManagerStacksRoutes,
  EOnboardingPagesV2,
  EOnboardingV2Routes,
  ERootRoutes,
  type IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { ensureSensitiveTextEncoded } from '@onekeyhq/shared/src/utils/sensitiveTextUtils';

import { KeylessMigrationStepBar } from './KeylessMigrationStepBar';

import type { RouteProp } from '@react-navigation/native';

type IRouteProp = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationTargetSetup
>;

function isEligibleTargetWallet(wallet: IDBWallet): boolean {
  if (!wallet?.id) return false;
  if (wallet.deprecated) return false;
  if (accountUtils.isKeylessWallet({ walletId: wallet.id })) return false;
  if (accountUtils.isBotWallet({ walletId: wallet.id })) return false;
  if (accountUtils.isOthersWallet({ walletId: wallet.id })) return false;
  return (
    accountUtils.isHdWallet({ walletId: wallet.id }) ||
    accountUtils.isHwWallet({ walletId: wallet.id }) ||
    accountUtils.isQrWallet({ walletId: wallet.id })
  );
}

function isUnbackedSoftwareWallet(wallet: IDBWallet | undefined): boolean {
  if (!wallet?.id) return false;
  return accountUtils.isHdWallet({ walletId: wallet.id }) && !wallet.backuped;
}

function isWalletSelectable(wallet: IDBWallet | undefined): boolean {
  if (!wallet?.id) return false;
  return !isUnbackedSoftwareWallet(wallet);
}

export function KeylessMigrationTargetSetupPage() {
  const intl = useIntl();
  const isZh = intl.locale.toLowerCase().startsWith('zh');
  const navigation = useAppNavigation();
  const route = useRoute<IRouteProp>();
  const { sourceWalletId, sourceIndexedAccountIds } = route.params;

  const [eligibleWallets, setEligibleWallets] = useState<IDBWallet[]>([]);
  const [selectedWalletId, setSelectedWalletId] = useState<string | undefined>(
    undefined,
  );
  const [loadingWallets, setLoadingWallets] = useState(true);
  const [backingUpWalletId, setBackingUpWalletId] = useState<
    string | undefined
  >(undefined);
  const knownWalletIdsRef = useRef<Set<string>>(new Set());

  const loadWallets = useCallback(async () => {
    setLoadingWallets(true);
    try {
      const wallets =
        await backgroundApiProxy.serviceKeylessMigration.getEligibleTargetWallets();
      const filtered = (wallets ?? []).filter(isEligibleTargetWallet);
      setEligibleWallets(filtered);

      const prevIds = knownWalletIdsRef.current;
      const newlyAdded = filtered.find(
        (w) => !prevIds.has(w.id) && isWalletSelectable(w),
      );
      knownWalletIdsRef.current = new Set(filtered.map((w) => w.id));

      if (newlyAdded) {
        setSelectedWalletId(newlyAdded.id);
      } else {
        setSelectedWalletId((prev) => {
          const existing = filtered.find((w) => w.id === prev);
          if (existing && isWalletSelectable(existing)) {
            return existing.id;
          }
          return filtered.find((w) => isWalletSelectable(w))?.id;
        });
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

  const openOnboarding = useCallback(() => {
    navigation.navigate(ERootRoutes.Onboarding, {
      screen: EOnboardingV2Routes.OnboardingV2,
      params: {
        screen: EOnboardingPagesV2.GetStarted,
      },
    });
  }, [navigation]);

  const handleBackupWallet = useCallback(
    async (wallet: IDBWallet) => {
      if (backingUpWalletId) return;
      setBackingUpWalletId(wallet.id);
      try {
        const result = await getManualBackupMnemonic(wallet.id, intl);
        if (!result) return;
        const { mnemonic } = result;
        if (mnemonic) ensureSensitiveTextEncoded(mnemonic);
        navigation.navigate(ERootRoutes.Onboarding, {
          screen: EOnboardingV2Routes.OnboardingV2,
          params: {
            screen: EOnboardingPagesV2.BackupWalletReminder,
            params: {
              walletId: wallet.id,
              isWalletBackedUp: Boolean(wallet.backuped),
              mnemonic,
            },
          },
        });
      } catch (error) {
        Toast.error({
          title: isZh ? '无法打开备份流程' : 'Failed to start backup',
          message: error instanceof Error ? error.message : String(error),
        });
      } finally {
        setBackingUpWalletId(undefined);
      }
    },
    [backingUpWalletId, intl, isZh, navigation],
  );

  const selectedWallet = eligibleWallets.find((w) => w.id === selectedWalletId);
  const canProceed = isWalletSelectable(selectedWallet);

  const handleNext = useCallback(() => {
    if (!selectedWallet || !isWalletSelectable(selectedWallet)) return;
    navigation.push(EAccountManagerStacksRoutes.KeylessMigrationTargetAccount, {
      sourceWalletId,
      sourceIndexedAccountIds,
      targetWalletId: selectedWallet.id,
      targetWalletName: selectedWallet.name,
    });
  }, [navigation, selectedWallet, sourceIndexedAccountIds, sourceWalletId]);

  return (
    <Page scrollEnabled={false}>
      <Page.Header
        title={isZh ? '选择目标钱包' : 'Select Destination Wallet'}
        headerRight={() => null}
      />
      <KeylessMigrationStepBar currentStep={2} />
      <Page.Body>
        <ScrollView flex={1} contentContainerStyle={{ padding: 20 }}>
          <YStack gap="$4">
            <YStack gap="$1.5">
              <SizableText size="$headingMd">
                {isZh
                  ? '第二步：选择接收资产的目标钱包'
                  : 'Step 2: Choose Destination Wallet'}
              </SizableText>
              <SizableText size="$bodyMd" color="$textSubdued">
                {isZh
                  ? '软件钱包必须先完成助记词备份才可选中。若暂无合适钱包，可前往添加钱包页面创建、导入或连接硬件钱包后返回。'
                  : 'Software wallets must be backed up before they can receive assets. If needed, add or create a wallet via onboarding and return here.'}
              </SizableText>
            </YStack>

            {loadingWallets ? (
              <YStack py="$8" alignItems="center">
                <Spinner size="large" />
              </YStack>
            ) : null}

            {!loadingWallets && eligibleWallets.length === 0 ? (
              <YStack
                p="$4"
                borderRadius="$3"
                bg="$bgSubdued"
                borderWidth={1}
                borderColor="$border"
                gap="$1.5"
                testID="keyless-migration-empty-target-wallets"
              >
                <SizableText size="$bodyMdMedium">
                  {isZh
                    ? '当前本地暂无可用目标钱包'
                    : 'No eligible destination wallet found'}
                </SizableText>
                <SizableText size="$bodySm" color="$textSubdued">
                  {isZh
                    ? '请点击下方按钮前往添加钱包（创建新软件钱包、导入已有钱包或连接硬件钱包）。'
                    : 'Tap the button below to create, import, or connect a hardware wallet.'}
                </SizableText>
              </YStack>
            ) : null}

            {!loadingWallets && eligibleWallets.length > 0 ? (
              <YStack gap="$2.5">
                {eligibleWallets.map((wallet) => {
                  const unbacked = isUnbackedSoftwareWallet(wallet);
                  const isSelected =
                    wallet.id === selectedWalletId && !unbacked;
                  const isHw = accountUtils.isHwWallet({
                    walletId: wallet.id,
                  });
                  const isQr = accountUtils.isQrWallet({
                    walletId: wallet.id,
                  });

                  let badgeLabel = isZh ? '已备份' : 'Backed up';
                  let badgeType: 'warning' | 'success' | 'default' = 'success';
                  if (unbacked) {
                    badgeLabel = isZh ? '未备份' : 'Not backed up';
                    badgeType = 'warning';
                  } else if (isHw) {
                    badgeLabel = isZh ? '硬件钱包' : 'Hardware';
                    badgeType = 'success';
                  } else if (isQr) {
                    badgeLabel = isZh ? 'QR 钱包' : 'QR Wallet';
                    badgeType = 'success';
                  }

                  let subtitle = isZh ? '软件钱包' : 'Software Wallet';
                  if (unbacked) {
                    subtitle = isZh
                      ? '请先备份助记词才可作为目标钱包'
                      : 'Back up recovery phrase before selecting as destination';
                  } else if (isHw) {
                    subtitle = isZh ? '硬件钱包' : 'Hardware Wallet';
                  } else if (isQr) {
                    subtitle = isZh ? 'QR 硬件钱包' : 'QR Hardware Wallet';
                  }

                  return (
                    <XStack
                      key={wallet.id}
                      p="$3.5"
                      borderRadius="$3"
                      borderWidth={1.5}
                      borderColor={isSelected ? '$borderActive' : '$border'}
                      bg={isSelected ? '$bgActive' : '$bgSubdued'}
                      opacity={unbacked ? 0.85 : 1}
                      alignItems="center"
                      justifyContent="space-between"
                      pressStyle={unbacked ? undefined : { opacity: 0.85 }}
                      testID={`keyless-migration-target-wallet-${wallet.id}`}
                      onPress={() => {
                        if (unbacked) {
                          Toast.message({
                            title: isZh
                              ? '请先备份该软件钱包的助记词'
                              : 'Please back up this software wallet first',
                          });
                          return;
                        }
                        setSelectedWalletId(wallet.id);
                      }}
                    >
                      <YStack flex={1} gap="$1" pr="$3">
                        <XStack alignItems="center" gap="$2" flexWrap="wrap">
                          <SizableText size="$bodyLgMedium">
                            {wallet.name}
                          </SizableText>
                          <Badge badgeSize="sm" badgeType={badgeType}>
                            {badgeLabel}
                          </Badge>
                        </XStack>
                        <SizableText size="$bodySm" color="$textSubdued">
                          {subtitle}
                        </SizableText>
                      </YStack>

                      {unbacked ? (
                        <Button
                          size="small"
                          variant="secondary"
                          loading={backingUpWalletId === wallet.id}
                          testID={`keyless-migration-backup-wallet-${wallet.id}`}
                          onPress={() => {
                            void handleBackupWallet(wallet);
                          }}
                        >
                          {isZh ? '去备份' : 'Back up'}
                        </Button>
                      ) : null}
                      {!unbacked && isSelected ? (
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

            <Button
              variant="secondary"
              size="large"
              icon="PlusCircleOutline"
              testID="keyless-migration-add-wallet-onboarding-btn"
              onPress={openOnboarding}
            >
              {isZh ? '添加 / 创建新钱包' : 'Add / Create New Wallet'}
            </Button>
          </YStack>
        </ScrollView>
      </Page.Body>
      <Page.Footer>
        <YStack px="$5" pb="$4" pt="$2">
          <Button
            variant="primary"
            size="large"
            disabled={!canProceed || loadingWallets}
            testID="keyless-migration-step2-next-btn"
            onPress={handleNext}
          >
            {isZh ? '下一步：选择接收账户' : 'Next: Select Receiving Account'}
          </Button>
        </YStack>
      </Page.Footer>
    </Page>
  );
}

export default KeylessMigrationTargetSetupPage;
