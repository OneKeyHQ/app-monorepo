import { memo, useCallback, useContext, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Divider,
  ESwitchSize,
  Icon,
  Popover,
  SizableText,
  Stack,
  Switch,
  XStack,
  YStack,
  usePopoverContext,
} from '@onekeyhq/components';
import type { IElement } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  getRecentTradingViewNativeLayouts,
  getTradingViewNativeLayoutCopyName,
  getTradingViewNativeLayoutDescription,
  isTradingViewNativeLayoutNameTaken,
} from './layoutModel';
import { TradingViewNativeLayoutsContext } from './TradingViewNativeLayoutsContext';

import type { ITradingViewNativeLayoutsController } from './TradingViewNativeLayoutsContext';
import type { IntlShape } from 'react-intl';

// The shortcut the menu shows beside "Save layout".
const SAVE_SHORTCUT_LABEL = platformEnv.isRuntimeMacOSBrowser ? '⌘S' : 'Ctrl+S';
// Menu items that open a dialog for more input end with an ellipsis.
const ELLIPSIS = '…';

function MenuItem({
  children,
  disabled = false,
  label,
  onPress,
  testID,
  trailing,
}: {
  children?: ReactNode;
  disabled?: boolean;
  label: string;
  onPress?: () => void;
  testID: string;
  trailing?: ReactNode;
}) {
  return (
    <XStack
      testID={testID}
      role="menuitem"
      aria-disabled={disabled}
      minHeight={36}
      px="$2"
      gap="$2.5"
      alignItems="center"
      borderRadius="$2"
      borderCurve="continuous"
      opacity={disabled ? 0.5 : 1}
      cursor={disabled ? 'not-allowed' : 'pointer'}
      userSelect="none"
      hoverStyle={disabled ? undefined : { bg: '$bgHover' }}
      pressStyle={disabled ? undefined : { bg: '$bgActive' }}
      onPress={disabled ? undefined : onPress}
    >
      <YStack flex={1} minWidth={0} py="$1.5">
        <SizableText size="$bodyMd" numberOfLines={1}>
          {label}
        </SizableText>
        {children}
      </YStack>
      {trailing}
    </XStack>
  );
}

function getNameDialogProps(
  controller: ITradingViewNativeLayoutsController,
  intl: IntlShape,
  exceptId?: string,
) {
  return {
    intl,
    isNameTaken: (name: string) =>
      isTradingViewNativeLayoutNameTaken({
        defaultName: controller.defaultLayoutName,
        exceptId,
        name,
        state: controller.layouts,
      }),
  };
}

// The dialogs open on a press: they load then, not with every chart.
const loadLayoutDialogs = () => import('./tradingViewNativeLayoutDialogs');

export function showTradingViewNativeCreateLayoutDialog(
  controller: ITradingViewNativeLayoutsController,
  intl: IntlShape,
) {
  const title = intl.formatMessage({
    id: ETranslations.chart_layout_create__action,
  });
  void loadLayoutDialogs().then(({ showTradingViewNativeLayoutNameDialog }) =>
    showTradingViewNativeLayoutNameDialog({
      ...getNameDialogProps(controller, intl),
      title,
      confirmText: intl.formatMessage({ id: ETranslations.global_create }),
      defaultName: '',
      onSubmit: controller.createLayout,
    }),
  );
}

export function showTradingViewNativeCopyLayoutDialog(
  controller: ITradingViewNativeLayoutsController,
  intl: IntlShape,
) {
  void loadLayoutDialogs().then(({ showTradingViewNativeLayoutNameDialog }) =>
    showTradingViewNativeLayoutNameDialog({
      ...getNameDialogProps(controller, intl),
      title: intl.formatMessage({
        id: ETranslations.chart_layout_copy__action,
      }),
      confirmText: intl.formatMessage({ id: ETranslations.global_create }),
      defaultName: getTradingViewNativeLayoutCopyName({
        defaultName: controller.defaultLayoutName,
        name: controller.getLayoutName(controller.activeLayout),
        state: controller.layouts,
      }),
      onSubmit: controller.copyLayout,
    }),
  );
}

