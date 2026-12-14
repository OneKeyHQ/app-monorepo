import { memo, useCallback, useEffect, useMemo } from 'react';

import { createStackNavigator as createJsStackNavigator } from '@react-navigation/stack';
import { useIntl } from 'react-intl';

import type { ETranslations } from '@onekeyhq/shared/src/locale';

import { EPageType } from '../../../hocs';
import { PageTypeContext } from '../../../hocs/PageType/context';
import { useTheme } from '../../../hooks';
import { makeModalStackNavigatorOptions } from '../GlobalScreenOptions';
import createOnBoardingNavigator from '../Modal/createOnBoardingNavigator';
import createWebModalNavigator from '../Modal/createWebModalNavigator';
import createWebViewNavigator from '../Modal/createWebViewNavigator';
import { createStackNavigator } from '../StackNavigator';

import { hasStackNavigatorModal } from './CommonConfig';
import {
  renderModalHorizontalSafeAreaScreen,
  shouldApplyHorizontalSafeArea,
} from './ModalHorizontalSafeArea';

import type { ICommonNavigatorConfig, IScreenOptionsInfo } from './types';
import type { IModalNavigationOptions } from '../ScreenProps';
import type { ParamListBase } from '@react-navigation/routers';
import type { StackNavigationOptions } from '@react-navigation/stack';

export interface IModalFlowNavigatorConfig<
  RouteName extends string,
  P extends ParamListBase,
> extends Omit<ICommonNavigatorConfig<RouteName, P>, 'options'> {
  options?:
    | IModalNavigationOptions
    | ((props: IScreenOptionsInfo<RouteName>) => IModalNavigationOptions);
  translationId?: ETranslations | string;
  shouldPopOnClickBackdrop?: boolean;
  dismissOnOverlayPress?: boolean;
  modalContentMaxHeight?: number;
  modalContentMaxWidth?: number;
  /**
   * Web-only. Skip the modal `scale(0.95) -> scale(1)` transform on
   * **both enter and exit** for this screen and keep only the opacity
   * fade. Setting it on any screen of an inner stack causes the whole
   * navigator instance to opt out (so navigating deeper inside the
   * modal does not re-enable scale for a later modal-on-modal push).
   * Use for popover-like modals where the bouncy easing makes row
   * content visibly jump outward. Ignored on native.
   */
  disableEnterScaleAnimation?: boolean;
  /**
   * Web-only, wide windows: the modal and its backdrop show and hide at
   * once, for a screen that draws its own way in and out. Ignored on native.
   */
  disableEnterExitAnimation?: boolean;
  /**
   * Web-only, wide windows: opened over another modal, this one opens as
   * over a page, and the one under it stays in place. A separate backdrop dims the parent
   * and everything behind it. A shared backdrop leaves the parent at full brightness.
   */
  stackBackdrop?: 'shared' | 'separate';
  /**
   * Web-only, wide windows: whatever modal opens over this one dims it and
   * opens as over a page, with no flag of its own.
   */
  dimsWhenCovered?: boolean;
}

interface IModalFlowNavigatorProps<
  RouteName extends string,
  P extends ParamListBase,
> {
  config: IModalFlowNavigatorConfig<RouteName, P>[];
  name?: string;
  onMounted?: () => void;
  onUnmounted?: () => void;
}

type IModalFlowScreenOptions<RouteName extends string> =
  | IModalNavigationOptions
  | ((props: IScreenOptionsInfo<RouteName>) => IModalNavigationOptions);

function mergeModalFlowScreenOptions<RouteName extends string>(
  staticOptions: IModalNavigationOptions,
  options?: IModalFlowScreenOptions<RouteName>,
): IModalFlowScreenOptions<RouteName> {
  if (typeof options !== 'function') {
    return staticOptions;
  }
  return (optionsInfo) => ({
    ...staticOptions,
    ...options(optionsInfo),
  });
}

const ModalStack = hasStackNavigatorModal
  ? createStackNavigator()
  : createWebModalNavigator();

const OnBoardingStack = hasStackNavigatorModal
  ? createStackNavigator()
  : createOnBoardingNavigator();

const WebViewStack = hasStackNavigatorModal
  ? createStackNavigator()
  : createWebViewNavigator();

const ModalJsStack = createJsStackNavigator();

// The JS stack's own names for what the native stack's options say; the rest it takes as they are, or ignores.
const JS_STACK_ANIMATIONS = new Set<string>([
  'default',
  'fade',
  'fade_from_bottom',
  'fade_from_right',
  'none',
  'reveal_from_bottom',
  'scale_from_center',
  'slide_from_bottom',
  'slide_from_right',
  'slide_from_left',
]);

export function toJsStackOptions(options: object): StackNavigationOptions {
  const { contentStyle, presentation, animation, ...rest } = options as {
    contentStyle?: StackNavigationOptions['cardStyle'];
    presentation?: string;
    animation?: string;
  };
  const jsOptions: StackNavigationOptions = { ...rest };
  // A page's background is its card's.
  if (contentStyle !== undefined) {
    jsOptions.cardStyle = contentStyle;
  }
  // A page pushed inside the modal comes in as a card, not as another modal.
  if (presentation !== undefined) {
    jsOptions.presentation =
      presentation === 'transparentModal' ? 'transparentModal' : 'card';
  }
  if (animation !== undefined) {
    jsOptions.animation = JS_STACK_ANIMATIONS.has(animation)
      ? (animation as StackNavigationOptions['animation'])
      : 'default';
  }
  return jsOptions;
}

