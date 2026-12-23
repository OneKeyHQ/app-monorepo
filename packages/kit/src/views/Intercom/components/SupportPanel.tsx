import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode, RefObject } from 'react';

import { OverlayView } from '@onekeyfe/react-native-native-overlay';
import {
  BaseNavigationContainer,
  NavigationIndependentTree,
  StackActions,
  useIsFocused,
  useNavigationContainerRef,
  useTheme as useNavigationTheme,
} from '@react-navigation/native';
import { useIntl } from 'react-intl';

import {
  EPageType,
  YStack,
  createStackNavigator,
  useTheme,
} from '@onekeyhq/components';
import { PageTypeContext } from '@onekeyhq/components/src/hocs/PageType/context';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import { useAppIsLockedAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EIntercomRoutes } from '@onekeyhq/shared/src/routes/intercom';
import type {
  IIntercomParamList,
  IIntercomSupportRoute,
} from '@onekeyhq/shared/src/routes/intercom';

import { closeSupportPanel, removeSupportPanel } from '../client/supportPanel';
import { SupportPanelContext } from '../hooks/useSupportNavigation';
import { IntercomRouter } from '../router';

import type { ISupportPanel } from '../client/supportPanel';
import type { NavigationState } from '@react-navigation/native';

const WIDTH = 400;
const MARGIN = 20;
// The web app has a footer below its pages, with an entry to support.
const BOTTOM = platformEnv.isWebDappMode ? 55 : MARGIN;
// Windows and Linux draw the window's buttons, 52 px high, over the corner.
const TOP = platformEnv.isDesktopWin || platformEnv.isDesktopLinux ? 60 : 20;
const FRAME_STYLE = {
  boxShadow: '0 8px 40px rgba(0, 0, 0, 0.16)',
  outlineStyle: 'solid',
} as const;
const FRAME_WIDE_STYLE = {
  top: 'auto',
  left: 'auto',
  right: MARGIN,
  bottom: BOTTOM,
  width: WIDTH,
  height: `calc(100% - ${TOP + BOTTOM}px)`,
  maxHeight: 704,
  borderRadius: '$6',
} as const;
const FRAME_DARK_STYLE = { outlineColor: '$neutral5' } as const;
const PAGE_STYLE = {
  display: 'flex',
  flexDirection: 'column',
  flex: 1,
  minHeight: 0,
} as const;
const PAGE_TYPE = { pageType: EPageType.modal };
const PANEL_ANIMATION = {
  enter: { type: 'slide', edge: 'bottom', distance: 16, fade: true },
} as const;

// An open page stays where it is when the panel leaves it free. Otherwise it
// goes to the left, to end beside the panel, and gets narrower only when the
// window has no more room. It moves as the panel comes and goes; a page that
// opens later is in its place at once. Toasts, at the bottom right as well,
// show beside the panel.
const TAKEN = WIDTH + MARGIN + 16;
// An id outweighs the classes that give the page its width.
const PAGE = '.onekey-modal-screen:not(#any)';
const PAGE_BESIDE_PANEL = `width: min(90%, calc(100vw - ${TAKEN + 16}px));
translate: min(0px, calc(50vw - ${TAKEN}px - 50%)) 0;`;
const BESIDE_PANEL_STYLES = `@media (min-width: 768px) {
  ${PAGE} { ${PAGE_BESIDE_PANEL} }
  [data-onekey-toast-toaster][data-x-position="right"] {
    right: ${TAKEN}px;
    max-width: calc(100vw - ${TAKEN + 16}px);
  }
}`;
const getPageMotionStyles = (from: string) => `
@keyframes support-panel-page { from { ${from} } }
@media (min-width: 768px) and (prefers-reduced-motion: no-preference) {
  ${PAGE} { animation: support-panel-page 150ms ease; }
}`;
const ENTER_STYLES = `${BESIDE_PANEL_STYLES}${getPageMotionStyles('width: 90%; translate: 0;')}`;
const EXIT_STYLES = getPageMotionStyles(PAGE_BESIDE_PANEL);

const Stack = createStackNavigator<IIntercomParamList>();

