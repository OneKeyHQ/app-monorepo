import { useMemo } from 'react';

import { colord } from 'colord';
import { useIntl } from 'react-intl';

import { useTheme } from '@onekeyhq/components';
import {
  BRAND_FONT_NATIVE_FAMILY,
  BRAND_FONT_WEB_FAMILY,
} from '@onekeyhq/components/src/hocs/Provider/fonts/brandFont';
import { useTradingViewSettingsThemeColors } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings/TradingViewSettingsThemeColors';
import { normalizeTradingViewNativeChartSettings } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/chartSettingsAdapter';
import { useTradingViewNativeChartSettings } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/useTradingViewNativeSettings';
import { resolveTradingViewNativeChartThemeColors } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/utils/chartThemeColors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IFloatingChartAppearance } from '@onekeyhq/shared/src/modules/FloatingChart/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

/** The app's theme, language and chart colors, as the floating chart takes them. */
export function usePerpsFloatingChartAppearance(): IFloatingChartAppearance {
  const intl = useIntl();
  const theme = useTheme();
  const themeColors = useTradingViewSettingsThemeColors();
  const [storedSettings] = useTradingViewNativeChartSettings('perps');
  const background = theme.bgApp.val;
  const text = theme.text.val;
  const textSubdued = theme.textSubdued.val;
  const badgeBackground = theme.bgStrong.val;
  const border = theme.borderSubdued.val;
  const positive = theme.textSuccess.val;
  const negative = theme.textCritical.val;

  return useMemo(() => {
    const { candles, latestPriceLine } =
      resolveTradingViewNativeChartThemeColors(
        normalizeTradingViewNativeChartSettings(storedSettings),
        themeColors,
      );
    const colors = {
      background,
      text,
      textSubdued,
      badgeBackground,
      border,
      positive,
      negative,
      candleUp: candles.body.upColor,
      candleDown: candles.body.downColor,
      wickUp: candles.wick.upColor,
      wickDown: candles.wick.downColor,
      priceLineUp: latestPriceLine.upColor,
      priceLineDown: latestPriceLine.downColor,
    };
    return {
      colors: Object.fromEntries(
        Object.entries(colors).map(([key, color]) => [
          key,
          colord(color).toHex(),
        ]),
      ) as IFloatingChartAppearance['colors'],
      fonts: platformEnv.isNative
        ? {
            regular: BRAND_FONT_NATIVE_FAMILY.regular,
            medium: BRAND_FONT_NATIVE_FAMILY.medium,
            semibold: BRAND_FONT_NATIVE_FAMILY.semibold,
          }
        : {
            regular: BRAND_FONT_WEB_FAMILY,
            medium: BRAND_FONT_WEB_FAMILY,
            semibold: BRAND_FONT_WEB_FAMILY,
          },
      labels: {
        price: intl.formatMessage({
          id: ETranslations.perp_token_selector_last_price,
        }),
        close: intl.formatMessage({ id: ETranslations.global_close }),
        open: intl.formatMessage({ id: ETranslations.global_expand }),
      },
      locale: intl.locale,
    };
  }, [
    background,
    badgeBackground,
    border,
    intl,
    negative,
    positive,
    storedSettings,
    text,
    textSubdued,
    themeColors,
  ]);
}
