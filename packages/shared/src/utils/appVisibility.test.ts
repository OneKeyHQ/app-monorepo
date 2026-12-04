import platformEnv from '../platformEnv';

import {
  getCurrentVisibilityState,
  onVisibilityStateChange,
} from './appVisibility';

jest.mock('../platformEnv', () => ({
  __esModule: true,
  default: {
    isDesktop: false,
    isExtension: false,
    isExtensionUi: false,
    isNative: false,
  },
}));

const mockPlatformEnv = platformEnv as {
  isDesktop: boolean;
  isExtension: boolean;
  isExtensionUi: boolean;
  isNative: boolean;
};

function installBrowserEventTargets() {
  const documentTarget = new EventTarget();
  const windowTarget = new EventTarget();
  const testDocument = Object.assign(documentTarget, {
    visibilityState: 'visible' as DocumentVisibilityState,
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: testDocument,
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: windowTarget,
  });
  return { documentTarget, testDocument, windowTarget };
}

const originalDocument = Object.getOwnPropertyDescriptor(
  globalThis,
  'document',
);
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');

beforeEach(() => {
  mockPlatformEnv.isDesktop = false;
  mockPlatformEnv.isExtension = false;
  mockPlatformEnv.isExtensionUi = false;
  mockPlatformEnv.isNative = false;
});

afterEach(() => {
  if (originalDocument) {
    Object.defineProperty(globalThis, 'document', originalDocument);
  } else {
    Reflect.deleteProperty(globalThis, 'document');
  }
  if (originalWindow) {
    Object.defineProperty(globalThis, 'window', originalWindow);
  } else {
    Reflect.deleteProperty(globalThis, 'window');
  }
});

