import { getNetworksSupportBulkRevokeApproval } from '@onekeyhq/shared/src/config/presetNetworks';

import {
  defaultWalletActionsConfig,
  detailedNetworkConfigs,
} from './networkConfigs';

// Opening a link is no part of what is checked here.
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
  openUrlInDiscovery: jest.fn(),
}));

// The More menu of a network lists only the entries its config names. A
// network with a config of its own (TRON) is not covered by the default one.
function moreMenuOf(networkId: string) {
  return {
    ...defaultWalletActionsConfig,
    ...detailedNetworkConfigs[networkId],
  };
}

describe('the Approvals entry of the More menu', () => {
  const supportedNetworkIds = Object.keys(
    getNetworksSupportBulkRevokeApproval(),
  );

  it('covers TRON mainnet and the EVM networks', () => {
    expect(supportedNetworkIds).toContain('tron--0x2b6653dc');
    expect(supportedNetworkIds).toContain('evm--1');
  });

  it.each(supportedNetworkIds)(
    'is offered on %s, where approvals can be listed and revoked',
    (networkId) => {
      const config = moreMenuOf(networkId);

      expect(config.moreActions).toContain('approvals');
      expect(
        config.moreActionGroups?.find((group) => group.type === 'tools')
          ?.actions,
      ).toContain('approvals');
    },
  );

  it('keeps the entries TRON already had', () => {
    const config = moreMenuOf('tron--0x2b6653dc');

    expect(config.mainActions).toEqual(['send', 'receive', 'staking']);
    expect(
      config.moreActionGroups?.find((group) => group.type === 'tools')?.actions,
    ).toEqual([
      'explorer',
      'copy',
      'approvals',
      'bulkSend',
      'sign',
      'vote',
      'reward',
    ]);
  });
});
