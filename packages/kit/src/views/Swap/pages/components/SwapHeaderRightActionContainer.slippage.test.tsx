/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { Dialog } from '@onekeyhq/components';
import type { IButtonProps, IInputProps } from '@onekeyhq/components';
import { EAtomNames } from '@onekeyhq/kit-bg/src/states/jotai/atomNames';
import type { ISettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { JotaiCrossAtom } from '@onekeyhq/kit-bg/src/states/jotai/utils/JotaiCrossAtom';
import { wrapAtomPro } from '@onekeyhq/kit-bg/src/states/jotai/utils/wrapAtomPro';
import { dismissKeyboard } from '@onekeyhq/shared/src/keyboard';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SwapSettingsHeaderButton } from './SwapHeaderRightActionContainer';

const { atom, createStore, useAtom } =
  jest.requireActual<typeof import('jotai')>('jotai');
const mockSettings = atom({
  swapSlippagePercentageMode: 'Auto',
  swapSlippagePercentageCustomValue: 1,
});
const mockMarketPreset = atom<number | undefined>(undefined);
let mockStore: ReturnType<typeof createStore>;
const settings = () => mockStore.get(mockSettings);
const mockName = EAtomNames.settingsAtom;
const mockProxy = wrapAtomPro(
  mockName,
  mockSettings as unknown as Parameters<typeof wrapAtomPro>[1],
);
mockProxy.storageReady = Promise.resolve(true);

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  isNative: true,
  isNativeAndroid: true,
  isNativeMainThread: true,
  enableNativeBackgroundThread: true,
}));
const mockSend = jest.fn();
jest.mock('@onekeyhq/shared/src/appGlobals', () => ({
  $jotaiBgSync: {
    get proxyStateUpdateActionFromUiToBg() {
      return mockSend;
    },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore', () => ({
  get jotaiDefaultStore() {
    return mockStore;
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { app: { error: { log: jest.fn() } } },
}));
jest.mock('@onekeyhq/shared/src/keyboard', () => ({
  dismissKeyboard: jest.fn(),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { swap: 'swap' },
  get settingsAtom() {
    return new JotaiCrossAtom(mockName, () => mockProxy);
  },
  useSettingsAtom: () => useAtom(mockSettings, { store: mockStore }),
  useSettingsPersistAtom: () => [{}],
}));
jest.mock('../../hooks/useSwapState', () => ({
  useSwapSlippagePercentageModeInfo: () => {
    const [s] = useAtom(mockSettings, { store: mockStore });
    const [preset] = useAtom(mockMarketPreset, { store: mockStore });
    return {
      slippageItem: {
        key: preset === undefined ? s.swapSlippagePercentageMode : 'Custom',
        value: preset ?? s.swapSlippagePercentageCustomValue,
      },
    };
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapTypeSwitchAtom: () => ['swap'],
  useSwapRecipientAddressSetting: (
    update: (change: (prev: ISettingsAtom) => ISettingsAtom) => void,
  ) => [
    false,
    () => update((prev) => ({ ...prev, swapEnableRecipientAddress: true })),
  ],
  useSwapQuoteActionLockAtom: () => [{}],
  useSwapActions: () => ({ current: {} }),
}));
jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
type ISwitchProps = { value?: boolean; onChange: (value: boolean) => void };
type ISegmentProps = {
  options: { value: string }[];
  onChange: (value: string) => void;
};
jest.mock('@onekeyhq/components', () => {
  const { useSharedPress } = jest.requireActual<
    typeof import('@onekeyhq/components/src/primitives/Button/useEvent')
  >('../../../../../../components/src/primitives/Button/useEvent');
  const button = (label: string, onPress: () => void) => (
    <button type="button" key={label} onClick={onPress}>
      {label}
    </button>
  );
  const Box = ({ children }: PropsWithChildren) => children;
  return {
    EPageType: { modal: 'modal' },
    Dialog: { show: jest.fn() },
    getOverlayWidthClass: () => 'compact',
    YStack: Box,
    XStack: Box,
    Badge: Box,
    SizableText: Box,
    Divider: () => null,
    Icon: () => null,
    HeightTransition: ({
      children,
      skipInitialAnimation,
    }: PropsWithChildren<{ skipInitialAnimation: boolean }>) => (
      <div data-skip={skipInitialAnimation}>{children}</div>
    ),
    HeaderIconButton: ({ onPress }: { onPress: () => void }) =>
      button('Settings', onPress),
    Button: ({ children, onPress, onPressDebounce }: IButtonProps) => {
      const press = useSharedPress({ onPress, onPressDebounce });
      return (
        <button type="button" onClick={press.onPress as unknown as () => void}>
          {children}
        </button>
      );
    },
    Switch: ({ value, onChange }: ISwitchProps) =>
      value === undefined ? null : button('Recipient', () => onChange(!value)),
    SegmentControl: ({ options, onChange }: ISegmentProps) =>
      options.map(({ value }) => button(value, () => onChange(value))),
    Input: ({ value, autoFocus, onChangeText }: IInputProps) => (
      <input
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChangeText?.(e.target.value)}
      />
    ),
  };
});
jest.mock('../SwapProviderMirror', () => ({
  SwapProviderMirror: ({ children }: PropsWithChildren) => children,
}));
jest.mock('@onekeyhq/kit/src/utils/onboardingEntryGate', () => ({
  shouldRedirectOnboardingToTravelMode: () => false,
}));
jest.mock('react-native', () => ({
  Dimensions: { get: () => ({ width: 360, height: 480 }) },
  Platform: { select: () => undefined },
  StyleSheet: { hairlineWidth: 1, create: (styles: unknown) => styles },
}));

jest.mock('react-native-reanimated', () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/useReferFriends', () => ({}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/marketV2', () => ({}));
jest.mock(
  '../../components/InviteeReward/SwapActivityHubSettingsItem',
  () => ({}),
);
jest.mock(
  '../../components/InviteeReward/useSwapActivityHubActionPlacement',
  () => ({}),
);
jest.mock('../../hooks/useSwapLocalDataVisibility', () => ({}));
jest.mock('../../hooks/useSwapMarketDetailToken', () => ({}));
jest.mock('../modal/SwapKLineContent', () => ({}));
jest.mock('../modal/swapKLineTokenUtils', () => ({}));
jest.mock('./ProviderManageContainer', () => ({}));
jest.mock('./SwapHistoryTradeAgainContext', () => ({}));

const tap = (label: string) => fireEvent.click(screen.getByText(label));
const input = () => screen.getByRole('textbox');
const edit = (value: string) =>
  fireEvent.change(input(), { target: { value } });
const advance = () => {
  jest.advanceTimersByTime(500);
};
const press = (...labels: string[]) => act(async () => labels.forEach(tap));
function delayWrite() {
  const { promise, reject } = Promise.withResolvers<void>();
  mockSend.mockReturnValueOnce(promise);
  return () => act(async () => reject(new Error('write rejected')));
}
const broadcast = (payload: unknown) =>
  mockStore.set(mockProxy, {
    name: mockName,
    payload,
    $$isFromBgStatesSyncBroadcast: true,
  });
const expectSaved = (mode: string, value: number) =>
  expect(settings()).toMatchObject({
    swapSlippagePercentageMode: mode,
    swapSlippagePercentageCustomValue: value,
  });

function openDialog() {
  tap('Settings');
  const props = jest.mocked(Dialog.show).mock.lastCall?.[0];
  return { props, ...render(props?.renderContent) };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSend.mockReset();
  jest.useFakeTimers();
  mockStore = createStore();
  render(<SwapSettingsHeaderButton compact />);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('dismisses before detach and refocuses without bringing back a pending edit', async () => {
  openDialog();
  await press('Custom');
  const first = input();
  expect(document.activeElement).toBe(first);
  edit('5');
  jest.mocked(dismissKeyboard).mockImplementationOnce(() => {
    expect(first.isConnected).toBe(true);
    expect(document.activeElement).toBe(first);
  });
  await act(async () => {
    tap('Auto');
    advance();
  });
  expect(dismissKeyboard).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('textbox')).toBeNull();
  expectSaved('Auto', 1);
  const latest = Promise.withResolvers<void>();
  mockSend.mockReturnValueOnce(latest.promise);
  await press('Custom');
  const editor = screen.getByDisplayValue('1');
  expect(editor).toBe(document.activeElement);
  edit('0.');
  // The earlier Custom and Auto echoes can arrive after their RPC replies.
  await act(async () => broadcast(mockSend.mock.calls[0][0].payload));
  await act(async () => broadcast(mockSend.mock.calls[1][0].payload));
  expect(document.activeElement).toBe(editor);
  await act(async () => latest.resolve());
  expect(screen.getByDisplayValue('0.')).toBe(editor);
});

it.each(['Auto', '0.5%'])(
  'commits once at close and preserves the next dialog choice %s',
  async (choice) => {
    const old = openDialog();
    await press('Custom');
    edit('0.3');
    await act(async () => old.props?.onCloseStart?.());
    expectSaved('Custom', 0.3);
    // The old portal remains mounted throughout its exit animation.
    const next = openDialog();
    expect(next.props).toMatchObject({
      boundedSheetLayout: true,
      anchorSheetContentToBottom: true,
    });
    expect(next.props?.fixedHeaderFooterHeight).toBeUndefined();
    const editor = within(next.container).getByDisplayValue('0.3');
    expect(editor).toBe(document.activeElement);
    expect(editor.closest('[data-skip="true"]')).not.toBeNull();
    await act(async () => {
      fireEvent.click(within(next.container).getByText(choice));
    });
    old.unmount();
    await act(async () => advance());
    if (choice === 'Auto') expectSaved('Auto', 0.3);
    else expectSaved('Custom', 0.5);
  },
);

it('drops a partial edit when Custom rolls back to Auto', async () => {
  openDialog();
  const fail = delayWrite();
  await press('Custom');
  edit('2');
  await fail();
  await act(async () => advance());
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('textbox')).toBeNull();
  expectSaved('Auto', 1);
});

it('keeps a newer draft visible on preset rollback and saves it on close', async () => {
  const { props } = openDialog();
  await press('Custom');
  const fail = delayWrite();
  await press('0.5%');
  edit('3');
  await fail();
  expect(screen.getByDisplayValue('3')).toBe(input());
  await act(async () => props?.onCloseStart?.());
  expectSaved('Custom', 3);
});

it.each(['0.5%', 'Auto'])(
  'recovers an editable value after a rejected %s write',
  async (label) => {
    openDialog();
    await press('Custom');
    mockSend.mockRejectedValueOnce(new Error('background unavailable'));
    await press(label);
    expect(screen.getByDisplayValue('1')).toBe(input());
    const fail = delayWrite();
    edit('0.27');
    await act(async () => advance());
    expectSaved('Custom', 0.27);
    await fail();
    expect(screen.getByDisplayValue('1')).toBe(input());
  },
);

it.each([
  ['Recipient', 'Custom'],
  ['Custom', 'Recipient'],
])(
  'keeps the combined %s + %s snapshot if only the first write fails',
  async (first, second) => {
    openDialog();
    const rejectFirst = delayWrite();
    const last = Promise.withResolvers<void>();
    mockSend.mockReturnValueOnce(last.promise);
    await press(first, second);
    const accepted = mockSend.mock.calls[1][0].payload;
    expect(accepted).toMatchObject({
      swapEnableRecipientAddress: true,
      swapSlippagePercentageMode: 'Custom',
    });
    await act(async () => broadcast(accepted));
    await rejectFirst();
    await act(async () => last.resolve());
    expect(settings()).toEqual(accepted);
  },
);

it.each(['pending', 'accepted', 'rejected'])(
  'keeps external recipient and privacy changes when a slippage write is %s',
  async (status) => {
    openDialog();
    await press('Recipient', 'Custom');
    const write = Promise.withResolvers<void>();
    mockSend.mockReturnValueOnce(write.promise);
    await press('0.5%');
    const changes = {
      swapEnableRecipientAddress: false,
      swapIncognitoMode: true,
    };
    await act(async () => broadcast({ ...settings(), ...changes }));
    expect(settings()).toMatchObject(changes);
    if (status === 'rejected')
      await act(async () => write.reject(new Error('rejected')));
    if (status === 'accepted') await act(async () => write.resolve());
    edit('0.31');
    await act(async () => advance());
    expect(mockSend.mock.lastCall?.[0].payload).toMatchObject(changes);
    if (status === 'pending') await act(async () => write.resolve());
    expectSaved('Custom', 0.31);
    expect(settings()).toMatchObject(changes);
  },
);

it('keeps the last preset and decimal draft across delayed background echoes', async () => {
  const echoes: (() => Promise<void>)[] = [];
  mockSend.mockImplementation(
    ({ payload }: { payload: unknown }) =>
      new Promise<void>((resolve) => {
        echoes.push(async () => {
          await broadcast(payload);
          resolve();
        });
      }),
  );
  openDialog();
  await press('Custom');
  edit('5');
  await press('0.5%', 'Auto');
  await act(echoes[0]);
  expect(screen.queryByRole('textbox')).toBeNull();
  await press('Custom');
  expectSaved('Custom', 0.5);
  edit('0.');
  for (const echo of echoes.slice(1)) await act(echo);
  expect(screen.getByDisplayValue('0.')).toBe(input());
  expect(echoes).toHaveLength(4);
  mockSend.mockResolvedValue(undefined);
  await act(async () => advance());
  expectSaved('Custom', 0);
  expect(screen.getByDisplayValue('0.')).toBe(input());
});

it('discards the previous draft on a batched Auto to Custom switch', () => {
  jest.replaceProperty(platformEnv, 'enableNativeBackgroundThread', false);
  openDialog();
  tap('Custom');
  edit('5');
  act(() => {
    tap('Auto');
    tap('Custom');
  });
  act(advance);
  expectSaved('Custom', 1);
  expect(screen.getByDisplayValue('1')).toBe(document.activeElement);
});

it('keeps edits under a Market preset and stays editable after Auto', async () => {
  act(() => mockStore.set(mockMarketPreset, 2));
  openDialog();
  const field = input();
  edit('11');
  await act(async () => advance());
  expectSaved('Custom', 11);
  expect(screen.getByDisplayValue('11')).toBe(field);
  act(() => mockStore.set(mockMarketPreset, 5));
  expect(screen.getByDisplayValue('5')).toBe(field);
  expect(
    screen.queryByText(/slippage_tolerance\.warning_message_1/),
  ).toBeNull();
  edit('7');
  await press('Auto');
  expectSaved('Auto', 11);
  edit('3');
  await act(async () => advance());
  expectSaved('Custom', 3);
  expect(screen.getByDisplayValue('3')).toBe(field);
});
