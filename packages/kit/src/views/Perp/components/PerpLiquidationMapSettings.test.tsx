/** @jest-environment jsdom */

import { createRef } from 'react';
import type { ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';

import type { ITradingViewChartSettingsExtraSectionHandle } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings';
import type { IPerpsCustomSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { usePerpLiquidationMapSettingsSections } from './PerpLiquidationMapSettings';

let mockIsDevMode = true;
// The developer setting that offers the map.
let mockIsMapDevSettingOn: boolean | undefined = true;
let mockSettings: Partial<IPerpsCustomSettings> = {};
const mockSetSettings = jest.fn(
  (update: (current: typeof mockSettings) => typeof mockSettings) => {
    mockSettings = update(mockSettings);
  },
);

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const View = ({
    bg,
    children,
    disabled,
    left,
    onPress,
    right,
    testID,
    ...rest
  }: {
    'aria-pressed'?: boolean;
    bg?: string;
    children?: ReactNode;
    disabled?: boolean;
    left?: number;
    onPress?: () => void;
    right?: number;
    testID?: string;
  }) =>
    onPress ? (
      <button
        aria-pressed={rest['aria-pressed']}
        data-testid={testID}
        disabled={disabled}
        onClick={onPress}
        type="button"
      >
        {children}
      </button>
    ) : (
      <div data-bg={bg} data-testid={testID} style={{ left, right }}>
        {children}
      </div>
    );
  return {
    ESwitchSize: { small: 'small', large: 'large' },
    Input: ({
      disabled,
      error,
      onChangeText,
      secureTextEntry,
      testID,
      value,
    }: {
      disabled?: boolean;
      error?: boolean;
      onChangeText: (value: string) => void;
      secureTextEntry?: boolean;
      testID: string;
      value: string;
    }) => (
      <input
        aria-invalid={error}
        data-testid={testID}
        disabled={disabled}
        onChange={(event) => onChangeText(event.target.value)}
        type={secureTextEntry ? 'password' : 'text'}
        value={value}
      />
    ),
    passwordManagerIgnoreProps: {},
    SegmentControl: ({
      onChange,
      options,
      value,
    }: {
      onChange: (value: string) => void;
      options: {
        disabled?: boolean;
        label: string;
        testID: string;
        value: string;
      }[];
      value: string;
    }) => (
      <div>
        {options.map((option) => (
          <button
            aria-pressed={option.value === value}
            data-testid={option.testID}
            disabled={option.disabled}
            key={option.value}
            onClick={() => onChange(option.value)}
            type="button"
          >
            {option.label}
          </button>
        ))}
      </div>
    ),
    SizableText: View,
    Stack: View,
    Switch: ({
      disabled,
      onChange,
      testID,
      value,
    }: {
      disabled?: boolean;
      onChange: (value: boolean) => void;
      testID: string;
      value: boolean;
    }) => (
      <button
        aria-label={testID}
        aria-pressed={value}
        data-testid={testID}
        disabled={disabled}
        onClick={() => onChange(!value)}
        type="button"
      />
    ),
    XStack: View,
    YStack: View,
  };
});
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings/TradingViewSettingsPrimitives',
  () => ({
    SettingsGroup: ({
      children,
      title,
    }: {
      children: ReactNode;
      title?: string;
    }) => (
      <div>
        {title ? <h3>{title}</h3> : null}
        {children}
      </div>
    ),
    SettingsSelect: ({
      disabled,
      onChange,
      optionLabels,
      options,
      testID,
      value,
    }: {
      disabled: boolean;
      onChange: (value: string) => void;
      optionLabels?: Record<string, string>;
      options: readonly string[];
      testID: string;
      value: string;
    }) => (
      <select
        data-testid={testID}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {optionLabels?.[option] ?? option}
          </option>
        ))}
      </select>
    ),
  }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCustomSettingsAtom: () => [mockSettings, mockSetSettings],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings', () => ({
  getDevSettingsPerpsLiquidationMapEnabled: (devSettings: {
    enabled: boolean;
    settings?: { enablePerpsLiquidationMap?: boolean };
  }) =>
    devSettings.enabled &&
    devSettings.settings?.enablePerpsLiquidationMap === true,
  useDevSettingsPersistAtom: () => [
    {
      enabled: mockIsDevMode,
      settings: { enablePerpsLiquidationMap: mockIsMapDevSettingOn },
    },
  ],
}));
jest.mock('../hooks/usePerpsNativeChartLiquidationMap', () => ({
  usePerpLiquidationMapColors: () => ({
    longColor: 'red',
    shortColor: 'green',
  }),
}));

