/*
yarn jest packages/kit-bg/src/providers/ProviderApi.networkBinding.test.ts

The confirm page names the connected network. A signing request whose payload
is bound to another network of the same key must not reach it.
*/
import { createHash } from 'crypto';

import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from '@stellar/stellar-base';
import { TronWeb, utils as tronUtils } from 'tronweb';

import { conflux } from '@onekeyhq/core/src/chains/cfx/sdkCfx';
import { getPresetNetworks } from '@onekeyhq/shared/src/config/presetNetworks';

import fixtures from './__fixtures__/signingAccounts.json';
import ProviderApiConflux from './ProviderApiConflux';
import ProviderApiEthereum from './ProviderApiEthereum';
import ProviderApiStellar from './ProviderApiStellar';
import ProviderApiTron from './ProviderApiTron';

import type { IJsBridgeMessagePayload } from '@onekeyfe/cross-inpage-provider-types';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  providerApiMethod: () => () => undefined,
  permissionRequired: () => () => undefined,
}));
// What a provider leaves in the log when it refuses a request.
const mockRefusalLog = jest.fn<void, [Record<string, unknown>]>();
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    discovery: {
      dapp: {
        dappRequest: jest.fn(),
        dappSignRefusedOnNetworkCheck: (params: Record<string, unknown>) =>
          mockRefusalLog(params),
      },
    },
  },
}));
jest.mock('./backgroundProviders', () => ({ providerApiLoaders: {} }));
jest.mock('../states/jotai/atoms', () => ({ perpsActiveAccountAtom: {} }));
jest.mock('../vaults/factory', () => ({
  vaultFactory: {
    getVault: jest.fn(async ({ networkId }: { networkId: string }) => ({
      getNetworkPassphrase: async () =>
        networkId.includes('testnet')
          ? 'Test SDF Network ; September 2015'
          : 'Public Global Stellar Network ; September 2015',
    })),
  },
}));

const providers = {
  cfx: ProviderApiConflux,
  evm: ProviderApiEthereum,
  stellar: ProviderApiStellar,
  tron: ProviderApiTron,
};
const INVALID_PARAMS = -32_602;
const RESOURCE_UNAVAILABLE = -32_002;
const approval = new Error('confirmation reached');
const noChain = new Error('no chain to ask');

// What a provider hands to the confirm page.
type IConfirmParams = {
  networkId: string;
  signOnly?: boolean;
  encodedTx?: { networkPassphrase?: string };
  unsignedMessage?: { type?: string; message?: unknown };
};
type IProxyParams = {
  networkId: string;
  body: { params: { params: [string] } }[];
};

function setup(
  chain: keyof typeof providers,
  address: string,
  networkId: string,
) {
  const account = {
    id: 'hd-test--account',
    address,
    path: "m/44'/148'/0'",
    addressDetail: { normalizedAddress: address },
  };
  const connection = {
    account,
    accountInfo: { accountId: account.id, networkId, address },
  };
  const approve = jest.fn(async (_params: IConfirmParams): Promise<unknown> => {
    throw approval;
  });
  const sendProxyRequest = jest.fn(
    async (_params: IProxyParams): Promise<unknown[]> => {
      throw noChain;
    },
  );
  const isTestnet = /testnet|0xcd8690dc/.test(networkId);
  const backgroundApi = {
    serviceDApp: {
      dAppGetConnectedAccountsInfo: jest.fn().mockResolvedValue([connection]),
      getConnectedNetworks: async () => [
        {
          ...getPresetNetworks().find((network) => network.id === networkId),
          id: networkId,
          isTestnet,
        },
      ],
      openSignMessageModal: approve,
      openSignAndSendTransactionModal: approve,
    },
    serviceNetwork: { getNetwork: async () => ({ id: networkId, isTestnet }) },
    serviceAccountProfile: { sendProxyRequest },
    serviceValidator: {
      validateAddress: async ({ address: value }: { address: unknown }) =>
        typeof value === 'string' && /^(0x)?[0-9a-f]{40}$/i.test(value)
          ? 'valid'
          : 'invalid',
    },
  };
  const Provider = providers[chain];
  const provider = new Provider({ backgroundApi });
  const request: IJsBridgeMessagePayload = { origin: 'https://dapp.example' };
  // Invoke the DApp's dynamic method/parameter surface.
  const methods = provider as unknown as Record<
    string,
    (request: IJsBridgeMessagePayload, ...params: unknown[]) => Promise<unknown>
  >;
  const run = (method: string, ...params: unknown[]) =>
    methods[method].call(provider, request, ...params);
  // Refused before any confirm page is opened.
  const refusesWith = async (
    code: number,
    method: string,
    ...params: unknown[]
  ) => {
    await expect(run(method, ...params)).rejects.toMatchObject({ code });
    expect(approve).not.toHaveBeenCalled();
  };
  const refuses = (method: string, ...params: unknown[]) =>
    refusesWith(INVALID_PARAMS, method, ...params);
  const confirms = async (method: string, ...params: unknown[]) => {
    await expect(run(method, ...params)).rejects.toBe(approval);
    return approve.mock.calls[0][0];
  };
  return { approve, sendProxyRequest, run, refuses, refusesWith, confirms };
}

