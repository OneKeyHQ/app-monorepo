import { memo, useEffect, useMemo, useRef } from 'react';

import { debounce } from 'lodash';
import { useIntl } from 'react-intl';
import { Animated } from 'react-native';

import { ButtonFrame, LottieView } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useRouteIsFocused } from '../../../hooks/useRouteIsFocused';
import { useThemeVariant } from '../../../hooks/useThemeVariant';
import {
  useSwapQuoteAutoRefreshTimerAtom,
  useSwapShouldRefreshQuoteAtom,
} from '../../../states/jotai/contexts/swap';
import { shouldPlaySwapQuoteRefreshAnimation } from '../../../states/jotai/contexts/swap/quoteProgress';
import { useSwapActionState } from '../hooks/useSwapState';

type ISwapRefreshButtonBaseProps = {
  refreshAction: () => void;
  disabled?: boolean;
  isRefreshQuote: boolean;
  isLoading: boolean;
  isFocused?: boolean;
  manualRefreshRequired?: boolean;
  autoRefreshTimerActive?: boolean;
};

function BasicSwapRefreshButton({
  refreshAction,
  disabled,
  isRefreshQuote,
  isLoading,
  isFocused = true,
  manualRefreshRequired = false,
  autoRefreshTimerActive = false,
}: ISwapRefreshButtonBaseProps) {
  const intl = useIntl();
  const loadingAnim = useRef(new Animated.Value(0)).current;
  const themeVariant = useThemeVariant();
  const lottieRef = useRef<any>(null);
  const isRefreshQuoteRef = useRef(isRefreshQuote);
  if (isRefreshQuoteRef.current !== isRefreshQuote) {
    isRefreshQuoteRef.current = isRefreshQuote;
  }
  const disabledRef = useRef(disabled);
  if (disabledRef.current !== disabled) {
    disabledRef.current = disabled;
  }
  const refreshLockedRef = useRef(false);
  const isFocusedRef = useRef(isFocused);
  if (isFocusedRef.current !== isFocused) {
    isFocusedRef.current = isFocused;
  }
  const loadingAnimRef = useRef(loadingAnim);
  if (loadingAnimRef.current !== loadingAnim) {
    loadingAnimRef.current = loadingAnim;
  }
  const refreshActionRef = useRef(refreshAction);
  if (refreshActionRef.current !== refreshAction) {
    refreshActionRef.current = refreshAction;
  }
  const shouldPlayAutoRefreshAnimation = shouldPlaySwapQuoteRefreshAnimation({
    autoRefreshTimerActive,
    disabled: Boolean(disabled),
    focused: isFocused,
    loading: isLoading,
    manualRefreshRequired,
    refreshActionRequired: isRefreshQuote,
  });
  const onRefresh = useMemo(
    () =>
      debounce(
        () => {
          if (
            !isFocusedRef.current ||
            disabledRef.current ||
            isRefreshQuoteRef.current ||
            refreshLockedRef.current
          ) {
            return;
          }
          refreshLockedRef.current = true;
          loadingAnimRef.current.setValue(0);
          Animated.timing(loadingAnimRef.current, {
            toValue: -1,
            duration: 500,
            useNativeDriver: true,
          }).start((finished) => {
            if (finished) {
              refreshActionRef.current();
              setTimeout(() => {
                if (!isRefreshQuoteRef.current) {
                  refreshLockedRef.current = false;
                }
              }, 100);
            } else {
              refreshLockedRef.current = false;
            }
          });
        },
        10,
        {
          leading: true,
          trailing: false,
        },
      ),
    [],
  );

  useEffect(() => {
    if (!isRefreshQuote) {
      refreshLockedRef.current = false;
    }
  }, [isRefreshQuote]);

  // Auto-refresh is owned by the quote action. The icon only runs while that
  // owner has a real refresh timer scheduled for the current context.
  useEffect(() => {
    if (!shouldPlayAutoRefreshAnimation) {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
      lottieRef.current?.reset();
    } else {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
      lottieRef.current?.play();
    }
  }, [shouldPlayAutoRefreshAnimation]);

  const isDisabled = !!disabled || !isFocused || isRefreshQuote;
  const refreshLabel = intl.formatMessage({
    id: ETranslations.swap_page_button_refresh_quotes,
  });
  return (
    <ButtonFrame
      testID="swap-refresh-quotes"
      // Tamagui applies disabled to the stack, not to its custom web element.
      render={
        <button type="button" aria-label={refreshLabel} disabled={isDisabled} />
      }
      accessible={platformEnv.isNative ? true : undefined}
      aria-label={refreshLabel}
      aria-disabled={isDisabled}
      disabled={isDisabled}
      focusable={!isDisabled}
      focusVisibleStyle={{
        outlineColor: '$focusRing',
        outlineStyle: 'solid',
        outlineWidth: 2,
      }}
      width={18}
      height={18}
      flexShrink={0}
      p={0}
      borderWidth={0}
      bg="$transparent"
      cursor={isDisabled ? 'default' : 'pointer'}
      opacity={disabled ? 0.4 : 1}
      onPress={(event) => {
        event.stopPropagation();
        onRefresh();
      }}
    >
      <Animated.View
        style={{
          transform: [
            {
              rotate: loadingAnim.interpolate({
                inputRange: [0, 1],
                outputRange: ['0deg', '360deg'],
              }),
            },
          ],
        }}
      >
        <LottieView
          ref={lottieRef}
          source={
            themeVariant === 'light'
              ? require('@onekeyhq/kit/assets/animations/lottie_onekey_swap_refresh_light.json')
              : require('@onekeyhq/kit/assets/animations/lottie_onekey_swap_refresh_dark.json')
          }
          width={18}
          height={18}
          autoPlay={shouldPlayAutoRefreshAnimation}
        />
      </Animated.View>
    </ButtonFrame>
  );
}

export const SwapRefreshButtonBase = memo(BasicSwapRefreshButton);

const SwapRefreshButton = ({
  refreshAction,
  disabled,
}: {
  refreshAction: () => void;
  disabled?: boolean;
}) => {
  const isFocused = useRouteIsFocused();
  const { isRefreshQuote, isLoading } = useSwapActionState();
  const [manualRefreshRequired] = useSwapShouldRefreshQuoteAtom();
  const [autoRefreshTimer] = useSwapQuoteAutoRefreshTimerAtom();
  return (
    <SwapRefreshButtonBase
      refreshAction={refreshAction}
      disabled={disabled}
      isRefreshQuote={!!isRefreshQuote}
      isLoading={!!isLoading}
      isFocused={isFocused}
      manualRefreshRequired={manualRefreshRequired}
      autoRefreshTimerActive={autoRefreshTimer !== undefined}
    />
  );
};

export default memo(SwapRefreshButton);
