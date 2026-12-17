import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';

import {
  ActionList,
  IconButton,
  LazyTooltip,
} from '@onekeyhq/components/src/actions';
import type { IActionListSection } from '@onekeyhq/components/src/actions';
import { useNetInfo } from '@onekeyhq/components/src/hooks/useNetInfo';
import {
  Icon,
  Image,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components/src/primitives';
import type {
  IIconProps,
  IKeyOfIcons,
  ISizableTextProps,
  IStackStyle,
} from '@onekeyhq/components/src/primitives';
import type {
  AvatarImage,
  GetProps,
  TamaguiElement,
} from '@onekeyhq/components/src/shared/tamagui';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EPerpPageEnterSource,
  setPerpPageEnterSource,
} from '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import { useBrowserSubmenu } from './BrowserSubmenuColumn/BrowserSubmenuContext';

import type {
  Animated,
  GestureResponderEvent,
  StyleProp,
  ViewStyle,
} from 'react-native';

const emptyFragment = <></>;
const CLOSE_PRESS_MOVE_TOLERANCE_PX = 4;
const cornerCloseVisibleStyle = { opacity: 1, pointerEvents: 'auto' as const };
const cornerCloseShadowStyle = { boxShadow: '0 1px 2px rgba(0, 0, 0, 0.12)' };
// Hover/press tokens are translucent, so they tint a layer above the opaque
// base instead of replacing it; otherwise the favicon shows through.
const cornerCloseHoverStyle = { bg: '$bgHover' } as const;
const cornerClosePressStyle = { bg: '$bgActive' } as const;

// The tooltip content is not plain text, so it cannot use TooltipText's own
// drag handling; keep it closed while a list row is dragged.
function useIsListDragging(enabled: boolean) {
  const [isDragging, setIsDragging] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const onDragBegin = () => setIsDragging(true);
    const onDragEnd = () => setIsDragging(false);
    appEventBus.on(EAppEventBusNames.onDragBeginInListView, onDragBegin);
    appEventBus.on(EAppEventBusNames.onDragEndInListView, onDragEnd);
    return () => {
      appEventBus.off(EAppEventBusNames.onDragBeginInListView, onDragBegin);
      appEventBus.off(EAppEventBusNames.onDragEndInListView, onDragEnd);
    };
  }, [enabled]);
  return enabled && isDragging;
}

export interface IDesktopTabItemProps {
  hideCloseButton?: boolean;
  size?: 'small' | 'medium';
  icon?: IKeyOfIcons;
  showAvatar?: boolean;
  avatarSrc?: GetProps<typeof AvatarImage>['src'];
  label?: string;
  // Shown on hover when the item has no visible label (sidebar icons only).
  tooltipLabel?: string;
  // Rich hover content; takes precedence over tooltipLabel.
  tooltipContent?: React.ReactNode;
  // Controlled by the sidebar, which owns the hover for grouped tooltips.
  tooltipOpen?: boolean;
  selected?: boolean;
  tabBarStyle?: Animated.WithAnimatedValue<StyleProp<ViewStyle>>;
  tabBarItemStyle?: IStackStyle;
  tabBarIconStyle?: IIconProps;
  tabBarLabelStyle?: ISizableTextProps;
  actionList?: IActionListSection[];
  shortcutKey?: EShortcutEvents | string[];
  showTooltip?: boolean;
  onClose?: () => void;
  children?: React.ReactNode;
  trackId?: string;
  showDot?: boolean;
  isContainerHovered?: boolean;
  onPressWhenSelected?: () => void; // New: Click event when already selected
  closeButtonIcon?: IKeyOfIcons;
  closeButtonTitle?: React.ReactNode;
  alwaysShowCloseButton?: boolean;
  /**
   * Show the close button as a badge on the leading icon's top-right corner
   * while hovered (selected row only), for rows that only show their icon.
   */
  cornerCloseButton?: boolean;
}

function BasicDesktopTabItemImage({
  avatarSrc,
  selected,
}: {
  avatarSrc?: string;
  selected?: boolean;
}) {
  const { isRawInternetReachable } = useNetInfo(Boolean(avatarSrc));
  const previousInternetReachableRef = useRef(isRawInternetReachable);
  const [imageReloadVersion, setImageReloadVersion] = useState(0);

  useEffect(() => {
    if (
      previousInternetReachableRef.current === false &&
      isRawInternetReachable === true
    ) {
      setImageReloadVersion((version) => version + 1);
    }
    previousInternetReachableRef.current = isRawInternetReachable;
  }, [isRawInternetReachable]);

  const imageKey = useMemo(
    () => `${avatarSrc ?? ''}:${imageReloadVersion}`,
    [avatarSrc, imageReloadVersion],
  );
  const fallbackElement = useMemo(
    () => (
      <Image.Fallback bg="$bgSidebar" delayMs={180}>
        <Icon
          size="$4.5"
          name="GlobusOutline"
          color={selected ? '$iconActive' : '$iconSubdued'}
        />
      </Image.Fallback>
    ),
    [selected],
  );
  return (
    <Image
      key={imageKey}
      borderRadius="$1"
      size="$4.5"
      m="$px"
      source={avatarSrc}
      fallback={fallbackElement}
    />
  );
}

