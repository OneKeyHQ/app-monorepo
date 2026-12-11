import { randomBytes } from 'crypto';

import { checkAddress } from '@polkadot/util-crypto';

import coreTestsFixtures from '@onekeyhq/core/@tests/fixtures/coreTestsFixtures';
import { encryptImportedCredential } from '@onekeyhq/core/src/secret';
import { ECoreApiExportedSecretKeyType } from '@onekeyhq/core/src/types';
import { WALLET_TYPE_IMPORTED } from '@onekeyhq/shared/src/consts/dbConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { KeyringImported } from './KeyringImported';
import VaultDot from './Vault';

import type { IBackgroundApi } from '../../../apis/IBackgroundApi';
import type { IDBAccount } from '../../../dbs/local/types';

jest.mock('../../../dbs/local/localDb', () => ({
  __esModule: true,
  default: {},
}));

test('restores and exports an existing Manta Atlantic account using its original network', async () => {
  const networkId = 'dot--manta';
  const privateKey = randomBytes(32).toString('hex');
  const { password } = coreTestsFixtures.hdCredential1;
  const importedCredential = await encryptImportedCredential({
    password,
    credential: { privateKey },
  });
  const getDBAccount = jest.fn<Promise<IDBAccount>, []>();
  const backgroundApi = {
    serviceAccount: { getDBAccount },
    serviceNetwork: {
      getNetwork: async () => {
        throw new OneKeyLocalError('Network not found');
      },
      getDeriveTypeByTemplate: async () => ({ deriveInfo: undefined }),
    },
  } as unknown as IBackgroundApi;
  const options = { networkId, walletId: WALLET_TYPE_IMPORTED, backgroundApi };
  const restoreKeyring = new KeyringImported(
    new VaultDot({ ...options, accountId: '', isWalletOnly: true }),
  );
  const params = {
    password,
    importedCredential,
    networks: [networkId],
    createAtNetwork: networkId,
    name: 'Restored account',
  };

  await expect(restoreKeyring.prepareAccounts(params)).rejects.toThrow(
    'Network not found',
  );
  const [account] = await restoreKeyring.prepareAccounts({
    ...params,
    allowRetiredNetwork: true,
  });
  expect(account.createAtNetwork).toBe(networkId);
  expect(checkAddress(account.addresses?.[networkId] ?? '', 77)[0]).toBe(true);

  getDBAccount.mockResolvedValue(account);
  const exportKeyring = new KeyringImported(
    new VaultDot({ ...options, accountId: account.id }),
  );
  jest
    .spyOn(exportKeyring, 'baseGetCredentialsInfo')
    .mockResolvedValue({ imported: importedCredential });
  const keyType = ECoreApiExportedSecretKeyType.privateKey;
  expect(
    (await exportKeyring.exportAccountSecretKeys({ password, keyType })) ===
      `0x${privateKey}`,
  ).toBe(true);

  getDBAccount.mockResolvedValue({
    ...account,
    createAtNetwork: 'dot--polkadot',
  });
  await expect(
    exportKeyring.exportAccountSecretKeys({ password, keyType }),
  ).rejects.toThrow('Network not found');
});
