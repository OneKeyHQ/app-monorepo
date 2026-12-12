import { useCallback, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Icon,
  Popover,
  SizableText,
  Stack,
  XStack,
  runAfterActionListClose,
  usePopoverContext,
} from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import { FormatHyperlinkText } from '@onekeyhq/kit/src/components/HyperlinkText';
import { useHelpLink } from '@onekeyhq/kit/src/hooks/useHelpLink';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

function SwapServiceFeePopoverContent({ content }: { content: string }) {
  const { closePopover } = usePopoverContext();
  const handleAction = useCallback(
    (url: string) => {
      void runAfterActionListClose(
        () => closePopover?.(),
        () => openUrlExternal(url),
        { waitForAnimation: false },
      );
    },
    [closePopover],
  );

  return (
    <Stack p="$4">
      <FormatHyperlinkText
        autoExecuteParsedAction={false}
        onAction={handleAction}
        size="$bodyMd"
        color="$textSubdued"
        urlTextProps={{
          color: '$textInfo',
        }}
        underlineTextProps={{
          color: '$textInfo',
        }}
      >
        {content}
      </FormatHyperlinkText>
    </Stack>
  );
}

// The title and its info icon as one target, in the default cursor; hovering
// darkens both, so the title reads as part of what opens the fee info
function SwapServiceFeeTitleTrigger({
  title,
  titleProps,
  onPress,
}: {
  title: string;
  titleProps?: ISizableTextProps;
  onPress?: () => void;
}) {
  const [isHovered, setIsHovered] = useState(false);
  return (
    <XStack
      alignItems="center"
      gap="$1"
      userSelect="none"
      cursor="default"
      onPress={onPress}
      onHoverIn={() => setIsHovered(true)}
      onHoverOut={() => setIsHovered(false)}
    >
      <SizableText
        size="$bodyMd"
        color="$textSubdued"
        {...titleProps}
        {...(isHovered ? { color: '$text' } : null)}
      >
        {title}
      </SizableText>
      <Icon
        name="InfoCircleOutline"
        size="$3.5"
        color={isHovered ? '$icon' : '$iconSubdued'}
      />
    </XStack>
  );
}

export function SwapServiceFeeOverview({
  title,
  titleProps,
}: {
  percentageFee?: number;
  percentOriginFee?: number;
  // When set, the title is part of the trigger, so the whole label opens
  // the fee info rather than only its icon
  title?: string;
  titleProps?: ISizableTextProps;
}) {
  const intl = useIntl();
  const onekeyFeeHelpLink = useHelpLink({
    path: 'articles/13988593',
  });
  const content = `${intl.formatMessage({
    id: ETranslations.provider_popover_onekey_fee_content_nofee,
  })} <url>${onekeyFeeHelpLink}<underline>${intl.formatMessage({
    id: ETranslations.trade_incognito_read_more,
  })}</underline></url>`;
  return (
    <Popover
      title={intl.formatMessage({
        id: ETranslations.provider_ios_popover_onekey_fee,
      })}
      renderTrigger={
        title ? (
          <SwapServiceFeeTitleTrigger title={title} titleProps={titleProps} />
        ) : (
          <Icon
            name="InfoCircleOutline"
            size="$3.5"
            cursor="pointer"
            color="$iconSubdued"
          />
        )
      }
      renderContent={<SwapServiceFeePopoverContent content={content} />}
    />
  );
}
