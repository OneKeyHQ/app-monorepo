/* cspell:ignore hoverable */
import { useLayoutEffect, useRef } from 'react';

import { useIntl } from 'react-intl';
import { Platform } from 'react-native';

import type { IKeyOfIcons } from '@onekeyhq/components';
import {
  Icon,
  Popover,
  SizableText,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import { useKeylessSunset } from '@onekeyhq/kit/src/components/KeylessWallet/useKeylessSunset';
import { ETranslations } from '@onekeyhq/shared/src/locale';

export const ONEKEY_ID_USAGE_TRACK_ID = 'onekey-id-usage';

// The panel opens 8px below the link and animates in, so leaving the link gets
// more time than the default before the panel closes.
const HOVER_PANEL = { delay: { close: 300 } };

function OneKeyIdUsageItem({
  icon,
  title,
  description,
}: {
  icon: IKeyOfIcons;
  title: string;
  description: string;
}) {
  return (
    <XStack gap="$3" alignItems="flex-start">
      <XStack w="$6" h="$6" alignItems="center" justifyContent="center">
        <Icon name={icon} size="$5" color="$iconSubdued" />
      </XStack>
      <YStack flex={1}>
        <SizableText size="$bodyMdMedium">{title}</SizableText>
        <SizableText size="$bodyMd" color="$textSubdued">
          {description}
        </SizableText>
      </YStack>
    </XStack>
  );
}

// Explains what OneKey ID is for, opened from the login dialog subtitle link.
// Wide web windows anchor a panel to the link element, which a hover can open
// while `hoverable`; native (phones and iPad alike) and narrow web windows
// always use a bottom sheet opened by a press, so nothing depends on
// measuring the inline link on native.
export function OneKeyIdUsagePopover({
  open,
  onOpenChange,
  hoverable,
  webAnchorElement,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hoverable: boolean;
  webAnchorElement?: HTMLElement;
}) {
  const intl = useIntl();
  const { md } = useMedia();
  const { isSunset: isKeylessSunset } = useKeylessSunset();
  const title = intl.formatMessage({
    id: ETranslations.onekey_id_usage__title,
  });
  // The sheet header shows the title; the anchored panel has no header.
  const isAnchoredPanel = Platform.select({ web: !md, default: false });

  // The overlay keeps how it was registered (modal or not) for as long as it
  // is shown, so a window crossing the breakpoint closes the panel; the next
  // press opens it in the new form.
  const wasAnchoredPanelRef = useRef(isAnchoredPanel);
  useLayoutEffect(() => {
    if (wasAnchoredPanelRef.current === isAnchoredPanel) {
      return;
    }
    wasAnchoredPanelRef.current = isAnchoredPanel;
    if (open) {
      onOpenChange(false);
    }
  }, [isAnchoredPanel, onOpenChange, open]);

  return (
    <Popover
      title={title}
      open={open}
      onOpenChange={onOpenChange}
      renderTrigger={null}
      webAnchorElement={webAnchorElement}
      hoverable={hoverable ? HOVER_PANEL : false}
      nativePresentation="sheet"
      placement="bottom-start"
      renderContent={
        <YStack
          testID="onekey-id-usage-content"
          p="$5"
          pt={isAnchoredPanel ? '$5' : '$0'}
          gap="$4"
        >
          {isAnchoredPanel ? (
            <SizableText size="$headingMd">{title}</SizableText>
          ) : null}
          {isKeylessSunset ? null : (
            <OneKeyIdUsageItem
              icon="CloudOutline"
              title={intl.formatMessage({ id: ETranslations.keyless_wallet })}
              description={intl.formatMessage({
                id: ETranslations.onekey_id_usage_keyless__desc,
              })}
            />
          )}
          <OneKeyIdUsageItem
            icon="PrimeOutline"
            title={intl.formatMessage({ id: ETranslations.global_prime })}
            description={intl.formatMessage({
              id: ETranslations.onekey_id_usage_prime__desc,
            })}
          />
          <OneKeyIdUsageItem
            icon="GiftOutline"
            title={intl.formatMessage({
              id: ETranslations.id_refer_a_friend,
            })}
            description={intl.formatMessage({
              id: ETranslations.onekey_id_usage_referral__desc,
            })}
          />
        </YStack>
      }
    />
  );
}
