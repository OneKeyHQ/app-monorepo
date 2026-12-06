/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { AuthFailureCard } from './AuthPanels';

let mockIsDev = false;
let mockIsNativeAndroid = false;
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isDev() {
      return mockIsDev;
    },
    get isNativeAndroid() {
      return mockIsNativeAndroid;
    },
  },
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('../../primitives', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Div = ({
    children,
    onPress,
    testID,
    gap,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    testID?: string;
    gap?: string;
  }) =>
    React.createElement(
      'div',
      { onClick: onPress, 'data-testid': testID, 'data-gap': gap },
      children,
    );
  const Button = ({
    children,
    testID,
    onPress,
    size,
    disabled,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
    size?: string;
    disabled?: boolean;
  }) =>
    React.createElement(
      'button',
      { onClick: onPress, 'data-testid': testID, 'data-size': size, disabled },
      children,
    );

  return {
    Anchor: Div,
    Button,
    Icon: Div,
    SizableText: Div,
    Spinner: Div,
    Stack: Div,
    XStack: Div,
    YStack: Div,
  };
});

jest.mock('./StepText', () => ({
  StepText: ({ title, sub }: { title: string; sub?: string }) => (
    <>
      <span>{title}</span>
      <span>{sub}</span>
    </>
  ),
}));