const SETTINGS = 'perp-liquidation-map-settings';
const ENABLED = `${SETTINGS}-enabled`;

function renderSection() {
  const { result } = renderHook(() =>
    usePerpLiquidationMapSettingsSections(true),
  );
  const [section] = result.current ?? [];
  if (!section) throw new OneKeyLocalError('the section is not offered');
  const ref = createRef<ITradingViewChartSettingsExtraSectionHandle>();
  const view = render(
    <section.Component ref={ref} isSelected disabled={false} />,
  );
  const show = (isSelected: boolean) =>
    view.rerender(
      <section.Component ref={ref} isSelected={isSelected} disabled={false} />,
    );
  return { ref, section, show };
}

const isPressed = (testID: string) =>
  screen.getByTestId(testID).getAttribute('aria-pressed') === 'true';
const isDisabled = (testID: string) =>
  screen.getByTestId<HTMLButtonElement>(testID).disabled;
const getSelect = (name: string) =>
  screen.getByTestId<HTMLSelectElement>(`${SETTINGS}-${name}`);
const countColor = (testID: string, color: string) =>
  screen.getByTestId(testID).querySelectorAll(`[data-bg="${color}"]`).length;

describe('usePerpLiquidationMapSettingsSections', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsDevMode = true;
    mockIsMapDevSettingOn = true;
    mockSettings = {};
  });

  it('offers the section to perp markets only while its developer setting is on', () => {
    expect(
      renderHook(() => usePerpLiquidationMapSettingsSections(false)).result
        .current,
    ).toBeUndefined();

    // Dev mode alone does not offer it.
    mockIsMapDevSettingOn = undefined;
    expect(
      renderHook(() => usePerpLiquidationMapSettingsSections(true)).result
        .current,
    ).toBeUndefined();

    // Nor does the setting once dev mode is off.
    mockIsDevMode = false;
    mockIsMapDevSettingOn = true;
    expect(
      renderHook(() => usePerpLiquidationMapSettingsSections(true)).result
        .current,
    ).toBeUndefined();

    mockIsDevMode = true;
    const { section } = renderSection();
    expect(section.id).toBe('liquidationMap');
    expect(section.label).toBe(ETranslations.perp_liquidation_map__title);
  });

  it('locks the settings while the map is off', () => {
    const { ref } = renderSection();
    const locked = [
      `${SETTINGS}-layout-rail`,
      `${SETTINGS}-side-left`,
      `${SETTINGS}-width`,
      `${SETTINGS}-grouping`,
      `${SETTINGS}-cumulative-style-area`,
      `${SETTINGS}-tooltip`,
      `${SETTINGS}-what-if`,
      `${SETTINGS}-changes`,
    ];
    expect(isPressed(ENABLED)).toBe(false);
    expect(isDisabled(ENABLED)).toBe(false);
    for (const testID of locked) {
      expect({ testID, disabled: isDisabled(testID) }).toEqual({
        testID,
        disabled: true,
      });
    }
    fireEvent.click(screen.getByTestId(`${SETTINGS}-layout-rail`));
    expect(isPressed(`${SETTINGS}-layout-rail`)).toBe(false);

    fireEvent.click(screen.getByTestId(ENABLED));
    for (const testID of locked) {
      expect({ testID, disabled: isDisabled(testID) }).toEqual({
        testID,
        disabled: false,
      });
    }

    // Off again, the draft keeps what was set.
    fireEvent.click(screen.getByTestId(`${SETTINGS}-layout-rail`));
    fireEvent.click(screen.getByTestId(ENABLED));
    expect(isDisabled(`${SETTINGS}-layout-rail`)).toBe(true);
    expect(isPressed(`${SETTINGS}-layout-rail`)).toBe(true);
    act(() => {
      void ref.current?.confirm();
    });
    expect(mockSettings).toEqual({
      showLiquidationMap: false,
      liquidationMapSettings: { layout: 'rail' },
    });
  });

  it("keeps edits in a draft until the dialog's confirm", () => {
    const { ref } = renderSection();
    expect(isPressed(ENABLED)).toBe(false);

    fireEvent.click(screen.getByTestId(ENABLED));
    fireEvent.change(getSelect('width'), { target: { value: '40' } });
    fireEvent.click(screen.getByTestId(`${SETTINGS}-layout-rail`));
    fireEvent.click(screen.getByTestId(`${SETTINGS}-side-left`));
    fireEvent.change(getSelect('grouping'), { target: { value: '5' } });
    expect(screen.queryByTestId(`${SETTINGS}-width`)).toBeNull();

    expect(isPressed(`${SETTINGS}-cumulative-style-area`)).toBe(true);
    expect(isPressed(`${SETTINGS}-layout-rail`)).toBe(true);
    expect(isPressed(`${SETTINGS}-side-left`)).toBe(true);
    expect(mockSetSettings).not.toHaveBeenCalled();

    act(() => {
      void ref.current?.confirm();
    });
    expect(mockSetSettings).toHaveBeenCalledTimes(1);
    expect(mockSettings).toEqual({
      showLiquidationMap: true,
      liquidationMapSettings: {
        layout: 'rail',
        side: 'left',
        grouping: 5,
        widthPercent: 40,
      },
    });

    // Confirming again has nothing new to save.
    act(() => {
      void ref.current?.confirm();
    });
    expect(mockSetSettings).toHaveBeenCalledTimes(1);
  });

  it('keeps the legacy axis on the right until the user changes sides', () => {
    mockSettings = {
      showLiquidationMap: true,
      liquidationMapSettings: { layout: 'axis', side: 'left' },
    };
    const { ref } = renderSection();
    expect(isPressed(`${SETTINGS}-cumulative-style-area`)).toBe(true);
    expect(screen.queryByTestId(`${SETTINGS}-layout-axis`)).toBeNull();
    expect(isPressed(`${SETTINGS}-layout-rail`)).toBe(true);
    expect(isPressed(`${SETTINGS}-side-right`)).toBe(true);

    act(() => {
      void ref.current?.confirm();
    });
    expect(mockSetSettings).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId(`${SETTINGS}-side-left`));
    expect(isPressed(`${SETTINGS}-side-left`)).toBe(true);
    act(() => {
      void ref.current?.confirm();
    });
    expect(mockSettings.liquidationMapSettings).toEqual({
      layout: 'rail',
      side: 'left',
    });
  });

  it('saves nothing when the map stays off', () => {
    const { ref } = renderSection();
    fireEvent.click(screen.getByTestId(`${SETTINGS}-changes`));

    act(() => {
      void ref.current?.confirm();
    });
    expect(mockSetSettings).not.toHaveBeenCalled();
  });

  it('starts off and shows the default settings on first enable', () => {
    renderSection();
    expect(isPressed(ENABLED)).toBe(false);
    fireEvent.click(screen.getByTestId(ENABLED));
    expect(isPressed(ENABLED)).toBe(true);
    expect(isPressed(`${SETTINGS}-layout-dock`)).toBe(true);
    expect(isPressed(`${SETTINGS}-side-right`)).toBe(true);
    expect(getSelect('width').value).toBe('30');
    expect(getSelect('grouping').value).toBe('auto');
    expect(isPressed(`${SETTINGS}-tooltip`)).toBe(true);
    expect(screen.queryByTestId(/liquidation-map-settings-mode-/)).toBeNull();
    expect(isPressed(`${SETTINGS}-cumulative-style-area`)).toBe(true);
    expect(isPressed(`${SETTINGS}-changes`)).toBe(false);
    expect(isPressed(`${SETTINGS}-what-if`)).toBe(false);

    fireEvent.click(screen.getByTestId(`${SETTINGS}-what-if`));
    fireEvent.click(screen.getByTestId(`${SETTINGS}-cumulative-style-off`));
    expect(isPressed(`${SETTINGS}-cumulative-style-off`)).toBe(true);
    expect(isPressed(`${SETTINGS}-changes`)).toBe(false);
    expect(isPressed(`${SETTINGS}-what-if`)).toBe(true);
  });

  it('preserves individual edits across toggles and saves only the edited settings', () => {
    const { ref } = renderSection();
    fireEvent.click(screen.getByTestId(ENABLED));
    fireEvent.click(screen.getByTestId(`${SETTINGS}-cumulative-style-line`));
    fireEvent.click(screen.getByTestId(`${SETTINGS}-changes`));
    fireEvent.click(screen.getByTestId(ENABLED));
    fireEvent.click(screen.getByTestId(ENABLED));
    expect(isPressed(`${SETTINGS}-cumulative-style-line`)).toBe(true);
    expect(isPressed(`${SETTINGS}-changes`)).toBe(true);
    expect(isPressed(`${SETTINGS}-what-if`)).toBe(false);
    expect(mockSetSettings).not.toHaveBeenCalled();
    act(() => {
      void ref.current?.confirm();
    });
    expect(mockSettings).toEqual({
      showLiquidationMap: true,
      liquidationMapSettings: {
        changes: true,
        cumulative: true,
        cumulativeStyle: 'line',
      },
    });
  });

  it('only offers controls the selected layout can draw and preserves hidden settings', () => {
    mockSettings = { showLiquidationMap: true };
    renderSection();
    fireEvent.change(getSelect('width'), { target: { value: '40' } });
    fireEvent.click(screen.getByTestId(`${SETTINGS}-side-left`));
    fireEvent.click(screen.getByTestId(`${SETTINGS}-cumulative-style-line`));
    fireEvent.click(screen.getByTestId(`${SETTINGS}-changes`));
    fireEvent.click(screen.getByTestId(`${SETTINGS}-what-if`));
    fireEvent.click(screen.getByTestId(`${SETTINGS}-layout-rail`));
    expect(screen.queryByTestId(`${SETTINGS}-width`)).toBeNull();
    expect(isPressed(`${SETTINGS}-side-left`)).toBe(true);
    fireEvent.click(screen.getByTestId(`${SETTINGS}-layout-ribbons`));
    expect(screen.queryByTestId(`${SETTINGS}-changes`)).toBeNull();
    expect(
      screen.queryByTestId(`${SETTINGS}-cumulative-style-line`),
    ).toBeNull();
    expect(isPressed(`${SETTINGS}-what-if`)).toBe(true);
    fireEvent.click(screen.getByTestId(`${SETTINGS}-layout-dock`));
    expect(isPressed(`${SETTINGS}-cumulative-style-line`)).toBe(true);
    expect(isPressed(`${SETTINGS}-changes`)).toBe(true);
    expect(isPressed(`${SETTINGS}-what-if`)).toBe(true);
    expect(isPressed(`${SETTINGS}-side-left`)).toBe(true);
    expect(getSelect('width').value).toBe('40');
  });

  it('uses the chart colors and drops the retired palette when saving', () => {
    const saved = { palette: 'colorBlind', widthPercent: 40 };
    mockSettings = { showLiquidationMap: true, liquidationMapSettings: saved };
    const { ref } = renderSection();
    expect(
      screen.queryByText(ETranslations.market_drawing_color__title),
    ).toBeNull();
    const dock = `${SETTINGS}-layout-dock`;
    expect(countColor(dock, 'green')).toBe(2);
    expect(countColor(dock, 'red')).toBe(2);
    fireEvent.click(screen.getByTestId(`${SETTINGS}-side-left`));
    act(() => {
      void ref.current?.confirm();
    });
    expect(mockSettings.liquidationMapSettings).toEqual({
      widthPercent: 40,
      side: 'left',
    });
  });

  it('mirrors the layout previews with the selected side', () => {
    mockSettings = { showLiquidationMap: true };
    renderSection();
    const bar = (layout: string) =>
      screen
        .getByTestId(`${SETTINGS}-layout-${layout}`)
        .querySelector<HTMLElement>('[data-bg="green"]')?.style;
    expect(bar('dock')?.right).toBe('4px');
    fireEvent.click(screen.getByTestId(`${SETTINGS}-side-left`));
    expect(bar('dock')?.left).toBe('4px');
    expect(bar('dock')?.right).toBe('');
    expect(bar('rail')?.left).toBe('0px');
  });

  it("restores and saves the defaults with the dialog's reset", () => {
    mockSettings = {
      showChartLines: false,
      showLiquidationMap: true,
      liquidationMapSettings: {
        layout: 'rail',
        whatIf: true,
        changes: true,
        cumulativeStyle: 'line',
      },
    };
    const { ref } = renderSection();
    expect(isPressed(`${SETTINGS}-what-if`)).toBe(true);
    fireEvent.click(screen.getByTestId(`${SETTINGS}-side-left`));

    act(() => {
      void ref.current?.reset();
    });
    // The other Perps settings stay.
    expect(mockSettings).toEqual({
      showChartLines: false,
      showLiquidationMap: false,
      liquidationMapSettings: undefined,
    });
    expect(isPressed(ENABLED)).toBe(false);
    expect(isPressed(`${SETTINGS}-cumulative-style-area`)).toBe(true);
    expect(isPressed(`${SETTINGS}-changes`)).toBe(false);
    expect(isPressed(`${SETTINGS}-what-if`)).toBe(false);
    expect(isPressed(`${SETTINGS}-layout-dock`)).toBe(true);
    expect(isPressed(`${SETTINGS}-side-right`)).toBe(true);
  });

  it('renders nothing while another section shows, and keeps its draft', () => {
    const { ref, show } = renderSection();
    fireEvent.click(screen.getByTestId(ENABLED));

    show(false);
    expect(screen.queryByTestId(`${SETTINGS}-section`)).toBeNull();

    // The dialog confirms from any section.
    act(() => {
      void ref.current?.confirm();
    });
    expect(mockSettings.showLiquidationMap).toBe(true);

    show(true);
    expect(isPressed(`${SETTINGS}-cumulative-style-area`)).toBe(true);
  });

  it('does not render a client-side provider key input', () => {
    renderSection();
    expect(screen.queryByTestId(`${SETTINGS}-key`)).toBeNull();
    expect(screen.queryByTestId(`${SETTINGS}-key-status`)).toBeNull();
  });

  // The dialog keeps the sections it opened with, so the developer setting
  // can go off under it, e.g. from the page under a floating window.
  it('locks the open section once its developer setting goes off', () => {
    mockSettings = {
      showLiquidationMap: true,
      liquidationMapSettings: { layout: 'rail' },
    };
    const { ref, show } = renderSection();
    fireEvent.click(screen.getByTestId(`${SETTINGS}-layout-dock`));

    mockIsMapDevSettingOn = false;
    show(true);
    for (const testID of [
      ENABLED,
      `${SETTINGS}-layout-rail`,
      `${SETTINGS}-what-if`,
    ]) {
      expect({ testID, disabled: isDisabled(testID) }).toEqual({
        testID,
        disabled: true,
      });
    }

    // Confirm and reset leave the saved map settings alone.
    act(() => {
      void ref.current?.confirm();
    });
    act(() => {
      void ref.current?.reset();
    });
    expect(mockSetSettings).not.toHaveBeenCalled();
  });
});
