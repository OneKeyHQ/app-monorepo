import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { getMessageViewerText } from '../../pageModel/signatureConfirmMessage';
import { SignatureConfirmTestIDs } from '../../testIDs';
import { SignatureConfirmItem } from '../SignatureConfirmItem';

import { DataViewer } from './DataViewer';

type IProps = {
  unsignedMessage: IUnsignedMessage;
  networkId: string;
  accountId: string;
};

function MessageDataViewer(props: IProps) {
  const { unsignedMessage, networkId, accountId } = props;
  const intl = useIntl();

  const parseMessage = useMemo(
    () => getMessageViewerText(unsignedMessage, { networkId, accountId }),
    [unsignedMessage, networkId, accountId],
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
