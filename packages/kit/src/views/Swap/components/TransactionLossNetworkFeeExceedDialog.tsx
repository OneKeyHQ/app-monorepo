import { Dialog, SizableText, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EProtocolOfExchange } from '@onekeyhq/shared/types/swap/types';

import type { IntlShape } from 'react-intl';

export function showNetworkFeeExceedDialog({
  intl,
  review,
  protocol,
  percentage,
  isReviewCurrent,
  onConfirm,
  onCancel,
}: {
  intl: IntlShape;
  review: { isConfirmingNetworkFee: boolean };
  protocol: EProtocolOfExchange;
  percentage: string;
  isReviewCurrent: () => boolean;
  onConfirm: () => void;
  onCancel?: () => void;
}) {
  // The underlying review becomes interactive as soon as the warning starts closing.
  if (review.isConfirmingNetworkFee) return;
  review.isConfirmingNetworkFee = true;
  Dialog.confirm({
    title: intl.formatMessage({
      id: ETranslations.swap_network_cost_dialog_title,
    }),
    description: intl.formatMessage(
      { id: ETranslations.swap_network_cost_dialog_description },
      { number: ` ${percentage}%` },
    ),
    renderContent: (
      <YStack gap="$4">
        <SizableText size="$bodyLg" color="$textSubdued">
          {intl.formatMessage({
            id:
              protocol === EProtocolOfExchange.LIMIT
                ? ETranslations.limit_network_cost_dialog_content
                : ETranslations.swap_network_cost_dialog_content,
          })}
        </SizableText>
      </YStack>
    ),
    onConfirmText: intl.formatMessage({ id: ETranslations.global_continue }),
    // Starting the order during dismissal can stall the warning's exit animation.
    onClose: (extra) => {
      review.isConfirmingNetworkFee = false;
      if (extra?.flag === 'confirm' && isReviewCurrent()) {
        onConfirm();
      } else {
        onCancel?.();
      }
    },
  });
}
