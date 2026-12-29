import { useRef, useState } from 'react';

import { useIntl } from 'react-intl';
import { useWindowDimensions } from 'react-native';

import { SizableText, YStack } from '@onekeyhq/components';
import { useTradingLoadingAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { usePerpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import { PerpActionButton } from '../PerpActionButton';

import { TradingModeIllustration } from './TradingModeIllustration';

const TRADING_MODES = ['simple', 'pro'] as const;

export function TradingModeOptions({
  onSelect,
  selectorId,
}: {
  selectorId: string;
  onSelect: (mode: 'simple' | 'pro') => void;
}) {
  const intl = useIntl();
  const [settings] = usePerpsCustomSettingsAtom();
  const [selectedMode, setSelectedMode] = useState(
    settings.mobileTradingMode ?? 'pro',
  );
  const [submitting] = useTradingLoadingAtom();
  const closing = useRef(false);
  const { height, width } = useWindowDimensions();
  const previewHeight = Math.min(228, height * 0.25, width * 0.57);

  return (
    <YStack gap="$5" px="$5">
      <YStack
        height={previewHeight}
        bg="$bgSuccessSubdued"
        borderRadius="$5"
        overflow="hidden"
        alignItems="center"
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <TradingModeIllustration mode={selectedMode} />
      </YStack>
      <YStack gap="$3" accessibilityRole="radiogroup">
        {TRADING_MODES.map((mode) => {
          const selected = selectedMode === mode;
          const simple = mode === 'simple';
          const label = intl.formatMessage({
            id: simple
              ? ETranslations.perp_simple_easy__title
              : ETranslations.dexmarket_pro,
          });
          const description = intl.formatMessage({
            id: simple
              ? ETranslations.perp_simple_easy_headline__title
              : ETranslations.perp_simple_pro_headline__title,
          });
          return (
            <YStack
              key={mode}
              testID={`perps-mode-dialog-${mode}`}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityHint={description}
              accessibilityState={{ checked: selected, disabled: submitting }}
              disabled={submitting}
              px="$4"
              py="$3"
              gap="$1"
              borderRadius="$5"
              borderWidth="$px"
              borderColor={selected ? '$bgAccent' : '$transparent'}
              bg="$bgSubdued"
              $theme-dark={{ bg: '$bgStrong' }}
              pressStyle={{ bg: '$bgActive' }}
              onPress={() => {
                if (submitting || closing.current) return;
                setSelectedMode(mode);
                defaultLogger.perp.common.perpTradingModeOptionClick({
                  selectorId,
                  tradingUiMode: settings.mobileTradingMode ?? 'pro',
                  selectedMode: mode,
                });
                defaultLogger.ui.button.click({
                  trackId: `perps-mode-dialog-${mode}`,
                });
              }}
            >
              <SizableText size="$headingMd">{label}</SizableText>
              <SizableText size="$bodyMd" color="$textSubdued">
                {description}
              </SizableText>
            </YStack>
          );
        })}
      </YStack>
      <PerpActionButton
        testID="perps-mode-dialog-confirm"
        size="large"
        borderRadius="$full"
        variant="accent"
        disabled={submitting}
        onPress={() => {
          if (submitting || closing.current) return;
          closing.current = true;
          onSelect(selectedMode);
        }}
      >
        {intl.formatMessage({ id: ETranslations.global_confirm })}
      </PerpActionButton>
    </YStack>
  );
}
