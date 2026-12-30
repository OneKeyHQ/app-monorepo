import { useCallback, useEffect, useRef } from 'react';

import { useIntl } from 'react-intl';
import { Alert, BackHandler } from 'react-native';

import { Dialog, usePreventRemove } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EModalFirmwareUpdateRoutes,
  IModalFirmwareUpdateParamList,
} from '@onekeyhq/shared/src/routes';

import useAppNavigation from '../../../hooks/useAppNavigation';
import { useAppRoute } from '../../../hooks/useAppRoute';
import {
  releaseFirmwareUpdateWorkflowPage,
  retainFirmwareUpdateWorkflowPage,
} from '../firmwareUpdateWorkflowLifetime';

import { useFirmwareUpdateActions } from './useFirmwareUpdateActions';

let isNavExitConfirmShow = false;

export function useModalExitPrevent({
  title,
  message,
  shouldPreventRemove = true,
  onConfirm,
  onConfirmText,
  onCancelText,
  shouldRemoveOnConfirm = true,
}: {
  title: string;
  message: string;
  shouldPreventRemove?: boolean;
  onConfirm?: () => void;
  onConfirmText?: string;
  onCancelText?: string;
  shouldRemoveOnConfirm?: boolean;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const navPreventRemoveCallback = useCallback(
    ({
      data,
    }: {
      data: {
        action: Readonly<{
          type: string;
          payload?: object | undefined;
          source?: string | undefined;
          target?: string | undefined;
        }>;
      };
    }) => {
      if (isNavExitConfirmShow) {
        return;
      }
      isNavExitConfirmShow = true;
      Dialog.show({
        title,
        description: message,
        onConfirmText:
          onConfirmText ||
          intl.formatMessage({ id: ETranslations.global_quit }),
        onConfirm: () => {
          if (shouldRemoveOnConfirm) {
            navigation.dispatch(data.action);
          }
          onConfirm?.();
        },
        onCancelText:
          onCancelText ||
          intl.formatMessage({ id: ETranslations.global_cancel }),
        onClose: () => {
          isNavExitConfirmShow = false;
        },
      });
    },
    [
      message,
      navigation,
      title,
      intl,
      onConfirm,
      onConfirmText,
      onCancelText,
      shouldRemoveOnConfirm,
    ],
  );
  usePreventRemove(shouldPreventRemove, navPreventRemoveCallback);
}

export function useAppExitPrevent({
  message,
  title,
  shouldPreventExitOnAndroid = true,
}: {
  message: string;
  title: string;
  shouldPreventExitOnAndroid?: boolean;
}) {
  const intl = useIntl();
  // Prevents web page refresh/exit
  useEffect(() => {
    if (platformEnv.isRuntimeBrowser && !platformEnv.isExtensionUiPopup) {
      const fn = (event: BeforeUnloadEvent) => {
        event.preventDefault();
        event.returnValue = true;
        return message;
      };
      window.addEventListener('beforeunload', fn);
      return () => {
        window.removeEventListener('beforeunload', fn);
      };
    }
  }, [message]);

  // Prevent Android exit
  // https://reactnavigation.org/docs/7.x/preventing-going-back
  useEffect(() => {
    if (!shouldPreventExitOnAndroid) {
      return;
    }
    const onBackPress = () => {
      Alert.alert(
        title,
        message,
        [
          {
            text: intl.formatMessage({ id: ETranslations.global_cancel }),
            onPress: () => {
              // Do nothing
            },
            style: 'cancel',
          },
          {
            text: intl.formatMessage({ id: ETranslations.global_quit }),
            onPress: () => BackHandler.exitApp(),
          },
        ],
        { cancelable: false },
      );

      return true;
    };

    const backHandler = BackHandler.addEventListener(
      'hardwareBackPress',
      onBackPress,
    );

    return () => backHandler.remove();
  }, [message, title, intl, shouldPreventExitOnAndroid]);

  // Prevent Desktop exit
  // TODO
}

export function useFirmwareUpdateWorkflowLifetime({
  onReallyLeave,
}: {
  onReallyLeave?: () => void | Promise<void>;
} = {}) {
  const onReallyLeaveRef = useRef(onReallyLeave);
  onReallyLeaveRef.current = onReallyLeave;

  useEffect(() => {
    retainFirmwareUpdateWorkflowPage();
    return () => {
      releaseFirmwareUpdateWorkflowPage(() => onReallyLeaveRef.current?.());
    };
  }, []);
}

export function useExtensionUpdatingFromExpandTab() {
  const route = useAppRoute<
    IModalFirmwareUpdateParamList,
    EModalFirmwareUpdateRoutes.ChangeLog
  >();
  const actions = useFirmwareUpdateActions();

  useEffect(() => {
    if (platformEnv.isExtensionUiPopup || platformEnv.isExtensionUiSidePanel) {
      void actions.openChangeLogOfExtension(route.params);
      window.close();
    }
  }, [actions, route.params]);
}
