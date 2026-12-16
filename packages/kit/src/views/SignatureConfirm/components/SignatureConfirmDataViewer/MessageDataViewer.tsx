import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { getMessageViewerText } from '../../pageModel/signatureConfirmMessage';
import { SignatureConfirmTestIDs } from '../../testIDs';
import { SignatureConfirmItem } from '../SignatureConfirmItem';

import { DataViewer } from './DataViewer';

import type { ISignatureConfirmMessageSigner } from '../../pageModel/signatureConfirmMessage';

type IProps = {
  unsignedMessage: IUnsignedMessage;
  signer: ISignatureConfirmMessageSigner;
};

function MessageDataViewer(props: IProps) {
  const { unsignedMessage, signer } = props;
  const intl = useIntl();

  const parseMessage = useMemo(
    () => getMessageViewerText(unsignedMessage, signer),
    [unsignedMessage, signer],
  );

  return (
    <SignatureConfirmItem testID={SignatureConfirmTestIDs.MessageDataViewer}>
      <SignatureConfirmItem.Label>
        {intl.formatMessage({ id: ETranslations.dapp_connect_message })}
      </SignatureConfirmItem.Label>
      <DataViewer data={parseMessage} />
    </SignatureConfirmItem>
  );
}

export { MessageDataViewer };
