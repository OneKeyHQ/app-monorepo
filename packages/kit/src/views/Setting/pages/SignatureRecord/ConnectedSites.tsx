import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Empty } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { useGetSignatureSections } from './hooks';
import {
  SignatureNativeList,
  useSignatureRowColors,
} from './SignatureNativeList';
import { buildConnectedSiteRows } from './signatureRecordRows';

const ListEmptyComponent = ({ onRetry }: { onRetry?: () => void }) => {
  const intl = useIntl();
  return (
    <Empty
      title={intl.formatMessage({
        id: onRetry
          ? ETranslations.global_an_error_occurred
          : ETranslations.settings_no_connected_sites,
      })}
      description={intl.formatMessage({
        id: onRetry
          ? ETranslations.global_an_error_occurred_desc
          : ETranslations.settings_no_connected_sites_desc,
      })}
      illustration={onRetry ? undefined : 'DocumentGlobeCenter'}
      buttonProps={
        onRetry
          ? {
              children: intl.formatMessage({ id: ETranslations.global_retry }),
              onPress: onRetry,
              testID: 'signature-connected-sites-retry',
            }
          : undefined
      }
    />
  );
};

const noop = () => undefined;

export const ConnectedSites = () => {
  const colors = useSignatureRowColors();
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
    backgroundApiProxy.serviceSignature.getConnectedSites(params),
  );

  const { rows } = useMemo(
    () => buildConnectedSiteRows(sections, { colors }),
    [sections, colors],
  );

  return (
    <SignatureNativeList
      testID="signature-connected-sites-list"
      rows={rows}
      isLoading={isLoading}
      hasMore={hasMore}
      pageFailures={pageFailures}
      paginationKey={paginationKey}
      empty={<ListEmptyComponent onRetry={hasError ? onRetry : undefined} />}
      onEndReached={onEndReached}
      onRowAction={noop}
    />
  );
};
