// cspell:words tokenholder
import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  Dialog,
  Icon,
  IconButton,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import type { IMarketStockTokenholderProtection } from '@onekeyhq/shared/types/marketV2';

import { normalizeStockTokenholderProtections } from './protections';

import type { IntlShape } from 'react-intl';

export {
  hasStockTokenholderProtections,
  normalizeStockTokenholderProtections,
} from './protections';

const PRESSABLE_HOVER_STYLE = { opacity: 0.8 } as const;
const BUTTON_ACTIVATION_KEYS = ['Enter', ' '] as const;
const LINK_ACTIVATION_KEYS = ['Enter'] as const;

interface IKeyboardActivationEvent {
  key: string;
  target?: unknown;
  currentTarget?: unknown;
  preventDefault: () => void;
}

function getWebKeyboardActivationProps(
  onActivate: () => void,
  keys: readonly string[],
) {
  if (!platformEnv.isRuntimeBrowser) {
    return undefined;
  }
  return {
    tabIndex: 0,
    onKeyDown: (event: IKeyboardActivationEvent) => {
      if (event.target !== event.currentTarget) {
        return;
      }
      if (keys.includes(event.key)) {
        event.preventDefault();
        onActivate();
      }
    },
  } as const;
}

export function StockTokenProtectionsContent({
  protections,
  showHeading = true,
  onBack,
}: {
  protections?: IMarketStockTokenholderProtection[];
  showHeading?: boolean;
  onBack?: () => void;
}) {
  const intl = useIntl();
  const items = useMemo(
    () => normalizeStockTokenholderProtections(protections),
    [protections],
  );

  if (items.length === 0) return null;

  return (
    <YStack gap="$4" testID="stock-token-protections-content">
      {showHeading ? (
        <XStack alignItems="center" justifyContent="center" minHeight="$7">
          {onBack ? (
            <IconButton
              testID="stock-protections-back"
              icon="ChevronLeftOutline"
              size="small"
              variant="tertiary"
              accessibilityLabel={intl.formatMessage({
                id: ETranslations.global_back,
              })}
              hotKey
              position="absolute"
              left={0}
              zIndex={1}
              onPress={onBack}
            />
          ) : null}
          <SizableText size="$headingSm" color="$text" textAlign="center">
            {intl.formatMessage({
              id: ETranslations.stock_tokenholder_protections__title,
            })}
          </SizableText>
        </XStack>
      ) : null}

      <YStack gap="$4">
        {items.map((item) => {
          const { url } = item;
          return (
            <XStack
              key={item.type}
              minHeight={20}
              alignItems="center"
              justifyContent="space-between"
              gap="$3"
              testID={`stock-protection-item-${item.type}`}
            >
              <SizableText
                size="$bodyMdMedium"
                color="$textSubdued"
                flexShrink={1}
              >
                {intl.formatMessage({ id: item.labelId })}
              </SizableText>
              {url ? (
                <XStack
                  alignItems="center"
                  gap="$1.5"
                  flexShrink={0}
                  hitSlop={8}
                  role="link"
                  focusable
                  testID={`stock-protection-report-${item.type}`}
                  cursor={!platformEnv.isNativeAndroid ? 'pointer' : undefined}
                  hoverStyle={PRESSABLE_HOVER_STYLE}
                  {...getWebKeyboardActivationProps(
                    () => openUrlExternal(url),
                    LINK_ACTIVATION_KEYS,
                  )}
                  onPress={() => openUrlExternal(url)}
                >
                  <SizableText size="$bodyMd" color="$text">
                    {intl.formatMessage({
                      id: ETranslations.kyt_view_report__action,
                    })}
                  </SizableText>
                  <Icon name="OpenOutline" size="$5" color="$iconSubdued" />
                </XStack>
              ) : (
                <XStack
                  alignItems="center"
                  gap="$1.5"
                  flexShrink={0}
                  testID={`stock-protection-status-${item.type}`}
                >
                  <SizableText size="$bodyMd" color="$textSuccess">
                    {intl.formatMessage({
                      id: ETranslations.stock_protection_yes__title,
                    })}
                  </SizableText>
                  <Icon name="CheckRadioSolid" size="$5" color="$iconSuccess" />
                </XStack>
              )}
            </XStack>
          );
        })}
      </YStack>
    </YStack>
  );
}

function showStockTokenProtectionsDialog({
  protections,
  intl,
}: {
  protections: IMarketStockTokenholderProtection[];
  intl: IntlShape;
}) {
  Dialog.show({
    title: intl.formatMessage({
      id: ETranslations.stock_tokenholder_protections__title,
    }),
    showFooter: false,
    floatingPanelProps: {
      width: 400,
    },
    renderContent: (
      <StockTokenProtectionsContent
        protections={protections}
        showHeading={false}
      />
    ),
  });
}

export function StockTokenProtectionsRow({
  protections,
  inPopover,
  onOpen,
}: {
  protections?: IMarketStockTokenholderProtection[];
  inPopover?: boolean;
  // Opens the details inside the surface that shows the row; without it the
  // row opens them in a dialog.
  onOpen?: () => void;
}) {
  const intl = useIntl();
  const items = useMemo(
    () => normalizeStockTokenholderProtections(protections),
    [protections],
  );

  const handleOpen = useCallback(() => {
    if (onOpen) {
      onOpen();
      return;
    }
    if (protections?.length) {
      showStockTokenProtectionsDialog({ protections, intl });
    }
  }, [intl, onOpen, protections]);

  const rowKeyboardProps = useMemo(
    () => getWebKeyboardActivationProps(handleOpen, BUTTON_ACTIVATION_KEYS),
    [handleOpen],
  );

  if (items.length === 0) return null;

  return (
    <XStack
      minHeight={inPopover ? 20 : 44}
      px={inPopover ? undefined : '$3'}
      py={inPopover ? undefined : '$3'}
      bg={inPopover ? undefined : '$bgSubdued'}
      borderRadius={inPopover ? undefined : '$3'}
      alignItems="center"
      justifyContent="space-between"
      gap={inPopover ? '$2' : '$3'}
      testID="stocks-tokenholder-protections-row"
      role="button"
      focusable
      cursor={!platformEnv.isNativeAndroid ? 'pointer' : undefined}
      hoverStyle={PRESSABLE_HOVER_STYLE}
      {...rowKeyboardProps}
      onPress={handleOpen}
    >
      <SizableText
        size={inPopover ? '$bodyMd' : '$bodySm'}
        color="$textSubdued"
        flexShrink={0}
      >
        {intl.formatMessage({
          id: ETranslations.stock_tokenholder_protections__title,
        })}
      </SizableText>
      <XStack
        flex={1}
        minWidth={0}
        alignItems="center"
        justifyContent="flex-end"
        gap="$1"
      >
        <SizableText
          size="$bodyMdMedium"
          color="$text"
          textAlign="right"
          numberOfLines={1}
          flexShrink={1}
          testID="stocks-tokenholder-protections-count"
        >
          {intl.formatMessage(
            { id: ETranslations.stock_protection_count__title },
            { count: items.length },
          )}
        </SizableText>
        <Icon name="ChevronRightSmallOutline" size="$4" color="$iconSubdued" />
      </XStack>
    </XStack>
  );
}
