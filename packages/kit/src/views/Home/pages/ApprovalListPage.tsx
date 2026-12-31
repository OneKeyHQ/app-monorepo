import { memo, useCallback, useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Empty,
  IconButton,
  NavBackButton,
  Page,
  ScrollView,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
  useMedia,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import { getNetworksSupportBulkRevokeApproval } from '@onekeyhq/shared/src/config/presetNetworks';
import {
  POLLING_DEBOUNCE_INTERVAL,
  POLLING_INTERVAL_FOR_APPROVAL,
} from '@onekeyhq/shared/src/consts/walletConsts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EModalApprovalManagementRoutes } from '@onekeyhq/shared/src/routes/approvalManagement';
import type {
  ETabHomeRoutes,
  ITabHomeParamList,
} from '@onekeyhq/shared/src/routes/tabHome';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import approvalUtils from '@onekeyhq/shared/src/utils/approvalUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IContractApproval } from '@onekeyhq/shared/types/approval';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '../../../components/AccountSelector';
import ApprovalListView from '../../../components/ApprovalListView';
import Eip7702DelegationList, {
  ApprovalTypeSegment,
  EApprovalListType,
} from '../../../components/ApprovalListView/Eip7702DelegationList';
import RevokeSuggestionPill from '../../../components/ApprovalListView/RevokeSuggestionPill';
import { useApprovalListRequest } from '../../../components/ApprovalListView/useApprovalListRequest';
import { useMarkApprovalsReviewed } from '../../../components/ApprovalListView/useMarkApprovalsReviewed';
import { ListItem } from '../../../components/ListItem';
import { TabPageHeader } from '../../../components/TabPageHeader';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useAppRoute } from '../../../hooks/useAppRoute';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';
import {
  ProviderJotaiContextApprovalList,
  useApprovalListActions,
  useApprovalListAtom,
  useApprovalListContextData,
  useApprovalListStateAtom,
  useContractMapAtom,
  useTokenMapAtom,
} from '../../../states/jotai/contexts/approvalList';

import type { LayoutChangeEvent } from 'react-native';

const networksSupportBulkRevokeApproval =
  getNetworksSupportBulkRevokeApproval();

function ApprovalListBar() {
  const navigation = useAppNavigation();
  const media = useMedia();

  const handleBackPress = useCallback(() => {
    navigation.pop();
  }, [navigation]);

  const customHeaderLeft = useMemo(
    () => (
      <XStack gap="$3" ai="center">
        <NavBackButton onPress={handleBackPress} />
      </XStack>
    ),
    [handleBackPress],
  );

  if (media.gtMd) {
    return (
      <TabPageHeader
        sceneName={EAccountSelectorSceneName.home}
        tabRoute={ETabRoutes.SubPage}
        customHeaderLeftItems={customHeaderLeft}
      />
    );
  }

  return null;
}

function ApprovalListSkeletonItem({ tableLayout }: { tableLayout?: boolean }) {
  if (tableLayout) {
    return (
      <ListItem>
        <XStack alignItems="center" gap="$3" flexGrow={1} flexBasis={0}>
          <Skeleton w="$10" h="$10" radius="round" />
          <YStack flex={1} gap="$2">
            <Skeleton.BodyLg />
            <Skeleton.BodyMd />
          </YStack>
        </XStack>
        <Stack flexGrow={1} flexBasis={0}>
          <Skeleton.BodyMd />
        </Stack>
        <Stack flexGrow={1} flexBasis={0}>
          <Skeleton.BodyMd />
        </Stack>
        <Stack flexGrow={1} flexBasis={0} alignItems="flex-end">
          <Skeleton.BodyMd />
        </Stack>
      </ListItem>
    );
  }

  return (
    <ListItem>
      <XStack alignItems="center" gap="$3" flex={1}>
        <Skeleton w="$10" h="$10" radius="round" />
        <YStack flex={1} gap="$2">
          <Skeleton.BodyLg />
          <Skeleton.BodyMd />
        </YStack>
      </XStack>
      <Stack alignItems="flex-end">
        <Skeleton.BodyLg />
      </Stack>
    </ListItem>
  );
}

function ApprovalListSkeleton({ tableLayout }: { tableLayout?: boolean }) {
  return (
    <YStack>
      {tableLayout ? (
        <ListItem>
          <Stack flexGrow={1} flexBasis={0}>
            <Skeleton.BodyMd />
          </Stack>
          <Stack flexGrow={1} flexBasis={0}>
            <Skeleton.BodyMd />
          </Stack>
          <Stack flexGrow={1} flexBasis={0}>
            <Skeleton.BodyMd />
          </Stack>
          <Stack flexGrow={1} flexBasis={0} alignItems="flex-end">
            <Skeleton.BodyMd />
          </Stack>
        </ListItem>
      ) : null}
      {Array.from({ length: 5 }).map((_, i) => (
        <ApprovalListSkeletonItem key={i} tableLayout={tableLayout} />
      ))}
    </YStack>
  );
}

