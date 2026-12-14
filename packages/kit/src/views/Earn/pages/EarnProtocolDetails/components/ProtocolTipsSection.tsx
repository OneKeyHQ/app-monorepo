import { useId, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Icon, SizableText, XStack, YStack } from '@onekeyhq/components';
import { EarnText } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IStakeEarnDetail } from '@onekeyhq/shared/types/staking';

import { buildKeyboardPressProps } from '../../../components/desktopHome/earnDesktopPressable';
import {
  PROTOCOL_TIP_WEB_LINK_PROPS,
  ProtocolTipsFold,
  getProtocolTips,
  pickLeadProtocolTip,
  useProtocolTipsExpansion,
} from '../../../components/ProtocolTipsFold';

/**
 * Protocol Tips under the chart, the same card on every layout and platform
 * (doc 3.7, P201, D300): collapsed, the showDefault tip with its title on one
 * line and its text on two; Expand shows every tip in full in place, and
 * Collapse folds them back. New tips start collapsed.
 */
export function ProtocolTipsSection({
  protocolTips,
}: {
  protocolTips?: IStakeEarnDetail['protocolTips'];
}) {
  const intl = useIntl();
  const contentId = useId();
  const isWeb = !platformEnv.isNative;
  const tips = useMemo(() => getProtocolTips(protocolTips), [protocolTips]);
  const { isExpanded, toggle: toggleExpanded } = useProtocolTipsExpansion(tips);

  if (tips.length === 0) {
    return null;
  }

  const linkProps = isWeb ? PROTOCOL_TIP_WEB_LINK_PROPS : undefined;
  return (
    <YStack
      testID="earn-protocol-tips"
      mt="$4"
      mb="$-2"
      p="$1"
      gap="$1"
      bg="$bgSubdued"
      borderRadius="$4"
      borderCurve="continuous"
    >
      <XStack
        testID="earn-protocol-tips-expand"
        role="button"
        aria-expanded={isWeb ? isExpanded : undefined}
        aria-controls={isWeb ? contentId : undefined}
        ai="center"
        jc="space-between"
        px="$3"
        pt="$3"
        pb="$2"
        cursor="pointer"
        onPress={toggleExpanded}
        {...buildKeyboardPressProps(toggleExpanded, 2)}
      >
        <SizableText size="$bodyMdMedium" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.protocol_tips__title })}
        </SizableText>
        <XStack ai="center" gap="$1">
          <SizableText size="$bodyMdMedium" color="$textSubdued">
            {intl.formatMessage({
              id: isExpanded
                ? ETranslations.global_collapse
                : ETranslations.global_expand,
            })}
          </SizableText>
          <Icon
            name={
              isExpanded ? 'ChevronTopSmallOutline' : 'ChevronDownSmallOutline'
            }
            size="$5"
            color="$iconSubdued"
          />
        </XStack>
      </XStack>
      <ProtocolTipsFold tips={tips} isExpanded={isExpanded}>
        {({ tips: shownTips, isWhole }) => (
          <YStack id={isWeb ? contentId : undefined} gap="$1">
            {(isWhole
              ? shownTips
              : [pickLeadProtocolTip(shownTips)].filter(Boolean)
            ).map((tip, index) => (
              <YStack key={index} bg="$bgApp" borderRadius="$3" p="$3" gap="$1">
                <EarnText
                  text={tip.title}
                  size="$bodyMdMedium"
                  numberOfLines={isWhole ? undefined : 1}
                  urlTextProps={linkProps}
                />
                <EarnText
                  text={tip.description}
                  size="$bodyMd"
                  color="$textSubdued"
                  numberOfLines={isWhole ? undefined : 2}
                  urlTextProps={linkProps}
                />
              </YStack>
            ))}
          </YStack>
        )}
      </ProtocolTipsFold>
    </YStack>
  );
}