// The pages under the one on top keep their text and their place, and take no
// focus and no keys. The focus of a page left behind goes to the panel.
function PanelPage({
  children,
  onLeave,
}: {
  children: ReactNode;
  onLeave: () => void;
}) {
  const focused = useIsFocused();
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!focused && page.current?.contains(document.activeElement)) onLeave();
  }, [focused, onLeave]);
  return (
    <div ref={page} inert={!focused} style={PAGE_STYLE}>
      {children}
    </div>
  );
}

// Support floats beside the pages of the app: what is behind it can be read,
// scrolled and used, and must not notice what happens in the panel.
function useEventsStayInPanel(
  frame: RefObject<HTMLElement | null>,
  ownsKey: ISupportPanelProps['ownsKey'],
) {
  useEffect(() => {
    const isInside = (target: EventTarget | null) =>
      target instanceof Node && !!frame.current?.contains(target);
    // Keys go to the body while nothing has the focus, say once a pressed
    // button is disabled. They belong to where the user was last.
    let lastInside = false;
    const track = (event: Event) => {
      lastInside = isInside(event.target);
    };
    ownsKey.current = (event) =>
      isInside(event.target) || (lastInside && event.target === document.body);
    // React has handled an event of the panel before it gets to the body. The
    // listeners of the app are on the document and the window: shortcuts, the
    // number keys of the amount pages, and the focus traps of dialogs, which
    // would take the focus back. The app acts on no keyup but that of Escape
    // (see SupportPanelContainer), and a press with the keyboard ends with one
    // that React Native waits for on the document.
    const stop = (event: Event) => {
      if (
        isInside(event.target) ||
        (event.type === 'focusout' &&
          isInside((event as FocusEvent).relatedTarget))
      )
        event.stopPropagation();
    };
    const stopped = ['keydown', 'keypress', 'focusin', 'focusout'];
    document.addEventListener('pointerdown', track, true);
    document.addEventListener('focusin', track, true);
    stopped.forEach((type) => document.body.addEventListener(type, stop));
    return () => {
      ownsKey.current = undefined;
      document.removeEventListener('pointerdown', track, true);
      document.removeEventListener('focusin', track, true);
      stopped.forEach((type) => document.body.removeEventListener(type, stop));
    };
  }, [frame, ownsKey]);
}

type ISupportPanelProps = {
  panel: ISupportPanel;
  // Tells the container which keys are the panel's (see SupportPanelContainer).
  ownsKey: { current: ((event: KeyboardEvent) => boolean) | undefined };
};

