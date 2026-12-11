import platformEnv from '../platformEnv';

// Cross-platform visibility signal. Three entry points:
//
//   isAppVisible()              — cached boolean for hot paths
//   getCurrentVisibilityState() — live per-call read
//   onVisibilityStateChange(cb) — subscribe to transitions
//
// Platform signals:
//   Web / desktop renderer → document.visibilitychange
//   Desktop (Electron)     → desktopApi.onAppState (main-process focus), or
//                            document.visibilitychange with ignoreDesktopFocus
//   Mobile (RN)            → AppState 'change' event
//   Extension UI           → document.visibilitychange + window focus/blur
//   Extension service worker / unknown → defaults to visible (no signal)

export interface IAppVisibilityOptions {
  // Desktop reports a window without focus as hidden. Content that stays on
  // screen next to another app, such as a live chart, opts out: it is hidden
  // only while the window is hidden or minimized.
  ignoreDesktopFocus?: boolean;
}

let _visible = true;
let _initialized = false;

function _initOnce(): void {
  if (_initialized) return;
  _initialized = true;
  try {
    onVisibilityStateChange((visible) => {
      _visible = visible;
    });
    _visible = getCurrentVisibilityState();
  } catch {
    // Any subscription failure → never accidentally suppress work.
    _visible = true;
  }
}

export function isAppVisible(): boolean {
  _initOnce();
  return _visible;
}

export function getCurrentVisibilityState({
  ignoreDesktopFocus = false,
}: IAppVisibilityOptions = {}): boolean {
  if (platformEnv.isNative) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { AppState } =
      require('react-native') as typeof import('react-native');
    // currentState is null at launch while AppState retrieves it over the
    // bridge — treat null as active to avoid suppressing work during boot.
    // https://reactnative.dev/docs/appstate
    return AppState.currentState === 'active' || AppState.currentState === null;
  }
  if (platformEnv.isDesktop && !ignoreDesktopFocus) {
    try {
      return globalThis.desktopApi?.isFocused?.() ?? true;
    } catch {
      return true;
    }
  }
  if (typeof document !== 'undefined') {
    if (document.visibilityState !== 'visible') {
      return false;
    }
    // Extension UI also treats window blur as hidden (see onVisibilityStateChange).
    // Extension background documents are unfocused and must stay visible.
    if (
      platformEnv.isExtensionUi &&
      typeof document.hasFocus === 'function' &&
      !document.hasFocus()
    ) {
      return false;
    }
    return true;
  }
  return true;
}

function isKnownDesktopAppState(state: unknown) {
  return state === 'active' || state === 'background' || state === 'blur';
}

export function onVisibilityStateChange(
  callback: (visible: boolean) => void,
  {
    ignoreDesktopFocus = false,
    ignoreUnknownDesktopState = false,
  }: IAppVisibilityOptions & {
    // Electron resets the app state to undefined on fullscreen toggles while
    // the window keeps focus. Opt in to skip those signals instead of
    // reporting them as hidden.
    ignoreUnknownDesktopState?: boolean;
  } = {},
): () => void {
  if (platformEnv.isNative) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { AppState } =
      require('react-native') as typeof import('react-native');
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      callback(nextAppState === 'active');
    });
    return () => {
      subscription.remove();
    };
  }
  if (
    platformEnv.isDesktop &&
    !ignoreDesktopFocus &&
    globalThis.desktopApi?.onAppState
  ) {
    return globalThis.desktopApi.onAppState((state) => {
      if (ignoreUnknownDesktopState && !isKnownDesktopAppState(state)) return;
      callback(state === 'active');
    });
  }
  if (typeof document !== 'undefined') {
    const handleVisibilityStateChange = () => {
      callback(document.visibilityState === 'visible');
    };
    const handleWindowFocus = () => callback(true);
    const handleWindowBlur = () => callback(false);
    const extensionWindow =
      platformEnv.isExtensionUi && typeof globalThis.window !== 'undefined'
        ? globalThis.window
        : undefined;
    document.addEventListener(
      'visibilitychange',
      handleVisibilityStateChange,
      false,
    );
    extensionWindow?.addEventListener('focus', handleWindowFocus);
    extensionWindow?.addEventListener('blur', handleWindowBlur);
    return () => {
      document.removeEventListener(
        'visibilitychange',
        handleVisibilityStateChange,
        false,
      );
      extensionWindow?.removeEventListener('focus', handleWindowFocus);
      extensionWindow?.removeEventListener('blur', handleWindowBlur);
    };
  }
  return () => {};
}