describe('Stellar signTransaction', () => {
  const signer = Keypair.random();
  const xdr = new TransactionBuilder(new Account(signer.publicKey(), '1000'), {
    fee: '100',
    networkPassphrase: Networks.PUBLIC,
  })
    .addOperation(
      Operation.payment({
        destination: Keypair.random().publicKey(),
        asset: Asset.native(),
        amount: '5000',
      }),
    )
    .setTimeout(300)
    .build()
    .toXDR();

  it.each([false, true])(
    'refuses the mainnet passphrase on a testnet connection, submit=%s',
    async (submit) => {
      const h = setup('stellar', signer.publicKey(), 'stellar--testnet');
      await h.refuses('stellar_signTransaction', {
        xdr,
        networkPassphrase: Networks.PUBLIC,
        submit,
      });
    },
  );

  it('refuses the testnet passphrase on a mainnet connection', async () => {
    const h = setup('stellar', signer.publicKey(), 'stellar--mainnet');
    await h.refuses('stellar_signTransaction', {
      xdr,
      networkPassphrase: Networks.TESTNET,
    });
  });

  it.each([Networks.TESTNET, undefined, ''])(
    'signs for the connected network when the dApp passes %p',
    async (networkPassphrase) => {
      const h = setup('stellar', signer.publicKey(), 'stellar--testnet');
      const sent = await h.confirms('stellar_signTransaction', {
        xdr,
        networkPassphrase,
      });
      expect(sent.networkId).toBe('stellar--testnet');
      expect(sent.encodedTx?.networkPassphrase).toBe(Networks.TESTNET);
    },
  );
});

