import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type {
  InputHTMLAttributes,
  PointerEvent,
  ReactNode,
  RefObject,
  SelectHTMLAttributes,
} from 'react';

import { createPortal } from 'react-dom';
import { useIntl } from 'react-intl';

import {
  Button,
  ButtonFrame,
  Icon,
  IconButton,
  ScrollView,
  SizableText,
  Stack,
  XStack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
import type {
  IButtonProps,
  ISizableTextProps,
  IXStackProps,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { shortcutsKeys } from '@onekeyhq/shared/src/shortcuts/shortcutsKeys.enum';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorage';

import {
  TRADING_VIEW_NATIVE_DRAWING_TOGGLE_BOTTOM_GAP,
  TRADING_VIEW_NATIVE_DRAWING_TOGGLE_COLLAPSED_REACH,
  TRADING_VIEW_NATIVE_DRAWING_TOGGLE_HEIGHT,
  TRADING_VIEW_NATIVE_DRAWING_TOGGLE_REACH,
} from '../../chartConstants';
import {
  DrawingAnchorFields,
  DrawingStyleOptions,
} from '../../drawings/DrawingStyleOptions';
import { DRAWING_ICON_STROKE_WIDTH } from '../../drawings/iconPaths';
import { getOwnerWindow, isHTMLElement, isNode } from '../ownerWindow';

import { TRADING_VIEW_DRAWING_ICONS } from './icons';
import {
  DEFAULT_DRAWING_FONT_SIZE,
  DRAWING_DASH_LABEL_IDS,
  DRAWING_FONT_SIZES,
  DRAWING_TOOLBAR_GROUPS,
  DRAWING_TOOLBAR_GROUP_LABEL_IDS,
  DRAWING_TOOLS,
  MAX_DRAWINGS,
  getDrawingLineStyleUse,
  getDrawingToolbarGroup,
  getSelectionLineStyle,
  isFreehandTool,
  isPathTool,
  isTextDrawingTool,
} from './model';

import type {
  IDrawingStyle,
  IDrawingTool,
  IDrawingToolbarGroup,
} from './model';
import type { IChartDrawingsController } from './useChartDrawings';

type IActionIcon =
  | 'cursor'
  | 'undo'
  | 'redo'
  | 'magnet'
  | 'lock'
  | 'unlock'
  | 'hide'
  | 'show'
  | 'delete'
  | 'stay'
  | 'objects'
  | 'data'
  | 'chevron';

type IPropertiesPosition = { left: number; top: number };

const TOOLS_WIDTH = 48;
const TOGGLE_WIDTH = 16;

/** Whether the user collapsed the drawing tools, shared by every chart. */
export function readDrawingToolsCollapsed() {
  try {
    return (
      appStorage.syncStorage.getBoolean(
        EAppSyncStorageKeys.onekey_trading_view_native_drawing_toolbar_collapsed,
      ) === true
    );
  } catch {
    return false;
  }
}

export function saveDrawingToolsCollapsed(isCollapsed: boolean) {
  try {
    void Promise.resolve(
      appStorage.syncStorage.set(
        EAppSyncStorageKeys.onekey_trading_view_native_drawing_toolbar_collapsed,
        isCollapsed,
      ),
    ).catch(() => undefined);
  } catch {
    // Keep the toolbar usable when preference storage is unavailable.
  }
}

function DrawingButton({
  active,
  disabled,
  disabledOpacity = 0.3,
  menuItem,
  ...props
}: Omit<IButtonProps, 'color'> & {
  active?: boolean;
  disabledOpacity?: number;
  menuItem?: boolean;
}) {
  // Preserve the radio role on a menu item's rendered button.
  const roleProps = menuItem ? { role: undefined } : {};
  return (
    <ButtonFrame
      {...roleProps}
      width={36}
      height={28}
      minWidth={0}
      flexShrink={0}
      padding={0}
      borderWidth={0}
      borderRadius={5}
      backgroundColor={active ? '$bgActive' : '$transparent'}
      cursor={disabled ? 'default' : 'pointer'}
      opacity={disabled ? disabledOpacity : 1}
      disabled={disabled}
      hoverStyle={disabled ? undefined : { backgroundColor: '$bgHover' }}
      focusVisibleStyle={{
        outlineColor: '$iconActive',
        outlineWidth: 2,
        outlineStyle: 'solid',
        outlineOffset: -2,
      }}
      {...props}
    />
  );
}

function DrawingDivider() {
  return (
    <Stack
      width={28}
      height={1}
      flexShrink={0}
      backgroundColor="$borderSubdued"
      marginVertical={3}
    />
  );
}

function DrawingFieldLabel(props: IXStackProps) {
  return (
    <XStack
      render="label"
      alignItems="center"
      gap={8}
      marginVertical={6}
      {...props}
    />
  );
}

function DrawingField(props: ISizableTextProps) {
  return (
    <SizableText
      color="$text"
      backgroundColor="$bg"
      borderColor="$borderSubdued"
      borderWidth={1}
      borderRadius={4}
      fontSize={12}
      lineHeight={18}
      {...props}
    />
  );
}

function DrawingSelect({
  expanded = false,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { expanded?: boolean }) {
  return (
    <DrawingField
      render={<select {...props} />}
      height={expanded ? 30 : 27}
      minWidth={expanded ? 72 : undefined}
      paddingHorizontal={expanded ? 8 : undefined}
    >
      {children}
    </DrawingField>
  );
}

function DrawingInput({
  expanded = false,
  flexible = false,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  expanded?: boolean;
  flexible?: boolean;
}) {
  const isColor = props.type === 'color';
  let width = flexible ? 0 : 180;
  let height: number | undefined;
  if (isColor) {
    width = expanded ? 48 : 28;
    height = expanded ? 30 : 27;
  }
  return (
    <DrawingField
      render={<input {...props} />}
      width={width}
      minWidth={0}
      flex={flexible ? 1 : undefined}
      flexShrink={isColor ? 0 : undefined}
      height={height}
      padding={isColor ? 2 : 5}
      cursor={isColor ? 'pointer' : undefined}
    />
  );
}

export function DrawingIcon({
  name,
  color = 'currentColor',
}: {
  name: keyof typeof TRADING_VIEW_DRAWING_ICONS;
  color?: string;
}) {
  const isChevron = name === 'chevron';
  return (
    <Stack
      render="span"
      aria-hidden
      alignItems="center"
      justifyContent="center"
      flexShrink={0}
      pointerEvents="none"
      width={isChevron ? 12 : 20}
      height={isChevron ? 12 : 20}
    >
      <svg
        width="100%"
        height="100%"
        viewBox={isChevron ? '0 0 12 16' : '0 0 24 24'}
        fill="none"
        stroke={color}
        strokeWidth={DRAWING_ICON_STROKE_WIDTH}
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        <path d={TRADING_VIEW_DRAWING_ICONS[name]} />
      </svg>
    </Stack>
  );
}

function ToolButton({
  label,
  title = label,
  icon,
  active,
  disabled,
  disabledOpacity,
  onClick,
  children,
  testID,
  compact = false,
}: {
  label: string;
  title?: string;
  icon?: IDrawingTool | IActionIcon;
  active?: boolean;
  disabled?: boolean;
  disabledOpacity?: number;
  onClick: () => void;
  children?: ReactNode;
  testID?: string;
  compact?: boolean;
}) {
  const theme = useTheme();
  return (
    <DrawingButton
      render={<button type="button" title={title} aria-label={label} />}
      testID={testID}
      aria-label={label}
      aria-pressed={active}
      active={active}
      disabled={disabled}
      disabledOpacity={disabledOpacity}
      width={compact ? 28 : 36}
      onPress={onClick}
    >
      {icon ? (
        <DrawingIcon
          name={icon}
          color={active ? theme.iconActive.val : theme.iconSubdued.val}
        />
      ) : (
        children
      )}
    </DrawingButton>
  );
}

function FontSizeSelect({
  id,
  value = DEFAULT_DRAWING_FONT_SIZE,
  disabled,
  onChange,
  expanded,
}: {
  id?: string;
  value?: number;
  disabled: boolean;
  onChange: (fontSize: number) => void;
  expanded?: boolean;
}) {
  const intl = useIntl();
  const label = intl.formatMessage({
    id: ETranslations.market_drawing_font_size__title,
  });
  return (
    <DrawingSelect
      expanded={expanded}
      id={id}
      aria-label={label}
      data-testid="chart-drawing-font-size"
      title={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(Number(event.target.value))}
    >
      {DRAWING_FONT_SIZES.map((fontSize) => (
        <option key={fontSize} value={fontSize}>
          {fontSize}
        </option>
      ))}
    </DrawingSelect>
  );
}

function LineStyleControls({
  style,
  use,
  disabled,
  onChange,
}: {
  style: Pick<IDrawingStyle, 'width' | 'dash'>;
  use: { width: boolean; dash: boolean };
  disabled: boolean;
  onChange: (style: Partial<IDrawingStyle>) => void;
}) {
  const intl = useIntl();
  return (
    <>
      {use.width ? (
        <DrawingSelect
          aria-label={intl.formatMessage({
            id: ETranslations.market_drawing_line_width__title,
          })}
          value={style.width}
          disabled={disabled}
          onChange={(event) => onChange({ width: Number(event.target.value) })}
        >
          {[1, 2, 3, 4].map((width) => (
            <option key={width} value={width}>
              {width} px
            </option>
          ))}
        </DrawingSelect>
      ) : null}
      {use.dash ? (
        <DrawingSelect
          aria-label={intl.formatMessage({
            id: ETranslations.market_chart_settings__line_style,
          })}
          value={style.dash}
          disabled={disabled}
          onChange={(event) =>
            onChange({
              dash: event.target.value as IDrawingStyle['dash'],
            })
          }
        >
          {(['solid', 'dashed', 'dotted'] as const).map((dash) => (
            <option key={dash} value={dash}>
              {intl.formatMessage({ id: DRAWING_DASH_LABEL_IDS[dash] })}
            </option>
          ))}
        </DrawingSelect>
      ) : null}
    </>
  );
}

export function DrawingToolbar({
  controller,
  isCollapsed: isCollapsedProp,
  mainChartBottomInset,
  onCollapsedChange,
  toolsContainer,
  toolsRef,
}: {
  controller: IChartDrawingsController;
  /**
   * Collapse state kept by the owner of the tools column, e.g. a split view
   * whose one column shows the tools of whichever chart is selected. Without
   * it the toolbar keeps the preference itself.
   */
  isCollapsed?: boolean;
  onCollapsedChange?: (isCollapsed: boolean) => void;
  mainChartBottomInset: number;
  /**
   * Shows the tools column there instead of at the chart's left, e.g. at the
   * left of all charts of a split view; null leaves it out. The properties of
   * a drawing and the hints stay on the chart.
   */
  toolsContainer?: HTMLElement | null;
  /** Gets the tools column's element. */
  toolsRef?: RefObject<HTMLDivElement | null>;
}) {
  const theme = useTheme();
  const fontSizeControlId = useId();
  const ownRootRef = useRef<HTMLDivElement>(null);
  const rootRef = toolsRef ?? ownRootRef;
  const toolsOutside = toolsContainer !== undefined;
  // The chart's own overlays start past the tools column it holds.
  const overlayInset = toolsOutside ? 0 : TOOLS_WIDTH;
  const propertiesRef = useRef<HTMLDivElement>(null);
  const coordinatesRef = useRef<HTMLDivElement>(null);
  const settingsBodyRef = useRef<HTMLDivElement>(null);
  const propertiesDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    position: IPropertiesPosition;
  } | null>(null);
  const [propertiesPosition, setPropertiesPosition] =
    useState<IPropertiesPosition>(() => ({ left: overlayInset + 14, top: 8 }));
  const intl = useIntl();
  const [ownCollapsed, setOwnCollapsed] = useState(readDrawingToolsCollapsed);
  const collapsed = isCollapsedProp ?? ownCollapsed;
  const toggleToolbarLabel = intl.formatMessage({
    id: collapsed ? ETranslations.global_expand : ETranslations.global_collapse,
  });
  const [positionExpanded, setPositionExpanded] = useState(false);
  const [menu, setMenu] = useState<IDrawingToolbarGroup | null>(null);
  const [lastTools, setLastTools] = useState<Record<string, IDrawingTool>>({
    Lines: 'trend',
  });
  const { state } = controller;
  const selected = state.history.present.find(
    (drawing) => drawing.id === state.selectedId,
  );
  const propertiesVisible =
    !menu && !state.hidden && Boolean(selected || state.tool !== 'cursor');
  const settingsVisible =
    propertiesVisible && Boolean(selected && state.editingCoordinates);
  // Left edge of the chart area the overlays can use.
  const getOverlayMinLeft = useCallback(
    () =>
      (toolsOutside ? 0 : (rootRef.current?.offsetWidth ?? TOOLS_WIDTH)) + 8,
    [rootRef, toolsOutside],
  );
  const clampPropertiesPosition = useCallback(
    (position: IPropertiesPosition): IPropertiesPosition => {
      const panel = propertiesRef.current;
      const container = panel?.offsetParent;
      if (!panel || !isHTMLElement(container)) return position;
      const minLeft = getOverlayMinLeft();
      return {
        left: Math.max(
          minLeft,
          Math.min(
            position.left,
            container.clientWidth - panel.offsetWidth - 8,
          ),
        ),
        top: Math.max(
          8,
          Math.min(
            position.top,
            container.clientHeight - panel.offsetHeight - 8,
          ),
        ),
      };
    },
    [getOverlayMinLeft],
  );
  useEffect(() => {
    const panel = propertiesRef.current;
    const container = panel?.offsetParent;
    if (!propertiesVisible || !panel || !isHTMLElement(container))
      return undefined;
    // The observer of the window that shows the tools, e.g. a floating one.
    const resizeObserver = new (getOwnerWindow(panel).ResizeObserver)(() => {
      setPropertiesPosition((current) => {
        const next = clampPropertiesPosition(current);
        return next.left === current.left && next.top === current.top
          ? current
          : next;
      });
    });
    resizeObserver.observe(panel);
    resizeObserver.observe(container);
    if (rootRef.current) resizeObserver.observe(rootRef.current);
    return () => {
      resizeObserver.disconnect();
      propertiesDragRef.current = null;
    };
  }, [clampPropertiesPosition, propertiesVisible, rootRef]);
  useLayoutEffect(() => {
    const panel = propertiesRef.current;
    const dialog = coordinatesRef.current;
    const container = panel?.offsetParent;
    if (!settingsVisible || !panel || !dialog || !isHTMLElement(container))
      return undefined;
    const body = settingsBodyRef.current;
    const updateSettingsPosition = () => {
      const minLeft = getOverlayMinLeft();
      dialog.style.maxWidth = `${Math.max(0, container.clientWidth - minLeft - 8)}px`;
      const belowTop = panel.offsetTop + panel.offsetHeight + 6;
      const spaceBelow = Math.max(0, container.clientHeight - belowTop - 8);
      const spaceAbove = Math.max(0, panel.offsetTop - 6 - 8);
      // Include the text body's scroll overflow when deciding whether to flip.
      const contentHeight =
        dialog.scrollHeight +
        dialog.offsetHeight -
        dialog.clientHeight +
        (body ? Math.max(0, body.scrollHeight - body.clientHeight) : 0);
      const below = contentHeight <= spaceBelow || spaceBelow >= spaceAbove;
      dialog.style.maxHeight = `${below ? spaceBelow : spaceAbove}px`;
      dialog.style.left = `${Math.max(
        minLeft,
        Math.min(
          panel.offsetLeft,
          container.clientWidth - dialog.offsetWidth - 8,
        ),
      )}px`;
      dialog.style.top = below ? `${belowTop}px` : 'auto';
      dialog.style.bottom = below
        ? 'auto'
        : `${container.clientHeight - panel.offsetTop + 6}px`;
    };
    updateSettingsPosition();
    const resizeObserver = new (getOwnerWindow(panel).ResizeObserver)(
      updateSettingsPosition,
    );
    resizeObserver.observe(panel);
    resizeObserver.observe(dialog);
    resizeObserver.observe(container);
    if (body) resizeObserver.observe(body);
    const textArea = dialog.querySelector('textarea');
    if (textArea) resizeObserver.observe(textArea);
    return () => {
      resizeObserver.disconnect();
    };
  }, [
    getOverlayMinLeft,
    positionExpanded,
    propertiesPosition,
    selected?.id,
    selected?.text,
    settingsVisible,
  ]);
  const finishPropertiesDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (propertiesDragRef.current?.pointerId !== event.pointerId) return;
    propertiesDragRef.current = null;
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const style = selected ?? state.style;
  const activeTool = selected?.tool ?? state.tool;
  const hasText = isTextDrawingTool(activeTool);
  const lineStyle = getSelectionLineStyle(
    state.history.present,
    state.selectedIds,
    activeTool,
    style,
  );
  const groups = DRAWING_TOOLBAR_GROUPS;
  const toolLabel = (tool: IDrawingTool) =>
    intl.formatMessage({ id: DRAWING_TOOLS[tool].labelId });
  const groupLabel = (group: IDrawingToolbarGroup) =>
    intl.formatMessage({ id: DRAWING_TOOLBAR_GROUP_LABEL_IDS[group] });
  // Hydration pauses drawing actions on each symbol switch without dimming their icons.
  const disabled = !state.ready;
  const styleDisabled = Boolean(selected && (selected.locked || state.locked));
  const pointFields =
    selected && state.editingCoordinates ? (
      <>
        {selected.anchor ? (
          <DrawingAnchorFields
            anchor={selected.anchor}
            disabled={styleDisabled}
            onChange={controller.editAnchor}
          />
        ) : (
          <>
            {selected.points
              .map((point, index) => ({ point, index }))
              .filter(
                ({ index }) =>
                  !isFreehandTool(selected.tool) ||
                  index === 0 ||
                  index === selected.points.length - 1,
              )
              .map(({ point, index }) => (
                <YStack key={`${selected.id}-${index}`}>
                  <DrawingFieldLabel>
                    <SizableText fontSize={12}>
                      {intl.formatMessage(
                        { id: ETranslations.market_drawing_point_index__title },
                        { index: index + 1 },
                      )}
                    </SizableText>
                    <DrawingInput
                      flexible={hasText}
                      aria-label={intl.formatMessage(
                        {
                          id: ETranslations.market_drawing_point_index_price__title,
                        },
                        { index: index + 1 },
                      )}
                      key={point.price}
                      type="number"
                      step="any"
                      defaultValue={point.price}
                      disabled={styleDisabled}
                      onBlur={(event) => {
                        if (event.target.value !== '')
                          controller.editPoint(index, {
                            price: event.target.valueAsNumber,
                          });
                      }}
                    />
                  </DrawingFieldLabel>
                  <DrawingFieldLabel>
                    <SizableText fontSize={12}>
                      {intl.formatMessage({
                        id: ETranslations.market_drawing_time_utc__title,
                      })}
                    </SizableText>
                    <DrawingInput
                      flexible={hasText}
                      aria-label={intl.formatMessage(
                        {
                          id: ETranslations.market_drawing_point_index_time__title,
                        },
                        { index: index + 1 },
                      )}
                      key={point.time}
                      type="datetime-local"
                      step="1"
                      defaultValue={new Date(point.time * 1000)
                        .toISOString()
                        .slice(0, 19)}
                      disabled={styleDisabled}
                      onBlur={(event) => {
                        if (event.target.value)
                          controller.editPoint(index, {
                            time:
                              new Date(`${event.target.value}Z`).getTime() /
                              1000,
                          });
                      }}
                    />
                  </DrawingFieldLabel>
                </YStack>
              ))}
          </>
        )}
      </>
    ) : null;
  const cancelKey = 'Esc';
  let hint = intl.formatMessage(
    {
      id: state.draft
        ? ETranslations.market_drawing_finish_hint__desc
        : ETranslations.market_drawing_place_point_hint__desc,
    },
    { cancelKey },
  );
  if (
    state.tool === 'measure' ||
    (state.tool !== 'cursor' && isFreehandTool(state.tool))
  )
    hint = intl.formatMessage(
      { id: ETranslations.market_drawing_drag_hint__desc },
      { cancelKey },
    );
  if (state.tool !== 'cursor' && isPathTool(state.tool))
    hint = intl.formatMessage(
      { id: ETranslations.market_drawing_path_hint__desc },
      { finishKey: 'Enter', cancelKey },
    );
  if (state.history.present.length >= MAX_DRAWINGS && state.tool !== 'measure')
    hint = intl.formatMessage({
      id: ETranslations.market_drawing_limit_reached__msg,
    });
  if (state.saveFailed)
    hint = intl.formatMessage({
      id: ETranslations.market_drawing_save_failed__msg,
    });
  const shortcuts: Partial<Record<IDrawingTool, string>> = {
    trend: `${shortcutsKeys.Alt} T`,
    horizontal: `${shortcutsKeys.Alt} H`,
    horizontalRay: `${shortcutsKeys.Alt} J`,
    vertical: `${shortcutsKeys.Alt} V`,
    cross: `${shortcutsKeys.Alt} C`,
    fib: `${shortcutsKeys.Alt} F`,
    rectangle: `${shortcutsKeys.Alt} ${shortcutsKeys.Shift} R`,
    measure: intl.formatMessage(
      { id: ETranslations.market_drawing_measure_shortcut__desc },
      { shiftKey: shortcutsKeys.Shift },
    ),
  };
  useEffect(() => {
    if (!menu) return undefined;
    // Presses and keys reach the document that shows the tools.
    const ownerDocument = getOwnerWindow(rootRef.current).document;
    const close = (event: globalThis.PointerEvent) => {
      if (isNode(event.target) && !rootRef.current?.contains(event.target))
        setMenu(null);
    };
    ownerDocument.addEventListener('pointerdown', close);
    const root = rootRef.current;
    const leave = (event: globalThis.FocusEvent) => {
      if (isNode(event.relatedTarget) && !root?.contains(event.relatedTarget))
        setMenu(null);
    };
    root?.addEventListener('focusout', leave);
    const navigate = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenu(null);
        return;
      }
      // Several toolbars can be on screen. Keys pressed while focus is in
      // another one, or anywhere else on the page, are not for this menu.
      const focused = ownerDocument.activeElement;
      if (focused && focused !== ownerDocument.body && !root?.contains(focused))
        return;
      const items = Array.from(
        rootRef.current?.querySelectorAll<HTMLButtonElement>(
          '[role="menuitemradio"]',
        ) ?? [],
      );
      const index = items.findIndex(
        (item) => item === ownerDocument.activeElement,
      );
      if (event.key === 'ArrowDown') items[(index + 1) % items.length]?.focus();
      else if (event.key === 'ArrowUp')
        items[(index + items.length - 1) % items.length]?.focus();
      else if (event.key === 'Home') items[0]?.focus();
      else if (event.key === 'End') items.at(-1)?.focus();
      else return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    ownerDocument.addEventListener('keydown', navigate, true);
    return () => {
      ownerDocument.removeEventListener('pointerdown', close);
      root?.removeEventListener('focusout', leave);
      ownerDocument.removeEventListener('keydown', navigate, true);
    };
  }, [menu, rootRef]);
  // Tools that go off screen, e.g. with the selection to another chart of a
  // split view, leave no menu, tool, unfinished drawing or selected drawing
  // behind: nothing would show them, and the press that brings the tools back
  // would start a drawing.
  const toolsShown = toolsContainer !== null;
  const { selectTool, state: drawingState } = controller;
  useEffect(() => {
    if (toolsShown) return;
    setMenu(null);
    if (
      drawingState.tool !== 'cursor' ||
      drawingState.draft ||
      drawingState.selectedIds.length > 0
    )
      selectTool('cursor');
  }, [drawingState, selectTool, toolsShown]);
  const renderTools = (children?: ReactNode) => (
    <YStack
      render={<div ref={rootRef} data-collapsed={collapsed} />}
      testID="chart-drawing-toolbar"
      role="group"
      aria-label={intl.formatMessage({
        id: ETranslations.market_drawing_chart_drawings__title,
      })}
      position="static"
      width={collapsed ? 0 : TOOLS_WIDTH}
      flexShrink={0}
      borderRightWidth={collapsed ? 0 : 1}
      borderColor="$borderSubdued"
      paddingVertical={2}
      backgroundColor="$transparent"
      zIndex={4}
    >
      <ScrollView
        display={collapsed ? 'none' : 'flex'}
        flex={1}
        minHeight={0}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ alignItems: 'center' }}
        role="toolbar"
        aria-label={intl.formatMessage({
          id: ETranslations.market_drawing_drawing_tools__title,
        })}
        aria-orientation="vertical"
      >
        <ToolButton
          label={`${intl.formatMessage({
            id: ETranslations.market_drawing_cursor__title,
          })} (${cancelKey})`}
          title={intl.formatMessage(
            { id: ETranslations.market_drawing_cursor_shortcut__desc },
            { cancelKey, shiftKey: shortcutsKeys.Shift },
          )}
          icon="cursor"
          active={state.tool === 'cursor'}
          onClick={() => {
            controller.selectTool('cursor');
            setMenu(null);
          }}
        />
        <DrawingDivider />
        {groups.map((group) => {
          const tool =
            lastTools[group] ??
            (Object.keys(DRAWING_TOOLS) as IDrawingTool[]).find(
              (key) => getDrawingToolbarGroup(key) === group,
            ) ??
            'trend';
          return (
            <XStack
              key={group}
              alignItems="center"
              justifyContent="center"
              width="100%"
            >
              <ToolButton
                label={toolLabel(tool)}
                title={
                  shortcuts[tool]
                    ? `${toolLabel(tool)} (${shortcuts[tool]})`
                    : toolLabel(tool)
                }
                icon={tool}
                disabled={disabled}
                disabledOpacity={1}
                active={
                  state.tool !== 'cursor' &&
                  getDrawingToolbarGroup(state.tool) === group
                }
                onClick={() => {
                  controller.selectTool(tool);
                  setMenu(null);
                }}
              />
              <DrawingButton
                render={
                  <button
                    type="button"
                    title={groupLabel(group)}
                    aria-label={groupLabel(group)}
                  />
                }
                position="absolute"
                right={0}
                width={12}
                aria-label={groupLabel(group)}
                aria-haspopup="menu"
                aria-expanded={menu === group}
                disabled={disabled}
                disabledOpacity={1}
                onPress={() => setMenu(menu === group ? null : group)}
              >
                <DrawingIcon name="chevron" color={theme.iconSubdued.val} />
              </DrawingButton>
            </XStack>
          );
        })}
        <DrawingDivider />
        <ToolButton
          label={intl.formatMessage({
            id: ETranslations.market_drawing_magnet_mode__title,
          })}
          title={intl.formatMessage(
            { id: ETranslations.market_drawing_magnet_shortcut__desc },
            { modifierKey: shortcutsKeys.CmdOrCtrl },
          )}
          icon="magnet"
          active={state.magnet}
          onClick={() => controller.toggle('magnet')}
        />
        <ToolButton
          label={intl.formatMessage({
            id: ETranslations.market_drawing_stay_in_drawing_mode__title,
          })}
          icon="stay"
          active={state.stayInDrawingMode}
          onClick={() => controller.toggle('stayInDrawingMode')}
        />
        <ToolButton
          label={intl.formatMessage({
            id: state.locked
              ? ETranslations.market_drawing_unlock_all_drawings__action
              : ETranslations.market_drawing_lock_all_drawings__action,
          })}
          icon={state.locked ? 'lock' : 'unlock'}
          active={state.locked}
          onClick={() => controller.toggle('locked')}
        />
        <ToolButton
          label={`${intl.formatMessage({
            id: state.hidden
              ? ETranslations.market_drawing_show_drawings__action
              : ETranslations.market_drawing_hide_drawings__action,
          })} (${shortcutsKeys.CmdOrCtrl} ${shortcutsKeys.Alt} H)`}
          icon={state.hidden ? 'show' : 'hide'}
          active={state.hidden}
          onClick={() => controller.toggle('hidden')}
        />
        <DrawingDivider />
        <ToolButton
          label={`${intl.formatMessage({ id: ETranslations.menu_undo })} (${
            shortcutsKeys.CmdOrCtrl
          } Z)`}
          icon="undo"
          disabled={!state.history.past.length}
          onClick={() => controller.historyAction('undo')}
        />
        <ToolButton
          label={`${intl.formatMessage({ id: ETranslations.menu_redo })} (${
            shortcutsKeys.CmdOrCtrl
          } Y)`}
          title={`${intl.formatMessage({ id: ETranslations.menu_redo })} (${
            shortcutsKeys.CmdOrCtrl
          } Y / ${shortcutsKeys.CmdOrCtrl} ${shortcutsKeys.Shift} Z)`}
          icon="redo"
          disabled={!state.history.future.length}
          onClick={() => controller.historyAction('redo')}
        />
        <ToolButton
          label={intl.formatMessage({
            id: ETranslations.market_drawing_remove_unlocked_drawings__action,
          })}
          icon="delete"
          disabled={
            state.locked ||
            !state.history.present.some((drawing) => !drawing.locked)
          }
          onClick={controller.clear}
        />
        <ToolButton
          label={intl.formatMessage({
            id: ETranslations.market_drawing_object_tree__title,
          })}
          icon="objects"
          testID="chart-object-tree-toggle"
          active={state.panel === 'objects'}
          onClick={() => {
            controller.togglePanel('objects');
            setMenu(null);
          }}
        />
        <ToolButton
          label={`${intl.formatMessage({
            id: ETranslations.market_drawing_data_window__title,
          })} (${shortcutsKeys.Alt} D)`}
          icon="data"
          testID="chart-data-window-toggle"
          active={state.panel === 'data'}
          onClick={() => {
            controller.togglePanel('data');
            setMenu(null);
          }}
        />
      </ScrollView>
      <Stack
        position="absolute"
        left={
          (collapsed
            ? TRADING_VIEW_NATIVE_DRAWING_TOGGLE_COLLAPSED_REACH
            : TOOLS_WIDTH + TRADING_VIEW_NATIVE_DRAWING_TOGGLE_REACH) -
          TOGGLE_WIDTH
        }
        bottom={
          mainChartBottomInset + TRADING_VIEW_NATIVE_DRAWING_TOGGLE_BOTTOM_GAP
        }
        width={TOGGLE_WIDTH}
        height={TRADING_VIEW_NATIVE_DRAWING_TOGGLE_HEIGHT}
        borderRadius="$full"
        backgroundColor="$bg"
        zIndex={5}
      >
        <IconButton
          testID="chart-drawing-toolbar-toggle"
          aria-label={toggleToolbarLabel}
          title={toggleToolbarLabel}
          aria-expanded={!collapsed}
          icon={
            collapsed ? 'ChevronRightSmallOutline' : 'ChevronLeftSmallOutline'
          }
          iconSize="$3"
          iconProps={{ color: '$text' }}
          hotKey
          width={16}
          height={32}
          padding={0}
          borderWidth={1}
          borderColor="$borderSubdued"
          borderRadius="$full"
          backgroundColor="$transparent"
          hoverStyle={{ backgroundColor: '$bgHover' }}
          pressStyle={{ backgroundColor: '$bgActive' }}
          onPress={() => {
            if (onCollapsedChange) {
              onCollapsedChange(!collapsed);
            } else {
              setOwnCollapsed(!collapsed);
              saveDrawingToolsCollapsed(!collapsed);
            }
            setMenu(null);
          }}
        />
      </Stack>
      {menu ? (
        <ScrollView
          position="absolute"
          left={52}
          top={8}
          width="max-content"
          maxWidth="calc(100% - 60px)"
          maxHeight="calc(100% - 16px)"
          backgroundColor="$bg"
          borderWidth={1}
          borderColor="$borderSubdued"
          borderRadius={8}
          shadowColor="#000000"
          shadowOffset={{ width: 0, height: 6 }}
          shadowRadius={24}
          shadowOpacity={0.13}
          contentContainerStyle={{ padding: 6 }}
          zIndex={10}
          role="menu"
          aria-label={groupLabel(menu)}
        >
          <SizableText
            paddingVertical={9}
            paddingHorizontal={10}
            fontSize={11}
            fontWeight="600"
            color="$textSubdued"
            textTransform="uppercase"
            letterSpacing={0.8}
          >
            {groupLabel(menu)}
          </SizableText>
          {(Object.keys(DRAWING_TOOLS) as IDrawingTool[])
            .filter((tool) => getDrawingToolbarGroup(tool) === menu)
            .map((tool) => (
              <DrawingButton
                key={tool}
                menuItem
                render={
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={state.tool === tool}
                    aria-label={toolLabel(tool)}
                  />
                }
                aria-label={toolLabel(tool)}
                aria-checked={state.tool === tool}
                active={state.tool === tool}
                width="100%"
                height={38}
                paddingHorizontal={10}
                justifyContent="flex-start"
                gap={14}
                borderRadius={4}
                onPress={() => {
                  controller.selectTool(tool);
                  setLastTools((current) => ({ ...current, [menu]: tool }));
                  setMenu(null);
                }}
              >
                <DrawingIcon
                  name={tool}
                  color={
                    state.tool === tool
                      ? theme.iconActive.val
                      : theme.iconSubdued.val
                  }
                />
                <SizableText
                  fontSize={13}
                  numberOfLines={1}
                  flexShrink={1}
                  textAlign="left"
                >
                  {toolLabel(tool)}
                </SizableText>
                <SizableText
                  marginLeft="auto"
                  flexShrink={0}
                  color="$textSubdued"
                  fontSize={10}
                  whiteSpace="nowrap"
                >
                  {shortcuts[tool]}
                </SizableText>
              </DrawingButton>
            ))}
        </ScrollView>
      ) : null}
      {children}
    </YStack>
  );
  const overlays = (
    <>
      {propertiesVisible ? (
        <XStack
          render={<div ref={propertiesRef} />}
          testID="chart-drawing-properties"
          role="toolbar"
          aria-label={intl.formatMessage({
            id: ETranslations.market_drawing_drawing_properties__title,
          })}
          position="absolute"
          left={propertiesPosition.left}
          top={propertiesPosition.top}
          width="max-content"
          maxWidth="calc(100% - 136px)"
          minHeight={46}
          alignItems="center"
          gap={6}
          paddingVertical={3}
          paddingHorizontal={6}
          backgroundColor="$bg"
          borderWidth={1}
          borderColor="$borderSubdued"
          borderRadius={7}
          shadowColor="#000000"
          shadowOffset={{ width: 0, height: 3 }}
          shadowRadius={12}
          shadowOpacity={0.07}
          overflowX="auto"
          zIndex={3}
        >
          <DrawingButton
            width={20}
            cursor="grab"
            pressStyle={{ cursor: 'grabbing' }}
            userSelect="none"
            render={
              <button
                type="button"
                style={{ touchAction: 'none' }}
                data-testid="chart-drawing-properties-drag-handle"
                aria-label={intl.formatMessage({
                  id: ETranslations.market_drawing_move_drawing_properties__action,
                })}
                title={intl.formatMessage({
                  id: ETranslations.market_drawing_drag_to_move__desc,
                })}
                onPointerDown={(event) => {
                  const panel = propertiesRef.current;
                  if (event.button !== 0 || !event.isPrimary || !panel) return;
                  event.preventDefault();
                  event.stopPropagation();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  propertiesDragRef.current = {
                    pointerId: event.pointerId,
                    startX: event.clientX,
                    startY: event.clientY,
                    position: { left: panel.offsetLeft, top: panel.offsetTop },
                  };
                }}
                onPointerMove={(event) => {
                  const drag = propertiesDragRef.current;
                  if (!drag || drag.pointerId !== event.pointerId) return;
                  event.preventDefault();
                  event.stopPropagation();
                  setPropertiesPosition(
                    clampPropertiesPosition({
                      left: drag.position.left + event.clientX - drag.startX,
                      top: drag.position.top + event.clientY - drag.startY,
                    }),
                  );
                }}
                onPointerUp={finishPropertiesDrag}
                onPointerCancel={finishPropertiesDrag}
                onLostPointerCapture={() => {
                  propertiesDragRef.current = null;
                }}
                onKeyDown={(event) => {
                  const x =
                    Number(event.key === 'ArrowRight') -
                    Number(event.key === 'ArrowLeft');
                  const y =
                    Number(event.key === 'ArrowDown') -
                    Number(event.key === 'ArrowUp');
                  if (!x && !y) return;
                  event.preventDefault();
                  event.stopPropagation();
                  setPropertiesPosition((current) =>
                    clampPropertiesPosition({
                      left: current.left + x * 10,
                      top: current.top + y * 10,
                    }),
                  );
                }}
              />
            }
          >
            <Stack aria-hidden pointerEvents="none">
              <Icon name="DragOutline" size="$4" color="$textSubdued" />
            </Stack>
          </DrawingButton>
          <SizableText
            fontSize={12}
            marginHorizontal={4}
            whiteSpace="nowrap"
            flexShrink={0}
          >
            {toolLabel(
              selected?.tool ??
                (state.tool === 'cursor' ? 'trend' : state.tool),
            )}
          </SizableText>
          {lineStyle.use.color ? (
            <DrawingInput
              type="color"
              aria-label={intl.formatMessage({
                id: ETranslations.market_drawing_drawing_color__title,
              })}
              title={intl.formatMessage({
                id: ETranslations.market_drawing_color__title,
              })}
              value={lineStyle.value.color}
              disabled={styleDisabled}
              onChange={(event) =>
                controller.changeStyle({ color: event.target.value })
              }
            />
          ) : null}
          {hasText ? (
            <FontSizeSelect
              value={style.fontSize}
              disabled={styleDisabled}
              onChange={(fontSize) => controller.changeStyle({ fontSize })}
            />
          ) : null}
          <LineStyleControls
            style={lineStyle.value}
            use={lineStyle.use}
            disabled={styleDisabled}
            onChange={controller.changeStyle}
          />
          {selected ? (
            <>
              <DrawingButton
                width="auto"
                paddingHorizontal={5}
                onPress={controller.toggleCoordinates}
              >
                <SizableText fontSize={12} color="$iconSubdued">
                  {intl.formatMessage({ id: ETranslations.global_settings })}
                </SizableText>
              </DrawingButton>
              <ToolButton
                compact
                label={intl.formatMessage({
                  id: selected.locked
                    ? ETranslations.market_drawing_unlock_drawing__action
                    : ETranslations.market_drawing_lock_drawing__action,
                })}
                icon={selected.locked ? 'lock' : 'unlock'}
                active={selected.locked}
                disabled={state.locked}
                onClick={controller.toggleSelectedLock}
              />
              <ToolButton
                compact
                label={intl.formatMessage({
                  id: ETranslations.market_drawing_delete_drawing__action,
                })}
                title={`${intl.formatMessage({
                  id: ETranslations.market_drawing_delete_drawing__action,
                })} (Delete / Backspace)`}
                icon="delete"
                disabled={styleDisabled}
                onClick={controller.removeSelected}
              />
            </>
          ) : null}
        </XStack>
      ) : null}
      {selected && settingsVisible ? (
        <YStack
          render={<div ref={coordinatesRef} />}
          testID="chart-drawing-settings"
          role="dialog"
          aria-label={intl.formatMessage({
            id: ETranslations.market_drawing_drawing_settings__title,
          })}
          position="absolute"
          width={340}
          maxWidth="calc(100% - 100px)"
          maxHeight="calc(100% - 90px)"
          overflow="hidden"
          backgroundColor="$bg"
          borderWidth={1}
          borderColor="$borderSubdued"
          borderRadius={7}
          padding={12}
          shadowColor="#000000"
          shadowOffset={{ width: 0, height: 3 }}
          shadowRadius={12}
          shadowOpacity={0.07}
          zIndex={4}
        >
          <SizableText fontSize={12} fontWeight="600" flexShrink={0}>
            {toolLabel(selected.tool)}
          </SizableText>
          <YStack
            render={<div ref={settingsBodyRef} />}
            minHeight={0}
            flexShrink={1}
            overflowY="auto"
          >
            {isTextDrawingTool(selected.tool) &&
            selected.tool !== 'priceLabel' ? (
              <YStack render="label" gap={6} marginVertical={10}>
                <SizableText fontSize={12}>
                  {intl.formatMessage({
                    id: ETranslations.market_drawing_content__title,
                  })}
                </SizableText>
                <DrawingField
                  key={`${selected.id}-text-${selected.text ?? ''}`}
                  width="100%"
                  minHeight={72}
                  padding={10}
                  borderRadius={5}
                  render={
                    <textarea
                      aria-label={intl.formatMessage({
                        id: ETranslations.market_drawing_drawing_text__title,
                      })}
                      data-testid="chart-drawing-text"
                      maxLength={500}
                      defaultValue={
                        selected.text ??
                        intl.formatMessage({
                          id: ETranslations.market_drawing_tool_text__title,
                        })
                      }
                      disabled={styleDisabled}
                      style={{ resize: 'vertical' }}
                      onBlur={(event) =>
                        controller.changeStyle({ text: event.target.value })
                      }
                    />
                  }
                />
              </YStack>
            ) : null}
            {hasText ? (
              <XStack alignItems="center" gap={20} marginBottom={12}>
                <DrawingFieldLabel
                  flexDirection="column"
                  alignItems="flex-start"
                >
                  <SizableText fontSize={12}>
                    {intl.formatMessage({
                      id: ETranslations.market_drawing_text_color__title,
                    })}
                  </SizableText>
                  <DrawingInput
                    expanded
                    type="color"
                    aria-label={intl.formatMessage({
                      id: ETranslations.market_drawing_text_color__title,
                    })}
                    value={
                      style.textColor ??
                      (activeTool === 'text' ? style.color : '#FFFFFF')
                    }
                    disabled={styleDisabled}
                    onChange={(event) =>
                      controller.changeStyle({ textColor: event.target.value })
                    }
                  />
                </DrawingFieldLabel>
                <DrawingFieldLabel
                  render={
                    <label
                      htmlFor={fontSizeControlId}
                      aria-label={intl.formatMessage({
                        id: ETranslations.market_drawing_font_size__title,
                      })}
                    />
                  }
                  flexDirection="column"
                  alignItems="flex-start"
                >
                  <SizableText fontSize={12}>
                    {intl.formatMessage({
                      id: ETranslations.market_drawing_font_size__title,
                    })}
                  </SizableText>
                  <FontSizeSelect
                    expanded
                    id={fontSizeControlId}
                    value={style.fontSize}
                    disabled={styleDisabled}
                    onChange={(fontSize) =>
                      controller.changeStyle({ fontSize })
                    }
                  />
                </DrawingFieldLabel>
              </XStack>
            ) : null}
            {activeTool === 'callout' ? (
              <YStack
                borderTopWidth={1}
                borderColor="$borderSubdued"
                paddingTop={10}
                marginBottom={8}
              >
                <SizableText fontSize={12} marginBottom={8} fontWeight="600">
                  {intl.formatMessage({
                    id: ETranslations.market_chart_settings__border,
                  })}
                </SizableText>
                <XStack gap={6}>
                  <LineStyleControls
                    style={style}
                    use={getDrawingLineStyleUse(activeTool)}
                    disabled={styleDisabled}
                    onChange={controller.changeStyle}
                  />
                </XStack>
              </YStack>
            ) : null}
            <DrawingStyleOptions
              tool={activeTool}
              style={style}
              disabled={styleDisabled}
              onChange={controller.changeStyle}
            />
            {hasText ? (
              <YStack
                borderTopWidth={1}
                borderColor="$borderSubdued"
                paddingTop={10}
                marginBottom={8}
              >
                <DrawingButton
                  aria-expanded={positionExpanded}
                  width="auto"
                  alignSelf="flex-start"
                  gap={4}
                  onPress={() => setPositionExpanded(!positionExpanded)}
                >
                  <Icon
                    name={
                      positionExpanded
                        ? 'ChevronDownSmallOutline'
                        : 'ChevronRightSmallOutline'
                    }
                    size="$3"
                    color="$textSubdued"
                  />
                  <SizableText fontSize={12} fontWeight="600">
                    {intl.formatMessage({
                      id: ETranslations.market_drawing_position__title,
                    })}
                  </SizableText>
                </DrawingButton>
                {positionExpanded ? pointFields : null}
              </YStack>
            ) : (
              pointFields
            )}
          </YStack>
          <Button
            testID="chart-drawing-settings-done"
            onPress={controller.toggleCoordinates}
            size="small"
            alignSelf="flex-end"
            flexShrink={0}
            backgroundColor="$transparent"
            borderWidth={1}
            borderColor="$borderSubdued"
            borderRadius={4}
            paddingVertical={5}
            paddingHorizontal={12}
            marginTop={6}
            childrenAsText={false}
          >
            <SizableText fontSize={12}>
              {intl.formatMessage({ id: ETranslations.global_done })}
            </SizableText>
          </Button>
        </YStack>
      ) : null}
      {state.saveFailed ||
      state.history.present.length >= MAX_DRAWINGS ||
      state.tool !== 'cursor' ? (
        <SizableText
          role="status"
          position="absolute"
          left={overlayInset + 14}
          bottom={32}
          paddingVertical={5}
          paddingHorizontal={9}
          borderRadius={4}
          backgroundColor="$bg"
          color="$textSubdued"
          fontSize={11}
          pointerEvents="none"
          zIndex={2}
        >
          {hint}
        </SizableText>
      ) : null}
      {state.draft && isPathTool(state.draft.drawing.tool) ? (
        <Button
          testID="chart-drawing-finish"
          position="absolute"
          left={overlayInset + 16}
          bottom={56}
          size="small"
          onPress={controller.finishPath}
          disabled={
            state.draft.anchors.length <
            DRAWING_TOOLS[state.draft.drawing.tool].points
          }
        >
          {intl.formatMessage({
            id: ETranslations.market_drawing_finish_drawing__action,
          })}
        </Button>
      ) : null}
    </>
  );
  if (!toolsOutside) return renderTools(overlays);
  return (
    <>
      {toolsContainer ? createPortal(renderTools(), toolsContainer) : null}
      {/* A zero-width item stacks the overlays over the chart, as the tools
      column does when the chart holds it. */}
      <YStack position="static" width={0} flexShrink={0} zIndex={4}>
        {overlays}
      </YStack>
    </>
  );
}
