import type { ContextType, ReactElement, ReactNode } from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  IconButton,
  ListView,
  Popover,
  SizableText,
  Toast,
  XStack,
  YStack,
  runAfterActionListClose,
  usePopoverContext,
} from '@onekeyhq/components';
import { useDeepCompareEffect } from '@onekeyhq/components/src/hooks/useDeepCompareEffect';
import type { IDBAccount } from '@onekeyhq/kit-bg/src/dbs/local/types';
import type {
  IAccountDeriveInfo,
  IAccountDeriveTypes,
} from '@onekeyhq/kit-bg/src/vaults/types';
import { IMPL_BTC, IMPL_TBTC } from '@onekeyhq/shared/src/engine/engineConsts';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import { getMergedDeriveTokenData } from '@onekeyhq/shared/src/utils/tokenUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type { ITokenFiat } from '@onekeyhq/shared/types/token';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { useAccountData } from '../../hooks/useAccountData';
import {
  canDeriveTypesCollapse,
  useDeriveTypesCollapseState,
} from '../../hooks/useDeriveTypesCollapseState';
import { useIsMounted } from '../../hooks/useIsMounted';
import { usePromiseResult } from '../../hooks/usePromiseResult';
import { AccountSelectorProviderMirror } from '../AccountSelector/AccountSelectorProvider';
import { useAccountSelectorCreateAddress } from '../AccountSelector/hooks/useAccountSelectorCreateAddress';

import {
  AddressTypeSelectorDynamicContext,
  AddressTypeSelectorStableContext,
  useAddressTypeSelectorDynamicContext,
} from './AddressTypeSelectorContext';
import AddressTypeSelectorItem from './AddressTypeSelectorItem';
import AddressTypeSelectorTrigger from './AddressTypeSelectorTrigger';

import type { PopoverProps } from 'tamagui';

type IDerivedAccount = {
  account: INetworkAccount | undefined;
  deriveInfo: IAccountDeriveInfo;
  deriveType: IAccountDeriveTypes;
};

const EMPTY_DERIVED_ACCOUNTS: IDerivedAccount[] = [];

const helpLinkMap: Record<string, string> = {
  [IMPL_BTC]: 'https://help.onekey.so/articles/11461370',
  [IMPL_TBTC]: 'https://help.onekey.so/articles/11461370',
};

const accountSelectorMirrorConfig = {
  sceneName: EAccountSelectorSceneName.home,
  sceneUrl: '',
};
const accountSelectorMirrorEnabledNum = [0];

type IProps = {
  walletId: string;
  networkId: string;
  indexedAccountId: string;
  activeDeriveType?: IAccountDeriveTypes;
  activeDeriveInfo?: IAccountDeriveInfo;
  title?: string | ReactElement;
  description?: string | ReactElement;
  helpLink?: string;
  onSelect?: (value: {
    account: INetworkAccount | undefined;
    deriveInfo: IAccountDeriveInfo;
    deriveType: IAccountDeriveTypes;
  }) => Promise<void>;
  closeBeforeSelect?: boolean;
  onCreate?: (value: {
    account: IDBAccount | undefined;
    deriveInfo: IAccountDeriveInfo;
    deriveType: IAccountDeriveTypes;
  }) => Promise<void>;
  renderSelectorTrigger?: ReactNode;
  changeDefaultAddressTypeAfterSelect?: boolean;
  tokenMap?: Record<string, ITokenFiat>;
  disableSelector?: boolean;
  doubleConfirm?: boolean;
  showTriggerWhenDisabled?: boolean;
  placement?: PopoverProps['placement'];
  confirmText?: string;
  offset?: PopoverProps['offset'];
  refreshOnOpen?: boolean;
  // What to do while the account shows only its default address type (see
  // deriveTypeCollapseUtils). Unset keeps the selector as it is.
  // - 'hide': render nothing, also until the answer is known.
  // - 'skip': for triggers that are an entry point rather than a switch.
  //   Pressing the trigger picks the default address type straight away
  //   instead of opening the list. Decided at press time.
  whenCollapsed?: 'hide' | 'skip';
  // With 'hide', for pages that stay mounted (bottom tabs): decide again
  // whenever the page regains focus instead of once per mount.
  revalidateCollapseOnFocus?: boolean;
  testID?: string;
};

