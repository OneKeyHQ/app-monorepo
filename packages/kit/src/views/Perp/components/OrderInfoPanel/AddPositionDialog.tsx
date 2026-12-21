import { Dialog } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { PerpsAccountSelectorProviderMirror } from '../../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../PerpsProviderMirror';
import { PERP_KEYBOARD_AWARE_DIALOG_CONTENT_CONTAINER_PROPS } from '../PerpDialogLayout';
import { PerpKeyboardAwareDialogContent } from '../PerpKeyboardAwareDialogContent';

import AddPositionForm, { type IAddPositionParams } from './AddPositionModal';

import type { IntlShape } from 'react-intl';

export function showAddPositionDialog({
  coin,
  isBuy,
  accountAddress,
  intl,
}: IAddPositionParams & {
  intl: IntlShape;
}) {
  // Keep the sheet above the tab bar when the inline keypad expands.
  const dialogInstance = Dialog.show({
    title: intl.formatMessage({
      id: ETranslations.add_position__title,
    }),
    disableDrag: true,
    iosSheetWithInlineKeyboard: true,
    renderContent: (
      <PerpsAccountSelectorProviderMirror>
        <PerpsProviderMirror>
          <PerpKeyboardAwareDialogContent>
            <AddPositionForm
              coin={coin}
              isBuy={isBuy}
              accountAddress={accountAddress}
              onClose={() => dialogInstance.close()}
            />
          </PerpKeyboardAwareDialogContent>
        </PerpsProviderMirror>
      </PerpsAccountSelectorProviderMirror>
    ),
    contentContainerProps: PERP_KEYBOARD_AWARE_DIALOG_CONTENT_CONTAINER_PROPS,
    showFooter: false,
  });
  return dialogInstance;
}
