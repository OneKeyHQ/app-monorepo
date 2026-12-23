import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Empty, useClipboard } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { useGetSignatureSections } from './hooks';
import {
  SignatureNativeList,
  useSignatureRowColors,
} from './SignatureNativeList';
import {
  SIGNATURE_ROW_ACTION,
  buildSignedMessageRows,
} from './signatureRecordRows';
import { showSignTextDetailDialog } from './SignTextDetailDialog';

import type { RowActionEvent } from '@onekeyfe/react-native-native-list';

const ListEmptyComponent = ({ onRetry }: { onRetry?: () => void }) => {
  const intl = useIntl();
  return (
    <Empty
      title={intl.formatMessage({
        id: onRetry
          ? ETranslations.global_an_error_occurred
          : ETranslations.settings_no_signed_text,
      })}
      description={intl.formatMessage({
        id: onRetry
          ? ETranslations.global_an_error_occurred_desc
          : ETranslations.settings_no_signed_text_desc,
      })}
      illustration={onRetry ? undefined : 'DocumentGlobe'}
      buttonProps={
        onRetry
          ? {
              children: intl.formatMessage({ id: ETranslations.global_retry }),
              onPress: onRetry,
              testID: 'signature-signed-text-retry',
            }
          : undefined
      }
    />
  );
};

export const SignText = () => {
  const intl = useIntl();
  const colors = useSignatureRowColors();
  const { copyText } = useClipboard();
  const {
    sections,
    isLoading,
    hasMore,
    hasError,
    pageFailures,
    paginationKey,
    onRetry,
    onEndReached,
  } = useGetSignatureSections(async (params) =>
    backgroundApiProxy.serviceSignature.getSignedMessages(params),
  );

  const { rows, itemsByKey } = useMemo(
    () =>
      buildSignedMessageRows(sections, {
        colors,
        translate: (id) => intl.formatMessage({ id }),
      }),
    [sections, colors, intl],
  );

  const onRowAction = useCallback(
    (event: RowActionEvent) => {
      if (!event.rowKey) return;
      const item = itemsByKey.get(
        event.rowKey.replace(/:(header|body|footer)$/, ''),
      );
      if (!item) return;
      if (event.actionKey === SIGNATURE_ROW_ACTION.copy) copyText(item.message);
      else if (event.actionKey === 'press' && event.rowKey.endsWith(':body'))
        showSignTextDetailDialog(item);
    },
    [itemsByKey, copyText],
  );

  return (
    <SignatureNativeList
      testID="signature-signed-text-list"
      rows={rows}
      isLoading={isLoading}
      hasMore={hasMore}
      pageFailures={pageFailures}
      paginationKey={paginationKey}
      empty={<ListEmptyComponent onRetry={hasError ? onRetry : undefined} />}
      onEndReached={onEndReached}
      onRowAction={onRowAction}
    />
  );
};
