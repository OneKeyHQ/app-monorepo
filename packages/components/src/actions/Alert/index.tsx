import type { ComponentType, PropsWithChildren, ReactElement } from 'react';
import { cloneElement, useCallback, useContext, useState } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  createStyledContext,
  styled,
} from '@onekeyhq/components/src/shared/tamagui';
import type { ColorTokens } from '@onekeyhq/components/src/shared/tamagui';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  Button,
  Icon,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '../../primitives';
import { IconButton } from '../IconButton';

import type {
  IButtonProps,
  IKeyOfIcons,
  ISizableTextProps,
  IStackProps,
  IYStackProps,
} from '../../primitives';

export type IAlertType =
  | 'info'
  | 'warning'
  | 'critical'
  | 'success'
  | 'default'
  | 'danger'
  | 'caution';

type IAlertActionProps = {
  primary: string;
  onPrimaryPress?: () => void;
  secondary?: string;
  onSecondaryPress?: () => void;
  isPrimaryLoading?: boolean;
  isSecondaryLoading?: boolean;
  isPrimaryDisabled?: boolean;
  isSecondaryDisabled?: boolean;
  /**
   * On an alert that can be closed this also decides what the action is:
   * - left out: a "label ›" link, for actions that lead somewhere (view, manage,
   *   learn more). It sits next to the text when both fit on one line, under it
   *   otherwise.
   * - set: a button under the text, for alerts that ask for something (turn on
   *   notifications, grant a permission).
   */
  primaryVariant?: IButtonProps['variant'];
  secondaryVariant?: IButtonProps['variant'];
  primaryTestID?: string;
  secondaryTestID?: string;
};

interface IAlertContext {
  type: IAlertType;
  fullBleed?: boolean;
}

const AlertContext = createStyledContext<IAlertContext>({
  type: 'default',
  fullBleed: false,
});

export type IAlertProps = PropsWithChildren<
  {
    type?: IAlertType;
    fullBleed?: boolean;
    title?: string;
    renderTitle?: (props: ISizableTextProps) => ReactElement;
    titleNumberOfLines?: number;
    description?: string;
    descriptionComponent?: React.ReactNode;
    /** Can be dismissed. Only for alerts that are safe to ignore. */
    closable?: boolean;
    onClose?: () => void;
    /** Defaults to the type's own icon; `null` leaves the icon out. */
    icon?: IKeyOfIcons | null;
    action?: IAlertActionProps;
    /**
     * Where an alert that cannot be closed puts its buttons: at the end of the
     * bar, or under the text (`vertical`, for labels that nearly fill the bar).
     * An alert that can be closed never puts a button next to the close button,
     * so it ignores `horizontal`.
     */
    actionLayout?: 'horizontal' | 'vertical';
  } & IStackProps
>;

const AlertFrame = styled(XStack, {
  name: 'Alert',
  context: AlertContext,
  paddingHorizontal: '$4',
  paddingVertical: '$3.5',
  alignItems: 'center',
  gap: '$3',
  // One neutral surface for every type; the type only colors the icon.
  backgroundColor: '$bgStrong',
  borderRadius: '$3',
  borderCurve: 'continuous',
  variants: {
    type: {
      info: {},
      warning: {},
      caution: {},
      critical: {},
      danger: {},
      success: {},
      default: {},
    },
    fullBleed: {
      true: {
        paddingHorizontal: '$pagePadding',
        borderRadius: 0,
        // Full-bleed alerts stack at the top of a page; a neutral hairline
        // keeps two of them from merging into one block.
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '$borderSubdued',
      },
    },
  } as const,
});

const AlertIcon = (props: { children: any }) => {
  const styleContext = useContext(AlertContext as any);
  const { type } = styleContext as IAlertContext;
  const colorMapping: Record<IAlertType, ColorTokens> = {
    default: '$iconSubdued',
    // In dark mode $iconInfo is step 8 while the other types use step 11,
    // which leaves the info icon too dim to carry the type on its own.
    info: '$textInfo',
    warning: '$iconCaution',
    critical: '$iconCritical',
    danger: '$iconCritical',
    success: '$iconSuccess',
    caution: '$iconCritical',
  };
  return cloneElement(props.children, {
    color: colorMapping[type],
  });
};

// On the neutral surface the icon is the only thing that shows the type, so a
// colored type without its own icon falls back to a default one. The default
// error icon is filled so it differs from the default warning by shape, not
// only by hue.
const DEFAULT_ICONS: Partial<Record<IAlertType, IKeyOfIcons>> = {
  info: 'InfoCircleOutline',
  warning: 'ErrorOutline',
  caution: 'ErrorSolid',
  critical: 'ErrorSolid',
  danger: 'ErrorSolid',
  success: 'CheckRadioOutline',
};

