/**
 * @jest-environment jsdom
 */

import type * as React from 'react';

import { fireEvent, render } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { PassphraseForm } from './AppInputs';
import { PassphraseIntro } from './PassphraseIntro';
import { useStagePreference } from './useStagePreference';

import type { IPassphraseFormProps } from './AppInputs';

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

// The primitives resolve through shared/tamagui.ts, whose @tamagui/web
// re-export is untransformed ESM under jest (the shared tamagui test mocks
// it the same way). The stage owns the switch state, so the
// chrome around it is stood in by bare react-native views that keep the
// two things the test drives: testIDs and presses.
jest.mock('../../primitives', () => {
  const { Pressable, Text, View } =
    jest.requireActual<typeof import('react-native')>('react-native');
  type IBoxProps = { children?: React.ReactNode; testID?: string };
  type IPressProps = IBoxProps & { onPress?: () => void };
  const Box = ({ children, testID }: IBoxProps) => (
    <View testID={testID}>{children}</View>
  );
  const Press = ({ children, testID, onPress }: IPressProps) => (
    <Pressable testID={testID} onPress={onPress}>
      {typeof children === 'string' ? <Text>{children}</Text> : children}
    </Pressable>
  );
  const Txt = ({ children, testID }: IBoxProps) => (
    <Text testID={testID}>{children}</Text>
  );
  const noop = () => undefined;
  return {
    Anchor: Txt,
    Button: Press,
    Haptics: new Proxy({}, { get: () => noop }),
    Icon: () => null,
    SizableText: Txt,
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});

// The Keep-accessible row is its own animated capsule; here it is a
// press that flips the value it was given, which is all the seed needs.
jest.mock('./PreferenceCapsule', () => {
  const { useCallback } = jest.requireActual<typeof import('react')>('react');
  const { Pressable, Text } =
    jest.requireActual<typeof import('react-native')>('react-native');
  const PreferenceCapsule = ({
    testID,
    label,
    value,
    onChange,
  }: {
    testID?: string;
    label: string;
    value: boolean;
    onChange: (next: boolean) => void;
  }) => {
    const toggle = useCallback(() => onChange(!value), [onChange, value]);
    return (
      <Pressable testID={testID} onPress={toggle}>
        <Text>{`${label}:${value ? 'on' : 'off'}`}</Text>
      </Pressable>
    );
  };
  return { PreferenceCapsule };
});

// The text field brings in @onekeyfe/react-native-text-input, whose TS
// source is not transformed under jest; the seed never depends on typing,
// so a bare RN TextInput stands in for it.
jest.mock('../../forms/Input', () => {
  const { TextInput } =
    jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Input: (props: Record<string, unknown>) => (
      <TextInput accessible {...props} />
    ),
    passwordManagerIgnoreProps: {},
  };
});

// Reanimated (and its own jest mock) pull react-native-worklets, which
// ships untransformed ESM; the form's whole import graph needs only the
// handful of symbols below, all of which are motion — irrelevant to which
// value the switch starts on.
jest.mock('react-native-reanimated', () => {
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  const identity = <T,>(value: T): T => value;
  type IChain = { [key: string]: (...args: unknown[]) => IChain };
  const chain: IChain = new Proxy({} as IChain, {
    get: () => () => chain,
  });
  return {
    __esModule: true,
    default: { View: RN.View },
    FadeIn: chain,
    LinearTransition: chain,
    Easing: {
      bezierFn: () => identity,
      linear: identity,
    },
    cancelAnimation: () => undefined,
    useAnimatedStyle: () => ({}),
    useReducedMotion: () => true,
    useSharedValue: <T,>(value: T) => ({ value }),
    withDelay: (_delay: number, value: unknown) => value,
    withRepeat: identity,
    withSequence: (...values: unknown[]) => values[values.length - 1],
    withTiming: identity,
  };
});

/** The create form's exits all carry the switch's value; the device
 * switch is the one that needs no typed passphrase to fire. */
type IExitOptions = { keepAccessible: boolean } | undefined;
type IExitMock = jest.Mock<void, [IExitOptions]>;

function exitWith(
  getByTestId: (id: string) => HTMLElement,
  onSwitchToDevice: IExitMock,
): [IExitOptions] {
  fireEvent.click(getByTestId('device-stage-passphrase-switch-on-device'));
  return onSwitchToDevice.mock.calls[onSwitchToDevice.mock.calls.length - 1];
}

