import { Dialog, Input } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  TRADING_VIEW_NATIVE_LAYOUT_NAME_MAX_LENGTH,
  normalizeTradingViewNativeLayoutName,
} from './layoutModel';

import type { IntlShape } from 'react-intl';

export type ITradingViewNativeLayoutUnsavedChoice =
  | 'save'
  | 'discard'
  | 'cancel';

/** Asks what happens to the open layout's unsaved changes before leaving it. */
export function confirmTradingViewNativeLayoutUnsavedChanges({
  intl,
  name,
}: {
  intl: IntlShape;
  name: string;
}) {
  return new Promise<ITradingViewNativeLayoutUnsavedChoice>((resolve) => {
    // Closing the dialog any other way stays on the layout.
    let choice: ITradingViewNativeLayoutUnsavedChoice = 'cancel';
    Dialog.show({
      testID: 'trading-view-native-layout-unsaved-dialog',
      title: intl.formatMessage(
        { id: ETranslations.chart_layout_unsaved_changes__title },
        { name },
      ),
      description: intl.formatMessage({
        id: ETranslations.chart_layout_unsaved_changes__desc,
      }),
      onConfirmText: intl.formatMessage({ id: ETranslations.action_save }),
      onCancelText: intl.formatMessage({
        id: ETranslations.chart_layout_dont_save__action,
      }),
      confirmButtonProps: {
        testID: 'trading-view-native-layout-unsaved-save',
      },
      cancelButtonProps: {
        testID: 'trading-view-native-layout-unsaved-discard',
      },
      onConfirm: () => {
        choice = 'save';
      },
      onCancel: () => {
        choice = 'discard';
      },
      onClose: () => resolve(choice),
    });
  });
}

/** Names a new layout, a copy, or a layout being renamed. */
export function showTradingViewNativeLayoutNameDialog({
  confirmText,
  defaultName,
  intl,
  isNameTaken,
  onSubmit,
  title,
}: {
  confirmText: string;
  defaultName: string;
  intl: IntlShape;
  isNameTaken: (name: string) => boolean;
  onSubmit: (name: string) => Promise<void>;
  title: string;
}) {
  return Dialog.show({
    testID: 'trading-view-native-layout-name-dialog',
    title,
    renderContent: (
      <Dialog.Form formProps={{ values: { name: defaultName } }}>
        <Dialog.FormField
          name="name"
          label={intl.formatMessage({
            id: ETranslations.chart_layout_name__title,
          })}
          rules={{
            validate: (value: string | undefined) => {
              const name = normalizeTradingViewNativeLayoutName(value ?? '');
              if (!name) {
                return intl.formatMessage({
                  id: ETranslations.form_rename_error_empty,
                });
              }
              if (isNameTaken(name)) {
                return intl.formatMessage({
                  id: ETranslations.form_rename_error_exist,
                });
              }
              return true;
            },
          }}
        >
          <Input
            autoFocus
            selectTextOnFocus
            maxLength={TRADING_VIEW_NATIVE_LAYOUT_NAME_MAX_LENGTH}
            testID="trading-view-native-layout-name-input"
          />
        </Dialog.FormField>
      </Dialog.Form>
    ),
    onConfirmText: confirmText,
    confirmButtonProps: {
      testID: 'trading-view-native-layout-name-confirm',
    },
    onConfirm: async ({ getForm }) => {
      const values = getForm()?.getValues() as { name?: string } | undefined;
      await onSubmit(normalizeTradingViewNativeLayoutName(values?.name ?? ''));
    },
  });
}

/** Deleting a layout also deletes its drawings. */
export function confirmTradingViewNativeLayoutDelete({
  intl,
  name,
  onConfirm,
}: {
  intl: IntlShape;
  name: string;
  onConfirm: () => Promise<void>;
}) {
  return Dialog.show({
    testID: 'trading-view-native-layout-delete-dialog',
    tone: 'destructive',
    icon: 'DeleteOutline',
    title: intl.formatMessage({ id: ETranslations.chart_layout_delete__title }),
    description: intl.formatMessage(
      { id: ETranslations.chart_layout_delete__desc },
      { name },
    ),
    onConfirmText: intl.formatMessage({ id: ETranslations.global_delete }),
    confirmButtonProps: {
      variant: 'destructive',
      testID: 'trading-view-native-layout-delete-confirm',
    },
    onConfirm: async () => {
      await onConfirm();
    },
  });
}
