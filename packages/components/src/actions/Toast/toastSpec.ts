import { getRgba } from '@tamagui/web';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { resolveIconName } from '../../primitives/Icon/Icons';

import { getToastIconHref } from './toastIconHref';
import { formatToastText } from './toastRichText';

import type {
  IToastColorKey,
  IToastFontKey,
  IToastStyleContext,
} from './toastStyleContext';
import type { IKeyOfIcons } from '../../primitives';
import type {
  IOverlayMessageToast,
  IOverlayNotificationToast,
  IOverlayToastAction,
  IOverlayToastIcon,
  IOverlayToastPosition,
  IOverlayToastText,
} from '@onekeyfe/react-native-native-overlay';

export type IToastActionVariant =
  | 'secondary'
  | 'tertiary'
  | 'primary'
  | 'destructive'
  | 'accent'
  | 'link';

/** One button of a toast's action row: a small `Button`, as data. */
export interface IToastAction {
  label: string;
  /**
   * Every action draws as the same grey pill. A toast has at most two
   * actions; with two, mark exactly one `primary` (development builds warn
   * otherwise): it goes on the right and the other drops its fill. Other
   * variants are accepted for compatibility and draw like `secondary`.
   */
  variant?: IToastActionVariant;
  /** Drawn before the label. */
  icon?: IKeyOfIcons;
  /** Overrides the variant's label color. */
  color?: IToastColorKey;
  disabled?: boolean;
  testID?: string;
  /** Pressing an action closes the toast unless it sets `keepOpen`. */
  keepOpen?: boolean;
  onPress?: () => void | Promise<void>;
}

export type IToastHaptic =
  | 'success'
  | 'warning'
  | 'info'
  | 'error'
  | 'loading'
  | 'none';

export interface IToastMessageSpecInput {
  id: string;
  title: string;
  message?: string;
  icon?: IKeyOfIcons;
  haptic?: IToastHaptic;
  duration: number;
  position?: IOverlayToastPosition;
  actions: IToastAction[];
}

export interface IToastNotificationSpecInput {
  id: string;
  title: string;
  message?: string;
  icon?: IKeyOfIcons;
  iconImageUri?: string;
  imageUri?: string;
  duration: number;
  position?: IOverlayToastPosition;
  actions: IToastAction[];
  pressable: boolean;
}

// One grey pill for every action, in the colors of the secondary `Button`.
// In a pair the left action drops its fill and steps back to subdued text.
const ACTION_COLORS: Record<
  'pill' | 'plain',
  {
    color: IToastColorKey;
    iconColor: IToastColorKey;
    bg: IToastColorKey;
    hoverBg: IToastColorKey;
    activeBg: IToastColorKey;
  }
> = {
  pill: {
    color: 'text',
    iconColor: 'icon',
    bg: 'bgStrong',
    hoverBg: 'bgStrongHover',
    activeBg: 'bgStrongActive',
  },
  plain: {
    color: 'textSubdued',
    iconColor: 'iconSubdued',
    bg: 'transparent',
    hoverBg: 'bgHover',
    activeBg: 'bgActive',
  },
};
// 28 tall: a 20 line, 3 padding and a 1 border on each side.
const ACTION_PADDING_VERTICAL = 3;
const ACTION_PADDING_HORIZONTAL = 10;
const ACTION_BORDER_WIDTH = 1;
// Renderers clamp the radius to half the height: a pill.
const ACTION_RADIUS = 9999;
const ACTION_DISABLED_OPACITY = 0.4;
const ACTION_ICON_SIZE = 16;
const ACTION_ICON_GAP = 6;

const STATUS_ICON_SIZE = 20;

const STATUS_ICONS: Record<
  'success' | 'error' | 'info' | 'warning',
  { name: IKeyOfIcons; color: IToastColorKey }
> = {
  success: { name: 'CheckRadioSolid', color: 'iconSuccess' },
  // A round cross, so an error no longer shares the warning's shape.
  error: { name: 'XCircleSolid', color: 'iconCritical' },
  info: { name: 'InfoCircleSolid', color: 'iconInfo' },
  warning: { name: 'ErrorSolid', color: 'iconCaution' },
};

