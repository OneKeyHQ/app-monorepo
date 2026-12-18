import { useCallback, useRef, useState } from 'react';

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
import {
  EAccountManagerStacksRoutes,
  type IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IKeylessMigrationAccountOption } from '@onekeyhq/shared/types/keylessMigration';

import { openBatchCreateAccountsForWallet } from './keylessMigrationNavigation';
import { KeylessMigrationStepBar } from './KeylessMigrationStepBar';

import type { RouteProp } from '@react-navigation/native';

type IRouteProp = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationSourceAccounts
>;

export function KeylessMigrationSourceAccountsPage() {
  const intl = useIntl();
  const isZh = intl.locale.toLowerCase().startsWith('zh');
  const navigation = useAppNavigation();
  const route = useRoute<IRouteProp>();
  const { sourceWalletId } = route.params;

  const [accounts, setAccounts] = useState<IKeylessMigrationAccountOption[]>(
    [],
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [openingBatchCreate, setOpeningBatchCreate] = useState(false);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const hasInitializedRef = useRef(false);

  const loadSourceAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const list =
        await backgroundApiProxy.serviceKeylessMigration.getWalletAccountOptions(
          {
            walletId: sourceWalletId,
          },
        );
      const nextList = list ?? [];
      setAccounts(nextList);

      const prevKnown = knownIdsRef.current;
      const newlyCreatedIds = nextList
        .filter((acc) => !prevKnown.has(acc.id))
        .map((acc) => acc.id);
      knownIdsRef.current = new Set(nextList.map((acc) => acc.id));

      if (!hasInitializedRef.current) {
        hasInitializedRef.current = true;
        setSelectedIds(nextList.map((acc) => acc.id));
      } else {
        const validSet = new Set(nextList.map((acc) => acc.id));
        setSelectedIds((prev) => {
          const retained = prev.filter((id) => validSet.has(id));
          const merged = new Set([...retained, ...newlyCreatedIds]);
          return Array.from(merged);
        });
      }
    } finally {
      setLoading(false);
    }
  }, [sourceWalletId]);

  useFocusEffect(
    useCallback(() => {
      void loadSourceAccounts();
    }, [loadSourceAccounts]),
  );

  const toggleAccount = useCallback((accountId: string) => {
    setSelectedIds((prev) =>
      prev.includes(accountId)
        ? prev.filter((id) => id !== accountId)
        : [...prev, accountId],
    );
  }, []);

  const handleOpenBatchCreate = useCallback(async () => {
    if (openingBatchCreate) return;
    setOpeningBatchCreate(true);
    try {
      await openBatchCreateAccountsForWallet({
        navigation,
        walletId: sourceWalletId,
      });
    } catch (error) {
      Toast.error({
        title: isZh ? '打开管理账户失败' : 'Failed to open Manage Accounts',
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setOpeningBatchCreate(false);
    }
  }, [isZh, navigation, openingBatchCreate, sourceWalletId]);

  const handleNext = useCallback(() => {
    if (selectedIds.length === 0) return;
    navigation.push(EAccountManagerStacksRoutes.KeylessMigrationTargetSetup, {
      sourceWalletId,
      sourceIndexedAccountIds: selectedIds,
    });
  }, [navigation, selectedIds, sourceWalletId]);

  return (
    <Page scrollEnabled={false}>
      <Page.Header
        title={isZh ? '选择要导出的账户' : 'Select Source Accounts'}
        headerRight={() => null}
      />
      <KeylessMigrationStepBar currentStep={1} />
      <Page.Body>
        <ScrollView flex={1} contentContainerStyle={{ padding: 20 }}>
          <YStack gap="$4">
            <YStack gap="$1.5">
              <SizableText size="$headingMd">
                {isZh
                  ? '第一步：选择要转出的 Keyless 账户'
                  : 'Step 1: Choose Keyless Accounts to Export'}
              </SizableText>
              <SizableText size="$bodyMd" color="$textSubdued">
                {isZh
                  ? '勾选需要导出资产的账户。如果你之前使用过更多子账户但尚未添加到本地，可点击下方「管理账户」批量创建后再选中。'
                  : 'Select the accounts whose assets you want to migrate. If you previously used additional sub-accounts not yet listed locally, use Manage Accounts to batch create them first.'}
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
                  {isZh ? '暂无可转出账户' : 'No source accounts found'}
                </SizableText>
                <SizableText size="$bodySm" color="$textSubdued">
                  {isZh
                    ? '请点击下方「管理账户 / 批量创建账户」添加账户后再继续。'
                    : 'Tap Manage Accounts below to add accounts before continuing.'}
                </SizableText>
              </YStack>
            ) : null}

            {!loading && accounts.length > 0 ? (
              <YStack gap="$2.5">
                {accounts.map((acc) => {
                  const isSelected = selectedIds.includes(acc.id);
                  const preview = acc.addressPreview
                    ? accountUtils.shortenAddress({
                        address: acc.addressPreview,
                      })
                    : undefined;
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
                      testID={`keyless-migration-source-account-${acc.id}`}
                      onPress={() => toggleAccount(acc.id)}
                    >
                      <YStack flex={1} gap="$0.5" pr="$3">
                        <SizableText size="$bodyLgMedium">
                          {acc.name}
                        </SizableText>
                        {preview ? (
                          <SizableText size="$bodySm" color="$textSubdued">
                            {preview}
                          </SizableText>
                        ) : null}
                      </YStack>
                      <Icon
                        name={isSelected ? 'CheckboxSolid' : 'CheckboxOutline'}
                        color={isSelected ? '$iconActive' : '$iconSubdued'}
                        size="$5"
                      />
                    </XStack>
                  );
                })}
              </YStack>
            ) : null}

            <Button
              variant="secondary"
              size="large"
              icon="ChecklistOutline"
              loading={openingBatchCreate}
              testID="keyless-migration-manage-source-accounts-btn"
              onPress={() => {
                void handleOpenBatchCreate();
              }}
            >
              {isZh
                ? '管理账户 / 批量创建账户'
                : 'Manage / Batch Create Accounts'}
            </Button>
          </YStack>
        </ScrollView>
      </Page.Body>
      <Page.Footer>
        <YStack px="$5" pb="$4" pt="$2">
          <Button
            variant="primary"
            size="large"
            disabled={selectedIds.length === 0 || loading}
            testID="keyless-migration-step1-next-btn"
            onPress={handleNext}
          >
            {isZh
              ? `下一步：选择目标钱包（已选 ${selectedIds.length} 个账户）`
              : `Next: Select Destination Wallet (${selectedIds.length} selected)`}
          </Button>
        </YStack>
      </Page.Footer>
    </Page>
  );
}

export default KeylessMigrationSourceAccountsPage;
