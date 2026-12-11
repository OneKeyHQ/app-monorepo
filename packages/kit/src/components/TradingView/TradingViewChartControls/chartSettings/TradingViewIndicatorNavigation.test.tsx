/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  TRADING_VIEW_MAX_INDICATOR_INSTANCES,
  addTradingViewIndicatorInstance,
} from './TradingViewIndicatorInstances';
import {
  TradingViewIndicatorScopeTabs,
  TradingViewIndicatorSidebar,
} from './TradingViewIndicatorNavigation';
import { createTradingViewIndicatorSettingsValue } from './TradingViewSettingsMockState';

type IMockProps = {
  children?: ReactNode;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  onPress?: () => void;
  testID?: string;
  variant?: string;
};

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/components', () => {
  // Layout mocks are divs so a pressable row can contain a pressable checkbox
  // without nesting <button> elements.
  const View = ({
    children,
    onMouseEnter,
    onMouseLeave,
    onPress,
    testID,
  }: IMockProps) =>
    onPress ? (
      <div
        data-testid={testID}
        role="button"
        tabIndex={0}
        onClick={onPress}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') onPress();
        }}
      >
        {children}
      </div>
    ) : (
      <div
        data-testid={testID}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
      >
        {children}
      </div>
    );

  return {
    DesktopTabItem: View,
    Checkbox: ({
      onChange,
      testID,
      value,
    }: {
      onChange?: (value: boolean) => void;
      testID?: string;
      value?: boolean;
    }) => (
      <div
        data-testid={testID}
        data-value={String(value)}
        role="checkbox"
        aria-checked={Boolean(value)}
        tabIndex={0}
        onClick={(event) => {
          event.stopPropagation();
          onChange?.(!value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') onChange?.(!value);
        }}
      >
        checkbox
      </div>
    ),
    Icon: () => null,
    IconButton: ({
      onPress,
      testID,
      title,
    }: {
      onPress?: (event: { stopPropagation: () => void }) => void;
      testID?: string;
      title?: string;
    }) => (
      <button
        aria-label={title}
        data-testid={testID}
        type="button"
        onClick={(event) => onPress?.(event)}
      />
    ),
    ScrollView: View,
    SizableText: View,
    TabBarItem: ({
      isFocused,
      label,
      name,
      onPress,
      testID,
    }: {
      isFocused?: boolean;
      label?: string;
      name: string;
      onPress: (name: string) => void;
      testID?: string;
    }) => (
      <button
        data-testid={testID}
        data-focused={String(Boolean(isFocused))}
        onClick={() => onPress(name)}
        type="button"
      >
        {label}
      </button>
    ),
    XStack: View,
    YStack: View,
  };
});

describe('TradingViewIndicatorScopeTabs', () => {
  it('renders the scopes as tabs and reports a change', () => {
    const value = createTradingViewIndicatorSettingsValue();
    const handleChange = jest.fn();

    render(
      <TradingViewIndicatorScopeTabs
        value="main"
        indicators={value.indicators}
        maxActiveSubIndicatorCount={null}
        onChange={handleChange}
      />,
    );

    expect(
      screen.getByTestId('trading-view-indicator-scope-main').dataset.focused,
    ).toBe('true');
    expect(
      screen.getByTestId('trading-view-indicator-scope-sub').dataset.focused,
    ).toBe('false');

    fireEvent.click(screen.getByTestId('trading-view-indicator-scope-sub'));

    expect(handleChange).toHaveBeenCalledWith('sub');
  });
});