const NOTIFICATION_BADGE_SIZE = 28;
// 18 in the 28 badge, as the old toast asked for. It passed 18 as a number,
// which is not a size token, so it drew at the icon's 24 default and nearly
// filled the badge.
const NOTIFICATION_ICON_SIZE = 18;
// Trailing thumbnail: no taller than two text lines, rounded to sit with the card.
const NOTIFICATION_IMAGE_SIZE = 40;
const NOTIFICATION_IMAGE_RADIUS = 8;
const NOTIFICATION_DEFAULT_ICON: IKeyOfIcons = 'SpeakerPromoteOutline';

// The native icon registry takes the compact `rgba(r,g,b,a)` form the
// `Icon` primitive hands it.
function nativeIconColor(color: string): string {
  if (!platformEnv.isNative) {
    return color;
  }
  const rgba = getRgba(color);
  return rgba ? `rgba(${rgba.r},${rgba.g},${rgba.b},${rgba.a})` : color;
}

function namedIcon(
  context: IToastStyleContext,
  name: IKeyOfIcons,
  color: string,
  size: number,
): IOverlayToastIcon {
  const resolved = resolveIconName(name, context.isRTL);
  return {
    kind: 'icon',
    name: resolved,
    href: getToastIconHref(resolved),
    color: nativeIconColor(color),
    size,
  };
}

function textStyle(
  context: IToastStyleContext,
  font: IToastFontKey,
  color: string,
): Omit<IOverlayToastText, 'paragraphs'> {
  return {
    ...context.fonts[font],
    fontFamily: context.fontFamily,
    fontFaces: context.fontFaces,
    color,
    tabularNumbers: true,
  };
}

function richText(
  context: IToastStyleContext,
  value: string,
  font: IToastFontKey,
  color: string,
): IOverlayToastText {
  const { colors } = context;
  return {
    ...textStyle(context, font, color),
    paragraphs: formatToastText(value, {
      intl: context.intl,
      fontSize: context.fonts[font].fontSize,
      colors: {
        underline: colors.textSubdued,
        red: colors.textCritical,
        green: colors.textSuccess,
        yellow: colors.textCaution,
        blue: colors.textInfo,
        grey: colors.textSubdued,
      },
    }),
    linkHoverColor: colors.bgHover,
    linkPressedColor: colors.bgActive,
  };
}

function plainText(
  context: IToastStyleContext,
  value: string | undefined,
  font: IToastFontKey,
  color: string,
  numberOfLines: number,
): IOverlayToastText {
  return {
    ...textStyle(context, font, color),
    paragraphs: [value ? [{ text: value }] : []],
    numberOfLines,
    selectable: true,
  };
}

/** The id an action reports through `onAction`: its place in the row. */
export function toastActionId(index: number) {
  return String(index);
}

/**
 * The action row, primary on the right. Ids keep the caller's order, so
 * `onAction` still finds the action that was pressed.
 */
function buildActions(
  context: IToastStyleContext,
  actions: IToastAction[],
): IOverlayToastAction[] {
  const { colors, fonts } = context;
  if (platformEnv.isDev && actions.length > 1) {
    const primaries = actions.filter(
      (action) => action.variant === 'primary',
    ).length;
    if (actions.length > 2 || primaries !== 1) {
      console.warn(
        `Toast: use at most two actions and mark exactly one as variant 'primary' (got ${actions.length} with ${primaries} primary): ${actions
          .map((action) => action.label)
          .join(', ')}`,
      );
    }
  }
  const ordered = actions
    .map((action, index) => ({ action, index }))
    .toSorted(
      (a, b) =>
        Number(a.action.variant === 'primary') -
        Number(b.action.variant === 'primary'),
    );
  return ordered.map(({ action, index }, position) => {
    const tokens =
      ACTION_COLORS[
        ordered.length > 1 && position < ordered.length - 1 ? 'plain' : 'pill'
      ];
    return {
      id: toastActionId(index),
      label: action.label,
      disabled: action.disabled,
      testID: action.testID,
      icon: action.icon
        ? namedIcon(
            context,
            action.icon,
            colors[tokens.iconColor],
            ACTION_ICON_SIZE,
          )
        : undefined,
      iconGap: action.icon ? ACTION_ICON_GAP : undefined,
      color: colors[action.color ?? tokens.color],
      backgroundColor: colors[tokens.bg],
      // A disabled button keeps its resting surface.
      hoverBackgroundColor: action.disabled
        ? undefined
        : colors[tokens.hoverBg],
      pressedBackgroundColor: action.disabled
        ? undefined
        : colors[tokens.activeBg],
      focusRingColor: action.disabled ? undefined : colors.focusRing,
      ...fonts.bodyMdMedium,
      fontFamily: context.fontFamily,
      fontFaces: context.fontFaces,
      paddingVertical: ACTION_PADDING_VERTICAL,
      paddingHorizontal: ACTION_PADDING_HORIZONTAL,
      borderWidth: ACTION_BORDER_WIDTH,
      borderRadius: ACTION_RADIUS,
      disabledOpacity: ACTION_DISABLED_OPACITY,
    };
  });
}

