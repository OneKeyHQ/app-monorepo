import type { ReactNode, RefObject } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { AppState, InputAccessoryView, TextInput } from 'react-native';

import {
  AnimatePresence,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IElement, IInputProps, IInputRef } from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY_TRANSFORM } from '@onekeyhq/components/src/utils/animationConstants';
import type { IAmountInputFormItemProps } from '@onekeyhq/kit/src/components/AmountInput';
import { AmountInput } from '@onekeyhq/kit/src/components/AmountInput';
import { AMOUNT_KEYPAD_INPUT_PROPS } from '@onekeyhq/kit/src/components/AmountKeypad/amountKeypadRules';
import { buildKeyboardPressProps } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopPressable';
import { PercentageStageOnKeyboard } from '@onekeyhq/kit/src/views/Swap/components/PercentageStageOnKeyboard';
import SwapPercentageStageBadge from '@onekeyhq/kit/src/views/Swap/components/SwapPercentageStageBadge';
import { getSwapBalanceActionProps } from '@onekeyhq/kit/src/views/Swap/utils/swapBalanceActionUtils';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { BlurEvent, StyleProp, TextStyle } from 'react-native';

// Note: testIDs are passed through inputProps from parent components

export const stakingInputAccessoryViewID =
  'staking-amount-input-accessory-view';

// No 100%: the Max beside the balance is the whole balance
export const StakingPercentageInputStage = [25, 50, 75];

// A form that opens complete takes the focus as a modal is still opening,
// and the opening can drop it a moment later. This long it is taken back
const AUTO_FOCUS_HOLD_MS = 800;
// A press this soon after the box lost focus took it from the box
const REFOCUS_AFTER_PRESS_MS = 400;

function useHoldAutoFocus(
  boxRef: RefObject<IElement | null>,
  autoFocus: boolean,
) {
  useEffect(() => {
    if (!autoFocus || !platformEnv.isRuntimeBrowser) {
      return undefined;
    }
    const box = boxRef.current;
    if (typeof HTMLElement === 'undefined' || !(box instanceof HTMLElement)) {
      return undefined;
    }
    const input = box.querySelector('input');
    if (!input) {
      return undefined;
    }
    let frame = 0;
    const handleBlur = (event: FocusEvent) => {
      // Moved by the user (or a script) to another element: theirs
      if (event.relatedTarget) {
        return;
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const active = globalThis.document?.activeElement;
        if (!active || active === globalThis.document.body) {
          input.focus({ preventScroll: true });
        }
      });
    };
    input.addEventListener('blur', handleBlur);
    const timer = setTimeout(
      () => input.removeEventListener('blur', handleBlur),
      AUTO_FOCUS_HOLD_MS,
    );
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      input.removeEventListener('blur', handleBlur);
    };
  }, [autoFocus, boxRef]);
}

// What the box last showed. Kept by the Earn window across a protocol
// switch, which builds a new form: while that form loads, the box stays as
// it was (the token and the amount are the window's own) instead of going to
// grey bars and back (QA 054). Its token and balance wait only when the next
// form pays with another token
export type IEarnAmountBoxCarry = {
  nativeNetworkId?: string;
  title: string;
  tokenSymbol?: string;
  tokenImageUri?: string;
  networkImageUri?: string;
  hasTokenPicker?: boolean;
  fiatValue?: string;
  currency?: string;
  balance?: string;
};

export const EarnAmountBoxCarryContext = createContext<{
  box: { current?: IEarnAmountBoxCarry };
  // The next form pays with the token the box shows
  keepsToken: boolean;
  // The funding step before deposit on the next offer, so an empty-amount
  // switch keeps the CTA label steady ("Swap and Deposit" / "Bridge and Deposit")
  payRoute?: 'swap' | 'bridge';
  // True once the user switches between offers in view, even if the previous
  // offer rendered a non-input special layout (e.g. Ethena USDe -> Pendle USDe)
  hasSwitchedOffer?: boolean;
} | null>(null);

