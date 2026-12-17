/** @jest-environment jsdom */

import { act, fireEvent, render } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  HardwareStageOverlayContainer,
  registerHardwareStageBackHandler,
} from './HardwareStageOverlayContainer';

import type { IOverlayViewProps } from '@onekeyfe/react-native-native-overlay';

let mockStage: { step: string } | undefined;
let mockOverlayProps: IOverlayViewProps;
let mockHostDismissed: () => void;
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useDeviceStageAtom: () => [mockStage],
}));
jest.mock('@onekeyfe/react-native-native-overlay', () => {
  // Exercise the real store and controller, replacing only the native view.
  const path = jest.requireActual<typeof import('path')>('path');
  const { useOverlayController } = jest.requireActual<{
    useOverlayController: (props: IOverlayViewProps) => {
      mounted: boolean;
      onHostDismissed: () => void;
    };
  }>(
    path.join(
      path.dirname(
        require.resolve('@onekeyfe/react-native-native-overlay/package.json'),
      ),
      'src/useOverlayController',
    ),
  );
  return {
    OverlayView: (props: IOverlayViewProps) => {
      const controller = useOverlayController(props);
      mockOverlayProps = props;
      mockHostDismissed = controller.onHostDismissed;
      return controller.mounted ? props.children : null;
    },
  };
});
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeAndroid: true, isNativeIOS: false },
}));

const nativeEnv = platformEnv as {
  isNativeAndroid: boolean;
  isNativeIOS: boolean;
};

afterEach(() => {
  mockStage = undefined;
  nativeEnv.isNativeAndroid = true;
  nativeEnv.isNativeIOS = false;
});

describe.each(['iOS', 'Android'])('%s hardware host', (platform) => {
  beforeEach(() => {
    nativeEnv.isNativeAndroid = platform === 'Android';
    nativeEnv.isNativeIOS = platform === 'iOS';
  });

  it('shows the next PIN request after system dismissal while idle', () => {
    const stage = (step: string) => {
      mockStage = { step };
      return (
        <HardwareStageOverlayContainer>
          {step === 'pinOnApp' ? <button type="button">PIN</button> : null}
        </HardwareStageOverlayContainer>
      );
    };
    const { getByRole, queryByRole, rerender } = render(stage('off'));
    act(() => mockHostDismissed());
    expect(queryByRole('button')).toBeNull();
    rerender(stage('connecting'));
    rerender(stage('pinOnApp'));
    const pin = getByRole('button', { name: 'PIN' });
    rerender(stage('pinOnApp'));
    expect(getByRole('button')).toBe(pin);
    rerender(stage('off'));
    expect(queryByRole('button')).toBeNull();
    rerender(stage('processing'));
    rerender(stage('pinOnApp'));
    expect(getByRole('button')).not.toBeNull();
  });

  it('restores an active PIN once and ignores a stale dismissal', () => {
    mockStage = { step: 'pinOnApp' };
    const onPress = jest.fn();
    const { getByRole } = render(
      <HardwareStageOverlayContainer>
        <button type="button" onClick={onPress}>
          PIN
        </button>
      </HardwareStageOverlayContainer>,
    );
    const originalClose = mockOverlayProps.onClose;
    act(() => mockHostDismissed());
    const restored = getByRole('button');
    act(() => originalClose?.('system'));
    expect(getByRole('button')).toBe(restored);
    expect(onPress).not.toHaveBeenCalled();
    fireEvent.click(restored);
    expect(onPress).toHaveBeenCalledTimes(1);
    act(() => mockHostDismissed());
    const latest = getByRole('button');
    expect(latest).not.toBe(restored);
    act(() => originalClose?.('system'));
    expect(getByRole('button')).toBe(latest);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('leaves a healthy host alone on ordinary close callbacks', () => {
    const { getByTestId } = render(
      <HardwareStageOverlayContainer>
        <div data-testid="stage-body" />
      </HardwareStageOverlayContainer>,
    );
    const body = getByTestId('stage-body');
    act(() => mockOverlayProps.onClose?.('programmatic'));
    act(() => mockOverlayProps.onClose?.('replaced'));
    expect(getByTestId('stage-body')).toBe(body);
  });
});

it('leaves non-native overlay lifecycles unchanged', () => {
  nativeEnv.isNativeAndroid = false;
  render(<HardwareStageOverlayContainer />);
  expect(mockOverlayProps.onClose).toBeUndefined();
});

it('intercepts Android Back above dialogs even before the stage driver registers', () => {
  mockStage = { step: 'loading' };
  const { getByTestId } = render(
    <HardwareStageOverlayContainer>
      <div data-testid="stage-body">Stage</div>
    </HardwareStageOverlayContainer>,
  );
  expect(mockOverlayProps.dismissOnBackPress).toBe(true);
  expect(mockOverlayProps.blocking).toBe(false);
  expect(mockOverlayProps.backdrop).toBe(false);
  expect(mockOverlayProps.animation).toEqual({ enter: { type: 'none' } });
  expect(getByTestId('stage-body')).not.toBeNull();
  expect(() => mockOverlayProps.onRequestDismiss?.('back')).not.toThrow();
});

it('routes Back to the current driver and ignores stale registration cleanup', () => {
  mockStage = { step: 'loading' };
  render(<HardwareStageOverlayContainer />);
  const first = jest.fn(() => true);
  const second = jest.fn(() => true);
  const unregisterFirst = registerHardwareStageBackHandler(first);
  const unregisterSecond = registerHardwareStageBackHandler(second);
  unregisterFirst();
  act(() => mockHostDismissed());
  expect(second).not.toHaveBeenCalled();
  expect(mockOverlayProps.dismissOnBackPress).toBe(true);
  mockOverlayProps.onRequestDismiss?.('back');
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
  unregisterSecond();
  expect(() => mockOverlayProps.onRequestDismiss?.('back')).not.toThrow();
});

it('does not intercept Back when the stage is off or platform is not Android', () => {
  mockStage = { step: 'off' };
  const { rerender } = render(<HardwareStageOverlayContainer />);
  expect(mockOverlayProps.dismissOnBackPress).toBe(false);

  mockStage = { step: 'loading' };
  nativeEnv.isNativeAndroid = false;
  rerender(<HardwareStageOverlayContainer />);
  expect(mockOverlayProps.dismissOnBackPress).toBe(false);
});
