/** @jest-environment jsdom */

import { StrictMode, createRef } from 'react';

import { useNavigation } from '@react-navigation/native';
import {
  act,
  fireEvent,
  render,
  screen as testScreen,
} from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { ScanCamera } from './index.native';

import type { IScanCameraRef, IScanFocusRequest } from './types';
import type { IMultiQrSymbol } from '../../utils/multiQrSymbols';

type ITorchListener = (
  generation: number,
  available: boolean,
  enabled: boolean,
) => void;
type IViewProps = {
  hybridRef: (view: unknown) => void;
  active: boolean;
  cameraId?: string;
  frozen?: boolean;
  focusRequest?: IScanFocusRequest;
  onPreviewTap?: (generation: number) => void;
  onFrameSymbols?: (symbols: IMultiQrSymbol[], generation: number) => void;
  onReady: (generation: number, cameraId?: string) => void;
  onFrameText: (text: string, generation: number) => void;
  onError: (code: string, message: string, generation: number) => void;
};
type ITransitionEvent = { data: { closing: boolean } };
type IEventName =
  | 'transitionStart'
  | 'transitionEnd'
  | 'gestureCancel'
  | 'focus'
  | 'blur';
type IListener = (event: ITransitionEvent) => void;
type ITestNavigation = {
  getParent: () => ITestNavigation | undefined;
  isFocused: jest.Mock<boolean, []>;
  dispatch: jest.Mock;
  addListener: (name: IEventName, listener: IListener) => () => boolean;
  emit: (name: IEventName, event?: ITransitionEvent) => void;
};

let mockViewProps: IViewProps | undefined;
let mockViewMounts = 0;
let mockViewUnmounts = 0;

let mockAppStateChange: (state: string) => void;
jest.mock('react-native', () => ({
  AppState: {
    addEventListener: (_name: string, listener: typeof mockAppStateChange) => {
      mockAppStateChange = listener;
      return { remove: jest.fn() };
    },
  },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: { scan_flashlight__title: 'Flashlight' },
}));
jest.mock('@onekeyhq/components', () => ({
  IconButton: (props: {
    accessibilityLabel: string;
    role: string;
    'aria-checked': boolean;
    icon: string;
    onPress: () => void;
  }) => (
    <button
      type="button"
      role={props.role}
      aria-label={props.accessibilityLabel}
      aria-checked={props['aria-checked']}
      onClick={props.onPress}
    >
      {props.icon}
    </button>
  ),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeIOSMacCatalyst: false },
}));
jest.mock('@react-navigation/native', () => ({ useNavigation: jest.fn() }));
jest.mock('react-native-nitro-modules', () => ({
  callback: <T,>(fn: T) => fn,
}));
jest.mock('@onekeyfe/react-native-qr-scanner', () => {
  const React = require('react') as typeof import('react');
  return {
    QrScannerView: (props: IViewProps) => {
      mockViewProps = props;
      React.useEffect(() => {
        mockViewMounts += 1;
        return () => {
          mockViewUnmounts += 1;
        };
      }, []);
      return null;
    },
  };
});

function createNavigation(parent?: ITestNavigation): ITestNavigation {
  const listeners = new Map<IEventName, Set<IListener>>();
  return {
    getParent: () => parent,
    isFocused: jest.fn(() => true),
    dispatch: jest.fn(),
    addListener: (name: IEventName, listener: IListener) => {
      const callbacks = listeners.get(name) ?? new Set<IListener>();
      callbacks.add(listener);
      listeners.set(name, callbacks);
      return () => callbacks.delete(listener);
    },
    emit: (
      name: IEventName,
      event: ITransitionEvent = { data: { closing: false } },
    ) => {
      listeners.get(name)?.forEach((listener) => listener(event));
    },
  };
}

function view() {
  if (!mockViewProps) {
    throw new OneKeyLocalError('QrScannerView was not rendered');
  }
  return mockViewProps;
}

