import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';
import { useWindowDimensions } from 'react-native';

import {
  Button,
  DashText,
  EPageType,
  HeaderButtonGroup,
  HeaderIconButton,
  Icon,
  IconButton,
  Input,
  NumberSizeableText,
  ScrollView,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
  getFontSize,
} from '@onekeyhq/components';
import { DESKTOP_MODE_UI_PAGE_BORDER_WIDTH } from '@onekeyhq/components/src/utils/sidebar';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { ErrorBoundarySimple } from '@onekeyhq/kit/src/components/ErrorBoundary';
import { TokenSwapHandoffContext } from '@onekeyhq/kit/src/components/TokenListView/TokenListViewContext';
import type { ITokenSwapHandoffParams } from '@onekeyhq/kit/src/components/TokenListView/TokenListViewContext';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  EJotaiContextStoreNames,
  useSettingsAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import LazyLoad from '@onekeyhq/shared/src/lazyLoad';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { buildSwapSelectedTokensColdStartAccountKey } from '@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type { ISwapInitParams } from '@onekeyhq/shared/types/swap/types';

import {
  HOME_TRADE_COLUMN_WIDE_FROM,
  HOME_TRADE_COLUMN_WIDE_WIDTH,
  HOME_TRADE_COLUMN_WIDTH,
} from '../types';

type IEmbeddedSwapProps = {
  storeName?: EJotaiContextStoreNames;
  pageType?: EPageType.modal;
  singleSwapBridgeHeader?: boolean;
  singleSwapBridgeTitle?: string;
  swapBridgeOnly?: boolean;
  swapInitParams?: ISwapInitParams;
  reviewContextKey?: string;
  draftOwnerKey?: string;
  draftNetworkName?: string;
  draftNetworkId?: string;
};

// The Swap card's surfaces as SwapInputContainer draws them (keep in step;
// importing them from there would pull the form into the home's code).
const TRADE_PANEL_HAIRLINE = `0 0 0 ${DESKTOP_MODE_UI_PAGE_BORDER_WIDTH}px var(--borderSubdued)`;
const TRADE_PANEL_RAISED_SHADOW = `${TRADE_PANEL_HAIRLINE}, 0 1px 1px -0.5px rgba(0, 0, 0, 0.05), 0 3px 4px -3px rgba(0, 0, 0, 0.07)`;
// The pay card's height, for the switch button on the seam below it (half
// the cards' 8 gap further down).
const TRADE_PANEL_CARD_SEAM = 122 + 4;

// A Swap card as the form draws it while its tokens and balances load: the
// token pill and the balance as placeholders, everything else in place.
function TradePanelLoadingCard({ pay }: { pay?: boolean }) {
  const intl = useIntl();
  const themeVariant = useThemeVariant();
  const [{ currencyInfo }] = useSettingsPersistAtom();
  const surface = pay
    ? {
        bg: themeVariant === 'dark' ? '$gray3' : '$bg',
        boxShadow: TRADE_PANEL_RAISED_SHADOW,
      }
    : { bg: '$bgSubdued' };
  return (
    <YStack borderRadius="$3" pb="$1.5" {...surface}>
      <XStack pt="$3.5" px="$3.5" alignItems="center">
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({
            id: pay ? ETranslations.swap_page_from : ETranslations.swap_page_to,
          })}
        </SizableText>
      </XStack>
      <XStack alignItems="center">
        <Input
          testID={
            pay
              ? 'home-trade-loading-from-amount'
              : 'home-trade-loading-to-amount'
          }
          // Read-only keeps the field's clear fill, where a non-editable one
          // turns grey.
          readonly
          tabIndex={-1}
          placeholder="0.0"
          size="large"
          height={40}
          fontSize={getFontSize('$heading4xl')}
          fontWeight="600"
          containerProps={{ flex: 1, mt: '$1.5', borderWidth: 0 }}
          {...(pay ? {} : { placeholderTextColor: '$neutral7' })}
        />
        {/* The token pill in its loaded frame (margin, padding, chevron), so
            the token lands where its placeholder stood. */}
        <XStack
          alignItems="center"
          m="$1.5"
          mb="$0"
          py="$1.5"
          pl="$1.5"
          pr="$2.5"
          mr="$3.5"
          bg="$bg"
          borderRadius="$full"
          boxShadow={TRADE_PANEL_HAIRLINE}
        >
          <Skeleton w="$7" h="$7" radius="round" />
          <Stack ml="$2" py="$1.5">
            <Skeleton h="$4" w="$10" />
          </Stack>
          <Icon
            flexShrink={0}
            name="ChevronDownSmallOutline"
            size="$5"
            mr="$-1"
            color="$iconSubdued"
          />
        </XStack>
      </XStack>
      <XStack alignItems="center" justifyContent="space-between">
        <XStack m="$1" px="$2.5" py="$1" alignItems="center">
          <NumberSizeableText
            formatter="value"
            formatterOptions={{ currency: currencyInfo.symbol }}
            size="$bodyMd"
            color="$textSubdued"
            pr="$0.5"
          >
            0.00
          </NumberSizeableText>
        </XStack>
        <XStack m="$1" px="$2.5" py="$1" alignItems="center">
          <Icon name="WalletOutline" size="$4" color="$iconSubdued" mr="$1" />
          <Stack py="$0.5">
            <Skeleton h="$4" w="$12" />
          </Stack>
          {pay ? (
            <SizableText pl="$1" size="$bodyMdMedium" color="$textPlaceholder">
              {intl.formatMessage({ id: ETranslations.send_max })}
            </SizableText>
          ) : null}
        </XStack>
      </XStack>
    </YStack>
  );
}