export const DesktopTabItemImage = memo(BasicDesktopTabItemImage);

export function DesktopTabItem(
  props: IDesktopTabItemProps & GetProps<typeof Stack>,
) {
  const {
    icon,
    label,
    tooltipLabel,
    tooltipContent,
    tooltipOpen,
    selected,
    tabBarStyle,
    tabBarItemStyle,
    tabBarIconStyle,
    tabBarLabelStyle,
    actionList,
    avatarSrc,
    showAvatar = false,
    onPress,
    onClose,
    shortcutKey,
    showTooltip = true,
    trackId,
    size = 'medium',
    children,
    showDot,
    isContainerHovered = false,
    hideCloseButton = false,
    onPressWhenSelected,
    closeButtonIcon,
    closeButtonTitle,
    alwaysShowCloseButton = false,
    cornerCloseButton = false,
    ...rest
  } = props;

  const intl = useIntl();
  const { reportPopoverOpen } = useBrowserSubmenu();
  const stackRef = useRef<TamaguiElement>(null);
  const openActionList = useRef<() => void | undefined>(undefined);
  const [isHovered, setIsHovered] = useState(false);
  const [isContextMenuOpened, setIsContextMenuOpened] = useState(false);
  const onOpenContextMenu = useCallback((e: Event) => {
    e.preventDefault();
    if (openActionList.current) {
      // Only items with their own menu keep the right click; the others let it
      // reach the sidebar's own menu.
      e.stopPropagation();
      openActionList.current();
    }
  }, []);

  useEffect(() => {
    if (!platformEnv.isNative) {
      const stackValue = stackRef?.current as HTMLElement;
      stackValue?.addEventListener('contextmenu', onOpenContextMenu);
      return () => {
        stackValue?.removeEventListener('contextmenu', onOpenContextMenu);
      };
    }
  }, [onOpenContextMenu]);
  const onMouseEnter = useCallback(() => {
    setIsHovered(true);
  }, []);
  const onMouseLeave = useCallback(() => {
    setIsHovered(false);
  }, []);
  const reloadOnPress = useCallback(
    (e: GestureResponderEvent) => {
      setIsHovered(false);
      if (selected) {
        // If there's a specific "when selected" callback, use it first
        if (onPressWhenSelected) {
          onPressWhenSelected();
        }
        // Removed: openActionList?.current?.() to avoid conflict with hover popover
      } else {
        onPress?.(e);
      }
      if (trackId === 'global-perp' && !selected) {
        setPerpPageEnterSource(EPerpPageEnterSource.TabBar);
      }
      if (trackId) {
        defaultLogger.app.page.tabBarClick(trackId);
      }
    },
    [onPress, selected, trackId, onPressWhenSelected],
  );
  const handleRenderItems = useCallback(
    ({ handleActionListOpen }: { handleActionListOpen: () => void }) => {
      openActionList.current = handleActionListOpen;
      return undefined;
    },
    [],
  );
  const handleActionListOpenChange = useCallback(
    (isOpened: boolean) => {
      reportPopoverOpen(isOpened);
      setIsContextMenuOpened(isOpened);
      setIsHovered(isOpened);
    },
    [reportPopoverOpen],
  );
  const tabItemGtMdStyle = useMemo(
    () =>
      ({
        flexDirection: 'row',
        px: '$2',
        bg: selected ? '$bgActive' : undefined,
        borderRadius: '$2',
      }) as IStackStyle,
    [selected],
  );
  const defaultCloseButtonTitle = useMemo(
    () => (
      <LazyTooltip.Text shortcutKey={EShortcutEvents.CloseTab}>
        {intl.formatMessage({
          id: ETranslations.global_close,
        })}
      </LazyTooltip.Text>
    ),
    [intl],
  );
  const closeLabel = intl.formatMessage({ id: ETranslations.global_close });
  const canClose = !hideCloseButton && !!actionList;
  const showCornerCloseButton = cornerCloseButton && canClose;
  // A click on the icon that makes this row active must not leave the close
  // badge under the still pointer: a quick second click would close the tab
  // it just switched to. Defer the badge until the pointer leaves the icon.
  const cornerIconRef = useRef<TamaguiElement>(null);
  const wasSelectedRef = useRef(selected);
  const [isCornerCloseDeferred, setIsCornerCloseDeferred] = useState(false);
  useLayoutEffect(() => {
    const wasSelected = wasSelectedRef.current;
    wasSelectedRef.current = selected;
    const iconElement = cornerIconRef.current as HTMLElement | null;
    if (
      !selected ||
      wasSelected ||
      !showCornerCloseButton ||
      platformEnv.isNative ||
      !iconElement?.matches?.(':hover')
    ) {
      return undefined;
    }
    setIsCornerCloseDeferred(true);
    const release = () => setIsCornerCloseDeferred(false);
    iconElement.addEventListener('pointerleave', release, { once: true });
    return () => {
      iconElement.removeEventListener('pointerleave', release);
      release();
    };
  }, [selected, showCornerCloseButton]);
  // The corner button covers part of the icon, where a row is usually grabbed
  // to reorder it. Drag sorting does not start from a button, so a press that
  // moved at any point is a drag attempt and must not close the tab.
  const closePressMovedRef = useRef(false);
  const closePressTrackingRef = useRef<AbortController | null>(null);
  useEffect(() => () => closePressTrackingRef.current?.abort(), []);
  const handleCornerClosePressIn = useCallback((e: GestureResponderEvent) => {
    closePressTrackingRef.current?.abort();
    closePressMovedRef.current = false;
    if (platformEnv.isNative) return;
    const { pageX, pageY } = e.nativeEvent;
    const tracking = new AbortController();
    closePressTrackingRef.current = tracking;
    const { signal } = tracking;
    const stopTracking = () => tracking.abort();
    document.addEventListener(
      'pointermove',
      (event: PointerEvent) => {
        if (
          Math.hypot(event.pageX - pageX, event.pageY - pageY) >
          CLOSE_PRESS_MOVE_TOLERANCE_PX
        ) {
          closePressMovedRef.current = true;
          stopTracking();
        }
      },
      { signal },
    );
    // Capture phase, so tracking ends before the click that fires onPress.
    document.addEventListener('pointerup', stopTracking, {
      capture: true,
      signal,
    });
    document.addEventListener('pointercancel', stopTracking, {
      capture: true,
      signal,
    });
    globalThis.addEventListener('blur', stopTracking, { signal });
  }, []);
  const handleCornerClosePress = useCallback(
    (e: GestureResponderEvent) => {
      // Keep the row from also switching to the tab being closed.
      e.stopPropagation();
      if (closePressMovedRef.current) return;
      onClose?.();
    },
    [onClose],
  );
  const leadingIcon = useMemo(
    () => (
      <>
        {icon ? (
          <XStack
            className="sidebar-tab-item-icon"
            flexShrink={0}
            width={size === 'small' ? '$5' : '$6'}
            height={size === 'small' ? '$5' : '$6'}
            alignItems="center"
            justifyContent="center"
          >
            <Icon
              flexShrink={0}
              name={icon}
              color={selected ? '$iconActive' : '$iconSubdued'}
              size={size === 'small' ? '$5' : '$6'}
              {...tabBarIconStyle}
            />
            {showDot ? (
              <Stack
                width="$2.5"
                height="$2.5"
                bg="$bgAccent"
                borderRadius="$full"
                position="absolute"
                right={-3}
                top={-2}
                borderWidth="$0.5"
                borderColor="$bgSubdued"
              />
            ) : null}
          </XStack>
        ) : null}
        {showAvatar ? (
          <DesktopTabItemImage avatarSrc={avatarSrc} selected={selected} />
        ) : null}
      </>
    ),
    [icon, size, selected, tabBarIconStyle, showDot, showAvatar, avatarSrc],
  );
  const trigger = useMemo(
    () => (
      <YStack
        {...tabBarItemStyle}
        alignItems="center"
        py="$2"
        $gtMd={tabItemGtMdStyle}
        userSelect="none"
        {...((!selected && {
          pressStyle: {
            bg: '$bgActive',
          },
        }) as any)}
        // Corner mode shows the button and the highlight through CSS :hover:
        // React misses enter/leave when a row slides under a still pointer
        // after the row above closes, leaving rows without a button.
        {...((showCornerCloseButton && {
          group: 'browserTabItem',
          hoverStyle: { bg: '$bgHover' },
        }) as any)}
        {...(((isContextMenuOpened ||
          (isHovered && !showCornerCloseButton) ||
          isContainerHovered) && {
          bg: '$bgHover',
        }) as any)}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        onPress={reloadOnPress}
        {...rest}
        testID={
          selected
            ? `tab-modal-active-item-${rest.id || icon || ''}`
            : `tab-modal-no-active-item-${rest.id || icon || ''}`
        }
      >
        {showCornerCloseButton ? (
          <Stack ref={cornerIconRef} flexShrink={0}>
            {leadingIcon}
            {/* Only the active tab can close from here, as Chrome does for
                narrow tabs: on other tabs a click on the icon means "switch".
                A plain div, not a <button>, so drag sorting can still start
                from the corner of the icon. No fade: it takes clicks as soon
                as the row is hovered, so it must be fully visible by then. */}
            {selected && !isCornerCloseDeferred ? (
              <Stack
                position="absolute"
                // Centered on the favicon's top-right corner.
                top={-7}
                right={-7}
                width="$4"
                height="$4"
                borderRadius="$full"
                bg="$bg"
                borderWidth="$px"
                borderColor="$borderSubdued"
                overflow="hidden"
                alignItems="center"
                justifyContent="center"
                opacity={0}
                pointerEvents="none"
                group="browserTabClose"
                $group-browserTabItem-hover={cornerCloseVisibleStyle}
                style={cornerCloseShadowStyle}
                role="button"
                aria-label={closeLabel}
                testID="browser-bar-options"
                onPressIn={handleCornerClosePressIn}
                onPress={handleCornerClosePress}
              >
                <Stack
                  position="absolute"
                  top={0}
                  right={0}
                  bottom={0}
                  left={0}
                  $group-browserTabClose-hover={cornerCloseHoverStyle}
                  $group-browserTabClose-press={cornerClosePressStyle}
                />
                <Icon
                  name="CrossedSmallOutline"
                  size="$3.5"
                  color="$icon"
                  pointerEvents="none"
                />
              </Stack>
            ) : null}
          </Stack>
        ) : (
          leadingIcon
        )}
        {label ? (
          <SizableText
            flex={1}
            numberOfLines={1}
            mx="$2"
            color="$text"
            size="$bodyMd"
            {...tabBarLabelStyle}
          >
            {label}
          </SizableText>
        ) : null}
        {canClose &&
        !showCornerCloseButton &&
        (alwaysShowCloseButton ||
          selected ||
          isHovered ||
          isContainerHovered) ? (
          <IconButton
            size="small"
            icon={closeButtonIcon ?? 'CrossedSmallOutline'}
            {...(closeButtonIcon ? { iconSize: '$4', p: '$1' } : { p: '$0.5' })}
            variant="tertiary"
            focusVisibleStyle={undefined}
            title={closeButtonTitle ?? defaultCloseButtonTitle}
            m={-3}
            testID="browser-bar-options"
            onPress={onClose}
          />
        ) : null}
        {actionList ? (
          <ActionList
            title=""
            placement="right-start"
            sections={actionList}
            renderTrigger={emptyFragment}
            renderItems={handleRenderItems}
            onOpenChange={handleActionListOpenChange}
          />
        ) : null}
        {children}
      </YStack>
    ),
    [
      tabBarItemStyle,
      tabItemGtMdStyle,
      selected,
      isContextMenuOpened,
      isHovered,
      isContainerHovered,
      onMouseEnter,
      onMouseLeave,
      reloadOnPress,
      rest,
      icon,
      showCornerCloseButton,
      isCornerCloseDeferred,
      closeLabel,
      leadingIcon,
      handleCornerClosePressIn,
      handleCornerClosePress,
      label,
      tabBarLabelStyle,
      canClose,
      alwaysShowCloseButton,
      closeButtonIcon,
      closeButtonTitle,
      defaultCloseButtonTitle,
      actionList,
      handleRenderItems,
      handleActionListOpenChange,
      onClose,
      children,
    ],
  );
  const isListDragging = useIsListDragging(!!tooltipContent);
  return (
    <YStack
      testID={rest.testID}
      ref={stackRef}
      style={tabBarStyle as ViewStyle}
    >
      {showTooltip &&
      (tooltipContent ||
        tooltipLabel ||
        (platformEnv.isDesktop && shortcutKey)) ? (
        <LazyTooltip
          shortcutKey={shortcutKey}
          renderTrigger={trigger}
          renderContent={tooltipContent ?? tooltipLabel ?? label}
          placement="right"
          open={isListDragging ? false : tooltipOpen}
          // Rows move under a still pointer when the list scrolls.
          closeOnScroll={!!tooltipContent}
        />
      ) : (
        trigger
      )}
    </YStack>
  );
}