export function showTradingViewNativeRenameLayoutDialog(
  controller: ITradingViewNativeLayoutsController,
  intl: IntlShape,
) {
  const { activeLayout } = controller;
  void loadLayoutDialogs().then(({ showTradingViewNativeLayoutNameDialog }) =>
    showTradingViewNativeLayoutNameDialog({
      ...getNameDialogProps(controller, intl, activeLayout.id),
      title: intl.formatMessage({ id: ETranslations.global_rename }),
      confirmText: intl.formatMessage({ id: ETranslations.global_rename }),
      defaultName: controller.getLayoutName(activeLayout),
      onSubmit: (name) => controller.renameLayout(activeLayout.id, name),
    }),
  );
}

export function showTradingViewNativeLayoutListDialog(
  controller: ITradingViewNativeLayoutsController,
  intl: IntlShape,
) {
  void import('./showTradingViewNativeOpenLayoutDialog').then(
    ({ showTradingViewNativeOpenLayoutDialog }) =>
      showTradingViewNativeOpenLayoutDialog({
        intl,
        namespace: controller.namespace,
        onOpen: (id) => {
          void controller.openLayout(id);
        },
        onDelete: (layout, name) => {
          void loadLayoutDialogs().then(
            ({ confirmTradingViewNativeLayoutDelete }) =>
              confirmTradingViewNativeLayoutDelete({
                intl,
                name,
                onConfirm: () => controller.deleteLayout(layout.id),
              }),
          );
        },
      }),
  );
}

function LayoutMenuContent({
  controller,
  onExportChartData,
}: {
  controller: ITradingViewNativeLayoutsController;
  onExportChartData?: () => void;
}) {
  const intl = useIntl();
  const { closePopover } = usePopoverContext();
  const { getLayoutName, isBusy, isDirty, layouts } = controller;
  const recentLayouts = getRecentTradingViewNativeLayouts(layouts);
  // Each item closes the menu first, so a dialog it opens is not under it.
  const select = useCallback(
    (action: () => void) => () => {
      void closePopover?.();
      action();
    },
    [closePopover],
  );
  return (
    <YStack p="$2" width={272} testID="trading-view-native-layouts-menu">
      <MenuItem
        testID="trading-view-native-layouts-save"
        label={intl.formatMessage({
          id: ETranslations.chart_layout_save__action,
        })}
        disabled={isBusy || !isDirty}
        onPress={select(() => {
          void controller.save();
        })}
        trailing={
          <SizableText size="$bodySm" color="$textSubdued">
            {SAVE_SHORTCUT_LABEL}
          </SizableText>
        }
      />
      <MenuItem
        testID="trading-view-native-layouts-autosave"
        label={intl.formatMessage({
          id: ETranslations.chart_layout_autosave__title,
        })}
        disabled={isBusy}
        onPress={() => {
          void controller.setAutoSave(!layouts.autoSave);
        }}
        trailing={
          <Switch
            testID="trading-view-native-layouts-autosave-switch"
            size={ESwitchSize.small}
            value={layouts.autoSave}
            disabled={isBusy}
            onChange={(checked) => {
              void controller.setAutoSave(Boolean(checked));
            }}
          />
        }
      />
      <Divider my="$1" />
      <MenuItem
        testID="trading-view-native-layouts-copy"
        label={`${intl.formatMessage({
          id: ETranslations.chart_layout_copy__action,
        })}${ELLIPSIS}`}
        disabled={isBusy}
        onPress={select(() =>
          showTradingViewNativeCopyLayoutDialog(controller, intl),
        )}
      />
      <MenuItem
        testID="trading-view-native-layouts-rename"
        label={`${intl.formatMessage({ id: ETranslations.global_rename })}${ELLIPSIS}`}
        disabled={isBusy}
        onPress={select(() =>
          showTradingViewNativeRenameLayoutDialog(controller, intl),
        )}
      />
      <MenuItem
        testID="trading-view-native-layouts-create"
        label={`${intl.formatMessage({
          id: ETranslations.chart_layout_create__action,
        })}${ELLIPSIS}`}
        disabled={isBusy}
        onPress={select(() =>
          showTradingViewNativeCreateLayoutDialog(controller, intl),
        )}
      />
      {onExportChartData ? (
        <>
          <Divider my="$1" />
          <MenuItem
            testID="trading-view-native-layouts-export"
            label={intl.formatMessage({
              id: ETranslations.chart_export_data__action,
            })}
            onPress={select(onExportChartData)}
          />
        </>
      ) : null}
      {recentLayouts.length ? (
        <>
          <Divider my="$1" />
          <SizableText
            px="$2"
            pt="$1.5"
            pb="$1"
            size="$bodySmMedium"
            color="$textSubdued"
          >
            {intl.formatMessage({ id: ETranslations.global_recents })}
          </SizableText>
          {recentLayouts.map((layout) => {
            const description = getTradingViewNativeLayoutDescription(layout, {
              withTime: false,
            });
            return (
              <MenuItem
                key={layout.id}
                testID={`trading-view-native-layouts-recent-${layout.id}`}
                label={getLayoutName(layout)}
                disabled={isBusy}
                onPress={select(() => {
                  void controller.openLayout(layout.id);
                })}
              >
                {description ? (
                  <SizableText
                    size="$bodySm"
                    color="$textSubdued"
                    numberOfLines={1}
                  >
                    {description}
                  </SizableText>
                ) : null}
              </MenuItem>
            );
          })}
        </>
      ) : null}
      <Divider my="$1" />
      <MenuItem
        testID="trading-view-native-layouts-open"
        label={`${intl.formatMessage({
          id: ETranslations.chart_layout_open__action,
        })}${ELLIPSIS}`}
        disabled={isBusy}
        onPress={select(() =>
          showTradingViewNativeLayoutListDialog(controller, intl),
        )}
      />
    </YStack>
  );
}