function useTestNavigation(screen: ITestNavigation) {
  jest
    .mocked(useNavigation)
    .mockReturnValue(screen as unknown as ReturnType<typeof useNavigation>);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockViewProps = undefined;
  mockViewMounts = 0;
  mockViewUnmounts = 0;
});

function attachTorch() {
  const setTorch = jest.fn();
  const setTorchListener = jest.fn<void, [ITorchListener]>();
  act(() => view().hybridRef({ setTorch, setTorchListener }));
  const listener = setTorchListener.mock.calls[0][0];
  return {
    setTorch,
    report: (...args: Parameters<ITorchListener>) =>
      act(() => listener(...args)),
  };
}

test('torch follows the device while live frames keep the same capture', () => {
  useTestNavigation(createNavigation());
  const scan = jest.fn();
  render(<ScanCamera handleScanResult={scan} />);
  const { onFrameText } = view();
  const torch = attachTorch();
  torch.report(1, true, false);
  expect(testScreen.queryByRole('switch')).toBeNull();
  act(() => view().onReady(1, 'back'));
  torch.report(1, true, false);
  const button = testScreen.getByRole('switch', {
    name: 'Flashlight',
    checked: false,
  });
  expect(button.textContent).toBe('NoFlashOutline');
  fireEvent.click(button);
  expect(torch.setTorch).toHaveBeenCalledWith(1, true);
  torch.report(1, true, false);
  expect(button.getAttribute('aria-checked')).toBe('false');
  fireEvent.click(button);
  torch.report(1, true, true);
  expect(button.getAttribute('aria-checked')).toBe('true');
  expect(button.textContent).toBe('FlashSolid');
  onFrameText('demo', 1);
  fireEvent.click(button);
  expect(torch.setTorch).toHaveBeenLastCalledWith(1, false);
  torch.report(1, true, false);
  expect(view().onFrameText).toBe(onFrameText);
  expect(mockViewMounts).toBe(1);
  expect(scan.mock.calls).toEqual([['demo']]);
});

test('legacy views, missing flash, retired camera and errors hide the switch', () => {
  useTestNavigation(createNavigation());
  const { rerender } = render(<ScanCamera cameraId="missing" />);
  act(() => {
    view().hybridRef({});
    view().onReady(1);
  });
  expect(view()).not.toHaveProperty('torch');
  expect(testScreen.queryByRole('switch')).toBeNull();
  const torch = attachTorch();
  torch.report(1, false, false);
  expect(testScreen.queryByRole('switch')).toBeNull();
  torch.report(1, true, true);
  rerender(<ScanCamera focusRequest={{ id: 1, x: 0.5, y: 0.5 }} />);
  expect(view().cameraId).toBe('');
  rerender(<ScanCamera />);
  expect(view().focusRequest).toEqual({ id: 0, x: -1, y: -1 });
  act(() => view().onReady(2, 'front'));
  torch.report(1, true, true);
  expect(testScreen.queryByRole('switch')).toBeNull();
  act(() => view().onReady(3, 'back'));
  torch.report(3, true, true);
  act(() => view().onError('permission-denied', '', 3));
  torch.report(3, true, true);
  expect(testScreen.queryByRole('switch')).toBeNull();
});

test('background, freeze, blur and disposal retire torch state', () => {
  const navigation = createNavigation();
  useTestNavigation(navigation);
  const ref = createRef<IScanCameraRef>();
  const { rerender } = render(<ScanCamera ref={ref} />);
  const torch = attachTorch();
  act(() => view().onReady(1));
  torch.report(1, true, true);
  act(() => mockAppStateChange('background'));
  expect(torch.setTorch).toHaveBeenCalledWith(1, false);
  torch.report(1, false, false);
  expect(testScreen.queryByRole('switch')).toBeNull();
  act(() => mockAppStateChange('active'));
  torch.report(1, true, false);
  expect(testScreen.getByRole('switch', { checked: false })).toBeTruthy();
  rerender(<ScanCamera ref={ref} frozen />);
  expect(testScreen.queryByRole('switch')).toBeNull();
  rerender(<ScanCamera ref={ref} frozen={false} />);
  torch.report(1, true, true);
  navigation.isFocused.mockReturnValue(false);
  act(() => navigation.emit('blur'));
  expect(view().active).toBe(false);
  expect(testScreen.queryByRole('switch')).toBeNull();
  navigation.isFocused.mockReturnValue(true);
  act(() => navigation.emit('focus'));
  const resumed = attachTorch();
  act(() => view().onReady(1));
  torch.report(1, true, true);
  expect(testScreen.queryByRole('switch')).toBeNull();
  resumed.report(1, true, false);
  expect(testScreen.getByRole('switch', { checked: false })).toBeTruthy();
  act(() => ref.current?.dispose());
  resumed.report(1, true, true);
  expect(testScreen.queryByRole('switch')).toBeNull();
  expect(view().active).toBe(false);
});

