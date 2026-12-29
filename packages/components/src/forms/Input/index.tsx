import type { CompositionEventHandler, ForwardedRef, RefObject } from 'react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';

import { EPasteEventPayloadItemType } from '@onekeyfe/react-native-text-input/src/enum';
import noop from 'lodash/noop';

import {
  getFontSize,
  useProps,
  useThemeName,
} from '@onekeyhq/components/src/shared/tamagui';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { EQRCodeHandlerNames } from '@onekeyhq/shared/types/qrCode';

import { useClipboard, useSelectionColor } from '../../hooks';
import { Group, Icon } from '../../primitives';

import { Input as TMInput } from './Input';
import { type IInputAddOnProps, InputAddOnItem } from './InputAddOnItem';
import { getSharedInputStyles } from './sharedStyles';

import type {
  IGroupProps,
  IKeyOfIcons,
  IStackProps,
  IStackStyle,
} from '../../primitives';
import type { IInputProps as ITMInputProps } from '../TextArea/TamaguiInput';
import type {
  IPasteEventParams,
  IPasteEventPayload,
} from '@onekeyfe/react-native-text-input';
import type {
  HostInstance,
  MeasureLayoutOnSuccessCallback,
  MeasureOnSuccessCallback,
  TextInputFocusEvent,
  TextInputInstance,
} from 'react-native';

export { EPasteEventPayloadItemType } from '@onekeyfe/react-native-text-input/src/enum';

export type {
  IPasteEventParams,
  IPasteEventPayload,
  IPasteEventPayloadItem,
} from '@onekeyfe/react-native-text-input';

export type IInputProps = {
  InputComponent?: typeof TMInput;
  InputComponentStyle?: IStackStyle;
  addOnsContainerProps?: IStackProps;
  addOnsItemProps?: IStackProps;
  readonly?: boolean;
  size?: 'small' | 'medium' | 'large';
  leftIconName?: IKeyOfIcons;
  error?: boolean;
  leftAddOnProps?: IInputAddOnProps;
  addOns?: IInputAddOnProps[];
  allowClear?: boolean; // add clear button when controlled value is not empty
  allowPaste?: boolean; // add paste button
  allowScan?: boolean; // add scan button
  startScanQrCode?: (params: {
    handlers?: EQRCodeHandlerNames[];
    autoExecuteParsedAction?: boolean;
  }) => Promise<{ raw?: string }>; // const { start: startScanQrCode } = useScanQrCode();
  clearClipboardOnPaste?: boolean; // clear clipboard on paste
  autoFocusDelayMs?: number;
  selectTextOnFocus?: boolean;
  /** Move the initial Android selection to the start. Defaults to true. */
  autoScrollToTop?: boolean;
  /**
   * Auto scroll to top delay in milliseconds.
   * Default is 250ms, only works on Android.
   */
  autoScrollTopDelayMs?: number;
  allowSecureTextEye?: boolean;
  containerProps?: IGroupProps;
  // Return true to handle a web paste before a single-line input strips newlines.
  onPasteText?: (text: string) => boolean;
  onPaste?: (event: IPasteEventParams) => void;
  onChangeText?: ((text: string) => string | void) | undefined;
  onSecureTextEntryChange?: (secureTextEntry: boolean) => void;
} & Omit<ITMInputProps, 'size' | 'onChangeText' | 'onPaste' | 'readOnly'> & {
    /** Web only */
    onCompositionStart?: CompositionEventHandler<any>;
    /** Web only */
    onCompositionEnd?: CompositionEventHandler<any>;
  };

export type IInputRef = {
  focus: () => void;
  blur: () => void;
  setSelection?: (start: number, end: number) => void;
  setNativeProps?: (props: Record<string, unknown>) => void;
};

// Password managers (1Password, LastPass, Bitwarden, Dashlane) anchor their
// inline menus to any field they classify as fillable, then fight the person
// for focus. Spread this on deliberately secure fields — hardware passphrases,
// device pairing codes — to keep them out. `autoComplete` is platform-guarded:
// on iOS "new-password" maps to textContentType=newPassword, which invites the
// strong-password overlay — the native cousin of the same interference.
export const passwordManagerIgnoreProps = {
  autoComplete: platformEnv.isNative
    ? ('off' as const)
    : ('new-password' as const),
  'data-form-type': 'other',
  'data-1p-ignore': '',
  'data-lpignore': 'true',
  'data-bwignore': 'true',
} as const;

