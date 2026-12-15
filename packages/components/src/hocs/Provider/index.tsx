import type { PropsWithChildren } from 'react';
import { memo, useEffect, useMemo } from 'react';

import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { ILocaleSymbol } from '@onekeyhq/shared/src/locale';
import { AppIntlProvider } from '@onekeyhq/shared/src/locale/AppIntlProvider';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { setGlassHeaderUIStyle } from '../../primitives/Button/GlassHeaderContext';
import { Haptics } from '../../primitives/Haptics';

import { reportBrandFontFallback } from './fonts/reportBrandFontFallback';
import { useAppearanceTheme } from './hooks/useAppearanceTheme';
import { SettingConfigContext } from './hooks/useProviderValue';
import { TamaguiProvider } from './TamaguiProvider';

import type { IHyperlinkTextComponent } from './types';
import type { IntlShape } from 'react-intl';
import type { TamaguiConfig } from 'tamagui';

export { setSystemBarsOverride } from './hooks/useAppearanceTheme';

export type IUIProviderProps = PropsWithChildren<{
  /**
   * Resolved theme variant used for rendering.
   */
  theme: 'light' | 'dark';

  /**
   * Raw user theme setting (system/auto vs forced light/dark).
   * Optional for hosts that don't have a persisted settings store.
   */
  themeSetting?: 'light' | 'dark' | 'system';

  /**
   * default locale symbol
   */
  locale: ILocaleSymbol;
  intl?: IntlShape;

  onLocaleChange?: (locale: ILocaleSymbol) => void;

  hapticFeedbackEnabled?: boolean;

  HyperlinkText: IHyperlinkTextComponent;
}>;

const MemoizedTamaguiProvider = memo(TamaguiProvider);

export function ConfigProvider({
  children,
  theme,
  themeSetting,
  locale,
  intl,
  HyperlinkText,
  onLocaleChange,
  hapticFeedbackEnabled = true,
}: IUIProviderProps) {
  useEffect(() => {
    reportBrandFontFallback();
  }, []);

  // On iOS 26 the Liquid Glass nav bar's light/dark variant is driven by
  // react-navigation's theme, which resolves a frame late on each navigation
  // and makes the bar flash its light variant first. Mirror the resolved app
  // theme — correct on the first frame here, since ConfigProvider is an
  // ancestor of every header — so the patched native-stack paints the right
  // variant immediately. iOS 26 only; elsewhere the global stays unset and
  // native-stack keeps its default behavior.
  if (platformEnv.isNativeIOS26Plus) {
    setGlassHeaderUIStyle(theme);
  }
  Haptics.setEnabled(hapticFeedbackEnabled);

  const providerValue = useMemo(
    () => ({
      theme,
      themeSetting,
      locale,
      hapticFeedbackEnabled,
      HyperlinkText,
    }),
    [theme, themeSetting, locale, hapticFeedbackEnabled, HyperlinkText],
  );

  const config = useMemo(
    () =>
      (
        require('../../../tamagui.config') as {
          default: TamaguiConfig;
        }
      ).default,
    [],
  );

  useAppearanceTheme(theme);
  return (
    <AppIntlProvider
      locale={locale}
      intl={intl}
      onLocaleChange={onLocaleChange}
    >
      <SettingConfigContext.Provider value={providerValue}>
        <SafeAreaProvider>
          <MemoizedTamaguiProvider config={config} defaultTheme={theme}>
            {children}
          </MemoizedTamaguiProvider>
        </SafeAreaProvider>
      </SettingConfigContext.Provider>
    </AppIntlProvider>
  );
}
