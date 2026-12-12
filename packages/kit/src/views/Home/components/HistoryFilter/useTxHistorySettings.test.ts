import { act, renderHook } from '@testing-library/react-native';

import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalBulkExportHistoryRoutes } from '@onekeyhq/shared/src/routes/bulkExportHistory';
import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';

import { useTxHistorySettings } from './useTxHistorySettings';

const mockAuth = { isPrimeSubscriptionActive: false };
const mockPushModal = jest.fn<void, [unknown, unknown]>();
const mockPrimeEntryClick = jest.fn<void, [unknown]>();
const mockWait = jest.fn<Promise<void>, [number]>(async () => undefined);

jest.mock('@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth', () => ({
  useOneKeyAuth: () => mockAuth,
}));

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    pushModal: (route: unknown, params: unknown) =>
      mockPushModal(route, params),
  }),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: { network: { id: 'evm--1', name: 'Ethereum' } },
  }),
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [
    { isFilterScamHistoryEnabled: true, isFilterLowValueHistoryEnabled: false },
    jest.fn(),
  ],
}));

jest.mock('@onekeyhq/shared/src/config/presetNetworks', () => ({
  getNetworkIdsSupportFilterScamHistory: () => ['evm--1'],
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: { RefreshHistoryList: 'RefreshHistoryList' },
  appEventBus: { emit: jest.fn() },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    prime: {
      subscription: {
        primeEntryClick: (params: unknown) => mockPrimeEntryClick(params),
      },
    },
  },
}));

jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => ({
  __esModule: true,
  default: { wait: (ms: number) => mockWait(ms) },
}));

describe('useTxHistorySettings export', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    { label: 'active Prime', isPrimeSubscriptionActive: true },
    { label: 'no Prime', isPrimeSubscriptionActive: false },
  ])(
    'opens export with the network and logs the entry for $label',
    async ({ isPrimeSubscriptionActive }) => {
      mockAuth.isPrimeSubscriptionActive = isPrimeSubscriptionActive;
      const { result } = renderHook(() => useTxHistorySettings());
      const closePanel = jest.fn(async () => undefined);

      await act(async () => {
        await result.current.exportHistory(closePanel);
      });

      expect(mockPrimeEntryClick).toHaveBeenCalledWith({
        featureName: EPrimeFeatures.HistoryExport,
        entryPoint: 'historySettings',
        isPrimeActive: isPrimeSubscriptionActive,
      });
      // A menu closes and settles before the export modal opens.
      expect(closePanel).toHaveBeenCalledTimes(1);
      expect(mockWait).toHaveBeenCalledWith(150);
      expect(mockPushModal).toHaveBeenCalledWith(
        EModalRoutes.BulkExportHistoryModal,
        {
          screen: EModalBulkExportHistoryRoutes.BulkExportHistoryModal,
          params: { networkId: 'evm--1' },
        },
      );
    },
  );

  it('opens over the filter page at once when nothing has to close', async () => {
    const { result } = renderHook(() => useTxHistorySettings());

    await act(async () => {
      await result.current.exportHistory();
    });

    expect(mockWait).not.toHaveBeenCalled();
    expect(mockPushModal).toHaveBeenCalledTimes(1);
  });
});
