/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  HardwareStageOverlayContainer,
  registerHardwareStageBackHandler,
} from './HardwareStageOverlayContainer';

import type { IOverlayViewProps } from '@onekeyfe/react-native-native-overlay';

// Keep the pad's input and validation logic. Replace only native controls
// and animation dependencies unavailable in jsdom.
jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('../../../../../components/src/content/deviceScene', () => ({}));
jest.mock('../../../../../components/src/forms/Input', () => ({}));
jest.mock(
  '../../../../../components/src/hooks/useKeyboardController',
  () => ({}),
);
jest.mock(
  '../../../../../components/src/composite/DeviceStage/PreferenceCapsule',
  () => ({}),
);
jest.mock('../../../../../components/src/primitives', () => {
  const Box = ({
    children,
    testID,
    onPress,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
  }) =>
    onPress ? (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ) : (
      <div>{children}</div>
    );
  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    SizableText: Box,
    Haptics: { selection: jest.fn() },
    Icon: () => null,
  };
});
jest.mock('react-native-reanimated', () => {
  const transition = { duration: () => ({ easing: jest.fn() }) };
  return {
    __esModule: true,
    default: { View: 'div' },
    FadeIn: transition,
    LinearTransition: transition,
    useAnimatedStyle: () => ({}),
    useSharedValue: (value: number) => ({ value }),
  };
});

// The Jest alias for @onekeyhq/components maps every subpath to a stub.
const { PinPad } = jest.requireActual<
  typeof import('@onekeyhq/components/src/composite/DeviceStage/AppInputs')
>('../../../../../components/src/composite/DeviceStage/AppInputs');
const { ImperativeOverlayMountBody, ImperativeOverlayMountHost } =
  jest.requireActual<
    typeof import('@onekeyhq/components/src/shared/imperativeOverlayMount')
  >('../../../../../components/src/shared/imperativeOverlayMount');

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

  it('clears partial input and answers the pending PIN request only on confirmation', () => {
    mockStage = { step: 'pinOnApp' };
    const onSubmit = jest.fn();
    const { getByTestId, getByText, queryByText } = render(
      <>
        <ImperativeOverlayMountBody target="hardware-stage">
          <PinPad onSubmit={onSubmit} />
        </ImperativeOverlayMountBody>
        <HardwareStageOverlayContainer>
          <ImperativeOverlayMountHost target="hardware-stage" />
        </HardwareStageOverlayContainer>
      </>,
    );
    const press = (key: string) =>
      fireEvent.click(getByTestId(`device-stage-pin-key-${key}`));
    const hint = ETranslations.device_stage_pin_keypad__desc;
    press('7');
    expect(queryByText(hint)).toBeNull();
    const originalClose = mockOverlayProps.onClose;
    act(() => mockHostDismissed());
    expect(getByText(hint)).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();

    press('1');
    act(() => originalClose?.('system'));
    press('2');
    press('3');
    press('4');
    expect(onSubmit).not.toHaveBeenCalled();
    press('confirm');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('1234');

    act(() => mockHostDismissed());
    expect(getByText(hint)).toBeTruthy();
    expect(onSubmit).toHaveBeenCalledTimes(1);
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
