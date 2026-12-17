import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  TRADING_VIEW_MAX_INDICATOR_INSTANCES,
  addTradingViewIndicatorInstance,
  canAddTradingViewIndicatorInstance,
  getTradingViewIndicatorInstanceLabel,
  getTradingViewIndicatorInstanceTitle,
  removeTradingViewIndicatorInstance,
} from './TradingViewIndicatorInstances';
import {
  createTradingViewIndicatorSettingsValue,
  resetTradingViewSettingsMockIndicator,
  updateTradingViewSettingsMockIndicatorParameter,
} from './TradingViewSettingsMockState';

import type { ITradingViewIndicatorSettingsValue } from './TradingViewSettingsMockState';

function createValue() {
  const state = createTradingViewIndicatorSettingsValue();
  const indicator = state.indicators.find(
    ({ parameters, scope }) => scope === 'sub' && parameters?.length,
  );
  if (!indicator) {
    throw new OneKeyLocalError('Expected a sub-indicator with a parameter');
  }
  return { indicator, state };
}

function addInstance(
  state: ITradingViewIndicatorSettingsValue,
  indicatorId: string,
) {
  const result = addTradingViewIndicatorInstance({
    defaultState: createTradingViewIndicatorSettingsValue(),
    indicatorId,
    state,
  });
  if (!result) {
    throw new OneKeyLocalError('Expected an added instance');
  }
  return result;
}

const idsOf = (state: ITradingViewIndicatorSettingsValue, typeId: string) =>
  state.indicators
    .filter(({ id, instanceOf }) => (instanceOf ?? id) === typeId)
    .map(({ id }) => id);

describe('TradingViewIndicatorInstances', () => {
  it('adds an active instance with default settings after its indicator', () => {
    const { indicator, state } = createValue();
    const [parameter] = indicator.parameters ?? [];
    const edited = updateTradingViewSettingsMockIndicatorParameter(
      state,
      indicator.id,
      parameter.id,
      parameter.value + 1,
    );

    const result = addInstance(edited, indicator.id);
    const index = result.state.indicators.findIndex(
      ({ id }) => id === indicator.id,
    );
    const instance = result.state.indicators[index + 1];

    expect(result.instanceId).toBe(`${indicator.id}#2`);
    expect(instance).toMatchObject({
      active: true,
      id: `${indicator.id}#2`,
      instanceOf: indicator.id,
      label: indicator.label,
      title: indicator.title,
    });
    // The indicator's defaults, not the settings its first entry was given.
    expect(instance.parameters?.[0].value).toBe(parameter.value);
    expect(result.state.indicators[index].parameters?.[0].value).toBe(
      parameter.value + 1,
    );
    expect(result.state.indicators).toHaveLength(state.indicators.length + 1);
  });

  it('adds from any entry of the indicator and keeps ids unique', () => {
    const { indicator, state } = createValue();
    const second = addInstance(state, indicator.id);
    const third = addInstance(second.state, second.instanceId);

    expect(idsOf(third.state, indicator.id)).toEqual([
      indicator.id,
      `${indicator.id}#2`,
      `${indicator.id}#3`,
    ]);

    // A freed id is taken again, while the ones in use stay untouched.
    const withoutSecond = removeTradingViewIndicatorInstance(
      third.state,
      second.instanceId,
    );
    expect(
      idsOf(addInstance(withoutSecond, indicator.id).state, indicator.id),
    ).toEqual([indicator.id, `${indicator.id}#3`, `${indicator.id}#2`]);
  });

  it('stops at the instance limit', () => {
    const { indicator } = createValue();
    let { state } = createValue();
    for (
      let count = 1;
      count < TRADING_VIEW_MAX_INDICATOR_INSTANCES;
      count += 1
    ) {
      expect(
        canAddTradingViewIndicatorInstance(state.indicators, indicator),
      ).toBe(true);
      state = addInstance(state, indicator.id).state;
    }

    expect(idsOf(state, indicator.id)).toHaveLength(
      TRADING_VIEW_MAX_INDICATOR_INSTANCES,
    );
    expect(
      canAddTradingViewIndicatorInstance(state.indicators, indicator),
    ).toBe(false);
    expect(
      addTradingViewIndicatorInstance({
        defaultState: createTradingViewIndicatorSettingsValue(),
        indicatorId: indicator.id,
        state,
      }),
    ).toBeNull();
  });

  it('removes an added instance but never the indicator itself', () => {
    const { indicator, state } = createValue();
    const added = addInstance(state, indicator.id);

    expect(removeTradingViewIndicatorInstance(added.state, indicator.id)).toBe(
      added.state,
    );
    expect(
      removeTradingViewIndicatorInstance(added.state, added.instanceId)
        .indicators,
    ).toEqual(state.indicators);
  });

  it('numbers instances by their place and leaves no gap in the numbers', () => {
    const { indicator, state } = createValue();
    const second = addInstance(state, indicator.id);
    const third = addInstance(second.state, indicator.id);
    const labelsOf = (value: ITradingViewIndicatorSettingsValue) =>
      value.indicators
        .filter(({ id, instanceOf }) => (instanceOf ?? id) === indicator.id)
        .map((item) =>
          getTradingViewIndicatorInstanceLabel(value.indicators, item),
        );

    expect(labelsOf(state)).toEqual([indicator.label]);
    expect(labelsOf(third.state)).toEqual([
      indicator.label,
      `${indicator.label} 2`,
      `${indicator.label} 3`,
    ]);
    expect(
      labelsOf(
        removeTradingViewIndicatorInstance(third.state, second.instanceId),
      ),
    ).toEqual([indicator.label, `${indicator.label} 2`]);
  });

  it('numbers the title only where it leads with the label', () => {
    const { indicator, state } = createValue();
    const added = addInstance(state, indicator.id);
    const instance = added.state.indicators.find(
      ({ id }) => id === added.instanceId,
    );
    if (!instance) {
      throw new OneKeyLocalError('Expected the added instance');
    }
    const titled = {
      ...instance,
      label: 'MACD',
      title: 'MACD (Moving Average)',
    };
    const indicators = [{ ...indicator, label: 'MACD' }, titled];

    expect(getTradingViewIndicatorInstanceTitle(indicators, titled)).toBe(
      'MACD 2 (Moving Average)',
    );
    expect(
      getTradingViewIndicatorInstanceTitle(indicators, {
        ...titled,
        title: 'Moving Average',
      }),
    ).toBe('Moving Average');
    expect(
      getTradingViewIndicatorInstanceTitle(indicators, indicators[0]),
    ).toBe(indicators[0].title);
  });

  it('resets an added instance to its indicator defaults and keeps it apart', () => {
    const { indicator, state } = createValue();
    const [parameter] = indicator.parameters ?? [];
    const added = addInstance(state, indicator.id);
    const edited = updateTradingViewSettingsMockIndicatorParameter(
      added.state,
      added.instanceId,
      parameter.id,
      parameter.value + 3,
    );

    const reset = resetTradingViewSettingsMockIndicator(
      edited,
      createTradingViewIndicatorSettingsValue(),
      added.instanceId,
      { keepActive: true },
    );

    expect(
      reset.indicators.find(({ id }) => id === added.instanceId),
    ).toMatchObject({
      active: true,
      id: added.instanceId,
      instanceOf: indicator.id,
      parameters: indicator.parameters,
    });
  });
});
