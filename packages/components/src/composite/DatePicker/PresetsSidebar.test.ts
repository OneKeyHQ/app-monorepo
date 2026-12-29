import { getActivePresetIndex } from './PresetsSidebar';

import type { IDateRangePreset } from './type';

// The sidebar's rendering is not under test; the real modules pull in Tamagui.
jest.mock('../../primitives', () => ({}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({}));

const today: IDateRangePreset = {
  label: 'Today',
  getRange: () => ({
    start: new Date(2026, 11, 15),
    end: new Date(2026, 11, 15, 23, 59),
  }),
};
const allTime: IDateRangePreset = {
  label: 'All',
  getRange: () => ({ start: null, end: null }),
};
const presets = [today, allTime];

describe('getActivePresetIndex', () => {
  it('marks the open-ended preset when no start is set (OK-69491)', () => {
    expect(getActivePresetIndex(presets, { start: null, end: null })).toBe(1);
    expect(getActivePresetIndex(presets, undefined)).toBe(1);
  });

  it('marks nothing without a start when no preset is open-ended', () => {
    expect(getActivePresetIndex([today], { start: null, end: null })).toBe(-1);
  });

  it('matches a bounded preset by day', () => {
    expect(
      getActivePresetIndex(presets, {
        start: new Date(2026, 11, 15, 8),
        end: new Date(2026, 11, 15),
      }),
    ).toBe(0);
    expect(
      getActivePresetIndex(presets, {
        start: new Date(2026, 11, 14),
        end: new Date(2026, 11, 15),
      }),
    ).toBe(-1);
  });
});
