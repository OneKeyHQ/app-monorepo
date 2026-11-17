import { useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

import { useController } from 'react-hook-form';
import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Icon,
  Input,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IIconProps, IInputRef, IKeyOfIcons } from '@onekeyhq/components';
import { ANIMATE_ONLY_TRANSFORM } from '@onekeyhq/components/src/utils/animationConstants';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useIsConfirmWide } from '../ConfirmSheet/ConfirmModalSize';

import type {
  Control,
  FieldValues,
  Path,
  UseControllerProps,
} from 'react-hook-form';

// With a keyboard, a focused button acts as a real one does: Enter when it goes down, Space when it comes up. A key held
// down never repeats the press, so holding Enter can't wait out a fill and confirm.
export function getSignGuardKeyProps(onPress: (() => void) | undefined) {
  return {
    tabIndex: 0,
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return;
      }
      event.preventDefault();
      if (event.key === 'Enter' && !event.repeat) {
        onPress?.();
      }
    },
    onKeyUp: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== ' ') {
        return;
      }
      event.preventDefault();
      onPress?.();
    },
  };
}

// On the web, keeps what can't be used right now out of Tab and the screen reader: a page covered by the one pushed over
// it, or what is only a picture of a control (the switch drawn in a line that is the switch). Native has no tab order.
export function setInertOnWeb(element: unknown, isInert: boolean) {
  if (platformEnv.isNative || !element) {
    return;
  }
  if (isInert) {
    (element as HTMLElement).setAttribute('inert', '');
  } else {
    (element as HTMLElement).removeAttribute('inert');
  }
}

export function markInertOnWeb(element: unknown) {
  setInertOnWeb(element, true);
}

// Keyboard focus on a row: a 2 px ring just inside it, as the app's list items.
const ROW_FOCUS_RING = {
  outlineWidth: 2,
  outlineOffset: -2,
  outlineStyle: 'solid',
  outlineColor: '$focusRing',
} as const;

// With a keyboard, a trigger is reached with Tab, and Enter or Space clicks it, so one whose press its owner wires (a
// popover's, a menu's) opens the same way.
export const SIGNATURE_CONFIRM_TRIGGER_KEYS = platformEnv.isNative
  ? undefined
  : {
      tabIndex: 0 as const,
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key !== 'Enter' && event.key !== ' ') {
          return;
        }
        event.preventDefault();
        if (event.key === 'Enter' && !event.repeat) {
          event.currentTarget.click();
        }
      },
      onKeyUp: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key !== ' ') {
          return;
        }
        event.preventDefault();
        event.currentTarget.click();
      },
    };

// A small trigger (an ⓘ) pressed in place: dims when pressed, a step lighter under a mouse pointer, ringed with keyboard
// focus.
export const SIGNATURE_CONFIRM_TRIGGER_PROPS = {
  role: 'button' as const,
  cursor: 'pointer',
  borderRadius: '$1',
  pressStyle: { opacity: 0.6 },
  hoverStyle: { opacity: 0.8 },
  focusVisibleStyle: {
    outlineWidth: 2,
    outlineOffset: 2,
    outlineStyle: 'solid',
    outlineColor: '$focusRing',
  } as const,
  ...SIGNATURE_CONFIRM_TRIGGER_KEYS,
};

// What makes a line of the page open something: pressed it dims; with a mouse it lights up under the pointer; with a
// keyboard Tab reaches it, Enter or Space opens it, and it is ringed while focused.
export function getSignatureConfirmPressProps(onPress: () => void) {
  return {
    role: 'button' as const,
    cursor: 'pointer',
    pressStyle: { opacity: 0.6 },
    hoverStyle: { bg: '$bgHover' },
    focusVisibleStyle: ROW_FOCUS_RING,
    ...(platformEnv.isNative ? undefined : getSignGuardKeyProps(onPress)),
    onPress,
  };
}

// In a window already open, the labels are a column and every value starts on one line, 16 after it.
export const SIGNATURE_CONFIRM_LABEL_COLUMN = 132;