// Errors always get the filled icon, so an outline icon that a caller passes is
// drawn filled on those types.
const FILLED_ICONS: Partial<Record<IKeyOfIcons, IKeyOfIcons>> = {
  CloudOffOutline: 'CloudOffSolid',
  ErrorOutline: 'ErrorSolid',
  InfoCircleOutline: 'InfoCircleSolid',
  MessageExclamationOutline: 'MessageExclamationSolid',
  ShieldExclamationOutline: 'ShieldExclamationSolid',
};

function resolveAlertIcon(type?: IAlertType, icon?: IKeyOfIcons | null) {
  const defaultIcon = type ? DEFAULT_ICONS[type] : undefined;
  const resolved = icon === undefined ? defaultIcon : icon;
  const isSevere =
    type === 'critical' || type === 'danger' || type === 'caution';
  return isSevere && resolved ? (FILLED_ICONS[resolved] ?? resolved) : resolved;
}

// Small buttons are 30 tall. On iOS and Android these bring them to 44 without
// reaching into the button next to them.
const ACTION_HIT_SLOP = platformEnv.isNative
  ? { top: 7, bottom: 7 }
  : undefined;
const CLOSE_HIT_SLOP = platformEnv.isNative
  ? { top: 7, bottom: 7, left: 7, right: 7 }
  : undefined;

// The room the close button takes from the heading: the 12 gap, plus the 27 left
// of the 30 wide button once its margins (4 before, -7 after) are counted.
const CLOSE_COLUMN_WIDTH = 39;

// Buttons inside an alert sit one step darker than the standard ones, so they
// stand out more from the alert's own $bgStrong surface. A loading button keeps
// that fill but, like a disabled one, does not answer to hover or press; a
// disabled button keeps the Button's own disabled colors.
function getOnSurfaceButtonStyle(
  variant: IButtonProps['variant'],
  { disabled, loading }: { disabled?: boolean; loading?: boolean } = {},
) {
  const isFilled = !variant || variant === 'secondary';
  if (loading) {
    return isFilled ? ({ bg: '$neutral5' } as const) : {};
  }
  if (disabled) {
    return {};
  }
  if (isFilled) {
    return {
      bg: '$neutral5',
      hoverStyle: { bg: '$neutral6' },
      pressStyle: { bg: '$neutral7' },
    } as const;
  }
  if (variant === 'tertiary') {
    return {
      hoverStyle: { bg: '$neutral5' },
      pressStyle: { bg: '$neutral6' },
    } as const;
  }
  return {};
}

// The quiet "label ›" action of an alert that can be dismissed.
function AlertLinkAction({ action }: { action: IAlertActionProps }) {
  return (
    // Yoga needs this wrapper to wrap the row the link sits in. With the text as
    // the only flexible child it gives the text no basis and never wraps, so
    // this one can shrink too; and on a row that wraps it ignores the negative
    // margins of a tertiary button, so they live in here.
    <Stack flexShrink={1} maxWidth="100%">
      <Button
        testID={action.primaryTestID ?? 'alert-primary-btn'}
        size="small"
        variant="tertiary"
        childrenAsText={false}
        hitSlop={ACTION_HIT_SLOP}
        {...getOnSurfaceButtonStyle('tertiary', {
          disabled: action.isPrimaryDisabled,
          loading: action.isPrimaryLoading,
        })}
        onPress={action.onPrimaryPress}
        loading={action.isPrimaryLoading}
        disabled={action.isPrimaryDisabled}
      >
        <XStack alignItems="center" flexShrink={1}>
          <SizableText size="$bodyMdMedium" flexShrink={1}>
            {action.primary}
          </SizableText>
          {/* The glyph sits 6 inside its box; without that the link's right
              side would look looser than its left. */}
          <Icon
            name="ChevronRightSmallOutline"
            size="$4.5"
            mr={-6}
            color="$iconSubdued"
          />
        </XStack>
      </Button>
    </Stack>
  );
}

function AlertButtonActions({ action }: { action: IAlertActionProps }) {
  return (
    <>
      <Button
        testID={action.primaryTestID ?? 'alert-primary-btn'}
        size="small"
        maxWidth="100%"
        hitSlop={ACTION_HIT_SLOP}
        variant={action.primaryVariant}
        {...getOnSurfaceButtonStyle(action.primaryVariant, {
          disabled: action.isPrimaryDisabled,
          loading: action.isPrimaryLoading,
        })}
        onPress={action.onPrimaryPress}
        loading={action.isPrimaryLoading}
        disabled={action.isPrimaryDisabled}
      >
        {action.primary}
      </Button>
      {action.secondary ? (
        <Button
          testID={action.secondaryTestID ?? 'alert-secondary-btn'}
          size="small"
          maxWidth="100%"
          hitSlop={ACTION_HIT_SLOP}
          variant={action.secondaryVariant ?? 'tertiary'}
          {...getOnSurfaceButtonStyle(action.secondaryVariant ?? 'tertiary', {
            disabled: action.isSecondaryDisabled,
            loading: action.isSecondaryLoading,
          })}
          onPress={action.onSecondaryPress}
          loading={action.isSecondaryLoading}
          disabled={action.isSecondaryDisabled}
        >
          {action.secondary}
        </Button>
      ) : null}
    </>
  );
}

