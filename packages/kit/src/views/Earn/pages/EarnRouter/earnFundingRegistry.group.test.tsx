/** @jest-environment jsdom */
/* eslint-disable import/first */

const mockGroup = jest.fn<Promise<unknown>, [string]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getEarnFundingGroup: (group: string) => mockGroup(group),
    },
  },
}));

import { act, renderHook, waitFor } from '@testing-library/react';

import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';

import {
  findEarnFundingGroupConflicts,
  useEarnFundingGroup,
} from './earnFundingRegistry';

import type { IEarnFundingGroupRecord } from './earnFundingRegistry';

const records: IEarnFundingGroupRecord[] = [
  { scope: 'own-swap', funding: { status: 'unknown' } },
  {
    scope: 'other-swap',
    funding: { status: 'funded', txId: 'a', receivedAmount: '1' },
  },
  { scope: 'other-supply', funding: { status: 'submitted', txId: 'b' } },
];

beforeEach(() => {
  mockGroup.mockReset();
});

// LOANS-33: a record another pair left in the market turns the next claim
// down after the user confirms; the window reads it before the press
describe('leftover records of a funding group', () => {
  it('names every other record for a press that starts the group', () => {
    expect(
      findEarnFundingGroupConflicts(records, {
        ownScopes: ['own-swap'],
        startsGroup: true,
      }).map(({ scope }) => scope),
    ).toEqual(['other-swap', 'other-supply']);
  });

  it('names only unfunded records for a press that joins the group', () => {
    expect(
      findEarnFundingGroupConflicts(records, {
        ownScopes: ['own-swap'],
        startsGroup: false,
      }).map(({ scope }) => scope),
    ).toEqual(['other-supply']);
  });

  it('reads the group again when a funding record changes', async () => {
    mockGroup.mockResolvedValueOnce([]).mockResolvedValueOnce(records);
    const { result } = renderHook(() => useEarnFundingGroup('group'));
    await waitFor(() => expect(result.current).toEqual([]));
    act(() => {
      appEventBus.emit(EAppEventBusNames.EarnFundingChanged, {
        scope: 'other-supply',
      });
    });
    await waitFor(() => expect(result.current).toEqual(records));
    expect(mockGroup).toHaveBeenCalledWith('group');
  });

  it('shows nothing of another group while the new one is read', async () => {
    mockGroup
      .mockResolvedValueOnce(records)
      .mockReturnValueOnce(new Promise(() => undefined));
    const { result, rerender } = renderHook(
      ({ group }: { group?: string }) => useEarnFundingGroup(group),
      { initialProps: { group: 'first' as string | undefined } },
    );
    await waitFor(() => expect(result.current).toEqual(records));
    rerender({ group: 'second' });
    expect(result.current).toBeUndefined();
    rerender({ group: undefined });
    expect(result.current).toBeUndefined();
  });
});