// The stage stays mounted when its native host replaces the input subtree.
function StageForm({
  host = 0,
  active = true,
  initialKeepAccessible,
  ...props
}: Omit<IPassphraseFormProps, 'keepAccessible' | 'onKeepAccessibleChange'> & {
  host?: number;
  active?: boolean;
  initialKeepAccessible?: boolean;
}) {
  const [choice, setChoice] = useStagePreference(
    active && props.mode === 'create',
    initialKeepAccessible,
  );
  return (
    <PassphraseForm
      key={host}
      {...props}
      keepAccessible={choice}
      onKeepAccessibleChange={setChoice}
    />
  );
}

function StageIntro({
  host,
  onContinue,
}: {
  host: number;
  onContinue: (options: { keepShortcut: boolean }) => void;
}) {
  const [choice, setChoice] = useStagePreference(true);
  return (
    <PassphraseIntro
      key={host}
      keepShortcut={choice}
      onKeepShortcutChange={setChoice}
      onContinue={onContinue}
    />
  );
}

describe('hardware overlay recovery', () => {
  it('keeps the wallet choice while discarding unconfirmed text', () => {
    const onSubmit = jest.fn();
    const form = (host: number) => (
      <StageForm host={host} mode="create" onSubmit={onSubmit} />
    );
    const { getByTestId, rerender } = render(form(0));
    const input = () =>
      getByTestId('device-stage-passphrase-input') as HTMLInputElement;
    fireEvent.click(getByTestId('device-stage-passphrase-keep-accessible'));
    fireEvent.change(input(), { target: { value: 'discard' } });
    expect(input().value).toBe('discard');
    rerender(form(1));
    expect(input().value).toBe('');
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.change(input(), { target: { value: 'new entry' } });
    fireEvent.click(getByTestId('device-stage-passphrase-confirm'));
    expect(onSubmit).toHaveBeenCalledWith('new entry', {
      keepAccessible: false,
    });
  });

  it('drops an unsubmitted choice on leaving the step', () => {
    const onSwitchToDevice: IExitMock = jest.fn();
    const form = (active: boolean, host: number) => (
      <StageForm
        mode="create"
        active={active}
        host={host}
        initialKeepAccessible={false}
        onSwitchToDevice={onSwitchToDevice}
      />
    );
    const { getByTestId, rerender } = render(form(true, 0));
    fireEvent.click(getByTestId('device-stage-passphrase-keep-accessible'));
    rerender(form(true, 1));
    expect(
      getByTestId('device-stage-passphrase-keep-accessible').textContent,
    ).toMatch(/:on$/);
    rerender(form(false, 1));
    rerender(form(true, 1));
    expect(exitWith(getByTestId, onSwitchToDevice)).toEqual([
      { keepAccessible: false },
    ]);
  });

  it('keeps the shortcut choice across host replacement', () => {
    const onContinue = jest.fn();
    const intro = (host: number) => (
      <StageIntro host={host} onContinue={onContinue} />
    );
    const { getByTestId, rerender } = render(intro(0));
    fireEvent.click(getByTestId('device-stage-passphrase-intro-keep-shortcut'));
    rerender(intro(1));
    expect(onContinue).not.toHaveBeenCalled();
    fireEvent.click(getByTestId('device-stage-passphrase-intro-continue'));
    expect(onContinue).toHaveBeenCalledWith({ keepShortcut: false });
  });
});