export const Alert: ComponentType<IAlertProps> = AlertFrame.styleable<
  IAlertProps,
  any,
  any
>((props: IAlertProps, ref: any) => {
  const {
    icon,
    title,
    renderTitle,
    description,
    descriptionComponent,
    closable,
    type,
    fullBleed,
    titleNumberOfLines,
    action,
    actionLayout,
    onClose: onCloseProp,
    children,
    ...rest
  } = props;

  const [show, setShow] = useState(true);
  const onClose = useCallback(() => {
    setShow(false);
    onCloseProp?.();
  }, [onCloseProp]);

  const intl = useIntl();
  const resolvedIcon = resolveAlertIcon(type, icon);
  const hasHeading = Boolean(title || renderTitle);
  // The icon lines up with the first line of text. Children on their own are a
  // custom row of unknown height, so the icon centers on them instead.
  const hasText = hasHeading || Boolean(description || descriptionComponent);

  // What can be dismissed can be ignored, so its action is a quiet link. An
  // alert that asks for something (a permission, say) passes a button variant,
  // and that button goes under the text, away from the close button.
  const isLinkAction = Boolean(
    action && closable && !action.primaryVariant && !action.secondary,
  );
  const hasButtons = Boolean(action) && !isLinkAction;
  const isStacked = Boolean(closable) || actionLayout === 'vertical';

  if (!show) return null;

  const body = (
    <>
      {description ? (
        <SizableText size="$bodyMd" color="$textSubdued">
          {description}
        </SizableText>
      ) : null}
      {descriptionComponent || null}

      {children || null}
      {action && hasButtons && isStacked ? (
        <XStack pt="$2" gap="$4" alignItems="center" flexWrap="wrap">
          <AlertButtonActions action={action} />
        </XStack>
      ) : null}
    </>
  );
  const hasBody = Boolean(
    description ||
    descriptionComponent ||
    children ||
    (hasButtons && isStacked),
  );

  const textContent = (
    <>
      {title ? (
        <SizableText
          size="$bodyMdMedium"
          {...(titleNumberOfLines ? { numberOfLines: titleNumberOfLines } : {})}
        >
          {title}
        </SizableText>
      ) : null}
      {renderTitle
        ? renderTitle({
            size: '$bodyMdMedium',
            ...(titleNumberOfLines
              ? { numberOfLines: titleNumberOfLines }
              : {}),
          })
        : null}
      {closable && hasHeading && hasBody ? (
        // The close button only takes room from the heading; the body runs on
        // underneath it.
        <YStack gap="$1" mr={-CLOSE_COLUMN_WIDTH}>
          {body}
        </YStack>
      ) : (
        body
      )}
    </>
  );

  return (
    <AlertFrame
      ref={ref}
      type={type}
      fullBleed={fullBleed}
      {...(rest as IYStackProps)}
    >
      <XStack flex={1} gap="$2" alignItems={hasText ? 'flex-start' : 'center'}>
        {resolvedIcon ? (
          <Stack>
            <AlertIcon>
              <Icon name={resolvedIcon} size="$5" />
            </AlertIcon>
          </Stack>
        ) : null}
        {action && isLinkAction ? (
          // The link stays on the first line when the text fits on one line
          // next to it, and drops under the text otherwise.
          <XStack
            flex={1}
            flexWrap="wrap"
            columnGap="$3"
            rowGap="$2"
            alignItems="flex-start"
          >
            <YStack flexGrow={1} flexShrink={1} flexBasis="auto" gap="$1">
              {textContent}
            </YStack>
            <AlertLinkAction action={action} />
          </XStack>
        ) : (
          <YStack flex={1} gap="$1">
            {textContent}
          </YStack>
        )}
      </XStack>
      {action && hasButtons && !isStacked ? (
        <XStack gap="$4" alignItems="center">
          <AlertButtonActions action={action} />
        </XStack>
      ) : null}
      {closable ? (
        <Stack alignSelf="flex-start">
          {/* Internal alert close affordance. */}
          {/* oxlint-disable-next-line onekey/require-testid */}
          <IconButton
            aria-label={intl.formatMessage({
              id: ETranslations.explore_dismiss,
            })}
            icon="CrossedSmallOutline"
            size="small"
            variant="tertiary"
            hotKey
            // Right: as far from the side of the bar as from its top. Left:
            // room for its own touch area next to the link.
            mr={-7}
            ml={4}
            hitSlop={CLOSE_HIT_SLOP}
            {...getOnSurfaceButtonStyle('tertiary')}
            onPress={onClose}
          />
        </Stack>
      ) : null}
    </AlertFrame>
  );
});