// A line of the confirm page: what it is on the left, its value on the right. A row that opens something ends in ›, or
// in ⇕ when it opens choices (the network fee). In a window already open, the value follows the label's column, and the
// › moves to the row's end; the ⇕ stays by its value.
export function SignatureConfirmRow({
  label,
  alignTop,
  onPress,
  trailingIcon = 'ChevronRightSmallOutline',
  children,
}: {
  label: ReactNode;
  alignTop?: boolean;
  onPress?: () => void;
  trailingIcon?: IKeyOfIcons;
  children: ReactNode;
}) {
  const isWide = useIsConfirmWide();
  const isMarkAtEnd = isWide && trailingIcon === 'ChevronRightSmallOutline';
  const value = (
    <YStack
      flexShrink={1}
      alignItems={isWide ? 'flex-start' : 'flex-end'}
      gap="$1"
      {...(isMarkAtEnd ? { flex: 1, minWidth: 0 } : null)}
    >
      {children}
    </YStack>
  );
  const labelNode =
    typeof label === 'string' ? (
      <SizableText size="$bodyMd" color="$textSubdued" flexShrink={0}>
        {label}
      </SizableText>
    ) : (
      label
    );
  return (
    <XStack
      py="$3"
      gap="$4"
      justifyContent={isWide ? 'flex-start' : 'space-between'}
      alignItems={alignTop ? 'flex-start' : 'center'}
      {...(onPress
        ? {
            ...getSignatureConfirmPressProps(onPress),
            // Its hover reaches a little past the words.
            mx: '$-2',
            px: '$2',
            borderRadius: '$2',
            borderCurve: 'continuous' as const,
            // One element for a screen reader, its label and value read together; a label with controls of its own
            // keeps them reachable.
            ...(platformEnv.isNative && typeof label === 'string'
              ? { tabIndex: 0 as const }
              : undefined),
          }
        : null)}
    >
      {isWide ? (
        <YStack width={SIGNATURE_CONFIRM_LABEL_COLUMN} flexShrink={0}>
          {labelNode}
        </YStack>
      ) : (
        labelNode
      )}
      {onPress ? (
        // The mark sits by the value's first line; what is under it (a reason, a badge) runs on below.
        <XStack
          flexShrink={1}
          alignItems="flex-start"
          gap="$1"
          {...(isMarkAtEnd ? { flex: 1 } : null)}
        >
          {value}
          <Icon name={trailingIcon} size="$5" color="$iconSubdued" mr="$-1" />
        </XStack>
      ) : (
        value
      )}
    </XStack>
  );
}

// Show more: the word between two lines that folds the rows under it away, on the confirm page and in history (S8.1). Its
// chevron turns over as they fold out or away, and back the way it came (C1.5).
export function SignatureConfirmMoreToggle({
  isOpen,
  onPress,
  isFlush,
  lineScale = 1,
}: {
  isOpen: boolean;
  onPress?: () => void;
  // Only its line's height in the page: its 44 tap area reaches over what lies above and below.
  isFlush?: boolean;
  // How much its hairlines stretch to show wherever they fall (in the confirm sheet).
  lineScale?: number;
}) {
  const intl = useIntl();
  return (
    <XStack
      aria-expanded={isOpen}
      alignItems="center"
      gap="$3"
      py="$3"
      my={isFlush ? '$-3' : '$0'}
      {...(onPress
        ? {
            ...getSignatureConfirmPressProps(onPress),
            hoverStyle: { opacity: 0.8 },
            borderRadius: '$2',
          }
        : null)}
    >
      <YStack
        flex={1}
        height={StyleSheet.hairlineWidth}
        scaleY={lineScale}
        bg="$borderSubdued"
      />
      <XStack alignItems="center" gap="$0.5">
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({
            id: isOpen
              ? ETranslations.global_show_less
              : ETranslations.global_show_more,
          })}
        </SizableText>
        <YStack
          transition="popoverQuick"
          animateOnly={ANIMATE_ONLY_TRANSFORM}
          rotate={isOpen ? '180deg' : '0deg'}
        >
          <Icon name="ChevronDownSmallOutline" size="$5" color="$iconSubdued" />
        </YStack>
      </XStack>
      <YStack
        flex={1}
        height={StyleSheet.hairlineWidth}
        scaleY={lineScale}
        bg="$borderSubdued"
      />
    </XStack>
  );
}

// While the request is read, a row is two bars as tall as its words (S1.1).
export function SignatureConfirmSkeletonRow({
  labelWidth,
  valueWidth,
}: {
  labelWidth: number;
  valueWidth: number;
}) {
  const isWide = useIsConfirmWide();
  const labelBar = <Skeleton width={labelWidth} height="$3" radius={8} />;
  return (
    <XStack
      py="$4"
      gap="$4"
      justifyContent={isWide ? 'flex-start' : 'space-between'}
      alignItems="center"
    >
      {isWide ? (
        <YStack width={SIGNATURE_CONFIRM_LABEL_COLUMN}>{labelBar}</YStack>
      ) : (
        labelBar
      )}
      <Skeleton width={valueWidth} height="$3" radius={8} />
    </XStack>
  );
}

