import { Dialog, SizableText, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { IntlShape } from 'react-intl';

// Asks before bare 32-byte hex goes to the search engine. The text has the
// format of a private key and the app cannot tell which it is, so the check
// that stops other credentials becomes a question here. Only Continue is a
// yes: any other way to close the dialog is a no.
export function confirmHex64WebSearch({
  intl,
  text,
}: {
  intl: IntlShape;
  text: string;
}): Promise<boolean> {
  return new Promise((resolve) => {
    let openedAt = Infinity;
    let isClosing = false;
    Dialog.show({
      icon: 'ErrorOutline',
      tone: 'warning',
      title: intl.formatMessage({
        id: ETranslations.universal_search_web_search_confirm__title,
      }),
      description: intl.formatMessage({
        id: ETranslations.universal_search_web_search_confirm__desc,
      }),
      renderContent: (
        <YStack p="$3" bg="$bgSubdued" borderRadius="$3">
          <SizableText
            testID="hex64-web-search-text"
            size="$bodyMd"
            style={
              platformEnv.isNative ? undefined : { wordBreak: 'break-all' }
            }
          >
            {text}
          </SizableText>
        </YStack>
      ),
      onConfirmText: intl.formatMessage({ id: ETranslations.global_continue }),
      onCancelText: intl.formatMessage({ id: ETranslations.global_cancel }),
      // The safe answer is the prominent one, on the side of a usual yes.
      footerProps: { flexDirection: 'row-reverse' },
      confirmButtonProps: {
        testID: 'hex64-web-search-confirm-btn',
        variant: 'secondary',
      },
      cancelButtonProps: {
        testID: 'hex64-web-search-cancel-btn',
        variant: 'primary',
      },
      onOpen: () => {
        openedAt = Date.now();
      },
      onCloseStart: () => {
        isClosing = true;
      },
      // In a low window Continue can lie where the pressed row is, so the
      // second press of a double click would hit it: too early for an answer.
      onConfirm: ({ preventClose }) => {
        if (Date.now() - openedAt < 500) {
          preventClose();
        } else if (platformEnv.isWeb && !isClosing) {
          // Safari opens a tab only shortly after a press, and a wait for the
          // exit animation loses the press. So on web this is the answer.
          resolve(true);
        }
      },
      // After the exit animation: the first press counts, not one during it.
      onClose: (extra) => resolve(extra?.flag === 'confirm'),
    });
  });
}
