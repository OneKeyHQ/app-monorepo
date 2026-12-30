/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { Dialog } from '@onekeyhq/components';
import { EAtomNames } from '@onekeyhq/kit-bg/src/states/jotai/atomNames';
import type { ISettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { JotaiCrossAtom } from '@onekeyhq/kit-bg/src/states/jotai/utils/JotaiCrossAtom';
import { wrapAtomPro } from '@onekeyhq/kit-bg/src/states/jotai/utils/wrapAtomPro';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { dismissKeyboard } from '@onekeyhq/shared/src/keyboard';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ESwapSlippageSegmentKey } from '@onekeyhq/shared/types/swap/types';

import { SwapSettingsHeaderButton } from './SwapHeaderRightActionContainer';

const { atom, createStore, useAtom } =
  jest.requireActual<typeof import('jotai')>('jotai');
const mockSettings = atom({
  swapSlippagePercentageMode: ESwapSlippageSegmentKey.AUTO,
  swapSlippagePercentageCustomValue: 1,
});
let mockUiSettings = mockSettings;
let mockWindowHeight = 800;
let mockStore: ReturnType<typeof createStore>;
let mockContent: ReactNode;
let mockWidthClass: 'compact' | 'expanded';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  isNative: true,
  isNativeAndroid: true,
  isNativeMainThread: true,
  enableNativeBackgroundThread: false,
}));
jest.mock('@onekeyhq/shared/src/appGlobals', () => ({
  __esModule: true,
  default: {},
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
    return new JotaiCrossAtom(EAtomNames.settingsAtom, () => mockUiSettings);
  },
  useSettingsAtom: () => useAtom(mockUiSettings, { store: mockStore }),
  useSettingsPersistAtom: () => [{}],
}));
jest.mock('../../hooks/useSwapState', () => ({
  useSwapSlippagePercentageModeInfo: () => {
    const [settings] = useAtom(mockUiSettings, { store: mockStore });
    return {
      slippageItem: {
        key: settings.swapSlippagePercentageMode,
        value: settings.swapSlippagePercentageCustomValue,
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
jest.mock('@onekeyhq/components', () => {
  const { useSharedPress } = jest.requireActual<
    typeof import('@onekeyhq/components/src/primitives/Button/useEvent')
  >('../../../../../../components/src/primitives/Button/useEvent');
  const Box = ({ children }: { children: ReactNode }) => children;
  return {
    EPageType: { modal: 'modal' },
    getOverlayWidthClass: () => mockWidthClass,
    YStack: Box,
    XStack: Box,
    ScrollView: ({ children }: { children: ReactNode }) => (
      <div data-testid="inner-scroll">{children}</div>
    ),
    HeightTransition: ({
      children,
      skipInitialAnimation,
    }: {
      children: ReactNode;
      skipInitialAnimation?: boolean;
    }) => <div data-animate-from-zero={!skipInitialAnimation}>{children}</div>,
    Badge: Box,
    SizableText: Box,
    Button: ({
      children,
      onPress,
      onPressDebounce,
    }: {
      children: ReactNode;
      onPress: () => void;
      onPressDebounce?: number;
    }) => {
      const press = useSharedPress({ onPress, onPressDebounce });
      return (
        <button type="button" onClick={press.onPress as unknown as () => void}>
          {children}
        </button>
      );
    },
    Divider: () => null,
    Icon: () => null,
    Switch: ({
      value,
      onChange,
    }: {
      value?: boolean;
      onChange: (value: boolean) => void;
    }) =>
      value === undefined ? null : (
        <button type="button" onClick={() => onChange(!value)}>
          Recipient
        </button>
      ),
    useSafeAreaInsets: () => ({ top: 0 }),
    useKeyboardHeight: () => 0,
    Dialog: {
      show: jest.fn(({ renderContent }: { renderContent: ReactNode }) => {
        mockContent = renderContent;
      }),
    },
    HeaderIconButton: ({ onPress }: { onPress: () => void }) => (
      <button type="button" onClick={onPress}>
        Settings
      </button>
    ),
    SegmentControl: ({
      options,
      onChange,
    }: {
      options: { value: string }[];
      onChange: (value: string) => void;
    }) =>
      options.map(({ value }) => (
        <button type="button" key={value} onClick={() => onChange(value)}>
          {value}
        </button>
      )),
    Input: ({
      value,
      autoFocus,
      onChangeText,
    }: {
      value: string;
      autoFocus: boolean;
      onChangeText: (value: string) => void;
    }) => (
      <input
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChangeText(e.target.value)}
      />
    ),
  };
});
jest.mock('../SwapProviderMirror', () => ({
  SwapProviderMirror: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('@onekeyhq/kit/src/utils/onboardingEntryGate', () => ({
  shouldRedirectOnboardingToTravelMode: () => false,
}));
jest.mock('react-native', () => ({
  Dimensions: { get: () => ({ width: 360, height: mockWindowHeight }) },
  Platform: { select: () => undefined },
  StyleSheet: { hairlineWidth: 1, create: (styles: unknown) => styles },
  useWindowDimensions: () => ({ height: 800 }),
}));
jest.mock('react-native-reanimated', () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/useReferFriends', () => ({}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/marketV2', () => ({}));
jest.mock('@onekeyhq/shared/src/routes', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({}));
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
const nextFrame = () =>
  act(() => {
    jest.advanceTimersByTime(20);
  });

describe('Swap advanced settings slippage', () => {
  let closeDialog: () => void;
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockWindowHeight = 800;
    mockWidthClass = 'compact';
    mockStore = createStore();
    mockUiSettings = mockSettings;
    render(<SwapSettingsHeaderButton compact />);
    tap('Settings');
    closeDialog = render(mockContent).unmount;
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    appGlobals.$jotaiBgSync = undefined;
  });

  it('opens a saved Android Custom editor at its natural height with focus', () => {
    tap('Custom');
    closeDialog();
    tap('Settings');
    render(mockContent);
    expect(Dialog.show).toHaveBeenLastCalledWith(
      expect.objectContaining({
        boundedSheetLayout: true,
        anchorSheetContentToBottom: true,
      }),
    );
    expect(screen.queryByTestId('inner-scroll')).toBeNull();
    const input = screen.getByDisplayValue('1');
    expect(document.activeElement).toBe(input);
    expect(input.closest('[data-animate-from-zero="true"]')).toBeNull();
    input.blur();
    nextFrame();
    expect(document.activeElement).not.toBe(input);
    tap('Auto');
    expect(dismissKeyboard).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it.each([480, 560, 800])(
    'allows the full sheet to scroll after a resize from %i dp',
    (height) => {
      closeDialog();
      mockWindowHeight = height;
      tap('Settings');
      expect(Dialog.show).toHaveBeenLastCalledWith(
        expect.objectContaining({
          boundedSheetLayout: true,
          anchorSheetContentToBottom: true,
        }),
      );
      expect(
        jest.mocked(Dialog.show).mock.calls.at(-1)?.[0]
          ?.fixedHeaderFooterHeight,
      ).toBeUndefined();
    },
  );

  it('uses native focus on attachment when switching inside an open sheet', () => {
    tap('Custom');
    expect(document.activeElement).toBe(screen.getByRole('textbox'));
  });

  it('does not refocus an editor removed before the next frame', () => {
    tap('Custom');
    const input = screen.getByRole('textbox');
    const focus = jest.spyOn(input, 'focus');
    tap('Auto');
    nextFrame();
    expect(focus).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it.each([
    { android: false, widthClass: 'compact' },
    { android: true, widthClass: 'expanded' },
  ] as const)(
    'preserves the existing scroll layout for %o',
    ({ android, widthClass }) => {
      closeDialog();
      jest.replaceProperty(platformEnv, 'isNativeAndroid', android);
      mockWidthClass = widthClass;
      tap('Settings');
      render(mockContent);
      expect(Dialog.show).toHaveBeenLastCalledWith(
        expect.objectContaining({
          boundedSheetLayout: false,
          anchorSheetContentToBottom: false,
        }),
      );
      expect(screen.queryByTestId('inner-scroll')).not.toBeNull();
    },
  );

  it('dismisses the Android keyboard before removing the editor and refocuses on Custom', () => {
    tap('Custom');
    nextFrame();
    const input = screen.getByRole('textbox');
    expect(document.activeElement).toBe(input);
    expect(dismissKeyboard).not.toHaveBeenCalled();
    jest.mocked(dismissKeyboard).mockImplementationOnce(() => {
      expect(document.activeElement).toBe(input);
      expect(input.isConnected).toBe(true);
      expect(mockStore.get(mockSettings).swapSlippagePercentageMode).toBe(
        'Auto',
      );
    });
    tap('Auto');
    expect(dismissKeyboard).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('textbox')).toBeNull();
    tap('Custom');
    nextFrame();
    expect(screen.getByRole('textbox')).toBe(document.activeElement);
    expect(dismissKeyboard).toHaveBeenCalledTimes(1);
  });

  it('does not reopen Custom when a pending edit fires after Auto', () => {
    tap('Custom');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '0.2' } });
    tap('Auto');
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(mockStore.get(mockSettings).swapSlippagePercentageMode).toBe('Auto');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it.each([true, false])(
    'refocuses with the saved value when Custom reopens (batched=%s)',
    (batched) => {
      tap('Custom');
      const input = screen.getByRole('textbox');
      fireEvent.change(input, { target: { value: '5' } });
      jest.mocked(dismissKeyboard).mockImplementationOnce(() => input.blur());
      const toggle = () => {
        tap('Auto');
        tap('Custom');
      };
      // Android may coalesce the two updates into a single Custom echo.
      if (batched) act(toggle);
      else toggle();
      act(() => {
        jest.advanceTimersByTime(500);
      });
      expect(
        mockStore.get(mockSettings).swapSlippagePercentageCustomValue,
      ).toBe(1);
      expect(screen.getByDisplayValue('1')).toBe(document.activeElement);
    },
  );

  it('still applies a valid edit when closing in Custom', () => {
    tap('Custom');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '0.3' } });
    closeDialog();
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(mockStore.get(mockSettings)).toEqual({
      swapSlippagePercentageMode: 'Custom',
      swapSlippagePercentageCustomValue: 0.3,
    });
  });

  it.each(['Auto', '0.5%'])(
    'keeps the new %s choice while the previous dialog exits',
    (choice) => {
      tap('Custom');
      const oldInput = screen.getByRole('textbox');
      fireEvent.change(oldInput, { target: { value: '0.3' } });
      const dialog = jest.mocked(Dialog.show).mock.calls.at(-1)?.[0];
      act(() => {
        dialog?.onCloseStart?.();
        jest.advanceTimersByTime(150);
      });
      expect(
        mockStore.get(mockSettings).swapSlippagePercentageCustomValue,
      ).toBe(0.3);

      // The portal retains the exiting editor until onExited.
      tap('Settings');
      const next = render(mockContent);
      fireEvent.click(within(next.container).getByText(choice));
      closeDialog();
      act(() => {
        jest.advanceTimersByTime(500);
      });
      expect(mockStore.get(mockSettings)).toEqual({
        swapSlippagePercentageMode: choice === 'Auto' ? 'Auto' : 'Custom',
        swapSlippagePercentageCustomValue: choice === 'Auto' ? 0.3 : 0.5,
      });
    },
  );

  it('shows the saved preset immediately when it replaces a pending draft', () => {
    tap('Custom');
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: '0.01' },
    });
    tap('1 %');
    expect(screen.getByDisplayValue('1')).toBeTruthy();
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(mockStore.get(mockSettings).swapSlippagePercentageCustomValue).toBe(
      1,
    );
  });

  it('accepts edits after a preset is tapped while Auto is still pending', () => {
    tap('Custom');
    act(() => {
      tap('Auto');
      tap('0.1%');
    });
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: '0.27' },
    });
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(mockStore.get(mockSettings).swapSlippagePercentageCustomValue).toBe(
      0.27,
    );
  });

  it('retains the last preset when closing with an older input pending', () => {
    tap('Custom');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '5' } });
    tap('0.5%');
    closeDialog();
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(mockStore.get(mockSettings).swapSlippagePercentageCustomValue).toBe(
      0.5,
    );
  });

  it('ignores the last edit delivered in the same event batch as Auto', () => {
    tap('Custom');
    const input = screen.getByRole('textbox');
    act(() => {
      tap('Auto');
      fireEvent.change(input, { target: { value: '4' } });
    });
    expect(screen.queryByRole('textbox')).toBeNull();
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(mockStore.get(mockSettings).swapSlippagePercentageMode).toBe('Auto');
  });

  it('ignores a pending edit while the UI is still waiting for Auto', () => {
    tap('Custom');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '5' } });
    act(() => {
      tap('Auto');
      // The native settings echo can arrive after the debounce expires.
      jest.advanceTimersByTime(500);
    });
    expect(mockStore.get(mockSettings).swapSlippagePercentageMode).toBe('Auto');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  function setupSplitSettings() {
    closeDialog();
    jest.replaceProperty(platformEnv, 'enableNativeBackgroundThread', true);
    const name = EAtomNames.settingsAtom;
    const proxy = wrapAtomPro(
      name,
      mockSettings as unknown as Parameters<typeof wrapAtomPro>[1],
    );
    proxy.storageReady = Promise.resolve(true);
    mockUiSettings = proxy as unknown as typeof mockSettings;

    return { name, proxy };
  }

  it('composes a recipient toggle and a mode switch in the same batch', async () => {
    setupSplitSettings();
    tap('Settings');
    render(mockContent);
    await act(async () => {
      tap('Recipient');
      tap('Custom');
    });
    expect(mockStore.get(mockSettings)).toMatchObject({
      swapSlippagePercentageMode: 'Custom',
      swapEnableRecipientAddress: true,
    });
  });

  it('merges an edit with recipient settings delivered before React renders', async () => {
    const { name, proxy } = setupSplitSettings();
    tap('Settings');
    render(mockContent);
    await act(async () => {
      tap('Custom');
    });
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: '0.31' },
    });
    await act(async () => {
      await mockStore.set(proxy, {
        name,
        payload: {
          ...mockStore.get(mockSettings),
          swapEnableRecipientAddress: true,
        },
        $$isFromBgStatesSyncBroadcast: true,
      });
      jest.advanceTimersByTime(350);
    });
    expect(mockStore.get(mockSettings)).toMatchObject({
      swapSlippagePercentageCustomValue: 0.31,
      swapEnableRecipientAddress: true,
    });
  });

  it.each(['0.5%', 'Auto'])(
    'restores the value and keeps editing after a rejected %s write',
    async (label) => {
      setupSplitSettings();
      const send = jest.fn().mockResolvedValue(undefined);
      appGlobals.$jotaiBgSync = {
        proxyStateUpdateActionFromUiToBg: send,
      } as unknown as typeof appGlobals.$jotaiBgSync;
      tap('Settings');
      render(mockContent);
      await act(async () => {
        tap('Custom');
      });
      send.mockRejectedValueOnce(new Error('background unavailable'));
      await act(async () => {
        tap(label);
      });
      expect(screen.getByDisplayValue('1')).toBeTruthy();
      fireEvent.change(screen.getByRole('textbox'), {
        target: { value: '0.27' },
      });
      await act(async () => {
        jest.advanceTimersByTime(500);
      });
      expect(
        mockStore.get(mockSettings).swapSlippagePercentageCustomValue,
      ).toBe(0.27);
    },
  );

  it('keeps the latest mode, preset and decimal draft while Android settings are in flight', async () => {
    const { name, proxy } = setupSplitSettings();
    // Hold each native write until its background broadcast is delivered.
    const echoes: (() => Promise<void>)[] = [];
    appGlobals.$jotaiBgSync = {
      proxyStateUpdateActionFromUiToBg: ({ payload }: { payload: unknown }) =>
        new Promise<void>((resolve) => {
          echoes.push(async () => {
            await mockStore.set(proxy, {
              name,
              payload,
              $$isFromBgStatesSyncBroadcast: true,
            });
            resolve();
          });
        }),
    } as unknown as typeof appGlobals.$jotaiBgSync;
    const echo = async () => {
      const deliver = echoes.shift();
      expect(deliver).toBeDefined();
      if (deliver) await act(deliver);
    };
    tap('Settings');
    const dialog = render(mockContent);
    await act(async () => {
      tap('Custom');
    });
    expect(screen.getByRole('textbox')).toBe(document.activeElement);
    await act(async () => {
      tap('0.5%');
      tap('Auto');
    });
    await echo();
    expect(screen.queryByRole('textbox')).toBeNull();
    await echo();
    await echo();
    expect(mockStore.get(mockSettings)).toEqual({
      swapSlippagePercentageMode: ESwapSlippageSegmentKey.AUTO,
      swapSlippagePercentageCustomValue: 0.5,
    });

    await act(async () => {
      tap('Custom');
    });
    await echo();
    await act(async () => {
      tap('Auto');
    });
    await act(async () => {
      tap('Custom');
    });
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '0.' } });
    await echo();
    await echo();
    expect(screen.getByDisplayValue('0.')).toBe(input);
    fireEvent.change(input, { target: { value: '0.3' } });
    await act(async () => {
      dialog.unmount();
    });
    tap('Settings');
    render(mockContent);
    await act(async () => {
      tap('Auto');
    });
    await echo();
    await echo();
    expect(mockStore.get(mockSettings)).toEqual({
      swapSlippagePercentageMode: ESwapSlippageSegmentKey.AUTO,
      swapSlippagePercentageCustomValue: 0.3,
    });
    expect(echoes).toHaveLength(0);
  });

  it('leaves the non-Android keyboard alone', () => {
    jest.replaceProperty(platformEnv, 'isNativeAndroid', false);
    tap('Custom');
    tap('Auto');
    expect(dismissKeyboard).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
