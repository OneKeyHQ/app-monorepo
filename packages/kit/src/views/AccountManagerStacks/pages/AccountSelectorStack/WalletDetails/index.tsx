import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { isEqual, noop } from 'lodash';
import { useIntl } from 'react-intl';
import { type LayoutChangeEvent, type LayoutRectangle } from 'react-native';
import { useDebouncedCallback } from 'use-debounce';

import {
  Button,
  Empty,
  Notice,
  SectionList,
  SizableText,
  Stack,
  Toast,
  useSafeAreaInsets,
  useSafelyScrollToLocation,
} from '@onekeyhq/components';
import type { ISectionListRef } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useCreateQrWallet } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useCreateQrWallet';
import { useEnabledNetworksCompatibleWithWalletIdInAllNetworks } from '@onekeyhq/kit/src/hooks/useAllNetwork';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useAccountSelectorStorageReadyAtom,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useAccountSelectorActions } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions';
import qrHiddenCreateGuideDialog from '@onekeyhq/kit/src/views/Onboarding/pages/ConnectHardwareWallet/qrHiddenCreateGuideDialog';
import type {
  IDBAccount,
  IDBDevice,
  IDBIndexedAccount,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import type {
  IAccountSelectorAccountsListSectionData,
  IAccountSelectorSelectedAccount,
} from '@onekeyhq/kit-bg/src/dbs/simple/entity/SimpleDbEntityAccountSelector';
import { accountSelectorAccountsListIsLoadingAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';
import { emptyArray } from '@onekeyhq/shared/src/consts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IAccountSelectorRouteParamsExtraConfig } from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { swrKeys } from '@onekeyhq/shared/src/utils/swrCacheUtils';

import { HiddenWalletRememberSwitch } from '../../../components/WalletEdit/HiddenWalletRememberSwitch';
import { useAccountSelectorRoute } from '../../../router/useAccountSelectorRoute';
import { AccountManagerTestIDs } from '../../../testIDs';

import { AccountSelectorAccountListItem } from './AccountSelectorAccountListItem';
import { AccountSelectorAddAccountButton } from './AccountSelectorAddAccountButton';
import { EmptyNoAccountsView, EmptyView } from './EmptyView';
import { useAccountSelectorValuesLoader } from './useAccountSelectorValuesLoader';
import { WalletDetailsHeader } from './WalletDetailsHeader';
import { AccountSearchBar } from './WalletDetailsHeader/AccountSearchBar';

export interface IWalletDetailsProps {
  num: number;
  // 'compact' is the list of an embedded selector: denser rows, no wallet
  // header and no search.
  variant?: 'default' | 'compact';
  // Dismisses an embedded selector once an account is selected, in place of
  // closing the account selector modal.
  onAccountSelected?: () => void;
  // The configuration of an embedded selector, which is not opened through
  // the account selector route. Takes the place of the route params.
  selectorParams?: Omit<
    IAccountSelectorRouteParamsExtraConfig,
    'hideNonBackedUpWallet'
  >;
  wallet?: IDBWallet;
  device?: IDBDevice | undefined;
}

function BotWalletDeactivatedBanner({ walletId }: { walletId: string }) {
  const { result: isBotWalletDeactivated } = usePromiseResult(
    async () =>
      backgroundApiProxy.serviceAccount.isBotWalletDeactivated({ walletId }),
    [walletId],
    {
      checkIsFocused: false,
    },
  );

  if (!isBotWalletDeactivated) {
    return null;
  }

  return (
    <Notice
      fullBleed
      type="warning"
      title="该 Bot 钱包已停用"
      description="收款功能已禁用。如需转移资产，请使用发送功能。"
    />
  );
}

function WalletDetailsView({
  num,
  variant = 'default',
  onAccountSelected,
  selectorParams,
}: IWalletDetailsProps) {
  const intl = useIntl();
  const { serviceAccountSelector } = backgroundApiProxy;
  const { selectedAccount } = useSelectedAccount({ num });
  const actions = useAccountSelectorActions();
  const listRef = useRef<ISectionListRef<any> | null>(null);
  const route = useAccountSelectorRoute();
  const params = selectorParams ?? route.params;
  const compact = variant === 'compact';
  const selectedAccountRef =
    useRef<IAccountSelectorSelectedAccount>(selectedAccount);
  selectedAccountRef.current = selectedAccount;

  const linkNetwork: boolean | undefined = params?.linkNetwork;
  const linkNetworkId: string | undefined = params?.linkNetworkId;
  const linkNetworkDeriveType: IAccountDeriveTypes | undefined =
    params?.linkNetworkDeriveType;

  const isEditableRouteParams = params?.editable;
  const keepAllOtherAccounts = params?.keepAllOtherAccounts;
  const allowSelectEmptyAccount = params?.allowSelectEmptyAccount;
  const hideAddress = params?.hideAddress;
  const linkedNetworkId = useMemo(() => {
    if (linkNetworkId) {
      return linkNetworkId;
    }
    return linkNetwork ? selectedAccount?.networkId : undefined;
  }, [linkNetworkId, linkNetwork, selectedAccount?.networkId]);
  const usedDeriveType = useMemo(() => {
    if (linkNetworkId && linkNetworkDeriveType) {
      return linkNetworkDeriveType;
    }
    return selectedAccount?.deriveType;
  }, [linkNetworkId, linkNetworkDeriveType, selectedAccount?.deriveType]);
  const selectedNetworkId = selectedAccount?.networkId;
  const [searchText, setSearchText] = useState('');
  const { createQrWallet } = useCreateQrWallet();
  const [storageReady] = useAccountSelectorStorageReadyAtom();

  const accountsListSwrKey = useMemo(() => {
    if (!selectedAccount?.focusedWallet || !usedDeriveType) return undefined;
    return swrKeys.accountSelectorList({
      focusedWallet: selectedAccount.focusedWallet,
      deriveType: usedDeriveType,
      linkedNetworkId,
      selectedNetworkId,
      keepAllOtherAccounts,
    });
  }, [
    selectedAccount?.focusedWallet,
    usedDeriveType,
    linkedNetworkId,
    selectedNetworkId,
    keepAllOtherAccounts,
  ]);

  defaultLogger.accountSelector.perf.renderAccountsList({
    selectedAccount,
  });

  // TODO move to hooks
  const isOthers = selectedAccount?.focusedWallet === '$$others';
  const isOthersWallet = Boolean(
    selectedAccount?.focusedWallet &&
    accountUtils.isOthersWallet({
      walletId: selectedAccount?.focusedWallet,
    }),
  );
  const isOthersUniversal = isOthers || isOthersWallet;
  // const isOthersUniversal = true;

  const {
    result: listDataResult,
    run: reloadAccounts,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    setResult: _setListDataResult,
  } = usePromiseResult(
    async () => {
      if (!selectedAccount?.focusedWallet || !usedDeriveType) {
        defaultLogger.accountSelector.listData.listDataMissingParams({
          focusedWallet: selectedAccount?.focusedWallet,
          deriveType: usedDeriveType,
          selectedAccount: selectedAccountRef.current,
        });
        return Promise.resolve(undefined);
      }

      // await timerUtils.wait(1000);
      const accountSelectorAccountsListData =
        await serviceAccountSelector.buildAccountSelectorAccountsListData({
          focusedWallet: selectedAccount?.focusedWallet,
          linkedNetworkId,
          selectedNetworkId,
          deriveType: usedDeriveType,
          othersNetworkId: selectedAccount?.networkId,
          keepAllOtherAccounts,
        });

      return accountSelectorAccountsListData;
    },
    [
      keepAllOtherAccounts,
      linkedNetworkId,
      selectedNetworkId,
      usedDeriveType,
      selectedAccount?.focusedWallet,
      selectedAccount?.networkId,
      serviceAccountSelector,
    ],
    {
      // debounced: 100,
      checkIsFocused: false,
      watchLoading: false,
      swrKey: accountsListSwrKey,
      onIsLoadingChange(loading) {
        // setIsLoading(loading);
        void accountSelectorAccountsListIsLoadingAtom.set(loading);
      },
    },
  );

  // Drives EmptyView's skeleton-vs-no-wallet decision. We're "resolved" when
  // either: (a) we already have a result (real fetch or SWR cache hit), or
  // (b) storage finished hydrating and confirmed there's no focused wallet
  // — i.e. the user truly has none. The early-return path inside the
  // usePromiseResult method also resolves to undefined, so without (b) the
  // genuine "no wallets" case would render an infinite skeleton.
  const hasResolved = useMemo(() => {
    if (listDataResult !== undefined) return true;
    if (storageReady && !selectedAccount?.focusedWallet) return true;
    return false;
  }, [listDataResult, storageReady, selectedAccount?.focusedWallet]);

  const sectionDataOriginal = useMemo(
    () => listDataResult?.sectionData || [],
    [listDataResult?.sectionData],
  );
  const indexedAccountIdsKey = useMemo(
    () =>
      JSON.stringify(
        sectionDataOriginal.flatMap((s) => s.data.map((item) => item.id)),
      ),
    [sectionDataOriginal],
  );
  // Keep the address-map request stable when the IDs are unchanged.
  const indexedAccountIds = useMemo(
    () => JSON.parse(indexedAccountIdsKey) as string[],
    [indexedAccountIdsKey],
  );

  // Lazy-load address map only when searching (avoids DB read on every wallet/network switch)
  const isSearching = !!searchText;
  const { result: accountAddressMap } = usePromiseResult(
    async () => {
      if (!isSearching || linkedNetworkId) return undefined;
      if (!selectedAccount?.focusedWallet || !indexedAccountIds.length) {
        return undefined;
      }
      return serviceAccountSelector.buildAccountAddressMap({
        focusedWallet: selectedAccount.focusedWallet,
        indexedAccountIds,
      });
    },
    [
      isSearching,
      linkedNetworkId,
      selectedAccount?.focusedWallet,
      indexedAccountIds,
      serviceAccountSelector,
    ],
    {
      checkIsFocused: false,
    },
  );
  // When address map is expected but not yet loaded, hold off filtering to avoid "no result" flash
  const isIndexedAccountWallet = accountUtils.isIndexedAccountWallet({
    walletId: selectedAccount?.focusedWallet,
  });
  const addressMapLoading =
    isSearching &&
    !linkedNetworkId &&
    isIndexedAccountWallet &&
    accountAddressMap === undefined;

  const sectionData = useMemo(() => {
    if (!searchText || addressMapLoading) {
      return sectionDataOriginal;
    }
    const query = searchText.toLowerCase();
    const sectionDataFiltered: IAccountSelectorAccountsListSectionData[] = [];
    sectionDataOriginal.forEach((section) => {
      const { data, ...others } = section;
      sectionDataFiltered.push({
        ...others,
        data:
          (data as IDBIndexedAccount[])?.filter((item) => {
            if (item.name?.toLowerCase().includes(query)) {
              return true;
            }
            // Prefer inline address when available (set by linked-network queries)
            const address =
              (item as unknown as IDBAccount).address ||
              item.associateAccount?.address ||
              '';
            if (address.toLowerCase().includes(query)) {
              return true;
            }
            // Fallback: pre-lowercased addresses from All Network map
            const addresses = accountAddressMap?.[item.id];
            if (addresses?.some((addr) => addr.includes(query))) {
              return true;
            }
            return false;
          }) ?? [],
      });
    });
    return sectionDataFiltered;
  }, [sectionDataOriginal, searchText, accountAddressMap, addressMapLoading]);
  const sectionDataRef = useRef(sectionData);
  sectionDataRef.current = sectionData;

  // Load account values asynchronously in batches via atoms, scoped by selector num
  useAccountSelectorValuesLoader({
    num,
    accountsForValuesQuery: listDataResult?.accountsForValuesQuery,
    linkedNetworkId,
  });

  const accountsCount = useMemo(
    () => listDataResult?.accountsCount ?? 0,
    [listDataResult?.accountsCount],
  );
  const focusedWalletInfo = useMemo(
    () => listDataResult?.focusedWalletInfo,
    [listDataResult?.focusedWalletInfo],
  );

  const isDeprecatedWallet = useMemo(
    () => focusedWalletInfo?.wallet?.deprecated,
    [focusedWalletInfo?.wallet?.deprecated],
  );

  const { enabledNetworksCompatibleWithWalletId, networkInfoMap } =
    useEnabledNetworksCompatibleWithWalletIdInAllNetworks({
      walletId: focusedWalletInfo?.wallet?.id ?? '',
      networkId: selectedNetworkId,
      withNetworksInfo: true,
    });

  useEffect(() => {
    const fn = async () => {
      await reloadAccounts();
    };
    appEventBus.on(EAppEventBusNames.AccountUpdate, fn);
    appEventBus.on(EAppEventBusNames.WalletUpdate, fn);
    return () => {
      appEventBus.off(EAppEventBusNames.AccountUpdate, fn);
      appEventBus.off(EAppEventBusNames.WalletUpdate, fn);
    };
  }, [reloadAccounts]);

  const headerHeightRef = useRef(0);
  const rowHeight = compact ? 48 : 60;

  // Change the getItemLayout of SectionList to ref calculation, instead of state calculation, to avoid redraws
  const getItemLayout = useCallback(
    (item: ArrayLike<unknown> | undefined | null, index: number) => {
      const getLayoutList = () => {
        let offset = 0;
        const layouts: { offset: number; length: number; index: number }[] = [];
        offset += headerHeightRef?.current ?? 0;
        sectionDataRef?.current?.forEach?.((section, sectionIndex) => {
          if (sectionIndex !== 0) {
            layouts.push({ offset, length: 0, index: layouts.length });
            offset += 0;
          }
          layouts.push({ offset, length: 0, index: layouts.length });
          offset += 0;
          section.data.forEach(() => {
            layouts.push({ offset, length: rowHeight, index: layouts.length });
            offset += rowHeight;
          });
          const footerHeight = compact && !isEditableRouteParams ? 0 : 60;
          layouts.push({ offset, length: footerHeight, index: layouts.length });
          offset += footerHeight;
        });
        return layouts;
      };

      if (index === -1) {
        return { index, offset: 0, length: 0 };
      }

      return getLayoutList()[index];
    },
    [compact, isEditableRouteParams, rowHeight],
  );

  const [listViewLayout, setListViewLayout] = useState<LayoutRectangle>({
    x: 0,
    y: 0,
    height: 400,
    width: 200,
  });
  const listViewLayoutRef = useRef(listViewLayout);
  listViewLayoutRef.current = listViewLayout;

  const { onLayout: handleLayoutForSectionList } =
    useSafelyScrollToLocation(listRef);

  const handleLayoutForContainer = useCallback((e: LayoutChangeEvent) => {
    if (isEqual(listViewLayoutRef.current, e.nativeEvent.layout)) {
      return;
    }
    setListViewLayout(e.nativeEvent.layout);
  }, []);

  const handleLayoutForHeader = useCallback((e: LayoutChangeEvent) => {
    if (headerHeightRef.current === e.nativeEvent.layout.height) {
      return;
    }
    headerHeightRef.current = e.nativeEvent.layout.height;
  }, []);
  const handleLayoutCache = useRef<{
    [key in 'container' | 'header' | 'list']?: () => void;
  }>({});
  const handleLayoutExecuteDebounced = useDebouncedCallback(
    () => {
      Object.values(handleLayoutCache.current).forEach((fn) => {
        fn();
      });
      handleLayoutCache.current = {};
    },
    200,
    { leading: false, trailing: true },
  );
  const handleLayoutCacheSet = useCallback(
    (key: 'container' | 'header' | 'list', fn: () => void) => {
      // *** execute onLayout() immediately which cause re-render many times
      // fn();

      // *** comment out for better performance and disable onLayout() totally
      handleLayoutCache.current[key] = fn;
      handleLayoutExecuteDebounced();
    },
    [handleLayoutExecuteDebounced],
  );
  useEffect(() => {
    // @ts-ignore
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
    if (listRef?.current?._listRef?._hasDoneInitialScroll) {
      // @ts-ignore
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      listRef.current._listRef._hasDoneInitialScroll = false;
    }
  }, [focusedWalletInfo, searchText]);
  const initialScrollIndex = useMemo(() => {
    if (searchText.length > 0) {
      return undefined;
    }
    if (sectionData?.[0]?.data) {
      const itemIndex = sectionData[0].data?.findIndex(({ id }) =>
        isOthersUniversal
          ? selectedAccount.othersWalletAccountId === id
          : selectedAccount.indexedAccountId === id,
      );
      if (
        listViewLayout.height > 0 &&
        itemIndex * rowHeight <= listViewLayout.height
      ) {
        return undefined;
      }
      return Math.max(itemIndex + 1, 0);
    }
  }, [
    searchText,
    rowHeight,
    isOthersUniversal,
    listViewLayout.height,
    sectionData,
    selectedAccount.indexedAccountId,
    selectedAccount.othersWalletAccountId,
  ]);

  // const scrollToTop = useCallback(() => {
  //   if (sectionData?.length) {
  //     scrollToLocation({
  //       animated: true,
  //       sectionIndex: 0,
  //       itemIndex: 0,
  //     });
  //   }
  // }, [scrollToLocation, sectionData]);

  const { bottom, top } = useSafeAreaInsets();

  // const isEmptyData = useMemo(() => {
  //   let count = 0;
  //   sectionData?.forEach((section) => {
  //     count += section.data.length;
  //   });
  //   return count <= 0;
  // }, [sectionData]);

  const editable = useMemo(() => {
    if (!isEditableRouteParams) {
      return false;
    }
    // if (isOthersUniversal) {
    //   if (
    //     sectionData?.some((section) => {
    //       if (section.data.length) {
    //         return true;
    //       }
    //       return false;
    //     })
    //   ) {
    //     return true;
    //   }
    //   return false;
    // }
    if (!sectionData || sectionData.length === 0) {
      return false;
    }
    return true;
  }, [sectionData, isEditableRouteParams]);

  const title = useMemo(() => {
    if (isOthers) {
      return 'Others';
    }
    return focusedWalletInfo?.wallet?.name || '';
  }, [focusedWalletInfo, isOthers]);

  const isMockedStandardHwWallet = focusedWalletInfo?.wallet?.isMocked;
  const isHiddenWallet = !!focusedWalletInfo?.wallet?.passphraseState;

  // useCallback cause re-render when unmount, but useMemo not
  const sectionListMemo = useMemo(() => {
    let sectionListView: React.ReactNode | null = null;
    const renderSectionListHeader = () => (
      <Stack>
        {isOthersUniversal ? null : (
          <Stack
            // TODO performance
            onLayout={(e) => {
              e?.persist?.();
              handleLayoutCacheSet('header', () => handleLayoutForHeader(e));
            }}
          >
            {/* <WalletOptions
              wallet={focusedWalletInfo?.wallet}
              device={focusedWalletInfo?.device}
            /> */}
          </Stack>
        )}
        {isDeprecatedWallet ? (
          <Notice
            fullBleed
            type="warning"
            title={intl.formatMessage({
              id: ETranslations.wallet_wallet_device_has_been_reset_alert_title,
            })}
            description={intl.formatMessage({
              id: ETranslations.wallet_wallet_device_has_been_reset_alert_desc,
            })}
          />
        ) : null}
      </Stack>
    );
    if (isMockedStandardHwWallet) {
      sectionListView = (
        <Stack height="100%">
          {renderSectionListHeader()}
          <Stack flex={1} justifyContent="center" alignItems="center">
            <SizableText size="$bodyLg">
              {intl.formatMessage({
                id: ETranslations.no_standard_wallet_desc,
              })}
            </SizableText>
            {isEditableRouteParams ? (
              <Button
                testID="account-manager-btn"
                mt="$6"
                icon="PlusLargeOutline"
                onPress={async () => {
                  if (
                    accountUtils.isQrWallet({
                      walletId: focusedWalletInfo.wallet?.id,
                    })
                  ) {
                    qrHiddenCreateGuideDialog.showDialogForCreatingStandardWallet(
                      {
                        onConfirm: () => {
                          void createQrWallet({
                            isOnboarding: true,
                          });
                        },
                      },
                    );
                    return;
                  }
                  if (!focusedWalletInfo?.device?.featuresInfo) {
                    Toast.error({
                      title: 'Error',
                      message: 'No device features found',
                    });
                    return;
                  }

                  await actions.current.createHWWalletWithoutHidden({
                    device: focusedWalletInfo?.device,
                    features: focusedWalletInfo?.device?.featuresInfo,
                  });
                }}
                disabled={isDeprecatedWallet}
              >
                {intl.formatMessage({
                  id: ETranslations.global_standard_wallet,
                })}
              </Button>
            ) : null}
          </Stack>
        </Stack>
      );
    } else if (listViewLayout.height) {
      sectionListView = (
        <SectionList
          // FlashList measures transformed widths during the desktop popover's
          // enter animation. FlatList keeps these compact rows at layout width.
          useFlashList={!compact || platformEnv.isNative}
          ref={listRef}
          // TODO performance
          onLayout={(e) => {
            e?.persist?.();
            handleLayoutCacheSet('list', () => handleLayoutForSectionList(e));
          }}
          estimatedItemSize={rowHeight}
          initialScrollIndex={initialScrollIndex}
          getItemLayout={getItemLayout}
          keyExtractor={(item) =>
            `${editable ? '1' : '0'}_${
              (item as IDBIndexedAccount | IDBAccount).id
            }`
          }
          ListEmptyComponent={<EmptyView hasResolved={hasResolved} />}
          contentContainerStyle={{ pb: '$3' }}
          extraData={[
            selectedAccount.indexedAccountId,
            // editMode,
            editable,
          ]}
          // {...(wallet?.type !== 'others' && {
          //   ListHeaderComponent: (
          //     <WalletOptions editMode={editMode} wallet={wallet} />
          //   ),
          // })}
          ListHeaderComponent={renderSectionListHeader()}
          sections={sectionData ?? (emptyArray as any)}
          renderSectionHeader={({
            section,
          }: {
            section: IAccountSelectorAccountsListSectionData;
          }) => (
            <>
              {/* If better performance is needed,  */
              /*  a header component should be extracted and data updates should be subscribed to through context" */}
              <EmptyNoAccountsView section={section} />
              {/* No accounts */}
            </>
          )}
          renderItem={({
            item,
            section,
            index,
          }: {
            item: IDBIndexedAccount | IDBAccount;
            section: IAccountSelectorAccountsListSectionData;
            index: number;
          }) => (
            <AccountSelectorAccountListItem
              num={num}
              compact={compact}
              onAccountSelected={onAccountSelected}
              createAddressDeriveType={usedDeriveType}
              linkedNetworkId={linkedNetworkId}
              item={item}
              section={section}
              index={index}
              isOthersUniversal={isOthersUniversal}
              selectedAccount={selectedAccount}
              linkNetwork={linkNetwork}
              editable={editable}
              accountsCount={accountsCount}
              focusedWalletInfo={focusedWalletInfo}
              allowSelectEmptyAccount={allowSelectEmptyAccount}
              mergeDeriveAssetsEnabled={
                listDataResult?.mergeDeriveAssetsEnabled
              }
              hideAddress={hideAddress}
              enabledNetworksCompatibleWithWalletId={
                enabledNetworksCompatibleWithWalletId
              }
              networkInfoMap={networkInfoMap}
            />
          )}
          renderSectionFooter={({
            section: _section,
          }: {
            section: IAccountSelectorAccountsListSectionData;
          }) =>
            // editable mode and not searching, can add account
            isEditableRouteParams &&
            !searchText &&
            focusedWalletInfo?.wallet?.id &&
            !isMockedStandardHwWallet &&
            sectionDataOriginal?.length ? (
              <AccountSelectorAddAccountButton
                num={num}
                isOthersUniversal={isOthersUniversal}
                focusedWalletInfo={focusedWalletInfo}
              />
            ) : null
          }
        />
      );
    }

    return (
      <Stack
        flex={1}
        // TODO performance
        onLayout={(e) => {
          e?.persist?.();
          handleLayoutCacheSet('container', () => handleLayoutForContainer(e));
        }}
      >
        {(() => {
          defaultLogger.accountSelector.perf.renderAccountsSectionList({
            accountsCount,
            walletName: focusedWalletInfo?.wallet?.name,
          });
          return null;
        })()}
        {sectionListView}
      </Stack>
    );
  }, [
    accountsCount,
    compact,
    rowHeight,
    actions,
    allowSelectEmptyAccount,
    createQrWallet,
    editable,
    enabledNetworksCompatibleWithWalletId,
    focusedWalletInfo,
    getItemLayout,
    handleLayoutCacheSet,
    handleLayoutForContainer,
    handleLayoutForHeader,
    handleLayoutForSectionList,
    hasResolved,
    hideAddress,
    initialScrollIndex,
    intl,
    isDeprecatedWallet,
    isEditableRouteParams,
    isMockedStandardHwWallet,
    isOthersUniversal,
    linkNetwork,
    linkedNetworkId,
    listDataResult?.mergeDeriveAssetsEnabled,
    listViewLayout.height,
    networkInfoMap,
    num,
    onAccountSelected,
    searchText,
    sectionData,
    sectionDataOriginal?.length,
    selectedAccount,
    usedDeriveType,
  ]);

  // Used to find out which deps cause redraws by binary search
  const sectionListMemoMock = useMemo(() => {
    noop([
      accountsCount,
      actions,
      // editMode, // toggle editMode
      editable,
      focusedWalletInfo,
      handleLayoutForHeader,
      handleLayoutForContainer,
      handleLayoutForSectionList,
      handleLayoutCacheSet,
      initialScrollIndex,
      intl,
      isEditableRouteParams,
      isOthersUniversal,
      // linkNetwork,
      // linkedNetworkId,
      // listViewLayout.height,
      // navigation,
      // num,
      // onDragEnd,
      // renderAccountValue,
      // sectionData,
      // selectedAccount.deriveType,
      // usedDeriveType,
      // selectedAccount.indexedAccountId,
      // selectedAccount?.networkId,
      // selectedAccount.othersWalletAccountId,
      // serviceAccount,
    ]);
    defaultLogger.accountSelector.perf.render_Accounts_SectionList_Mock();
    return null;
  }, [
    accountsCount,
    actions,
    // editMode,
    editable,
    focusedWalletInfo,
    handleLayoutForHeader,
    handleLayoutForContainer,
    handleLayoutForSectionList,
    handleLayoutCacheSet,
    initialScrollIndex,
    intl,
    isEditableRouteParams,
    isOthersUniversal,
  ]);

  const [section] = sectionData;
  if (
    compact &&
    section?.emptyText &&
    section.walletId === selectedAccount.focusedWallet &&
    accountUtils.isExternalWallet({ walletId: section.walletId }) &&
    section.data.length === 0
  ) {
    return (
      <Empty
        testID={AccountManagerTestIDs.accountList}
        flex={1}
        illustration="WalletOpen"
        illustrationProps={{ size: 96 }}
        description={section.emptyText}
        descriptionProps={{ size: '$bodyMd' }}
      />
    );
  }

  return (
    <Stack
      key={focusedWalletInfo?.wallet?.id}
      flex={1}
      pt={platformEnv.isNativeAndroid ? top : undefined}
      pb={Math.max(bottom, 8)}
      testID={AccountManagerTestIDs.accountList}
    >
      {compact ? null : (
        <WalletDetailsHeader
          wallet={focusedWalletInfo?.wallet}
          device={focusedWalletInfo?.device}
          editable={editable}
          linkedNetworkId={linkedNetworkId}
          num={num}
          title={title}
        />
      )}

      {focusedWalletInfo?.wallet?.id &&
      accountUtils.isBotWallet({ walletId: focusedWalletInfo.wallet.id }) ? (
        <BotWalletDeactivatedBanner walletId={focusedWalletInfo.wallet.id} />
      ) : null}

      {platformEnv.isWebDappMode &&
      accountUtils.isHwWallet({ walletId: focusedWalletInfo?.wallet?.id }) ? (
        <Notice
          type="warning"
          title={intl.formatMessage({
            id: ETranslations.global_web_access_for_hardware_wallet_disconnected,
          })}
          mx="$5"
          mb="$2"
        />
      ) : null}

      {focusedWalletInfo?.wallet?.id && isHiddenWallet && editable ? (
        <HiddenWalletRememberSwitch wallet={focusedWalletInfo?.wallet} />
      ) : null}

      {!compact &&
      !platformEnv.isWebDappMode &&
      !isMockedStandardHwWallet &&
      sectionDataOriginal?.length &&
      focusedWalletInfo?.wallet?.id ? (
        <AccountSearchBar
          searchText={searchText}
          onSearchTextChange={setSearchText}
          num={num}
          isOthersUniversal={isOthersUniversal}
          focusedWalletInfo={focusedWalletInfo}
          editable={editable}
          currentNetworkId={linkedNetworkId}
        />
      ) : null}

      {sectionListMemo}
      {sectionListMemoMock}
      {/* <DelayedRender delay={1000}>
      </DelayedRender> */}
    </Stack>
  );
}

/* render times:
- init
- atom ready
- fetch data
- onLayout1: Stack onLayout
- onLayout2: SectionList onLayout
- onLayout3: SectionHeader onLayout

accountsValue use array.find but not map
*/
export const WalletDetails = memo(WalletDetailsView);