const StrongText = (chunks: (string | ReactElement)[]) => (
  <SizableText
    size="$bodyMdMedium"
    $gtMd={{
      size: '$bodySmMedium',
    }}
    color="$text"
  >
    {chunks}
  </SizableText>
);

function AddressTypeSelectorContent(
  props: IProps & {
    isOpen?: boolean;
    closePopover: () => void | Promise<void>;
    networkAccounts: IDerivedAccount[];
    refreshNetworkAccounts: () => Promise<void>;
    selectorTitle: string | ReactNode;
  },
) {
  const {
    networkId,
    indexedAccountId,
    description,
    onSelect,
    closeBeforeSelect,
    onCreate,
    changeDefaultAddressTypeAfterSelect = true,
    networkAccounts,
    refreshNetworkAccounts,
    selectorTitle,
    closePopover,
    doubleConfirm,
    confirmText,
    refreshOnOpen: _refreshOnOpen,
  } = props;

  const intl = useIntl();

  const {
    activeDeriveType,
    setIsCreatingAddress,
    setActiveDeriveType,
    setCreatingDeriveType,
  } = useAddressTypeSelectorDynamicContext();

  const { createAddress } = useAccountSelectorCreateAddress();

  const selectorDescription = useMemo(() => {
    let defaultDescription = intl.formatMessage(
      {
        id: ETranslations.address_type_selector_desc,
      },
      {
        strong: StrongText,
      },
    );
    let hasCustomDescription = false;

    if (description) {
      hasCustomDescription = true;
      if (typeof description === 'string') {
        defaultDescription = description;
      } else {
        return description;
      }
    }

    if (hasCustomDescription || changeDefaultAddressTypeAfterSelect) {
      return (
        <SizableText
          size="$bodyMd"
          color="$textSubdued"
          $gtMd={{
            size: '$bodySm',
          }}
        >
          {defaultDescription}
        </SizableText>
      );
    }

    return null;
  }, [changeDefaultAddressTypeAfterSelect, description, intl]);

  const selectAddressAndClose = useCallback(
    (selected: IDerivedAccount) => {
      if (closeBeforeSelect) {
        return runAfterActionListClose(
          closePopover,
          () => onSelect?.(selected),
          {
            waitForAnimation: false,
          },
        );
      }
      void onSelect?.(selected);
      void closePopover();
    },
    [closeBeforeSelect, closePopover, onSelect],
  );

  const handleAddressTypeOnSelect = useCallback(
    async ({
      account,
      deriveInfo,
      deriveType,
    }: {
      account: INetworkAccount | undefined;
      deriveInfo: IAccountDeriveInfo;
      deriveType: IAccountDeriveTypes;
    }) => {
      if (!account) {
        try {
          setIsCreatingAddress(true);
          setCreatingDeriveType(deriveType);
          const walletId = accountUtils.getWalletIdFromAccountId({
            accountId: indexedAccountId,
          });
          // Hardware wallets open the Enter PIN / Passphrase dialog during
          // createAddress. Close this popover first so its Tamagui default
          // z-index (150_000) does not hide those dialogs (z-index 100_000).
          // Software wallets keep the popover open to show inline loading.
          if (accountUtils.isHwWallet({ walletId })) {
            void closePopover();
          }
          const createAddressResult = await createAddress({
            selectAfterCreate: false,
            num: 0,
            account: {
              walletId,
              indexedAccountId,
              deriveType,
              networkId,
            },
          });
          if (createAddressResult) {
            Toast.success({
              title: intl.formatMessage({
                id: ETranslations.swap_page_toast_address_generated,
              }),
            });
            void onCreate?.({
              account: createAddressResult.accounts[0],
              deriveInfo,
              deriveType,
            });
          }
          void refreshNetworkAccounts?.();
        } finally {
          setIsCreatingAddress(false);
          setCreatingDeriveType(undefined);
        }
        return;
      }

      if (deriveType === activeDeriveType) {
        if (!doubleConfirm) {
          await selectAddressAndClose({ account, deriveInfo, deriveType });
        }
        return;
      }

      setActiveDeriveType(deriveType);

      if (!doubleConfirm) {
        if (changeDefaultAddressTypeAfterSelect) {
          await backgroundApiProxy.serviceNetwork.saveGlobalDeriveTypeForNetwork(
            {
              networkId,
              deriveType,
            },
          );
        }
        await selectAddressAndClose({ account, deriveInfo, deriveType });
      }
    },
    [
      activeDeriveType,
      setActiveDeriveType,
      doubleConfirm,
      setIsCreatingAddress,
      setCreatingDeriveType,
      indexedAccountId,
      createAddress,
      networkId,
      refreshNetworkAccounts,
      intl,
      onCreate,
      closePopover,
      changeDefaultAddressTypeAfterSelect,
      selectAddressAndClose,
    ],
  );

  return (
    <YStack
      p="$3"
      $gtMd={{
        p: '$2',
      }}
      gap="$4"
      onPress={(e) => {
        e.stopPropagation();
      }}
    >
      <YStack px="$2" py="$1" gap="$2">
        {selectorTitle}
        {selectorDescription}
      </YStack>
      <ListView
        gap="$1.5"
        data={networkAccounts}
        renderItem={({ item }) => {
          return (
            <AddressTypeSelectorItem
              key={item.deriveType}
              data={item}
              onSelect={handleAddressTypeOnSelect}
            />
          );
        }}
      />
      {doubleConfirm ? (
        <XStack px="$2" pb="$2">
          <Button
            testID="address-type-selector-btn"
            flex={1}
            size="medium"
            variant="primary"
            $gtMd={{
              size: 'small',
            }}
            onPress={async () => {
              if (!activeDeriveType) {
                return;
              }
              const currentNetworkAccount = networkAccounts.find(
                (item) => item.deriveType === activeDeriveType,
              );
              if (changeDefaultAddressTypeAfterSelect) {
                await backgroundApiProxy.serviceNetwork.saveGlobalDeriveTypeForNetwork(
                  {
                    networkId,
                    deriveType: activeDeriveType,
                  },
                );
              }

              if (currentNetworkAccount) {
                await selectAddressAndClose(currentNetworkAccount);
                return;
              }
              void closePopover();
            }}
          >
            {confirmText ||
              intl.formatMessage({
                id: ETranslations.address_type_selector_cta,
              })}
          </Button>
        </XStack>
      ) : null}
    </YStack>
  );
}

