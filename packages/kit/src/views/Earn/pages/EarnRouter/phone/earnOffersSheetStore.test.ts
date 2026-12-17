/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import {
  clearEarnOffersSheet,
  publishEarnOffersSheet,
  readEarnOffersSheet,
  useEarnOffersSheet,
} from './earnOffersSheetStore';

import type { IEarnOffersSheet } from './earnOffersSheetStore';

const sheetOn = (selectedKey: string): IEarnOffersSheet => ({
  offers: [],
  selectedKey,
  showsNetwork: false,
  disabled: false,
  onSelect: jest.fn(),
});

it('follows the form that publishes it, and is gone with it', () => {
  const { result } = renderHook(() => useEarnOffersSheet('form-1'));
  expect(result.current).toBeUndefined();
  act(() => publishEarnOffersSheet('form-1', sheetOn('a')));
  expect(result.current?.selectedKey).toBe('a');
  // Another panel's form leaves this page as it is
  act(() => publishEarnOffersSheet('form-2', sheetOn('z')));
  expect(result.current?.selectedKey).toBe('a');
  act(() => publishEarnOffersSheet('form-1', sheetOn('b')));
  expect(result.current?.selectedKey).toBe('b');
  act(() => clearEarnOffersSheet('form-1'));
  expect(result.current).toBeUndefined();
  expect(readEarnOffersSheet('form-2')?.selectedKey).toBe('z');
  clearEarnOffersSheet('form-2');
  expect(readEarnOffersSheet('form-2')).toBeUndefined();
});
