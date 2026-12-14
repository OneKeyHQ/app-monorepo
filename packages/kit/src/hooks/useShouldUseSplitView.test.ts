/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { useShouldUseSplitView } from './useShouldUseSplitView';

jest.mock('@onekeyhq/components', () => ({
  isNativeTablet: () => true,
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/settings', () => ({
  useSettingsPersistAtom: () => [{ enableSplitView: true }],
}));

describe('useShouldUseSplitView', () => {
  it('keeps a tablet on the single-panel layout even when the old split-view setting is on', () => {
    const { result } = renderHook(() => useShouldUseSplitView());
    expect(result.current).toBe(false);
  });
});