describe('AuthFailureCard fail-closed actions', () => {
  beforeEach(() => {
    mockIsDev = false;
    mockIsNativeAndroid = false;
  });

  it('shows the Android preview before the developer action is unlocked', () => {
    mockIsNativeAndroid = true;
    const onContinueAnyway = jest.fn();
    render(
      <AuthFailureCard
        reason="unofficialDevice"
        onContinueAnyway={onContinueAnyway}
      />,
    );

    const skip = screen.getByTestId<HTMLButtonElement>(
      'device-stage-auth-dev-skip',
    );
    expect(skip.disabled).toBe(true);
    fireEvent.click(skip);
    expect(onContinueAnyway).not.toHaveBeenCalled();

    const trigger = screen.getByTestId('device-stage-auth-dev-skip-trigger');
    for (let i = 0; i < 10; i += 1) fireEvent.click(trigger);
    expect(skip.disabled).toBe(false);
    fireEvent.click(skip);
    expect(onContinueAnyway).toHaveBeenCalledTimes(1);
  });

  it.each(['unknown', 'unofficialDevice'] as const)(
    'keeps the developer action in the same large-button group for %s',
    (reason) => {
      render(
        <AuthFailureCard
          reason={reason}
          allowDevSkip
          onSupport={jest.fn()}
          onRetry={jest.fn()}
          onContinueAnyway={jest.fn()}
        />,
      );
      const skip = screen.getByTestId('device-stage-auth-dev-skip');
      const support = screen.getByTestId('device-stage-auth-support');
      expect(skip.getAttribute('data-size')).toBe('large');
      expect(skip.parentElement).toBe(support.parentElement);
      expect(skip.parentElement?.getAttribute('data-gap')).toBe('$2');
      if (reason === 'unknown') {
        expect(
          screen.getByTestId('device-stage-auth-retry').parentElement,
        ).toBe(skip.parentElement);
      }
    },
  );

  it.each(['unofficialDevice', 'unofficialFirmware'] as const)(
    'retains the hidden production override for %s and resets it between attempts',
    (reason) => {
      const onContinueAnyway = jest.fn();
      const { rerender } = render(
        <AuthFailureCard
          reason={reason}
          onContinueAnyway={onContinueAnyway}
          resetSignal={0}
        />,
      );
      const trigger = screen.getByTestId('device-stage-auth-dev-skip-trigger');
      for (let i = 0; i < 9; i += 1) fireEvent.click(trigger);
      expect(screen.queryByTestId('device-stage-auth-dev-skip')).toBeNull();
      fireEvent.click(trigger);
      fireEvent.click(screen.getByTestId('device-stage-auth-dev-skip'));
      expect(onContinueAnyway).toHaveBeenCalledTimes(1);
      expect(
        screen.queryByText(ETranslations.global_continue_anyway),
      ).toBeNull();

      rerender(
        <AuthFailureCard
          reason={reason}
          onContinueAnyway={onContinueAnyway}
          resetSignal={1}
        />,
      );
      expect(screen.queryByTestId('device-stage-auth-dev-skip')).toBeNull();
      fireEvent.click(trigger);
      expect(screen.queryByTestId('device-stage-auth-dev-skip')).toBeNull();
    },
  );

  it.each([
    'unofficialDevice',
    'unofficialFirmware',
    'network',
    'unavailable',
    'unknown',
    'defective',
  ] as const)(
    'allows developer overrides for %s without exposing them in normal production',
    (reason) => {
      const onContinueAnyway = jest.fn();
      const { rerender } = render(
        <AuthFailureCard reason={reason} onContinueAnyway={onContinueAnyway} />,
      );
      expect(screen.queryByTestId('device-stage-auth-dev-skip')).toBeNull();

      rerender(
        <AuthFailureCard
          reason={reason}
          allowDevSkip
          onContinueAnyway={onContinueAnyway}
        />,
      );
      fireEvent.click(screen.getByTestId('device-stage-auth-dev-skip'));
      expect(onContinueAnyway).toHaveBeenCalledTimes(1);

      rerender(
        <AuthFailureCard
          reason={reason}
          allowDevSkip={false}
          onContinueAnyway={onContinueAnyway}
        />,
      );
      expect(screen.queryByTestId('device-stage-auth-dev-skip')).toBeNull();

      mockIsDev = true;
      rerender(
        <AuthFailureCard reason={reason} onContinueAnyway={onContinueAnyway} />,
      );
      fireEvent.click(screen.getByTestId('device-stage-auth-dev-skip'));
      expect(onContinueAnyway).toHaveBeenCalledTimes(2);
    },
  );

  it('shows retry and support for an unknown result without a bypass action', () => {
    render(
      <AuthFailureCard
        reason="unknown"
        onRetry={jest.fn()}
        onSupport={jest.fn()}
      />,
    );

    expect(
      screen.getByText(ETranslations.send_verification_failure),
    ).toBeTruthy();
    expect(
      screen.getByText(ETranslations.global_unknown_error_retry_message),
    ).toBeTruthy();
    expect(
      screen.queryByText(
        ETranslations.device_auth_unofficial_device_detected_help_text,
      ),
    ).toBeNull();
    expect(screen.getByTestId('device-stage-auth-retry')).toBeTruthy();
    expect(screen.getByTestId('device-stage-auth-support')).toBeTruthy();
    expect(screen.queryByTestId('device-stage-auth-note-open')).toBeNull();
    expect(screen.queryByText(ETranslations.global_continue_anyway)).toBeNull();
  });

  it('only offers support for an unofficial device', () => {
    render(
      <AuthFailureCard
        reason="unofficialDevice"
        onRetry={jest.fn()}
        onSupport={jest.fn()}
      />,
    );

    expect(screen.getByTestId('device-stage-auth-support')).toBeTruthy();
    expect(screen.queryByTestId('device-stage-auth-retry')).toBeNull();
  });

  it.each(['network', 'unavailable'] as const)(
    'offers Continue anyway behind the NOTE beat for %s',
    (reason) => {
      const onContinueAnyway = jest.fn();
      const onRetry = jest.fn();
      const { rerender } = render(
        <AuthFailureCard
          reason={reason}
          onRetry={onRetry}
          onSupport={jest.fn()}
          onContinueAnyway={onContinueAnyway}
          resetSignal={0}
        />,
      );
      expect(screen.getByTestId('device-stage-auth-retry')).toBeTruthy();
      expect(screen.queryByTestId('device-stage-auth-support')).toBeNull();
      fireEvent.click(screen.getByTestId('device-stage-auth-note-open'));
      expect(onContinueAnyway).not.toHaveBeenCalled();
      expect(
        screen.getByText(ETranslations.device_stage_auth_note__title),
      ).toBeTruthy();
      expect(
        screen.getByText(
          ETranslations.device_auth_continue_anyway_warning_message,
        ),
      ).toBeTruthy();
      fireEvent.click(screen.getByTestId('device-stage-auth-note-back'));
      expect(screen.getByTestId('device-stage-auth-note-open')).toBeTruthy();
      fireEvent.click(screen.getByTestId('device-stage-auth-note-open'));
      fireEvent.click(screen.getByTestId('device-stage-auth-continue-anyway'));
      expect(onContinueAnyway).toHaveBeenCalledTimes(1);

      // A fresh visit opens on the failure, never on a stale NOTE.
      rerender(
        <AuthFailureCard
          reason={reason}
          onRetry={onRetry}
          onSupport={jest.fn()}
          onContinueAnyway={onContinueAnyway}
          resetSignal={1}
        />,
      );
      expect(screen.getByTestId('device-stage-auth-note-open')).toBeTruthy();
      expect(
        screen.queryByTestId('device-stage-auth-continue-anyway'),
      ).toBeNull();
    },
  );

  it('offers only Retry for a device that vanished mid-check', () => {
    render(
      <AuthFailureCard
        reason="disconnected"
        onRetry={jest.fn()}
        onSupport={jest.fn()}
        onContinueAnyway={jest.fn()}
      />,
    );
    expect(
      screen.getByText(ETranslations.hardware_third_party_device_disconnected),
    ).toBeTruthy();
    expect(screen.getByTestId('device-stage-auth-retry')).toBeTruthy();
    expect(screen.queryByTestId('device-stage-auth-support')).toBeNull();
    expect(screen.queryByTestId('device-stage-auth-note-open')).toBeNull();
    expect(screen.queryByTestId('device-stage-auth-dev-skip')).toBeNull();
  });

  it.each(['unknown', 'unofficialDevice', 'defective'] as const)(
    'never opens the NOTE bypass for %s',
    (reason) => {
      render(
        <AuthFailureCard
          reason={reason}
          onRetry={jest.fn()}
          onSupport={jest.fn()}
          onContinueAnyway={jest.fn()}
        />,
      );
      expect(screen.queryByTestId('device-stage-auth-note-open')).toBeNull();
      expect(
        screen.queryByText(ETranslations.global_continue_anyway),
      ).toBeNull();
    },
  );
});