function messageIcon(
  context: IToastStyleContext,
  input: IToastMessageSpecInput,
): IOverlayToastIcon | undefined {
  const { colors } = context;
  const { haptic, icon } = input;
  if (icon) {
    // A custom glyph takes the status color, critical when there is none.
    const status =
      haptic && haptic !== 'loading' && haptic !== 'none'
        ? STATUS_ICONS[haptic]
        : undefined;
    return namedIcon(
      context,
      icon,
      colors[status?.color ?? 'iconCritical'],
      STATUS_ICON_SIZE,
    );
  }
  if (haptic === 'loading') {
    return { kind: 'spinner', color: colors.icon, size: STATUS_ICON_SIZE };
  }
  if (!haptic || haptic === 'none') {
    return undefined;
  }
  const status = STATUS_ICONS[haptic];
  return namedIcon(
    context,
    status.name,
    colors[status.color],
    STATUS_ICON_SIZE,
  );
}

export function buildMessageToastSpec(
  context: IToastStyleContext,
  input: IToastMessageSpecInput,
): IOverlayMessageToast {
  const { colors } = context;
  return {
    id: input.id,
    layout: 'message',
    duration: input.duration,
    position: input.position,
    // A plain 20 solid status icon, no tile.
    icon: messageIcon(context, input),
    title: input.title
      ? richText(context, input.title, 'headingSm', colors.text)
      : undefined,
    message: input.message
      ? richText(context, input.message, 'bodyMd', colors.textSubdued)
      : undefined,
    actions: buildActions(context, input.actions),
    actionsAlign: 'right',
  };
}

export function buildNotificationToastSpec(
  context: IToastStyleContext,
  input: IToastNotificationSpecInput,
): IOverlayNotificationToast {
  const { colors } = context;
  return {
    id: input.id,
    layout: 'notification',
    duration: input.duration,
    position: input.position,
    // An image (a sender's avatar) fills the badge; a named icon sits in it.
    icon: input.iconImageUri
      ? {
          kind: 'image',
          uri: input.iconImageUri,
          size: NOTIFICATION_BADGE_SIZE,
          borderRadius: NOTIFICATION_BADGE_SIZE / 2,
        }
      : namedIcon(
          context,
          input.icon || NOTIFICATION_DEFAULT_ICON,
          colors.icon,
          NOTIFICATION_ICON_SIZE,
        ),
    badgeColor: colors.bgStrong,
    badgeSize: NOTIFICATION_BADGE_SIZE,
    title: plainText(context, input.title, 'headingSm', colors.text, 2),
    message: plainText(context, input.message, 'bodyMd', colors.textSubdued, 3),
    image: input.imageUri
      ? {
          uri: input.imageUri,
          size: NOTIFICATION_IMAGE_SIZE,
          borderRadius: NOTIFICATION_IMAGE_RADIUS,
        }
      : undefined,
    actions: buildActions(context, input.actions),
    actionsAlign: 'right',
    pressable: input.pressable,
  };
}