// A loaded form leaves what its box shows for the next one's loading form
export function useEarnAmountBoxCarry(box: IEarnAmountBoxCarry | undefined) {
  const carry = useContext(EarnAmountBoxCarryContext);
  const store = carry?.box;
  // A new object each render: what the box shows now is what is kept
  useEffect(() => {
    if (store && box) {
      store.current = box;
    }
  }, [store, box]);
  return carry;
}

export const useOnBlurAmountValue = (
  amountValue: string,
  setAmountValue: (value: string) => void,
) => {
  const amountValueRef = useRef<string | undefined>(undefined);
  amountValueRef.current = amountValue;
  return useCallback(() => {
    if (amountValueRef.current) {
      const value = BigNumber(amountValueRef.current);
      if (value.isNaN()) {
        setAmountValue('');
      } else {
        setAmountValue(value.toFixed());
      }
    }
  }, [setAmountValue]);
};

export function StakingAmountInput({
  title,
  inputProps,
  disabled,
  forceSubduedBackground,
  keepControlsVisible,
  holdsLook,
  usePercentageKeyboardAccessory,
  onAmountFocusChange,
  onSelectPercentageStage,
  value,
  onBlur,
  bottomContent,
  boxTestID,
  onRefreshBalance,
  stagesLabel,
  activeStage,
  hideStages,
  inAppKeypad,
  keypad,
  onKeypadFocusChange,
  ...props
}: IAmountInputFormItemProps & {
  title: string;
  forceSubduedBackground?: boolean;
  keepControlsVisible?: boolean;
  // Disabled for the moment another protocol's form takes to load, looking
  // as it does in use: the chips stay, undimmed, and nothing answers
  holdsLook?: boolean;
  usePercentageKeyboardAccessory?: boolean;
  onAmountFocusChange?: (inputId: string, focused: boolean) => void;
  onSelectPercentageStage: (percent: number) => void;
  // Inside the box under the balance line: Pay with's token list
  bottomContent?: ReactNode;
  boxTestID?: string;
  // With it, a balance read as zero gets Swap's refresh in place of Max, as
  // on the Swap page: Pay with can pick a token the wallet doesn't hold yet
  onRefreshBalance?: () => Promise<unknown> | void;
  // Before the chips, what they are a share of when it isn't the balance
  // (the Loans router's loan: "LTV", of the collateral's value)
  stagesLabel?: string;
  // The chip the amount follows, shown pressed
  activeStage?: number;
  // No chips: the amount is set some other way (the Loans router's LTV bar)
  hideStages?: boolean;
  // The page's in-app keypad types the amount: the field keeps its focus and
  // caret without raising the system keyboard, and the balance drops its Max
  // word, which is the keypad's 100%, while a tap on it still fills the
  // maximum (as on Swap)
  inAppKeypad?: boolean;
  // The field took or lost the focus, on every platform: a page whose
  // in-app keypad comes up only for the amount raises and lowers it with this
  onKeypadFocusChange?: (focused: boolean) => void;
}) {
  const boxRef = useRef<IElement>(null);
  useHoldAutoFocus(boxRef, Boolean(inputProps?.autoFocus) && !disabled);

  // A chip or Max clicked while typing keeps the cursor in the box, for the
  // next keystroke: the click took the focus a moment ago. One reached with
  // Tab and pressed with a key keeps the focus where the keyboard put it
  const blurredAtRef = useRef(Number.NEGATIVE_INFINITY);
  const pointerDownAtRef = useRef(Number.NEGATIVE_INFINITY);
  useEffect(() => {
    if (!platformEnv.isRuntimeBrowser) {
      return undefined;
    }
    const box = boxRef.current;
    if (typeof HTMLElement === 'undefined' || !(box instanceof HTMLElement)) {
      return undefined;
    }
    const handlePointerDown = () => {
      pointerDownAtRef.current = performance.now();
    };
    box.addEventListener('pointerdown', handlePointerDown, true);
    return () =>
      box.removeEventListener('pointerdown', handlePointerDown, true);
  }, []);
  const keepTypingFocus = useCallback(() => {
    const now = performance.now();
    if (
      !platformEnv.isRuntimeBrowser ||
      now - blurredAtRef.current > REFOCUS_AFTER_PRESS_MS ||
      now - pointerDownAtRef.current > REFOCUS_AFTER_PRESS_MS
    ) {
      return;
    }
    const box = boxRef.current;
    if (typeof HTMLElement !== 'undefined' && box instanceof HTMLElement) {
      box.querySelector('input')?.focus({ preventScroll: true });
    }
  }, []);
  const handleSelectStage = useCallback(
    (stage: number) => {
      if (disabled) return;
      onSelectPercentageStage(stage);
      keepTypingFocus();
    },
    [disabled, keepTypingFocus, onSelectPercentageStage],
  );
  const [isRefreshingBalance, setIsRefreshingBalance] = useState(false);
  const refreshBalance = useCallback(async () => {
    setIsRefreshingBalance(true);
    try {
      await onRefreshBalance?.();
    } finally {
      setIsRefreshingBalance(false);
    }
  }, [onRefreshBalance]);
  const balanceValue = props.balanceProps?.value;
  const isLoadedZero =
    !props.balanceProps?.loading &&
    Boolean(balanceValue) &&
    new BigNumber(balanceValue ?? '').isZero();
  const isBalanceLoadedZero = Boolean(onRefreshBalance) && isLoadedZero;
  const balanceOnPress = props.balanceProps?.onPress;
  const balanceProps = useMemo(() => {
    if (!props.balanceProps) {
      return undefined;
    }
    // A balance read as none says 0 beside its refresh, as Swap's box does:
    // no sentence stands in for it (QA 071)
    if (isBalanceLoadedZero) {
      return {
        ...props.balanceProps,
        ...getSwapBalanceActionProps({
          isLoadedZero: true,
          refreshing: isRefreshingBalance,
          onRefresh: () => {
            void refreshBalance();
          },
        }),
        isKeyboardPressable: true,
      };
    }
    // Nothing to fill from a zero balance: Max takes its disabled look
    return {
      ...props.balanceProps,
      onPress:
        balanceOnPress && !isLoadedZero
          ? () => {
              balanceOnPress();
              keepTypingFocus();
            }
          : undefined,
      isKeyboardPressable: true,
    };
  }, [
    balanceOnPress,
    isBalanceLoadedZero,
    isLoadedZero,
    isRefreshingBalance,
    keepTypingFocus,
    props.balanceProps,
    refreshBalance,
  ]);
  const inputId = useId();
  const onAmountFocusChangeRef = useRef(onAmountFocusChange);
  const inputFocusedRef = useRef(false);
  const disabledRef = useRef(disabled);
  onAmountFocusChangeRef.current = onAmountFocusChange;
  disabledRef.current = disabled;
  const onKeypadFocusChangeRef = useRef(onKeypadFocusChange);
  onKeypadFocusChangeRef.current = onKeypadFocusChange;
  // A field that goes away while it holds the focus doesn't report the blur
  useEffect(
    () => () => {
      if (inputFocusedRef.current) onKeypadFocusChangeRef.current?.(false);
    },
    [],
  );
  // Android shows the system keyboard for the focused field when the window
  // regains focus (back from Home or the recent apps view), whatever
  // showSoftInputOnFocus says: that flag only covers focus given to the field
  // (OK-69399, as Send's amount). So a field typed on the in-app keypad lets
  // go of the focus while the window is away and takes it back once the
  // window has it again, as a focus given to it; the keypad stays up meanwhile
  const awayFromWindowRef = useRef(false);
  const valueRef = useRef(value);
  valueRef.current = value;
  // The in-app keypad types at the end of the amount, so the caret stays
  // there: a selection or a caret inside the amount would show an edit the
  // keys don't make (12 selected, then 3, gives 123)
  const onKeypadSelectionChange = useCallback(
    (event: Parameters<NonNullable<IInputProps['onSelectionChange']>>[0]) => {
      if (!inputFocusedRef.current) return;
      const { start, end } = event.nativeEvent.selection;
      const length = String(valueRef.current ?? '').length;
      if (start === length && end === length) return;
      (
        TextInput.State.currentlyFocusedInput() as {
          setSelection?: (start: number, end: number) => void;
        } | null
      )?.setSelection?.(length, length);
    },
    [],
  );
  useEffect(() => {
    if (keypad || !inAppKeypad || !platformEnv.isNativeAndroid)
      return undefined;
    let refocus: ReturnType<typeof TextInput.State.currentlyFocusedInput>;
    const subscriptions = [
      AppState.addEventListener('blur', () => {
        const focused = TextInput.State.currentlyFocusedInput();
        if (!inputFocusedRef.current || !focused) return;
        awayFromWindowRef.current = true;
        refocus = focused;
        TextInput.State.blurTextInput(focused);
      }),
      AppState.addEventListener('focus', () => {
        const field = refocus;
        refocus = undefined;
        if (!field) {
          awayFromWindowRef.current = false;
          return;
        }
        TextInput.State.focusTextInput(field);
        // Focused this way the caret would come back before the amount
        const end = String(valueRef.current ?? '').length;
        (
          field as { setSelection?: (start: number, end: number) => void }
        ).setSelection?.(end, end);
      }),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, [inAppKeypad, keypad]);
  useEffect(() => {
    if (!platformEnv.isNativeAndroid) return undefined;
    if (disabled) onAmountFocusChangeRef.current?.(inputId, false);
    else if (inputFocusedRef.current) {
      onAmountFocusChangeRef.current?.(inputId, true);
    }
    return () => onAmountFocusChangeRef.current?.(inputId, false);
  }, [disabled, inputId]);
  const usePercentageAccessory =
    platformEnv.isNativeIOSPhone &&
    usePercentageKeyboardAccessory &&
    !inAppKeypad;
  // Without percentages there is no accessory at all: iOS counts even an empty
  // one as part of the keyboard, by the safe area under it
  const accessoryViewID = usePercentageAccessory
    ? `${stakingInputAccessoryViewID}-${inputId}`
    : undefined;
  const inputRef = useRef<IInputRef>(null);
  const shouldAutoFocusOnMount = useRef(inputProps?.autoFocus);
  const didAutoFocus = useRef(false);
  useEffect(() => {
    if (
      !usePercentageAccessory ||
      !shouldAutoFocusOnMount.current ||
      !inputProps?.autoFocus ||
      inputProps?.loading ||
      didAutoFocus.current
    ) {
      return;
    }
    // Let the native accessory attach before the input becomes first responder.
    const focusedInput = TextInput.State.currentlyFocusedInput();
    const frame = requestAnimationFrame(() => {
      if (
        inputRef.current &&
        !didAutoFocus.current &&
        TextInput.State.currentlyFocusedInput() === focusedInput
      ) {
        didAutoFocus.current = true;
        inputRef.current.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [inputProps?.autoFocus, inputProps?.loading, usePercentageAccessory]);
  const onFromInputFocus = useCallback(() => {
    didAutoFocus.current = true;
    inputFocusedRef.current = true;
    awayFromWindowRef.current = false;
    if (platformEnv.isNativeAndroid && !disabledRef.current) {
      onAmountFocusChangeRef.current?.(inputId, true);
    }
    onKeypadFocusChangeRef.current?.(true);
  }, [inputId]);

  const onFromInputBlur = useCallback(
    (e?: BlurEvent) => {
      blurredAtRef.current = performance.now();
      inputFocusedRef.current = false;
      if (platformEnv.isNativeAndroid) {
        onAmountFocusChangeRef.current?.(inputId, false);
      }
      // Letting go only while the window is away is no blur to the form: the
      // keypad stays up, and the amount isn't tidied mid-typing (1.0 → 1)
      if (awayFromWindowRef.current) return;
      onKeypadFocusChangeRef.current?.(false);
      onBlur?.(e as any);
    },
    [inputId, onBlur],
  );

  return (
    <YStack
      ref={boxRef}
      testID={boxTestID}
      borderRadius="$3"
      backgroundColor={
        disabled &&
        !forceSubduedBackground &&
        !keepControlsVisible &&
        !holdsLook
          ? '$bgDisabled'
          : '$bgSubdued'
      }
      borderWidth="$0"
    >
      <XStack justifyContent="space-between" pt="$2.5" px="$3.5">
        <SizableText size="$bodyMd" color="$textSubdued">
          {title}
        </SizableText>
        {/* The chips are part of the box, there whether or not it has the
            focus; as it mounts (another protocol's form) they show as they
            are */}
        <AnimatePresence initial={false}>
          {!platformEnv.isNative &&
          (!disabled || keepControlsVisible || holdsLook) &&
          !hideStages ? (
            <XStack
              transition="quick"
              animateOnly={ANIMATE_ONLY_OPACITY_TRANSFORM}
              enterStyle={{
                opacity: 0,
                x: 8,
              }}
              exitStyle={{
                opacity: 0,
                x: 4,
              }}
              ai={stagesLabel ? 'center' : undefined}
              gap="$0.5"
              // The last chip's text ends where Max and the token below end;
              // its fill keeps the chip's own padding past that edge
              mr="$-1.5"
            >
              {stagesLabel ? (
                <SizableText size="$bodyMd" color="$textSubdued" mr="$1">
                  {stagesLabel}
                </SizableText>
              ) : null}
              {StakingPercentageInputStage.map((stage) => (
                <SwapPercentageStageBadge
                  key={`swap-percentage-input-stage-${stage}`}
                  stage={stage}
                  isActive={stage === activeStage}
                  disabled={disabled && !holdsLook}
                  aria-disabled={disabled ? true : undefined}
                  onSelectStage={handleSelectStage}
                  {...buildKeyboardPressProps(
                    disabled ? undefined : () => handleSelectStage(stage),
                  )}
                />
              ))}
            </XStack>
          ) : null}
        </AnimatePresence>
      </XStack>
      <AmountInput
        keypad={
          keypad
            ? { ...keypad, onFocus: onFromInputFocus, onBlur: onFromInputBlur }
            : undefined
        }
        borderRadius="$0"
        borderWidth="$0"
        inputProps={{
          ...inputProps,
          // The in-app keypad waits for a tap on the amount, so a form opens
          // with its rows, its steps and its button in view (OK-70031)
          ...(inAppKeypad ? { autoFocus: false } : null),
          ...(usePercentageAccessory
            ? { ref: inputRef, autoFocus: false }
            : {}),
          style:
            !platformEnv.isNative && disabled
              ? ({
                  caretColor: 'transparent',
                } as unknown as StyleProp<TextStyle>)
              : undefined,
          ...(inAppKeypad && !keypad
            ? {
                ...AMOUNT_KEYPAD_INPUT_PROPS,
                onSelectionChange: (
                  event: Parameters<
                    NonNullable<IInputProps['onSelectionChange']>
                  >[0],
                ) => {
                  inputProps?.onSelectionChange?.(event);
                  onKeypadSelectionChange(event);
                },
              }
            : null),
          inputAccessoryViewID: accessoryViewID,
          autoCorrect: false,
          spellCheck: false,
          autoComplete: 'off',
          editable: !disabled || inputProps?.disabled,
          onFocus: onFromInputFocus,
          onBlur: onFromInputBlur,
        }}
        value={value}
        {...props}
        hideMaxLabel={inAppKeypad || props.hideMaxLabel}
        balanceProps={balanceProps}
        onChange={(val: string) => {
          if (disabled) return false;
          return props.onChange?.(val);
        }}
      />
      {bottomContent}
      {usePercentageAccessory ? (
        <InputAccessoryView nativeID={accessoryViewID}>
          <PercentageStageOnKeyboard
            onSelectPercentageStage={
              disabled ? undefined : onSelectPercentageStage
            }
          />
        </InputAccessoryView>
      ) : null}
    </YStack>
  );
}
