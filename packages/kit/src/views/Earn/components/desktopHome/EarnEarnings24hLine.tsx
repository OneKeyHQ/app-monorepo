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
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { getNumberColor } from '../../utils/getNumberColor';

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
}: {
  earnings24h?: string;
  currency: string;
  isHidden: boolean;
  useDesktopHomeHint?: boolean;
}) {
  const intl = useIntl();
  const reduceMotion = useReducedMotion();
  const [hintOpen, setHintOpen] = useState(false);
  const label = intl.formatMessage({ id: ETranslations.earn_24h_earnings });
  const explanation = intl.formatMessage({
    id: ETranslations.earn_24h_earnings_tooltip,
  });
  return (
    <XStack ai="center" gap={useDesktopHomeHint ? '$2' : '$1.5'}>
      {earnings24h === undefined ? (
        <SizableText size="$bodyMdMedium" color="$textSubdued">
          {isHidden ? '****' : '—'}
        </SizableText>
      ) : (
        <NumberSizeableTextWrapper
          hideValue
          size="$bodyMdMedium"
          formatter="value"
          formatterOptions={{
            currency,
            showPlusMinusSigns:
              !useDesktopHomeHint && Number(earnings24h) !== 0,
          }}
          color={isHidden ? '$textSubdued' : getNumberColor(earnings24h)}
          y={
            isHidden
              ? Math.round(getFontSize('$bodyMdMedium') * ASTERISK_DROP)
              : undefined
          }
        >
          {earnings24h}
        </NumberSizeableTextWrapper>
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
                size="$bodyMd"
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
            size="$bodyMd"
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