const SelectorTitle = ({
  title,
  helpLink,
  closePopover,
}: {
  title: string | ReactElement | undefined;
  helpLink: string;
  closePopover: () => void;
}) => {
  const intl = useIntl();
  let defaultTitle = intl.formatMessage({
    id: ETranslations.address_type_selector_title,
  });

  if (title)
    if (typeof title === 'string') {
      defaultTitle = title;
    } else {
      return title;
    }

  return (
    <XStack alignItems="center" justifyContent="space-between">
      <XStack
        gap={6}
        alignItems="center"
        {...(helpLink && {
          cursor: platformEnv.isNativeAndroid ? undefined : 'pointer',
          px: '$2',
          py: '$1',
          mx: '$-2',
          my: '$-1',
          borderRadius: '$2',
          hoverStyle: {
            bg: '$bgHover',
          },
          pressStyle: {
            bg: '$bgActive',
          },
          onPress: () => {
            openUrlExternal(helpLink);
          },
        })}
      >
        <SizableText
          size="$headingMd"
          $gtMd={{
            size: '$headingSm',
          }}
        >
          {defaultTitle}
        </SizableText>
        {helpLink ? (
          <Icon name="QuestionmarkOutline" size="$4" color="$iconSubdued" />
        ) : null}
      </XStack>
      <IconButton
        testID="address-type-selector-icon-btn"
        $gtMd={{
          display: 'none',
        }}
        icon="CrossedSmallOutline"
        variant="tertiary"
        onPress={() => {
          closePopover();
        }}
      />
    </XStack>
  );
};

