/* eslint-disable react/no-unstable-nested-components */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useRoute } from '@react-navigation/core';
import { isEmpty, uniqBy } from 'lodash';
import { useIntl } from 'react-intl';

import type {
  IActionListSection,
  IListViewProps,
  ISectionListProps,
  IStackProps,
} from '@onekeyhq/components';
import {
  ActionList,
  Badge,
  Button,
  Empty,
  Icon,
  IconButton,
  Page,
  Popover,
  ScrollView,
  SizableText,
  Spinner,
  Stack,
  Toast,
  XStack,
  runAfterActionListClose,
  useClipboard,
  useMedia,
  usePopoverContext,
} from '@onekeyhq/components';
import { HeaderIconButton } from '@onekeyhq/components/src/layouts/Navigation/Header';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import type {
  IAppPagerPage,
  IAppPagerRef,
} from '@onekeyhq/kit/src/components/AppPager/types';
import { NetworkAvatar } from '@onekeyhq/kit/src/components/NetworkAvatar';
import {
  TabletModalContainer,
  useTabletModalPageWidth,
} from '@onekeyhq/kit/src/components/TabletHomeContainer';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import {
  canDeriveTypesCollapse,
  useDeriveTypesCollapseState,
} from '@onekeyhq/kit/src/hooks/useDeriveTypesCollapseState';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { openTokenDetailsUrl } from '@onekeyhq/kit/src/utils/explorerUtils';
import { formatPrivacyChainPoolKindLabel } from '@onekeyhq/kit/src/utils/privacyChainEndpointLabel';
import type {
  IAccountDeriveInfo,
  IAccountDeriveTypes,
  IVaultSettings,
} from '@onekeyhq/kit-bg/src/vaults/types';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EModalAssetDetailRoutes,
  IModalAssetDetailsParamList,
} from '@onekeyhq/shared/src/routes/assetDetails';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { getPrivacyChainMainPools } from '@onekeyhq/shared/src/utils/privacyChainDisplayUtils';
import {
  createTimeoutPromise,
  waitAsync,
} from '@onekeyhq/shared/src/utils/promiseUtils';
import {
  buildTokenListMapKey,
  sortTokensCommon,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import type {
  IAccountToken,
  IFetchTokenDetailItem,
  IToken,
  ITokenFiat,
} from '@onekeyhq/shared/types/token';

import { AssetDetailsTestIDs } from '../../testIDs';

import {
  TokenDetailsContext,
  buildTokenDetailsKey,
  useTokenDetailsContext,
} from './TokenDetailsContext';
import TokenDetailsFooter from './TokenDetailsFooter';
import { enableNetworkInAllNetworksOnce } from './tokenDetailsNetworkAutoEnable';
import TokenDetailsOverview from './TokenDetailsOverview';
import { TokenDetailsPager } from './TokenDetailsPager';
import TokenDetailsTabToolbar from './TokenDetailsTabToolbar';
import TokenDetailsViews from './TokenDetailsView';
import { useAggregateTokenDetails } from './useAggregateTokenDetails';
import { preloadLocalWalletPool } from './useLocalWalletPool';

import type { ITokenDetailsContextValue } from './TokenDetailsContext';
import type { RouteProp } from '@react-navigation/core';

const num = 0;

export type IProps = {
  accountId: string;
  networkId: string;
  walletId: string;
  tokenInfo: IToken;
  tokenMap?: Record<string, ITokenFiat>;
  allowTokenMapAsInitialDetails?: boolean;
  isBlocked?: boolean;
  riskyTokens?: string[];
  isAllNetworks?: boolean;
  isTabView?: boolean;
  listViewContentContainerStyle?: IListViewProps<IAccountHistoryTx>['contentContainerStyle'];
  indexedAccountId?: string;
  inTabList?: boolean;
  ListHeaderComponent?: ISectionListProps<any>['ListHeaderComponent'];
  deriveInfo?: IAccountDeriveInfo;
  deriveType?: IAccountDeriveTypes;
  allNetworksState?: {
    disabledNetworks: Record<string, boolean>;
    enabledNetworks: Record<string, boolean>;
  };
  refreshAllNetworkState?: () => void;
  privacyHistoryPoolId?: number;
  starknetPrivacyMode?: 'public' | 'private';
  // The page's own settings, so a privacy chain's header lays out from its
  // first frame instead of after its own read.
  privacyChainVaultSettings?: IVaultSettings;
} & IStackProps;

// How long a privacy chain's page holds its spinner for whether privacy is on.
const PRIVACY_CHAIN_LAYOUT_WAIT_MS = 300;

function AggregateTokenExplorerButton({
  networkId,
  tokenAddress,
  iconSize,
  title,
}: {
  networkId?: string;
  tokenAddress: string;
  iconSize: '$4' | '$5';
  title: string;
}) {
  const { closePopover } = usePopoverContext();
  const handlePress = useCallback(async () => {
    // On iOS the popover is a native sheet and the explorer opens in
    // SFSafariViewController, presented on the topmost view controller. If it
    // is presented while the sheet is still dismissing, UIKit drops the
    // presentation and the tap does nothing, so wait for the sheet to close.
    await closePopover?.();
    await openTokenDetailsUrl({
      networkId: networkId ?? '',
      tokenAddress,
    });
  }, [closePopover, networkId, tokenAddress]);
  return (
    <IconButton
      testID={AssetDetailsTestIDs.openExplorerBtn}
      title={title}
      iconSize={iconSize}
      variant="tertiary"
      icon="OpenOutline"
      iconColor="$iconSubdued"
      size="small"
      onPress={handlePress}
    />
  );
}

function TokenDetailsView() {
  const intl = useIntl();

  const route =
    useRoute<
      RouteProp<
        IModalAssetDetailsParamList,
        EModalAssetDetailRoutes.TokenDetails
      >
    >();

  const { copyText } = useClipboard();

  const { updateTokenMetadata, batchUpdateTokenDetails, tokenAccountMap } =
    useTokenDetailsContext();

  const {
    accountId,
    networkId,
    walletId,
    tokenInfo,
    isAllNetworks,
    indexedAccountId,
    tokenMap,
    aggregateTokens: aggregateTokensParam,
    accountAddress,
  } = route.params;

  const { gtMd } = useMedia();

  const tabsRef = useRef<IAppPagerRef | null>(null);

  const [activeTabKey, setActiveTabKey] = useState<string>();

  const { vaultSettings, network } = useAccountData({ networkId });

  // Settings decide pool tabs vs a single view; a privacy chain waits for
  // them so it does not open as a plain token first, and briefly for whether
  // privacy is on, so it opens as the balance or the enable card, not both.
  const isPrivacyChain = networkUtils.isLocalWalletNetwork({ networkId });
  const privacyChainAccountId = isPrivacyChain
    ? (tokenInfo.accountId ?? accountId)
    : undefined;
  const { result: preloadedPrivacyChainAccountId } =
    usePromiseResult(async () => {
      if (!privacyChainAccountId) return undefined;
      await createTimeoutPromise({
        asyncFunc: () =>
          preloadLocalWalletPool({
            networkId,
            accountId: privacyChainAccountId,
          }).catch(() => undefined),
        timeout: PRIVACY_CHAIN_LAYOUT_WAIT_MS,
        timeoutResult: undefined,
      });
      return privacyChainAccountId;
    }, [networkId, privacyChainAccountId]);
  const isPrivacyChainLoading =
    isPrivacyChain &&
    (!vaultSettings ||
      preloadedPrivacyChainAccountId !== privacyChainAccountId);
  const privacyChainVaultSettings = isPrivacyChain ? vaultSettings : undefined;

  const {
    result: { tokens },
    isLoading: isLoadingTokens,
  } = usePromiseResult(
    async () => {
      if (tokenInfo.isAggregateToken) {
        // getAllAggregateTokenInfo() filters members by the merged network
        // registry (presets + server-delivered chains, delisted dropped): a
        // stale aggregate-token cache persisted by an older app version may
        // still reference delisted networks, and getNetworkSafe() cannot
        // detect them because the custom network cache may still mark them
        // as LISTED.
        const { allAggregateTokenMap } =
          await backgroundApiProxy.serviceToken.getAllAggregateTokenInfo();
        const aggregateTokens: IAccountToken[] = [];

        const { unavailableItems } =
          await backgroundApiProxy.serviceNetwork.getChainSelectorNetworksCompatibleWithAccountId(
            { accountId, walletId },
          );

        let tokenAccountId;
        let tokenAccountAddress;

        if (accountUtils.isOthersWallet({ walletId })) {
          tokenAccountId = accountId;
          tokenAccountAddress = accountAddress;
        }

        for (const aggregateToken of allAggregateTokenMap?.[tokenInfo.$key]
          ?.tokens ?? []) {
          if (
            aggregateToken.networkId &&
            !unavailableItems.find(
              (item) => item.id === aggregateToken.networkId,
            )
          ) {
            const [deriveType, tokenNetwork] = await Promise.all([
              backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
                networkId: aggregateToken.networkId ?? '',
              }),
              backgroundApiProxy.serviceNetwork.getNetworkSafe({
                networkId: aggregateToken.networkId ?? '',
              }),
            ]);

            // Null-safety only: delisted-network members are already
            // filtered out by getAllAggregateTokenInfo() above.
            if (tokenNetwork) {
              if (!accountUtils.isOthersWallet({ walletId })) {
                try {
                  const { accounts } =
                    await backgroundApiProxy.serviceAccount.getAccountsByIndexedAccounts(
                      {
                        indexedAccountIds: [indexedAccountId ?? ''],
                        networkId: aggregateToken.networkId ?? '',
                        deriveType: deriveType ?? 'default',
                      },
                    );
                  tokenAccountId = accounts[0]?.id ?? '';
                  tokenAccountAddress = accounts[0]?.address ?? '';
                } catch {
                  tokenAccountId = undefined;
                  tokenAccountAddress = undefined;
                }
              }

              const originalToken = aggregateTokensParam?.find(
                (t) =>
                  t.address === aggregateToken.address &&
                  t.networkId === aggregateToken.networkId,
              );

              if (originalToken) {
                aggregateTokens.push({
                  ...originalToken,
                  accountId: originalToken.accountId ?? tokenAccountId ?? '',
                  networkShortName: tokenNetwork.shortname,
                });
              } else {
                aggregateTokens.push({
                  ...aggregateToken,
                  accountId: tokenAccountId ?? '',
                  networkName: tokenNetwork.name,
                  networkShortName: tokenNetwork.shortname,
                  $key: buildTokenListMapKey({
                    networkId: aggregateToken.networkId ?? '',
                    accountAddress: tokenAccountAddress ?? '',
                    tokenAddress: aggregateToken.address ?? '',
                  }),
                });
              }
            }
          }
        }

        return {
          tokens: uniqBy(
            sortTokensCommon({
              tokens: aggregateTokens,
              tokenListMap: tokenMap ?? {},
            }),
            (token) => token.$key,
          ),
        };
      }

      return {
        tokens: [tokenInfo],
      };
    },
    [
      tokenInfo,
      accountId,
      walletId,
      tokenMap,
      aggregateTokensParam,
      indexedAccountId,
      accountAddress,
    ],
    {
      watchLoading: true,
      initResult: {
        tokens: [],
      },
    },
  );

  // A stale aggregate-token cache may shrink a group below two members after
  // the delisted-network filtering above. Degrade instead of letting the page
  // fall back to the aggregate descriptor (mock networkId `aggregate--0`):
  // a single surviving member becomes the current token, and an empty group
  // renders an unavailable state.
  const effectiveTokenInfo = useMemo(() => {
    if (
      tokenInfo.isAggregateToken &&
      isLoadingTokens === false &&
      tokens.length === 1
    ) {
      return tokens[0];
    }
    return tokenInfo;
  }, [tokenInfo, isLoadingTokens, tokens]);

  const isAggregateTokenUnavailable =
    tokenInfo.isAggregateToken &&
    isLoadingTokens === false &&
    tokens.length === 0;

  const { result: allNetworksState, run: refreshAllNetworkState } =
    usePromiseResult(
      async () => {
        if (isAllNetworks) {
          return backgroundApiProxy.serviceAllNetwork.getAllNetworksState();
        }
        return {
          disabledNetworks: {},
          enabledNetworks: {},
        };
      },
      [isAllNetworks],
      {
        initResult: {
          disabledNetworks: {},
          enabledNetworks: {},
        },
      },
    );

  const renderAggregateTokens = useCallback(() => {
    const explorerTitle = intl.formatMessage({
      id: ETranslations.global_view_in_blockchain_explorer,
    });
    return (
      <ScrollView
        contentContainerStyle={{
          gap: '$5',
          px: '$5',
          pt: '$2',
          pb: '$5',
          $gtMd: {
            px: '$3',
            py: '$2.5',
            gap: '$3',
          },
        }}
      >
        <SizableText
          $md={{
            display: 'none',
          }}
          size="$headingSm"
        >
          {intl.formatMessage({
            id: ETranslations.global_contract_address,
          })}
        </SizableText>
        {tokens.map((token) => (
          <XStack
            key={token.$key}
            alignItems="center"
            gap="$3"
            $gtMd={{
              gap: '$2',
            }}
          >
            <NetworkAvatar
              networkId={token.networkId}
              size={gtMd ? '$4' : '$6'}
            />
            <SizableText
              size="$bodyLg"
              flex={1}
              numberOfLines={1}
              $gtMd={{
                size: '$bodyMd',
              }}
            >
              {token.networkName}
            </SizableText>
            {!token.address ? null : (
              <XStack gap="$3" alignItems="center">
                <Button
                  testID="asset-details-btn"
                  size="small"
                  variant="tertiary"
                  // The children are a row, not a label. Wrapped in the
                  // button's text they become an inline view that iOS
                  // places on the text baseline, 3pt above the centre the
                  // open-explorer button sits on (OK-67063).
                  childrenAsText={false}
                  onPress={() => copyText(token.address)}
                >
                  <XStack alignItems="center" gap="$2">
                    <SizableText
                      fontFamily="$monoRegular"
                      size="$bodyLg"
                      $gtMd={{
                        size: '$bodyMd',
                      }}
                      color="$textSubdued"
                    >
                      {accountUtils.shortenAddress({
                        address: token.address,
                        leadingLength: gtMd ? 6 : 4,
                        trailingLength: 4,
                      })}
                    </SizableText>
                    <Icon
                      name="Copy3Outline"
                      size="$5"
                      color="$iconSubdued"
                      $gtMd={{
                        size: '$4',
                      }}
                    />
                  </XStack>
                </Button>
                <AggregateTokenExplorerButton
                  networkId={token.networkId}
                  tokenAddress={token.address}
                  iconSize={gtMd ? '$4' : '$5'}
                  title={explorerTitle}
                />
              </XStack>
            )}
          </XStack>
        ))}
      </ScrollView>
    );
  }, [intl, tokens, gtMd, copyText]);

  const headerRight = useCallback(() => {
    const sections: IActionListSection[] = [];

    // While the aggregate group is still resolving, or resolved with no valid
    // member, there is no concrete network to copy a contract from or jump to.
    if (
      tokenInfo.isAggregateToken &&
      (isLoadingTokens !== false || tokens.length === 0)
    ) {
      return null;
    }

    if (
      tokenInfo.isAggregateToken &&
      tokens.length > 1 &&
      !tokenInfo.isNative
    ) {
      return (
        <Popover
          title={intl.formatMessage({
            id: ETranslations.global_contract_address,
          })}
          renderTrigger={
            <HeaderIconButton
              testID={AssetDetailsTestIDs.headerInfoBtn}
              icon="InfoCircleOutline"
            />
          }
          renderContent={renderAggregateTokens}
          floatingPanelProps={{
            width: 320,
            maxHeight: 372,
          }}
        />
      );
    }

    if (!effectiveTokenInfo?.isNative) {
      sections.push({
        items: [
          {
            label: intl.formatMessage({
              id: ETranslations.global_copy_token_contract,
            }),
            icon: 'Copy3Outline',
            onPress: () => copyText(effectiveTokenInfo?.address ?? ''),
          },
        ],
      });

      if (effectiveTokenInfo?.address) {
        sections[0].items.push({
          label: intl.formatMessage({
            id: ETranslations.global_view_in_blockchain_explorer,
          }),
          icon: 'OpenOutline',
          onPress: (close) =>
            runAfterActionListClose(
              close,
              () =>
                openTokenDetailsUrl({
                  networkId: effectiveTokenInfo.networkId ?? '',
                  tokenAddress: effectiveTokenInfo?.address,
                }),
              { waitForAnimation: false },
            ),
        });
      }
    }

    return isEmpty(sections) ? null : (
      <ActionList
        title={intl.formatMessage({ id: ETranslations.global_more })}
        renderTrigger={
          <HeaderIconButton
            testID={AssetDetailsTestIDs.headerMoreBtn}
            icon="DotHorOutline"
          />
        }
        sections={sections}
      />
    );
  }, [
    tokenInfo.isAggregateToken,
    tokenInfo?.isNative,
    effectiveTokenInfo?.isNative,
    effectiveTokenInfo?.address,
    effectiveTokenInfo.networkId,
    isLoadingTokens,
    tokens.length,
    intl,
    renderAggregateTokens,
    copyText,
  ]);

  const { result, isLoading } = usePromiseResult(
    async () => {
      if (
        !tokenInfo.networkId ||
        !indexedAccountId ||
        !vaultSettings?.mergeDeriveAssetsEnabled
      )
        return;
      const r =
        await backgroundApiProxy.serviceAccount.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes(
          {
            networkId: tokenInfo.networkId ?? '',
            indexedAccountId,
          },
        );
      await waitAsync(600);
      return r;
    },
    [indexedAccountId, tokenInfo, vaultSettings?.mergeDeriveAssetsEnabled],
    {
      watchLoading: true,
    },
  );

  // A collapsed account shows its default address type alone. The route's
  // accountId is whichever derive type the merged Home row happened to carry,
  // so the default type's account is used instead. An entry that passes no
  // indexed account never gets one here, so it is never collapsed.
  const collapseNetworkId = tokenInfo.networkId ?? networkId;
  const [collapseRevision, setCollapseRevision] = useState(0);
  const {
    isReady: isCollapseStateReady,
    defaultNetworkAccount: collapsedNetworkAccount,
  } = useDeriveTypesCollapseState({
    networkId: collapseNetworkId,
    walletId,
    indexedAccountId,
    enabled: !!indexedAccountId,
    revision: collapseRevision,
  });
  // The default address type can change while this page is open, e.g. from
  // the address type menu of the receive page above it. Whether the account
  // collapses depends on that default, so the page decides again on every
  // change, collapsed or not, even while the previous decision is pending.
  const followsDefaultType =
    !!indexedAccountId &&
    canDeriveTypesCollapse({ networkId: collapseNetworkId, walletId });
  useEffect(() => {
    if (!followsDefaultType) {
      return;
    }
    const networkImpl = networkUtils.getNetworkImpl({
      networkId: collapseNetworkId,
    });
    const onGlobalDeriveTypeUpdate = ({
      networkImpl: updatedImpl,
    }: {
      networkImpl: string;
    }) => {
      if (updatedImpl === networkImpl) {
        setCollapseRevision((revision) => revision + 1);
      }
    };
    appEventBus.on(
      EAppEventBusNames.GlobalDeriveTypeUpdate,
      onGlobalDeriveTypeUpdate,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.GlobalDeriveTypeUpdate,
        onGlobalDeriveTypeUpdate,
      );
    };
  }, [followsDefaultType, collapseNetworkId]);

  const listViewContentContainerStyle = useMemo(() => ({ pt: '$5' }), []);

  const overviewTabName = intl.formatMessage({
    id: ETranslations.global_overview,
  });

  // Build unique tab names for aggregate tokens to avoid
  // "Tab names must be unique" crash in collapsible-tab-view.
  // Naming rules:
  //   1. Use networkName as-is when unique (e.g. "Ethereum", "BNB Chain")
  //   2. Fallback to networkId if networkName is empty (e.g. "evm--1")
  //   3. Append networkShortName for duplicates (e.g. "Ethereum(ETH)", "Ethereum(ARB)")
  //   4. Append numeric suffix as final deduplicate guard (e.g. "Ethereum(ETH) 2")
  // The Overview tab name is reserved up front so no network tab can collide
  // with it.
  const uniqueTabNames = useMemo(() => {
    const nameCount = new Map<string, number>();
    for (const token of tokens) {
      const baseName = token.networkName || token.networkId || token.$key;
      nameCount.set(baseName, (nameCount.get(baseName) ?? 0) + 1);
    }
    const nameMap = new Map<string, string>();
    const usedNames = new Set<string>([overviewTabName]);
    for (const token of tokens) {
      const baseName = token.networkName || token.networkId || token.$key;
      let name = baseName;
      if ((nameCount.get(baseName) ?? 0) > 1) {
        const suffix = token.networkShortName || token.networkId || '';
        name = suffix ? `${baseName}(${suffix})` : baseName;
      }
      if (usedNames.has(name)) {
        let i = 2;
        while (usedNames.has(`${name} ${i}`)) i += 1;
        name = `${name} ${i}`;
      }
      usedNames.add(name);
      nameMap.set(token.$key, name);
    }
    return nameMap;
  }, [tokens, overviewTabName]);

  // Overview can backfill missing balances after the route snapshot is taken.
  // Follow its live fiat order without changing the tokens used to seed details.
  const { rows: aggregateRows } = useAggregateTokenDetails({
    tokens,
    tokenMap,
  });
  const aggregateTabs = useMemo(() => {
    if (aggregateRows.length <= 1) {
      return undefined;
    }
    return [
      { name: overviewTabName, token: undefined as IAccountToken | undefined },
      ...aggregateRows.map(({ token }) => ({
        name: uniqueTabNames.get(token.$key) ?? token.$key,
        token,
      })),
    ];
  }, [aggregateRows, overviewTabName, uniqueTabNames]);

  useEffect(() => {
    if (
      activeTabKey &&
      !aggregateTabs?.some((tab) => tab.token?.$key === activeTabKey)
    ) {
      setActiveTabKey(undefined);
    }
  }, [activeTabKey, aggregateTabs]);

  const jumpToMemberTab = useCallback(
    (token: IAccountToken) => {
      tabsRef.current?.jumpToTab(uniqueTabNames.get(token.$key) ?? token.$key);
    },
    [uniqueTabNames],
  );

  // Overview uses the largest holding for its market data.
  const activeFooterToken = useMemo(
    () =>
      aggregateRows.find(({ token }) => token.$key === activeTabKey)?.token ??
      aggregateRows[0]?.token,
    [activeTabKey, aggregateRows],
  );
  const activeFooterNetworkId = activeFooterToken?.networkId ?? networkId;

  // Updating the context from the hook result (not inside the promise body)
  // keeps usePromiseResult's stale-run protection: a slow response for a
  // previously active tab can no longer overwrite the current tab's market
  // data during fast tab switches.
  const { result: footerTokenMetadata } = usePromiseResult(async () => {
    if (!activeFooterToken) return undefined;

    const resp = await backgroundApiProxy.serviceToken.fetchTokenInfoOnly({
      networkId: activeFooterNetworkId,
      tokenAddress: activeFooterToken.address,
    });
    return {
      price: resp?.price ?? 0,
      priceChange24h: resp?.price24h ?? 0,
      coingeckoId: resp?.info?.coingeckoId ?? '',
      networkId: activeFooterNetworkId,
      tokenAddress: activeFooterToken.address,
      currency: resp?.currency,
    };
  }, [activeFooterNetworkId, activeFooterToken]);

  useEffect(() => {
    if (footerTokenMetadata) {
      updateTokenMetadata(footerTokenMetadata);
    }
  }, [footerTokenMetadata, updateTokenMetadata]);

  const tabs = useMemo<IAppPagerPage[]>(() => {
    if (aggregateTabs) {
      return aggregateTabs.map(({ name, token }) =>
        token
          ? {
              key: token.$key,
              name,
              children: (
                <TokenDetailsViews
                  inTabList
                  isTabView
                  // An address created since the page opened is only in the
                  // page's own map.
                  accountId={
                    token.accountId ||
                    tokenAccountMap[`${token.networkId}_${token.address}`] ||
                    ''
                  }
                  networkId={token.networkId ?? ''}
                  walletId={walletId}
                  tokenInfo={token}
                  tokenMap={tokenMap}
                  isAllNetworks={isAllNetworks}
                  listViewContentContainerStyle={listViewContentContainerStyle}
                  indexedAccountId={indexedAccountId}
                  allNetworksState={allNetworksState}
                  refreshAllNetworkState={refreshAllNetworkState}
                />
              ),
            }
          : {
              key: 'aggregate-overview',
              name,
              children: (
                <TokenDetailsOverview
                  accountId={accountId}
                  networkId={networkId}
                  walletId={walletId}
                  indexedAccountId={indexedAccountId}
                  tokenInfo={tokenInfo}
                  tokens={tokens}
                  tokenMap={tokenMap}
                  isAllNetworks={isAllNetworks}
                  onSelectToken={jumpToMemberTab}
                />
              ),
            },
      );
    }

    if (networkId && walletId) {
      if (
        vaultSettings?.localWallet?.balanceShape === 'pooled' &&
        vaultSettings.localWallet.pools
      ) {
        return getPrivacyChainMainPools(vaultSettings.localWallet.pools).map(
          (pool) => ({
            key: String(pool.id),
            name: formatPrivacyChainPoolKindLabel({ intl, kind: pool.kind }),
            children: (
              <TokenDetailsViews
                inTabList
                isTabView
                accountId={tokenInfo.accountId ?? ''}
                networkId={tokenInfo.networkId ?? ''}
                walletId={walletId}
                tokenInfo={tokenInfo}
                tokenMap={tokenMap}
                isAllNetworks={isAllNetworks}
                listViewContentContainerStyle={listViewContentContainerStyle}
                indexedAccountId={indexedAccountId}
                privacyHistoryPoolId={pool.id}
                privacyChainVaultSettings={privacyChainVaultSettings}
              />
            ),
          }),
        );
      }

      if (vaultSettings?.mergeDeriveAssetsEnabled) {
        return (
          result?.networkAccounts.map((item, index) => ({
            key: item.account?.id ?? `${networkId}:${item.deriveType}`,
            name: item.deriveInfo.labelKey
              ? intl.formatMessage({ id: item.deriveInfo.labelKey })
              : (item.deriveInfo.label ?? String(index)),
            children: (
              <TokenDetailsViews
                inTabList
                isTabView
                accountId={item.account?.id ?? ''}
                networkId={tokenInfo.networkId ?? ''}
                walletId={walletId}
                deriveInfo={item.deriveInfo}
                deriveType={item.deriveType}
                tokenInfo={tokenInfo}
                tokenMap={tokenMap}
                allowTokenMapAsInitialDetails={false}
                isAllNetworks={isAllNetworks}
                listViewContentContainerStyle={listViewContentContainerStyle}
                indexedAccountId={indexedAccountId}
              />
            ),
          })) ?? []
        );
      }

      return [
        {
          key: String(tokenInfo.$key),
          name: '',
          children: (
            <TokenDetailsViews
              accountId={tokenInfo.accountId ?? ''}
              networkId={tokenInfo.networkId ?? ''}
              walletId={walletId}
              tokenInfo={tokenInfo}
              tokenMap={tokenMap}
              isAllNetworks={isAllNetworks}
              listViewContentContainerStyle={listViewContentContainerStyle}
              indexedAccountId={indexedAccountId}
            />
          ),
        },
      ];
    }

    return [];
  }, [
    tokens,
    accountId,
    networkId,
    walletId,
    isAllNetworks,
    listViewContentContainerStyle,
    indexedAccountId,
    allNetworksState,
    refreshAllNetworkState,
    vaultSettings?.mergeDeriveAssetsEnabled,
    vaultSettings?.localWallet?.balanceShape,
    vaultSettings?.localWallet?.pools,
    privacyChainVaultSettings,
    tokenInfo,
    tokenMap,
    result?.networkAccounts,
    intl,
    aggregateTabs,
    tokenAccountMap,
    jumpToMemberTab,
  ]);

  const pageWidth = useTabletModalPageWidth();

  // The native Tabs container captures onIndexChange once, so read the tab
  // list through a ref instead of trusting the closure to stay current.
  const aggregateTabsRef = useRef(aggregateTabs);
  aggregateTabsRef.current = aggregateTabs;
  const enablingNetworkIdsRef = useRef<Set<string>>(new Set());

  const handleTabIndexChange = useCallback(
    async (index: number) => {
      setActiveTabKey(aggregateTabsRef.current?.[index]?.token?.$key);

      // The Overview descriptor has no token, so only member tabs can trigger
      // the auto-enable below.
      const activeToken = aggregateTabsRef.current?.[index]?.token;
      const activeNetworkId = activeToken?.networkId;
      if (!isAllNetworks || !activeToken?.accountId || !activeNetworkId) {
        return;
      }
      // OK-61863: decide against the live All-Networks state rather than the
      // render snapshot, so a network enabled by an earlier tab switch is
      // never enabled (and toasted) a second time.
      const enabled = await enableNetworkInAllNetworksOnce({
        networkId: activeNetworkId,
        inFlightNetworkIds: enablingNetworkIdsRef.current,
        getAllNetworksState: () =>
          backgroundApiProxy.serviceAllNetwork.getAllNetworksState(),
        enableNetwork: async (targetNetworkId) => {
          await backgroundApiProxy.serviceAllNetwork.updateAllNetworksState({
            enabledNetworks: { [targetNetworkId]: true },
          });
        },
      });
      if (!enabled) {
        return;
      }
      appEventBus.emit(EAppEventBusNames.AccountDataUpdate, undefined);
      Toast.success({
        title: intl.formatMessage({
          id: ETranslations.network_also_enabled,
        }),
      });
      void refreshAllNetworkState();
    },
    [isAllNetworks, intl, refreshAllNetworkState],
  );

  const tokenDetailsViewElement = useMemo(() => {
    if (
      // That loader only builds the type Tabs, which a collapsed account
      // never shows, so the single view does not wait for it.
      (isLoading && !collapsedNetworkAccount) ||
      isLoadingTokens ||
      !isCollapseStateReady ||
      isPrivacyChainLoading ||
      // Keep aggregate tokens on the spinner until the group is resolved so
      // the aggregate descriptor never reaches the single-token fallback.
      (tokenInfo.isAggregateToken && isLoadingTokens !== false)
    )
      return (
        <Stack
          flex={1}
          height="100%"
          alignItems="center"
          justifyContent="center"
        >
          <Spinner size="large" />
        </Stack>
      );
    if (isAggregateTokenUnavailable) {
      return (
        <Stack
          flex={1}
          height="100%"
          alignItems="center"
          justifyContent="center"
        >
          <Empty
            title={intl.formatMessage({
              id: ETranslations.global_no_data,
            })}
          />
        </Stack>
      );
    }
    if (collapsedNetworkAccount) {
      return (
        <TokenDetailsViews
          // A new default type is another account: start its views fresh.
          key={collapsedNetworkAccount.account.id}
          accountId={collapsedNetworkAccount.account.id}
          networkId={tokenInfo.networkId ?? networkId}
          walletId={walletId}
          deriveInfo={collapsedNetworkAccount.deriveInfo}
          deriveType={collapsedNetworkAccount.deriveType}
          tokenInfo={tokenInfo}
          tokenMap={tokenMap}
          allowTokenMapAsInitialDetails={false}
          isAllNetworks={isAllNetworks}
          indexedAccountId={indexedAccountId}
          listViewContentContainerStyle={listViewContentContainerStyle}
        />
      );
    }
    // Pooled privacy chains get tabs for every wallet type: pools belong to
    // the balance, so `isOthersWallet` must not gate them.
    if (
      (!accountUtils.isOthersWallet({ walletId }) &&
        vaultSettings?.mergeDeriveAssetsEnabled) ||
      vaultSettings?.localWallet?.balanceShape === 'pooled' ||
      tokens.length > 1
    ) {
      if (tabs.length > 1) {
        return (
          <TokenDetailsPager
            width={pageWidth}
            ref={tabsRef}
            pages={tabs}
            onIndexChange={handleTabIndexChange}
            toolbar={
              <TokenDetailsTabToolbar
                tokens={tokens}
                onSelected={jumpToMemberTab}
              />
            }
          />
        );
      }
      return null;
    }

    return (
      <TokenDetailsViews
        accountId={effectiveTokenInfo.accountId ?? accountId}
        networkId={effectiveTokenInfo.networkId ?? networkId}
        walletId={walletId}
        tokenInfo={effectiveTokenInfo}
        tokenMap={tokenMap}
        isAllNetworks={isAllNetworks}
        indexedAccountId={indexedAccountId}
        listViewContentContainerStyle={listViewContentContainerStyle}
        privacyChainVaultSettings={privacyChainVaultSettings}
      />
    );
  }, [
    isLoading,
    isLoadingTokens,
    isCollapseStateReady,
    isPrivacyChainLoading,
    privacyChainVaultSettings,
    collapsedNetworkAccount,
    isAggregateTokenUnavailable,
    walletId,
    vaultSettings?.mergeDeriveAssetsEnabled,
    vaultSettings?.localWallet?.balanceShape,
    tokens,
    tokenInfo,
    effectiveTokenInfo,
    tokenMap,
    accountId,
    networkId,
    isAllNetworks,
    indexedAccountId,
    listViewContentContainerStyle,
    tabs,
    pageWidth,
    handleTabIndexChange,
    jumpToMemberTab,
    intl,
  ]);

  const tokenSymbol =
    tokenInfo.commonSymbol ?? tokenInfo.symbol ?? tokenInfo.name ?? '';
  const headerTitle = useCallback(() => {
    return (
      <XStack alignItems="center" gap="$2">
        <Token
          size="sm"
          tokenImageUri={tokenInfo.logoURI}
          symbol={tokenInfo.symbol}
          networkImageUri={
            tokens.length <= 1 && !gtMd ? network?.logoURI : undefined
          }
          networkId={networkId}
        />
        <SizableText size="$headingLg" numberOfLines={1}>
          {tokenSymbol}
        </SizableText>
        {!isLoadingTokens &&
        !isLoading &&
        !isAggregateTokenUnavailable &&
        (tokens?.length <= 1 || !tokenInfo.isAggregateToken) &&
        gtMd ? (
          <Badge badgeSize="sm">
            <Badge.Text>{effectiveTokenInfo.networkName ?? ''}</Badge.Text>
          </Badge>
        ) : null}
      </XStack>
    );
  }, [
    tokenInfo.logoURI,
    tokenInfo.symbol,
    tokenSymbol,
    tokenInfo.isAggregateToken,
    effectiveTokenInfo.networkName,
    isAggregateTokenUnavailable,
    tokens.length,
    gtMd,
    network?.logoURI,
    networkId,
    isLoadingTokens,
    isLoading,
  ]);

  useEffect(() => {
    if (tokens?.length > 1 && tokenMap) {
      const details = tokens
        .map((token) => {
          const tokenFiat = tokenMap[token.$key];
          if (tokenFiat) {
            return {
              accountId: token.accountId ?? accountId,
              networkId: token.networkId ?? networkId,
              tokenAddress: token.address,
              isInit: true,
              data: {
                info: token,
                ...tokenFiat,
              },
            };
          }
          return undefined;
        })
        .filter((detail) => detail !== undefined);
      batchUpdateTokenDetails(details);
    }
  }, [tokens, tokenMap, accountId, networkId, batchUpdateTokenDetails]);

  return (
    <Page safeAreaEnabled={false}>
      <Page.Header headerRight={headerRight} headerTitle={headerTitle} />
      <Page.Body>{tokenDetailsViewElement}</Page.Body>
      <TokenDetailsFooter
        isNative={activeFooterToken?.isNative}
        isAggregateToken={activeFooterToken?.isAggregateToken}
        networkId={activeFooterNetworkId}
        networkName={activeFooterToken?.networkName}
        symbol={activeFooterToken?.symbol}
        tokenAddress={activeFooterToken?.address}
        tokenImageUri={activeFooterToken?.logoURI}
        tokenSymbol={tokenSymbol}
      />
    </Page>
  );
}