describe('onVisibilityStateChange in browser runtimes', () => {
  it('ignores window focus changes and reacts to document visibility changes', () => {
    const { documentTarget, testDocument, windowTarget } =
      installBrowserEventTargets();
    const listener = jest.fn();
    const unsubscribe = onVisibilityStateChange(listener);

    windowTarget.dispatchEvent(new Event('blur'));
    windowTarget.dispatchEvent(new Event('focus'));
    expect(listener).not.toHaveBeenCalled();

    testDocument.visibilityState = 'hidden';
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    expect(listener).toHaveBeenLastCalledWith(false);

    testDocument.visibilityState = 'visible';
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    expect(listener).toHaveBeenLastCalledWith(true);

    unsubscribe();
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('preserves window focus changes for extension UI runtimes', () => {
    mockPlatformEnv.isExtension = true;
    mockPlatformEnv.isExtensionUi = true;
    const { documentTarget, testDocument, windowTarget } =
      installBrowserEventTargets();
    const listener = jest.fn();
    const unsubscribe = onVisibilityStateChange(listener);

    windowTarget.dispatchEvent(new Event('blur'));
    expect(listener).toHaveBeenLastCalledWith(false);

    windowTarget.dispatchEvent(new Event('focus'));
    expect(listener).toHaveBeenLastCalledWith(true);

    testDocument.visibilityState = 'hidden';
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    expect(listener).toHaveBeenLastCalledWith(false);

    unsubscribe();
    windowTarget.dispatchEvent(new Event('focus'));
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('ignores window focus changes in extension background runtimes', () => {
    mockPlatformEnv.isExtension = true;
    mockPlatformEnv.isExtensionUi = false;
    const { documentTarget, testDocument, windowTarget } =
      installBrowserEventTargets();
    const listener = jest.fn();
    const unsubscribe = onVisibilityStateChange(listener);

    windowTarget.dispatchEvent(new Event('blur'));
    windowTarget.dispatchEvent(new Event('focus'));
    expect(listener).not.toHaveBeenCalled();

    testDocument.visibilityState = 'hidden';
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    expect(listener).toHaveBeenLastCalledWith(false);

    unsubscribe();
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('getCurrentVisibilityState in browser runtimes', () => {
  it('keeps web visibility independent of document focus', () => {
    const { testDocument } = installBrowserEventTargets();
    Object.assign(testDocument, {
      visibilityState: 'visible',
      hasFocus: () => false,
    });
    expect(getCurrentVisibilityState()).toBe(true);
  });

  it('treats an unfocused extension UI document as hidden', () => {
    mockPlatformEnv.isExtension = true;
    mockPlatformEnv.isExtensionUi = true;
    const { testDocument } = installBrowserEventTargets();
    Object.assign(testDocument, {
      visibilityState: 'visible',
      hasFocus: () => false,
    });
    expect(getCurrentVisibilityState()).toBe(false);
    Object.assign(testDocument, { hasFocus: () => true });
    expect(getCurrentVisibilityState()).toBe(true);
    testDocument.visibilityState = 'hidden';
    expect(getCurrentVisibilityState()).toBe(false);
  });

  it('keeps extension background visible when its document lacks focus', () => {
    mockPlatformEnv.isExtension = true;
    mockPlatformEnv.isExtensionUi = false;
    const { testDocument } = installBrowserEventTargets();
    Object.assign(testDocument, {
      visibilityState: 'visible',
      hasFocus: () => false,
    });
    expect(getCurrentVisibilityState()).toBe(true);
    testDocument.visibilityState = 'hidden';
    expect(getCurrentVisibilityState()).toBe(false);
  });
});

describe('onVisibilityStateChange in the desktop renderer', () => {
  const originalDesktopApi = globalThis.desktopApi;
  afterEach(() => {
    globalThis.desktopApi = originalDesktopApi;
  });

  function installDesktopAppState() {
    mockPlatformEnv.isDesktop = true;
    let emit: (state: unknown) => void = () => undefined;
    globalThis.desktopApi = {
      onAppState: (cb: (state: unknown) => void) => {
        emit = cb;
        return () => undefined;
      },
    } as unknown as typeof globalThis.desktopApi;
    return { emit: (state: unknown) => emit(state) };
  }

  it('reports an unknown app state as hidden by default', () => {
    const { emit } = installDesktopAppState();
    const callback = jest.fn();
    onVisibilityStateChange(callback);
    emit(undefined);
    expect(callback).toHaveBeenCalledWith(false);
  });

  it('skips an unknown app state when asked to', () => {
    const { emit } = installDesktopAppState();
    const callback = jest.fn();
    onVisibilityStateChange(callback, { ignoreUnknownDesktopState: true });
    emit(undefined);
    expect(callback).not.toHaveBeenCalled();
    emit('blur');
    emit('active');
    expect(callback.mock.calls).toEqual([[false], [true]]);
  });

  it('follows the window visibility instead of its focus when asked to', () => {
    const { emit } = installDesktopAppState();
    const { documentTarget, testDocument } = installBrowserEventTargets();
    const callback = jest.fn();
    const unsubscribe = onVisibilityStateChange(callback, {
      ignoreDesktopFocus: true,
    });

    emit('blur');
    emit(undefined);
    emit('active');
    expect(callback).not.toHaveBeenCalled();

    testDocument.visibilityState = 'hidden';
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    expect(callback).toHaveBeenLastCalledWith(false);

    testDocument.visibilityState = 'visible';
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    expect(callback).toHaveBeenLastCalledWith(true);

    unsubscribe();
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    expect(callback).toHaveBeenCalledTimes(2);
  });
});

describe('getCurrentVisibilityState in the desktop renderer', () => {
  const originalDesktopApi = globalThis.desktopApi;
  afterEach(() => {
    globalThis.desktopApi = originalDesktopApi;
  });

  function installUnfocusedDesktopWindow() {
    mockPlatformEnv.isDesktop = true;
    globalThis.desktopApi = {
      isFocused: () => false,
    } as unknown as typeof globalThis.desktopApi;
    return installBrowserEventTargets();
  }

  it('reports an unfocused window as hidden by default', () => {
    installUnfocusedDesktopWindow();
    expect(getCurrentVisibilityState()).toBe(false);
  });

  it('reports a shown window as visible without focus when asked to', () => {
    const { testDocument } = installUnfocusedDesktopWindow();
    expect(getCurrentVisibilityState({ ignoreDesktopFocus: true })).toBe(true);
    testDocument.visibilityState = 'hidden';
    expect(getCurrentVisibilityState({ ignoreDesktopFocus: true })).toBe(false);
  });
});