describe('Tron signTransaction', () => {
  const NILE = 'tron--0xcd8690dc';
  const MAINNET = 'tron--0x2b6653dc';
  const MAINNET_HEAD = 89_078_673;
  const NILE_HEAD = 73_785_793;
  const owner = TronWeb.address.toHex(fixtures.tron.address);

  // A block id is the 8-byte height followed by 24 bytes of the block hash.
  const blockId = (chain: string, height: number) =>
    height.toString(16).padStart(16, '0') +
    createHash('sha256').update(`${chain}:${height}`).digest('hex').slice(16);

  // The wallet's nodes: each network answers for its own chain. A network
  // in `headOnly` has its head and returns no other block. `headAgeMs` is
  // how long ago the heads were made.
  const nodes =
    ({
      down = [] as string[],
      headOnly = [] as string[],
      headAgeMs = 0,
    } = {}) =>
    async ({ networkId, body }: IProxyParams) => {
      if (down.includes(networkId)) throw noChain;
      const [chain, head] =
        networkId === MAINNET
          ? (['mainnet', MAINNET_HEAD] as const)
          : (['nile', NILE_HEAD] as const);
      const [tag] = body[0].params.params;
      const heights: Record<string, number> = {
        latest: head,
        finalized: head - 18,
      };
      const height = heights[tag] ?? parseInt(tag, 16);
      if (height > head) return [null];
      if (tag !== 'latest' && headOnly.includes(networkId)) return [null];
      const madeAt =
        Math.floor((Date.now() - headAgeMs) / 1000) - (head - height) * 3;
      return [
        {
          number: `0x${height.toString(16)}`,
          hash: `0x${blockId(chain, height)}`,
          timestamp: `0x${madeAt.toString(16)}`,
        },
      ];
    };
  const asked = (h: ReturnType<typeof setup>) => [
    ...new Set(
      h.sendProxyRequest.mock.calls.map(([params]) => params.networkId),
    ),
  ];
  beforeEach(() => {
    mockRefusalLog.mockClear();
  });

  // As a node builds it: the transaction names the block it was built on.
  const referencing = (refBlockBytes: string, refBlockHash: string) => {
    const builtAt = Date.now();
    const transaction = {
      visible: false,
      raw_data: {
        ref_block_bytes: refBlockBytes,
        ref_block_hash: refBlockHash,
        expiration: builtAt + 60_000,
        timestamp: builtAt,
        contract: [
          {
            type: 'TransferContract',
            parameter: {
              type_url: 'type.googleapis.com/protocol.TransferContract',
              value: {
                owner_address: owner,
                to_address: owner,
                amount: 1_500_000,
              },
            },
          },
        ],
      },
    };
    const txPb = tronUtils.transaction.txJsonToPb(transaction);
    return {
      ...transaction,
      raw_data_hex: tronUtils.transaction
        .txPbToRawDataHex(txPb)
        .replace(/^0x/, ''),
      txID: tronUtils.transaction.txPbToTxID(txPb).replace(/^0x/, ''),
    };
  };
  const builtOn = (chain: string, height: number) => {
    const id = blockId(chain, height);
    return referencing(id.slice(12, 16), id.slice(16, 32));
  };
  // The latest Nile block whose height ends in the same two bytes as `height`.
  const nileBlockNumberedLike = (height: number) =>
    NILE_HEAD - ((((NILE_HEAD - height) % 65_536) + 65_536) % 65_536);

  it.each(['tron_signTransaction', 'eth_signTransaction'])(
    'refuses a mainnet transaction on a testnet connection, %s',
    async (method) => {
      const h = setup('tron', fixtures.tron.address, NILE);
      h.sendProxyRequest.mockImplementation(nodes());
      await h.refuses(method, builtOn('mainnet', MAINNET_HEAD - 19));
    },
  );

  it('confirms a testnet transaction untouched, asking mainnet alone', async () => {
    const h = setup('tron', fixtures.tron.address, NILE);
    h.sendProxyRequest.mockImplementation(nodes());
    const tx = builtOn('nile', NILE_HEAD - 19);
    const sent = await h.confirms('tron_signTransaction', tx);
    expect(sent.encodedTx).toBe(tx);
    expect(sent.networkId).toBe(NILE);
    expect(asked(h)).toEqual([MAINNET]);
  });

  it('refuses on a testnet connection when mainnet cannot be asked', async () => {
    const h = setup('tron', fixtures.tron.address, NILE);
    h.sendProxyRequest.mockImplementation(nodes({ down: [MAINNET] }));
    await h.refusesWith(
      RESOURCE_UNAVAILABLE,
      'tron_signTransaction',
      builtOn('nile', NILE_HEAD - 19),
    );
  });

  describe('a mainnet node that has its head but does not return the referenced block', () => {
    it('does not clear a mainnet transaction', async () => {
      const h = setup('tron', fixtures.tron.address, NILE);
      h.sendProxyRequest.mockImplementation(nodes({ headOnly: [MAINNET] }));
      await h.refusesWith(
        RESOURCE_UNAVAILABLE,
        'tron_signTransaction',
        builtOn('mainnet', MAINNET_HEAD - 19),
      );
      expect(asked(h)).toEqual([MAINNET, NILE]);
    });

    it('leaves a testnet transaction to the connected testnet', async () => {
      const h = setup('tron', fixtures.tron.address, NILE);
      h.sendProxyRequest.mockImplementation(nodes({ headOnly: [MAINNET] }));
      await h.confirms('tron_signTransaction', builtOn('nile', NILE_HEAD - 19));
      expect(asked(h)).toEqual([MAINNET, NILE]);
    });
  });

  describe('what a refusal leaves in the log', () => {
    it('is what mainnet said of a mainnet transaction', async () => {
      const h = setup('tron', fixtures.tron.address, NILE);
      h.sendProxyRequest.mockImplementation(nodes());
      await h.refuses(
        'tron_signTransaction',
        builtOn('mainnet', MAINNET_HEAD - 19),
      );
      expect(mockRefusalLog.mock.calls).toEqual([
        [{ origin: 'https://dapp.example', networkId: NILE, onMainnet: 'own' }],
      ]);
    });

    it('is what both chains said when neither clears the transaction', async () => {
      const h = setup('tron', fixtures.tron.address, NILE);
      h.sendProxyRequest.mockImplementation(nodes());
      await h.refusesWith(
        RESOURCE_UNAVAILABLE,
        'tron_signTransaction',
        builtOn('mainnet', MAINNET_HEAD + 5),
      );
      expect(mockRefusalLog.mock.calls).toEqual([
        [
          {
            origin: 'https://dapp.example',
            networkId: NILE,
            onMainnet: 'unseen',
            onConnected: 'foreign',
          },
        ],
      ]);
    });

    // Users export this log, and a node can repeat in its error what it was
    // sent: the entry says a lookup failed, not what the node said.
    it.each([
      [MAINNET, {}],
      [NILE, { onMainnet: 'unseen' }],
    ])(
      'is that %s could not be asked, without the node’s own words',
      async (down, said) => {
        const h = setup('tron', fixtures.tron.address, NILE);
        h.sendProxyRequest.mockImplementation(nodes({ down: [down] }));
        await h.refusesWith(
          RESOURCE_UNAVAILABLE,
          'tron_signTransaction',
          builtOn('nile', nileBlockNumberedLike(MAINNET_HEAD + 5)),
        );
        expect(mockRefusalLog.mock.calls).toEqual([
          [
            {
              origin: 'https://dapp.example',
              networkId: NILE,
              ...said,
              lookupFailed: true,
            },
          ],
        ]);
        expect(JSON.stringify(mockRefusalLog.mock.calls)).not.toContain(
          noChain.message,
        );
      },
    );

    it('is nothing for a transaction that is let through', async () => {
      const h = setup('tron', fixtures.tron.address, NILE);
      h.sendProxyRequest.mockImplementation(nodes());
      await h.confirms('tron_signTransaction', builtOn('nile', NILE_HEAD - 19));
      expect(mockRefusalLog).not.toHaveBeenCalled();
    });
  });

  it('does not clear a mainnet block a node hours behind has yet to see, by a clock as late', async () => {
    const LATE_MS = 2 * 60 * 60 * 1000;
    const h = setup('tron', fixtures.tron.address, NILE);
    const tx = builtOn('mainnet', MAINNET_HEAD + 2000);
    const deviceClock = jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.now() - LATE_MS);
    try {
      // The head is as old as the clock is late: by it, the head is fresh.
      h.sendProxyRequest.mockImplementation(nodes());
      await h.refusesWith(RESOURCE_UNAVAILABLE, 'tron_signTransaction', tx);
    } finally {
      deviceClock.mockRestore();
    }
    expect(asked(h)).toEqual([MAINNET, NILE]);
  });

  describe('a block near the head of the mainnet node, which may be on a fork', () => {
    it('does not clear a transaction built on the other fork', async () => {
      const h = setup('tron', fixtures.tron.address, NILE);
      h.sendProxyRequest.mockImplementation(nodes());
      await h.refusesWith(
        RESOURCE_UNAVAILABLE,
        'tron_signTransaction',
        builtOn('the winning mainnet fork', MAINNET_HEAD - 1),
      );
      expect(asked(h)).toEqual([MAINNET, NILE]);
    });

    it('leaves a testnet transaction to the connected testnet', async () => {
      const h = setup('tron', fixtures.tron.address, NILE);
      h.sendProxyRequest.mockImplementation(nodes());
      await h.confirms(
        'tron_signTransaction',
        builtOn('nile', nileBlockNumberedLike(MAINNET_HEAD - 1)),
      );
      expect(asked(h)).toEqual([MAINNET, NILE]);
    });
  });

  it('refuses a transaction that shows another expiration than it is signed with', async () => {
    // What it expires at decides whether mainnet is ruled out.
    const h = setup('tron', fixtures.tron.address, NILE);
    h.sendProxyRequest.mockImplementation(nodes());
    const tx = builtOn('mainnet', MAINNET_HEAD + 5);
    await h.refuses('tron_signTransaction', {
      ...tx,
      raw_data: { ...tx.raw_data, expiration: 1 },
    });
    expect(h.sendProxyRequest).not.toHaveBeenCalled();
  });

  describe('a block newer than the mainnet node has seen', () => {
    it('is confirmed when the connected testnet has it', async () => {
      const h = setup('tron', fixtures.tron.address, NILE);
      h.sendProxyRequest.mockImplementation(nodes());
      await h.confirms(
        'tron_signTransaction',
        builtOn('nile', nileBlockNumberedLike(MAINNET_HEAD + 5)),
      );
      expect(asked(h)).toEqual([MAINNET, NILE]);
    });

    it('is refused when it is not the connected testnet’s either', async () => {
      const h = setup('tron', fixtures.tron.address, NILE);
      h.sendProxyRequest.mockImplementation(nodes());
      await h.refusesWith(
        RESOURCE_UNAVAILABLE,
        'tron_signTransaction',
        builtOn('mainnet', MAINNET_HEAD + 5),
      );
    });

    it('is refused when the connected testnet cannot be asked', async () => {
      const h = setup('tron', fixtures.tron.address, NILE);
      h.sendProxyRequest.mockImplementation(nodes({ down: [NILE] }));
      await h.refusesWith(
        RESOURCE_UNAVAILABLE,
        'tron_signTransaction',
        builtOn('nile', nileBlockNumberedLike(MAINNET_HEAD + 5)),
      );
    });
  });

  it('refuses on a testnet connection a reference no chain accepts', async () => {
    const h = setup('tron', fixtures.tron.address, NILE);
    h.sendProxyRequest.mockImplementation(nodes());
    await h.refuses('tron_signTransaction', referencing('e1ba', '8183d792'));
    expect(h.sendProxyRequest).not.toHaveBeenCalled();
  });

  it('asks nothing of any chain on a mainnet connection', async () => {
    const h = setup('tron', fixtures.tron.address, MAINNET);
    await h.confirms(
      'tron_signTransaction',
      builtOn('mainnet', MAINNET_HEAD - 19),
    );
    expect(h.sendProxyRequest).not.toHaveBeenCalled();
  });

  it.each([
    [NILE, '0xcd8690dc'],
    [MAINNET, '0x2b6653dc'],
  ])(
    'tells the dApp the chain id of the connected network %s',
    async (id, chainId) => {
      const h = setup('tron', fixtures.tron.address, id);
      await expect(h.run('tron_chainId')).resolves.toBe(chainId);
    },
  );

  it.each([
    [NILE, 'https://nile.trongrid.io'],
    [MAINNET, 'https://api.trongrid.io'],
  ])('hands the dApp a node of the connected network %s', async (id, url) => {
    const h = setup('tron', fixtures.tron.address, id);
    await expect(h.run('tron_nodes')).resolves.toMatchObject({
      fullHost: url,
      fullNode: url,
      solidityNode: url,
      eventServer: url,
    });
  });
});