function isSaveShortcut(event: KeyboardEvent) {
  return (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.code === 'KeyS'
  );
}

/**
 * The layouts menu of the desktop controls row: the open layout's name, and
 * saving, copying, opening and managing layouts. Cmd/Ctrl+S saves while the
 * menu's chart is on screen.
 */
export const TradingViewNativeLayoutMenu = memo(
  ({ onExportChartData }: { onExportChartData?: () => void }) => {
    const intl = useIntl();
    const controller = useContext(TradingViewNativeLayoutsContext);
    // Its node tells whether the menu's chart is on screen.
    const nameRef = useRef<IElement>(null);
    const controllerRef = useRef(controller);
    controllerRef.current = controller;
    useEffect(() => {
      if (
        platformEnv.isNative ||
        typeof globalThis.addEventListener !== 'function'
      ) {
        return;
      }
      const handleKeyDown = (event: KeyboardEvent) => {
        const current = controllerRef.current;
        const name = nameRef.current as unknown as Element | null;
        if (
          !current ||
          !isSaveShortcut(event) ||
          // A page kept mounted out of sight leaves the shortcut to the one
          // on screen.
          !name?.isConnected ||
          !name.getClientRects().length
        ) {
          return;
        }
        // The browser would save the page instead.
        event.preventDefault();
        if (current.isDirty && !current.isBusy) void current.save();
      };
      globalThis.addEventListener('keydown', handleKeyDown);
      return () => globalThis.removeEventListener('keydown', handleKeyDown);
    }, []);
    if (!controller) return null;
    const title = intl.formatMessage({
      id: ETranslations.chart_layout_manage__title,
    });
    const name = controller.getLayoutName(controller.activeLayout);
    return (
      <Popover
        title={title}
        showHeader={false}
        placement="bottom-end"
        floatingPanelProps={{
          width: 'auto',
          // A pointer opens the menu; focusing its first control would ring
          // the autosave switch as if it were picked.
          onOpenAutoFocus: (event: Event) => event.preventDefault(),
        }}
        renderTrigger={
          <XStack
            testID="trading-view-native-layouts-trigger"
            role="button"
            aria-label={title}
            h={30}
            maxWidth={180}
            px="$2.5"
            gap="$1.5"
            flexShrink={0}
            alignItems="center"
            borderRadius="$full"
            borderCurve="continuous"
            hoverStyle={{ bg: '$bgHover' }}
            cursor="pointer"
            userSelect="none"
          >
            {controller.isDirty ? (
              // Unsaved changes, as long as autosave is off.
              <Stack
                testID="trading-view-native-layouts-unsaved"
                w="$1.5"
                h="$1.5"
                borderRadius="$full"
                bg="$iconSubdued"
              />
            ) : null}
            <SizableText
              ref={nameRef}
              size="$bodyMdMedium"
              color="$textSubdued"
              numberOfLines={1}
              flexShrink={1}
            >
              {name}
            </SizableText>
            <Icon
              name="ChevronDownSmallOutline"
              size="$4"
              color="$iconSubdued"
            />
          </XStack>
        }
        renderContent={
          <LayoutMenuContent
            controller={controller}
            onExportChartData={onExportChartData}
          />
        }
      />
    );
  },
);

TradingViewNativeLayoutMenu.displayName = 'TradingViewNativeLayoutMenu';