// What stands in the way of a row, in a card under it: a balance short of the fee, a fee that couldn't be estimated.
// The whole card opens what fixes it (›), or it carries its own action.
export function SignatureConfirmRowNote({
  icon,
  iconColor = '$iconCritical',
  title,
  description,
  action,
  onPress,
}: {
  icon: IKeyOfIcons;
  iconColor?: IIconProps['color'];
  title: string;
  description?: string;
  action?: ReactNode;
  onPress?: () => void;
}) {
  return (
    <XStack
      gap="$2"
      px="$4"
      py="$3.5"
      borderRadius="$3"
      borderCurve="continuous"
      borderWidth="$px"
      borderColor="$borderSubdued"
      bg="$bgSubdued"
      alignItems={description ? 'flex-start' : 'center'}
      {...(onPress ? getSignatureConfirmPressProps(onPress) : null)}
    >
      <Icon name={icon} size="$5" color={iconColor} />
      <YStack flex={1} minWidth={0} gap="$1">
        <SizableText size="$bodyMdMedium">{title}</SizableText>
        {description ? (
          <SizableText size="$bodyMd" color="$textSubdued">
            {description}
          </SizableText>
        ) : null}
      </YStack>
      {action}
      {onPress && !action ? (
        <Icon
          name="ChevronRightSmallOutline"
          size="$5"
          color="$iconSubdued"
          alignSelf="center"
        />
      ) : null}
    </XStack>
  );
}

// One of the choices pushed in place of the request (the network fee's speeds, an approval's amount): a card, the picked
// one ringed. The ring alone says which is picked (the cards already read as one choice among them), and the words keep
// one weight. Custom is one of the choices too, checked while in use even though it opens its fields; its › sits by its
// name, so every card's value keeps one right edge.
export function SignatureConfirmChoice({
  label,
  isSelected,
  isCustom,
  value,
  onPress,
}: {
  label: string;
  isSelected: boolean;
  isCustom?: boolean;
  value?: ReactNode;
  onPress: () => void;
}) {
  return (
    <XStack
      {...getSignatureConfirmPressProps(onPress)}
      onPress={onPress}
      // A pressed card darkens like a list cell rather than fading, so its words and ring stay readable.
      pressStyle={{ bg: '$bgActive' }}
      role="radio"
      aria-checked={isSelected}
      tabIndex={0}
      userSelect="none"
      alignItems="center"
      gap="$3"
      minHeight={64}
      px="$4"
      py="$3"
      borderRadius="$4"
      borderCurve="continuous"
      bg="$bgSubdued"
      // The ring is always there, clear until picked, so picking never moves what is inside.
      borderWidth="$0.5"
      borderColor={isSelected ? '$borderActive' : '$transparent'}
    >
      <XStack flex={1} minWidth={0} alignItems="center" gap="$0.5">
        <SizableText flexShrink={1} numberOfLines={1} size="$bodyLg">
          {label}
        </SizableText>
        {isCustom ? (
          <Icon
            name="ChevronRightSmallOutline"
            size="$5"
            color="$iconSubdued"
          />
        ) : null}
      </XStack>
      {value}
    </XStack>
  );
}

const FIELD_TABULAR_NUMS: ['tabular-nums'] = ['tabular-nums'];

// The library's medium field.
const FIELD_HEIGHT = 36;

