/* eslint-disable import/first */

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
  backgroundMethodForDev:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('../vaults/factory', () => ({ vaultFactory: {} }));

import { vaultFactory } from '../vaults/factory';

import ServiceCustomToken from './ServiceCustomToken';

const rawData = { tokens: {}, hiddenMap: {}, customMap: {} };
const pairs = [
  { accountId: 'account-evm', networkId: 'evm--1' },
  { accountId: 'account-sol', networkId: 'sol--101' },
];

function createService() {
  const customTokens = {
    getRawData: jest.fn().mockResolvedValue(rawData),
    getCustomTokens: jest.fn(async ({ accountId }: { accountId: string }) => [
      { address: `custom-${accountId}`, accountId },
    ]),
    getHiddenTokens: jest.fn(async ({ accountId }: { accountId: string }) => [
      { address: `hidden-${accountId}`, accountId },
    ]),
  };
  const service = new ServiceCustomToken({
    backgroundApi: { simpleDb: { customTokens } },
  } as unknown as ConstructorParameters<typeof ServiceCustomToken>[0]);
  return { customTokens, service };
}

describe('ServiceCustomToken batch getters', () => {
  it('reads the stored tokens once and answers every pair in order', async () => {
    const { customTokens, service } = createService();

    await expect(service.getCustomTokensBatch({ pairs })).resolves.toEqual([
      { address: 'custom-account-evm', accountId: 'account-evm' },
      { address: 'custom-account-sol', accountId: 'account-sol' },
    ]);
    await expect(service.getHiddenTokensBatch({ pairs })).resolves.toEqual([
      { address: 'hidden-account-evm', accountId: 'account-evm' },
      { address: 'hidden-account-sol', accountId: 'account-sol' },
    ]);

    // Once per batch, shared by every pair instead of re-read per pair.
    expect(customTokens.getRawData).toHaveBeenCalledTimes(2);
    expect(customTokens.getCustomTokens).toHaveBeenCalledTimes(2);
    expect(customTokens.getCustomTokens).toHaveBeenCalledWith({
      ...pairs[0],
      customTokensRawData: rawData,
    });
    expect(customTokens.getHiddenTokens).toHaveBeenCalledWith({
      ...pairs[1],
      customTokensRawData: rawData,
    });
  });
});

// Public test vectors: the BIP39 reference phrase, and secp256k1 private key 1
// as hex and as WIF.
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const TEST_HEX_KEY = `0x${'0'.repeat(63)}1`;
const TEST_WIF_KEY = 'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn';

// The contract field of the Add Token form: looked up while the user types.
describe('ServiceCustomToken.searchTokenByContractAddress', () => {
  const fetchTokenDetails = jest.fn(async () => ({ data: { data: [] } }));
  const getChainOnlyVault = jest.fn(async () => ({ fetchTokenDetails }));

  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(vaultFactory, { getChainOnlyVault });
  });

  const search = (networkId: string, contractAddress: string) =>
    createService().service.searchTokenByContractAddress({
      walletId: 'wallet',
      networkId,
      contractAddress,
      isNative: false,
    });

  it.each([
    ['recovery phrase', 'evm--1', TEST_MNEMONIC],
    ['WIF key', 'evm--1', TEST_WIF_KEY],
    ['128 hex key', 'evm--1', `${'0'.repeat(127)}1`],
    ['recovery phrase on Aptos', 'aptos--1', TEST_MNEMONIC],
    // An EVM contract is 20 bytes: 32-byte hex there is no contract.
    ['32-byte hex string on Ethereum', 'evm--1', TEST_HEX_KEY],
    ['32-byte hex string on Solana', 'sol--101', TEST_HEX_KEY],
    ['32-byte hex string on Sui', 'sui--mainnet', TEST_HEX_KEY],
    ['32-byte hex string on all networks', 'onekeyall--0', TEST_HEX_KEY],
    // Not the form a contract takes on that network.
    ['32-byte hex without 0x on Aptos', 'aptos--1', TEST_HEX_KEY.slice(2)],
    ['32-byte hex with 0x on NEAR', 'near--0', TEST_HEX_KEY],
  ])('does not look up a %s', async (_, networkId, contractAddress) => {
    await expect(search(networkId, contractAddress)).resolves.toEqual([]);
    expect(getChainOnlyVault).not.toHaveBeenCalled();
    expect(fetchTokenDetails).not.toHaveBeenCalled();
  });

  it.each([
    ['an EVM contract', 'evm--1', '0xdAC17F958D2ee523a2206206994597C13D831ec7'],
    // Networks where a token contract can be 32-byte hex.
    ['a 32-byte hex contract on Aptos', 'aptos--1', TEST_HEX_KEY],
    ['a 32-byte hex contract on Starknet', 'starknet--mainnet', TEST_HEX_KEY],
    ['a 32-byte hex contract on Nervos', 'nervos--mainnet', TEST_HEX_KEY],
    ['a 32-byte hex contract on NEAR', 'near--0', TEST_HEX_KEY.slice(2)],
    ['a 32-byte hex asset unit on Cardano', 'ada--0', TEST_HEX_KEY.slice(2)],
  ])('looks up %s', async (_, networkId, contractAddress) => {
    await search(networkId, contractAddress);
    expect(fetchTokenDetails).toHaveBeenCalledWith({
      walletId: 'wallet',
      networkId,
      contractList: [contractAddress],
    });
  });
});
