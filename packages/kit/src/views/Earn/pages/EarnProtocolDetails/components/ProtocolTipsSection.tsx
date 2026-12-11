import { useCallback, useId, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import { Icon, SizableText, XStack, YStack } from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import { EarnText } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IStakeEarnDetail } from '@onekeyhq/shared/types/staking';

import { buildKeyboardPressProps } from '../../../components/desktopHome/earnDesktopPressable';

// A link inside a tip is reached and opened by keyboard on web
const WEB_LINK_PROPS: ISizableTextProps = {
  role: 'link',
  tabIndex: 0,
  focusVisibleStyle: {
    outlineColor: '$focusRing',
    outlineWidth: 2,
    outlineStyle: 'solid',
    outlineOffset: 2,
  },
  onKeyDown: (event) => {
    if (
      (event.key === 'Enter' || event.key === ' ') &&
      event.target === event.currentTarget
    ) {
      event.preventDefault();
      event.currentTarget.click();
    }
  },
};

type IProtocolTips = NonNullable<IStakeEarnDetail['protocolTips']>;
type IProtocolTipItem = IProtocolTips['tips'][number];

// Inline-tip selection (OK-58972): a single tip is shown as-is; with several,
// the first one flagged showDefault wins, falling back to the first entry when
// none is flagged.
function pickInlineTip(tips: IProtocolTipItem[]): IProtocolTipItem {
  return tips.find((tip) => tip.showDefault) ?? tips[0];
}

/**
 * Protocol Tips under the chart, the same card on every layout and platform
 * (doc 3.7, P201, D300): collapsed, the showDefault tip with its title on one
 * line and its text on two; Expand shows every tip in full in place, and
 * Collapse folds them back. New tips start collapsed.
 */
export function ProtocolTipsSection({
  protocolTips,
}: {
  protocolTips?: IProtocolTips;
}) {
  const intl = useIntl();
  const contentId = useId();
  const isWeb = !platformEnv.isNative;
  const tips = useMemo(
    () =>
      (protocolTips?.tips ?? []).filter(
        (tip) => tip.title?.text && tip.description?.text,
      ),
    [protocolTips?.tips],
  );
  const contentKey = JSON.stringify(
    tips.map((tip) => [tip.title?.text, tip.description?.text]),
  );
  const [expansion, setExpansion] = useState({ key: contentKey, open: false });
  if (expansion.key !== contentKey) {
    setExpansion({ key: contentKey, open: false });
  }
  const isExpanded = expansion.key === contentKey && expansion.open;
  const toggleExpanded = useCallback(() => {
    setExpansion((current) => ({
      key: contentKey,
      open: current.key !== contentKey || !current.open,
    }));
  }, [contentKey]);

  if (tips.length === 0) {
    return null;
  }

  const linkProps = isWeb ? WEB_LINK_PROPS : undefined;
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
      <YStack id={isWeb ? contentId : undefined} gap="$1">
        {(isExpanded ? tips : [pickInlineTip(tips)]).map((tip, index) => (
          <YStack key={index} bg="$bgApp" borderRadius="$3" p="$3" gap="$1">
            <EarnText
              text={tip.title}
              size="$bodyMdMedium"
              numberOfLines={isExpanded ? undefined : 1}
              urlTextProps={linkProps}
            />
            <EarnText
              text={tip.description}
              size="$bodyMd"
              color="$textSubdued"
              numberOfLines={isExpanded ? undefined : 2}
              urlTextProps={linkProps}
            />
          </YStack>
        ))}
      </YStack>
    </YStack>
  );
}
