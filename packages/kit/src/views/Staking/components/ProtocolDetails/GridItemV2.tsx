import { Icon, Notice, XStack, YStack } from '@onekeyhq/components';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import type {
  IEarnActionIcon,
  IEarnText,
  IEarnTooltip,
} from '@onekeyhq/shared/types/staking';

import { DottedUnderlineText } from './DottedUnderline';
import { EarnActionIcon } from './EarnActionIcon';
import { EarnText } from './EarnText';
import { EarnTooltip } from './EarnTooltip';

export function GridItem({
  title,
  description,
  descriptionComponent,
  actionIcon,
  tooltip,
  tooltipTrigger = 'icon',
  type = 'default',
}: {
  title: IEarnText;
  description?: IEarnText;
  descriptionComponent?: React.ReactNode;
  tooltip?: IEarnTooltip;
  /** how the tooltip opens: an info icon, or the title marked with a dotted rule (phone) */
  tooltipTrigger?: 'icon' | 'title';
  actionIcon?: IEarnActionIcon;
  type?: 'default' | 'info' | 'alert';
}) {
  if (type === 'info') {
    return (
      <Notice
        type="info"
        m="$3"
        flex={1}
        renderTitle={() => {
          return <EarnText text={title} size="$bodyMdMedium" />;
        }}
        description={description?.text}
        descriptionComponent={descriptionComponent}
      />
    );
  }

  if (type === 'alert') {
    return (
      <Notice
        type="critical"
        m="$3"
        flex={1}
        renderTitle={() => {
          return <EarnText text={title} size="$bodyMdMedium" />;
        }}
        description={description?.text}
        descriptionComponent={descriptionComponent}
      />
    );
  }
  const isLinkAction = actionIcon?.type === 'link';

  return (
    <YStack
      p="$3"
      flexBasis="50%"
      $gtMd={{
        flexBasis: '33.33%',
      }}
    >
      {/* 8 px between the label and the value, as the D and P vault
          pages draw a cell */}
      {tooltip && tooltipTrigger === 'title' ? (
        <XStack mb="$2">
          <EarnTooltip
            title={title.text}
            tooltip={tooltip}
            renderTrigger={
              <DottedUnderlineText size="$bodyMd" color="$textSubdued">
                {title.text}
              </DottedUnderlineText>
            }
          />
        </XStack>
      ) : (
        <XStack gap="$1" mb="$2">
          <EarnText text={title} size="$bodyMd" color="$textSubdued" />
          <EarnTooltip title={title.text} tooltip={tooltip} />
        </XStack>
      )}
      <XStack gap="$1" alignItems="center">
        {/* flexShrink lets long values (e.g. Morpho vault names) wrap inside
            this grid cell instead of overflowing into the neighbor column. */}
        {isLinkAction ? (
          <XStack
            gap="$1"
            alignItems="center"
            cursor="pointer"
            flexShrink={1}
            onPress={() => openUrlExternal(actionIcon?.data?.link)}
          >
            <EarnText text={description} size="$bodyLgMedium" flexShrink={1} />
            {descriptionComponent ?? null}
            <Icon name="OpenOutline" size="$4.5" color="$iconSubdued" />
          </XStack>
        ) : (
          <>
            <EarnText text={description} size="$bodyLgMedium" flexShrink={1} />
            {descriptionComponent ?? null}
            <EarnActionIcon title={title.text} actionIcon={actionIcon} />
          </>
        )}
      </XStack>
    </YStack>
  );
}