describe('EVM signTypedData', () => {
  const address = '0x52908400098527886E0F7030069857D2E4169EE7';
  const permit = (domain: Record<string, unknown>) =>
    JSON.stringify({
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          ...('chainId' in domain
            ? [{ name: 'chainId', type: 'uint256' }]
            : []),
          { name: 'verifyingContract', type: 'address' },
        ],
        Permit: [
          { name: 'owner', type: 'address' },
          { name: 'spender', type: 'address' },
          { name: 'value', type: 'uint256' },
        ],
      },
      primaryType: 'Permit',
      domain: {
        name: 'Token',
        verifyingContract: '0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC',
        ...domain,
      },
      message: {
        owner: address,
        spender: '0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB',
        value: '1',
      },
    });
  const methods = [
    'eth_signTypedData',
    'eth_signTypedData_v3',
    'eth_signTypedData_v4',
  ];

  it.each(methods)(
    'refuses a mainnet permit on a Sepolia connection, %s',
    async (method) => {
      const h = setup('evm', address, 'evm--11155111');
      await h.refuses(method, address, permit({ chainId: 1 }));
    },
  );

  it.each(methods)(
    'confirms a permit for the connected chain, %s',
    async (method) => {
      const h = setup('evm', address, 'evm--11155111');
      const typedData = permit({ chainId: '0xaa36a7' });
      const sent = await h.confirms(method, address, typedData);
      expect(sent.networkId).toBe('evm--11155111');
      expect(sent.unsignedMessage?.message).toBe(typedData);
    },
  );

  // A dApp may hand typed data over as an object too. The keyrings and the
  // confirm page read it as a JSON string.
  describe.each(methods)('typed data given as an object, %s', (method) => {
    const asObject = (domain: Record<string, unknown>) =>
      JSON.parse(permit(domain)) as Record<string, unknown>;

    it('is refused for another chain', async () => {
      const h = setup('evm', address, 'evm--11155111');
      await h.refuses(method, address, asObject({ chainId: 1 }));
    });

    it('is confirmed for the connected chain, as a JSON string', async () => {
      const typedData = asObject({ chainId: 11_155_111 });
      const h = setup('evm', address, 'evm--11155111');
      const { unsignedMessage } = await h.confirms(method, address, typedData);
      expect(unsignedMessage?.type).toBe(
        method === 'eth_signTypedData_v3' ? 'TYPED_DATA_V3' : 'TYPED_DATA_V4',
      );
      expect(typeof unsignedMessage?.message).toBe('string');
      expect(JSON.parse(unsignedMessage?.message as string)).toEqual(typedData);
    });

    it('is the same string whatever order the dApp built it in', async () => {
      const typedData = asObject({ chainId: 11_155_111 });
      const reversed = Object.fromEntries(
        Object.entries(typedData).toReversed(),
      );
      const sent = await Promise.all(
        [typedData, reversed].map((data) =>
          setup('evm', address, 'evm--11155111').confirms(
            method,
            address,
            data,
          ),
        ),
      );
      expect(sent[0].unsignedMessage?.message).toBe(
        sent[1].unsignedMessage?.message,
      );
    });
  });

  // eth_signTypedData takes the address and the data in either order.
  it.each([
    ['a JSON string', permit],
    [
      'an object',
      (domain: Record<string, unknown>): unknown => JSON.parse(permit(domain)),
    ],
  ])(
    'checks typed data given before the address, as %s',
    async (_form, make) => {
      const refused = setup('evm', address, 'evm--11155111');
      await refused.refuses('eth_signTypedData', make({ chainId: 1 }), address);
      const confirmed = setup('evm', address, 'evm--11155111');
      const { unsignedMessage } = await confirmed.confirms(
        'eth_signTypedData',
        make({ chainId: 11_155_111 }),
        address,
      );
      expect(unsignedMessage?.type).toBe('TYPED_DATA_V4');
    },
  );

  it('still reads a list of fields as the first version of typed data', async () => {
    const h = setup('evm', address, 'evm--11155111');
    const fields = [{ type: 'string', name: 'Message', value: 'Hi' }];
    const { unsignedMessage } = await h.confirms(
      'eth_signTypedData',
      fields,
      address,
    );
    expect(unsignedMessage?.type).toBe('TYPED_DATA_V1');
    expect(JSON.parse(unsignedMessage?.message as string)).toEqual(fields);
  });

  it.each(methods)(
    'confirms typed data that names no chain, %s',
    async (method) => {
      const h = setup('evm', address, 'evm--11155111');
      await h.confirms(method, address, permit({}));
    },
  );
});