const SIZE_MAPPINGS = {
  'large': {
    paddingLeftWithIcon: '$10',
    height: 44,
    iconLeftPosition: 13,
  },
  'medium': {
    paddingLeftWithIcon: '$9',
    height: 36,
    iconLeftPosition: 9,
  },
  'small': {
    paddingLeftWithIcon: '$8',
    height: 28,
    iconLeftPosition: 5,
  },
};

export const useAutoScrollToTop = platformEnv.isNativeAndroid
  ? (
      ref: RefObject<TextInputInstance | null>,
      waitMs = 250,
      enabled = true,
    ) => {
      useEffect(() => {
        if (!enabled) {
          return;
        }
        const timeout = setTimeout(() => {
          ref.current?.setSelection?.(0, 0);
        }, waitMs);
        return () => clearTimeout(timeout);
      }, [ref, waitMs, enabled]);
    }
  : () => {};

const useReadOnlyStyle = (readOnly = false) =>
  useMemo(
    () =>
      readOnly
        ? {
            editable: platformEnv.isNativeAndroid ? false : undefined,
            pointerEvents: 'none',
          }
        : undefined,
    [readOnly],
  );

export const useAutoFocus = (
  inputRef: RefObject<TextInputInstance | null>,
  autoFocus?: boolean,
  autoFocusDelayMs?: number,
) => {
  const shouldReloadAutoFocus = useMemo(
    () => platformEnv.isRuntimeBrowser && autoFocus,
    [autoFocus],
  );
  useEffect(() => {
    // focus after the animation of Dialog and other containers is finished,
    //  to avoid the misalignment caused by the container recalculating its height
    if (!shouldReloadAutoFocus) {
      return;
    }
    if (platformEnv.isRuntimeChrome) {
      // @ts-expect-error
      inputRef.current?.focus({ preventScroll: true });
    } else {
      setTimeout(() => {
        inputRef.current?.focus();
      }, autoFocusDelayMs || 150);
    }
  }, [autoFocusDelayMs, inputRef, shouldReloadAutoFocus]);
  return shouldReloadAutoFocus ? false : autoFocus;
};

// Fix for Android input not rendering value correctly on first render in React Native 0.79.x
// This hook ensures proper value display by controlling the rendering timing
export const useFixAndroidInputValueDisplay = platformEnv.isNativeAndroid
  ? (value: string | undefined) => {
      const [isRendered, setIsRendered] = useState(false);
      useEffect(() => {
        setTimeout(() => {
          setIsRendered(true);
        }, 0);
      }, []);
      return isRendered ? value : '';
    }
  : (value: string | undefined) => value;

export const useOnWebPaste = platformEnv.isNative
  ? noop
  : (
      inputRef: RefObject<TextInputInstance | null> | null,
      onPaste?: (event: IPasteEventParams) => void,
      onPasteText?: IInputProps['onPasteText'],
    ) => {
      useEffect(() => {
        if (!platformEnv.isNative && inputRef?.current && onPaste) {
          const handleWebPaste = (event: {
            type: 'paste';
            preventDefault(): void;
            clipboardData: {
              items: DataTransferItem[];
              getData(type: string): string;
            };
          }) => {
            if (event.type === 'paste') {
              const clipboardData = event.clipboardData;
              if (
                clipboardData &&
                onPasteText?.(clipboardData.getData('text/plain'))
              ) {
                event.preventDefault();
                return;
              }
              if (clipboardData && clipboardData.items.length > 0) {
                const items: IPasteEventPayload = [];
                const promises: Promise<void>[] = [];

                for (let i = 0; i < clipboardData.items.length; i += 1) {
                  const item = clipboardData.items[i];
                  if (item.kind === 'string') {
                    promises.push(
                      new Promise<void>((resolve) => {
                        item.getAsString((pastedText) => {
                          items.push({
                            data: pastedText,
                            type: EPasteEventPayloadItemType.TextPlain,
                          });
                          resolve();
                        });
                      }),
                    );
                  }
                }

                void Promise.all(promises).then(() => {
                  onPaste({ nativeEvent: { items } });
                });
              }
            }
          };
          const inputElement = inputRef.current as unknown as HTMLInputElement;
          inputElement.addEventListener('paste', handleWebPaste as any);
          return () => {
            inputElement.removeEventListener('paste', handleWebPaste as any);
          };
        }
      }, [inputRef, onPaste, onPasteText]);
    };

