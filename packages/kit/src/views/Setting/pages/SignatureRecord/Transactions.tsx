import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Empty } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  openExplorerAddressUrl,
  openTransactionDetailsUrl,
} from '@onekeyhq/kit/src/utils/explorerUtils';
import { useEarnTxLabel } from '@onekeyhq/kit/src/views/Staking/hooks/useEarnTxLabel';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { useGetSignatureSections } from './hooks';
import {
  SignatureNativeList,
  useSignatureRowColors,
} from './SignatureNativeList';
import {
  SIGNATURE_ROW_ACTION,
  buildSignedTransactionRows,
} from './signatureRecordRows';

import type { RowActionEvent } from '@onekeyfe/react-native-native-list';

const ListEmptyComponent = ({ onRetry }: { onRetry?: () => void }) => {
  const intl = useIntl();
  return (
    <Empty
      title={intl.formatMessage({
        id: onRetry
          ? ETranslations.global_an_error_occurred
          : ETranslations.settings_no_signed_transactions,
      })}
      description={intl.formatMessage({
        id: onRetry
          ? ETranslations.global_an_error_occurred_desc
          : ETranslations.settings_no_signed_transactions_desc,
      })}
      illustration={onRetry ? undefined : 'Document'}
      buttonProps={
        onRetry
          ? {
              children: intl.formatMessage({ id: ETranslations.global_retry }),
              onPress: onRetry,
              testID: 'signature-transactions-retry',
            }
          : undefined
      }
    />
  );
};

export const Transactions = () => {
  const intl = useIntl();
  const colors = useSignatureRowColors();
  const earnLabel = useEarnTxLabel();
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
    backgroundApiProxy.serviceSignature.getSignedTransactions(params),
  );

  const { rows, itemsByKey } = useMemo(
    () =>
      buildSignedTransactionRows(sections, {
        colors,
        earnLabel,
        translate: (id) => intl.formatMessage({ id }),
      }),
    [sections, colors, earnLabel, intl],
  );

  const onRowAction = useCallback(
    (event: RowActionEvent) => {
      if (event.actionKey !== SIGNATURE_ROW_ACTION.explorer || !event.rowKey)
        return;
      const item = itemsByKey.get(event.rowKey.replace(/:header$/, ''));
      if (!item) return;
      if (item.hash) {
        void openTransactionDetailsUrl({
          networkId: item.network.id,
          txid: item.hash,
        });
      } else {
        void openExplorerAddressUrl({
          networkId: item.network.id,
          address: item.address,
        });
      }
    },
    [itemsByKey],
  );

  return (
    <SignatureNativeList
      testID="signature-transactions-list"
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
