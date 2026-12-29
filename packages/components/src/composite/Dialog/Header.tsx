import type { ComponentProps } from 'react';
import { createContext, memo, useContext, useEffect, useMemo } from 'react';

import { IconButton } from '../../actions/IconButton';
import { GlassButtonCapsule } from '../../content/GlassButtonCapsule';
import { isLiquidGlassAvailable } from '../../content/GlassView';
import { RichSizeableText } from '../../content/RichSizeableText';
import { useSettingConfig } from '../../hocs/Provider/hooks/useProviderValue';
import { Heading, Icon, SizableText, Stack } from '../../primitives';

import type { IDialogHeaderContextType, IDialogHeaderProps } from './type';
import type { IRichSizeableTextProps } from '../../content/RichSizeableText';
import type { IHyperlinkTextProps } from '../../hocs/Provider/types';
import type { ColorTokens, ISizableTextProps } from '../../primitives';

const closeButtonIconProps = { color: '$iconSubdued' } as const;

// The close button in its liquid-glass capsule (iOS 26+): the small icon
// button, the capsule's 4pt inset and its rim. Taller than a one-line title.
const GLASS_CLOSE_BUTTON_HEIGHT = 38;

export const DialogHeaderContext = createContext<IDialogHeaderContextType>(
  {} as IDialogHeaderContextType,
);

export function DialogIcon({
  icon,
  tone,
  renderIcon,
  ...stackProps
}: {
  icon: IDialogHeaderProps['icon'];
  tone?: IDialogHeaderProps['tone'];
  renderIcon?: IDialogHeaderProps['renderIcon'];
} & ComponentProps<typeof Stack>) {
  const colors: {
    iconWrapperBg: ColorTokens;
    iconColor: ColorTokens;
  } = useMemo(() => {
    switch (tone) {
      case 'destructive': {
        return {
          iconWrapperBg: '$bgCritical',
          iconColor: '$iconCritical',
        };
      }
      case 'warning': {
        return {
          iconWrapperBg: '$bgCaution',
          iconColor: '$iconCaution',
        };
      }
      case 'success': {
        return {
          iconWrapperBg: '$bgSuccess',
          iconColor: '$iconSuccess',
        };
      }
      case 'info': {
        return {
          iconWrapperBg: '$bgInfoSubdued',
          iconColor: '$iconInfo',
        };
      }
      default: {
        return {
          iconWrapperBg: '$bgStrong',
          iconColor: '$icon',
        };
      }
    }
  }, [tone]);
  if (renderIcon) {
    return (
      <Stack alignSelf="flex-start" mb="$5" {...stackProps}>
        {renderIcon}
      </Stack>
    );
  }
  return icon ? (
    <Stack
      alignSelf="flex-start"
      p="$3"
      mb="$5"
      borderRadius="$full"
      bg={colors.iconWrapperBg}
      {...stackProps}
    >
      <Icon name={icon} size="$8" color={colors.iconColor} />
    </Stack>
  ) : null;
}

export function DialogTitle({ children, ...props }: ISizableTextProps) {
  return (
    <Heading size="$headingXl" py="$px" {...props}>
      {children}
    </Heading>
  );
}

export function DialogDescription(props: ISizableTextProps) {
  return <SizableText size="$bodyLg" mt="$1.5" {...props} />;
}

/**
 * @deprecated Use DialogHyperlinkTextDescription instead
 */
export function DialogRichDescription(props: IRichSizeableTextProps) {
  return <RichSizeableText size="$bodyLg" mt="$1.5" {...props} />;
}

export function DialogHyperlinkTextDescription(props: IHyperlinkTextProps) {
  const { HyperlinkText } = useSettingConfig();
  return HyperlinkText ? (
    <HyperlinkText size="$bodyLg" mt="$1.5" {...props} />
  ) : null;
}

export function DialogHeaderCloseButton({
  onClose,
  trackID,
  testID,
}: {
  onClose: () => void;
  trackID?: string;
  testID?: string;
}) {
  const { headerProps } = useContext(DialogHeaderContext);
  const showExitButton = headerProps.showExitButton ?? true;
  if (!showExitButton) {
    return null;
  }
  return (
    <Stack position="absolute" zIndex={1} right="$5" top="$5">
      <GlassButtonCapsule circular>
        {/* Internal dialog control; QA can also target the dialog body. */}
        <IconButton
          testID={testID ?? 'dialog-header-close'}
          trackID={trackID}
          icon="CrossedSmallOutline"
          iconProps={closeButtonIconProps}
          size="small"
          hotKey
          onPress={onClose}
        />
      </GlassButtonCapsule>
    </Stack>
  );
}

// The description runs under the close button (mr -44), so a title row
// shorter than the button lets the button sit on the description's first
// line. With the taller glass button the title row takes the button's
// height, centered on it.
function DialogHeaderTitle({
  title,
  matchCloseButton,
}: {
  title: string;
  matchCloseButton: boolean;
}) {
  if (!matchCloseButton || !isLiquidGlassAvailable()) {
    return <DialogTitle>{title}</DialogTitle>;
  }
  return (
    <Stack minHeight={GLASS_CLOSE_BUTTON_HEIGHT} justifyContent="center">
      <DialogTitle>{title}</DialogTitle>
    </Stack>
  );
}

function BasicDialogHeader({
  onClose,
  trackID,
  hideCloseButton = false,
}: {
  onClose: () => void;
  trackID?: string;
  hideCloseButton?: boolean;
}) {
  const { headerProps } = useContext(DialogHeaderContext);
  const {
    icon,
    title,
    description,
    showExitButton = true,
    tone,
    children,
    renderIcon,
  } = headerProps;
  return (
    <Stack p="$5" pr="$16">
      {children || (
        <>
          {/* leading icon */}
          <DialogIcon icon={icon} tone={tone} renderIcon={renderIcon} />
          {/* title and description */}
          {title || description ? (
            <>
              {title ? (
                <DialogHeaderTitle
                  title={title}
                  // With an icon on top, the button sits beside the icon.
                  matchCloseButton={showExitButton && !icon && !renderIcon}
                />
              ) : null}
              {description ? (
                <DialogDescription mr={-44}>{description}</DialogDescription>
              ) : null}
            </>
          ) : null}
        </>
      )}

      {showExitButton && !hideCloseButton ? (
        <DialogHeaderCloseButton onClose={onClose} trackID={trackID} />
      ) : null}
    </Stack>
  );
}

export const DialogHeader = memo(BasicDialogHeader);

function BasicSetDialogHeader(props: IDialogHeaderProps) {
  const { setHeaderProps } = useContext(DialogHeaderContext);
  useEffect(() => {
    setHeaderProps(props);
  }, [props, setHeaderProps]);
  return null;
}

export const SetDialogHeader = memo(BasicSetDialogHeader);
