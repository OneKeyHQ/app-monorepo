import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Dialog,
  ESwitchSize,
  Icon,
  Popover,
  SizableText,
  Switch,
  Toast,
  XStack,
  YStack,
  runAfterActionListClose,
  useMedia,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IActivityHubOpenReferral } from '@onekeyhq/kit/src/components/ActivityHub';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { setPerpsChartLinesSetting } from '@onekeyhq/kit/src/utils/perpsChartTradeSettings';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import {
  usePerpsAbstractionModeAtom,
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountStatusAtom,
  usePerpsCommonConfigPersistAtom,
  usePerpsCustomSettingsAtom,
  usePerpsLayoutStateAtom,
  usePerpsSpotDustingAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import { EHyperLiquidAbstractionMode } from '@onekeyhq/shared/types/hyperliquid';

import { useShowGuide } from '../hooks/useShowGuide';
import { resetPerpDesktopLeftSplit } from '../layouts/perpLayoutUtils';
import { PerpsProviderMirror } from '../PerpsProviderMirror';
import { PerpTestIDs } from '../testIDs';

import {
  PerpLayoutSettingsContent,
  PerpLayoutSettingsEntry,
  PerpPositionActionsSettingsContent,
  showPerpLayoutSettingsDialog,
} from './PerpLayoutSettings';
import { PerpMenu } from './PerpMenu';
import { PerpsActivityCenterContent } from './PerpsActivityCenterAction';

const SETTINGS_PANEL_WIDTH = 360;

const ABSTRACTION_MODE_OPTIONS = [
  {
    label: 'Unified Account',
    value: 'u' as const,
    mode: EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT,
  },
  {
    label: 'Disabled',
    value: 'i' as const,
    mode: EHyperLiquidAbstractionMode.DISABLED,
  },
  {
    label: 'Portfolio Margin',
    value: 'p' as const,
    mode: EHyperLiquidAbstractionMode.PORTFOLIO_MARGIN,
  },
];

function DevAbstractionModeSelector() {
  const [modeData] = usePerpsAbstractionModeAtom();
  const [activeAccount] = usePerpsActiveAccountAtom();

  const modeMap = {
    u: 'unifiedAccount',
    i: 'disabled',
    p: 'portfolioMargin',
  } as const;

  const handleSetMode = async (mode: 'i' | 'u' | 'p') => {
    if (!activeAccount?.accountId || !activeAccount?.accountAddress) return;
    try {
      await backgroundApiProxy.serviceHyperliquidExchange.setAbstractionWithUserWallet(
        {
          userAccountId: activeAccount.accountId,
          userAddress: activeAccount.accountAddress,
          abstraction: modeMap[mode],
        },
      );
      await backgroundApiProxy.serviceHyperliquid.fetchUserAbstraction(
        activeAccount.accountAddress,
      );
    } catch (e) {
      Toast.error({ title: (e as Error)?.message || 'Failed to set mode' });
    }
  };

  if (!platformEnv.isDev) {
    return null;
  }

  return (
    <YStack
      mx="$3"
      pt="$2"
      gap="$2"
      borderTopWidth={1}
      borderColor="$borderSubdued"
      mt="$2"
    >
      <SizableText size="$bodySmMedium" color="$textSubdued">
        Account Mode
      </SizableText>
      <XStack gap="$2" flexWrap="wrap">
        {ABSTRACTION_MODE_OPTIONS.map((opt) => {
          const isActive = modeData?.mode === opt.mode;
          return (
            <SizableText
              key={opt.value}
              size="$bodySm"
              px="$2"
              py="$1"
              borderRadius="$2"
              borderWidth={1}
              borderColor={isActive ? '$borderActive' : '$borderSubdued'}
              backgroundColor={isActive ? '$bgActive' : '$bgSubdued'}
              cursor="pointer"
              onPress={() => handleSetMode(opt.value)}
            >
              {opt.label}
            </SizableText>
          );
        })}
      </XStack>
    </YStack>
  );
}

interface IPerpSettingsPopoverContentProps {
  closePopover: () => void | Promise<void>;
  onOpenPortfolio?: () => void;
  onOpenActivityCenter?: () => void;
  onOpenGuide?: () => void;
  showActivityCenterEntry?: boolean;
  showChartPositionSetting?: boolean;
  showGuideEntry?: boolean;
}

function SpotDustingOptOutSetting() {
  const intl = useIntl();
  const [activeAccount] = usePerpsActiveAccountAtom();
  const [activeAccountStatus] = usePerpsActiveAccountStatusAtom();
  const [spotDusting] = usePerpsSpotDustingAtom();
  const [pendingStatus, setPendingStatus] = useState<
    | {
        accountAddress: string;
        enabled: boolean;
      }
    | undefined
  >();

  const activeAccountAddress = activeAccount.accountAddress?.toLowerCase();
  const activeAccountAddressRef = useRef(activeAccountAddress);
  activeAccountAddressRef.current = activeAccountAddress;
  const statusMatchesActiveAccount =
    Boolean(activeAccountAddress) &&
    spotDusting?.accountAddress?.toLowerCase() === activeAccountAddress;
  const serverEnabled = statusMatchesActiveAccount
    ? spotDusting?.optOut !== true
    : false;
  const pendingEnabled =
    pendingStatus && pendingStatus.accountAddress === activeAccountAddress
      ? pendingStatus.enabled
      : undefined;
  const enabled = pendingEnabled ?? serverEnabled;
  const canToggle =
    activeAccountStatus.canTrade === true &&
    statusMatchesActiveAccount &&
    pendingEnabled === undefined;

  useEffect(() => {
    setPendingStatus((prev) =>
      prev?.accountAddress === activeAccountAddress ? prev : undefined,
    );
  }, [activeAccountAddress]);

  const copy = useMemo(
    () => ({
      title: intl.formatMessage({
        id: ETranslations.perp_spot_dusting__title,
      }),
      loadingSubtitle: intl.formatMessage({
        id: ETranslations.perp_spot_dusting_loading__desc,
      }),
      disabledSubtitle: intl.formatMessage({
        id: ETranslations.perp_spot_dusting_enable_trading_required__desc,
      }),
      enabledSubtitle: intl.formatMessage({
        id: ETranslations.perp_spot_dusting_on__desc,
      }),
      disabledStateSubtitle: intl.formatMessage({
        id: ETranslations.perp_spot_dusting_off__desc,
      }),
      loadingToast: intl.formatMessage({
        id: ETranslations.perp_spot_dusting_loading__msg,
      }),
      disabledToast: intl.formatMessage({
        id: ETranslations.perp_spot_dusting_enable_trading_required__msg,
      }),
      enabling: intl.formatMessage({
        id: ETranslations.perp_spot_dusting_turning_on__msg,
      }),
      disabling: intl.formatMessage({
        id: ETranslations.perp_spot_dusting_turning_off__msg,
      }),
      enabled: intl.formatMessage({
        id: ETranslations.perp_spot_dusting_turned_on__msg,
      }),
      disabled: intl.formatMessage({
        id: ETranslations.perp_spot_dusting_turned_off__msg,
      }),
      failed: intl.formatMessage({
        id: ETranslations.perp_spot_dusting_update_failed__msg,
      }),
    }),
    [intl],
  );

  const subtitle = useMemo(() => {
    if (!statusMatchesActiveAccount) {
      return copy.loadingSubtitle;
    }
    if (activeAccountStatus.canTrade !== true) {
      return copy.disabledSubtitle;
    }
    return enabled ? copy.enabledSubtitle : copy.disabledStateSubtitle;
  }, [
    activeAccountStatus.canTrade,
    copy.disabledStateSubtitle,
    copy.disabledSubtitle,
    copy.enabledSubtitle,
    copy.loadingSubtitle,
    enabled,
    statusMatchesActiveAccount,
  ]);

  const handleToggle = useCallback(
    async (value: boolean) => {
      const requestAccountAddress = activeAccountAddressRef.current;
      if (!requestAccountAddress) {
        return;
      }
      if (!statusMatchesActiveAccount) {
        Toast.error({
          title: copy.loadingToast,
        });
        return;
      }

      if (activeAccountStatus.canTrade !== true) {
        Toast.error({
          title: copy.disabledToast,
        });
        return;
      }

      setPendingStatus({
        accountAddress: requestAccountAddress,
        enabled: value,
      });
      const loadingToast = Toast.loading({
        title: value ? copy.enabling : copy.disabling,
        duration: Infinity,
      });
      try {
        await backgroundApiProxy.serviceHyperliquidExchange.setSpotDustingOptOut(
          { optOut: !value },
        );
        loadingToast?.close();
        if (activeAccountAddressRef.current === requestAccountAddress) {
          Toast.success({
            title: value ? copy.enabled : copy.disabled,
          });
        }
      } catch (error) {
        loadingToast?.close();
        if (activeAccountAddressRef.current === requestAccountAddress) {
          Toast.error({
            title: (error as Error)?.message || copy.failed,
          });
        }
      } finally {
        setPendingStatus((prev) =>
          prev?.accountAddress === requestAccountAddress ? undefined : prev,
        );
      }
    },
    [
      activeAccountStatus.canTrade,
      copy.disabledToast,
      copy.disabling,
      copy.disabled,
      copy.enabled,
      copy.enabling,
      copy.failed,
      copy.loadingToast,
      statusMatchesActiveAccount,
    ],
  );

  return (
    <ListItem
      mx="$0"
      px="$3"
      titleProps={{ size: '$bodyMdMedium' }}
      subtitleProps={{ size: '$bodySm' }}
      title={copy.title}
      subtitle={subtitle}
      cursor="default"
    >
      <Switch
        testID="perp-spot-dusting-opt-out-switch"
        size={ESwitchSize.small}
        value={enabled}
        disabled={!canToggle}
        onChange={handleToggle}
      />
    </ListItem>
  );
}

function PerpSettingsMainContent({
  showActivityCenterEntry = false,
  showChartPositionSetting = false,
  showGuideEntry = false,
  showSigningManagementEntry = false,
  onOpenActivityCenter,
  onOpenLayoutSettings,
  onOpenSigningManagement,
  referralContent,
  showDevSettings = true,
  onOpenGuide,
}: Omit<IPerpSettingsPopoverContentProps, 'closePopover'> & {
  showSigningManagementEntry?: boolean;
  onOpenLayoutSettings?: () => void;
  onOpenSigningManagement?: () => void;
  referralContent?: ReactNode;
  showDevSettings?: boolean;
}) {
  const [perpsCustomSettings, setPerpsCustomSettings] =
    usePerpsCustomSettingsAtom();
  const [, setPerpsLayoutState] = usePerpsLayoutStateAtom();
  const intl = useIntl();
  const { gtMd } = useMedia();
  // Every non-native large-screen target has the resizable split layout and a
  // chart with its own display switches.
  const isDesktopLayout = gtMd && !platformEnv.isNative;

  const handleResetLayout = useCallback(() => {
    setPerpsLayoutState(resetPerpDesktopLeftSplit);
    Toast.success({
      title: intl.formatMessage({
        id: ETranslations.perps_layout_reset__msg,
      }),
    });
  }, [intl, setPerpsLayoutState]);

  return (
    <YStack py="$3" px="$2">
      <ListItem
        mx="$0"
        px="$3"
        titleProps={{ size: '$bodyMdMedium' }}
        subtitleProps={{ size: '$bodySm' }}
        title={intl.formatMessage({
          id: ETranslations.perp_setting_title,
        })}
        subtitle={intl.formatMessage({
          id: ETranslations.perp_setting_desc,
        })}
        cursor="default"
      >
        <Switch
          testID="perp-intl-switch"
          size={ESwitchSize.small}
          value={perpsCustomSettings.skipOrderConfirm}
          onChange={(value) => {
            setPerpsCustomSettings((prev) => ({
              ...prev,
              skipOrderConfirm: value,
            }));
          }}
        />
      </ListItem>

      {showSigningManagementEntry && onOpenSigningManagement ? (
        <ListItem
          mx="$0"
          px="$3"
          title={intl.formatMessage({
            id: ETranslations.perp_trade_signing__title,
          })}
          titleProps={{ size: '$bodyMdMedium' }}
          onPress={onOpenSigningManagement}
          testID="perp-signing-management"
        >
          <Icon name="ChevronRightOutline" size="$4" color="$iconSubdued" />
        </ListItem>
      ) : null}

      <SpotDustingOptOutSetting />

      {/* The desktop chart has these switches in its own menu. */}
      {isDesktopLayout ? null : (
        <>
          <ListItem
            mx="$0"
            px="$3"
            titleProps={{ size: '$bodyMdMedium' }}
            subtitleProps={{ size: '$bodySm' }}
            title={intl.formatMessage({
              id: ETranslations.perps_settings_shows_buy_sell_title,
            })}
            cursor="default"
          >
            <Switch
              testID="perp-switch"
              size={ESwitchSize.small}
              value={perpsCustomSettings.showTradeMarks ?? true}
              onChange={(value) => {
                setPerpsCustomSettings((prev) => ({
                  ...prev,
                  showTradeMarks: value,
                }));
              }}
            />
          </ListItem>

          <ListItem
            mx="$0"
            px="$3"
            titleProps={{ size: '$bodyMdMedium' }}
            subtitleProps={{ size: '$bodySm' }}
            title={intl.formatMessage({
              id: ETranslations.perps_settings_shows_positions_title,
            })}
            cursor="default"
          >
            <Switch
              testID="perp-switch"
              size={ESwitchSize.small}
              value={perpsCustomSettings.showChartLines ?? true}
              onChange={(value) => {
                setPerpsCustomSettings((prev) =>
                  setPerpsChartLinesSetting(prev, value),
                );
              }}
            />
          </ListItem>
        </>
      )}

      {isDesktopLayout ? (
        <ListItem
          mx="$0"
          px="$3"
          titleProps={{ size: '$bodyMdMedium' }}
          title={intl.formatMessage({
            id: ETranslations.perp_animate_new_order_book_levels__title,
          })}
          cursor="default"
        >
          <Switch
            testID="perp-order-book-flash-switch"
            size={ESwitchSize.small}
            value={perpsCustomSettings.animateNewOrderBookLevels ?? true}
            onChange={(value) => {
              setPerpsCustomSettings((prev) => ({
                ...prev,
                animateNewOrderBookLevels: value,
              }));
            }}
          />
        </ListItem>
      ) : null}

      {showChartPositionSetting && onOpenLayoutSettings ? (
        <PerpLayoutSettingsEntry
          onPress={onOpenLayoutSettings}
          showFeatureDot={platformEnv.isNative || !gtMd}
        />
      ) : null}

      {showActivityCenterEntry ? (
        <ListItem
          testID={PerpTestIDs.ActivityCenterButton}
          mx="$0"
          px="$3"
          titleProps={{ size: '$bodyMdMedium' }}
          title={intl.formatMessage({
            id: ETranslations.perps_activity_hub,
          })}
          onPress={onOpenActivityCenter}
          cursor="default"
        >
          <Icon name="ChevronRightOutline" size="$4" color="$iconSubdued" />
        </ListItem>
      ) : null}

      {referralContent}

      {showGuideEntry ? (
        <ListItem
          testID={PerpTestIDs.GuideButton}
          mx="$0"
          px="$3"
          titleProps={{ size: '$bodyMdMedium' }}
          title={intl.formatMessage({
            id: ETranslations.perp_guide_title,
          })}
          onPress={onOpenGuide}
          cursor="default"
        >
          <Icon name="ChevronRightOutline" size="$4" color="$iconSubdued" />
        </ListItem>
      ) : null}

      {isDesktopLayout ? (
        <ListItem
          testID={PerpTestIDs.ResetLayoutButton}
          mx="$0"
          px="$3"
          titleProps={{ size: '$bodyMdMedium' }}
          title={intl.formatMessage({
            id: ETranslations.perps_back_to_default_layout__action,
          })}
          onPress={handleResetLayout}
          cursor="default"
        />
      ) : null}

      {showDevSettings ? <DevAbstractionModeSelector /> : null}
    </YStack>
  );
}

export interface IPerpSettingsPopoverProps {
  renderTrigger: ReactNode;
  onOpenReferral: IActivityHubOpenReferral;
  showActivityCenterEntry?: boolean;
  showChartPositionSetting?: boolean;
  showGuideEntry?: boolean;
}

function PerpSettingsMenuContent({
  isPopover = false,
  closePopover,
  onOpenGuide,
  onOpenPortfolio,
  onOpenReferral,
  showActivityCenterEntry,
  showChartPositionSetting,
  showGuideEntry,
}: IPerpSettingsPopoverContentProps & {
  isPopover?: boolean;
  onOpenReferral: IActivityHubOpenReferral;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const [devSettings] = useDevSettingsPersistAtom();
  const [{ perpConfigCommon }] = usePerpsCommonConfigPersistAtom();
  const { showGuide } = useShowGuide({ forceModal: true });
  const closeThenOpen = (action: () => void) => {
    void runAfterActionListClose(closePopover, action, {
      waitForAnimation: false,
    });
  };

  const openSigningManagement = () =>
    closeThenOpen(async () => {
      const { showPerpSigningManagementDialog } =
        await import('./PerpSigningManagement');
      showPerpSigningManagementDialog(intl);
    });

  const renderSettingsContent = (referralContent?: ReactNode) => (
    <PerpSettingsMainContent
      referralContent={referralContent}
      showDevSettings={!isPopover}
      showGuideEntry={isPopover && showGuideEntry}
      showChartPositionSetting={isPopover && showChartPositionSetting}
      showSigningManagementEntry={isPopover && devSettings.enabled}
      onOpenGuide={() => closeThenOpen(onOpenGuide ?? showGuide)}
      onOpenSigningManagement={openSigningManagement}
      onOpenLayoutSettings={() =>
        closeThenOpen(() => {
          showPerpLayoutSettingsDialog({
            title: intl.formatMessage({
              id: ETranslations.perps_layout_settings__title,
            }),
            positionActionsTitle: intl.formatMessage({
              id: ETranslations.perp_position_action_buttons__title,
            }),
          });
        })
      }
    />
  );

  const devSettingsFooter =
    isPopover && platformEnv.isDev ? (
      <YStack px="$2" pb="$3">
        <DevAbstractionModeSelector />
      </YStack>
    ) : undefined;

  return (
    <PerpMenu
      isPopover={isPopover}
      hasCampaigns={Boolean(
        showActivityCenterEntry && perpConfigCommon?.activityCards?.length,
      )}
      layoutSettings={
        isPopover
          ? undefined
          : {
              renderContent: (onOpenPositionActions) => (
                <PerpLayoutSettingsContent
                  onOpenPositionActions={onOpenPositionActions}
                  showChartPosition={showChartPositionSetting}
                />
              ),
              positionActionsContent: (
                <YStack px="$5" py="$4">
                  <PerpPositionActionsSettingsContent />
                </YStack>
              ),
            }
      }
      onOpenHistory={() => {
        closeThenOpen(() => {
          navigation.pushModal(EModalRoutes.PerpModal, {
            screen: EModalPerpRoutes.PerpTradersHistoryList,
          });
        });
      }}
      onOpenGuide={
        showGuideEntry && !isPopover
          ? () => closeThenOpen(onOpenGuide ?? showGuide)
          : undefined
      }
      onOpenHelp={
        isPopover
          ? undefined
          : () =>
              closeThenOpen(() => {
                void showIntercom();
              })
      }
      settingsContent={renderSettingsContent()}
      popoverFooter={showActivityCenterEntry ? undefined : devSettingsFooter}
      onOpenPortfolio={
        onOpenPortfolio ? () => closeThenOpen(onOpenPortfolio) : undefined
      }
      onOpenSigningManagement={
        devSettings.enabled && !isPopover ? openSigningManagement : undefined
      }
      renderActivityCenter={
        showActivityCenterEntry
          ? (menuShortcuts) => (
              <PerpsActivityCenterContent
                entrySource="perpsMenu"
                closePopover={closePopover}
                showTitle={false}
                menuLayout
                menuPopoverLayout={isPopover}
                menuShortcuts={menuShortcuts}
                menuFooter={devSettingsFooter}
                renderMenuReferral={
                  isPopover ? renderSettingsContent : undefined
                }
                onOpenReferral={onOpenReferral}
              />
            )
          : undefined
      }
    />
  );
}

export function showPerpSettingsDialog({
  title,
  onOpenGuide,
  onOpenPortfolio,
  onOpenReferral,
  showActivityCenterEntry = false,
  showChartPositionSetting = false,
  showGuideEntry = false,
}: {
  title: string;
  onOpenPortfolio: () => void;
  onOpenGuide?: () => void;
  onOpenReferral: IActivityHubOpenReferral;
  showActivityCenterEntry?: boolean;
  showChartPositionSetting?: boolean;
  showGuideEntry?: boolean;
}) {
  const dialogInstanceRef: {
    current: ReturnType<typeof Dialog.show> | undefined;
  } = {
    current: undefined,
  };
  const closeDialog = () => {
    return dialogInstanceRef.current?.close();
  };

  const dialogInstance = Dialog.show({
    title,
    showHeader: false,
    showFooter: false,
    sheetDragArea: 'header',
    contentContainerProps: {
      p: '$0',
    },
    floatingPanelProps: {
      overflow: 'hidden',
    },
    renderContent: (
      <PerpsProviderMirror>
        <PerpSettingsMenuContent
          closePopover={closeDialog}
          onOpenGuide={onOpenGuide}
          onOpenPortfolio={onOpenPortfolio}
          onOpenReferral={onOpenReferral}
          showActivityCenterEntry={showActivityCenterEntry}
          showChartPositionSetting={showChartPositionSetting}
          showGuideEntry={showGuideEntry}
        />
      </PerpsProviderMirror>
    ),
  });
  dialogInstanceRef.current = dialogInstance;

  return dialogInstance;
}

export function PerpSettingsPopover({
  renderTrigger,
  showActivityCenterEntry = false,
  showChartPositionSetting = false,
  showGuideEntry = false,
  onOpenReferral,
}: IPerpSettingsPopoverProps) {
  const intl = useIntl();

  return (
    <PerpsProviderMirror>
      <Popover
        title={intl.formatMessage({
          id: ETranslations.address_book_menu_title,
        })}
        renderTrigger={renderTrigger}
        showHeader={false}
        renderContent={({ closePopover }) => (
          <PerpSettingsMenuContent
            isPopover
            closePopover={closePopover}
            onOpenReferral={onOpenReferral}
            showActivityCenterEntry={showActivityCenterEntry}
            showChartPositionSetting={showChartPositionSetting}
            showGuideEntry={showGuideEntry}
          />
        )}
        floatingPanelProps={{
          width: SETTINGS_PANEL_WIDTH,
          maxWidth: SETTINGS_PANEL_WIDTH,
          overflow: 'hidden',
          style: { transformOrigin: 'top right' },
        }}
      />
    </PerpsProviderMirror>
  );
}
