import { useState } from 'react';

import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import {
  IconButton,
  Popover,
  SizableText,
  Tooltip,
  XStack,
  getFontSize,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { formatEarnEarnings } from '../../utils/earnEarningsFormat';

import { ANIMATE_ONLY_BG_COLOR } from './earnDesktopColorEase';
import { ASTERISK_DROP } from './EarnTickingTotal';

// A small tertiary icon button sits 5 px out of its place (its negative
// margin), so its hover circle met the words before it. This much after the
// words gives the circle the row's gap
export const TEXT_BEFORE_ICON_SPACE = 5;

/**
 * Under a net worth: what a day is estimated to earn, signed and in its
 * color, and the note that says how it is estimated. The DeFi home's hero
 * and My portfolio's top state it the same way
 */
export function EarnEarnings24hLine({
  earnings24h,
  currency,
  isHidden,
  useDesktopHomeHint = false,
  large = false,
}: {
  earnings24h?: string;
  currency: string;
  isHidden: boolean;
  useDesktopHomeHint?: boolean;
  /** At Total earned's size, in its place on the phone design's My portfolio (P150) */
  large?: boolean;
}) {
  const valueSize = large ? '$bodyLgMedium' : '$bodyMdMedium';
  const labelSize = large ? '$bodyLg' : '$bodyMd';
  const intl = useIntl();
  const reduceMotion = useReducedMotion();
  const [hintOpen, setHintOpen] = useState(false);
  const label = intl.formatMessage({ id: ETranslations.earn_24h_earnings });
  const explanation = intl.formatMessage({
    id: ETranslations.earn_24h_earnings_tooltip,
  });
  // Signed, zero too; below a cent two significant digits, never "< $0.01";
  // green for a gain alone
  const earnings = formatEarnEarnings(earnings24h, { currency });
  return (
    <XStack ai="center" gap="$2">
      {earnings ? (
        <SizableText
          testID="earn-24h-earnings-value"
          size={valueSize}
          color={isHidden ? '$textSubdued' : earnings.color}
          y={
            isHidden
              ? Math.round(getFontSize(valueSize) * ASTERISK_DROP)
              : undefined
          }
        >
          {isHidden ? '****' : earnings.text}
        </SizableText>
      ) : (
        <SizableText size={valueSize} color="$textSubdued">
          {isHidden ? '****' : '—'}
        </SizableText>
      )}
      {useDesktopHomeHint ? (
        <Tooltip
          placement="bottom-start"
          open={hintOpen}
          onOpenChange={setHintOpen}
          contentProps={{ maxWidth: 256, px: '$4', py: '$4' }}
          renderContent={
            <SizableText size="$bodyMd">{explanation}</SizableText>
          }
          renderTrigger={
            <XStack
              testID="earn-desktop-home-24h-earnings-info"
              role="button"
              tabIndex={0}
              focusVisibleStyle={{
                outlineColor: '$focusRing',
                outlineWidth: 2,
                outlineStyle: 'solid',
                outlineOffset: 2,
              }}
              aria-label={`${label}. ${explanation}`}
              cursor="pointer"
              onFocus={() => setHintOpen(true)}
              onBlur={() => setHintOpen(false)}
              onPress={() => setHintOpen(true)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setHintOpen(false);
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setHintOpen(true);
                }
              }}
            >
              <SizableText
                size={labelSize}
                color="$textSubdued"
                textDecorationLine="underline"
                textDecorationStyle="dotted"
              >
                {label}
              </SizableText>
            </XStack>
          }
        />
      ) : (
        <>
          <SizableText
            size={labelSize}
            color="$textSubdued"
            mr={TEXT_BEFORE_ICON_SPACE}
          >
            {label}
          </SizableText>
          <Popover
            placement="bottom-start"
            renderTrigger={
              <IconButton
                testID="earn-desktop-24h-earnings-info"
                hotKey
                aria-label={intl.formatMessage({
                  id: ETranslations.global_info,
                })}
                variant="tertiary"
                size="small"
                icon="InfoCircleOutline"
                transition={reduceMotion ? undefined : 'quick'}
                animateOnly={ANIMATE_ONLY_BG_COLOR}
              />
            }
            title={label}
            renderContent={
              <SizableText px="$pagePadding" py="$4">
                {explanation}
              </SizableText>
            }
          />
        </>
      )}
    </XStack>
  );
}
