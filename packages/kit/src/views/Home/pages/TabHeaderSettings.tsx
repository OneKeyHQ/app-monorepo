import type { ReactNode } from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Badge,
  ESwitchSize,
  IconButton,
  Popover,
  SizableText,
  Stack,
  Switch,
  XStack,
  usePopoverContext,
} from '@onekeyhq/components';
import { useIsDeFiEnabled } from '@onekeyhq/kit/src/hooks/useIsDeFiEnabled';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  DustSweepEntryCapabilitiesProvider,
  useActiveAccountDustSweep,
} from '@onekeyhq/kit/src/views/DustSweep/hooks/useNavigateToDustSweep';
import { useTokenSelectorFilterPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { isTokenSelectorDappTokenFilterSupportedNetwork } from '@onekeyhq/shared/src/utils/tokenSelectorFilterUtils';
import { EHomeWalletTab } from '@onekeyhq/shared/types/wallet';

import { ListItem } from '../../../components/ListItem';
import { useManageToken } from '../../../hooks/useManageToken';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';
import { useHistoryFilterConditions } from '../components/HistoryFilter/HistoryFilterContext';
import { useHistoryFilterBarVisible } from '../components/HistoryFilter/useHistoryFilterBarVisible';
import { useOpenHistoryFilterPage } from '../components/HistoryFilter/useOpenHistoryFilterPage';
import { useTxHistorySettings } from '../components/HistoryFilter/useTxHistorySettings';
import { HomeTestIDs } from '../testIDs';

import type {
  CollapsiblePagerToolbarItem,
  CollapsiblePagerToolbarPress,
} from 'react-native-pager-view';

export type IHomeNativeToolbar = {
  onConfig: (
    key: EHomeWalletTab,
    item: CollapsiblePagerToolbarItem | undefined,
  ) => void;
  press?: CollapsiblePagerToolbarPress;
  // The owner of the request keeps the consumed flag so a remounted settings
  // panel (the auth wrapper remounts the pager on the same owner) cannot replay
  // an already handled press.
  pressConsumed?: boolean;
  onPressConsumed?: (event: CollapsiblePagerToolbarPress) => void;
};

function useNativeSettingsToolbar(
  key: EHomeWalletTab,
  enabled: boolean,
  selected: boolean,
  toolbar?: IHomeNativeToolbar,
) {
  const [open, setOpen] = useState(false);
  const consumedPress = useRef<CollapsiblePagerToolbarPress | undefined>(
    undefined,
  );
  const intl = useIntl();
  const onConfig = toolbar?.onConfig;
  const onPressConsumed = toolbar?.onPressConsumed;
  // The token list's panel holds DeFi tokens, managing tokens and dust
  // sweep, so it is named for tokens; the history one only filters.
  const title = intl.formatMessage({
    id:
      key === EHomeWalletTab.Portfolio
        ? ETranslations.token_management__title
        : ETranslations.global_filter,
  });
  const toolbarTestID =
    key === EHomeWalletTab.Portfolio
      ? HomeTestIDs.spotFilterButton
      : 'home-filter-scam-history-supported-icon-btn';
  const toolbarPress = toolbar?.press;
  const webAnchorElement = useMemo(() => {
    if (platformEnv.isNative || !toolbarPress || toolbarPress.key !== key) {
      return undefined;
    }
    return (
      document.querySelector<HTMLElement>(`[data-testid="${toolbarTestID}"]`) ??
      undefined
    );
  }, [key, toolbarPress, toolbarTestID]);
  useEffect(() => {
    onConfig?.(
      key,
      enabled
        ? {
            iconName: 'SliderHorOutline',
            selected,
            accessibilityLabel: title,
            testID: toolbarTestID,
          }
        : undefined,
    );
  }, [enabled, selected, title, key, onConfig, toolbarTestID]);
  useEffect(() => () => onConfig?.(key, undefined), [key, onConfig]);
  useEffect(() => {
    if (!toolbar) return;
    const press = toolbar.press;
    if (!press || press.key !== key) {
      // A request for another toolbar item, or the owner clearing its request
      // on a tab / account change, closes this panel.
      setOpen(false);
      return;
    }
    const consumed = consumedPress.current === press || toolbar.pressConsumed;
    if (consumed) {
      consumedPress.current = press;
      if (!enabled) setOpen(false);
      return;
    }
    consumedPress.current = press;
    onPressConsumed?.(press);
    if (enabled) {
      setOpen(true);
    } else {
      setOpen(false);
    }
  }, [toolbar, key, enabled, onPressConsumed]);
  return toolbar
    ? {
        open,
        onOpenChange: setOpen,
        nativeAnchorRect: toolbar.press?.anchorRect,
        webAnchorElement,
      }
    : {};
}

function TokenListSettingsContent({
  handleOnManageToken,
  manageTokenEnabled,
  onLpTokenFilterChange,
  showLpTokenFilterSwitch,
  showLpTokensOnly,
  onDustSweep,
}: {
  handleOnManageToken: () => void;
  manageTokenEnabled: boolean;
  onLpTokenFilterChange: (value: boolean) => void;
  showLpTokenFilterSwitch: boolean;
  showLpTokensOnly: boolean;
  onDustSweep?: () => void;
}) {
  const intl = useIntl();
  const { closePopover } = usePopoverContext();

  const handleManageTokenPress = useCallback(async () => {
    await closePopover?.();
    await timerUtils.wait(150);
    handleOnManageToken();
  }, [closePopover, handleOnManageToken]);

  const handleDustSweepPress = useCallback(async () => {
    await closePopover?.();
    await timerUtils.wait(150);
    onDustSweep?.();
  }, [closePopover, onDustSweep]);

  return (
    <Stack py="$2">
      {showLpTokenFilterSwitch ? (
        <ListItem
          title={intl.formatMessage({
            id: ETranslations.wallet_defi_tokens__action,
          })}
        >
          <Switch
            testID="home-defi-token-switch"
            size={ESwitchSize.small}
            value={showLpTokensOnly}
            onChange={onLpTokenFilterChange}
          />
        </ListItem>
      ) : null}
      {manageTokenEnabled ? (
        <ListItem
          testID="home-manage-token"
          title={intl.formatMessage({
            id: ETranslations.manage_token_title,
          })}
          onPress={handleManageTokenPress}
          disabled={showLpTokensOnly}
          drillIn
        />
      ) : null}
      {onDustSweep ? (
        <ListItem
          testID="token-list-settings-dust-sweep"
          title={intl.formatMessage({
            id: ETranslations.out_title_dust_sweep,
          })}
          onPress={handleDustSweepPress}
          drillIn
        />
      ) : null}
    </Stack>
  );
}

function TokenListSettings({
  nativeToolbar,
}: {
  nativeToolbar?: IHomeNativeToolbar;
}) {
  const intl = useIntl();
  // Dust sweep's lasting entry on every platform.
  const { canDustSweep: showDustSweep, openDustSweep } =
    useActiveAccountDustSweep();
  const handleDustSweep = useCallback(() => {
    void openDustSweep('tokenListSettings');
  }, [openDustSweep]);
  const {
    activeAccount: {
      account,
      network,
      wallet,
      indexedAccount,
      isOthersWallet,
      deriveType,
      vaultSettings,
    },
  } = useActiveAccount({ num: 0 });
  const [tokenSelectorFilter, setTokenSelectorFilter] =
    useTokenSelectorFilterPersistAtom();
  const isDeFiEnabled = useIsDeFiEnabled(network?.id);
  const showLpTokenFilterSwitch =
    isTokenSelectorDappTokenFilterSupportedNetwork({
      network,
      isDeFiEnabled,
    });
  const showLpTokensOnly = showLpTokenFilterSwitch
    ? tokenSelectorFilter.homeShowLpTokensOnly
    : false;
  const { handleOnManageToken, manageTokenEnabled } = useManageToken({
    accountId: account?.id ?? '',
    networkId: network?.id ?? '',
    walletId: wallet?.id ?? '',
    deriveType,
    indexedAccountId: indexedAccount?.id,
    isOthersWallet,
    vaultSettings,
  });

  const handleLpTokenFilterChange = useCallback(
    (value: boolean) => {
      setTokenSelectorFilter((prev) => ({
        ...prev,
        homeShowLpTokensOnly: value,
      }));
    },
    [setTokenSelectorFilter],
  );

  const hasSettings =
    showLpTokenFilterSwitch || manageTokenEnabled || showDustSweep;
  const nativePopover = useNativeSettingsToolbar(
    EHomeWalletTab.Portfolio,
    hasSettings,
    showLpTokensOnly,
    nativeToolbar,
  );
  if (!hasSettings) {
    return null;
  }

  return (
    <Popover
      {...nativePopover}
      title={intl.formatMessage({ id: ETranslations.token_management__title })}
      renderTrigger={
        nativeToolbar ? null : (
          <IconButton
            testID={HomeTestIDs.spotFilterButton}
            title={intl.formatMessage({
              id: ETranslations.token_management__title,
            })}
            variant="tertiary"
            icon="SliderHorOutline"
            bg={showLpTokensOnly ? '$bgStrong' : 'transparent'}
          />
        )
      }
      renderContent={
        <TokenListSettingsContent
          handleOnManageToken={handleOnManageToken}
          manageTokenEnabled={manageTokenEnabled}
          onLpTokenFilterChange={handleLpTokenFilterChange}
          showLpTokenFilterSwitch={showLpTokenFilterSwitch}
          showLpTokensOnly={showLpTokensOnly}
          onDustSweep={showDustSweep ? handleDustSweep : undefined}
        />
      }
    />
  );
}

function SpotTabSettings({
  nativeToolbar,
  spotFocused,
}: {
  nativeToolbar?: IHomeNativeToolbar;
  spotFocused: boolean;
}) {
  const isRouteFocused = useRouteIsFocused();
  return (
    <DustSweepEntryCapabilitiesProvider
      isFocused={isRouteFocused && spotFocused}
    >
      <TokenListSettings nativeToolbar={nativeToolbar} />
    </DustSweepEntryCapabilitiesProvider>
  );
}

function TxHistorySettingsContent({
  filterScamHistorySupported,
  networkName,
  isFilterScamHistoryEnabled,
  isFilterLowValueHistoryEnabled,
  onFilterScamHistoryChange,
  onFilterLowValueHistoryChange,
  exportHistoryDescription,
  exportHistoryTitle,
  onExportHistory,
}: {
  filterScamHistorySupported: boolean;
  networkName: string;
  isFilterScamHistoryEnabled: boolean;
  isFilterLowValueHistoryEnabled: boolean;
  onFilterScamHistoryChange: (value: boolean) => void;
  onFilterLowValueHistoryChange: (value: boolean) => void;
  exportHistoryDescription: string;
  exportHistoryTitle: ReactNode;
  onExportHistory: ReturnType<typeof useTxHistorySettings>['exportHistory'];
}) {
  const intl = useIntl();
  const { closePopover } = usePopoverContext();

  const handleExportHistoryPress = useCallback(
    () => onExportHistory(closePopover),
    [closePopover, onExportHistory],
  );

  return (
    <Stack py="$2">
      <ListItem
        title={intl.formatMessage({
          id: ETranslations.wallet_history_settings_hide_risk_transaction_title,
        })}
        subtitle={
          filterScamHistorySupported
            ? intl.formatMessage({
                id: ETranslations.wallet_history_settings_hide_risk_transaction_desc,
              })
            : intl.formatMessage(
                {
                  id: ETranslations.wallet_history_settings_hide_risk_transaction_desc_unsupported,
                },
                {
                  networkName,
                },
              )
        }
      >
        <Switch
          testID="home-switch"
          isUncontrolled
          disabled={!filterScamHistorySupported}
          size={ESwitchSize.small}
          onChange={onFilterScamHistoryChange}
          defaultChecked={
            filterScamHistorySupported ? isFilterScamHistoryEnabled : false
          }
        />
      </ListItem>
      <ListItem
        title={intl.formatMessage({
          id: ETranslations.wallet_history_settings_hide_small_transaction_title,
        })}
        subtitle={intl.formatMessage({
          id: ETranslations.wallet_history_settings_hide_small_transaction_desc,
        })}
      >
        <Switch
          testID="home-switch"
          isUncontrolled
          size={ESwitchSize.small}
          onChange={onFilterLowValueHistoryChange}
          defaultChecked={isFilterLowValueHistoryEnabled}
        />
      </ListItem>
      <ListItem
        // The row only stops text selection for a plain-text title; this one
        // carries the Prime badge.
        userSelect="none"
        testID="home-export-transaction-history"
        onPress={handleExportHistoryPress}
        drillIn
      >
        <ListItem.Text
          flex={1}
          primary={exportHistoryTitle}
          secondary={exportHistoryDescription}
        />
      </ListItem>
    </Stack>
  );
}

function TxHistorySettings({
  nativeToolbar,
}: {
  nativeToolbar?: IHomeNativeToolbar;
}) {
  // In the home page the button opens the filter page, which also holds the
  // switches and export below; anywhere else it keeps this popover.
  const filter = useHistoryFilterConditions();
  const hasFilterPage = !!filter;
  const openFilterPage = useOpenHistoryFilterPage();
  const nativePopover = useNativeSettingsToolbar(
    EHomeWalletTab.History,
    true,
    false,
    nativeToolbar,
  );
  const nativeOpen = 'open' in nativePopover && nativePopover.open;
  const setNativeOpen =
    'onOpenChange' in nativePopover ? nativePopover.onOpenChange : undefined;
  useEffect(() => {
    if (!hasFilterPage || !nativeOpen) return;
    setNativeOpen?.(false);
    openFilterPage();
  }, [hasFilterPage, nativeOpen, setNativeOpen, openFilterPage]);
  const intl = useIntl();
  const {
    filterScamHistorySupported,
    networkName,
    isFilterScamHistoryEnabled,
    isFilterLowValueHistoryEnabled,
    isPrimeActive,
    onFilterScamHistoryChange,
    onFilterLowValueHistoryChange,
    exportHistory,
  } = useTxHistorySettings();
  const exportHistoryTitleText = useMemo(
    () =>
      intl.formatMessage({
        id: ETranslations.global_export_transaction_history,
      }),
    [intl],
  );
  const exportHistoryDescription = useMemo(
    () =>
      intl.formatMessage({
        id: ETranslations.export_transaction_history__desc,
      }),
    [intl],
  );
  const exportHistoryTitle = useMemo(
    () => (
      <XStack alignItems="center" gap="$2">
        <SizableText size="$bodyLgMedium">{exportHistoryTitleText}</SizableText>
        {isPrimeActive ? null : (
          <Badge badgeSize="sm" badgeType="default">
            <Badge.Text size="$bodySmMedium">
              {intl.formatMessage({
                id: ETranslations.prime_status_prime,
              })}
            </Badge.Text>
          </Badge>
        )}
      </XStack>
    ),
    [exportHistoryTitleText, intl, isPrimeActive],
  );

  const filterTitle = intl.formatMessage({ id: ETranslations.global_filter });
  if (hasFilterPage) {
    return nativeToolbar ? null : (
      <IconButton
        testID="home-filter-scam-history-supported-icon-btn"
        title={filterTitle}
        variant="tertiary"
        icon="SliderHorOutline"
        onPress={openFilterPage}
      />
    );
  }

  return (
    <Popover
      {...nativePopover}
      title={filterTitle}
      renderTrigger={
        nativeToolbar ? null : (
          <IconButton
            testID="home-filter-scam-history-supported-icon-btn"
            title={filterTitle}
            variant="tertiary"
            icon="SliderHorOutline"
          />
        )
      }
      renderContent={
        <TxHistorySettingsContent
          filterScamHistorySupported={filterScamHistorySupported}
          networkName={networkName}
          isFilterScamHistoryEnabled={isFilterScamHistoryEnabled}
          isFilterLowValueHistoryEnabled={isFilterLowValueHistoryEnabled}
          onFilterScamHistoryChange={onFilterScamHistoryChange}
          onFilterLowValueHistoryChange={onFilterLowValueHistoryChange}
          exportHistoryDescription={exportHistoryDescription}
          exportHistoryTitle={exportHistoryTitle}
          onExportHistory={exportHistory}
        />
      }
    />
  );
}

// The home page's wide web layout keeps these in the History filter row's
// More menu instead.
function HistoryTabSettings({
  nativeToolbar,
}: {
  nativeToolbar?: IHomeNativeToolbar;
}) {
  const inFilterBar = useHistoryFilterBarVisible();
  return inFilterBar ? null : (
    <TxHistorySettings nativeToolbar={nativeToolbar} />
  );
}

function BasicTabHeaderSettings({
  focusedTab,
  nativeToolbar,
}: {
  focusedTab: string;
  nativeToolbar?: IHomeNativeToolbar;
}) {
  const intl = useIntl();
  const historyName = useMemo(
    () =>
      intl.formatMessage({
        id: ETranslations.global_history,
      }),
    [intl],
  );
  const portfolioName = useMemo(
    () =>
      intl.formatMessage({
        id: ETranslations.dexmarket_spot,
      }),
    [intl],
  );

  const content = useMemo(() => {
    if (nativeToolbar) {
      return (
        <>
          <SpotTabSettings
            nativeToolbar={nativeToolbar}
            spotFocused={focusedTab === portfolioName}
          />
          <HistoryTabSettings nativeToolbar={nativeToolbar} />
        </>
      );
    }
    switch (focusedTab) {
      case portfolioName:
        return <SpotTabSettings nativeToolbar={nativeToolbar} spotFocused />;
      case historyName:
        return <HistoryTabSettings nativeToolbar={nativeToolbar} />;
      default:
        return null;
    }
  }, [portfolioName, focusedTab, historyName, nativeToolbar]);
  return nativeToolbar ? content : <XStack pr="$pagePadding">{content}</XStack>;
}

export const TabHeaderSettings = memo(BasicTabHeaderSettings);