// While the form's code loads: the form as it first appears, so the column
// keeps its shape and only the placeholders fill in.
function TradePanelLoading() {
  const intl = useIntl();
  return (
    <YStack
      testID="home-trade-loading"
      px="$5"
      pb="$5"
      aria-hidden
      pointerEvents="none"
    >
      <XStack h={40} alignItems="center" justifyContent="space-between">
        <SizableText size="$headingMd">
          {intl.formatMessage({ id: ETranslations.global_swap })}
        </SizableText>
        {/* Disabled keeps the copies out of the tab order; their own icon
            color and opacity keep them looking like the form's. */}
        <HeaderButtonGroup gap="$4" flexShrink={0}>
          <HeaderIconButton
            icon="TradingViewCandlesOutline"
            iconSize="$5"
            iconProps={{ color: '$iconStrong' }}
            size="medium"
            disabled
            opacity={1}
          />
          <HeaderIconButton
            icon="SliderHorOutline"
            iconSize="$5"
            iconProps={{ color: '$iconStrong' }}
            size="medium"
            disabled
            opacity={1}
          />
          <HeaderIconButton
            icon="ClockTimeHistoryOutline"
            iconSize="$5"
            iconProps={{ color: '$iconStrong' }}
            size="medium"
            disabled
            opacity={1}
          />
        </HeaderButtonGroup>
      </XStack>
      <YStack mt="$2.5" gap="$2">
        <TradePanelLoadingCard pay />
        <TradePanelLoadingCard />
        <Stack
          position="absolute"
          top={TRADE_PANEL_CARD_SEAM}
          left="50%"
          zIndex={10}
          style={{ transform: 'translate(-50%, -50%)' }}
        >
          <IconButton
            testID="home-trade-loading-switch"
            icon="ArrowBottomOutline"
            iconProps={{ color: '$icon' }}
            size="small"
            variant="tertiary"
            bg="$bgApp"
            borderWidth="$1"
            boxShadow={TRADE_PANEL_RAISED_SHADOW}
            disabled
            opacity={1}
          />
        </Stack>
      </YStack>
      <XStack mt="$5" alignItems="center" gap="$2">
        <XStack alignItems="center" gap="$1.5">
          <Icon name="AnonymousHiddenOutline" size="$5" color="$iconSubdued" />
          <DashText size="$bodyMd" color="$textSubdued" dashThickness={0.5}>
            {intl.formatMessage({ id: ETranslations.trade_privacy_mode })}
          </DashText>
        </XStack>
        <Skeleton w={32} h={20} radius="round" />
      </XStack>
      <Button
        testID="home-trade-loading-action"
        mt="$4"
        size="large"
        variant="primary"
        borderRadius="$full"
        disabled
      >
        {intl.formatMessage({
          id: ETranslations.swap_page_button_enter_amount,
        })}
      </Button>
    </YStack>
  );
}

// The Market page's embedded form; loaded after the home's first paint.
const LazyEmbeddedSwap = LazyLoad<IEmbeddedSwapProps>(
  () =>
    import(
      /* webpackChunkName: "home-trade-panel" */ '../../Swap/pages/components/SwapMainLand'
    ).then((module) => ({ default: module.default })),
  undefined,
  <TradePanelLoading />,
);

type ITradeHandoff = {
  params: ITokenSwapHandoffParams;
  at: number;
  homeNetworkId?: string;
};