function BaseInput(
  inputProps: IInputProps,
  forwardedRef: ForwardedRef<IInputRef>,
) {
  const {
    InputComponent = TMInput,
    size = 'medium',
    leftAddOnProps,
    leftIconName,
    addOns: addOnsInProps,
    allowClear,
    allowPaste,
    allowScan,
    allowSecureTextEye,
    startScanQrCode,
    clearClipboardOnPaste,
    disabled,
    editable,
    error,
    containerProps,
    addOnsContainerProps,
    addOnsItemProps,
    readonly,
    autoFocus,
    selectTextOnFocus,
    onFocus,
    value,
    onPaste: onPasteProps,
    onPasteText,
    onChangeText,
    keyboardType,
    InputComponentStyle,
    autoFocusDelayMs,
    autoScrollToTop,
    autoScrollTopDelayMs,
    secureTextEntry,
    onSecureTextEntryChange,
    children: _children,
    ...props
  } = useProps(inputProps) as IInputProps;
  const { paddingLeftWithIcon, height, iconLeftPosition } = SIZE_MAPPINGS[size];

  const sharedStyles = getSharedInputStyles({
    disabled,
    editable,
    error,
    size,
  });
  // Tamagui v2 Group only zeroes the joined corners of its items and no longer
  // passes its radius down, so addons round their outer corners themselves to
  // keep hover/press backgrounds inside the container border.
  // Keep physical left/right corners, as Group does: native RTL already swaps
  // left/right styles (doLeftAndRightSwapInRTL), so flipping them on
  // I18nManager.isRTL would round the inner side instead.
  const containerBorderRadius =
    containerProps?.borderRadius ?? sharedStyles.borderRadius;
  const addOnsBorderRadius =
    addOnsContainerProps?.borderRadius ?? containerBorderRadius;
  const themeName = useThemeName();
  const inputRef: RefObject<TextInputInstance | null> | null = useRef(null);
  const reloadAutoFocus = useAutoFocus(inputRef, autoFocus, autoFocusDelayMs);
  const readOnlyStyle = useReadOnlyStyle(readonly);
  const { clearText, getClipboard, supportPaste, onPasteClearText } =
    useClipboard();

  // Tamagui/RNW silently drop unknown `data-*` props (and `dataSet`) before
  // they reach the DOM node, so honor them imperatively on web — this is what
  // makes `passwordManagerIgnoreProps` (and the older scattered `data-*`
  // declarations) actually land.
  const dataAttributes = platformEnv.isNative
    ? '[]'
    : JSON.stringify(
        Object.entries(props).filter(([name]) => name.startsWith('data-')),
      );
  const appliedDataAttributeNamesRef = useRef<string[]>([]);
  useEffect(() => {
    const node = inputRef.current as unknown as HTMLInputElement | null;
    if (!node || typeof node.setAttribute !== 'function') {
      return;
    }
    const entries = JSON.parse(dataAttributes) as Array<[string, unknown]>;
    const names = entries.map(([name]) => name);
    appliedDataAttributeNamesRef.current
      .filter((name) => !names.includes(name))
      .forEach((name) => node.removeAttribute(name));
    appliedDataAttributeNamesRef.current = names;
    entries.forEach(([name, attrValue]) => {
      node.setAttribute(
        name,
        attrValue === true ? '' : String(attrValue ?? ''),
      );
    });
  }, [dataAttributes]);

  const onPaste = useCallback(
    (event: IPasteEventParams) => {
      onPasteProps?.(event);
      if (clearClipboardOnPaste) {
        onPasteClearText?.(event);
      }
    },
    [onPasteProps, clearClipboardOnPaste, onPasteClearText],
  );

  const [secureEntryState, setSecureEntryState] = useState(true);

  const usedSecureTextEntry = useMemo(() => {
    if (allowSecureTextEye) {
      return secureEntryState;
    }
    return secureTextEntry;
  }, [allowSecureTextEye, secureEntryState, secureTextEntry]);

  const addOns = useMemo<IInputAddOnProps[] | undefined>(() => {
    const allAddOns = [...(addOnsInProps ?? [])];
    if (allowClear && inputProps?.value) {
      allAddOns.push({
        iconName: 'XCircleOutline',
        onPress: () => {
          inputRef?.current?.clear();
          onChangeText?.('');
        },
      });
    }
    if (allowScan) {
      allAddOns.push({
        iconName: 'ScanOutline',
        onPress: async () => {
          /*
          const result = await start({
            handlers: [],
            autoExecuteParsedAction: false,
          });
          form.setValue('input', result.raw);
          */
          if (!startScanQrCode) {
            throw new OneKeyLocalError('props startScanQrCode is required');
          }
          const result = await startScanQrCode?.({
            handlers: [],
            autoExecuteParsedAction: false,
          });
          if (result?.raw) {
            onChangeText?.(result.raw || '');
          }
        },
      });
    }
    if (allowPaste && supportPaste) {
      allAddOns.push({
        iconName: 'ClipboardOutline' as IKeyOfIcons,
        onPress: async () => {
          const text = await getClipboard();
          if (text) {
            onChangeText?.(text || '');
            if (clearClipboardOnPaste) {
              clearText();
            }
          }
        },
      });
    }
    if (allowSecureTextEye) {
      allAddOns.push({
        iconName: secureEntryState ? 'EyeOffOutline' : 'EyeOutline',
        onPress: () => {
          onSecureTextEntryChange?.(!secureEntryState);
          setSecureEntryState(!secureEntryState);
        },
      });
    }
    return allAddOns;
  }, [
    addOnsInProps,
    allowClear,
    inputProps?.value,
    allowScan,
    allowPaste,
    supportPaste,
    allowSecureTextEye,
    onChangeText,
    startScanQrCode,
    getClipboard,
    clearClipboardOnPaste,
    clearText,
    secureEntryState,
    onSecureTextEntryChange,
  ]);

  useOnWebPaste(inputRef, onPaste, onPasteText);

  useAutoScrollToTop(inputRef, autoScrollTopDelayMs, autoScrollToTop);

  useImperativeHandle(forwardedRef, () => ({
    focus: () => {
      inputRef.current?.focus();
    },
    blur: () => {
      inputRef.current?.blur();
    },
    setSelection: (start: number, end: number) => {
      inputRef.current?.setSelection?.(start, end);
    },
    measureLayout: (
      relativeToNativeComponentRef: HostInstance | number,
      onSuccess: MeasureLayoutOnSuccessCallback,
      onFail?: () => void,
    ) =>
      inputRef.current?.measureLayout(
        relativeToNativeComponentRef,
        onSuccess,
        onFail,
      ),
    measure: (callback: MeasureOnSuccessCallback) =>
      inputRef.current?.measure(callback),
    // NOTE: setNativeProps is deprecated in Fabric and may be removed in
    // future React Native versions.
    setNativeProps: (nativeProps: Record<string, unknown>) =>
      inputRef.current?.setNativeProps?.(nativeProps),
  }));

  const selectionColor = useSelectionColor();
  const valueRef = useRef(value);
  if (valueRef.current !== value) {
    valueRef.current = value;
  }

  const shownValue = useFixAndroidInputValueDisplay(value);
  // workaround for selectTextOnFocus={true} not working on Native App
  const handleFocus = useCallback(
    (e: TextInputFocusEvent) => {
      onFocus?.(e);
      if (platformEnv.isNative && selectTextOnFocus) {
        // On native the event target is always a host element, never a tag.
        const currentTarget = e.currentTarget as HostInstance;
        void timerUtils.setTimeoutPromised(() => {
          currentTarget?.setNativeProps({
            selection: { start: 0, end: valueRef.current?.length || 0 },
          });
        });
      }
    },
    [onFocus, selectTextOnFocus],
  );

  const onNumberPadChangeText = useCallback(
    (text: string) => {
      onChangeText?.(text.replace(',', '.'));
    },
    [onChangeText],
  );

  const isNumberKeyboardType = useMemo(
    () => keyboardType === 'decimal-pad' || keyboardType === 'number-pad',
    [keyboardType],
  );

  return (
    <Group
      orientation="horizontal"
      borderWidth={sharedStyles.borderWidth}
      borderColor={sharedStyles.borderColor}
      bg={sharedStyles.backgroundColor}
      borderRadius={sharedStyles.borderRadius}
      disabled={disabled}
      borderCurve="continuous"
      {...containerProps}
    >
      {/* left addon */}
      {leftAddOnProps ? (
        <Group.Item>
          <InputAddOnItem
            borderTopLeftRadius={containerBorderRadius}
            borderBottomLeftRadius={containerBorderRadius}
            {...leftAddOnProps}
            size={size}
            error={error}
            loading={leftAddOnProps.loading}
            label={leftAddOnProps.label}
            iconName={leftAddOnProps.iconName}
            iconColor={leftAddOnProps.iconColor}
            onPress={leftAddOnProps.onPress}
            testID={leftAddOnProps.testID}
          />
        </Group.Item>
      ) : null}

      {/* input */}
      <Group.Item>
        <InputComponent
          unstyled
          ref={inputRef}
          keyboardType={keyboardType}
          flex={1}
          pointerEvents={readonly ? 'none' : 'auto'}
          /*
          use height instead of lineHeight because of a RN issue while render TextInput on iOS
          https://github.com/facebook/react-native/issues/28012
        */
          h={height}
          py={sharedStyles.py}
          pr={sharedStyles.px}
          pl={leftIconName ? paddingLeftWithIcon : sharedStyles.px}
          fontSize={
            size === 'small' ? getFontSize('$bodyMd') : getFontSize('$bodyLg')
          }
          color={sharedStyles.color}
          placeholderTextColor={sharedStyles.placeholderTextColor}
          selectionColor={selectionColor}
          cursor={sharedStyles.cursor}
          keyboardAppearance={/dark/.test(themeName) ? 'dark' : 'light'}
          borderCurve="continuous"
          autoFocus={reloadAutoFocus}
          value={shownValue}
          onFocus={handleFocus as any}
          selectTextOnFocus={selectTextOnFocus && !platformEnv.isNativeAndroid}
          editable={editable}
          secureTextEntry={usedSecureTextEntry}
          {...readOnlyStyle}
          {...InputComponentStyle}
          {...props}
          onPaste={platformEnv.isNative ? onPaste : undefined}
          onChangeText={
            isNumberKeyboardType ? onNumberPadChangeText : onChangeText
          }
          allowFontScaling={false}
        />
      </Group.Item>

      {/* left icon */}
      {leftIconName ? (
        <Icon
          position="absolute"
          name={leftIconName}
          size="$5"
          top="50%"
          y="$-2.5"
          left={iconLeftPosition}
          color={disabled ? '$iconDisabled' : '$iconSubdued'}
          pointerEvents="none"
        />
      ) : null}

      {/* right elements */}
      {addOns?.length ? (
        <Group.Item>
          <Group
            borderRadius={sharedStyles.borderRadius}
            orientation="horizontal"
            disabled={disabled}
            {...(addOnsContainerProps as any)}
          >
            {addOns.map(
              (
                {
                  iconName,
                  iconColor,
                  label,
                  onPress,
                  loading,
                  testID = '',
                  renderContent,
                  tooltipProps,
                  ...addOnRest
                },
                index,
              ) => {
                const getIconColor = () => {
                  if (disabled) {
                    return '$iconDisabled';
                  }
                  if (iconColor) {
                    return iconColor;
                  }
                  return '$iconSubdued';
                };

                return (
                  <Group.Item key={`${iconName || index}-${index}`}>
                    {renderContent ?? (
                      <InputAddOnItem
                        testID={testID}
                        key={`${iconName || ''}-${index}`}
                        label={label}
                        loading={loading}
                        size={size}
                        iconName={iconName}
                        iconColor={getIconColor()}
                        error={error}
                        onPress={onPress}
                        tooltipProps={tooltipProps}
                        {...(index === addOns.length - 1 && {
                          borderTopRightRadius: addOnsBorderRadius,
                          borderBottomRightRadius: addOnsBorderRadius,
                        })}
                        {...addOnsItemProps}
                        {...addOnRest}
                      />
                    )}
                  </Group.Item>
                );
              },
            )}
          </Group>
        </Group.Item>
      ) : null}
    </Group>
  );
}

const forwardRefInput = forwardRef<IInputRef, IInputProps>(BaseInput);

export const Input = forwardRefInput;

function BaseInputUnControlled(
  inputProps: IInputProps,
  ref: ForwardedRef<IInputRef>,
) {
  const inputRef: RefObject<IInputRef | null> = useRef(null);

  const [internalValue, setInternalValue] = useState(
    inputProps?.defaultValue || '',
  );
  const handleChange = useCallback(
    (text: string) => {
      setInternalValue(text);
      inputProps?.onChangeText?.(text);
    },
    [inputProps],
  );
  useImperativeHandle(
    ref,
    () =>
      inputRef.current || {
        focus: () => {},
        blur: () => {},
      },
  );

  return (
    // testID flows through {...inputProps}; caller supplies it via the page registry.
    // oxlint-disable-next-line onekey/require-testid
    <Input
      ref={inputRef}
      allowFontScaling={false}
      {...(inputProps as any)}
      value={internalValue}
      onChangeText={handleChange}
      defaultValue={undefined}
    />
  );
}

const forwardRefInputUnControlled = forwardRef<IInputRef, IInputProps>(
  BaseInputUnControlled,
);

export const InputUnControlled = forwardRefInputUnControlled;