describe('TradingViewIndicatorSidebar', () => {
  it('selects a row on press and toggles it through its checkbox', () => {
    const value = createTradingViewIndicatorSettingsValue();
    const indicators = value.indicators.filter(
      (indicator) => indicator.scope === 'main',
    );
    const [first, second] = indicators;
    const handleSelect = jest.fn();
    const handleToggle = jest.fn();

    render(
      <TradingViewIndicatorSidebar
        indicators={indicators}
        selectedIndicatorId={first.id}
        onSelect={handleSelect}
        onToggle={handleToggle}
      />,
    );

    fireEvent.click(
      screen.getByTestId(`trading-view-indicator-sidebar-${second.id}`),
    );
    expect(handleSelect).toHaveBeenCalledWith(second.id);

    fireEvent.click(
      screen.getByTestId(`trading-view-indicator-sidebar-toggle-${first.id}`),
    );
    expect(handleToggle).toHaveBeenCalledWith(first.id, !first.active);
  });

  function createSubIndicators() {
    const value = createTradingViewIndicatorSettingsValue();
    const indicators = value.indicators.filter(
      (indicator) => indicator.scope === 'sub',
    );
    return { indicators, value };
  }

  it('offers no instances unless the owner adds them', () => {
    const { indicators } = createSubIndicators();

    render(
      <TradingViewIndicatorSidebar
        indicators={indicators}
        selectedIndicatorId={indicators[0].id}
        onSelect={jest.fn()}
        onToggle={jest.fn()}
      />,
    );

    expect(
      screen.queryByTestId(
        `trading-view-indicator-sidebar-add-${indicators[0].id}`,
      ),
    ).toBeNull();
  });

  it('adds another instance from the selected or hovered sub-indicator row', () => {
    const { indicators } = createSubIndicators();
    const [first, second] = indicators;
    const handleSelect = jest.fn();
    const handleAddInstance = jest.fn();

    render(
      <TradingViewIndicatorSidebar
        indicators={indicators}
        selectedIndicatorId={first.id}
        onSelect={handleSelect}
        onToggle={jest.fn()}
        onAddInstance={handleAddInstance}
        onRemoveInstance={jest.fn()}
      />,
    );

    const secondAddId = `trading-view-indicator-sidebar-add-${second.id}`;
    expect(screen.queryByTestId(secondAddId)).toBeNull();
    fireEvent.mouseEnter(
      screen.getByTestId(`trading-view-indicator-sidebar-${second.id}`),
    );
    expect(screen.getByTestId(secondAddId)).toBeTruthy();
    fireEvent.mouseLeave(
      screen.getByTestId(`trading-view-indicator-sidebar-${second.id}`),
    );
    expect(screen.queryByTestId(secondAddId)).toBeNull();

    fireEvent.click(
      screen.getByTestId(`trading-view-indicator-sidebar-add-${first.id}`),
    );
    expect(handleAddInstance).toHaveBeenCalledWith(first.id);
    // The press is the button's own: it does not also select the row.
    expect(handleSelect).not.toHaveBeenCalled();
    expect(
      screen.queryByTestId(`trading-view-indicator-sidebar-remove-${first.id}`),
    ).toBeNull();
  });

  it('numbers an added instance and lets it be removed', () => {
    const { indicators: defaults, value } = createSubIndicators();
    const added = addTradingViewIndicatorInstance({
      defaultState: value,
      indicatorId: defaults[0].id,
      state: value,
    });
    if (!added) {
      throw new OneKeyLocalError('Expected an added instance');
    }
    const indicators = added.state.indicators.filter(
      (indicator) => indicator.scope === 'sub',
    );
    const handleSelect = jest.fn();
    const handleRemoveInstance = jest.fn();

    render(
      <TradingViewIndicatorSidebar
        indicators={indicators}
        selectedIndicatorId={added.instanceId}
        onSelect={handleSelect}
        onToggle={jest.fn()}
        onAddInstance={jest.fn()}
        onRemoveInstance={handleRemoveInstance}
      />,
    );

    const row = screen.getByTestId(
      `trading-view-indicator-sidebar-${added.instanceId}`,
    );
    expect(row.textContent).toContain(`${defaults[0].label} 2`);
    expect(
      screen.queryByTestId(
        `trading-view-indicator-sidebar-add-${added.instanceId}`,
      ),
    ).toBeNull();

    fireEvent.click(
      screen.getByTestId(
        `trading-view-indicator-sidebar-remove-${added.instanceId}`,
      ),
    );
    expect(handleRemoveInstance).toHaveBeenCalledWith(added.instanceId);
    expect(handleSelect).not.toHaveBeenCalled();
  });

  it('offers no further instance at the limit', () => {
    const { indicators: defaults, value } = createSubIndicators();
    let state = value;
    for (
      let count = 1;
      count < TRADING_VIEW_MAX_INDICATOR_INSTANCES;
      count += 1
    ) {
      state =
        addTradingViewIndicatorInstance({
          defaultState: value,
          indicatorId: defaults[0].id,
          state,
        })?.state ?? state;
    }

    render(
      <TradingViewIndicatorSidebar
        indicators={state.indicators.filter(
          (indicator) => indicator.scope === 'sub',
        )}
        selectedIndicatorId={defaults[0].id}
        onSelect={jest.fn()}
        onToggle={jest.fn()}
        onAddInstance={jest.fn()}
        onRemoveInstance={jest.fn()}
      />,
    );

    expect(
      screen.queryByTestId(
        `trading-view-indicator-sidebar-add-${defaults[0].id}`,
      ),
    ).toBeNull();
  });

  it('keeps main indicators to a single entry', () => {
    const value = createTradingViewIndicatorSettingsValue();
    const indicators = value.indicators.filter(
      (indicator) => indicator.scope === 'main',
    );

    render(
      <TradingViewIndicatorSidebar
        indicators={indicators}
        selectedIndicatorId={indicators[0].id}
        onSelect={jest.fn()}
        onToggle={jest.fn()}
        onAddInstance={jest.fn()}
        onRemoveInstance={jest.fn()}
      />,
    );

    expect(
      screen.queryByTestId(
        `trading-view-indicator-sidebar-add-${indicators[0].id}`,
      ),
    ).toBeNull();
  });
});