// A field of the confirm page (the custom fee's, the nonce): what it is at the left, its value at the right in the
// library's own field, so it reads, takes focus and shows an error as every field in the app does. What stands in its
// way, or warns about what it holds, belongs to the field and not to the row: it sits right under the field, in the
// field's own column, and the field's edge takes its color.
export function SignatureConfirmFieldRow<T extends FieldValues>({
  control,
  name,
  rules,
  label,
  labelAddon,
  description,
  unit,
  isInteger,
  fieldWidth,
  placeholder,
  alert,
  testID,
  autoFocus,
  onFocus,
  onSubmit,
}: {
  control: Control<T>;
  name: Path<T>;
  rules: UseControllerProps<T>['rules'];
  label: string;
  // Beside the label: a way to learn what the field is.
  labelAddon?: ReactNode;
  description?: string;
  unit?: string;
  isInteger?: boolean;
  fieldWidth?: number;
  placeholder?: string;
  alert?: string;
  testID?: string;
  autoFocus?: boolean;
  onFocus?: () => void;
  // Enter in the field, on the web.
  onSubmit?: () => void;
}) {
  const { field, fieldState } = useController({ control, name, rules });
  const isWide = useIsConfirmWide();
  const inputRef = useRef<IInputRef | null>(null);
  const errorMessage = fieldState.error?.message;
  // Red only with words saying what the field takes; a field left empty just keeps Save off.
  const hasError = Boolean(errorMessage);
  // Room at 16 pt for a value to nine places with its unit; a long unit (micro-lamports) takes more.
  let width = (unit?.length ?? 0) > 6 ? 240 : 200;
  if (fieldWidth) {
    width = fieldWidth;
  }
  // An error's red is the library's own; a warning's amber is this row's.
  const edgeColor = !hasError && alert ? '$borderCaution' : undefined;
  return (
    // A tap anywhere on the row reaches its field, the unit inside it and the words under it included. Not an element of
    // its own for a screen reader: the field already says what it is.
    <XStack
      py="$3"
      alignItems="flex-start"
      justifyContent={isWide ? 'flex-start' : 'space-between'}
      gap="$4"
      onPress={() => inputRef.current?.focus()}
      accessible={false}
    >
      {/* The label stays level with the field however far the words under the field run. */}
      <YStack
        flexShrink={1}
        minHeight={FIELD_HEIGHT}
        justifyContent="center"
        gap="$0.5"
        {...(isWide
          ? { width: SIGNATURE_CONFIRM_LABEL_COLUMN, flexShrink: 0 }
          : null)}
      >
        <XStack alignItems="center" gap="$1">
          <SizableText size="$bodyMd" color="$textSubdued">
            {label}
          </SizableText>
          {labelAddon}
        </XStack>
        {description ? (
          <SizableText
            size="$bodySm"
            color="$textSubdued"
            fontVariant={FIELD_TABULAR_NUMS}
          >
            {description}
          </SizableText>
        ) : null}
      </YStack>
      {/* On the wide page the words under the field may run on to its right, where nothing else is. */}
      <YStack gap="$1.5" {...(isWide ? { flex: 1, minWidth: 0 } : { width })}>
        <Input
          ref={(element: IInputRef | null) => {
            inputRef.current = element;
            field.ref(element);
          }}
          // The library's medium field everywhere: 36 pt, its text at 16 (smaller, a phone's browser zooms in on it). The
          // whole row is what a finger has to hit.
          size="medium"
          error={hasError}
          aria-invalid={hasError}
          // Its digits keep one width as they are typed, so the value doesn't shuffle against its unit.
          fontVariant={FIELD_TABULAR_NUMS}
          testID={testID}
          aria-label={label}
          value={String(field.value ?? '')}
          placeholder={placeholder}
          onChangeText={field.onChange}
          onFocus={() => onFocus?.()}
          onBlur={field.onBlur}
          // Enter saves on the web, as in any form; a phone's keypad key only puts the keyboard away.
          onSubmitEditing={platformEnv.isNative ? undefined : onSubmit}
          autoFocus={autoFocus}
          keyboardType={isInteger ? 'number-pad' : 'decimal-pad'}
          // A number of the fee's own: nothing to fill in or correct.
          autoComplete="off"
          autoCorrect={false}
          spellCheck={false}
          textAlign="right"
          // The value sits by its unit rather than a field's padding away from it.
          {...(unit ? { pr: '$1' } : null)}
          containerProps={{
            width,
            // The library's field has no look for a warning of its own.
            ...(edgeColor ? { borderColor: edgeColor } : null),
          }}
          addOns={unit ? [{ label: unit }] : undefined}
        />
        {errorMessage || alert ? (
          // Behind a mark, so it isn't told by color alone.
          <XStack gap="$1" alignItems="flex-start">
            <Icon
              name="ErrorOutline"
              size="$4"
              color={errorMessage ? '$iconCritical' : '$iconCaution'}
              mt="$0.5"
            />
            <SizableText
              flexShrink={1}
              size="$bodySm"
              color={errorMessage ? '$textCritical' : '$textCaution'}
            >
              {errorMessage || alert}
            </SizableText>
          </XStack>
        ) : null}
      </YStack>
    </XStack>
  );
}