test('parent dismissal pauses at once and a cancelled gesture resumes the same camera', () => {
  const root = createNavigation();
  const modal = createNavigation(root);
  const screen = createNavigation(modal);
  useTestNavigation(screen);
  const handleScanResult = jest.fn();

  const { unmount } = render(
    <ScanCamera handleScanResult={handleScanResult} />,
  );
  expect(view().active).toBe(true);
  const { onFrameText, onReady } = view();
  onReady(1);

  act(() => {
    modal.emit('transitionStart', { data: { closing: true } });
    // The frame arrives before React commits the paused view.
    onFrameText('late', 1);
  });
  expect(handleScanResult).not.toHaveBeenCalled();
  expect(view().active).toBe(false);

  act(() => modal.emit('gestureCancel'));
  expect(view().active).toBe(true);
  onFrameText('old generation', 1);
  view().onFrameText('premature new generation', 1);
  onReady(10);
  onFrameText('late ready from the old view', 10);
  expect(handleScanResult).not.toHaveBeenCalled();

  view().onReady(1);
  view().onFrameText('valid', 1);
  expect(handleScanResult).toHaveBeenCalledWith('valid');
  expect(mockViewMounts).toBe(2);
  expect(mockViewUnmounts).toBe(1);

  const resumed = view();
  unmount();
  resumed.onFrameText('after-unmount', 1);
  expect(handleScanResult).toHaveBeenCalledTimes(1);
  expect(screen.dispatch).not.toHaveBeenCalled();
});

test('a batched pause and resume restart capture and reject the retired view', () => {
  const screen = createNavigation();
  useTestNavigation(screen);
  const handleScanResult = jest.fn();
  render(<ScanCamera cameraId="back" handleScanResult={handleScanResult} />);
  const retired = view();
  retired.onReady(1);

  act(() => {
    screen.emit('transitionStart', { data: { closing: true } });
    screen.emit('gestureCancel');
    retired.onFrameText('late before commit', 1);
  });

  expect(view().active).toBe(true);
  expect(view().cameraId).toBe('back');
  expect(mockViewMounts).toBe(2);
  retired.onReady(2);
  retired.onFrameText('late after commit', 2);
  view().onReady(1);
  view().onFrameText('resumed', 1);
  expect(handleScanResult.mock.calls).toEqual([['resumed']]);
});

test('one cancelled transition cannot resume capture paused by another ancestor', () => {
  const root = createNavigation();
  const screen = createNavigation(root);
  useTestNavigation(screen);

  render(<ScanCamera />);
  act(() => {
    root.emit('transitionStart', { data: { closing: true } });
    screen.emit('transitionStart', { data: { closing: true } });
    root.emit('gestureCancel');
  });
  expect(view().active).toBe(false);

  act(() => screen.emit('gestureCancel'));
  expect(view().active).toBe(true);
});

