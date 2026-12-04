import { useCallback, useId, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Dialog,
  Divider,
  Icon,
  SizableText,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import { useDialogInstance } from '@onekeyhq/components/src/composite/Dialog/hooks';
import { EarnText } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IStakeEarnDetail } from '@onekeyhq/shared/types/staking';

import { buildKeyboardPressProps } from '../../../components/desktopHome/earnDesktopPressable';

// Same caps the protocol intro dialog uses, so every Earn dialog scrolls at the
// same height instead of growing until the sheet swallows the screen.
const DIALOG_CONTENT_MAX_HEIGHT = 512;
const COMPACT_DIALOG_CONTENT_HEIGHT = 260;
const DESKTOP_LINK_PROPS: ISizableTextProps = {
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

function ProtocolTipRow({
  tip,
  onBeforeOpenUrl,
}: {
  tip: IProtocolTipItem;
  onBeforeOpenUrl?: () => Promise<void>;
}) {
  return (
    <YStack gap="$1">
      <EarnText
        text={tip.title}
        size="$bodyMdMedium"
        onBeforeOpenUrl={onBeforeOpenUrl}
      />
      <EarnText
        text={tip.description}
        size="$bodyMd"
        color="$textSubdued"
        onBeforeOpenUrl={onBeforeOpenUrl}
      />
    </YStack>
  );
}

// The dialog has to get out of the way before a link opens: an <urlInApp> link
// pushes the in-app browser onto the navigation modal stack while this dialog
// renders in its own overlay, so it would otherwise still be sitting there when
// the user comes back from the page — and on native it keeps the sheet stacked
// under the browser the whole time.
function ProtocolTipsDialogContent({ tips }: { tips: IProtocolTipItem[] }) {
  const dialogInstance = useDialogInstance();
  const { md } = useMedia();
  // Await the dismissal: the in-app browser is pushed onto the navigation modal
  // stack while this dialog lives in its own overlay, so opening it mid-exit
  // leaves the two animating over each other (and the dialog waiting behind the
  // page when the user comes back).
  const handleBeforeOpenUrl = useCallback(async () => {
    await dialogInstance.close();
  }, [dialogInstance]);

  return (
    <Dialog.ScrollView
      height={md ? COMPACT_DIALOG_CONTENT_HEIGHT : undefined}
      maxHeight={md ? undefined : DIALOG_CONTENT_MAX_HEIGHT}
      nestedScrollEnabled
    >
      <YStack gap="$4" pb="$2">
        {tips.map((tip, index) => (
          <YStack key={index} gap="$4">
            {index > 0 ? <Divider /> : null}
            <ProtocolTipRow tip={tip} onBeforeOpenUrl={handleBeforeOpenUrl} />
          </YStack>
        ))}
      </YStack>
    </Dialog.ScrollView>
  );
}

export function ProtocolTipsSection({
  protocolTips,
  filled = false,
}: {
  protocolTips?: IProtocolTips;
  // The wide details page uses a filled card; desktop expands it in place.
  // Other layouts retain their existing View all dialog.
  filled?: boolean;
}) {
  const intl = useIntl();
  const contentId = useId();
  // Heading for both the card and the dialog (design: figma 24951-53676).
  const protocolTipsHeader = intl.formatMessage({
    id: ETranslations.protocol_tips__title,
  });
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

  const handleViewAll = useCallback(() => {
    Dialog.show({
      title: protocolTipsHeader,
      showFooter: false,
      renderContent: <ProtocolTipsDialogContent tips={tips} />,
      disableDrag: platformEnv.isRuntimeBrowser,
      // The body scrolls; only the grabber and the title drag the sheet away,
      // so scrolling the tips never moves the sheet itself (OK-62949, the
      // same conflict as OK-61140).
      sheetDragArea: 'header',
    });
  }, [protocolTipsHeader, tips]);

  if (tips.length === 0) {
    return null;
  }

  const inlineTip = pickInlineTip(tips);
  const hasMore = tips.length > 1;

  if (filled && platformEnv.isDesktop) {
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
          aria-expanded={isExpanded}
          aria-controls={contentId}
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
            {protocolTipsHeader}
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
                isExpanded
                  ? 'ChevronTopSmallOutline'
                  : 'ChevronDownSmallOutline'
              }
              size="$5"
              color="$iconSubdued"
            />
          </XStack>
        </XStack>
        <YStack id={contentId} gap="$1">
          {(isExpanded ? tips : [inlineTip]).map((tip, index) => (
            <YStack key={index} bg="$bgApp" borderRadius="$3" p="$3" gap="$1">
              <EarnText
                text={tip.title}
                size="$bodyMdMedium"
                numberOfLines={isExpanded ? undefined : 1}
                urlTextProps={DESKTOP_LINK_PROPS}
              />
              <EarnText
                text={tip.description}
                size="$bodyMd"
                color="$textSubdued"
                numberOfLines={isExpanded ? undefined : 2}
                urlTextProps={DESKTOP_LINK_PROPS}
              />
            </YStack>
          ))}
        </YStack>
      </YStack>
    );
  }

  if (filled) {
    return (
      <YStack
        testID="earn-protocol-tips"
        mt="$4"
        mb="$-2"
        px="$4"
        py="$3"
        gap="$2"
        bg="$bgSubdued"
        borderRadius="$3"
        borderCurve="continuous"
      >
        <XStack ai="center" jc="space-between" gap="$3">
          <SizableText size="$bodySmMedium" color="$textSubdued">
            {protocolTipsHeader}
          </SizableText>
          {hasMore ? (
            <SizableText
              testID="earn-protocol-tips-view-all"
              role="button"
              size="$bodySmMedium"
              color="$textInfo"
              cursor="pointer"
              userSelect="none"
              hoverStyle={{ opacity: 0.8 }}
              pressStyle={{ opacity: 0.7 }}
              onPress={handleViewAll}
            >
              {intl.formatMessage({ id: ETranslations.tray_view_all })}
            </SizableText>
          ) : null}
        </XStack>
        <YStack gap="$0.5">
          <EarnText
            text={inlineTip.title}
            size="$bodyMdMedium"
            numberOfLines={1}
          />
          <EarnText
            text={inlineTip.description}
            size="$bodyMd"
            color="$textSubdued"
            numberOfLines={2}
          />
        </YStack>
      </YStack>
    );
  }

  // Card under the chart (per design): rounded outlined card on the page
  // background, with only the heading strip on the subdued fill and the body
  // on the plain one — the inline tip plus a centered blue "View all".
  // Spacing: the parent container has no gap, so $4 is added above; below, the
  // outer section's $8 gap is pulled back to 24px with -$2 to match the
  // design's card spacing.
  return (
    <YStack
      mt="$4"
      mb="$-2"
      bg="$bg"
      borderWidth={StyleSheet.hairlineWidth}
      borderColor="$borderSubdued"
      borderRadius="$3"
      overflow="hidden"
    >
      <YStack bg="$bgSubdued" px="$4" py="$2">
        <SizableText size="$bodyMdMedium" textAlign="center">
          {protocolTipsHeader}
        </SizableText>
      </YStack>
      <YStack px="$4" py="$3" gap="$2">
        {/* Same EarnText the "View all" dialog uses. Passing `.text` straight
            to SizableText printed the dashboard's <bold>/<url>/<red> markup
            verbatim and left links dead, and dropped the IEarnText color and
            size, so the card and the dialog disagreed on the same data. */}
        <YStack gap="$0.5">
          <EarnText
            text={inlineTip.title}
            size="$bodyMdMedium"
            numberOfLines={1}
          />
          <EarnText
            text={inlineTip.description}
            size="$bodyMd"
            color="$textSubdued"
            numberOfLines={2}
          />
        </YStack>
        {hasMore ? (
          <SizableText
            testID="earn-protocol-tips-view-all"
            role="button"
            size="$bodyMdMedium"
            color="$textInfo"
            textAlign="center"
            cursor="pointer"
            userSelect="none"
            pressStyle={{ opacity: 0.7 }}
            onPress={handleViewAll}
          >
            {intl.formatMessage({ id: ETranslations.tray_view_all })}
          </SizableText>
        ) : null}
      </YStack>
    </YStack>
  );
}
