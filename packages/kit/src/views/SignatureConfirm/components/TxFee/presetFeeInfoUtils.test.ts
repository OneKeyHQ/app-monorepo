import { EFeeType } from '@onekeyhq/shared/types/fee';

import { getPickedPresetIndex } from './presetFeeInfoUtils';

const preset = { type: EFeeType.Standard };
const custom = { type: EFeeType.Custom };

describe('getPickedPresetIndex', () => {
  it('is the preset picked', () => {
    const items = [preset, preset, preset, custom];
    expect(getPickedPresetIndex(items, 0)).toBe(0);
    expect(getPickedPresetIndex(items, 1)).toBe(1);
    expect(getPickedPresetIndex(items, 2)).toBe(2);
  });

  it('is the only preset there is, whatever the pick: the custom fee never counts as one', () => {
    expect(getPickedPresetIndex([preset, custom], 1)).toBe(0);
    expect(getPickedPresetIndex([preset, custom], 2)).toBe(0);
    expect(getPickedPresetIndex([preset], 1)).toBe(0);
  });
});