function AddressTypeSelectorPopoverContent({
  stableContextValue,
  dynamicContextValue,
  networkAccounts,
  refreshNetworkAccounts,
  selectorTitle,
  selectorHelpLink,
  ...props
}: IProps & {
  stableContextValue: ContextType<typeof AddressTypeSelectorStableContext>;
  dynamicContextValue: ContextType<typeof AddressTypeSelectorDynamicContext>;
  networkAccounts: IDerivedAccount[];
  refreshNetworkAccounts: () => Promise<void>;
  selectorTitle: IProps['title'];
  selectorHelpLink: string;
}) {
  const { open: isOpen, closePopover } = usePopoverContext();
  const handleClosePopover = useCallback(
    () => closePopover?.(),
    [closePopover],
  );

  return (
    <AccountSelectorProviderMirror
      config={accountSelectorMirrorConfig}
      enabledNum={accountSelectorMirrorEnabledNum}
    >
      <AddressTypeSelectorStableContext.Provider value={stableContextValue}>
        <AddressTypeSelectorDynamicContext.Provider value={dynamicContextValue}>
          <AddressTypeSelectorContent
            {...props}
            isOpen={isOpen}
            closePopover={handleClosePopover}
            networkAccounts={networkAccounts}
            refreshNetworkAccounts={refreshNetworkAccounts}
            selectorTitle={
              <SelectorTitle
                title={selectorTitle}
                helpLink={selectorHelpLink}
                closePopover={handleClosePopover}
              />
            }
          />
        </AddressTypeSelectorDynamicContext.Provider>
      </AddressTypeSelectorStableContext.Provider>
    </AccountSelectorProviderMirror>
  );
}

