/** @jest-environment jsdom */

import { act, render } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { createPromiseTarget } from '@onekeyhq/shared/src/utils/promiseUtils';

import { addTradingViewIndicatorInstance } from './TradingViewIndicatorInstances';
import { TradingViewIndicatorSettings } from './TradingViewIndicatorSettings';
import { createTradingViewIndicatorSettingsValue } from './TradingViewSettingsMockState';

import type { ITradingViewIndicatorSettingsValue } from './TradingViewSettingsMockState';

type IMockIndicatorSettingsDialogProps = {
  displayMode: 'focused' | 'full';
  maxActiveSubIndicatorCount: number | null;
  onAddIndicatorInstance?: (indicatorId: string) => void;
  onClose: () => void;
  onRemoveIndicatorInstance?: (indicatorId: string) => void;
  onConfirm?: () => boolean | Promise<boolean>;
  onReset: () => void;
  onResetIndicator: () => void;
  onToggleIndicator: (indicatorId: string, active: boolean) => void;
  selectedIndicatorId: string;
  selectedIndicatorScope: 'main' | 'sub';
  value: ITradingViewIndicatorSettingsValue;
};

const mockIndicatorSettingsDialog = jest.fn<null, [unknown]>(() => null);

function getIndicatorDialogProps() {
  return mockIndicatorSettingsDialog.mock.calls.at(
    -1,
  )?.[0] as IMockIndicatorSettingsDialogProps;
}

jest.mock('@onekeyhq/components', () => ({
  Button: () => null,
  Dialog: { show: jest.fn() },
}));

jest.mock('./TradingViewIndicatorContent', () => ({
  TradingViewIndicatorSettingsDialog: (props: unknown) =>
    mockIndicatorSettingsDialog(props),
}));

function createSettingsWithFiveActiveSubIndicators() {
  const value = createTradingViewIndicatorSettingsValue();
  let activeSubIndicatorCount = 0;
  value.indicators.forEach((indicator) => {
    if (indicator.scope === 'sub') {
      indicator.active = activeSubIndicatorCount < 5;
      if (indicator.active) {
        activeSubIndicatorCount += 1;
      }
    }
  });
  expect(activeSubIndicatorCount).toBe(5);
  return value;
}

function getActiveSubIndicatorCount(value: ITradingViewIndicatorSettingsValue) {
  return value.indicators.filter(
    (indicator) => indicator.scope === 'sub' && indicator.active,
  ).length;
}

