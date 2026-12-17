import { useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import { SegmentControl } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import type { IMessagePageReview } from '../pageModel/signatureConfirmMessage';

// A new request or a reopened viewer always starts on the signing input.
// Text and Copy use the same selection, independently of the approval model.
export function useMessageReviewSelection(
  review: IMessagePageReview,
  open = true,
) {
  const intl = useIntl();
  const [rawFor, setRawFor] = useState<IMessagePageReview>();
  useEffect(() => {
    if (!open) setRawFor(undefined);
  }, [open]);
  const raw = open && review.original !== undefined && rawFor === review;
  const selector = useMemo(
    () =>
      review.original !== undefined && open ? (
        <SegmentControl
          exposePressedState
          fullWidth
          value={raw ? 'raw' : 'signed'}
          options={[
            {
              value: 'signed',
              label: intl.formatMessage({
                id: ETranslations.settings_sign_text,
              }),
            },
            {
              value: 'raw',
              label: intl.formatMessage({ id: ETranslations.raw_data__title }),
            },
          ]}
          onChange={(value) => setRawFor(value === 'raw' ? review : undefined)}
        />
      ) : null,
    [intl, open, raw, review],
  );
  return {
    selector,
    text: raw ? (review.original ?? review.text) : review.text,
  };
}