describe('Conflux signTypedData', () => {
  const address = conflux.address.encodeCfxAddress(
    '0x1a2f80341409639ea6a35bbcab8299066109aa55',
    1029,
  );
  const typedData = (chainId: number) =>
    JSON.stringify({
      types: {
        CIP23Domain: [
          { name: 'name', type: 'string' },
          { name: 'chainId', type: 'uint256' },
        ],
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'chainId', type: 'uint256' },
        ],
        Test: [{ name: 'value', type: 'uint256' }],
      },
      primaryType: 'Test',
      domain: { name: 'Test', chainId },
      message: { value: '1' },
    });

  it('refuses typed data for another chain', async () => {
    const h = setup('cfx', address, 'cfx--1029');
    await h.refuses('cfx_signTypedData_v4', address, typedData(1));
  });

  it('confirms typed data for the connected chain', async () => {
    const h = setup('cfx', address, 'cfx--1029');
    await h.confirms('cfx_signTypedData_v4', address, typedData(1029));
  });

  it('checks typed data given as an object, and confirms it as a JSON string', async () => {
    const asObject = (chainId: number) =>
      JSON.parse(typedData(chainId)) as Record<string, unknown>;
    const refused = setup('cfx', address, 'cfx--1029');
    await refused.refuses('cfx_signTypedData_v4', address, asObject(1));
    const confirmed = setup('cfx', address, 'cfx--1029');
    const { unsignedMessage } = await confirmed.confirms(
      'cfx_signTypedData_v4',
      address,
      asObject(1029),
    );
    expect(typeof unsignedMessage?.message).toBe('string');
    expect(JSON.parse(unsignedMessage?.message as string)).toEqual(
      asObject(1029),
    );
  });
});
