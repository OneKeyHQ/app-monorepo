import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useIntl } from 'react-intl';
import { Alert, BackHandler } from 'react-native';

import {
  Dialog,
  rootNavigationRef,
  usePreventRemove,
} from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { getKeylessMigrationCopy } from './keylessSunsetCopy';

let isExitConfirmShowing = false;
let isAppExitConfirmed = false;
let resetAppExitTimer: ReturnType<typeof setTimeout> | undefined;

export function bypassKeylessMigrationExitPreventOnce(): void {
  isAppExitConfirmed = true;
  if (resetAppExitTimer) {
    clearTimeout(resetAppExitTimer);
  }
  resetAppExitTimer = setTimeout(() => {
    isAppExitConfirmed = false;
    resetAppExitTimer = undefined;
  }, 500);
}

export function isKeylessMigrationExitBypassed(): boolean {
  return isAppExitConfirmed;
}

type INavigationRemoveAction = Readonly<{
  type: string;
  payload?: object | undefined;
  source?: string | undefined;
  target?: string | undefined;
}>;

export function KeylessMigrationExitPrevent({
  shouldPreventRemove = true,
  allowStepBack = true,
  onStepBack,
  onRequestExit,
  onConfirm,
}: {
  shouldPreventRemove?: boolean;
  allowStepBack?: boolean;
  onStepBack?: () => void;
  onRequestExit?: () => void;
  onConfirm?: () => Promise<void> | void;
}) {
  const intl = useIntl();
  const copy = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );
  const navigation = useAppNavigation();
  const reactNavigation = useNavigation();
  const isFocused = useIsFocused();
  const [isExitConfirmed, setIsExitConfirmed] = useState(false);
  const pendingActionRef = useRef<
    | {
        action: INavigationRemoveAction;
        useLocalNavigator: boolean;
        closeWholeModal?: boolean;
      }
    | undefined
  >(undefined);

  // Guard browser / desktop window refresh or close while migration flow is active.
  useEffect(() => {
    if (
      !shouldPreventRemove ||
      !isFocused ||
      !platformEnv.isRuntimeBrowser ||
      platformEnv.isExtensionUiPopup
    ) {
      return;
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isFocused, shouldPreventRemove]);

  // Replay confirmed navigation action once usePreventRemove is temporarily disabled.
  useEffect(() => {
    if (!isExitConfirmed) {
      return;
    }
    const replayTimer = setTimeout(() => {
      const pending = pendingActionRef.current;
      pendingActionRef.current = undefined;
      if (pending) {
        if (pending.closeWholeModal) {
          navigation.popStack();
        } else if (pending.useLocalNavigator || !rootNavigationRef?.current) {
          reactNavigation.dispatch(pending.action);
        } else if (
          pending.action.target &&
          pending.action.target !== reactNavigation.getState?.()?.key
        ) {
          rootNavigationRef.current.dispatch(pending.action);
        } else {
          navigation.popStack();
        }
      }
    });
    const resetTimer = setTimeout(() => {
      setIsExitConfirmed(false);
    }, 1000);
    return () => {
      clearTimeout(replayTimer);
      clearTimeout(resetTimer);
    };
  }, [isExitConfirmed, navigation, reactNavigation]);

  // Guard Android hardware back button.
  useEffect(() => {
    if (!shouldPreventRemove || !isFocused || !platformEnv.isNativeAndroid) {
      return;
    }
    const onBackPress = () => {
      const state = reactNavigation.getState?.();
      if (allowStepBack && state && state.index > 0) {
        return false;
      }
      onRequestExit?.();
      Alert.alert(
        copy.exitConfirm.title,
        copy.exitConfirm.description,
        [
          {
            text: intl.formatMessage({ id: ETranslations.global_quit }),
            style: 'destructive',
            onPress: () => {
              void (async () => {
                defaultLogger.wallet.keylessMigration.flowExitedByUser({
                  stepOrPhase: 'androidBackExit',
                });
                await onConfirm?.();
                isAppExitConfirmed = true;
                navigation.popStack();
                setTimeout(() => {
                  isAppExitConfirmed = false;
                }, 300);
              })();
            },
          },
          {
            text: copy.exitConfirm.continueText,
            style: 'cancel',
          },
        ],
        { cancelable: false },
      );
      return true;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [
    allowStepBack,
    copy.exitConfirm,
    intl,
    isFocused,
    navigation,
    onConfirm,
    onRequestExit,
    reactNavigation,
    shouldPreventRemove,
  ]);

  const handlePreventRemove = useCallback(
    ({
      data,
    }: {
      data: {
        action: INavigationRemoveAction;
      };
    }) => {
      const { action } = data;
      // Always allow in-flow route replacement (e.g. Preview -> Progress).
      if (action.type === 'REPLACE') {
        pendingActionRef.current = { action, useLocalNavigator: true };
        setIsExitConfirmed(true);
        return;
      }

      if (isAppExitConfirmed) {
        pendingActionRef.current = {
          action,
          useLocalNavigator: false,
          closeWholeModal: true,
        };
        setIsExitConfirmed(true);
        return;
      }

      // A prevented back action leaves this route focused while the exit dialog is open.
      onRequestExit?.();
      // Allow fast in-wizard step back (e.g. Step 2 -> Step 1, Step 3 -> Step 2),
      // while still intercepting whole-modal close (Step 1 close or parent modal goBack).
      if (allowStepBack) {
        const state = reactNavigation.getState?.();
        const isInStackStepBack =
          Boolean(state && state.index > 0) &&
          (action.type === 'GO_BACK' || action.type === 'POP') &&
          (!action.target || action.target === state?.key);
        if (isInStackStepBack) {
          if (onStepBack) {
            onStepBack();
            return;
          }
          pendingActionRef.current = { action, useLocalNavigator: true };
          setIsExitConfirmed(true);
          return;
        }
      }

      if (isExitConfirmShowing) {
        return;
      }
      isExitConfirmShowing = true;
      Dialog.show({
        tone: 'warning',
        title: copy.exitConfirm.title,
        description: copy.exitConfirm.description,
        onConfirmText: copy.exitConfirm.continueText,
        onCancelText: intl.formatMessage({ id: ETranslations.global_quit }),
        cancelButtonProps: { variant: 'destructive' },
        disableDrag: true,
        dismissOnOverlayPress: false,
        onCancel: async (close) => {
          try {
            defaultLogger.wallet.keylessMigration.flowExitedByUser({
              stepOrPhase: 'navigationExit',
            });
            await onConfirm?.();
            isExitConfirmShowing = false;
            pendingActionRef.current = { action, useLocalNavigator: false };
            setIsExitConfirmed(true);
          } finally {
            await close?.();
          }
        },
        onClose: () => {
          isExitConfirmShowing = false;
        },
      });
    },
    [
      allowStepBack,
      copy.exitConfirm,
      intl,
      onConfirm,
      onRequestExit,
      onStepBack,
      reactNavigation,
    ],
  );

  usePreventRemove(
    shouldPreventRemove && !isExitConfirmed && isFocused,
    handlePreventRemove,
  );

  return null;
}