describe('TradingViewIndicatorSettings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('keeps the shared editor default of four active sub-indicators', () => {
    render(
      <TradingViewIndicatorSettings
        value={createSettingsWithFiveActiveSubIndicators()}
      />,
    );

    const props = mockIndicatorSettingsDialog.mock.calls.at(-1)?.[0] as
      | IMockIndicatorSettingsDialogProps
      | undefined;
    expect(props?.maxActiveSubIndicatorCount).toBe(4);
    expect(props && getActiveSubIndicatorCount(props.value)).toBe(4);
  });

  it('preserves all active sub-indicators when the owner is uncapped', async () => {
    const onConfirm = jest.fn();
    render(
      <TradingViewIndicatorSettings
        value={createSettingsWithFiveActiveSubIndicators()}
        maxActiveSubIndicatorCount={null}
        onConfirm={onConfirm}
      />,
    );

    const props = mockIndicatorSettingsDialog.mock.calls.at(-1)?.[0] as
      | IMockIndicatorSettingsDialogProps
      | undefined;
    expect(props?.maxActiveSubIndicatorCount).toBeNull();
    expect(props && getActiveSubIndicatorCount(props.value)).toBe(5);
    await act(async () => {
      await props?.onConfirm?.();
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(getActiveSubIndicatorCount(onConfirm.mock.calls[0][0])).toBe(5);
  });

  it('keeps the dialog open when saving fails and allows retrying', async () => {
    const error = new Error('Save failed');
    const onConfirm = jest
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValue(undefined);
    const onConfirmSuccess = jest.fn();
    const onConfirmError = jest.fn();
    render(
      <TradingViewIndicatorSettings
        onConfirm={onConfirm}
        onConfirmSuccess={onConfirmSuccess}
        onConfirmError={onConfirmError}
      />,
    );

    const getProps = () =>
      mockIndicatorSettingsDialog.mock.calls.at(
        -1,
      )?.[0] as IMockIndicatorSettingsDialogProps;
    await act(async () => {
      expect(await getProps().onConfirm?.()).toBe(false);
    });
    expect(onConfirmSuccess).not.toHaveBeenCalled();
    expect(onConfirmError).toHaveBeenCalledWith(error);

    await act(async () => {
      expect(await getProps().onConfirm?.()).toBe(true);
    });
    expect(onConfirmSuccess).toHaveBeenCalledTimes(1);
  });

  it('opens on the requested indicator', () => {
    const value = createTradingViewIndicatorSettingsValue();
    const target = value.indicators.find(
      (indicator) => indicator.scope === 'sub',
    );
    expect(target).toBeDefined();
    if (!target) {
      return;
    }

    render(
      <TradingViewIndicatorSettings
        displayMode="focused"
        initialIndicatorId={target.id}
        value={value}
      />,
    );

    const props = mockIndicatorSettingsDialog.mock.calls.at(-1)?.[0] as
      | IMockIndicatorSettingsDialogProps
      | undefined;
    expect(props).toEqual(
      expect.objectContaining({
        displayMode: 'focused',
        selectedIndicatorId: target.id,
        selectedIndicatorScope: 'sub',
      }),
    );
  });

  it('persists full reset defaults and closes after a successful retry', async () => {
    const defaults = createTradingViewIndicatorSettingsValue();
    const error = new Error('Reset save failed');
    const onConfirm = jest
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValue(undefined);
    const onConfirmSuccess = jest.fn();
    const onConfirmError = jest.fn();
    render(
      <TradingViewIndicatorSettings
        defaultValue={createSettingsWithFiveActiveSubIndicators()}
        onConfirm={onConfirm}
        onConfirmSuccess={onConfirmSuccess}
        onConfirmError={onConfirmError}
      />,
    );

    await act(async () => {
      getIndicatorDialogProps().onReset();
    });
    expect(onConfirm).toHaveBeenNthCalledWith(1, defaults);
    expect(onConfirmError).toHaveBeenCalledWith(error);
    expect(onConfirmSuccess).not.toHaveBeenCalled();

    await act(async () => {
      getIndicatorDialogProps().onReset();
    });
    expect(onConfirm).toHaveBeenNthCalledWith(2, defaults);
    expect(onConfirmSuccess).toHaveBeenCalledTimes(1);
  });

  it('keeps the full dialog open with edits made while reset persists', async () => {
    const defaults = createTradingViewIndicatorSettingsValue();
    const pending = createPromiseTarget<void>();
    const onConfirm = jest
      .fn()
      .mockReturnValueOnce(pending.ready)
      .mockResolvedValue(undefined);
    const onConfirmSuccess = jest.fn();
    render(
      <TradingViewIndicatorSettings
        onConfirm={onConfirm}
        onConfirmSuccess={onConfirmSuccess}
      />,
    );

    act(() => {
      getIndicatorDialogProps().onReset();
    });
    expect(onConfirm).toHaveBeenNthCalledWith(1, defaults);
    expect(onConfirmSuccess).not.toHaveBeenCalled();
    act(() => {
      getIndicatorDialogProps().onToggleIndicator('main-ma', false);
    });

    await act(async () => {
      pending.resolveTarget(undefined);
      await pending.ready;
    });
    expect(onConfirmSuccess).not.toHaveBeenCalled();
    const editedValue = getIndicatorDialogProps().value;
    expect(
      editedValue.indicators.find(({ id }) => id === 'main-ma')?.active,
    ).toBe(false);

    await act(async () => {
      await getIndicatorDialogProps().onConfirm?.();
    });
    expect(onConfirm).toHaveBeenNthCalledWith(2, editedValue);
    expect(onConfirmSuccess).toHaveBeenCalledTimes(1);
  });

  it('resets only the selected indicator, checkbox included, in the full dialog until confirmed', async () => {
    const value = createTradingViewIndicatorSettingsValue();
    const target = value.indicators.find(
      (indicator) => indicator.scope === 'main' && !indicator.active,
    );
    const preservedIndicator = value.indicators.find(
      (indicator) => indicator.id === 'main-ma',
    );
    expect(target).toBeDefined();
    expect(preservedIndicator).toBeDefined();
    if (!target || !preservedIndicator) {
      return;
    }
    target.active = true;
    target.lines[0].color = '#123456';
    preservedIndicator.active = false;
    preservedIndicator.lines[0].color = '#654321';
    const expectedDefaultTarget =
      createTradingViewIndicatorSettingsValue().indicators.find(
        (indicator) => indicator.id === target.id,
      );
    const onConfirm = jest.fn();
    const onConfirmSuccess = jest.fn();
    render(
      <TradingViewIndicatorSettings
        initialIndicatorId={target.id}
        value={value}
        onConfirm={onConfirm}
        onConfirmSuccess={onConfirmSuccess}
      />,
    );
    expect(getIndicatorDialogProps().selectedIndicatorId).toBe(target.id);

    act(() => {
      getIndicatorDialogProps().onResetIndicator();
    });

    // A draft edit: nothing is saved and the dialog stays open.
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onConfirmSuccess).not.toHaveBeenCalled();
    const draftValue = getIndicatorDialogProps().value;
    // Off by default, so the reset also unchecks it.
    expect(expectedDefaultTarget?.active).toBe(false);
    expect(draftValue.indicators.find(({ id }) => id === target.id)).toEqual(
      expectedDefaultTarget,
    );
    expect(
      draftValue.indicators.find(({ id }) => id === preservedIndicator.id),
    ).toEqual(preservedIndicator);

    await act(async () => {
      await getIndicatorDialogProps().onConfirm?.();
    });
    expect(onConfirm).toHaveBeenCalledWith(draftValue);
    expect(onConfirmSuccess).toHaveBeenCalledTimes(1);
  });

  it('checks a default-on indicator again when it is reset on its own', () => {
    const value = createTradingViewIndicatorSettingsValue();
    const target = value.indicators.find(({ id }) => id === 'main-ma');
    expect(target?.active).toBe(true);
    if (!target) {
      return;
    }
    target.active = false;
    target.lines[0].color = '#123456';
    render(
      <TradingViewIndicatorSettings
        initialIndicatorId={target.id}
        value={value}
      />,
    );

    act(() => {
      getIndicatorDialogProps().onResetIndicator();
    });

    expect(
      getIndicatorDialogProps().value.indicators.find(
        ({ id }) => id === target.id,
      ),
    ).toEqual(
      createTradingViewIndicatorSettingsValue().indicators.find(
        ({ id }) => id === target.id,
      ),
    );
  });

  it('keeps the sub-indicator cap when a single reset checks one again', () => {
    const value = createTradingViewIndicatorSettingsValue();
    const subIndicators = value.indicators.filter(
      (indicator) => indicator.scope === 'sub',
    );
    const target = subIndicators.find(({ id }) => id === 'sub-volume');
    expect(target?.active).toBe(true);
    if (!target) {
      return;
    }
    subIndicators.forEach((indicator) => {
      indicator.active = false;
    });
    const others = subIndicators
      .filter((indicator) => indicator.id !== target.id)
      .slice(0, 4);
    others.forEach((indicator) => {
      indicator.active = true;
    });
    render(
      <TradingViewIndicatorSettings
        initialIndicatorId={target.id}
        value={value}
      />,
    );
    expect(getIndicatorDialogProps().maxActiveSubIndicatorCount).toBe(4);

    act(() => {
      getIndicatorDialogProps().onResetIndicator();
    });

    const activeSubIndicatorIds = getIndicatorDialogProps()
      .value.indicators.filter(
        (indicator) => indicator.scope === 'sub' && indicator.active,
      )
      .map(({ id }) => id);
    // The oldest checked one gives way, as when the box is checked by hand.
    expect(activeSubIndicatorIds).toHaveLength(4);
    expect(activeSubIndicatorIds).toContain(target.id);
    expect(activeSubIndicatorIds).not.toContain(others[0].id);
  });

  it('discards a single-indicator reset when the full dialog is closed', () => {
    const value = createTradingViewIndicatorSettingsValue();
    const target = value.indicators.find(({ id }) => id === 'main-ma');
    expect(target).toBeDefined();
    if (!target) {
      return;
    }
    target.lines[0].color = '#123456';
    const onChange = jest.fn();
    const onConfirm = jest.fn();
    render(
      <TradingViewIndicatorSettings
        initialIndicatorId={target.id}
        value={value}
        onChange={onChange}
        onConfirm={onConfirm}
      />,
    );

    act(() => {
      getIndicatorDialogProps().onResetIndicator();
    });
    expect(
      getIndicatorDialogProps().value.indicators.find(
        ({ id }) => id === target.id,
      )?.lines[0].color,
    ).not.toBe('#123456');

    act(() => {
      getIndicatorDialogProps().onClose();
    });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenLastCalledWith(value);
  });

  it('resets only the focused indicator and keeps it active', () => {
    const value = createTradingViewIndicatorSettingsValue();
    const target = value.indicators.find(
      (indicator) => indicator.scope === 'sub',
    );
    const preservedIndicator = value.indicators.find(
      (indicator) => indicator.id !== target?.id,
    );
    expect(target).toBeDefined();
    expect(preservedIndicator).toBeDefined();
    if (!target || !preservedIndicator) {
      return;
    }
    target.active = true;
    target.lines[0].color = '#123456';
    preservedIndicator.lines[0].color = '#654321';
    const expectedDefaultTarget =
      createTradingViewIndicatorSettingsValue().indicators.find(
        (indicator) => indicator.id === target.id,
      );
    expect(expectedDefaultTarget).toBeDefined();

    render(
      <TradingViewIndicatorSettings
        createDefaultValue={createTradingViewIndicatorSettingsValue}
        displayMode="focused"
        initialIndicatorId={target.id}
        value={value}
      />,
    );

    act(() => {
      const props = mockIndicatorSettingsDialog.mock.calls.at(-1)?.[0] as
        | IMockIndicatorSettingsDialogProps
        | undefined;
      props?.onReset();
    });

    const nextProps = mockIndicatorSettingsDialog.mock.calls.at(-1)?.[0] as
      | IMockIndicatorSettingsDialogProps
      | undefined;
    const resetTarget = nextProps?.value.indicators.find(
      (indicator) => indicator.id === target.id,
    );
    const preservedTarget = nextProps?.value.indicators.find(
      (indicator) => indicator.id === preservedIndicator.id,
    );
    expect(resetTarget).toEqual({
      ...expectedDefaultTarget,
      active: true,
    });
    expect(preservedTarget).toEqual(preservedIndicator);
  });

  function getFirstSubIndicatorId() {
    const target = createTradingViewIndicatorSettingsValue().indicators.find(
      (indicator) => indicator.scope === 'sub',
    );
    if (!target) {
      throw new OneKeyLocalError('Expected a sub-indicator');
    }
    return target.id;
  }

  function createValueWithFirstSubIndicator(active: boolean) {
    const value = createTradingViewIndicatorSettingsValue();
    const targetId = getFirstSubIndicatorId();
    value.indicators.forEach((indicator) => {
      if (indicator.scope === 'sub') {
        indicator.active = active && indicator.id === targetId;
      }
    });
    return { targetId, value };
  }

  const getInstanceIds = (targetId: string) =>
    getIndicatorDialogProps()
      .value.indicators.filter(
        ({ id, instanceOf }) => (instanceOf ?? id) === targetId,
      )
      .map(({ id }) => id);

  it('adds instances only for an owner that enables them', () => {
    const { value } = createValueWithFirstSubIndicator(true);
    const { rerender } = render(<TradingViewIndicatorSettings value={value} />);
    expect(getIndicatorDialogProps().onAddIndicatorInstance).toBeUndefined();
    expect(getIndicatorDialogProps().onRemoveIndicatorInstance).toBeUndefined();

    rerender(
      <TradingViewIndicatorSettings enableIndicatorInstances value={value} />,
    );
    expect(getIndicatorDialogProps().onAddIndicatorInstance).toBeDefined();
    expect(getIndicatorDialogProps().onRemoveIndicatorInstance).toBeDefined();
  });

  it('turns an indicator on before adding another instance of it', async () => {
    const { targetId, value } = createValueWithFirstSubIndicator(false);
    const onConfirm = jest.fn();
    render(
      <TradingViewIndicatorSettings
        enableIndicatorInstances
        maxActiveSubIndicatorCount={null}
        onConfirm={onConfirm}
        value={value}
      />,
    );

    // The indicator's own pane comes first.
    act(() => getIndicatorDialogProps().onAddIndicatorInstance?.(targetId));
    expect(getInstanceIds(targetId)).toEqual([targetId]);
    expect(
      getIndicatorDialogProps().value.indicators.find(
        ({ id }) => id === targetId,
      )?.active,
    ).toBe(true);
    expect(getIndicatorDialogProps().selectedIndicatorId).toBe(targetId);

    // Then every press adds one more.
    act(() => getIndicatorDialogProps().onAddIndicatorInstance?.(targetId));
    expect(getInstanceIds(targetId)).toEqual([targetId, `${targetId}#2`]);
    expect(getIndicatorDialogProps().selectedIndicatorId).toBe(`${targetId}#2`);
    expect(getIndicatorDialogProps().selectedIndicatorScope).toBe('sub');
    expect(getActiveSubIndicatorCount(getIndicatorDialogProps().value)).toBe(2);

    await act(async () => {
      await getIndicatorDialogProps().onConfirm?.();
    });
    const confirmed = onConfirm.mock
      .calls[0][0] as ITradingViewIndicatorSettingsValue;
    expect(
      confirmed.indicators.find(({ id }) => id === `${targetId}#2`),
    ).toMatchObject({ active: true, instanceOf: targetId });
  });

  it('keeps a new instance when it reaches the active sub-indicator limit', () => {
    render(
      <TradingViewIndicatorSettings
        enableIndicatorInstances
        maxActiveSubIndicatorCount={4}
        value={createSettingsWithFiveActiveSubIndicators()}
      />,
    );
    const targetId = getFirstSubIndicatorId();
    expect(getActiveSubIndicatorCount(getIndicatorDialogProps().value)).toBe(4);

    act(() => getIndicatorDialogProps().onAddIndicatorInstance?.(targetId));
    act(() => getIndicatorDialogProps().onAddIndicatorInstance?.(targetId));

    const { value } = getIndicatorDialogProps();
    const instance = value.indicators.find(
      ({ instanceOf }) => instanceOf === targetId,
    );
    expect(getActiveSubIndicatorCount(value)).toBe(4);
    // The latest one turned on stays; an earlier one makes room for it.
    expect(instance?.active).toBe(true);
  });

  it('moves the selection up when the selected instance is removed', () => {
    const { targetId, value } = createValueWithFirstSubIndicator(true);
    render(
      <TradingViewIndicatorSettings
        enableIndicatorInstances
        maxActiveSubIndicatorCount={null}
        value={value}
      />,
    );
    act(() => getIndicatorDialogProps().onAddIndicatorInstance?.(targetId));
    act(() => getIndicatorDialogProps().onAddIndicatorInstance?.(targetId));
    expect(getInstanceIds(targetId)).toEqual([
      targetId,
      `${targetId}#2`,
      `${targetId}#3`,
    ]);
    expect(getIndicatorDialogProps().selectedIndicatorId).toBe(`${targetId}#3`);

    act(() =>
      getIndicatorDialogProps().onRemoveIndicatorInstance?.(`${targetId}#3`),
    );
    expect(getInstanceIds(targetId)).toEqual([targetId, `${targetId}#2`]);
    expect(getIndicatorDialogProps().selectedIndicatorId).toBe(`${targetId}#2`);

    // Removing one that is not selected leaves the selection alone.
    act(() => getIndicatorDialogProps().onAddIndicatorInstance?.(targetId));
    act(() =>
      getIndicatorDialogProps().onRemoveIndicatorInstance?.(`${targetId}#2`),
    );
    expect(getInstanceIds(targetId)).toEqual([targetId, `${targetId}#3`]);
    expect(getIndicatorDialogProps().selectedIndicatorId).toBe(`${targetId}#3`);
  });

  it('resets only the selected instance from the full dialog', () => {
    const { targetId, value: baseValue } =
      createValueWithFirstSubIndicator(true);
    const added = addTradingViewIndicatorInstance({
      defaultState: createTradingViewIndicatorSettingsValue(),
      indicatorId: targetId,
      state: baseValue,
    });
    const firstEntry = added?.state.indicators.find(
      ({ id }) => id === targetId,
    );
    const instance = added?.state.indicators.find(
      ({ id }) => id === added.instanceId,
    );
    expect(firstEntry && instance).toBeTruthy();
    if (!added || !firstEntry || !instance) {
      return;
    }
    const defaultLineColor = instance.lines[0].color;
    firstEntry.lines[0].color = '#654321';
    instance.lines[0].color = '#123456';
    render(
      <TradingViewIndicatorSettings
        enableIndicatorInstances
        initialIndicatorId={added.instanceId}
        maxActiveSubIndicatorCount={null}
        value={added.state}
      />,
    );
    expect(getIndicatorDialogProps().selectedIndicatorId).toBe(
      added.instanceId,
    );

    act(() => getIndicatorDialogProps().onResetIndicator());

    const findEntry = (entryId: string) =>
      getIndicatorDialogProps().value.indicators.find(
        ({ id }) => id === entryId,
      );
    // The instance goes back to its indicator's defaults, the checkbox
    // included (off by default here), and keeps its row.
    expect(
      createTradingViewIndicatorSettingsValue().indicators.find(
        ({ id }) => id === targetId,
      )?.active,
    ).toBe(false);
    expect(findEntry(added.instanceId)).toMatchObject({
      active: false,
      instanceOf: targetId,
      lines: [expect.objectContaining({ color: defaultLineColor })],
    });
    expect(findEntry(targetId)).toEqual(firstEntry);
    expect(getInstanceIds(targetId)).toEqual([targetId, added.instanceId]);
  });

  it('checks an added instance of a default-on indicator again when it is reset on its own', () => {
    // The volume indicator is on by default, as on the Perps chart.
    const targetId = 'sub-volume';
    const added = addTradingViewIndicatorInstance({
      defaultState: createTradingViewIndicatorSettingsValue(),
      indicatorId: targetId,
      state: createTradingViewIndicatorSettingsValue(),
    });
    const firstEntry = added?.state.indicators.find(
      ({ id }) => id === targetId,
    );
    const instance = added?.state.indicators.find(
      ({ id }) => id === added.instanceId,
    );
    expect(firstEntry?.active).toBe(true);
    expect(instance).toBeTruthy();
    if (!added || !firstEntry || !instance) {
      return;
    }
    instance.active = false;
    render(
      <TradingViewIndicatorSettings
        enableIndicatorInstances
        initialIndicatorId={added.instanceId}
        maxActiveSubIndicatorCount={null}
        value={added.state}
      />,
    );

    act(() => getIndicatorDialogProps().onResetIndicator());

    const findEntry = (entryId: string) =>
      getIndicatorDialogProps().value.indicators.find(
        ({ id }) => id === entryId,
      );
    expect(findEntry(added.instanceId)).toMatchObject({
      active: true,
      instanceOf: targetId,
    });
    expect(findEntry(targetId)).toEqual(firstEntry);
    expect(getInstanceIds(targetId)).toEqual([targetId, added.instanceId]);
  });

  it('drops added instances on a full reset', async () => {
    const { targetId, value } = createValueWithFirstSubIndicator(true);
    const onConfirm = jest.fn();
    render(
      <TradingViewIndicatorSettings
        enableIndicatorInstances
        maxActiveSubIndicatorCount={null}
        onConfirm={onConfirm}
        value={value}
      />,
    );
    act(() => getIndicatorDialogProps().onAddIndicatorInstance?.(targetId));
    expect(getInstanceIds(targetId)).toHaveLength(2);

    await act(async () => {
      getIndicatorDialogProps().onReset();
      await Promise.resolve();
    });

    expect(getInstanceIds(targetId)).toEqual([targetId]);
    expect(
      (
        onConfirm.mock.calls[0][0] as ITradingViewIndicatorSettingsValue
      ).indicators.some(({ instanceOf }) => instanceOf !== undefined),
    ).toBe(false);
    // The removed entry was selected; a listed one takes its place.
    expect(
      getIndicatorDialogProps().value.indicators.some(
        ({ id }) => id === getIndicatorDialogProps().selectedIndicatorId,
      ),
    ).toBe(true);
  });
});