function toJsScreenOptions<RouteName extends string>(
  options: IModalFlowScreenOptions<RouteName>,
) {
  return typeof options === 'function'
    ? (optionsInfo: IScreenOptionsInfo<RouteName>) =>
        toJsStackOptions(options(optionsInfo))
    : toJsStackOptions(options);
}

/**
 * Renders a modal stack navigator with configurable screens and lifecycle hooks.
 *
 * Displays a sequence of modal screens defined by the provided configuration, applying theme and internationalization settings. Optionally invokes lifecycle callbacks when the navigator mounts and unmounts. The navigator adapts its page type context based on the current page type.
 *
 * @param config - Array of modal screen configurations to render in the navigator
 * @param onMounted - Optional callback invoked when the navigator is mounted
 * @param onUnmounted - Optional callback invoked when the navigator is unmounted
 */
function ModalFlowNavigator<RouteName extends string, P extends ParamListBase>({
  config,
  onMounted,
  onUnmounted,
  pageType: pageTypeFromProps,
  isJsStack = false,
}: IModalFlowNavigatorProps<RouteName, P> & {
  pageType?: EPageType;
  // Pages in a sheet the app draws itself are laid out with it, in the JS stack (see RootModalNavigator).
  isJsStack?: boolean;
}) {
  const theme = useTheme();
  const bgColor = theme.bgApp.val;
  const titleColor = theme.text.val;
  const intl = useIntl();

  useEffect(() => {
    onMounted?.();
    return () => {
      onUnmounted?.();
    };
  }, [onMounted, onUnmounted]);

  const contextValue = useMemo(
    () => ({
      pageType: pageTypeFromProps || EPageType.modal,
    }),
    [pageTypeFromProps],
  );
  const ModalStackComponent = useMemo(() => {
    if (contextValue.pageType === EPageType.webView) {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-return
      return WebViewStack;
    }
    // eslint-disable-next-line @typescript-eslint/no-unsafe-return
    return contextValue.pageType === EPageType.onboarding ||
      contextValue.pageType === EPageType.fullScreenPush
      ? OnBoardingStack
      : ModalStack;
  }, [contextValue.pageType]);

  const makeScreenOptions = useCallback(
    (optionsInfo: IScreenOptionsInfo<any>) => ({
      ...makeModalStackNavigatorOptions({
        optionsInfo,
        bgColor,
        titleColor,
        pageType: contextValue.pageType,
      }),
    }),
    [bgColor, titleColor, contextValue.pageType],
  );
  const makeJsScreenOptions = useCallback(
    (optionsInfo: IScreenOptionsInfo<any>) =>
      toJsStackOptions(makeScreenOptions(optionsInfo)),
    [makeScreenOptions],
  );
  const screens = config.map(
    ({
      name,
      component,
      options,
      translationId,
      shouldPopOnClickBackdrop,
      dismissOnOverlayPress,
      modalContentMaxHeight,
      modalContentMaxWidth,
      disableEnterScaleAnimation,
      disableEnterExitAnimation,
      stackBackdrop,
      dimsWhenCovered,
    }) => {
      const staticOptions: IModalNavigationOptions = {
        ...(typeof options === 'function' ? {} : options),
        shouldPopOnClickBackdrop,
        dismissOnOverlayPress,
        modalContentMaxHeight,
        modalContentMaxWidth,
        disableEnterScaleAnimation,
        disableEnterExitAnimation,
        stackBackdrop,
        dimsWhenCovered,
        title: translationId
          ? intl.formatMessage({
              id: translationId as ETranslations,
            })
          : '',
      };
      return {
        key: `Modal-Flow-${name as string}`,
        name,
        component,
        options: mergeModalFlowScreenOptions(staticOptions, options),
      };
    },
  );
  return (
    <PageTypeContext.Provider value={contextValue}>
      {isJsStack ? (
        <ModalJsStack.Navigator
          screenOptions={makeJsScreenOptions}
          detachInactiveScreens={false}
        >
          {screens.map(({ key, name, component, options }) => (
            <ModalJsStack.Screen
              key={key}
              name={name}
              component={component}
              options={toJsScreenOptions(options)}
            />
          ))}
        </ModalJsStack.Navigator>
      ) : (
        <ModalStackComponent.Navigator
          screenOptions={makeScreenOptions}
          screenLayout={
            shouldApplyHorizontalSafeArea
              ? renderModalHorizontalSafeAreaScreen
              : undefined
          }
        >
          {screens.map(({ key, name, component, options }) => (
            <ModalStack.Screen
              key={key}
              name={name}
              component={component}
              options={options}
            />
          ))}
        </ModalStackComponent.Navigator>
      )}
    </PageTypeContext.Provider>
  );
}

export default memo(ModalFlowNavigator);
