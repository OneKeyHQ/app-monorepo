import { ENetworkStatus } from '../../types';
import networkUtils from '../utils/networkUtils';

import { getNetworkIdsMap } from './networkIds';
import {
  getDefaultEnabledNetworkIdsInAllNetworks,
  getDefaultEnabledNetworksInAllNetworks,
  getPresetNetworks,
  getRetiredPresetNetwork,
  presetNetworksMap,
} from './presetNetworks';

describe('Delisted preset networks', () => {
  it.each([
    { name: 'Blast', networkId: 'evm--81457' },
    { name: 'Aleph Zero EVM', networkId: 'evm--41455' },
    { name: 'Manta Atlantic', networkId: 'dot--manta' },
    { name: 'Cyber', networkId: 'evm--7560' },
    { name: 'Juno', networkId: 'cosmos--juno-1' },
    { name: 'Noble', networkId: 'cosmos--noble-1' },
    { name: 'Bifrost Kusama', networkId: 'dot--bifrost-ksm' },
    { name: 'Dynex', networkId: 'dynex--0' },
  ])('does not offer $name as a preset or default network', ({ networkId }) => {
    expect(
      Object.values(presetNetworksMap).map((network) => network.id),
    ).not.toContain(networkId);
    expect(getPresetNetworks().map((network) => network.id)).not.toContain(
      networkId,
    );
    expect(Object.values(getNetworkIdsMap())).not.toContain(networkId);
    expect(
      getDefaultEnabledNetworksInAllNetworks().map((network) => network.id),
    ).not.toContain(networkId);
    expect(getDefaultEnabledNetworkIdsInAllNetworks()).not.toContain(networkId);
  });
});

describe('Retired preset networks', () => {
  it.each([
    { name: 'Manta Atlantic', networkId: 'dot--manta' },
    { name: 'Cyber', networkId: 'evm--7560' },
    { name: 'Juno', networkId: 'cosmos--juno-1' },
    { name: 'Noble', networkId: 'cosmos--noble-1' },
    { name: 'Bifrost Kusama', networkId: 'dot--bifrost-ksm' },
    { name: 'Dynex', networkId: 'dynex--0' },
  ])('still resolves $name for existing accounts', ({ networkId }) => {
    expect(getRetiredPresetNetwork(networkId)).toMatchObject({
      id: networkId,
      status: ENetworkStatus.TRASH,
      defaultEnabled: false,
    });
  });

  it('keeps Bifrost Polkadot listed', () => {
    expect(getPresetNetworks().map((network) => network.id)).toContain(
      'dot--bifrost',
    );
    expect(getRetiredPresetNetwork('dot--bifrost')).toBeUndefined();
  });
});

describe('Zcash preset network', () => {
  it('matches the indexed server network identity', () => {
    expect(presetNetworksMap.zec).toMatchObject({
      id: 'zec--0',
      impl: 'zec',
      chainId: '0',
      code: 'zec',
      shortcode: 'zec',
      shortname: 'ZEC',
      symbol: 'ZEC',
      backendIndex: true,
    });
    expect(getNetworkIdsMap().zec).toBe('zec--0');
    expect(
      networkUtils.getNetworkImpl({ networkId: presetNetworksMap.zec.id }),
    ).toBe(presetNetworksMap.zec.impl);
  });
});

describe('Monero preset network', () => {
  it('matches the client-scanned network identity', () => {
    expect(presetNetworksMap.xmr).toMatchObject({
      id: 'xmr--0',
      impl: 'xmr',
      chainId: '0',
      code: 'xmr',
      shortcode: 'xmr',
      shortname: 'XMR',
      symbol: 'XMR',
      backendIndex: false,
    });
    expect(getNetworkIdsMap().xmr).toBe('xmr--0');
    expect(
      networkUtils.getNetworkImpl({ networkId: presetNetworksMap.xmr.id }),
    ).toBe(presetNetworksMap.xmr.impl);
  });

  // presetNetworksMap and getPresetNetworks() are separate hand-maintained
  // lists; only the array feeds the network selector.
  it('is in the list the network selector is built from, not only the id map', () => {
    const listed = getPresetNetworks().map((network) => network.id);
    expect(listed).toContain('xmr--0');
  });
});

describe('Web preset networks', () => {
  it('leave out Zcash and Monero on Web only', () => {
    let webNetworkIds: string[] = [];
    jest.isolateModules(() => {
      const actualPlatformEnv =
        jest.requireActual<typeof import('../platformEnv')>('../platformEnv');
      jest.doMock('../platformEnv', () => ({
        __esModule: true,
        default: { ...actualPlatformEnv.default, isWeb: true },
      }));
      const webPresetNetworks =
        require('./presetNetworks') as typeof import('./presetNetworks');
      webNetworkIds = webPresetNetworks
        .getPresetNetworks()
        .map((network) => network.id);
    });

    expect(webNetworkIds).toContain('btc--0');
    expect(webNetworkIds).not.toContain('zec--0');
    expect(webNetworkIds).not.toContain('xmr--0');
    expect(getPresetNetworks().map((network) => network.id)).toEqual(
      expect.arrayContaining(['zec--0', 'xmr--0']),
    );
  });
});
