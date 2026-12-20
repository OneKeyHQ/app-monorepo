/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import {
  addDialogInstance,
  removeDialogInstance,
  useIsDialogOpen,
} from './dialogInstances';

import type { IDialogInstance } from './type';

const dialog = (): IDialogInstance => ({
  close: jest.fn(),
  getForm: () => undefined,
  isExist: () => true,
});

it('tells what is under a dialog while any is open', () => {
  const { result } = renderHook(() => useIsDialogOpen());
  const first = dialog();
  const second = dialog();
  expect(result.current).toBe(false);
  act(() => {
    addDialogInstance(first);
    addDialogInstance(second);
  });
  expect(result.current).toBe(true);
  act(() => removeDialogInstance(first));
  expect(result.current).toBe(true);
  act(() => removeDialogInstance(second));
  expect(result.current).toBe(false);
});