function HomeTradePanel({
  handoff,
  homeNetworkName,
  homeNetworkId,
  importAccountKey,
}: {
  handoff?: ITradeHandoff;
  homeNetworkName?: string;
  homeNetworkId?: string;
  importAccountKey?: string;
}) {
  const intl = useIntl();
  const swapInitParams = useMemo<ISwapInitParams>(
    () =>
      handoff?.params ?? {
        importAccountKey,
        swapTabSwitchType: ESwapTabSwitchType.SWAP,
        swapSource: ESwapSource.WALLET_HOME_TRADE_PANEL,
      },
    [handoff, importAccountKey],
  );
  // A row's hand-off, another home account or another home network starts the
  // form over. Another account alone keeps the pair it finds in the store;
  // a supported network loads that network's default pair.
  const formKey = `${importAccountKey}:${homeNetworkId}:${handoff?.at ?? 0}`;
  const { width: windowWidth } = useWindowDimensions();
  return (
    <YStack
      testID="home-trade-column"
      width={
        windowWidth >= HOME_TRADE_COLUMN_WIDE_FROM
          ? HOME_TRADE_COLUMN_WIDE_WIDTH
          : HOME_TRADE_COLUMN_WIDTH
      }
      flexShrink={0}
      // A full-height pane, ruled off like the Perps trading column, in the
      // page border's hairline width on high-density screens.
      borderLeftWidth={DESKTOP_MODE_UI_PAGE_BORDER_WIDTH}
      borderLeftColor="$borderSubdued"
    >
      <ScrollView flex={1}>
        {/* The form pads its sides and bottom 20 itself; 16 on top sets its
            title row level with the account row beside it. */}
        <YStack pt="$4">
          <AccountSelectorProviderMirror
            config={{ sceneName: EAccountSelectorSceneName.swap }}
            enabledNum={[0, 1]}
          >
            <Stack key={formKey} width="100%">
              {/* A form that fails to load empties the column, not the
                  wallet. */}
              <ErrorBoundarySimple fallback={null}>
                <LazyEmbeddedSwap
                  // Its own store: the token-row Swap modal can be open below
                  // 1280 when the window grows and mounts the column.
                  storeName={EJotaiContextStoreNames.swapHomeTradePanel}
                  pageType={EPageType.modal}
                  singleSwapBridgeHeader
                  // Swap & Bridge only: no Market / Limit selector, and history
                  // offers no trade again for Limit, TWAP or Stock orders.
                  swapBridgeOnly
                  singleSwapBridgeTitle={intl.formatMessage({
                    id: ETranslations.global_swap,
                  })}
                  swapInitParams={swapInitParams}
                  reviewContextKey={`home-trade-panel:${formKey}`}
                  // The store outlives the form, so another home account has to
                  // clear the amounts it left. The pair stays, until the home
                  // network changes.
                  draftOwnerKey={importAccountKey}
                  draftNetworkName={homeNetworkName}
                  draftNetworkId={homeNetworkId}
                />
              </ErrorBoundarySimple>
            </Stack>
          </AccountSelectorProviderMirror>
        </YStack>
      </ScrollView>
    </YStack>
  );
}

// Web and desktop: the home content, with a column holding Swap & Bridge
// beside it from 1280 on. A token row's Swap fills the column instead of
// opening the Swap modal.
export function HomeTradeDock({
  children,
  showPanel,
}: {
  children: ReactNode;
  showPanel: boolean;
}) {
  // The home's account, not whichever account Swap last traded from.
  const { activeAccount } = useActiveAccount({ num: 0 });
  const importAccountKey =
    buildSwapSelectedTokensColdStartAccountKey(activeAccount);
  const homeNetworkId = activeAccount.network?.id;
  const [handoff, setHandoff] = useState<ITradeHandoff>();
  // A hand-off belongs to the account and network whose row made it: another
  // home account or network starts the form over, and switching back does not
  // bring it back.
  useEffect(() => {
    setHandoff(undefined);
  }, [homeNetworkId, importAccountKey]);
  // Nor does a column that comes back after the window narrowed below 1280:
  // it starts from the store, not from a row the user may have moved past.
  useEffect(() => {
    if (!showPanel) setHandoff(undefined);
  }, [showPanel]);
  const activeHandoff =
    handoff?.params.importAccountKey === importAccountKey &&
    handoff?.homeNetworkId === homeNetworkId
      ? handoff
      : undefined;
  const [, setSettings] = useSettingsAtom();
  const handOffSwap = useCallback(
    (params: ITokenSwapHandoffParams) => {
      // What the Swap modal does when it opens with these params: log the
      // entry, keep the derive type, and send to the user's own account.
      if (params.swapSource) {
        defaultLogger.swap.enterSwap.enterSwap({
          enterFrom: params.swapSource,
        });
      }
      if (params.importDeriveType && params.importNetworkId) {
        void backgroundApiProxy.serviceNetwork.saveGlobalDeriveTypeForNetwork({
          networkId: params.importNetworkId,
          deriveType: params.importDeriveType,
        });
      }
      setSettings((v) =>
        v.swapToAnotherAccountSwitchOn
          ? { ...v, swapToAnotherAccountSwitchOn: false }
          : v,
      );
      setHandoff({ params, at: Date.now(), homeNetworkId });
    },
    [homeNetworkId, setSettings],
  );
  return (
    <TokenSwapHandoffContext.Provider
      value={showPanel ? handOffSwap : undefined}
    >
      <XStack flex={1} minHeight={0}>
        {/* The content scrolls here; the column beside it stays. */}
        <YStack flex={1} minWidth={0}>
          {children}
        </YStack>
        {showPanel ? (
          <HomeTradePanel
            handoff={activeHandoff}
            homeNetworkName={activeAccount.network?.name}
            homeNetworkId={homeNetworkId}
            importAccountKey={importAccountKey}
          />
        ) : null}
      </XStack>
    </TokenSwapHandoffContext.Provider>
  );
}
