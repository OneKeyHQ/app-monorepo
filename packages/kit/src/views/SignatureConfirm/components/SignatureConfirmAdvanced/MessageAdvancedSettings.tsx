import { YStack } from '@onekeyhq/components';
import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import { SignatureConfirmTestIDs } from '../../testIDs';
import { DataViewerTab } from '../SignatureConfirmDataViewer';

import { AdvancedSettings } from './AdvancedSettings';

type IProps = {
  unsignedMessage: IUnsignedMessage;
  messageText: string;
};

function MessageAdvancedSettings({ unsignedMessage, messageText }: IProps) {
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
        <DataViewerTab
          dataGroup={[{ title: 'DATA', data: text ?? '' }]}
          showCopy
        />
      </YStack>
    </AdvancedSettings>
  );
}

export { MessageAdvancedSettings };
