import type { CompositionEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';
import { useDebouncedCallback } from 'use-debounce';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { useImeCompositionLock } from '@onekeyhq/shared/src/utils/imeUtils';

import { Input } from '../../forms/Input';

import type { IInputProps, IInputRef } from '../../forms/Input';

export type ISearchBarProps = IInputProps & {
  onSearchTextChange?: (text: string) => void;
  debounceInterval?: number; // debounce works only if value is undefined
};

const NATIVE_COMPOSITION_SPACE = String.fromCharCode(8198);
const DEFAULT_DELAY_MS = 350;

export function SearchBar({
  value: controlledValue,
  onChangeText,
  onSearchTextChange,
  testID,
  containerProps,
  debounceInterval = 300, // debounce works only if value is undefined
  autoFocus,
  selectTextOnFocus,
  onSubmitEditing,
  ...rest
}: ISearchBarProps) {
  const [internalValue, setInternalValue] = useState('');
  const compositionLock = useImeCompositionLock();
  const searchTextRef = useRef('');
  const inputRef = useRef<IInputRef | null>(null);
  const emittedChangeDuringCompositionRef = useRef<string | undefined>(
    undefined,
  );
  const pendingCompositionEchoRef = useRef<string | null>(null);
  const compositionEchoTimerRef = useRef<
    ReturnType<typeof setTimeout> | undefined
  >(undefined);

  const clearPendingCompositionEcho = useCallback(() => {
    pendingCompositionEchoRef.current = null;
    if (compositionEchoTimerRef.current !== undefined) {
      clearTimeout(compositionEchoTimerRef.current);
      compositionEchoTimerRef.current = undefined;
    }
  }, []);

  useEffect(() => clearPendingCompositionEcho, [clearPendingCompositionEcho]);

  const resolvedAutoFocusDelayMs = autoFocus ? DEFAULT_DELAY_MS : undefined;
  const shouldDelayAutoFocus =
    !!autoFocus && (resolvedAutoFocusDelayMs ?? 0) > 0;

  useEffect(() => {
    if (!shouldDelayAutoFocus || !resolvedAutoFocusDelayMs) {
      return;
    }
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, resolvedAutoFocusDelayMs);
    return () => clearTimeout(timer);
  }, [resolvedAutoFocusDelayMs, shouldDelayAutoFocus]);

  const resolvedAutoFocus = shouldDelayAutoFocus ? false : autoFocus;

  // Use controlled value if provided, otherwise use internal state
  const value = controlledValue !== undefined ? controlledValue : internalValue;

  const onChangeTextCallback = useCallback(
    (text: string) => {
      if (controlledValue === undefined) {
        emittedChangeDuringCompositionRef.current =
          compositionLock.isComposing() ? text : undefined;
      }
      onChangeText?.(text);
      if (platformEnv.isNative) {
        onSearchTextChange?.(text.replaceAll(NATIVE_COMPOSITION_SPACE, ''));
      } else {
        // Only suppress onSearchTextChange while IME composition is actively
        // in progress, not during the post-compositionend Enter confirm guard.
        if (compositionLock.isComposing()) {
          if (controlledValue !== undefined && !onChangeText) {
            onSearchTextChange?.(text);
          }
          return;
        }
        searchTextRef.current = text;
        onSearchTextChange?.(text);
      }
    },
    [onChangeText, onSearchTextChange, controlledValue, compositionLock],
  );
  const onChangeTextDebounced = useDebouncedCallback(
    onChangeTextCallback,
    debounceInterval,
    {
      leading: false,
      trailing: true,
    },
  );

  const handleChange = useCallback(
    (text: string) => {
      // Only update internal state if not controlled
      if (controlledValue === undefined) {
        if (!compositionLock.isComposing()) {
          emittedChangeDuringCompositionRef.current = undefined;
        }
        if (pendingCompositionEchoRef.current !== null) {
          const expectedEcho = pendingCompositionEchoRef.current;
          clearPendingCompositionEcho();
          if (text === expectedEcho) {
            setInternalValue(text);
            return;
          }
        }
        setInternalValue(text);
        if (!text) {
          onChangeTextDebounced('');
        } else {
          onChangeTextDebounced(text);
        }
      } else {
        onChangeTextCallback(text);
      }
    },
    [
      clearPendingCompositionEcho,
      compositionLock,
      controlledValue,
      onChangeTextCallback,
      onChangeTextDebounced,
    ],
  );

  const handleClearValue = useCallback(() => {
    emittedChangeDuringCompositionRef.current = undefined;
    clearPendingCompositionEcho();
    handleChange('');
  }, [clearPendingCompositionEcho, handleChange]);

  const handleCompositionStart = useCallback(() => {
    emittedChangeDuringCompositionRef.current = undefined;
    clearPendingCompositionEcho();
    compositionLock.start();
  }, [clearPendingCompositionEcho, compositionLock]);

  const handleCompositionEnd = useCallback(
    (e: CompositionEvent) => {
      const target = e.target as HTMLInputElement;
      const finalValue = target?.value || '';
      const alreadyEmittedDuringComposition =
        emittedChangeDuringCompositionRef.current === finalValue;
      emittedChangeDuringCompositionRef.current = undefined;
      // Cancel any queued uncontrolled debounce from pre-commit composition
      // input so stale composition text cannot overwrite the committed value.
      onChangeTextDebounced.cancel();
      // Mark active composition ended before notifying listeners so a
      // same-turn input event does not get suppressed as still composing,
      // while isLocked() continues guarding the confirming Enter key.
      compositionLock.end();
      searchTextRef.current = finalValue;
      if (controlledValue === undefined) {
        // Deduplicate an immediate same-turn echo input with the exact same
        // committed text so uncontrolled callers do not fire callbacks twice.
        clearPendingCompositionEcho();
        pendingCompositionEchoRef.current = finalValue;
        compositionEchoTimerRef.current = setTimeout(() => {
          pendingCompositionEchoRef.current = null;
          compositionEchoTimerRef.current = undefined;
        }, 0);
        setInternalValue(finalValue);
        if (!alreadyEmittedDuringComposition) {
          onChangeText?.(finalValue);
        }
      }
      onSearchTextChange?.(finalValue);
    },
    [
      clearPendingCompositionEcho,
      compositionLock,
      controlledValue,
      onChangeText,
      onChangeTextDebounced,
      onSearchTextChange,
    ],
  );

  const handleSubmitEditing = useCallback<
    NonNullable<IInputProps['onSubmitEditing']>
  >(
    (event) => {
      // RN-web already drops composing/229 Enter before onSubmitEditing.
      // The lock covers the confirm key that arrives after compositionend.
      if (compositionLock.isLocked()) {
        return;
      }
      onSubmitEditing?.(event);
    },
    [compositionLock, onSubmitEditing],
  );
  const intl = useIntl();

  const clearAddOns = useMemo(
    () => [
      {
        iconName: 'XCircleOutline' as const,
        onPress: handleClearValue,
        testID: `${testID || ''}-clear`,
      },
    ],
    [handleClearValue, testID],
  );

  const resolvedContainerProps = useMemo(
    () => ({
      w: '100%' as const,
      borderRadius: '$full' as const,
      bg: '$bgStrong' as const,
      borderColor: '$transparent' as const,
      overflow: 'hidden' as const,
      ...containerProps,
    }),
    [containerProps],
  );

  return (
    <Input
      ref={inputRef}
      autoFocus={resolvedAutoFocus}
      selectTextOnFocus={selectTextOnFocus}
      // Disable autofill to prevent iOS UIKeyboardTaskQueue deadlock when focusing programmatically
      textContentType="none"
      autoComplete="off"
      value={value}
      onChangeText={handleChange}
      leftIconName="SearchOutline"
      returnKeyType="search"
      returnKeyLabel="Search"
      testID={testID ? `nav-header-search-${testID}` : 'nav-header-search'}
      placeholder={intl.formatMessage({
        id: ETranslations.global_search,
      })}
      {...rest}
      {...(value?.length &&
        !rest.addOns?.length && {
          addOns: clearAddOns,
        })}
      onCompositionStart={handleCompositionStart}
      onCompositionEnd={handleCompositionEnd}
      onSubmitEditing={handleSubmitEditing}
      {...(!platformEnv.isNative
        ? { blurOnSubmit: rest.blurOnSubmit ?? false }
        : null)}
      containerProps={resolvedContainerProps}
    />
  );
}