function AddressTypeSelector(props: IProps) {
  const {
    walletId,
    networkId,
    indexedAccountId,
    title,
    helpLink: helpLinkProp,
    renderSelectorTrigger,
    tokenMap: tokenMapProp,
    activeDeriveType: activeDeriveTypeProp,
    activeDeriveInfo: activeDeriveInfoProp,
    disableSelector,
    showTriggerWhenDisabled = false,
    placement,
    doubleConfirm,
    offset,
    refreshOnOpen = false,
    whenCollapsed,
    revalidateCollapseOnFocus = false,
    onSelect,
    testID,
  } = props;

  const { network } = useAccountData({
    networkId,
  });

  const helpLink = useMemo(() => {
    const impl = networkUtils.getNetworkImpl({ networkId });
    return helpLinkProp || helpLinkMap[impl];
  }, [networkId, helpLinkProp]);

  const isSelectorDisabled = useMemo(() => {
    return disableSelector ?? accountUtils.isOthersWallet({ walletId });
  }, [disableSelector, walletId]);

  const [activeDeriveType, setActiveDeriveType] = useState<
    IAccountDeriveTypes | undefined
  >();

  const [creatingDeriveType, setCreatingDeriveType] = useState<
    IAccountDeriveTypes | undefined
  >(undefined);

  const [tokenMap, setTokenMap] = useState<
    Record<string, ITokenFiat> | undefined
  >();

  const [isFetchingTokenMap, setIsFetchingTokenMap] = useState(false);
  const [isCreatingAddress, setIsCreatingAddress] = useState(false);

  const { isAddressTypeHidden: isHiddenByCollapse } =
    useDeriveTypesCollapseState({
      networkId,
      walletId,
      indexedAccountId,
      activeDeriveType,
      enabled: whenCollapsed === 'hide',
      revalidateOnFocus: revalidateCollapseOnFocus,
    });

  const { result: accountResult, run: refreshNetworkAccounts } =
    usePromiseResult(async () => {
      const result =
        await backgroundApiProxy.serviceAccount.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes(
          {
            networkId,
            indexedAccountId,
          },
        );

      return {
        networkId,
        indexedAccountId,
        networkAccounts: result.networkAccounts,
      };
    }, [networkId, indexedAccountId]);
  const networkAccounts =
    accountResult?.networkId === networkId &&
    accountResult.indexedAccountId === indexedAccountId
      ? accountResult.networkAccounts
      : EMPTY_DERIVED_ACCOUNTS;
  const balanceAccountIds = useMemo(
    () =>
      [
        ...new Set(
          networkAccounts.flatMap(({ account }) =>
            account?.id ? [account.id] : [],
          ),
        ),
      ].toSorted(),
    [networkAccounts],
  );

  const activeDeriveInfo = useMemo(() => {
    if (activeDeriveInfoProp) {
      return activeDeriveInfoProp;
    }

    return networkAccounts.find((item) => item.deriveType === activeDeriveType)
      ?.deriveInfo;
  }, [activeDeriveInfoProp, networkAccounts, activeDeriveType]);

  const stableContextValue = useMemo(
    () => ({
      tokenMap,
      networkId,
      networkLogoURI: network?.logoURI,
      isFetchingTokenMap,
    }),
    [tokenMap, networkId, network?.logoURI, isFetchingTokenMap],
  );

  const dynamicContextValue = useMemo(
    () => ({
      activeDeriveType,
      creatingDeriveType,
      isCreatingAddress,
      setIsCreatingAddress,
      setActiveDeriveType,
      setCreatingDeriveType,
    }),
    [
      activeDeriveType,
      creatingDeriveType,
      isCreatingAddress,
      setIsCreatingAddress,
      setActiveDeriveType,
      setCreatingDeriveType,
    ],
  );

  useEffect(() => {
    const fetchDefaultDeriveType = async () => {
      const defaultDeriveType =
        await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
          networkId,
        });
      setActiveDeriveType(defaultDeriveType);
    };

    if (!activeDeriveTypeProp) {
      void fetchDefaultDeriveType();
    } else {
      setActiveDeriveType(activeDeriveTypeProp);
    }
  }, [activeDeriveTypeProp, networkId]);

  const refreshTokenMap = useCallback(
    (accountIds: string[]) => {
      let active = true;
      const fetchBalances = async () => {
        if (!accountIds.length) {
          setTokenMap(undefined);
          setIsFetchingTokenMap(false);
          return;
        }
        setIsFetchingTokenMap(true);
        try {
          const balances = await Promise.all(
            accountIds.map((accountId) =>
              backgroundApiProxy.serviceToken.fetchAccountTokens({
                accountId,
                mergeTokens: true,
                networkId,
                flag: 'address-type-selector',
                indexedAccountId,
              }),
            ),
          );
          if (active) {
            const { tokenListMap } = getMergedDeriveTokenData({
              data: balances,
              mergeDeriveAssetsEnabled: false,
            });
            setTokenMap(tokenListMap);
          }
        } catch (error) {
          // Native and extension preserve the error name across runtimes.
          const isAborted =
            errorToastUtils.isUserCancelStyleError(error) ||
            (error as Error | undefined)?.name === 'CanceledError';
          if (active && !isAborted) {
            defaultLogger.token.request.fetchAccountTokensFailed({
              errorMessage: (error as Error | undefined)?.message,
              errorName: (error as Error | undefined)?.name,
              flag: 'address-type-selector',
              networkId,
            });
          }
        } finally {
          if (active) {
            setIsFetchingTokenMap(false);
          }
        }
      };
      void fetchBalances();
      return () => {
        active = false;
      };
    },
    [networkId, indexedAccountId],
  );

  useEffect(() => {
    if (tokenMapProp) {
      setTokenMap(tokenMapProp);
      setIsFetchingTokenMap(false);
      return;
    }
    if (!refreshOnOpen && !isHiddenByCollapse) {
      return refreshTokenMap(balanceAccountIds);
    }
  }, [
    tokenMapProp,
    refreshTokenMap,
    balanceAccountIds,
    refreshOnOpen,
    isHiddenByCollapse,
  ]);

  useEffect(() => {
    const fn = () => {
      void refreshNetworkAccounts();
    };
    appEventBus.on(EAppEventBusNames.AccountUpdate, fn);
    appEventBus.on(EAppEventBusNames.WalletUpdate, fn);
    return () => {
      appEventBus.off(EAppEventBusNames.AccountUpdate, fn);
      appEventBus.off(EAppEventBusNames.WalletUpdate, fn);
    };
  }, [refreshNetworkAccounts]);

  const skipWhenCollapsed = whenCollapsed === 'skip';
  const [isPopoverOpen, setIsPopoverOpen] = useState(false);
  // The menu content remounts when switching between a sheet and a popover.
  useDeepCompareEffect(() => {
    if (!isPopoverOpen) return;
    if (isHiddenByCollapse || isSelectorDisabled) {
      setIsPopoverOpen(false);
      return;
    }
    if (refreshOnOpen) {
      return refreshTokenMap(balanceAccountIds);
    }
  }, [
    isPopoverOpen,
    isHiddenByCollapse,
    isSelectorDisabled,
    refreshOnOpen,
    refreshTokenMap,
    balanceAccountIds,
  ]);

  // On narrow web layouts the popover reports a single press twice, which
  // would run a skipped entry (open a page, start a purchase) twice.
  const isSkipPressPendingRef = useRef(false);
  // A lookup answered after the selector left, or moved to another account,
  // belongs to a press that no longer applies.
  const isMountedRef = useIsMounted();
  const accountKey = `${networkId}__${indexedAccountId}`;
  const accountKeyRef = useRef(accountKey);
  useEffect(() => {
    accountKeyRef.current = accountKey;
  }, [accountKey]);

  const handleOpenChange = async (open: boolean) => {
    if (
      open &&
      skipWhenCollapsed &&
      indexedAccountId &&
      canDeriveTypesCollapse({ networkId, walletId })
    ) {
      if (isSkipPressPendingRef.current) {
        return;
      }
      isSkipPressPendingRef.current = true;
      try {
        const state = await backgroundApiProxy.serviceToken
          .getDeriveTypesCollapseState({ networkId, indexedAccountId })
          // A failed lookup falls through to the list, which is always safe.
          .catch(() => undefined);
        if (!isMountedRef.current || accountKeyRef.current !== accountKey) {
          return;
        }
        if (state?.collapsed) {
          try {
            await onSelect?.(state.defaultNetworkAccount);
          } catch (error) {
            // A failed action is reported like any other, never answered with
            // the list this account no longer shows.
            errorToastUtils.showToastOfError(error);
          }
          return;
        }
      } finally {
        isSkipPressPendingRef.current = false;
      }
    }
    if (skipWhenCollapsed || refreshOnOpen) {
      setIsPopoverOpen(open);
    }
    if (!open && doubleConfirm) {
      void backgroundApiProxy.serviceNetwork
        .getGlobalDeriveTypeOfNetwork({
          networkId,
        })
        .then((deriveType) => {
          setActiveDeriveType(deriveType);
        });
    }
  };

  if (isHiddenByCollapse) {
    return null;
  }

  if (isSelectorDisabled) {
    return showTriggerWhenDisabled
      ? (renderSelectorTrigger ?? (
          <AddressTypeSelectorTrigger
            activeDeriveInfo={activeDeriveInfo}
            disableSelector={isSelectorDisabled}
            testID={testID}
          />
        ))
      : null;
  }

  return (
    <Popover
      offset={offset}
      placement={placement}
      title=""
      showHeader={false}
      renderTrigger={
        renderSelectorTrigger ?? (
          <AddressTypeSelectorTrigger
            activeDeriveInfo={activeDeriveInfo}
            testID={testID}
          />
        )
      }
      renderContent={
        <AddressTypeSelectorPopoverContent
          {...props}
          stableContextValue={stableContextValue}
          dynamicContextValue={dynamicContextValue}
          networkAccounts={networkAccounts}
          refreshNetworkAccounts={refreshNetworkAccounts}
          selectorTitle={title}
          selectorHelpLink={helpLink}
        />
      }
      open={skipWhenCollapsed ? isPopoverOpen : undefined}
      onOpenChange={(open) => {
        void handleOpenChange(open);
      }}
      floatingPanelProps={{
        width: '$80',
      }}
    />
  );
}

export default memo(AddressTypeSelector);
