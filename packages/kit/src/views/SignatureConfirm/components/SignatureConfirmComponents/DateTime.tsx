import { useMemo } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  formatDate,
  formatDistanceStrict,
} from '@onekeyhq/shared/src/utils/dateUtils';
import {
  EParseTxDateTimeFormat,
  type IDisplayComponentDateTime,
} from '@onekeyhq/shared/types/signatureConfirm';

import { SignatureConfirmItem } from '../SignatureConfirmItem';

import type { IntlShape } from 'react-intl';

export const MAX_UINT48_STRING = '281474976710655';

export function formatSignatureDateTime({
  component,
  intl,
}: {
  component: Pick<IDisplayComponentDateTime, 'value' | 'format'>;
  intl: IntlShape;
}) {
  const now = new Date();
  const timestamp = new BigNumber(component.value ?? 0);

  if (timestamp.gte(MAX_UINT48_STRING)) {
    return intl.formatMessage({
      id: ETranslations.global_forever,
    });
  }

  let timestampInMs =
    timestamp.toFixed().length <= 10 ? timestamp.times(1000) : timestamp;
  const duration = timestampInMs.minus(new Date().getTime());
  timestampInMs = duration.isGreaterThan(0)
    ? timestampInMs
    : new BigNumber(now.getTime());
  if (component.format === EParseTxDateTimeFormat.Duration) {
    return formatDistanceStrict(new Date(timestampInMs.toNumber()), now);
  }
  return formatDate(new Date(timestampInMs.toNumber()));
}

// The new page says when a request runs out as a date and time to the minute, past or not; one that never runs out says
// so in the row's own word.
export function formatSignatureTimeAsDate({
  value,
  intl,
  neverId,
}: {
  value: number;
  intl: IntlShape;
  neverId: ETranslations;
}) {
  const timestamp = new BigNumber(value ?? 0);
  if (timestamp.gte(MAX_UINT48_STRING)) {
    return intl.formatMessage({ id: neverId });
  }
  const timestampInMs =
    timestamp.toFixed().length <= 10 ? timestamp.times(1000) : timestamp;
  return formatDate(new Date(timestampInMs.toNumber()), { hideSeconds: true });
}

interface IProps {
  component: IDisplayComponentDateTime;
}

function DateTime(props: IProps) {
  const { component } = props;
  const intl = useIntl();

  const formattedDateTime = useMemo(
    () => formatSignatureDateTime({ component, intl }),
    [component, intl],
  );

  return (
    <SignatureConfirmItem>
      <SignatureConfirmItem.Label>{component.label}</SignatureConfirmItem.Label>
      <SignatureConfirmItem.Value>
        {formattedDateTime}
      </SignatureConfirmItem.Value>
    </SignatureConfirmItem>
  );
}

export { DateTime };
