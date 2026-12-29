import { useCallback } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import { IconButton, SizableText, XStack } from '@onekeyhq/components';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import type { IHasId, LinkedDeck } from '@onekeyhq/kit/src/hooks/useLinkedList';
import {
  useSendTxStatusAtom,
  useSignatureConfirmActions,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { showCurrentQueuedTx } from '../../utils/txQueue';

type IProps<T> = {
  taskQueue: LinkedDeck<T & IHasId> | undefined;
};
function TaskQueueController<T>(props: IProps<T>) {
  const { taskQueue } = props;
  const intl = useIntl();
  const { updateUnsignedTxs, updateDecodedTxsInit } =
    useSignatureConfirmActions().current;

  const [sendTxStatus] = useSendTxStatusAtom();

  const handleChangeActiveTask = useCallback(
    (direction: 'prev' | 'next') => {
      if (!taskQueue) {
        return;
      }

      if (direction === 'prev') {
        taskQueue.prev();
      } else {
        taskQueue.next();
      }

      // As when a request is left: the one the queue stands at now is
      // refreshed before it is shown, and the button waits for it.
      void showCurrentQueuedTx({
        unsignedTxQueue: taskQueue as unknown as LinkedDeck<
          IUnsignedTxPro & IHasId
        >,
        updateDecodedTxsInit,
        updateUnsignedTxs,
      });
    },
    [taskQueue, updateDecodedTxsInit, updateUnsignedTxs],
  );

  if (!taskQueue) {
    return null;
  }

  return (
    <XStack
      alignItems="center"
      justifyContent="space-between"
      w="full"
      px="$5"
      py="$3.5"
      mx="$-5"
      borderTopWidth={StyleSheet.hairlineWidth}
      borderBottomWidth={StyleSheet.hairlineWidth}
      borderColor="$borderSubdued"
      backgroundColor="$bgSubdued"
      mb="$4"
    >
      <IconButton
        testID="signature-confirm-icon-btn"
        icon="ChevronLeftSmallSolid"
        size="medium"
        variant="tertiary"
        onPress={() => handleChangeActiveTask('prev')}
        disabled={
          !taskQueue.head ||
          taskQueue.current?.uuid === taskQueue.head.uuid ||
          sendTxStatus.isSubmitting
        }
      />
      <SizableText size="$bodyMdMedium">
        {intl.formatMessage(
          {
            id: ETranslations.global_current_of_total_confirmations,
          },
          {
            current: taskQueue.currentIndex + 1,
            total: taskQueue.size,
          },
        )}
      </SizableText>
      <IconButton
        testID="signature-confirm-icon-btn"
        icon="ChevronRightSmallSolid"
        size="medium"
        variant="tertiary"
        onPress={() => handleChangeActiveTask('next')}
        disabled={
          !taskQueue.tail ||
          taskQueue.current?.uuid === taskQueue.tail.uuid ||
          sendTxStatus.isSubmitting
        }
      />
    </XStack>
  );
}

export default TaskQueueController;
