/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { useFold } from './useFold';

import type { IGroup, IPerson } from './types';

const groupOf = (hidden: boolean, current = false) =>
  ({
    id: hidden ? 'hw-1-a' : 'hw-1',
    wallet: {
      id: hidden ? 'hw-1-a' : 'hw-1',
      type: 'hw',
      passphraseState: hidden ? 'state' : undefined,
    },
    people: [{ key: 'one', current } as IPerson],
  }) as unknown as IGroup;
const fold = () => renderHook(() => useFold({ current: null })).result;

describe('useFold', () => {
  it('starts with a hidden wallet closed, and nothing said of it', () => {
    const { current } = fold();
    expect(current.isOpen(groupOf(false))).toBe(true);
    expect(current.isOpen(groupOf(true))).toBe(false);
    expect(current.wasShown(groupOf(true))).toBe(false);
  });

  it('shows the hidden wallet whose account is in use', () => {
    const { current } = fold();
    expect(current.isOpen(groupOf(true, true))).toBe(true);
    expect(current.wasShown(groupOf(true, true))).toBe(true);
  });

  it('can be searched once it was opened, also when closed again', () => {
    const result = fold();
    const hidden = groupOf(true);
    act(() => result.current.turn(hidden));
    expect(result.current.isOpen(hidden)).toBe(true);
    act(() => result.current.turn(hidden));
    expect(result.current.isOpen(hidden)).toBe(false);
    expect(result.current.wasShown(hidden)).toBe(true);
  });
});