const TokenDetails = memo(TokenDetailsView);

export default function TokenDetailsModal() {
  // Context state
  const [tokenMetadata, setTokenMetadata] =
    useState<ITokenDetailsContextValue['tokenMetadata']>();

  const [tokenDetails, setTokenDetails] = useState<
    ITokenDetailsContextValue['tokenDetails']
  >({});

  const [tokenAccountMap, setTokenAccountMap] = useState<
    Record<string, string>
  >({});

  const [isLoadingTokenDetails, setIsLoadingTokenDetails] = useState<
    ITokenDetailsContextValue['isLoadingTokenDetails']
  >({});

  const updateTokenMetadata = useCallback(
    (data: Partial<ITokenDetailsContextValue['tokenMetadata']>) => {
      setTokenMetadata((prev) => ({
        ...prev,
        ...data,
      }));
    },
    [],
  );

  const updateIsLoadingTokenDetails = useCallback(
    ({ accountId, isLoading }: { accountId: string; isLoading: boolean }) => {
      setIsLoadingTokenDetails((prev) => ({
        ...prev,
        [accountId]: isLoading,
      }));
    },
    [],
  );

  const updateTokenDetails = useCallback(
    ({
      accountId,
      networkId,
      tokenAddress,
      isInit,
      data,
    }: {
      accountId: string;
      networkId: string;
      tokenAddress: string;
      isInit: boolean;
      data: IFetchTokenDetailItem;
    }) => {
      setTokenDetails((prev) => ({
        ...prev,
        [buildTokenDetailsKey({ accountId, networkId, tokenAddress })]: {
          init: isInit,
          data,
        },
      }));
    },
    [],
  );

  const batchUpdateTokenDetails = useCallback(
    (
      details: {
        accountId: string;
        networkId: string;
        tokenAddress: string;
        isInit: boolean;
        data: IFetchTokenDetailItem;
      }[],
    ) => {
      const dataToUpdate = details.reduce(
        (acc, detail) => ({
          ...acc,
          [buildTokenDetailsKey(detail)]: {
            init: detail.isInit,
            data: detail.data,
          },
        }),
        {} as Record<string, { init: boolean; data?: IFetchTokenDetailItem }>,
      );

      setTokenDetails((prev) => ({
        ...prev,
        ...dataToUpdate,
      }));
    },
    [],
  );

  const [balanceRefreshSeq, setBalanceRefreshSeq] = useState<
    ITokenDetailsContextValue['balanceRefreshSeq']
  >({});

  const requestBalanceRefresh = useCallback(
    ({ accountId, networkId }: { accountId: string; networkId: string }) => {
      const key = accountUtils.buildAccountValueKey({ accountId, networkId });
      setBalanceRefreshSeq((prev) => ({
        ...prev,
        [key]: (prev[key] ?? 0) + 1,
      }));
    },
    [],
  );

  const readOrderRef = useRef({
    started: 0,
    stored: {} as Record<string, number>,
  });
  const readTokenDetails = useCallback<
    ITokenDetailsContextValue['readTokenDetails']
  >(
    async ({ accountId, networkId, tokenAddress }) => {
      const reads = readOrderRef.current;
      const key = buildTokenDetailsKey({ accountId, networkId, tokenAddress });
      reads.started += 1;
      const order = reads.started;
      const details = await backgroundApiProxy.serviceToken.fetchTokensDetails({
        accountId,
        networkId,
        contractList: [tokenAddress],
      });
      const data = details?.[0];
      if (order < (reads.stored[key] ?? 0)) {
        return { isStale: true };
      }
      if (data) {
        reads.stored[key] = order;
        updateTokenDetails({
          accountId,
          networkId,
          tokenAddress,
          isInit: true,
          data,
        });
      }
      return { data };
    },
    [updateTokenDetails],
  );

  // Context value
  const contextValue = useMemo(
    () => ({
      tokenMetadata,
      updateTokenMetadata,
      isLoadingTokenDetails,
      updateIsLoadingTokenDetails,
      tokenDetails,
      updateTokenDetails,
      batchUpdateTokenDetails,
      tokenAccountMap,
      setTokenAccountMap,
      balanceRefreshSeq,
      requestBalanceRefresh,
      readTokenDetails,
    }),
    [
      tokenMetadata,
      updateTokenMetadata,
      isLoadingTokenDetails,
      updateIsLoadingTokenDetails,
      tokenDetails,
      updateTokenDetails,
      batchUpdateTokenDetails,
      tokenAccountMap,
      setTokenAccountMap,
      balanceRefreshSeq,
      requestBalanceRefresh,
      readTokenDetails,
    ],
  );
  return (
    <TabletModalContainer>
      <AccountSelectorProviderMirror
        config={{
          sceneName: EAccountSelectorSceneName.home,
        }}
        enabledNum={[num]}
      >
        <TokenDetailsContext.Provider value={contextValue}>
          <TokenDetails />
        </TokenDetailsContext.Provider>
      </AccountSelectorProviderMirror>
    </TabletModalContainer>
  );
}