test('focus loss and return transition control when capture restarts', () => {
  const screen = createNavigation();
  useTestNavigation(screen);
  render(<ScanCamera />);

  act(() => screen.emit('transitionStart', { data: { closing: true } }));
  screen.isFocused.mockReturnValue(false);
  act(() => screen.emit('blur'));
  act(() => screen.emit('gestureCancel'));
  expect(view().active).toBe(false);

  act(() => screen.emit('transitionStart', { data: { closing: true } }));
  screen.isFocused.mockReturnValue(true);
  act(() => screen.emit('focus'));
  expect(view().active).toBe(false);
  act(() => screen.emit('transitionEnd', { data: { closing: false } }));
  expect(view().active).toBe(true);
  expect(mockViewMounts).toBe(2);
});

test('frames of an older capture generation are dropped', () => {
  const screen = createNavigation();
  useTestNavigation(screen);
  const handleScanResult = jest.fn();
  render(<ScanCamera handleScanResult={handleScanResult} />);

  view().onReady(3);
  view().onFrameText('stale', 2);
  view().onFrameText('current', 3);
  expect(handleScanResult.mock.calls).toEqual([['current']]);
});

test('explicit dispose blocks later resume and QR delivery', () => {
  const screen = createNavigation();
  useTestNavigation(screen);
  const scannerRef = createRef<IScanCameraRef>();
  const handleScanResult = jest.fn();
  render(<ScanCamera ref={scannerRef} handleScanResult={handleScanResult} />);
  const { onFrameText } = view();

  act(() => scannerRef.current?.dispose());
  expect(view().active).toBe(false);
  act(() => screen.emit('gestureCancel'));
  act(() => screen.emit('focus'));
  expect(view().active).toBe(false);
  onFrameText('disposed', 1);
  expect(handleScanResult).not.toHaveBeenCalled();
});

test('camera errors map to error codes', () => {
  const screen = createNavigation();
  useTestNavigation(screen);
  const onCameraError = jest.fn();
  render(<ScanCamera onCameraError={onCameraError} />);

  view().onError('permission-denied', 'denied', 1);
  view().onError('something-new', 'unknown', 1);
  expect(onCameraError.mock.calls).toEqual([
    ['permission-denied'],
    ['decoder-unavailable'],
  ]);
});

test('DeviceStage overlay scans after StrictMode effect replay without navigation', () => {
  const handleScanResult = jest.fn();
  render(
    <StrictMode>
      <ScanCamera disableNavigationGuard handleScanResult={handleScanResult} />
    </StrictMode>,
  );

  expect(useNavigation).not.toHaveBeenCalled();
  expect(view().active).toBe(true);
  expect(view()).not.toHaveProperty('disableNavigationGuard');
  view().onReady(1);
  view().onFrameText('overlay-frame', 1);
  expect(handleScanResult).toHaveBeenCalledWith('overlay-frame');
});

test('passes the chosen camera through and reports each ready camera', () => {
  const screen = createNavigation();
  useTestNavigation(screen);
  const onCameraReady = jest.fn();
  const { rerender } = render(
    <ScanCamera cameraId="front" onCameraReady={onCameraReady} />,
  );
  expect(view().cameraId).toBe('front');
  view().onReady(1, 'built-in-back');
  rerender(<ScanCamera cameraId="back" onCameraReady={onCameraReady} />);
  expect(view().cameraId).toBe('back');
  view().onReady(2, 'back');
  expect(onCameraReady.mock.calls).toEqual([['built-in-back'], ['back']]);
});

test('falls back from a missing camera without clearing a Nitro string prop', () => {
  useTestNavigation(createNavigation());
  const onCameraReady = jest.fn();
  const { rerender } = render(
    <ScanCamera cameraId="disconnected" onCameraReady={onCameraReady} />,
  );
  expect(view().cameraId).toBe('disconnected');

  rerender(<ScanCamera onCameraReady={onCameraReady} />);
  expect(view().cameraId).toBe('');
  view().onReady(1, 'back');
  expect(onCameraReady).toHaveBeenCalledWith('back');

  rerender(<ScanCamera cameraId="front" onCameraReady={onCameraReady} />);
  expect(view().cameraId).toBe('front');
  expect(mockViewMounts).toBe(1);
});