describe('PassphraseForm Keep-accessible seed', () => {
  it('starts from the remembered choice, not from a hardcoded ON', () => {
    // A person who turned Keep-accessible off asked for a wallet that does
    // not survive a restart; reopening the form must not quietly turn it
    // back on and persist the wallet on Confirm.
    const onSwitchToDevice: IExitMock = jest.fn();
    const { getByTestId } = render(
      <StageForm
        mode="create"
        initialKeepAccessible={false}
        onSwitchToDevice={onSwitchToDevice}
      />,
    );

    expect(exitWith(getByTestId, onSwitchToDevice)).toEqual([
      { keepAccessible: false },
    ]);
  });

  it('reads the seed on entry, after the exit that saved it has landed', () => {
    // Production ordering: the person unchecks and submits; the card is
    // left (resetSignal fires) BEFORE the fire-and-forget save broadcasts
    // the new preference back; only then is the card entered again.
    const onSwitchToDevice: IExitMock = jest.fn();
    const props = {
      mode: 'create' as const,
      onSwitchToDevice,
    };
    const { getByTestId, rerender } = render(
      <StageForm {...props} initialKeepAccessible resetSignal={0} />,
    );
    // The person turns it off in the form.
    fireEvent.click(getByTestId('device-stage-passphrase-keep-accessible'));
    expect(exitWith(getByTestId, onSwitchToDevice)).toEqual([
      { keepAccessible: false },
    ]);

    // Left: the exit signal fires while the prop still says ON.
    rerender(
      <StageForm
        {...props}
        initialKeepAccessible
        resetSignal={1}
        active={false}
      />,
    );
    // The save lands: the prop now says OFF, but the form is parked, so
    // nothing may move yet.
    rerender(
      <StageForm
        {...props}
        initialKeepAccessible={false}
        resetSignal={1}
        active={false}
      />,
    );
    // Entered again: the seed read now is the saved OFF.
    rerender(
      <StageForm {...props} initialKeepAccessible={false} resetSignal={1} />,
    );
    expect(exitWith(getByTestId, onSwitchToDevice)).toEqual([
      { keepAccessible: false },
    ]);
  });

  it('ignores a seed change while the form is up until the next entry', () => {
    const onSwitchToDevice: IExitMock = jest.fn();
    const { getByTestId, rerender } = render(
      <StageForm
        mode="create"
        initialKeepAccessible={false}
        onSwitchToDevice={onSwitchToDevice}
      />,
    );
    // A background settings sync arriving mid-entry must not move the
    // switch under the person's hand.
    rerender(
      <StageForm
        mode="create"
        initialKeepAccessible
        onSwitchToDevice={onSwitchToDevice}
      />,
    );
    expect(exitWith(getByTestId, onSwitchToDevice)).toEqual([
      { keepAccessible: false },
    ]);
    rerender(<StageForm mode="create" active={false} initialKeepAccessible />);
    rerender(
      <StageForm
        mode="create"
        initialKeepAccessible
        onSwitchToDevice={onSwitchToDevice}
      />,
    );
    expect(exitWith(getByTestId, onSwitchToDevice)).toEqual([
      { keepAccessible: true },
    ]);
  });

  it('keeps ON as the first-run default when no choice is remembered', () => {
    const onSwitchToDevice: IExitMock = jest.fn();
    const { getByTestId } = render(
      <StageForm mode="create" onSwitchToDevice={onSwitchToDevice} />,
    );

    expect(exitWith(getByTestId, onSwitchToDevice)).toEqual([
      { keepAccessible: true },
    ]);
  });
});

describe('PassphraseForm ASCII entry feedback', () => {
  it('shows the allowed range and rejects non-ASCII characters while typing', () => {
    const onSubmit = jest.fn();
    const { getByTestId, getByText, queryByText } = render(
      <StageForm
        mode="create"
        asciiCreationFeedback
        allowProtocolV2Utf8={false}
        onSubmit={onSubmit}
      />,
    );

    expect(
      getByText(ETranslations.passphrase_allowed_characters_desc),
    ).toBeTruthy();
    fireEvent.change(getByTestId('device-stage-passphrase-input'), {
      target: { value: '中文😀' },
    });
    expect(
      getByText(ETranslations.hardware_unsupported_passphrase_characters),
    ).toBeTruthy();
    fireEvent.click(getByTestId('device-stage-passphrase-confirm'));
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(getByTestId('device-stage-passphrase-input'), {
      target: { value: 'wallet 123!' },
    });
    expect(
      queryByText(ETranslations.hardware_unsupported_passphrase_characters),
    ).toBeNull();
    fireEvent.click(getByTestId('device-stage-passphrase-confirm'));
    expect(onSubmit).toHaveBeenCalledWith('wallet 123!', {
      keepAccessible: true,
    });
  });

  it('keeps the previous feedback for other devices in create mode', () => {
    const onSubmit = jest.fn();
    const { getByTestId, queryByText } = render(
      <StageForm mode="create" onSubmit={onSubmit} />,
    );

    expect(
      queryByText(ETranslations.passphrase_allowed_characters_desc),
    ).toBeNull();
    fireEvent.change(getByTestId('device-stage-passphrase-input'), {
      target: { value: '中文😀' },
    });
    expect(
      queryByText(ETranslations.hardware_unsupported_passphrase_characters),
    ).toBeNull();
    fireEvent.click(getByTestId('device-stage-passphrase-confirm'));
    expect(
      queryByText(ETranslations.hardware_unsupported_passphrase_characters),
    ).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('keeps Unicode entry available when verifying an existing wallet', () => {
    const onSubmit = jest.fn();
    const { getByTestId, queryByText } = render(
      <StageForm mode="verify" allowProtocolV2Utf8 onSubmit={onSubmit} />,
    );

    fireEvent.change(getByTestId('device-stage-passphrase-input'), {
      target: { value: '中文😀' },
    });
    expect(
      queryByText(ETranslations.hardware_unsupported_passphrase_characters),
    ).toBeNull();
    fireEvent.click(getByTestId('device-stage-passphrase-confirm'));
    expect(onSubmit).toHaveBeenCalledWith('中文😀', undefined);
  });
});
