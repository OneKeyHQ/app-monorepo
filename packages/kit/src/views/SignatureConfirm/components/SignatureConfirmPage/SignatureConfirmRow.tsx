import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { KeyboardEvent, ReactNode, Ref } from 'react';

import { useController } from 'react-hook-form';
import { useIntl } from 'react-intl';

import {
  DashText,
  Icon,
  Input,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type {
  IInputRef,
  IKeyOfIcons,
  ISizableTextProps,
} from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import { ANIMATE_ONLY_TRANSFORM } from '@onekeyhq/components/src/utils/animationConstants';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  CONFIRM_HAIRLINE,
  CONFIRM_WIDE_LINE,
  useConfirmValueSize,
  useIsConfirmWide,
} from '../ConfirmSheet/ConfirmModalSize';

import { readLaidOutWidth } from './laidOutWidth';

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
export const ROW_FOCUS_RING = {
  outlineWidth: 2,
  outlineOffset: -2,
  outlineStyle: 'solid',
  outlineColor: '$focusRing',
} as const;

// With a keyboard, a trigger is reached with Tab, and Enter or Space clicks it, so one whose press its owner wires (a
// popover's, a menu's) opens the same way.
const SIGNATURE_CONFIRM_TRIGGER_KEYS = platformEnv.isNative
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
// focus. The pointer stays the arrow, as across the app: only what opens the browser takes the hand.
export const SIGNATURE_CONFIRM_TRIGGER_PROPS = {
  role: 'button' as const,
  cursor: 'default',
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

// What makes a line of the page open something: pressed it dims; with a mouse it lights up under the pointer, which stays
// the arrow unless the line opens the browser; with a keyboard Tab reaches it, Enter or Space opens it, and it is ringed
// while focused.
export function getSignatureConfirmPressProps(onPress: () => void) {
  return {
    role: 'button' as const,
    cursor: 'default',
    pressStyle: { opacity: 0.6 },
    hoverStyle: { bg: '$bgHover' },
    focusVisibleStyle: ROW_FOCUS_RING,
    ...(platformEnv.isNative ? undefined : getSignGuardKeyProps(onPress)),
    onPress,
  };
}

// In the desktop modal, the page's labels share one column, as wide as the longest of them and 32 past it in steps of 8,
// so every value starts on one line.
const LABEL_COLUMN_GAP = 32;
const LABEL_COLUMN_STEP = 8;
// The widest column that leaves an address (42 characters and ↗) on one line, past the row's own gap. A label that fits
// in it keeps to it.
const LABEL_COLUMN_BESIDE_ADDRESS = 208;

function getLabelColumnWidth(label: number) {
  const width =
    Math.ceil((label + LABEL_COLUMN_GAP) / LABEL_COLUMN_STEP) *
    LABEL_COLUMN_STEP;
  return label <= LABEL_COLUMN_BESIDE_ADDRESS
    ? Math.min(width, LABEL_COLUMN_BESIDE_ADDRESS)
    : width;
}

type ILabelColumn = {
  // Unknown until a label is laid out.
  width: number | undefined;
  report: (key: object, width: number) => void;
  remove: (key: object) => void;
};

const LabelColumnContext = createContext<ILabelColumn | undefined>(undefined);

export function SignatureConfirmLabelColumn({
  isEnabled,
  children,
}: {
  isEnabled: boolean;
  children: ReactNode;
}) {
  const widthsRef = useRef(new Map<object, number>());
  const [width, setWidth] = useState<number>();
  const update = useCallback(() => {
    const widest = Math.max(0, ...widthsRef.current.values());
    setWidth(widest ? getLabelColumnWidth(widest) : undefined);
  }, []);
  const report = useCallback(
    (key: object, labelWidth: number) => {
      if (widthsRef.current.get(key) === labelWidth) {
        return;
      }
      widthsRef.current.set(key, labelWidth);
      update();
    },
    [update],
  );
  const remove = useCallback(
    (key: object) => {
      if (widthsRef.current.delete(key)) {
        update();
      }
    },
    [update],
  );
  const value = useMemo(
    () => (isEnabled ? { width, report, remove } : undefined),
    [isEnabled, remove, report, width],
  );
  return (
    <LabelColumnContext.Provider value={value}>
      {children}
    </LabelColumnContext.Provider>
  );
}

const VALUE_AT_END = { items: 'flex-end', text: 'right' } as const;
const VALUE_AT_START = { items: 'flex-start', text: 'left' } as const;

// Where a row's value lines up: at the row's right end, or at the labels' column in the desktop modal.
export function useSignatureConfirmValueAlign() {
  return useContext(LabelColumnContext) ? VALUE_AT_START : VALUE_AT_END;
}

// A label in the labels' column: it gives its own width, and takes the column's.
function ColumnLabel({
  column,
  children,
}: {
  column: ILabelColumn;
  children: ReactNode;
}) {
  const ref = useRef<TamaguiElement | null>(null);
  const keyRef = useRef({});
  const { report, remove } = column;
  // The label's own width, as laid out: the modal opens from 95% of its size, and a width read through that would move
  // the column as it grows. The column is the desktop modal's alone.
  const reportWidth = useCallback(() => {
    const element = ref.current as HTMLElement | null;
    if (!platformEnv.isNative && element) {
      report(keyRef.current, readLaidOutWidth(element));
    }
  }, [report]);
  // Read before the first frame, so no value shows where it then leaves.
  useLayoutEffect(() => {
    const key = keyRef.current;
    reportWidth();
    return () => remove(key);
  }, [remove, reportWidth]);
  // A later change (the font arriving) comes as a layout.
  const handleLayout = useCallback(() => reportWidth(), [reportWidth]);
  return (
    <YStack minWidth={column.width} flexShrink={0} alignItems="flex-start">
      <YStack ref={ref} onLayout={handleLayout}>
        {children}
      </YStack>
    </YStack>
  );
}

// What a desktop row opens with lights up 4 past its words, as an address does, while the words stay where they were.
const LIT_BOX = {
  m: -4,
  p: 4,
  borderRadius: '$1.5',
  borderCurve: 'continuous',
} as const;

// On a phone as narrow as 375, what is left beside such a label takes an address's longest line, 22 characters and ↗.
const BESIDE_WHOLE_VALUE: ISizableTextProps = {
  maxWidth: '34%',
  style: { overflowWrap: 'anywhere' },
};

// A line of the confirm page: what it is on the left, its value on the right, or in the desktop modal at the labels'
// column. A row that opens something ends in ›, or in ⇕ when it opens choices (the network fee). A row is 44 tall, in
// the desktop modal as on the phone.
export function SignatureConfirmRow({
  label,
  alignTop,
  onPress,
  trailingIcon = 'ChevronRightSmallOutline',
  valueRef,
  isValueWhole,
  children,
}: {
  label: ReactNode;
  alignTop?: boolean;
  onPress?: () => void;
  trailingIcon?: IKeyOfIcons;
  // A row that opens something: its value and mark, for what it opens to anchor under.
  valueRef?: Ref<TamaguiElement>;
  // A value whose lines stay whole (an address): a long label breaks beside it.
  isValueWhole?: boolean;
  children: ReactNode;
}) {
  const isWide = useIsConfirmWide();
  const column = useContext(LabelColumnContext);
  const hasValue = children !== null && children !== undefined;
  // At the column, the value runs on to the row's end, and a row's mark follows its value.
  const valueArea = column
    ? ({ flex: 1, minWidth: 0 } as const)
    : ({ flexShrink: 1 } as const);
  // An address has the room from its label to the row's end, whatever its own width, for the names under it: in an area
  // only as wide as they are, a phone breaks the last one off on a rounding (OK-69830).
  const wholeValueArea =
    isValueWhole && !column ? ({ flexGrow: 1 } as const) : undefined;
  // A row that opens something and has no value of its own (Data) ends in its mark, as on the phone, rather than leaving
  // it where a value would start.
  const pressedValueArea = hasValue
    ? ({ flexShrink: 1 } as const)
    : ({ flex: 1 } as const);
  const value = (
    <YStack
      {...(onPress ? pressedValueArea : { ...valueArea, ...wholeValueArea })}
      alignItems={column ? 'flex-start' : 'flex-end'}
      gap="$1"
    >
      {children}
    </YStack>
  );
  const labelNode =
    typeof label === 'string' ? (
      <SizableText
        size="$bodyMd"
        color="$textSubdued"
        flexShrink={0}
        {...(isValueWhole && !column ? BESIDE_WHOLE_VALUE : undefined)}
      >
        {label}
      </SizableText>
    ) : (
      label
    );
  // In the desktop modal only what opens is lit, as an address on the page is: the value and its mark. A row with no value
  // of its own (Data) is its word and mark together, lit the same way. On a phone the whole line is pressed.
  if (onPress && isWide && !hasValue) {
    return (
      <XStack py="$3" alignItems="center">
        <XStack
          {...getSignatureConfirmPressProps(onPress)}
          {...LIT_BOX}
          alignItems="center"
          gap="$0.5"
        >
          {labelNode}
          <Icon name={trailingIcon} size="$5" color="$iconSubdued" mr="$-1" />
        </XStack>
      </XStack>
    );
  }
  const isLinePressed = Boolean(onPress) && !isWide;
  return (
    <XStack
      py="$3"
      gap="$4"
      justifyContent={column ? 'flex-start' : 'space-between'}
      alignItems={alignTop ? 'flex-start' : 'center'}
      {...(isLinePressed && onPress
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
      {column ? (
        <ColumnLabel column={column}>{labelNode}</ColumnLabel>
      ) : (
        labelNode
      )}
      {onPress ? (
        // The mark sits by the value's first line; what is under it (a reason, a badge) runs on below. Lit, the value
        // reaches 4 past its words, as an address's does, and stays where it was.
        <XStack
          ref={valueRef}
          {...(isLinePressed
            ? valueArea
            : {
                ...getSignatureConfirmPressProps(onPress),
                ...LIT_BOX,
                flexShrink: 1,
                minWidth: 0,
              })}
          alignItems="flex-start"
          gap="$1"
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

// A row's value in words or numbers, a step stronger than its label in the desktop modal.
export function SignatureConfirmValueText(props: ISizableTextProps) {
  const size = useConfirmValueSize();
  return <SizableText size={size} {...props} />;
}

// Show more: the word that folds the rows under it away, on the confirm page and in history (S8.1). It heads those rows,
// so it starts where their labels do, its line after it where a wide page has the line alone. Its chevron turns over as
// they fold out or away, and back the way it came (C1.5).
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
  const isWide = useIsConfirmWide();
  const lineProps = isWide
    ? CONFIRM_WIDE_LINE
    : { ...CONFIRM_HAIRLINE, scaleY: lineScale };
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
      <YStack flex={1} {...lineProps} />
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
  const column = useContext(LabelColumnContext);
  const label = <Skeleton width={labelWidth} height="$3" radius={8} />;
  return (
    <XStack
      py="$4"
      gap="$4"
      justifyContent={column ? 'flex-start' : 'space-between'}
      alignItems="center"
    >
      {column ? <ColumnLabel column={column}>{label}</ColumnLabel> : label}
      <Skeleton width={valueWidth} height="$3" radius={8} />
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

// The library's medium field; in the desktop modal, its small one.
const FIELD_HEIGHT = { medium: 36, small: 28 } as const;
// The label's line ($bodyMd), which stands level with the field's text.
const FIELD_LABEL_LINE = 20;

// A field of the confirm page (the custom fee's, the nonce): what it is at the left, its value at the right in the
// library's own field, so it reads, takes focus and shows an error as every field in the app does. What stands in its
// way, or warns about what it holds, belongs to the field and not to the row: it sits right under the field, in the
// field's own column, and the field's edge takes its color.
export function SignatureConfirmFieldRow<T extends FieldValues>({
  control,
  name,
  rules,
  label,
  labelTooltip,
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
  // What the field is, under its dashed label (as the page's other labels that explain themselves).
  labelTooltip?: string;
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
  const inputRef = useRef<IInputRef | null>(null);
  const fieldSize = useIsConfirmWide() ? 'small' : 'medium';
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
  const column = useContext(LabelColumnContext);
  // In the desktop modal the words about the field (the current nonce) stand at its right, level with its middle, and a
  // field without a unit starts its digits where the page's values start; on a phone they hang under the label and the
  // digits sit at the field's right (OK-69307).
  const isDescriptionBeside = Boolean(column && description);
  const isValueAtStart = Boolean(column && !unit);
  // The label stands level with the field's text, however far the words under the field run (OK-69307).
  const labelNode = (
    <YStack
      flexShrink={1}
      pt={(FIELD_HEIGHT[fieldSize] - FIELD_LABEL_LINE) / 2}
      gap="$0.5"
    >
      {labelTooltip ? (
        <DashText
          size="$bodyMd"
          color="$textSubdued"
          dashOverlay
          tooltip={labelTooltip}
        >
          {label}
        </DashText>
      ) : (
        <SizableText size="$bodyMd" color="$textSubdued">
          {label}
        </SizableText>
      )}
      {description && !isDescriptionBeside ? (
        <SizableText
          size="$bodySm"
          color="$textSubdued"
          fontVariant={FIELD_TABULAR_NUMS}
        >
          {description}
        </SizableText>
      ) : null}
    </YStack>
  );
  const fieldNode = (
    <Input
      ref={(element: IInputRef | null) => {
        inputRef.current = element;
        field.ref(element);
      }}
      // On a phone, the library's medium field: 36 pt, its text at 16 (smaller, a phone's browser zooms in on it), the
      // whole row what a finger has to hit. Under a pointer in the desktop modal, its small one.
      size={fieldSize}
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
      // Where the page's values start, the digits start (OK-69307); otherwise they sit at the field's right, by the unit
      // rather than a field's padding away from it.
      textAlign={isValueAtStart ? 'left' : 'right'}
      {...(unit ? { pr: '$1' } : null)}
      containerProps={{
        width,
        // The library's field has no look for a warning of its own.
        ...(edgeColor ? { borderColor: edgeColor } : null),
      }}
      addOns={unit ? [{ label: unit }] : undefined}
    />
  );
  return (
    // A tap anywhere on the row reaches its field, the unit inside it and the words under it included. Not an element of
    // its own for a screen reader: the field already says what it is.
    <XStack
      py="$3"
      alignItems="flex-start"
      justifyContent={column ? 'flex-start' : 'space-between'}
      gap="$4"
      onPress={() => inputRef.current?.focus()}
      accessible={false}
    >
      {column ? (
        <ColumnLabel column={column}>{labelNode}</ColumnLabel>
      ) : (
        labelNode
      )}
      {/* The field keeps its width; what is said under it takes the rest of the row, so a warning reads in a line or two
      rather than a word a line in the field's width (OK-69307). */}
      <YStack
        gap="$1.5"
        flex={1}
        minWidth={width}
        alignItems={column ? 'flex-start' : 'flex-end'}
      >
        {isDescriptionBeside ? (
          <XStack alignItems="center" gap="$3" maxWidth="100%">
            {fieldNode}
            <SizableText
              flexShrink={1}
              size="$bodyMd"
              color="$textSubdued"
              fontVariant={FIELD_TABULAR_NUMS}
            >
              {description}
            </SizableText>
          </XStack>
        ) : (
          fieldNode
        )}
        {errorMessage || alert ? (
          // Behind a mark, so it isn't told by color alone. A 16 mark on the words' 16 line stands level with the first.
          <XStack gap="$1" alignItems="flex-start">
            <Icon
              name="ErrorOutline"
              size="$4"
              color={errorMessage ? '$iconCritical' : '$iconCaution'}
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
