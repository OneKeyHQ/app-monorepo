import { YStack } from '@onekeyhq/components';
import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import { useMessageReviewSelection } from '../../hooks/useMessageReviewSelection';
import { SignatureConfirmTestIDs } from '../../testIDs';
import { DataViewerTab } from '../SignatureConfirmDataViewer';

import { AdvancedSettings } from './AdvancedSettings';

import type { IMessagePageReview } from '../../pageModel/signatureConfirmMessage';

type IProps = {
  unsignedMessage: IUnsignedMessage;
  review: IMessagePageReview;
};

function MessageAdvancedSettings({ unsignedMessage, review }: IProps) {
  const { selector, text: messageText } = useMessageReviewSelection(review);
  const { type, message } = unsignedMessage;
  const text =
    type === EMessageTypesEth.TYPED_DATA_V1 ||
    type === EMessageTypesEth.TYPED_DATA_V3 ||
    type === EMessageTypesEth.TYPED_DATA_V4
      ? messageText
      : message;
  return (
    <AdvancedSettings testID={SignatureConfirmTestIDs.MessageAdvancedSettings}>
      <YStack gap="$5">
        {selector}
        <DataViewerTab
          showEmptyData
          dataGroup={[{ title: 'DATA', data: text ?? '' }]}
          showCopy
        />
      </YStack>
    </AdvancedSettings>
  );
}

export { MessageAdvancedSettings };
