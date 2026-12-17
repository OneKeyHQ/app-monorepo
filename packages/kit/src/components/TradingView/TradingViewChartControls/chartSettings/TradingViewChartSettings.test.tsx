/** @jest-environment jsdom */

import { useImperativeHandle, useState } from 'react';
import type { KeyboardEvent, ReactNode, Ref } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { TradingViewChartSettings } from './TradingViewChartSettings';
import { createTradingViewChartSettingsValue } from './TradingViewSettingsMockState';

import type {
  ITradingViewChartSettingsExtraSection,
  ITradingViewChartSettingsExtraSectionProps,
} from './TradingViewChartSettings';
import type { ITradingViewChartSettingsValue } from './TradingViewSettingsMockState';

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('react-native', () => ({
  useWindowDimensions: () => ({ height: 800, width: 1200 }),
}));

jest.mock('./TradingViewSettingsDialog', () => ({
  TradingViewSettingsDialog: ({
    children,
    onConfirm,
    onReset,
    testIDPrefix,
  }: {
    children: (footer: ReactNode) => ReactNode;
    onConfirm?: () => boolean | Promise<boolean>;
    onReset: () => void;
    testIDPrefix: string;
  }) =>
    children(
      <>
        <button
          data-testid={`${testIDPrefix}-mock-reset`}
          onClick={onReset}
          type="button"
        >
          Reset
        </button>
        <button
          data-testid={`${testIDPrefix}-mock-confirm`}
          onClick={() => void onConfirm?.()}
          type="button"
        >
          Confirm
        </button>
      </>,
    ),
}));

jest.mock('@onekeyhq/components', () => {
  const View = ({
    accessible,
    children,
    collapsable,
    disabled,
    onKeyDown,
    onPress,
    ref,
    tabIndex,
    testID,
    'aria-checked': ariaChecked,
  }: {
    accessible?: boolean;
    children?: ReactNode;
    collapsable?: boolean;
    disabled?: boolean;
    onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
    onPress?: () => void;
    ref?: Ref<HTMLButtonElement>;
    tabIndex?: number;
    testID?: string;
    'aria-checked'?: boolean;
  }) =>
    onPress || onKeyDown ? (
      <button
        ref={ref}
        data-accessible={accessible}
        data-checked={ariaChecked}
        data-pressable={String(Boolean(onPress))}
        data-testid={testID}
        disabled={disabled}
        onClick={onPress}
        onKeyDown={onKeyDown}
        tabIndex={tabIndex}
        type="button"
      >
        {children}
      </button>
    ) : (
      <div
        data-accessible={accessible}
        data-checked={ariaChecked}
        data-collapsable={collapsable}
        data-testid={testID}
      >
        {children}
      </div>
    );

  return {
    Button: View,
    Checkbox: ({
      description,
      label,
      onChange,
      testID,
      value,
    }: {
      description?: string;
      label?: ReactNode;
      onChange?: (value: boolean) => void;
      testID?: string;
      value?: boolean;
    }) => (
      <button
        data-description={description}
        data-testid={testID}
        data-value={String(value)}
        onClick={() => onChange?.(!value)}
        type="button"
      >
        {label}
      </button>
    ),
    ColorPicker: ({
      disabled,
      onChange,
      testID,
      value,
    }: {
      disabled?: boolean;
      onChange?: (value: string) => void;
      testID?: string;
      value?: string;
    }) => (
      <button
        aria-label={testID ?? 'color picker'}
        data-testid={testID ? `${testID}-trigger` : undefined}
        data-value={value}
        disabled={disabled}
        onClick={() => {
          if (testID === 'latest-price-up-color') {
            onChange?.('#123456');
          }
          if (testID === 'latest-price-down-color') {
            onChange?.('#654321');
          }
        }}
        type="button"
      />
    ),
    DesktopTabItem: ({
      label,
      onPress,
      testID,
    }: {
      label?: string;
      onPress?: () => void;
      testID?: string;
    }) => (
      <button data-testid={testID} onClick={onPress} type="button">
        {label}
      </button>
    ),
    Divider: () => <hr />,
    Icon: () => null,
    IconButton: View,
    Page: {
      Footer: View,
      FooterActions: ({ cancelButton }: { cancelButton?: ReactNode }) => (
        <>{cancelButton}</>
      ),
    },
    Popover: ({
      renderContent,
      renderTrigger,
    }: {
      renderContent?: (props: { closePopover: () => void }) => ReactNode;
      renderTrigger?: ReactNode;
    }) => (
      <>
        {renderTrigger}
        {renderContent?.({ closePopover: jest.fn() })}
      </>
    ),
    ScrollView: View,
    Select: ({
      defaultTriggerInputProps,
      items,
      onChange,
      testID,
      value,
    }: {
      defaultTriggerInputProps?: { leftIconName?: string };
      items: {
        label: string;
        value: string;
        leading?: { props: { name?: string } };
      }[];
      onChange: (value: string) => void;
      testID: string;
      value: string;
    }) => (
      <select
        data-testid={testID}
        data-left-icon={defaultTriggerInputProps?.leftIconName}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {items.map((item) => (
          <option
            key={item.value}
            value={item.value}
            data-icon={item.leading?.props.name}
          >
            {item.label}
          </option>
        ))}
      </select>
    ),
    SizableText: View,
    Stack: View,
    XStack: View,
    YStack: View,
    useMedia: () => ({ md: false }),
  };
});

