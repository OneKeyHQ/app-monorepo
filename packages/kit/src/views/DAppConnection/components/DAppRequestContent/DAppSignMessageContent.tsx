import { useCallback, useMemo, useState } from 'react';

import * as ethUtils from 'ethereumjs-util';
import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  SizableText,
  TextAreaInput,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { parsePrimaryType } from '@onekeyhq/shared/src/signMessage';
import {
  EMessageTypesAptos,
  EMessageTypesBtc,
  EMessageTypesCommon,
  EMessageTypesEth,
  EMessageTypesSolana,
} from '@onekeyhq/shared/types/message';

import { useMessageReviewSelection } from '../../../SignatureConfirm/hooks/useMessageReviewSelection';
import {
  getMessagePageReview,
  getMessageViewerText,
} from '../../../SignatureConfirm/pageModel/signatureConfirmMessage';
import { DAppConnectionTestIDs } from '../../testIDs';

import type { ISignatureConfirmMessageSigner } from '../../../SignatureConfirm/pageModel/signatureConfirmMessage';

type ITypedDataV1 = {
  type: string;
  name: string;
  value: string;
};

function DAppSignMessageContent({
  unsignedMessage,
  originalUnsignedMessage,
  signer,
}: {
  originalUnsignedMessage: IUnsignedMessage;
  unsignedMessage: IUnsignedMessage;
  signer: ISignatureConfirmMessageSigner;
}) {
  const intl = useIntl();
  const [showRawMessage, setShowRawMessage] = useState(false);

  const parseMessage = useMemo(() => {
    const { message, type, payload } = unsignedMessage;

    switch (type) {
      case EMessageTypesBtc.ECDSA:
      case EMessageTypesBtc.BIP322_SIMPLE:
      case EMessageTypesEth.ETH_SIGN:
      case EMessageTypesCommon.SIMPLE_SIGN: {
        return message;
      }

      case EMessageTypesSolana.SIGN_OFFCHAIN_MESSAGE: {
        // Version 1 carries the UTF-8 body verbatim, so it is already displayable.
        // Version 0 keeps the shared path below.
        if (payload?.version === 1) {
          return message;
        }
        try {
          const buffer = ethUtils.toBuffer(message);
          return buffer.toString('utf8');
        } catch (e) {
          console.error('Failed to parse personal sign message: ', e);
          return message;
        }
      }

      case EMessageTypesEth.PERSONAL_SIGN:
      case EMessageTypesCommon.SIGN_MESSAGE: {
        try {
          const buffer = ethUtils.toBuffer(message);
          return buffer.toString('utf8');
        } catch (e) {
          console.error('Failed to parse personal sign message: ', e);
          return message;
        }
      }

      case EMessageTypesCommon.HEX_MESSAGE: {
        return Buffer.from(message, 'hex').toString('utf8');
      }

      case EMessageTypesAptos.SIGN_MESSAGE: {
        return payload?.message ?? message;
      }

      case EMessageTypesAptos.SIGN_IN: {
        return payload?.message ?? message;
      }

      case EMessageTypesEth.TYPED_DATA_V1: {
        let messageObject = JSON.parse(message) ?? {};
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        messageObject = messageObject.message ?? messageObject;
        if (Array.isArray(messageObject)) {
          const v1Message: ITypedDataV1[] = messageObject;
          messageObject = v1Message.reduce(
            (acc, cur) => {
              acc[cur.name] = cur.value;
              return acc;
            },
            {} as Record<string, string>,
          );
        }
        return JSON.stringify(messageObject, null, 2);
      }

      case EMessageTypesEth.TYPED_DATA_V3:
      case EMessageTypesEth.TYPED_DATA_V4: {
        return getMessageViewerText(unsignedMessage, signer);
      }

      default: {
        return message;
      }
    }
  }, [unsignedMessage, signer]);

  const review = useMemo(() => {
    const { type, message } = unsignedMessage;
    if (
      type === EMessageTypesEth.TYPED_DATA_V1 ||
      type === EMessageTypesEth.TYPED_DATA_V3 ||
      type === EMessageTypesEth.TYPED_DATA_V4
    )
      return getMessagePageReview(
        unsignedMessage,
        signer,
        originalUnsignedMessage,
      );
    return { text: message };
  }, [unsignedMessage, signer, originalUnsignedMessage]);
  const { selector, text } = useMessageReviewSelection(review, showRawMessage);
  const renderRawMessage = useCallback(() => {
    const { type } = unsignedMessage;
    if (
      type === EMessageTypesBtc.ECDSA ||
      type === EMessageTypesBtc.BIP322_SIMPLE ||
      type === EMessageTypesEth.ETH_SIGN ||
      type === EMessageTypesCommon.SIMPLE_SIGN
    ) {
      return null;
    }

    return (
      <YStack gap="$2">
        <Button
          variant="secondary"
          testID={DAppConnectionTestIDs.SignMessageToggleRaw}
          onPress={() => setShowRawMessage(!showRawMessage)}
        >
          {showRawMessage
            ? intl.formatMessage({
                id: ETranslations.dapp_connect_hide_full_message,
              })
            : intl.formatMessage({
                id: ETranslations.dapp_connect_view_full_message,
              })}
        </Button>
        {selector}
        {showRawMessage ? (
          <TextAreaInput editable={false} numberOfLines={11} value={text} />
        ) : null}
      </YStack>
    );
  }, [intl, unsignedMessage, selector, text, showRawMessage]);

  const primaryType = usePromiseResult(
    async () => parsePrimaryType({ unsignedMessage }),
    [unsignedMessage],
  );

  return (
    <YStack
      justifyContent="center"
      testID={DAppConnectionTestIDs.SignMessageContent}
    >
      <XStack alignItems="center" justifyContent="space-between">
        <SizableText color="$text" size="$headingMd" mb="$2">
          {intl.formatMessage({ id: ETranslations.dapp_connect_message })}
        </SizableText>
        {primaryType.result ? (
          <Badge badgeType="info" badgeSize="sm">
            {primaryType.result}
          </Badge>
        ) : null}
      </XStack>
      <YStack gap="$2">
        <TextAreaInput
          value={parseMessage}
          editable={false}
          numberOfLines={11}
        />
        {renderRawMessage()}
      </YStack>
    </YStack>
  );
}

export { DAppSignMessageContent };
