/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from '@testing-library/react';

import { Dialog } from '@onekeyhq/components';
import type { IButtonProps, IInputProps } from '@onekeyhq/components';
import { EAtomNames } from '@onekeyhq/kit-bg/src/states/jotai/atomNames';
import type { ISettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { JotaiCrossAtom } from '@onekeyhq/kit-bg/src/states/jotai/utils/JotaiCrossAtom';
import { wrapAtomPro } from '@onekeyhq/kit-bg/src/states/jotai/utils/wrapAtomPro';
import { dismissKeyboard } from '@onekeyhq/shared/src/keyboard';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ESwapSlippageSegmentKey } from '@onekeyhq/shared/types/swap/types';

import { useSwapSlippageActions } from '../../hooks/useSwapSlippageActions';
import {
  buildSwapIncognitoSettingsUpdate,
  buildSwapRecipientAddressSettingsUpdate,
} from '../../utils/incognitoSettings';

import { SwapSettingsHeaderButton } from './SwapHeaderRightActionContainer';

const { atom, createStore, useAtom } =
  jest.requireActual<typeof import('jotai')>('jotai');
const mockSettings = atom({
  swapSlippagePercentageMode: 'Auto',
  swapSlippagePercentageCustomValue: 1,
  swapEnableRecipientAddress: false,
  swapIncognitoMode: false,
  swapToAnotherAccountSwitchOn: false,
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
  useSettingsAtom: () =>
    useAtom(
      platformEnv.enableNativeBackgroundThread ? mockProxy : mockSettings,
      { store: mockStore },
    ),
  useSettingsPersistAtom: () => [{}],
}));
jest.mock('../../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({}),
}));
jest.mock('../../hooks/useSwapState', () => ({
  useSwapSlippagePercentageModeInfo: () => {
    const [s] = useAtom(mockSettings, { store: mockStore });
    const [preset] = useAtom(mockMarketPreset, { store: mockStore });
    return {
      autoValue: 1,
      slippageItem: {
        key: preset === undefined ? s.swapSlippagePercentageMode : 'Custom',
        value: preset ?? s.swapSlippagePercentageCustomValue,
      },
    };
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapMevConfigAtom: () => [{ swapMevNetConfig: [] }],
  useSwapSlippageDialogOpeningAtom: () => [{ status: false }, jest.fn()],
  useSwapTypeSwitchAtom: () => ['swap'],
  useSwapRecipientAddressSetting: (
    update: (change: (prev: ISettingsAtom) => ISettingsAtom) => void,
  ) => {
    const [s] = useAtom(mockSettings, { store: mockStore });
    return [
      s.swapEnableRecipientAddress,
      (enabled: boolean) =>
        update((prev) =>
          buildSwapRecipientAddressSettingsUpdate(prev, enabled),
        ),
    ];
  },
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
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  mockSend.mockReturnValueOnce(promise);
  return (ok = false) =>
    act(async () => (ok ? resolve() : reject(new Error('write rejected'))));
}
const broadcast = (payload: unknown) =>
  mockStore.set(mockProxy, {
    name: mockName,
    payload,
    $$isFromBgStatesSyncBroadcast: true,
  });
const sent = (i = mockSend.mock.calls.length - 1) =>
  mockSend.mock.calls[i][0].payload as ReturnType<typeof settings>;
const receive = (payload: unknown) => act(async () => broadcast(payload));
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

async function openCustomDialog(
  overrides: Partial<ReturnType<typeof settings>> = {},
) {
  const initial = {
    ...settings(),
    swapSlippagePercentageMode: 'Custom',
    ...overrides,
  };
  await receive(initial);
  openDialog();
  return initial;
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

it.each(['Custom', 'Recipient'])(
  'dismisses before detach and keeps the new draft while %s is pending',
  async (pending) => {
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
    if (pending === 'Recipient') await press('Custom');
    const settle = delayWrite();
    await press(pending);
    const editor = screen.getByDisplayValue('1');
    expect(editor).toBe(document.activeElement);
    edit('0.');
    // The earlier Custom and Auto echoes can arrive after their RPC replies.
    await receive(sent(0));
    await receive(sent(1));
    expect(document.activeElement).toBe(editor);
    expect(dismissKeyboard).toHaveBeenCalledTimes(1);
    await settle(true);
    expect(screen.getByDisplayValue('0.')).toBe(editor);
  },
);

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
    const settleLast = delayWrite();
    await press(first, second);
    const accepted = sent(1);
    expect(accepted).toMatchObject({
      swapEnableRecipientAddress: true,
      swapSlippagePercentageMode: 'Custom',
    });
    await receive(accepted);
    await rejectFirst();
    await settleLast(true);
    expect(settings()).toEqual(accepted);
  },
);

it.each(['pending', 'accepted', 'rejected'])(
  'keeps external recipient and privacy changes when a slippage write is %s',
  async (status) => {
    openDialog();
    await press('Recipient', 'Custom');
    const settle = delayWrite();
    await press('0.5%');
    const changes = {
      swapEnableRecipientAddress: false,
      swapIncognitoMode: true,
    };
    await receive({ ...settings(), ...changes });
    expect(settings()).toMatchObject(changes);
    if (status !== 'pending') await settle(status === 'accepted');
    edit('0.31');
    await act(async () => advance());
    expect(sent()).toMatchObject(changes);
    if (status === 'pending') await settle(true);
    expectSaved('Custom', 0.31);
    expect(settings()).toMatchObject(changes);
  },
);

it.each(['early', 'coalesced'])(
  'accepts later external edits after %s broadcasts',
  async (timing) => {
    openDialog();
    await press('Custom');
    await receive(sent());
    if (timing === 'early')
      mockSend.mockImplementation(({ payload }: { payload: unknown }) =>
        broadcast(payload),
      );
    await press('Auto');
    await press('Custom');
    if (timing === 'coalesced')
      await receive({ ...sent(), swapIncognitoMode: true });
    await receive({ ...settings(), swapSlippagePercentageMode: 'Auto' });
    expectSaved('Auto', 1);
  },
);

it.each([true, false])(
  'recomputes the alternate-account switch on privacy changes (accepted=%s)',
  async (accepted) => {
    const initial = await openCustomDialog({
      swapEnableRecipientAddress: true,
      swapIncognitoMode: true,
      swapToAnotherAccountSwitchOn: true,
    });
    const settle = delayWrite();
    await press('Recipient');
    const privacyOff = buildSwapIncognitoSettingsUpdate(initial, false);
    await receive(privacyOff);
    const bothOff = buildSwapRecipientAddressSettingsUpdate(privacyOff, false);
    expect(settings()).toEqual(bothOff);
    if (accepted) {
      await press('0.5%');
      expect(sent()).toEqual({
        ...bothOff,
        swapSlippagePercentageCustomValue: 0.5,
      });
    }
    await settle(accepted);
    if (!accepted) expect(settings()).toEqual(privacyOff);
  },
);

it('keeps the last preset and decimal draft across delayed background echoes', async () => {
  const replies = Array.from({ length: 4 }, delayWrite);
  const echo = async (i: number) => {
    await receive(sent(i));
    await replies[i](true);
  };
  openDialog();
  await press('Custom');
  edit('5');
  await press('0.5%', 'Auto');
  await echo(0);
  expect(screen.queryByRole('textbox')).toBeNull();
  await press('Custom');
  expectSaved('Custom', 0.5);
  edit('0.');
  await echo(1);
  await echo(2);
  await echo(3);
  expect(screen.getByDisplayValue('0.')).toBe(input());
  expect(mockSend).toHaveBeenCalledTimes(4);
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

async function saveQuoteSlippage(key: ESwapSlippageSegmentKey, value: number) {
  const { result, unmount } = renderHook(() =>
    useSwapSlippageActions({ fromQuoteDetails: true }),
  );
  const close = jest.fn();
  await act(async () => {
    result.current.slippageOnSave({ key, value }, close);
  });
  unmount();
  expect(close).toHaveBeenCalledWith({ flag: 'save' });
}

it('applies Quote Details Auto after coalesced Advanced Settings writes', async () => {
  openDialog();
  await press('Custom', 'Auto', 'Custom');
  await receive(sent());
  await saveQuoteSlippage(ESwapSlippageSegmentKey.AUTO, 1);
  await receive(sent());
  expectSaved('Auto', 1);
});

it.each([true, false])(
  'keeps a pending preset over a late Quote Details save (accepted=%s)',
  async (accepted) => {
    await receive({ ...settings(), swapSlippagePercentageMode: 'Custom' });
    await saveQuoteSlippage(ESwapSlippageSegmentKey.CUSTOM, 2);
    const quoteSaved = sent();
    const quoteWrites = mockSend.mock.calls.length;

    openDialog();
    const settlePreset = delayWrite();
    await press('0.5%');
    await receive(quoteSaved);
    expect(screen.getByDisplayValue('0.5')).toBe(input());
    expectSaved('Custom', 0.5);
    expect(quoteWrites).toBe(1);

    if (accepted) {
      await press('Auto');
      expect(sent()).toMatchObject({
        swapSlippagePercentageMode: 'Auto',
        swapSlippagePercentageCustomValue: 0.5,
      });
    }
    await settlePreset(accepted);
    if (accepted) {
      await receive(sent());
      expectSaved('Auto', 0.5);
    } else {
      expect(screen.getByDisplayValue('2')).toBe(input());
      expectSaved('Custom', 2);
    }
  },
);

it.each([
  { taps: ['0.5%'], early: 0 },
  { taps: ['0.5%'], early: 2 },
  { taps: ['0.5%', '0.1%'], early: 1 },
  { taps: ['0.5%', '0.1%'], early: 2 },
])(
  'uses the coalesced preset snapshot after a delayed privacy broadcast ($early early replies)',
  async ({ taps, early }) => {
    const initial = await openCustomDialog();
    const replies = Array.from({ length: taps.length + 1 }, delayWrite);
    await press(...taps);
    jest.advanceTimersByTime(1);
    await press('0.5%');
    expect(mockSend).toHaveBeenCalledTimes(replies.length);
    const coalesced = sent();
    for (const settle of replies.slice(0, early)) await settle(true);
    await receive(buildSwapIncognitoSettingsUpdate(initial, true));
    await receive(coalesced);
    for (const settle of replies.slice(early)) await settle(true);
    expect(settings()).toEqual(coalesced);
  },
);

it.each([
  { settled: [], pending: ['Recipient', '0.5%'], next: '0.1%', rec: true },
  { settled: ['0.5%', '0.1%'], pending: ['Auto'], next: 'Custom', rec: false },
  { settled: ['0.1%'], pending: ['Auto'], next: 'Custom', rec: false },
])(
  'keeps prior edits across a delayed privacy echo ($settled / $pending -> $next)',
  async ({ settled, pending, next, rec }) => {
    const initial = await openCustomDialog({
      swapSlippagePercentageCustomValue: 0.5,
    });
    if (settled.length) await press(...settled);
    const replies = [...pending, next].map(() => delayWrite());
    await press(...pending);
    await receive(buildSwapIncognitoSettingsUpdate(initial, true));
    await press(next);
    const finalSnapshot = sent();
    expect(finalSnapshot).toMatchObject({
      swapSlippagePercentageMode: 'Custom',
      swapSlippagePercentageCustomValue: 0.1,
      swapEnableRecipientAddress: rec,
      swapIncognitoMode: true,
    });
    for (let i = 0; i < mockSend.mock.calls.length; i += 1)
      await receive(sent(i));
    for (const settle of replies) await settle(true);
    expect(settings()).toEqual(finalSnapshot);
  },
);

it('rolls back to the accepted middle preset after an early A-B-A echo and final rejection', async () => {
  await openCustomDialog();
  await press('0.5%', '0.1%');
  jest.advanceTimersByTime(1);
  const failThird = delayWrite();
  await press('0.5%');
  expect(mockSend).toHaveBeenCalledTimes(3);
  await receive(sent(0));
  await failThird();
  expectSaved('Custom', 0.1);
  await press('Recipient');
  const recipient = sent();
  expect(recipient).toMatchObject({
    swapSlippagePercentageMode: 'Custom',
    swapSlippagePercentageCustomValue: 0.1,
    swapEnableRecipientAddress: true,
  });
  await receive(sent(1));
  await receive(recipient);
  expect(settings()).toEqual(recipient);
});

it('ignores a stale exact echo superseded by a newer accepted snapshot', async () => {
  const initial = await openCustomDialog();
  const [first, second] = [delayWrite(), delayWrite()];
  await press('0.5%');
  await receive(buildSwapIncognitoSettingsUpdate(initial, true));
  await press('0.1%');
  await first(true);
  await second(true);
  await receive(sent(0));
  await press('Recipient');
  expectSaved('Custom', 0.1);
  expect(sent()).toMatchObject({
    swapEnableRecipientAddress: true,
    swapIncognitoMode: true,
  });
  await receive(sent(1));
  await receive(sent());
  expect(settings()).toEqual(sent());
});

it.each([true, false])(
  'keeps a cleared alternate-account switch across earlier exact echoes (accepted=%s)',
  async (accepted) => {
    const initial = await openCustomDialog({
      swapEnableRecipientAddress: true,
      swapToAnotherAccountSwitchOn: true,
    });
    const [first, second, third] = [delayWrite(), delayWrite(), delayWrite()];
    await press('0.5%');
    await receive({ ...initial, swapToAnotherAccountSwitchOn: false });
    await press('0.1%', 'Auto');
    await receive(sent(0));
    await first(true);
    await second(accepted);
    await third(accepted);
    if (!accepted) {
      expect(settings()).toEqual(sent(0));
      return;
    }
    await receive(sent(1));
    await press('Custom');
    expect(sent()).toMatchObject({
      swapSlippagePercentageMode: 'Custom',
      swapSlippagePercentageCustomValue: 0.1,
      swapToAnotherAccountSwitchOn: false,
    });
    await receive(sent(2));
    await receive(sent());
    expect(settings()).toEqual(sent());
  },
);

it.each([true, false])(
  'keeps alternate-account switch on coalesced privacy-off after Recipient toggle (firstOk=%s)',
  async (firstOk) => {
    const initial = {
      ...settings(),
      swapEnableRecipientAddress: true,
      swapIncognitoMode: true,
      swapToAnotherAccountSwitchOn: true,
    };
    await receive(initial);
    openDialog();
    const [off, on] = [delayWrite(), delayWrite()];
    await press('Recipient');
    await press('Recipient');
    if (!firstOk) await off(false);
    const coalesced = buildSwapIncognitoSettingsUpdate(initial, false);
    await receive(coalesced);
    if (firstOk) await off(true);
    await on(true);
    expect(settings()).toEqual(coalesced);
  },
);

const toggleAroundPresets = ['Recipient', '0.5%', '0.1%', 'Recipient'];

async function acceptCustomEdits(taps: string[]) {
  const initial = await openCustomDialog();
  // Render between taps and let the 1 ms preset debounce expire.
  for (const label of taps) {
    jest.advanceTimersByTime(1);
    await press(label);
  }
  return initial;
}

it('accepts external recipient edits after a combined settings broadcast', async () => {
  await acceptCustomEdits(toggleAroundPresets);
  expect(sent().swapEnableRecipientAddress).toBe(false);
  await receive({ ...sent(), swapIncognitoMode: true });
  await receive({ ...settings(), swapEnableRecipientAddress: true });
  expect(settings().swapEnableRecipientAddress).toBe(true);
});

const switchToAuto = { next: 'Auto', mode: 'Auto', value: 0.1 };
it.each([
  { taps: toggleAroundPresets, echoes: [1], ...switchToAuto },
  { taps: toggleAroundPresets, echoes: [1, 2], ...switchToAuto },
  {
    taps: ['Recipient', 'Recipient', '0.5%', '0.1%'],
    echoes: [0],
    ...switchToAuto,
  },
  {
    taps: ['0.5%', 'Recipient', '1 %'],
    echoes: [1],
    next: 'Recipient',
    mode: 'Custom',
    value: 1,
  },
])(
  'keeps the latest settings after delayed broadcasts ($taps / $echoes -> $next)',
  async ({ taps, echoes, next, mode, value }) => {
    const initial = await acceptCustomEdits(taps);
    await receive(buildSwapIncognitoSettingsUpdate(initial, true));
    for (const i of echoes) await receive(sent(i));
    await press(next);
    expect(sent()).toMatchObject({
      swapSlippagePercentageMode: mode,
      swapSlippagePercentageCustomValue: value,
      swapEnableRecipientAddress: false,
    });
    for (
      let i = echoes[echoes.length - 1] + 1;
      i < mockSend.mock.calls.length;
      i += 1
    )
      await receive(sent(i));
    expect(settings()).toEqual(sent());
  },
);

it('keeps a custom draft across delayed echoes after repeated Auto toggles', async () => {
  const initial = await acceptCustomEdits(['Auto', 'Custom', 'Auto', 'Custom']);
  const editor = input();
  edit('0.');
  await receive(buildSwapIncognitoSettingsUpdate(initial, true));
  for (let i = 0; i < 4; i += 1) {
    await receive(sent(i));
    expect(screen.getByDisplayValue('0.')).toBe(editor);
  }
  expect(dismissKeyboard).toHaveBeenCalledTimes(2);
  expect(settings()).toEqual(sent(3));
});

it('keeps the accepted recipient snapshot when an account reset precedes a rejected preset', async () => {
  const initial = await openCustomDialog({
    swapSlippagePercentageCustomValue: 0.5,
    swapEnableRecipientAddress: true,
    swapToAnotherAccountSwitchOn: true,
  });
  await press('0.1%');
  const rejectPreset = delayWrite();
  const saveRecipient = delayWrite();
  await press('0.5%', 'Recipient');
  await receive({ ...initial, swapToAnotherAccountSwitchOn: false });
  await rejectPreset();
  await saveRecipient(true);
  await receive(sent(2));
  expect(settings()).toEqual(sent(2));
});

it.each([false, true])(
  'keeps a new account selection across repeated presets and Auto (external edit=%s)',
  async (externalEdit) => {
    await acceptCustomEdits(['0.5%', 'Recipient', '0.1%', '0.5%']);
    expect(mockSend).toHaveBeenCalledTimes(4);
    expect(sent().swapEnableRecipientAddress).toBe(true);
    let current = { ...sent(), swapToAnotherAccountSwitchOn: true };
    await receive(current);
    expect(settings()).toEqual(current);
    if (externalEdit) {
      current = { ...current, swapSlippagePercentageCustomValue: 0.1 };
      await receive(current);
      expect(settings()).toEqual(current);
    }
    await press('Auto');
    expect(sent()).toEqual({ ...current, swapSlippagePercentageMode: 'Auto' });
    await receive(sent());
    expect(settings()).toEqual(sent());
  },
);

it.each([
  { preset: 1, early: true },
  { preset: 1, early: false },
  { preset: 0.5, early: true },
])(
  'keeps Recipient off across an account reset and a 0.5% tap (initial=$preset, early replies=$early)',
  async ({ preset, early }) => {
    const initial = await openCustomDialog({
      swapSlippagePercentageCustomValue: preset,
      swapEnableRecipientAddress: true,
      swapIncognitoMode: true,
      swapToAnotherAccountSwitchOn: true,
    });
    const replies = early ? [] : [delayWrite(), delayWrite()];
    await press('Recipient', '0.5%');
    const expected = {
      ...initial,
      swapEnableRecipientAddress: false,
      swapToAnotherAccountSwitchOn: false,
      swapSlippagePercentageCustomValue: 0.5,
    };
    await receive({ ...initial, swapToAnotherAccountSwitchOn: false });
    expect(settings()).toEqual(expected);
    for (const settle of replies) await settle(true);
    await press('Auto');
    expect(sent()).toEqual({ ...expected, swapSlippagePercentageMode: 'Auto' });
  },
);

it.each([true, false])(
  'keeps an account reset that matches the first Auto snapshot (early reply=%s)',
  async (accepted) => {
    await openCustomDialog({ swapEnableRecipientAddress: true });
    await press('Auto');
    await press('Custom');
    await receive({ ...sent(), swapToAnotherAccountSwitchOn: true });
    const settle = accepted ? undefined : delayWrite();
    await press('Auto');
    expect(sent().swapToAnotherAccountSwitchOn).toBe(true);
    await receive(sent(0));
    expect(settings()).toEqual(sent(0));
    await settle?.(true);
    expect(settings()).toEqual(sent(0));
  },
);
