import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { SizableText, XStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

export function SimpleSideLabel(
  props:
    | { positionSize: string; badge?: boolean }
    | { side: 'B' | 'A'; reduceOnly?: boolean },
) {
  const intl = useIntl();
  const isBuy =
    'positionSize' in props
      ? new BigNumber(props.positionSize).gt(0)
      : props.side === 'B';
  if ('positionSize' in props && props.badge) {
    return (
      <XStack
        w="$4"
        h="$4"
        justifyContent="center"
        alignItems="center"
        bg={isBuy ? '$bgAccent' : '$bgCriticalStrong'}
        borderRadius={2}
        flexShrink={0}
      >
        <SizableText
          accessibilityLabel={intl.formatMessage({
            id: isBuy ? ETranslations.perp_long : ETranslations.perp_short,
          })}
          size="$bodySmMedium"
          color={isBuy ? '$textInverse' : '$textOnColor'}
        >
          {intl.formatMessage({
            id: isBuy
              ? ETranslations.perp_position_b
              : ETranslations.perp_position_s,
          })}
        </SizableText>
      </XStack>
    );
  }

  let id = isBuy ? ETranslations.perp_long : ETranslations.perp_short;
  if ('side' in props && props.reduceOnly) {
    id = isBuy
      ? ETranslations.perp_order_close_short
      : ETranslations.perp_order_close_long;
  }
  return (
    <SizableText
      size="$bodySm"
      color={isBuy ? '$textSuccess' : '$textCritical'}
      numberOfLines={1}
      flexShrink={0}
    >
      {intl.formatMessage({ id })}
    </SizableText>
  );
}