function ApprovalListPageContent() {
  const route = useAppRoute<
    ITabHomeParamList,
    ETabHomeRoutes.TabHomeApprovalList
  >();
  const {
    accountId: paramAccountId,
    networkId: paramNetworkId,
    walletId: paramWalletId,
    indexedAccountId: paramIndexedAccountId,
  } = route.params ?? {};

  const {
    activeAccount: { account, network, wallet },
  } = useActiveAccount({ num: 0 });

  const accountId = paramAccountId ?? account?.id;
  const networkId = paramNetworkId ?? network?.id;
  const walletId = paramWalletId ?? wallet?.id;
  const indexedAccountId = paramIndexedAccountId ?? account?.indexedAccountId;

  useMarkApprovalsReviewed(accountId, networkId, indexedAccountId);

  const intl = useIntl();
  const media = useMedia();
  const [nativeContentWidth, setNativeContentWidth] = useState(0);
  const handleNativeLayout = useCallback((event: LayoutChangeEvent) => {
    setNativeContentWidth(event.nativeEvent.layout.width);
  }, []);
  const tableLayout = platformEnv.isNative
    ? nativeContentWidth >= 768
    : !!media.gtLg;
  const navigation = useAppNavigation();
  const tabBarHeight = useScrollContentTabBarOffset();

  const { store } = useApprovalListContextData();
  const approvalListActions = useApprovalListActions();
  const [{ approvals, delegations }] = useApprovalListAtom();
  const [{ tokenMap }] = useTokenMapAtom();
  const [{ contractMap }] = useContractMapAtom();
  const [approvalListState] = useApprovalListStateAtom();

  const [listType, setListType] = useState(EApprovalListType.TokenApprovals);
  const showTypeSegment = delegations.length > 0;
  const isEip7702List =
    showTypeSegment && listType === EApprovalListType.Eip7702;

  const { result: isBulkRevokeApprovalEnabled } = usePromiseResult(async () => {
    if (!networkId) return undefined;

    let supported = false;

    if (networkUtils.isAllNetwork({ networkId })) {
      if (accountUtils.isOthersAccount({ accountId })) {
        try {
          const dbAccount =
            await backgroundApiProxy.serviceAccount.getDBAccount({
              accountId: accountId ?? '',
            });
          supported = approvalUtils.isStandaloneAccountApprovalSupported({
            createAtNetwork: dbAccount?.createAtNetwork,
          });
        } catch {
          supported = false;
        }
      } else {
        supported = true;
      }
    } else {
      supported = networksSupportBulkRevokeApproval[networkId] ?? false;
    }

    return supported;
  }, [networkId, accountId]);

  const request = useApprovalListRequest(
    `${accountId}:${networkId}:${indexedAccountId}`,
  );
  useEffect(() => {
    approvalListActions.current.updateApprovalList({ data: [] });
    approvalListActions.current.updateApprovalListState({ initialized: false });
  }, [accountId, networkId, indexedAccountId, approvalListActions]);

  const { run } = usePromiseResult(
    async () => {
      request.current += 1;
      const sequence = request.current;
      if (!accountId || !networkId) return;
      if (isBulkRevokeApprovalEnabled !== true) return;

      approvalListActions.current.updateApprovalListState({
        isRefreshing: true,
      });

      try {
        const resp =
          await backgroundApiProxy.serviceApproval.fetchAccountApprovals({
            accountId: accountId ?? '',
            networkId: networkId ?? '',
            indexedAccountId,
          });

        if (sequence !== request.current) return;
        approvalListActions.current.updateApprovalList({
          delegations: resp.delegations,
          data: resp.contractApprovals,
        });
        approvalListActions.current.updateTokenMap({ data: resp.tokenMap });
        approvalListActions.current.updateContractMap({
          data: resp.contractMap,
        });
      } finally {
        if (sequence === request.current)
          approvalListActions.current.updateApprovalListState({
            isRefreshing: false,
            initialized: true,
          });
      }
    },
    [
      accountId,
      networkId,
      indexedAccountId,
      approvalListActions,
      isBulkRevokeApprovalEnabled,
      request,
    ],
    {
      debounced: POLLING_DEBOUNCE_INTERVAL,
      pollingInterval: POLLING_INTERVAL_FOR_APPROVAL,
    },
  );

  useEffect(() => {
    const refreshAnyway = () => {
      void run({ alwaysSetState: true });
    };

    appEventBus.on(EAppEventBusNames.RefreshApprovalList, refreshAnyway);
    return () => {
      appEventBus.off(EAppEventBusNames.RefreshApprovalList, refreshAnyway);
    };
  }, [run]);

  const handleOnManage = useCallback(() => {
    navigation.pushModal(EModalRoutes.ApprovalManagementModal, {
      screen: EModalApprovalManagementRoutes.ApprovalList,
      params: {
        walletId: walletId ?? '',
        accountId: accountId ?? '',
        networkId: networkId ?? '',
        indexedAccountId,
        isBulkRevokeMode: true,
        approvals,
        tokenMap,
        contractMap,
      },
    });
  }, [
    navigation,
    walletId,
    accountId,
    networkId,
    indexedAccountId,
    approvals,
    tokenMap,
    contractMap,
  ]);

  const handleApprovalOnPress = useCallback(
    (approval: IContractApproval) => {
      navigation.pushModal(EModalRoutes.ApprovalManagementModal, {
        screen: EModalApprovalManagementRoutes.ApprovalDetails,
        params: {
          approval,
          tokenMap,
          contractMap,
        },
      });
    },
    [navigation, tokenMap, contractMap],
  );

  const pageTitle = intl.formatMessage({
    id: ETranslations.global_approval_list,
  });

  const isWatchingWallet = accountUtils.isWatchingWallet({
    walletId: walletId ?? '',
  });

  const renderManageButton = useCallback(() => {
    return (
      <IconButton
        testID="home-render-manage-button-icon-btn"
        title={intl.formatMessage({
          id: ETranslations.wallet_approval_manage_title,
        })}
        variant="tertiary"
        icon="SliderHorOutline"
        onPress={handleOnManage}
      />
    );
  }, [intl, handleOnManage]);

  const renderTokenActions = useCallback(
    () =>
      isEip7702List ? null : (
        <XStack alignItems="center" gap="$2">
          {isWatchingWallet || isBulkRevokeApprovalEnabled !== true ? null : (
            <RevokeSuggestionPill
              accountId={accountId ?? ''}
              networkId={networkId ?? ''}
              indexedAccountId={indexedAccountId}
              riskyDelegationsCount={
                delegations.filter((d) => !!d.riskReason).length
              }
              onViewDelegations={() => setListType(EApprovalListType.Eip7702)}
            />
          )}
          {renderManageButton()}
        </XStack>
      ),
    [
      isEip7702List,
      isWatchingWallet,
      isBulkRevokeApprovalEnabled,
      accountId,
      networkId,
      indexedAccountId,
      delegations,
      renderManageButton,
    ],
  );
  // The navigator mounts headerRight outside the page's approval list provider.
  const renderHeaderRight = useCallback(
    () => (
      <ProviderJotaiContextApprovalList store={store}>
        {renderTokenActions()}
      </ProviderJotaiContextApprovalList>
    ),
    [store, renderTokenActions],
  );
  return (
    <Page>
      {media.gtMd ? null : (
        <Page.Header
          headerShown
          title={pageTitle}
          headerTitle={pageTitle}
          headerRight={renderHeaderRight}
        />
      )}
      <ApprovalListBar />
      <Page.Body>
        <Page.Container
          padded={false}
          flex={1}
          onLayout={platformEnv.isNative ? handleNativeLayout : undefined}
        >
          {media.gtMd ? (
            <XStack
              justifyContent="space-between"
              alignItems="center"
              px="$pagePadding"
              mt="$8"
              mb="$3"
            >
              <SizableText size="$heading2xl">{pageTitle}</SizableText>
              {renderTokenActions()}
            </XStack>
          ) : null}
          {showTypeSegment ? (
            <XStack px="$pagePadding" pb="$3">
              <ApprovalTypeSegment
                fullWidth={!media.gtMd}
                value={listType}
                onChange={setListType}
                delegations={delegations}
              />
            </XStack>
          ) : null}
          {isEip7702List ? (
            <ScrollView>
              <Eip7702DelegationList
                key={`${accountId}:${networkId}`}
                delegations={delegations}
                tableLayout={tableLayout}
              />
            </ScrollView>
          ) : null}
          {!isEip7702List && isBulkRevokeApprovalEnabled === false ? (
            <Empty
              testID="Wallet-Approval-Unsupported-Empty"
              title={intl.formatMessage({
                id: ETranslations.approval_not_supported,
              })}
            />
          ) : null}
          {!isEip7702List &&
          isBulkRevokeApprovalEnabled !== false &&
          (isBulkRevokeApprovalEnabled !== true ||
            !approvalListState.initialized) ? (
            <ApprovalListSkeleton tableLayout={tableLayout} />
          ) : null}
          {!isEip7702List &&
          isBulkRevokeApprovalEnabled === true &&
          approvalListState.initialized ? (
            <ApprovalListView
              withHeader
              searchDisabled
              selectDisabled
              filterByNetworkDisabled
              accountId={accountId ?? ''}
              networkId={networkId ?? ''}
              indexedAccountId={indexedAccountId}
              onPress={handleApprovalOnPress}
              listViewStyleProps={{
                contentContainerStyle: {
                  pb: tabBarHeight,
                  ...(platformEnv.isDesktop && approvals.length === 0
                    ? { flexGrow: 1, justifyContent: 'center' }
                    : {}),
                },
              }}
              tableLayout={tableLayout}
            />
          ) : null}
        </Page.Container>
      </Page.Body>
    </Page>
  );
}

function ApprovalListPage() {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
      enabledNum={[0]}
    >
      <ProviderJotaiContextApprovalList>
        <ApprovalListPageContent />
      </ProviderJotaiContextApprovalList>
    </AccountSelectorProviderMirror>
  );
}

export default memo(ApprovalListPage);
