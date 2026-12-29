import { resolveDustSweepSupportedNetworkIds } from './useNavigateToDustSweep';

const mockLoad = jest.fn<Promise<{ networkId: string }[]>, []>();

jest.mock('../utils/loadNetworks', () => ({
  loadDustSweepEntryCapabilities: () => mockLoad(),
}));

// One module holds the last list, so the case without a list comes first.
it('does not hold the menu when the first list fails or is slow', async () => {
  mockLoad.mockRejectedValueOnce(new Error('offline'));
  expect(await resolveDustSweepSupportedNetworkIds()).toBeUndefined();

  mockLoad.mockReturnValueOnce(new Promise(() => {}));
  expect(await resolveDustSweepSupportedNetworkIds()).toBeUndefined();
});

it('answers from the last list while a slow or failed refresh runs', async () => {
  const known = new Set(['evm--1']);
  mockLoad.mockResolvedValueOnce([{ networkId: 'evm--1' }]);
  expect(await resolveDustSweepSupportedNetworkIds()).toEqual(known);

  mockLoad.mockReturnValueOnce(new Promise(() => {}));
  expect(await resolveDustSweepSupportedNetworkIds()).toEqual(known);
  mockLoad.mockRejectedValue(new Error('offline'));
  expect(await resolveDustSweepSupportedNetworkIds()).toEqual(known);
  expect(await resolveDustSweepSupportedNetworkIds()).toEqual(known);
});