export function SupportPanel({ panel, ownsKey }: ISupportPanelProps) {
  const { id, request, open } = panel;
  const intl = useIntl();
  const theme = useTheme();
  const navigationTheme = useNavigationTheme();
  const [isLocked] = useAppIsLockedAtom();
  const visible = open && !isLocked;
  const [entering, setEntering] = useState(true);
  const frame = useRef<TamaguiElement & HTMLElement>(null);
  const container = useNavigationContainerRef<IIntercomParamList>();
  const [initialState] = useState(() => ({
    routes: [{ name: request.screen, params: request.params }],
  }));

  useEventsStayInPanel(frame, ownsKey);
  const focusFrame = useCallback(() => {
    frame.current?.focus({ preventScroll: true });
  }, []);
  // Whoever opened support gets the focus back from it.
  const [opener] = useState(() => document.activeElement);
  useLayoutEffect(() => {
    if (!open && frame.current?.contains(document.activeElement))
      (opener as HTMLElement | null)?.focus({ preventScroll: true });
  }, [open, opener]);
  useEffect(() => {
    // While the app is locked there is no way out to wait for.
    if (!open && isLocked) removeSupportPanel(id);
  }, [id, isLocked, open]);

  // Each page is there once, and each conversation has a page of its own: one
  // that is asked for again comes to the front with the text not sent yet.
  const show = useCallback(
    (screen: EIntercomRoutes, params: IIntercomSupportRoute) => {
      const state =
        container.getRootState() as NavigationState<IIntercomParamList>;
      const page = state.routes.find(
        (route) =>
          route.name === screen &&
          (screen !== EIntercomRoutes.Conversation ||
            route.params?.conversationId === params.conversationId),
      );
      if (!page) {
        container.dispatch(StackActions.push(screen, params));
        return;
      }
      container.reset({
        ...state,
        routes: [
          ...state.routes.filter((route) => route !== page),
          {
            ...page,
            params: {
              ...params,
              requestId: params.requestId ?? page.params?.requestId,
            },
          },
        ],
      });
    },
    [container],
  );
  const shownRequest = useRef(request);
  useEffect(() => {
    if (shownRequest.current === request) return;
    shownRequest.current = request;
    const { screen, params } = request;
    // Support opened again without a conversation stays where the user is.
    if (screen !== EIntercomRoutes.Home) show(screen, params);
    else if (params.requestId)
      container.setParams({ requestId: params.requestId });
    if (!frame.current?.contains(document.activeElement)) focusFrame();
  }, [container, focusFrame, request, show]);
  const context = useMemo(
    () => ({ visible, show, close: closeSupportPanel }),
    [show, visible],
  );

  // PageTrackerContainer reads the pages of the app's own navigation only.
  const trackPage = useCallback(() => {
    const page = container.getCurrentRoute();
    if (page) defaultLogger.app.page.pageView(page.name);
  }, [container]);
  const renderPage = useCallback(
    ({ children }: { children: ReactNode }) => (
      <PanelPage onLeave={focusFrame}>{children}</PanelPage>
    ),
    [focusFrame],
  );
  const screenOptions = useMemo(
    () =>
      ({
        headerShown: false,
        headerMode: 'float',
        animation: 'slide_from_right',
        cardStyle: { backgroundColor: theme.bgApp.val },
        transitionSpec: {
          open: { animation: 'timing', config: { duration: 250 } },
          close: { animation: 'timing', config: { duration: 250 } },
        },
      }) as const,
    [theme.bgApp.val],
  );

  let styles = entering ? ENTER_STYLES : BESIDE_PANEL_STYLES;
  if (!open) styles = EXIT_STYLES;
  return (
    <>
      {isLocked ? null : <style>{styles}</style>}
      <OverlayView
        visible={visible}
        // Above pages, dialogs and popovers, below toasts and the lock screen.
        // A password prompt has the same level: it opens above the panel and
        // blocks it.
        level="secure"
        blocking={false}
        backdrop={false}
        dismissOnBackPress={false}
        // The app lock hides the panel and must not lose the open page.
        keepContentMounted
        animation={PANEL_ANIMATION}
        onPresented={() => {
          setEntering(false);
          if (!frame.current?.contains(document.activeElement)) focusFrame();
        }}
        onClose={() => removeSupportPanel(id)}
      >
        <YStack
          ref={frame}
          testID="support-panel"
          // Leaves the drag area at the top of the desktop window.
          className="app-region-no-drag"
          role="dialog"
          aria-label={intl.formatMessage({ id: ETranslations.global_support })}
          tabIndex={-1}
          pointerEvents="auto"
          position="absolute"
          top={0}
          left={0}
          right={0}
          bottom={0}
          bg="$bgApp"
          overflow="hidden"
          outlineWidth={1}
          outlineColor="$neutral3"
          $theme-dark={FRAME_DARK_STYLE}
          $gtMd={FRAME_WIDE_STYLE}
          style={FRAME_STYLE}
        >
          <SupportPanelContext.Provider value={context}>
            <NavigationIndependentTree>
              <BaseNavigationContainer
                ref={container}
                theme={navigationTheme}
                initialState={initialState}
                onReady={trackPage}
                onStateChange={trackPage}
              >
                <PageTypeContext.Provider value={PAGE_TYPE}>
                  {/* Detached, the page behind would be blank at once and the
                      next one would slide in over nothing. */}
                  <Stack.Navigator
                    detachInactiveScreens={false}
                    screenOptions={screenOptions}
                    screenLayout={renderPage}
                  >
                    {IntercomRouter.map(({ name, component }) => (
                      <Stack.Screen
                        key={name}
                        name={name}
                        component={component}
                      />
                    ))}
                  </Stack.Navigator>
                </PageTypeContext.Provider>
              </BaseNavigationContainer>
            </NavigationIndependentTree>
          </SupportPanelContext.Provider>
        </YStack>
      </OverlayView>
    </>
  );
}
