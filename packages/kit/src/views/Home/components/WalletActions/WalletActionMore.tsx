import type { MutableRefObject } from 'react';
import { useCallback, useContext, useMemo } from 'react';

import { useIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { useReviewControl } from '@onekeyhq/kit/src/components/ReviewControl';
import { useBotWalletDeactivatedStatus } from '@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  buildOverviewOwnerKey,
  useApprovalsInfoAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountOverview';
import {
  useAccountSelectorSceneInfo,
  useActiveAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { shouldHideBotWalletExport } from '@onekeyhq/kit/src/utils/botWalletStatusUtils';
import type { IDustSweepScope } from '@onekeyhq/kit/src/views/DustSweep/hooks/useNavigateToDustSweep';
import {
  DustSweepEntryCapabilitiesProvider,
  useActiveAccountDustSweep,
  useDustSweepScope,
} from '@onekeyhq/kit/src/views/DustSweep/hooks/useNavigateToDustSweep';
import {
  useDevSettingsPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IVaultSettings } from '@onekeyhq/kit-bg/src/vaults/types';
import { getNetworksSupportBulkRevokeApproval } from '@onekeyhq/shared/src/config/presetNetworks';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import approvalUtils from '@onekeyhq/shared/src/utils/approvalUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EHomeWalletTab } from '@onekeyhq/shared/types/wallet';

import { HomeTestIDs } from '../../testIDs';
import { HomeStickyHeaderContext } from '../HomeStickyHeaderContext';
import { HomeTokenListProviderMirrorWrapper } from '../HomeTokenListProvider';

import { LazyWalletActionBulkSend } from './LazyWalletActionBulkSend';
import {
  LazyWalletActionAddressRiskCheck,
  LazyWalletActionBulkCopyAddresses,
} from './LazyWalletActionPrimeTools';
import { RawActions } from './RawActions';
import { useWalletActionConfig } from './useWalletActionConfig';
import { WalletActionAddressList } from './WalletActionAddressList';
import { WalletActionApprovals } from './WalletActionApprovals';
import { WalletActionBuy } from './WalletActionBuy';
import { WalletActionCoins } from './WalletActionCoins';
import { WalletActionCopy } from './WalletActionCopy';
import { WalletActionExport } from './WalletActionExport';
import { WalletActionPortfolioSync } from './WalletActionPortfolioSync';
import { WalletActionRewardCenter } from './WalletActionRewardCenter';
import { WalletActionSignAndVerify } from './WalletActionSignAndVerify';
import { WalletActionSwap } from './WalletActionSwap';
import { WalletActionViewInExplorer } from './WalletActionViewInExplorer';
import { WalletActionVote } from './WalletActionVote';
import { WalletMoreItem } from './WalletMoreItem';
import {
  WalletMoreGridLayout,
  WalletMoreListLayout,
  indexEntriesByKey,
} from './WalletMoreLayouts';
import { WalletPortfolioSpotlight } from './WalletPortfolioSpotlight';

const handleOpen = () => defaultLogger.wallet.walletMore.walletMoreOpened();

// The grid fills a full-width sheet, like a Dialog. On tablets too: the panel
// anchored to the button there is too narrow for the tiles. No header: "More"
// only repeats the button just pressed, above section titles of the same size;
// the sheet closes by its grabber, the backdrop or Android back.
const WALLET_MORE_GRID_SHEET_OPTIONS = {
  nativeSheetVariant: 'edge',
  nativePresentation: 'sheet',
  showHeader: false,
} as const;

type IWalletActionDustSweepProps = {
  onClose: () => void;
  hostScope: MutableRefObject<IDustSweepScope>;
};

function WalletActionDustSweepItem({
  onClose,
  hostScope,
}: IWalletActionDustSweepProps) {
  const intl = useIntl();
  // The item unmounts as the menu closes, before a first open has loaded the
  // page; the More button's scope keeps the account and focus guard live.
  const { canDustSweep, openDustSweep } = useActiveAccountDustSweep({
    hostScope,
  });
  if (!canDustSweep) return null;
  return (
    <WalletMoreItem
      testID="wallet-action-dust-sweep"
      icon="BroomOutline"
      label={intl.formatMessage({ id: ETranslations.out_title_dust_sweep })}
      onClose={() => {}}
      onPress={() => {
        onClose();
        void openDustSweep('walletMore');
      }}
    />
  );
}

// Dust sweep for the active account, shown only where it can open, as the
// token list settings row is. The menu renders outside the list's own
// capabilities provider, so it brings one.
function WalletActionDustSweep({
  onClose,
  hostScope,
}: IWalletActionDustSweepProps) {
  return (
    <DustSweepEntryCapabilitiesProvider isFocused>
      <WalletActionDustSweepItem onClose={onClose} hostScope={hostScope} />
    </DustSweepEntryCapabilitiesProvider>
  );
}

type IRenderMoreItemsParams = {
  handleActionListClose: () => void | Promise<void>;
  resolvedVaultSettings?: IVaultSettings;
  resolvedIsBotWalletDeactivated?: boolean;
};

export function WalletActionMore({ iconOnly }: { iconOnly?: boolean } = {}) {
  const [devSettings] = useDevSettingsPersistAtom();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const activeTabId = useContext(HomeStickyHeaderContext)?.activeTabId;
  const { sceneName, sceneUrl } = useAccountSelectorSceneInfo();
  const { account, network } = activeAccount;
  const isRouteFocused = useRouteIsFocused();
  const dustSweepScope = useDustSweepScope(isRouteFocused);
  // Read here, not in the item: menu items render outside this context.
  const [{ ownerKey: approvalsOwnerKey, showRiskApprovalsDot: ownerDot }] =
    useApprovalsInfoAtom();
  // A dot computed for the previous account must not show on the next one.
  const showRiskApprovalsDot =
    ownerDot &&
    approvalsOwnerKey === buildOverviewOwnerKey(account?.id, network?.id);
  const show = useReviewControl();
  const { config, getMoreActionGroups, getActionCustomization, vaultSettings } =
    useWalletActionConfig();

  const [{ enableBTCFreshAddress }] = useSettingsPersistAtom();
  const isAddressListEnabled = useMemo(
    () =>
      Boolean(account?.id) &&
      Boolean(network?.id) &&
      Boolean(activeAccount?.wallet?.id) &&
      accountUtils.isEnabledBtcFreshAddress({
        enableBTCFreshAddress,
        networkId: network?.id,
        walletId: activeAccount?.wallet?.id,
      }),
    [
      account?.id,
      network?.id,
      activeAccount?.wallet?.id,
      enableBTCFreshAddress,
    ],
  );

  const { isBotWallet, isBotWalletDeactivated } = useBotWalletDeactivatedStatus(
    {
      walletId: activeAccount?.wallet?.id,
    },
  );

  const isApprovalEnabled = useMemo(() => {
    const networksSupportApproval = getNetworksSupportBulkRevokeApproval();
    if (network?.isAllNetworks) {
      if (
        accountUtils.isOthersAccount({
          accountId: account?.id ?? '',
        })
      ) {
        return approvalUtils.isStandaloneAccountApprovalSupported({
          createAtNetwork: account?.createAtNetwork,
        });
      }
      return true;
    }
    return networksSupportApproval[network?.id ?? ''] ?? false;
  }, [
    network?.isAllNetworks,
    network?.id,
    account?.id,
    account?.createAtNetwork,
  ]);

  const renderItems = useCallback(
    ({
      handleActionListClose,
      resolvedVaultSettings = vaultSettings,
      resolvedIsBotWalletDeactivated = isBotWalletDeactivated,
    }: IRenderMoreItemsParams) => {
      const groups = getMoreActionGroups();
      const resolvedIsCoinsEnabled =
        Boolean(account?.id) &&
        Boolean(network?.id) &&
        Boolean(activeAccount?.wallet?.id) &&
        Boolean(resolvedVaultSettings?.coinControlEnabled);

      const renderTradingGroup = () => {
        const tradingGroup = groups.find((group) => group.type === 'trading');
        if (!tradingGroup) return null;

        const actions = tradingGroup.actions.filter((action) => {
          if (action === 'buy') {
            return show;
          }
          // Dust sweep swaps too: networks without Swap have neither, and an
          // empty item would leave the next group's divider on top.
          if (
            (action === 'swap' || action === 'dustSweep') &&
            resolvedVaultSettings?.disabledSwapAction
          ) {
            return false;
          }
          return config.moreActions.includes(action);
        });

        if (actions.length === 0) return null;

        return actions.map((action) => {
          switch (action) {
            case 'buy':
              return (
                <WalletActionBuy key="buy" onClose={handleActionListClose} />
              );
            case 'swap':
              return (
                <WalletActionSwap
                  key="swap"
                  onClose={handleActionListClose}
                  inList
                />
              );
            case 'dustSweep':
              return (
                <WalletActionDustSweep
                  key="dustSweep"
                  onClose={handleActionListClose}
                  hostScope={dustSweepScope}
                />
              );
            default:
              return null;
          }
        });
      };

      const renderToolsGroup = () => {
        const toolsGroup = groups.find((group) => group.type === 'tools');
        if (!toolsGroup) return [];

        const actions = toolsGroup.actions.filter((action) => {
          switch (action) {
            case 'explorer':
              return !resolvedVaultSettings?.hideBlockExplorer;
            case 'copy':
              return !resolvedVaultSettings?.copyAddressDisabled;
            case 'sign':
              return resolvedVaultSettings?.enabledInternalSignAndVerify;
            case 'reward':
              return networkUtils.isTronNetworkByNetworkId(network?.id);
            case 'approvals':
              return isApprovalEnabled;
            case 'addressList':
              return isAddressListEnabled;
            case 'coins':
              return resolvedIsCoinsEnabled;
            default:
              return config.moreActions.includes(action);
          }
        });

        if (actions.length === 0) return [];

        return actions.map((action) => {
          switch (action) {
            case 'explorer':
              return (
                <WalletActionViewInExplorer
                  key="explorer"
                  onClose={handleActionListClose}
                />
              );
            case 'copy':
              return (
                <WalletActionCopy key="copy" onClose={handleActionListClose} />
              );
            case 'addressList':
              return (
                <WalletActionAddressList
                  key="addressList"
                  onClose={handleActionListClose}
                />
              );
            case 'coins':
              return (
                <WalletActionCoins
                  key="coins"
                  onClose={handleActionListClose}
                />
              );
            case 'bulkSend':
              return (
                <LazyWalletActionBulkSend
                  key="bulkSend"
                  onClose={handleActionListClose}
                />
              );
            case 'sign':
              return (
                <WalletActionSignAndVerify
                  key="sign"
                  onClose={handleActionListClose}
                />
              );
            case 'reward':
              return (
                <WalletActionRewardCenter
                  key="reward"
                  onClose={handleActionListClose}
                />
              );
            case 'approvals':
              return (
                <WalletActionApprovals
                  key="approvals"
                  onClose={handleActionListClose}
                  showRiskDot={showRiskApprovalsDot}
                />
              );
            case 'vote':
              return (
                <WalletActionVote
                  key="vote"
                  onClose={handleActionListClose}
                  customization={getActionCustomization('vote')}
                />
              );
            default:
              return null;
          }
        });
      };

      const renderDeveloperGroup = () => {
        const developerGroup = groups.find(
          (group) => group.type === 'developer',
        );
        if (!developerGroup) return [];

        const actions = developerGroup.actions.filter((action) => {
          switch (action) {
            case 'export':
              return (
                devSettings?.settings?.showDevExportPrivateKey &&
                !shouldHideBotWalletExport({
                  isBotWallet,
                  isBotWalletDeactivated: resolvedIsBotWalletDeactivated,
                })
              );
            default:
              return config.moreActions.includes(action);
          }
        });

        if (actions.length === 0) return [];

        return actions.map((action) => {
          switch (action) {
            case 'export':
              return (
                <WalletActionExport
                  key="export"
                  onClose={handleActionListClose}
                />
              );
            default:
              return null;
          }
        });
      };

      const tradingElements = renderTradingGroup() ?? [];
      const toolsElements = renderToolsGroup();
      const devElements = renderDeveloperGroup();
      const portfolioSyncElement = (
        <WalletActionPortfolioSync
          key="portfolioSync"
          onClose={handleActionListClose}
        />
      );

      // Shown to everyone; the shared Prime gate handles users without access.
      const primeToolElements = platformEnv.isWebDappMode
        ? []
        : [
            <LazyWalletActionBulkCopyAddresses
              key="bulkCopyAddresses"
              onClose={handleActionListClose}
            />,
            <LazyWalletActionAddressRiskCheck
              key="addressRiskCheck"
              onClose={handleActionListClose}
            />,
          ];

      const entries = indexEntriesByKey([
        ...tradingElements,
        ...toolsElements,
        ...devElements,
        ...primeToolElements,
        portfolioSyncElement,
      ]);

      return (
        <AccountSelectorProviderMirror
          config={{
            sceneName,
            sceneUrl,
          }}
          enabledNum={[0]}
        >
          <HomeTokenListProviderMirrorWrapper accountId={account?.id ?? ''}>
            {platformEnv.isNative ? (
              <WalletMoreGridLayout entries={entries} />
            ) : (
              <WalletMoreListLayout entries={entries} />
            )}
          </HomeTokenListProviderMirrorWrapper>
        </AccountSelectorProviderMirror>
      );
    },
    [
      getMoreActionGroups,
      account?.id,
      activeAccount?.wallet?.id,
      network?.id,
      config.moreActions,
      show,
      vaultSettings,
      isApprovalEnabled,
      isAddressListEnabled,
      getActionCustomization,
      devSettings?.settings?.showDevExportPrivateKey,
      isBotWallet,
      isBotWalletDeactivated,
      sceneName,
      sceneUrl,
      showRiskApprovalsDot,
      dustSweepScope,
    ],
  );

  const renderItemsAsync = useCallback(
    async ({
      handleActionListClose,
    }: Pick<IRenderMoreItemsParams, 'handleActionListClose'>) => {
      const walletId = activeAccount?.wallet?.id;
      const [resolvedVaultSettings, resolvedIsBotWalletDeactivated] =
        await Promise.all([
          network?.id
            ? backgroundApiProxy.serviceNetwork.getVaultSettings({
                networkId: network.id,
              })
            : Promise.resolve(vaultSettings),
          isBotWallet && walletId
            ? backgroundApiProxy.serviceAccount.isBotWalletDeactivated({
                walletId,
              })
            : Promise.resolve(isBotWalletDeactivated),
        ]);

      return renderItems({
        handleActionListClose,
        resolvedVaultSettings,
        resolvedIsBotWalletDeactivated,
      });
    },
    [
      activeAccount?.wallet?.id,
      isBotWallet,
      isBotWalletDeactivated,
      network?.id,
      renderItems,
      vaultSettings,
    ],
  );

  return (
    <HomeTokenListProviderMirrorWrapper accountId={account?.id ?? ''}>
      <WalletPortfolioSpotlight
        enabled={activeTabId === EHomeWalletTab.Portfolio}
        iconOnly={iconOnly}
      >
        <RawActions.More
          renderItems={platformEnv.isNative ? renderItems : undefined}
          renderItemsAsync={renderItemsAsync}
          testID={HomeTestIDs.moreButton}
          onOpen={handleOpen}
          iconOnly={iconOnly}
          showDot={showRiskApprovalsDot && isApprovalEnabled}
          sheetOptions={
            platformEnv.isNative ? WALLET_MORE_GRID_SHEET_OPTIONS : undefined
          }
        />
      </WalletPortfolioSpotlight>
    </HomeTokenListProviderMirrorWrapper>
  );
}