test('resets focus without removing the Nitro object or replaying a tap', () => {
  useTestNavigation(createNavigation());
  const { rerender } = render(<ScanCamera />);
  const idle = view().focusRequest;
  expect(idle).toEqual({ id: 0, x: -1, y: -1 });

  const first = { id: 1, x: 0.25, y: 0.75 };
  rerender(<ScanCamera focusRequest={first} />);
  expect(view().focusRequest).toEqual(first);
  rerender(<ScanCamera />);
  expect(view().focusRequest).toBe(idle);

  const next = { id: 2, x: 0.5, y: 0.5 };
  rerender(<ScanCamera focusRequest={next} />);
  expect(view().focusRequest).toEqual(next);
  expect(mockViewMounts).toBe(1);
});

test('sends the overlay focus point with unfreeze and drops taps from a retired capture', () => {
  const screen = createNavigation();
  useTestNavigation(screen);
  const onPreviewTap = jest.fn();
  const { rerender } = render(
    <ScanCamera frozen onPreviewTap={onPreviewTap} />,
  );
  const oldView = view();
  act(() => oldView.onReady(1, 'camera'));
  const focusRequest = { id: 1, x: 0.25, y: 0.75 };
  rerender(
    <ScanCamera
      frozen={false}
      focusRequest={focusRequest}
      onPreviewTap={onPreviewTap}
    />,
  );
  expect(view().frozen).toBe(false);
  expect(view().focusRequest).toEqual(focusRequest);
  act(() => view().onPreviewTap?.(1));
  expect(onPreviewTap).toHaveBeenCalledTimes(1);

  act(() => {
    screen.emit('transitionStart', { data: { closing: true } });
    screen.emit('gestureCancel');
  });
  act(() => oldView.onPreviewTap?.(1));
  expect(onPreviewTap).toHaveBeenCalledTimes(1);
});

test('drops Nitro callbacks queued before freeze when the capture resumes at the same generation', () => {
  const screen = createNavigation();
  useTestNavigation(screen);
  const handleScanResult = jest.fn();
  const onFrameSymbols = jest.fn();
  const handlers = { handleScanResult, onFrameSymbols };
  const { rerender } = render(<ScanCamera {...handlers} />);
  const previous = view();
  act(() => previous.onReady(1, 'camera'));

  rerender(<ScanCamera {...handlers} frozen />);
  const old = [{ text: 'old', centerX: 0.2, centerY: 0.5 }];
  act(() => previous.onFrameText('old', 1));
  rerender(<ScanCamera {...handlers} frozen={false} />);
  act(() => {
    previous.onFrameText('old', 1);
    previous.onFrameSymbols?.(old, 1);
  });
  expect(handleScanResult).not.toHaveBeenCalled();
  expect(onFrameSymbols).not.toHaveBeenCalled();

  const fresh = [{ ...old[0], text: 'fresh' }];
  act(() => {
    view().onFrameText('fresh', 1);
    view().onFrameSymbols?.(fresh, 1);
  });
  expect(handleScanResult).toHaveBeenCalledWith('fresh');
  expect(onFrameSymbols).toHaveBeenCalledWith({
    coordinateSpace: 'view',
    symbols: fresh,
  });
});

test('delivers queued Nitro frames when frozen changes from omitted to false', () => {
  const screen = createNavigation();
  useTestNavigation(screen);
  const handleScanResult = jest.fn();
  const onFrameSymbols = jest.fn();
  const handlers = { handleScanResult, onFrameSymbols };
  const { rerender } = render(<ScanCamera {...handlers} />);
  const previous = view();
  act(() => previous.onReady(1, 'camera'));

  rerender(<ScanCamera {...handlers} frozen={false} />);
  const symbols = [{ text: 'fresh', centerX: 0.2, centerY: 0.5 }];
  act(() => {
    previous.onFrameText('fresh', 1);
    previous.onFrameSymbols?.(symbols, 1);
  });
  expect(handleScanResult).toHaveBeenCalledWith('fresh');
  expect(onFrameSymbols).toHaveBeenCalledWith({
    coordinateSpace: 'view',
    symbols,
  });
});
