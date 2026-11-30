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
    closable?: boolean;
    onClose?: () => void;
    icon?: IKeyOfIcons;
    action?: IAlertActionProps;
    actionLayout?: 'horizontal' | 'vertical';
  } & IStackProps
>;

const AlertFrame = styled(XStack, {
  name: 'Alert',
  context: AlertContext,
  paddingHorizontal: '$4',
  paddingVertical: '$3.5',
  alignItems: 'center',
  gap: '$2',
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
    actionLayout: {
      horizontal: {},
      vertical: {
        flexDirection: 'column',
        alignItems: 'stretch',
      },
    },
  } as const,
});

const AlertIcon = (props: { children: any }) => {
  const styleContext = useContext(AlertContext as any);
  const { type } = styleContext as IAlertContext;
  const colorMapping: Record<IAlertType, ColorTokens> = {
    default: '$iconSubdued',
    info: '$iconInfo',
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

// Buttons inside an alert sit one step darker than the standard ones, so they
// stand out more from the alert's own $bgStrong surface. A disabled button
// keeps the Button's own disabled colors.
function getOnSurfaceButtonStyle(
  variant: IButtonProps['variant'],
  disabled?: boolean,
) {
  if (disabled) {
    return {};
  }
  if (!variant || variant === 'secondary') {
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
  const resolvedIcon = icon ?? (type ? DEFAULT_ICONS[type] : undefined);

  if (!show) return null;

  return (
    <AlertFrame
      ref={ref}
      type={type}
      fullBleed={fullBleed}
      actionLayout={actionLayout}
      {...(rest as IYStackProps)}
    >
      {resolvedIcon ? (
        <Stack>
          <AlertIcon>
            <Icon name={resolvedIcon} size="$5" />
          </AlertIcon>
        </Stack>
      ) : null}
      <YStack flex={actionLayout === 'vertical' ? undefined : 1} gap="$1">
        {title ? (
          <SizableText
            size="$bodyMdMedium"
            {...(titleNumberOfLines
              ? { numberOfLines: titleNumberOfLines }
              : {})}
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
        {description ? (
          <SizableText size="$bodyMd" color="$textSubdued">
            {description}
          </SizableText>
        ) : null}
        {descriptionComponent || null}

        {children || null}
      </YStack>
      {action ? (
        <XStack gap="$4" alignItems="center">
          <Button
            testID={action.primaryTestID ?? 'alert-primary-btn'}
            size="small"
            variant={action.primaryVariant}
            {...getOnSurfaceButtonStyle(
              action.primaryVariant,
              action.isPrimaryDisabled && !action.isPrimaryLoading,
            )}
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
              variant={action.secondaryVariant ?? 'tertiary'}
              {...getOnSurfaceButtonStyle(
                action.secondaryVariant ?? 'tertiary',
                action.isSecondaryDisabled && !action.isSecondaryLoading,
              )}
              onPress={action.onSecondaryPress}
              loading={action.isSecondaryLoading}
              disabled={action.isSecondaryDisabled}
            >
              {action.secondary}
            </Button>
          ) : null}
        </XStack>
      ) : null}
      {closable ? (
        // Internal alert close affordance.
        // oxlint-disable-next-line onekey/require-testid
        <IconButton
          title={intl.formatMessage({ id: ETranslations.explore_dismiss })}
          icon="CrossedSmallSolid"
          size="small"
          variant="tertiary"
          {...getOnSurfaceButtonStyle('tertiary')}
          onPress={onClose}
        />
      ) : null}
    </AlertFrame>
  );
});
