import TronWeb from 'tronweb';

import type { IEncodedTxTron } from '@onekeyhq/core/src/chains/tron/types';

import { encodeTronContractCallData } from './bulkSendUtils';
import VaultTron from './Vault';

// Importing the vault pulls in the localDb singleton, whose constructor opens
// IndexedDB at module load and crashes under jest's node environment.
jest.mock('../../../dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));

const accountId = "hd-1--m/44'/195'/0'/0/0";
const networkId = 'tron--0x2b6653dc';
const owner = 'THETLy2eXqwFekgKKVsVCDCFgaZc3iq9c7';
const USDT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const spender = TronWeb.utils.address.fromHex(`41${'33'.repeat(20)}`);
const rpcAddress = (address: string) =>
  TronWeb.utils.address.toHex(address).replace(/^41/, '0x');

// A TRC-20 call as the node hands it out: only the contract call matters here
const tronCall = (
  type: 'TriggerSmartContract' | 'TransferContract',
  value: Record<string, unknown>,
) =>
  ({
    raw_data: { contract: [{ type, parameter: { value } }] },
  }) as unknown as IEncodedTxTron;

const approval = (from = owner) =>
  tronCall('TriggerSmartContract', {
    owner_address: TronWeb.utils.address.toHex(from),
    contract_address: TronWeb.utils.address.toHex(USDT),
    data: encodeTronContractCallData({
      methodSignature: 'approve(address,uint256)',
      parameters: [
        { type: 'address', value: spender },
        { type: 'uint256', value: '1000000' },
      ],
    }),
  });

function setup(chainResult: string) {
  const sendProxyRequest = jest.fn().mockResolvedValue([chainResult]);
  const vault = Object.assign(Object.create(VaultTron.prototype) as VaultTron, {
    accountId,
    networkId,
    backgroundApi: {
      serviceAccountProfile: { sendProxyRequest },
      serviceToken: {
        getToken: jest.fn().mockResolvedValue({
          address: USDT,
          decimals: 6,
          name: 'Tether USD',
          symbol: 'USDT',
        }),
      },
    },
    getAccountAddress: jest.fn().mockResolvedValue(owner),
  });
  return { vault, sendProxyRequest };
}

describe('VaultTron.getTokenApproveBalanceOnChain', () => {
  it('reads the TRC-20 contract’s balanceOf for the signer, in the allowance’s units', async () => {
    // 12345678 raw at 6 decimals
    const { vault, sendProxyRequest } = setup(
      `0x${(12_345_678).toString(16).padStart(64, '0')}`,
    );
    await expect(
      vault.getTokenApproveBalanceOnChain({ encodedTx: approval() }),
    ).resolves.toBe('12.345678');
    expect(sendProxyRequest.mock.calls).toEqual([
      [
        {
          networkId,
          body: [
            {
              route: 'rpc',
              params: {
                method: 'eth_call',
                params: [
                  {
                    to: rpcAddress(USDT),
                    data: `0x70a08231${rpcAddress(owner)
                      .slice(2)
                      .padStart(64, '0')}`,
                  },
                  'latest',
                ],
              },
            },
          ],
        },
      ],
    ]);
  });

  it('reads nothing for a request another account signs', async () => {
    const { vault, sendProxyRequest } = setup('0x01');
    await expect(
      vault.getTokenApproveBalanceOnChain({ encodedTx: approval(spender) }),
    ).resolves.toBeUndefined();
    expect(sendProxyRequest).not.toHaveBeenCalled();
  });

  it('reads nothing for a transfer of TRX', async () => {
    const { vault, sendProxyRequest } = setup('0x01');
    await expect(
      vault.getTokenApproveBalanceOnChain({
        encodedTx: tronCall('TransferContract', {
          owner_address: TronWeb.utils.address.toHex(owner),
          to_address: TronWeb.utils.address.toHex(spender),
          amount: 1,
        }),
      }),
    ).resolves.toBeUndefined();
    expect(sendProxyRequest).not.toHaveBeenCalled();
  });
});
