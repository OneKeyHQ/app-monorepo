import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { getNetworksSupportBulkRevokeApproval } from '@onekeyhq/shared/src/config/presetNetworks';
import { IMPL_EVM, IMPL_TRON } from '@onekeyhq/shared/src/engine/engineConsts';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

import ServiceApproval from './ServiceApproval';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => () => undefined,
  backgroundMethod: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) =>
    d,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: any;

    constructor({ backgroundApi }: { backgroundApi: any }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

const ETH = getNetworkIdsMap().eth;
const BSC = getNetworkIdsMap().bsc;
const TRON = getNetworkIdsMap().trx;

const INDEXED_ACCOUNT = 'hd-1--0';
const HD_EVM_ACCOUNT = "hd-1--m/44'/60'/0'/0/0";
const HD_EVM_LEDGER_LIVE_ACCOUNT = "hd-1--m/44'/60'/0'/0/0--LedgerLive";
const HD_TRON_ACCOUNT = "hd-1--m/44'/195'/0'/0/0";
const IMPORTED_EVM_ACCOUNT = 'imported--60--placeholder';
const WATCHING_TRON_ACCOUNT = 'watching--195--placeholder';

const SUPPORTED_NETWORK_IDS = Object.keys(
  getNetworksSupportBulkRevokeApproval(),
);
const SUPPORTED_EVM_NETWORK_IDS = SUPPORTED_NETWORK_IDS.filter((networkId) =>
  networkUtils.isEvmNetwork({ networkId }),
);

function createService({
  createdAccountIds = [],
  standaloneAccount,
  evmDeriveType = 'default',
}: {
  createdAccountIds?: string[];
  standaloneAccount?: { id: string; impl: string; networks?: string[] };
  evmDeriveType?: 'default' | 'ledgerLive';
}) {
  const getAccountsInSameIndexedAccountId = jest.fn(async () => ({
    accounts: createdAccountIds.map((id) => ({ id })),
  }));
  const getGlobalDeriveTypeOfNetwork = jest.fn(
    async ({ networkId }: { networkId: string }) =>
      networkUtils.isEvmNetwork({ networkId }) ? evmDeriveType : 'default',
  );
  const getDbAccountIdFromIndexedAccountId = jest.fn(
    async ({
      networkId,
      deriveType,
    }: {
      networkId: string;
      deriveType: string;
    }) => {
      if (networkId === TRON) return HD_TRON_ACCOUNT;
      return deriveType === 'ledgerLive'
        ? HD_EVM_LEDGER_LIVE_ACCOUNT
        : HD_EVM_ACCOUNT;
    },
  );
  const getDBAccountSafe = jest.fn(async () => standaloneAccount);
  const service = new ServiceApproval({
    backgroundApi: {
      serviceAccount: {
        getAccountsInSameIndexedAccountId,
        getDbAccountIdFromIndexedAccountId,
        getDBAccountSafe,
      },
      serviceNetwork: { getGlobalDeriveTypeOfNetwork },
    },
  });
  return { service, getAccountsInSameIndexedAccountId, getDBAccountSafe };
}

describe('ServiceApproval.getApprovalQueryAccounts', () => {
  it('covers both chains in this test', () => {
    expect(SUPPORTED_EVM_NETWORK_IDS).toEqual(
      expect.arrayContaining([ETH, BSC]),
    );
    expect(SUPPORTED_NETWORK_IDS).toContain(TRON);
  });

  it('gives an HD account its own account on every network it has an address on', async () => {
    const { service } = createService({
      createdAccountIds: [HD_EVM_ACCOUNT, HD_TRON_ACCOUNT],
    });

    const result = await service.getApprovalQueryAccounts({
      accountId: HD_EVM_ACCOUNT,
      indexedAccountId: INDEXED_ACCOUNT,
    });

    expect(Object.keys(result).toSorted()).toEqual(
      SUPPORTED_NETWORK_IDS.toSorted(),
    );
    expect(result[ETH]).toBe(HD_EVM_ACCOUNT);
    expect(result[BSC]).toBe(HD_EVM_ACCOUNT);
    expect(result[TRON]).toBe(HD_TRON_ACCOUNT);
  });

  it('leaves TRON out for an HD account without a TRON address', async () => {
    const { service } = createService({ createdAccountIds: [HD_EVM_ACCOUNT] });

    const result = await service.getApprovalQueryAccounts({
      accountId: HD_EVM_ACCOUNT,
      indexedAccountId: INDEXED_ACCOUNT,
    });

    expect(result[TRON]).toBeUndefined();
    expect(Object.keys(result).toSorted()).toEqual(
      SUPPORTED_EVM_NETWORK_IDS.toSorted(),
    );
  });

  it('leaves EVM out for an HD account that only has a TRON address', async () => {
    const { service } = createService({ createdAccountIds: [HD_TRON_ACCOUNT] });

    const result = await service.getApprovalQueryAccounts({
      // The account the list was opened for is never used for another network.
      accountId: HD_TRON_ACCOUNT,
      indexedAccountId: INDEXED_ACCOUNT,
    });

    expect(result).toEqual({ [TRON]: HD_TRON_ACCOUNT });
  });

  it('follows the derive type in use: an address of another derive type does not count', async () => {
    const { service } = createService({
      createdAccountIds: [HD_EVM_ACCOUNT, HD_TRON_ACCOUNT],
      evmDeriveType: 'ledgerLive',
    });

    const result = await service.getApprovalQueryAccounts({
      accountId: HD_TRON_ACCOUNT,
      indexedAccountId: INDEXED_ACCOUNT,
    });

    expect(result).toEqual({ [TRON]: HD_TRON_ACCOUNT });
  });

  it('gives an imported EVM account the EVM networks only', async () => {
    const { service, getAccountsInSameIndexedAccountId } = createService({
      standaloneAccount: { id: IMPORTED_EVM_ACCOUNT, impl: IMPL_EVM },
    });

    const result = await service.getApprovalQueryAccounts({
      accountId: IMPORTED_EVM_ACCOUNT,
      indexedAccountId: undefined,
    });

    expect(result[TRON]).toBeUndefined();
    expect(Object.keys(result).toSorted()).toEqual(
      SUPPORTED_EVM_NETWORK_IDS.toSorted(),
    );
    expect(new Set(Object.values(result))).toEqual(
      new Set([IMPORTED_EVM_ACCOUNT]),
    );
    expect(getAccountsInSameIndexedAccountId).not.toHaveBeenCalled();
  });

  it('gives a watch-only TRON account TRON only', async () => {
    const { service } = createService({
      standaloneAccount: { id: WATCHING_TRON_ACCOUNT, impl: IMPL_TRON },
    });

    const result = await service.getApprovalQueryAccounts({
      accountId: WATCHING_TRON_ACCOUNT,
      indexedAccountId: undefined,
    });

    expect(result).toEqual({ [TRON]: WATCHING_TRON_ACCOUNT });
  });

  it('keeps a standalone account to the networks it is limited to', async () => {
    const { service } = createService({
      standaloneAccount: {
        id: IMPORTED_EVM_ACCOUNT,
        impl: IMPL_EVM,
        networks: [BSC],
      },
    });

    const result = await service.getApprovalQueryAccounts({
      accountId: IMPORTED_EVM_ACCOUNT,
      indexedAccountId: undefined,
    });

    expect(result).toEqual({ [BSC]: IMPORTED_EVM_ACCOUNT });
  });

  it.each([
    ['the account is unknown', IMPORTED_EVM_ACCOUNT],
    ['there is no account', ''],
  ])('returns no network when %s', async (_label, accountId) => {
    const { service } = createService({ standaloneAccount: undefined });

    const result = await service.getApprovalQueryAccounts({
      accountId,
      indexedAccountId: undefined,
    });

    expect(result).toEqual({});
  });
});