describe('TradingViewChartSettings', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('updates latest-price up and down colors independently', () => {
    const initialValue = createTradingViewChartSettingsValue();
    const onChange = jest.fn<void, [ITradingViewChartSettingsValue]>();

    render(
      <TradingViewChartSettings
        defaultValue={initialValue}
        mobileLayout
        onChange={onChange}
      />,
    );

    const upColorTrigger = screen.getByTestId('latest-price-up-color-trigger');
    const downColorTrigger = screen.getByTestId(
      'latest-price-down-color-trigger',
    );

    expect(upColorTrigger.getAttribute('data-value')).toBe(
      initialValue.latestPriceLine.upColor,
    );
    expect(downColorTrigger.getAttribute('data-value')).toBe(
      initialValue.latestPriceLine.downColor,
    );

    fireEvent.click(upColorTrigger);

    const valueAfterUpChange =
      onChange.mock.calls[onChange.mock.calls.length - 1]?.[0];
    expect(valueAfterUpChange?.latestPriceLine).toEqual({
      ...initialValue.latestPriceLine,
      upColor: '#123456',
    });

    fireEvent.click(downColorTrigger);

    const valueAfterDownChange =
      onChange.mock.calls[onChange.mock.calls.length - 1]?.[0];
    expect(valueAfterDownChange?.latestPriceLine).toEqual({
      ...initialValue.latestPriceLine,
      upColor: '#123456',
      downColor: '#654321',
    });
  });

  it('shows the previous-close option disabled by default and updates it', () => {
    const initialValue = createTradingViewChartSettingsValue();
    const onChange = jest.fn<void, [ITradingViewChartSettingsValue]>();

    render(
      <TradingViewChartSettings
        defaultValue={initialValue}
        mobileLayout
        onChange={onChange}
      />,
    );

    const previousCloseCheckbox = screen.getByTestId(
      'trading-view-settings-checkbox-previous-close',
    );
    expect(previousCloseCheckbox.textContent).toBe('market.prev_close');
    expect(previousCloseCheckbox.getAttribute('data-value')).toBe('false');

    fireEvent.click(previousCloseCheckbox);

    const nextValue = onChange.mock.calls.at(-1)?.[0];
    expect(nextValue?.options.previousClose).toBe(true);
  });

  it('shows the navigation buttons option disabled by default and updates it', () => {
    const initialValue = createTradingViewChartSettingsValue();
    const onChange = jest.fn<void, [ITradingViewChartSettingsValue]>();

    render(
      <TradingViewChartSettings
        defaultValue={initialValue}
        mobileLayout
        onChange={onChange}
      />,
    );

    const navigationButtonsCheckbox = screen.getByTestId(
      'trading-view-settings-checkbox-navigation-buttons',
    );
    expect(navigationButtonsCheckbox.textContent).toBe(
      'chart_navigation_buttons__title',
    );
    expect(navigationButtonsCheckbox.getAttribute('data-description')).toBe(
      'chart_navigation_buttons__desc',
    );
    expect(navigationButtonsCheckbox.getAttribute('data-value')).toBe('false');

    fireEvent.click(navigationButtonsCheckbox);

    const nextValue = onChange.mock.calls.at(-1)?.[0];
    expect(nextValue?.options.navigationButtons).toBe(true);
  });

  it('names the tap switch after the candle summary it shows', () => {
    const initialValue = createTradingViewChartSettingsValue();
    const onChange = jest.fn<void, [ITradingViewChartSettingsValue]>();

    render(
      <TradingViewChartSettings
        defaultValue={{
          ...initialValue,
          options: { ...initialValue.options, clickInteraction: true },
        }}
        mobileLayout
        onChange={onChange}
      />,
    );

    const tapCheckbox = screen.getByTestId(
      'trading-view-settings-checkbox-click-interaction',
    );
    expect(tapCheckbox.textContent).toBe(
      'market_chart_settings_tap_candle_summary__title',
    );
    expect(tapCheckbox.getAttribute('data-description')).toBeNull();
    expect(tapCheckbox.getAttribute('data-value')).toBe('true');

    fireEvent.click(tapCheckbox);

    expect(onChange.mock.calls.at(-1)?.[0].options.clickInteraction).toBe(
      false,
    );
  });

  it('keeps the chart interface group when only navigation buttons are offered', () => {
    render(
      <TradingViewChartSettings
        defaultValue={createTradingViewChartSettingsValue()}
        mobileLayout
        hiddenOptionIds={['clickInteraction']}
      />,
    );

    expect(
      screen.queryByTestId('trading-view-settings-checkbox-click-interaction'),
    ).toBeNull();
    expect(
      screen.getByTestId('trading-view-settings-checkbox-navigation-buttons'),
    ).toBeTruthy();
  });

  it.each([true, false])(
    'shows the host page groups after the color preferences (mobile layout: %s)',
    (mobileLayout) => {
      const { container } = render(
        <TradingViewChartSettings
          defaultValue={createTradingViewChartSettingsValue()}
          mobileLayout={mobileLayout}
          hostGroups={<div data-testid="host-groups" />}
        />,
      );

      const testIDs = Array.from(
        container.querySelectorAll('[data-testid]'),
      ).map((element) => element.getAttribute('data-testid'));
      const hostGroupsIndex = testIDs.indexOf('host-groups');
      expect(
        testIDs.indexOf('trading-view-settings-select-price-change-colors'),
      ).toBeLessThan(hostGroupsIndex);
      expect(hostGroupsIndex).toBeLessThan(
        testIDs.indexOf('trading-view-settings-checkbox-body'),
      );
    },
  );

  it('lets the chart display leading row confirm pending edits', async () => {
    const onConfirm = jest.fn<Promise<void>, [ITradingViewChartSettingsValue]>(
      () => Promise.resolve(),
    );
    let confirmDraft: (() => Promise<boolean>) | undefined;

    render(
      <TradingViewChartSettings
        defaultValue={createTradingViewChartSettingsValue()}
        mobileLayout
        showChartType
        onConfirm={onConfirm}
        renderChartDisplayLeadingRow={(helpers) => {
          confirmDraft = helpers.confirmDraft;
          return null;
        }}
      />,
    );

    fireEvent.change(
      screen.getByTestId('trading-view-settings-select-chart-type'),
      { target: { value: 'line' } },
    );

    let confirmed = false;
    await act(async () => {
      confirmed = (await confirmDraft?.()) ?? false;
    });

    expect(confirmed).toBe(true);
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ chartType: 'line' }),
    );
  });

  it('offers the candle summary styles as cards with a preview each', () => {
    const onChange = jest.fn<void, [ITradingViewChartSettingsValue]>();
    render(
      <TradingViewChartSettings
        defaultValue={createTradingViewChartSettingsValue()}
        mobileLayout
        onChange={onChange}
      />,
    );
    const getCard = (style: string) =>
      screen.getByTestId(`trading-view-settings-data-panel-${style}`);

    expect(
      Array.from(
        screen
          .getByTestId('trading-view-settings-data-panel')
          .querySelectorAll(
            '[data-testid^="trading-view-settings-data-panel-"]',
          ),
      )
        .map((card) => card.getAttribute('data-testid'))
        .filter((testID) => !testID?.includes('-preview-')),
    ).toEqual([
      'trading-view-settings-data-panel-top',
      'trading-view-settings-data-panel-window',
      'trading-view-settings-data-panel-none',
    ]);
    expect(getCard('top').textContent).toBe(
      'market_chart_settings_top_overlay__title',
    );
    expect(getCard('window').textContent).toBe(
      'market_chart_settings_floating_window__title',
    );
    expect(getCard('none').textContent).toBe('market.chart_settings__none');
    // Each preview shows where its style puts the summary, or nothing.
    expect(
      getCard('top').querySelector(
        '[data-testid="trading-view-settings-data-panel-preview-top"]',
      ),
    ).not.toBeNull();
    expect(
      getCard('window').querySelector(
        '[data-testid="trading-view-settings-data-panel-preview-window"]',
      ),
    ).not.toBeNull();
    expect(
      getCard('none').querySelector('[data-testid*="-preview-"]'),
    ).toBeNull();

    // The floating window is the default and takes no press.
    expect(getCard('window').getAttribute('data-checked')).toBe('true');
    expect(getCard('window').getAttribute('data-pressable')).toBe('false');
    expect(getCard('top').getAttribute('data-checked')).toBe('false');

    fireEvent.click(getCard('top'));
    expect(onChange.mock.calls.at(-1)?.[0].dataPanel).toBe('top');
    expect(getCard('top').getAttribute('data-checked')).toBe('true');
    expect(getCard('window').getAttribute('data-checked')).toBe('false');

    fireEvent.click(getCard('none'));
    expect(onChange.mock.calls.at(-1)?.[0].dataPanel).toBe('none');
  });

  it('moves the candle summary pick with the keyboard, as a radio group', () => {
    const onChange = jest.fn<void, [ITradingViewChartSettingsValue]>();
    render(
      <TradingViewChartSettings
        defaultValue={createTradingViewChartSettingsValue()}
        mobileLayout
        onChange={onChange}
      />,
    );
    const getCard = (style: string) =>
      screen.getByTestId(`trading-view-settings-data-panel-${style}`);

    // The picked card is the group's one tab stop.
    expect(
      ['top', 'window', 'none'].map((style) => getCard(style).tabIndex),
    ).toEqual([-1, 0, -1]);

    getCard('window').focus();
    fireEvent.keyDown(getCard('window'), { key: 'ArrowRight' });
    expect(onChange.mock.calls.at(-1)?.[0].dataPanel).toBe('none');
    expect(document.activeElement).toBe(getCard('none'));
    expect(getCard('none').tabIndex).toBe(0);

    // The arrows wrap around; Home and End go to the ends.
    fireEvent.keyDown(getCard('none'), { key: 'ArrowRight' });
    expect(onChange.mock.calls.at(-1)?.[0].dataPanel).toBe('top');
    expect(document.activeElement).toBe(getCard('top'));
    fireEvent.keyDown(getCard('top'), { key: 'ArrowLeft' });
    expect(onChange.mock.calls.at(-1)?.[0].dataPanel).toBe('none');
    fireEvent.keyDown(getCard('none'), { key: 'Home' });
    expect(onChange.mock.calls.at(-1)?.[0].dataPanel).toBe('top');
    fireEvent.keyDown(getCard('top'), { key: 'End' });
    expect(onChange.mock.calls.at(-1)?.[0].dataPanel).toBe('none');

    // Space on the picked card changes nothing.
    const callCount = onChange.mock.calls.length;
    fireEvent.keyDown(getCard('none'), { key: ' ' });
    expect(onChange).toHaveBeenCalledTimes(callCount);

    // Keys with a modifier are left to the page, e.g. Ctrl+Home scrolls.
    fireEvent.keyDown(getCard('none'), { key: 'Home', ctrlKey: true });
    fireEvent.keyDown(getCard('none'), { key: 'End', metaKey: true });
    fireEvent.keyDown(getCard('none'), { key: 'ArrowLeft', altKey: true });
    expect(onChange).toHaveBeenCalledTimes(callCount);
  });

  it('takes no candle summary pick while the crosshair is off', () => {
    const onChange = jest.fn<void, [ITradingViewChartSettingsValue]>();
    const value = createTradingViewChartSettingsValue();
    render(
      <TradingViewChartSettings
        defaultValue={{
          ...value,
          options: { ...value.options, crossLine: false },
        }}
        mobileLayout
        onChange={onChange}
      />,
    );

    const topCard = screen.getByTestId('trading-view-settings-data-panel-top');
    expect(topCard.getAttribute('data-pressable')).toBe('false');
    fireEvent.click(topCard);
    // The keyboard skips the group and cannot change it either.
    const windowCard = screen.getByTestId(
      'trading-view-settings-data-panel-window',
    );
    expect(windowCard.tabIndex).toBe(-1);
    fireEvent.keyDown(windowCard, { key: 'ArrowRight' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    {
      platform: 'iPhone',
      env: { isNative: true, isNativeAndroid: false },
      accessible: 'true',
      collapsable: null,
    },
    {
      platform: 'Android',
      env: { isNative: true, isNativeAndroid: true },
      accessible: 'true',
      collapsable: 'false',
    },
    {
      platform: 'web',
      env: { isNative: false, isNativeAndroid: false },
      accessible: null,
      collapsable: null,
    },
  ])(
    'lets a screen reader reach each candle summary card on $platform',
    ({ env, accessible, collapsable }) => {
      jest.replaceProperty(platformEnv, 'isNative', env.isNative);
      jest.replaceProperty(platformEnv, 'isNativeAndroid', env.isNativeAndroid);
      render(
        <TradingViewChartSettings
          defaultValue={createTradingViewChartSettingsValue()}
          mobileLayout
        />,
      );

      // Each card is one element, the picked one too, so its role and state
      // are read with its label.
      expect(
        ['top', 'window', 'none'].map((style) =>
          screen
            .getByTestId(`trading-view-settings-data-panel-${style}`)
            .getAttribute('data-accessible'),
        ),
      ).toEqual([accessible, accessible, accessible]);
      // The group holds its cards, so a touch on Android reaches the card.
      expect(
        screen
          .getByTestId('trading-view-settings-data-panel')
          .getAttribute('data-collapsable'),
      ).toBe(collapsable);
    },
  );

  it('leaves the candle summary out without the crosshair option', () => {
    render(
      <TradingViewChartSettings
        defaultValue={createTradingViewChartSettingsValue()}
        mobileLayout
        hiddenOptionIds={['crossLine']}
      />,
    );

    expect(screen.queryByTestId('trading-view-settings-data-panel')).toBeNull();
    expect(
      screen.queryByText('market_chart_settings_candle_summary__title'),
    ).toBeNull();
  });

  it('shows native chart types in settings and updates the preference', () => {
    const initialValue = createTradingViewChartSettingsValue();
    const onChange = jest.fn<void, [ITradingViewChartSettingsValue]>();

    render(
      <TradingViewChartSettings
        defaultValue={initialValue}
        mobileLayout
        showChartType
        onChange={onChange}
      />,
    );

    const chartTypeSelect = screen.getByTestId(
      'trading-view-settings-select-chart-type',
    );
    expect(chartTypeSelect.textContent).toContain('global.auto');
    expect(chartTypeSelect.getAttribute('data-left-icon')).toBe(
      'MagicStickOutline',
    );
    expect(
      Array.from(chartTypeSelect.querySelectorAll('option')).map((option) => [
        option.value,
        option.getAttribute('data-icon'),
      ]),
    ).toEqual([
      ['auto', 'MagicStickOutline'],
      ['candlestick', 'TradingViewCandlesOutline'],
      ['heikinAshi', 'TradingViewBarsOutline'],
      ['bars', 'TradingViewCandlesHlcOutline'],
      ['line', 'TradingViewLineOutline'],
      ['area', 'ChartTrending2Outline'],
    ]);

    fireEvent.change(
      screen.getByTestId('trading-view-settings-select-chart-type'),
      { target: { value: 'line' } },
    );

    const nextValue = onChange.mock.calls.at(-1)?.[0];
    expect(nextValue?.chartType).toBe('line');
  });

  it.each([true, false])('saves on Reset (page footer: %s)', async (page) => {
    const committedValue: ITradingViewChartSettingsValue = {
      ...createTradingViewChartSettingsValue(),
      chartType: 'line',
    };
    const onConfirm = jest.fn<Promise<void>, [ITradingViewChartSettingsValue]>(
      () => Promise.resolve(),
    );
    const onConfirmSuccess = jest.fn();

    render(
      <TradingViewChartSettings
        value={committedValue}
        usePageFooter={page}
        showChartType
        onConfirm={onConfirm}
        onConfirmSuccess={onConfirmSuccess}
      />,
    );

    expect(
      (
        screen.getByTestId(
          'trading-view-settings-select-chart-type',
        ) as HTMLSelectElement
      ).value,
    ).toBe('line');

    await act(async () => {
      fireEvent.click(screen.getByTestId('trading-view-settings-mock-reset'));
    });

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith(
      createTradingViewChartSettingsValue(),
    );
    expect(onConfirmSuccess).toHaveBeenCalledTimes(page ? 0 : 1);
    expect(
      (
        screen.getByTestId(
          'trading-view-settings-select-chart-type',
        ) as HTMLSelectElement
      ).value,
    ).toBe('auto');
  });

  it('keeps controls enabled and ignores repeat presses while reset persists', async () => {
    let resolveConfirm: () => void = () => {};
    const onConfirm = jest.fn<Promise<void>, [ITradingViewChartSettingsValue]>(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve;
        }),
    );

    render(
      <TradingViewChartSettings
        defaultValue={{
          ...createTradingViewChartSettingsValue(),
          chartType: 'line',
        }}
        usePageFooter
        showChartType
        onConfirm={onConfirm}
      />,
    );

    const resetButton = screen.getByTestId(
      'trading-view-settings-mock-reset',
    ) as HTMLButtonElement;

    await act(async () => {
      fireEvent.click(resetButton);
    });

    // Reset resolves almost instantly, so flipping the dialog into its
    // submitting state for that window reads as a flash.
    expect(resetButton.disabled).toBe(false);
    expect(
      (
        screen.getByTestId(
          'trading-view-settings-select-chart-type',
        ) as HTMLSelectElement
      ).value,
    ).toBe('auto');

    await act(async () => {
      fireEvent.click(resetButton);
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveConfirm();
    });

    await act(async () => {
      fireEvent.click(resetButton);
    });
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it('keeps the dialog open with edits made while reset persists', async () => {
    let resolveConfirm: () => void = () => {};
    const onConfirm = jest.fn<Promise<void>, [ITradingViewChartSettingsValue]>(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve;
        }),
    );
    const onConfirmSuccess = jest.fn();
    const renderSettings = (value: ITradingViewChartSettingsValue) => (
      <TradingViewChartSettings
        value={value}
        showChartType
        onConfirm={onConfirm}
        onConfirmSuccess={onConfirmSuccess}
      />
    );
    const getChartTypeSelect = () =>
      screen.getByTestId(
        'trading-view-settings-select-chart-type',
      ) as HTMLSelectElement;

    const { rerender } = render(
      renderSettings({
        ...createTradingViewChartSettingsValue(),
        chartType: 'line',
      }),
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('trading-view-settings-mock-reset'));
    });
    expect(getChartTypeSelect().value).toBe('auto');

    fireEvent.change(getChartTypeSelect(), { target: { value: 'area' } });
    expect(getChartTypeSelect().value).toBe('area');

    // The persisted reset reaches the controlled value as a fresh object
    // before onConfirm resolves, like a store-backed settings atom.
    rerender(renderSettings(createTradingViewChartSettingsValue()));
    await act(async () => {
      resolveConfirm();
    });

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith(
      createTradingViewChartSettingsValue(),
    );
    expect(getChartTypeSelect().value).toBe('area');
    expect(onConfirmSuccess).not.toHaveBeenCalled();
  });

  it('keeps the reset draft and reports the error when applying it fails', async () => {
    const error = new Error('persist failed');
    const onConfirm = jest.fn<Promise<void>, [ITradingViewChartSettingsValue]>(
      () => Promise.reject(error),
    );
    const onConfirmError = jest.fn();

    render(
      <TradingViewChartSettings
        defaultValue={{
          ...createTradingViewChartSettingsValue(),
          chartType: 'line',
        }}
        usePageFooter
        showChartType
        onConfirm={onConfirm}
        onConfirmError={onConfirmError}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('trading-view-settings-mock-reset'));
    });

    expect(onConfirmError).toHaveBeenCalledWith(error);
    expect(
      (
        screen.getByTestId(
          'trading-view-settings-select-chart-type',
        ) as HTMLSelectElement
      ).value,
    ).toBe('auto');
  });

  it('shows the vibration switch off by default and updates it', () => {
    const onChange = jest.fn<void, [ITradingViewChartSettingsValue]>();

    render(
      <TradingViewChartSettings
        defaultValue={createTradingViewChartSettingsValue()}
        mobileLayout
        onChange={onChange}
      />,
    );

    const vibrationCheckbox = screen.getByTestId(
      'trading-view-settings-checkbox-vibration',
    );
    expect(vibrationCheckbox.textContent).toBe(
      'market_chart_settings_vibration__title',
    );
    expect(vibrationCheckbox.getAttribute('data-value')).toBe('false');

    fireEvent.click(vibrationCheckbox);

    expect(onChange.mock.calls.at(-1)?.[0].options.vibration).toBe(true);
  });

  it('keeps the chart interface group when only vibration is offered', () => {
    render(
      <TradingViewChartSettings
        defaultValue={createTradingViewChartSettingsValue()}
        mobileLayout
        hiddenOptionIds={['clickInteraction', 'navigationButtons']}
      />,
    );

    expect(
      screen.getByTestId('trading-view-settings-checkbox-vibration'),
    ).toBeTruthy();
  });

  describe('sections of the consuming chart', () => {
    const createOwnSection = () => {
      const confirm = jest.fn<Promise<void>, []>(() => Promise.resolve());
      const reset = jest.fn<Promise<void>, []>(() => Promise.resolve());
      // Counts presses in its own state, like a section's draft.
      function OwnSection({
        ref,
        isSelected,
      }: ITradingViewChartSettingsExtraSectionProps) {
        const [count, setCount] = useState(0);
        useImperativeHandle(ref, () => ({ confirm, reset }), []);
        return isSelected ? (
          <button
            data-testid="own-section"
            onClick={() => setCount((current) => current + 1)}
            type="button"
          >
            {count}
          </button>
        ) : null;
      }
      const sections: ITradingViewChartSettingsExtraSection[] = [
        {
          id: 'own',
          icon: 'AlignLeftOutline',
          label: 'Own',
          Component: OwnSection,
        },
      ];
      return { confirm, reset, sections };
    };

    it('lists a section after its own and keeps it mounted while hidden', () => {
      const { sections } = createOwnSection();
      render(
        <TradingViewChartSettings
          defaultValue={createTradingViewChartSettingsValue()}
          extraSections={sections}
        />,
      );

      // The dialog opens on its own first section.
      expect(screen.queryByTestId('own-section')).toBeNull();
      expect(
        screen.getByTestId('trading-view-settings-checkbox-body'),
      ).toBeTruthy();

      const ownTab = screen.getByTestId('trading-view-settings-section-own');
      expect(ownTab.textContent).toBe('Own');
      fireEvent.click(ownTab);
      expect(
        screen.queryByTestId('trading-view-settings-checkbox-body'),
      ).toBeNull();
      fireEvent.click(screen.getByTestId('own-section'));
      expect(screen.getByTestId('own-section').textContent).toBe('1');

      fireEvent.click(
        screen.getByTestId('trading-view-settings-section-candles'),
      );
      expect(screen.queryByTestId('own-section')).toBeNull();
      expect(
        screen.getByTestId('trading-view-settings-checkbox-body'),
      ).toBeTruthy();

      fireEvent.click(ownTab);
      expect(screen.getByTestId('own-section').textContent).toBe('1');
    });

    it("saves a section with the dialog's confirm, even while hidden", async () => {
      const { confirm, reset, sections } = createOwnSection();
      const onConfirm = jest.fn<
        Promise<void>,
        [ITradingViewChartSettingsValue]
      >(() => Promise.resolve());
      const onConfirmSuccess = jest.fn();
      render(
        <TradingViewChartSettings
          defaultValue={createTradingViewChartSettingsValue()}
          extraSections={sections}
          onConfirm={onConfirm}
          onConfirmSuccess={onConfirmSuccess}
        />,
      );

      await act(async () => {
        fireEvent.click(
          screen.getByTestId('trading-view-settings-mock-confirm'),
        );
      });

      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(reset).not.toHaveBeenCalled();
      expect(onConfirmSuccess).toHaveBeenCalledTimes(1);
    });

    it("resets a section with the dialog's reset", async () => {
      const { confirm, reset, sections } = createOwnSection();
      const onConfirmSuccess = jest.fn();
      render(
        <TradingViewChartSettings
          defaultValue={createTradingViewChartSettingsValue()}
          extraSections={sections}
          onConfirmSuccess={onConfirmSuccess}
        />,
      );

      await act(async () => {
        fireEvent.click(screen.getByTestId('trading-view-settings-mock-reset'));
      });

      expect(reset).toHaveBeenCalledTimes(1);
      expect(confirm).not.toHaveBeenCalled();
      expect(onConfirmSuccess).toHaveBeenCalledTimes(1);
    });

    it('drops the tab, content and save of a section the chart stops offering', async () => {
      const { confirm, sections } = createOwnSection();
      const defaultValue = createTradingViewChartSettingsValue();
      const onConfirm = jest.fn<
        Promise<void>,
        [ITradingViewChartSettingsValue]
      >(() => Promise.resolve());
      const { rerender } = render(
        <TradingViewChartSettings
          defaultValue={defaultValue}
          extraSections={sections}
          onConfirm={onConfirm}
        />,
      );
      fireEvent.click(screen.getByTestId('trading-view-settings-section-own'));
      expect(screen.getByTestId('own-section')).toBeTruthy();

      rerender(
        <TradingViewChartSettings
          defaultValue={defaultValue}
          onConfirm={onConfirm}
        />,
      );
      expect(
        screen.queryByTestId('trading-view-settings-section-own'),
      ).toBeNull();
      expect(screen.queryByTestId('own-section')).toBeNull();
      expect(
        screen.getByTestId('trading-view-settings-checkbox-body'),
      ).toBeTruthy();

      await act(async () => {
        fireEvent.click(
          screen.getByTestId('trading-view-settings-mock-confirm'),
        );
      });
      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(confirm).not.toHaveBeenCalled();

      // Offered again, it comes back where it was.
      rerender(
        <TradingViewChartSettings
          defaultValue={defaultValue}
          extraSections={sections}
          onConfirm={onConfirm}
        />,
      );
      expect(screen.getByTestId('own-section')).toBeTruthy();
    });

    it('stays open and reports a section that fails to save', async () => {
      const { confirm, sections } = createOwnSection();
      const error = new Error('section failed');
      confirm.mockRejectedValueOnce(error);
      const onConfirmError = jest.fn();
      const onConfirmSuccess = jest.fn();
      render(
        <TradingViewChartSettings
          defaultValue={createTradingViewChartSettingsValue()}
          extraSections={sections}
          onConfirmError={onConfirmError}
          onConfirmSuccess={onConfirmSuccess}
        />,
      );

      await act(async () => {
        fireEvent.click(
          screen.getByTestId('trading-view-settings-mock-confirm'),
        );
      });

      expect(onConfirmError).toHaveBeenCalledWith(error);
      expect(onConfirmSuccess).not.toHaveBeenCalled();
    });

    it('leaves the sections out of the mobile layout', () => {
      const { sections } = createOwnSection();
      render(
        <TradingViewChartSettings
          defaultValue={createTradingViewChartSettingsValue()}
          extraSections={sections}
          mobileLayout
        />,
      );

      expect(
        screen.queryByTestId('trading-view-settings-section-own'),
      ).toBeNull();
      expect(screen.queryByTestId('own-section')).toBeNull();
    });
  });
});
