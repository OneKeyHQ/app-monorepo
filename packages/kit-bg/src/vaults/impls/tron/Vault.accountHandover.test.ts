import { isAccountHandover } from './Vault';

import type { Types } from 'tronweb';

// Importing the vault pulls in the localDb singleton, whose constructor opens IndexedDB at module load and crashes under
// jest's node environment.
jest.mock('../../../dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));

const OWN = '41608e5d7e9fa3f0d0d0a6c4f6a2a1b1c1d1e1f101';
const OTHER = '417a3c9e1f5b2d8a4c6e0f9b3d7a1c5e8f2b4d6a9c';

function permissionUpdate(ownerKey: string, activeKey = ownerKey) {
  return {
    type: 'AccountPermissionUpdateContract',
    parameter: {
      type_url: 'type.googleapis.com/protocol.AccountPermissionUpdateContract',
      value: {
        owner_address: OWN,
        owner: {
          type: 0,
          permission_name: 'owner',
          threshold: 1,
          keys: [{ address: ownerKey, weight: 1 }],
        },
        actives: [
          {
            type: 2,
            permission_name: 'active',
            threshold: 1,
            keys: [{ address: activeKey, weight: 1 }],
          },
        ],
      },
    },
  } as unknown as Types.Transaction['raw_data']['contract'][number];
}

describe('isAccountHandover', () => {
  it('flags a permission update that lets another key sign for the account', () => {
    expect(isAccountHandover(permissionUpdate(OTHER))).toBe(true);
    expect(isAccountHandover(permissionUpdate(OWN, OTHER))).toBe(true);
  });

  it('leaves the account’s own keys, and other contracts, alone', () => {
    expect(isAccountHandover(permissionUpdate(OWN))).toBe(false);
    expect(
      isAccountHandover({
        type: 'TransferContract',
        parameter: {
          type_url: 'type.googleapis.com/protocol.TransferContract',
          value: { owner_address: OWN, to_address: OTHER, amount: 1 },
        },
      } as unknown as Types.Transaction['raw_data']['contract'][number]),
    ).toBe(false);
  });
});
