import { Address, beginCell } from '@ton/core';
import TonWeb from 'tonweb';

jest.mock('../dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => () => undefined,
  backgroundMethod:
    () => (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) =>
      descriptor,
  toastIfError:
    () => (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: {
    intl: {
      formatMessage: ({ id }: { id: string }) => id,
    },
    onLocaleChange: () => undefined,
  },
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: unknown;

    constructor({ backgroundApi }: { backgroundApi: unknown }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

const mockGetVault = jest.fn();
jest.mock('../vaults/factory', () => ({
  vaultFactory: {
    getVault: (...args: unknown[]): unknown => mockGetVault(...args),
  },
}));

jest.mock('../states/jotai/atoms/prime', () => ({
  primePersistAtom: {
    get: jest.fn(),
  },
}));

jest.mock('../states/jotai/atoms/devSettings', () => ({
  getDevSettingsNewConfirmLayout: (devSettings: {
    enabled?: boolean;
    settings?: { legacyConfirmLayout?: boolean };
  }) => !(devSettings.enabled && devSettings.settings?.legacyConfirmLayout),
  devSettingsPersistAtom: {
    get: jest.fn(async () => ({ enabled: false, settings: {} })),
  },
}));

// eslint-disable-next-line import-js/order, import/first
import type { IEncodedTx, IUnsignedTxPro } from '@onekeyhq/core/src/types';
// eslint-disable-next-line import-js/order, import/first
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
// eslint-disable-next-line import-js/order, import/first
import type { ISendSelectedFeeInfo } from '@onekeyhq/shared/types/fee';
// eslint-disable-next-line import-js/order, import/first
import { ENFTType } from '@onekeyhq/shared/types/nft';
// eslint-disable-next-line import-js/order, import/first
import {
  EParseTxComponentRole,
  EParseTxComponentType,
  EParseTxType,
  ETransferDirection,
  type IDisplayComponent,
  type IDisplayComponentAddress,
  type IDisplayComponentApprove,
  type IDisplayComponentNFT,
  type IDisplayComponentSimulation,
  type IParseTransactionResp,
} from '@onekeyhq/shared/types/signatureConfirm';
// eslint-disable-next-line import-js/order, import/first
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
// eslint-disable-next-line import-js/order, import/first
import {
  EApproveType,
  EDecodedTxActionType,
  EDecodedTxStatus,
  type IDecodedTx,
} from '@onekeyhq/shared/types/tx';
// eslint-disable-next-line import-js/order, import/first
import { primePersistAtom } from '../states/jotai/atoms/prime';
// eslint-disable-next-line import-js/order, import/first
import ServiceSignatureConfirm from './ServiceSignatureConfirm';

const networkId = 'evm--56';
const accountId = 'account-id';
const accountAddress = '0xaccount';
const contractAddress = '0xcontract';
// EIP-55 reference vectors.
const evmLowerAddress = '0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed';
const evmChecksumAddress = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const evmLowerSpender = '0xfb6916095ca1df60bb79ce92ce3ea74c37c5d359';
const evmChecksumSpender = '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359';

function buildParsedTx({
  components,
  alerts = [],
}: {
  components: IDisplayComponent[];
  alerts?: string[];
}): IParseTransactionResp {
  return {
    accountAddress,
    parsedTx: {
      to: {
        address: contractAddress,
        name: null,
        labels: null,
        isContract: true,
        riskLevel: 0,
      },
      data: {
        name: 'stake',
        args: [],
        textSignature: 'stake()',
        hexSignature: '0x12345678',
      },
    },
    display: {
      title: 'Server display',
      components,
      alerts,
    },
    type: EParseTxType.Unknown,
  };
}

function buildLocalDecodedTx(): IDecodedTx {
  return {
    txid: '',
    owner: accountAddress,
    signer: accountAddress,
    nonce: 0,
    actions: [
      {
        type: EDecodedTxActionType.UNKNOWN,
        unknownAction: {
          from: accountAddress,
          to: contractAddress,
        },
      },
    ],
    status: EDecodedTxStatus.Pending,
    networkId,
    accountId,
    extraInfo: null,
  };
}

function buildUnsignedTx(tags: string[] = []): IUnsignedTxPro {
  return {
    encodedTx: {},
    stakingInfo: {
      protocol: 'Bitway',
      label: EEarnLabels.Stake,
      tags,
    },
  };
}

function buildService(parsedTx: IParseTransactionResp) {
  const backgroundApi = {
    serviceNetwork: {
      isCustomNetwork: jest.fn().mockResolvedValue(false),
      getVaultSettings: jest.fn().mockResolvedValue({ isUtxo: false }),
    },
  };
  const service = new ServiceSignatureConfirm({ backgroundApi });
  jest.spyOn(service, 'parseTransaction').mockResolvedValue(parsedTx);
  mockGetVault.mockResolvedValue({
    buildDecodedTx: jest.fn().mockResolvedValue(buildLocalDecodedTx()),
  });
  return service;
}

function mockActivePrimePersist() {
  (primePersistAtom.get as jest.Mock).mockResolvedValue({
    isLoggedIn: true,
    isLoggedInOnServer: true,
    primeSubscription: { isActive: true },
  });
}

function buildTransactionSecurityService(
  post: jest.Mock,
  { isCustomNetwork = false }: { isCustomNetwork?: boolean } = {},
) {
  mockActivePrimePersist();
  const backgroundApi = {
    serviceNetwork: {
      isCustomNetwork: jest.fn().mockResolvedValue(isCustomNetwork),
    },
    serviceAccount: {
      getAccountAddressForApi: jest.fn().mockResolvedValue(accountAddress),
    },
    serviceAccountProfile: {
      _getWalletTypeHeader: jest
        .fn()
        .mockResolvedValue({ 'X-Wallet-Type': 'hd' }),
    },
  };
  const service = new ServiceSignatureConfirm({ backgroundApi });
  Object.assign(service, {
    getClient: jest.fn().mockResolvedValue({ post }),
    getOneKeyIdAuthHeaders: jest.fn().mockResolvedValue({
      'X-Onekey-Request-Token': 'prime-token',
    }),
  });
  mockGetVault.mockResolvedValue({
    buildParseTransactionParams: jest.fn(async ({ encodedTx }) => ({
      encodedTx,
    })),
  });
  return service;
}

describe('ServiceSignatureConfirm.buildDecodedTx', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('accepts only an explicit revocation review for a delegation transaction', async () => {
    const response = buildParsedTx({
      components: [
        {
          type: EParseTxComponentType.Network,
          networkId: 'evm--1',
          label: 'Wrong network',
        },
        {
          type: EParseTxComponentType.Address,
          address: '0xother',
          label: 'Wrong owner',
          tags: [],
        },
        {
          type: EParseTxComponentType.Default,
          label: 'Description',
          value: 'Cancel EIP-7702 delegation',
        },
      ],
      alerts: ['Review risk'],
    });
    const params = {
      networkId,
      accountId,
      accountAddress,
      unsignedTx: {
        encodedTx: {},
        revokeDelegation: { delegateAddress: contractAddress, title: 'Revoke' },
      },
    };
    await expect(
      buildService(response).buildDecodedTx(params),
    ).rejects.toMatchObject({
      key: 'feedback.failed_to_parse_transaction',
    });
    const decodedTx = await buildService({
      ...response,
      type: EParseTxType.RevokeDelegation,
    }).buildDecodedTx(params);
    expect(decodedTx.txDisplay).toMatchObject({
      title: 'Revoke',
      alerts: ['Review risk'],
      components: [
        { type: EParseTxComponentType.Network, networkId },
        { type: EParseTxComponentType.Address, address: accountAddress },
        { type: EParseTxComponentType.Address, address: contractAddress },
        {
          type: EParseTxComponentType.Default,
          label: 'Description',
          value: 'Cancel EIP-7702 delegation',
        },
      ],
    });
  });

  it('keeps Starknet privacy metadata out of both confirmation and direct remote parsing', async () => {
    const service = buildService(buildParsedTx({ components: [] }));
    const remoteParser = jest.spyOn(service, 'parseTransaction');
    const network = 'starknet--mainnet';
    const privateTx: IUnsignedTxPro = {
      encodedTx: {
        privacy: { kind: 'transfer', amount: '42', recipient: '0x2' },
      } as IEncodedTx,
    };
    await service.buildDecodedTxs({
      accountId,
      networkId: network,
      accountAddress,
      unsignedTxs: [privateTx],
    });
    expect(remoteParser).not.toHaveBeenCalled();
    await service.buildDecodedTxs({
      accountId,
      networkId: network,
      accountAddress,
      unsignedTxs: [{ encodedTx: {} }],
    });
    expect(remoteParser).toHaveBeenCalledTimes(1);
    remoteParser.mockRestore();
    await expect(
      service.parseTransaction({
        accountId,
        networkId: network,
        accountAddress,
        encodedTx: privateTx.encodedTx,
      }),
    ).rejects.toThrow('Privacy transactions must be reviewed locally');
  });

  it.each(['xmr--0', 'zec--0'])(
    '%s uses only verified local payment details and fees',
    async (privacyNetworkId) => {
      const post = jest.fn();
      const backgroundApi = {
        serviceNetwork: {
          isCustomNetwork: jest.fn(async () => false),
          getVaultSettings: jest.fn(async () => ({ isUtxo: false })),
        },
      };
      const service = new ServiceSignatureConfirm({ backgroundApi });
      const remoteParser = jest
        .spyOn(service, 'parseTransaction')
        .mockResolvedValue(
          buildParsedTx({
            components: [
              {
                type: EParseTxComponentType.Address,
                label: 'Unverified recipient',
                address: 'recipient-B',
                tags: [],
              },
            ],
          }),
        );
      const localDecodedTx: IDecodedTx = {
        ...buildLocalDecodedTx(),
        networkId: privacyNetworkId,
        totalFeeInNative: '0.0001',
        actions: [
          {
            type: EDecodedTxActionType.ASSET_TRANSFER,
            assetTransfer: {
              from: accountAddress,
              to: 'recipient-A',
              sends: [
                {
                  from: accountAddress,
                  to: 'recipient-A',
                  amount: '9007199254.740993',
                  icon: '',
                  name: 'Synthetic native token',
                  symbol: 'TEST',
                  tokenIdOnNetwork: '',
                  isNative: true,
                  isNFT: false,
                },
              ],
              receives: [],
            },
          },
        ],
      };
      mockGetVault.mockResolvedValue({
        buildDecodedTx: jest.fn(async () => localDecodedTx),
      });
      Object.assign(service, { getClient: jest.fn(async () => ({ post })) });
      const feeInfo: ISendSelectedFeeInfo = {
        feeInfo: {
          common: {
            feeDecimals: 12,
            feeSymbol: 'TEST',
            nativeDecimals: 12,
            nativeSymbol: 'TEST',
          },
        },
        total: '1',
        totalNative: '1',
        totalNativeForDisplay: '1',
        totalFiat: '1',
        totalFiatForDisplay: '1',
      };
      const [decodedTx] = await service.buildDecodedTxs({
        networkId: privacyNetworkId,
        accountId,
        accountAddress,
        unsignedTxs: [buildUnsignedTx()],
        feeInfo,
        transferPayload: {
          isPrivateSend: true,
          isMaxSend: false,
          isNFT: false,
          originalRecipient: 'recipient-B',
          amountToSend: '2',
        },
      });
      expect(remoteParser).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
      expect(decodedTx.totalFeeInNative).toBe('0.0001');
      expect(decodedTx.isLocalParsed).toBe(true);
      expect(decodedTx.txDisplay?.title).toBe('global.send');
      expect(decodedTx.txDisplay?.components).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: EParseTxComponentType.InternalAssets,
            amountParsed: '9007199254.740993',
          }),
        ]),
      );
      const addressComponents = decodedTx.txDisplay?.components.filter(
        (component) => component.type === EParseTxComponentType.Address,
      );
      expect(addressComponents).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ address: 'recipient-A' }),
        ]),
      );
      expect(addressComponents).not.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ address: 'recipient-B' }),
        ]),
      );
      expect(decodedTx.actions[0].assetTransfer?.sends[0].amount).toBe(
        '9007199254.740993',
      );
    },
  );

  it.each(['xmr--0', 'zec--0'])(
    '%s blocks the public remote parser before reading or posting the proposal',
    async (privacyNetworkId) => {
      const service = new ServiceSignatureConfirm({
        backgroundApi: {},
      });
      const post = jest.fn();
      Object.assign(service, { getClient: jest.fn(async () => ({ post })) });
      await expect(
        service.parseTransaction({
          networkId: privacyNetworkId,
          accountId,
          encodedTx: {},
        }),
      ).rejects.toThrow('Privacy transactions must be reviewed locally');
      expect(mockGetVault).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
    },
  );

  it('keeps TON payload-derived transfer facts while retaining server risks', async () => {
    const recipient = Address.parse(`0:${'22'.repeat(32)}`).toString({
      bounceable: false,
    });
    const forged = Address.parse(`0:${'33'.repeat(32)}`).toString({
      bounceable: false,
    });
    const risk = {
      value: 'Risky address',
      displayType: 'critical',
    } as IDisplayComponentAddress['tags'][number];
    const parsedTx = buildParsedTx({
      components: [
        {
          type: EParseTxComponentType.Address,
          label: 'Recipient',
          address: forged,
          role: EParseTxComponentRole.SwapReceiver,
          tags: [risk],
        },
        {
          type: EParseTxComponentType.Address,
          label: 'Recipient',
          address: Address.parse(recipient).toString({ bounceable: true }),
          tags: [risk],
        },
        { type: EParseTxComponentType.Default, label: 'Amount', value: '999' },
      ],
      alerts: ['Server risk alert'],
    });
    const service = buildService(parsedTx);
    const local = buildLocalDecodedTx();
    local.networkId = 'ton--mainnet';
    local.actions = [
      {
        type: EDecodedTxActionType.ASSET_TRANSFER,
        assetTransfer: {
          from: accountAddress,
          to: recipient,
          receives: [],
          sends: [
            {
              from: accountAddress,
              to: recipient,
              amount: '1.5',
              name: 'Jetton',
              symbol: 'JETTON',
              icon: '',
              isNative: false,
              tokenIdOnNetwork: `0:${'44'.repeat(32)}`,
            },
            {
              from: accountAddress,
              to: Address.parse(`0:${'44'.repeat(32)}`).toString({
                bounceable: false,
              }),
              amount: '10',
              name: 'Toncoin',
              symbol: 'TON',
              icon: '',
              isNative: true,
              tokenIdOnNetwork: '',
            },
          ],
        },
      },
    ];
    mockGetVault.mockResolvedValue({
      buildDecodedTx: jest.fn().mockResolvedValue(local),
    });
    const decoded = await service.buildDecodedTx({
      networkId: 'ton--mainnet',
      accountId,
      accountAddress,
      unsignedTx: { encodedTx: {} },
    });
    expect(decoded.isLocalParsed).toBe(true);
    expect(decoded.hasServerSecurityAnalysis).toBe(true);
    expect(decoded.txDisplay?.alerts).toEqual(['Server risk alert']);
    expect(decoded.txDisplay?.components).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: EParseTxComponentType.InternalAssets,
          symbol: 'JETTON',
          amountParsed: '1.5',
        }),
        expect.objectContaining({
          type: EParseTxComponentType.InternalAssets,
          symbol: 'TON',
          amountParsed: '10',
        }),
      ]),
    );
    expect(decoded.txDisplay?.components).toContainEqual(
      expect.objectContaining({ address: recipient, tags: [risk] }),
    );
    expect(decoded.txDisplay?.components).not.toContainEqual(
      expect.objectContaining({ address: forged, label: 'Recipient' }),
    );
    expect(decoded.txDisplay?.components).not.toContainEqual(
      expect.objectContaining({ label: 'Amount', value: '999' }),
    );
    expect(decoded.txDisplay?.components).toContainEqual(
      expect.objectContaining({
        address: forged,
        label: 'global.address',
        role: undefined,
        tags: [risk],
      }),
    );
  });

  it('shows every native outflow when a TON batch mixes a transfer and an unknown call', async () => {
    const { default: TonVault } = await import('../vaults/impls/ton/Vault');
    const from = Address.parse(`0:${'11'.repeat(32)}`).toString({
      bounceable: false,
    });
    const recipient = Address.parse(`0:${'22'.repeat(32)}`).toString({
      bounceable: false,
    });
    const contract = Address.parse(`0:${'33'.repeat(32)}`).toString({
      bounceable: false,
    });
    const service = buildService(
      buildParsedTx({
        components: [
          {
            type: EParseTxComponentType.Default,
            label: 'Server amount',
            value: '100.001',
          },
        ],
        alerts: ['Server risk alert'],
      }),
    );
    const vault = Object.create(TonVault.prototype) as InstanceType<
      typeof TonVault
    >;
    vault.networkId = 'ton--mainnet';
    vault.accountId = accountId;
    vault.getAccountAddress = jest.fn().mockResolvedValue(from);
    vault.getNetwork = jest
      .fn()
      .mockResolvedValue({ id: vault.networkId, decimals: 9, symbol: 'TON' });
    vault.backgroundApi = service.backgroundApi;
    vault.backgroundApi.serviceToken = {
      getToken: jest.fn().mockResolvedValue(null),
    } as unknown as typeof vault.backgroundApi.serviceToken;
    mockGetVault.mockResolvedValue(vault);
    const decoded = await service.buildDecodedTx({
      networkId: vault.networkId,
      accountId,
      accountAddress: from,
      unsignedTx: {
        encodedTx: {
          from,
          messages: [
            { address: recipient, amount: '1000000' },
            {
              address: contract,
              amount: '100000000000',
              payload: beginCell()
                .storeUint(0x12_34_56_78, 32)
                .endCell()
                .toBoc()
                .toString('base64'),
            },
          ],
        },
      },
    });
    expect(decoded.isLocalParsed).toBe(true);
    expect(decoded.txDisplay?.alerts).toEqual(['Server risk alert']);
    expect(
      decoded.txDisplay?.components.filter(
        (component) => component.type === EParseTxComponentType.InternalAssets,
      ),
    ).toEqual([
      expect.objectContaining({ symbol: 'TON', amountParsed: '0.001' }),
      expect.objectContaining({ symbol: 'TON', amountParsed: '100' }),
    ]);
    expect(decoded.actions).toContainEqual(
      expect.objectContaining({ type: EDecodedTxActionType.UNKNOWN }),
    );
  });

  it.each([
    { forwardAsRef: false, includeNft: false },
    { forwardAsRef: true, includeNft: false },
    { forwardAsRef: true, includeNft: true },
  ])(
    'keeps verified Jetton outflows and unknown effects, forward as ref: $forwardAsRef, NFT: $includeNft',
    async ({ forwardAsRef, includeNft }) => {
      const { default: TonVault } = await import('../vaults/impls/ton/Vault');
      const { encodeDecodedJetton } =
        await import('../vaults/impls/ton/sdkTon/payload');
      const from = `0:${'11'.repeat(32)}`;
      const recipient = `0:${'22'.repeat(32)}`;
      const wallet = `0:${'44'.repeat(32)}`;
      const master = `0:${'55'.repeat(32)}`;
      const friendlyFrom = Address.parse(from).toString({ bounceable: false });
      const friendlyRecipient = Address.parse(recipient).toString({
        bounceable: false,
      });
      const friendlyWallet = Address.parse(wallet).toString({
        bounceable: false,
      });
      const nftOwner = Address.parse(`0:${'66'.repeat(32)}`).toString({
        bounceable: false,
      });
      const nftItem = Address.parse(`0:${'77'.repeat(32)}`).toString({
        bounceable: false,
      });
      const forgedRecipient = Address.parse(`0:${'88'.repeat(32)}`).toString({
        bounceable: false,
      });
      const nft: IDisplayComponentNFT = {
        type: EParseTxComponentType.NFT,
        label: 'NFT',
        nft: {
          amount: '1',
          collectionAddress: nftItem,
          collectionName: 'Collection',
          collectionSymbol: 'NFT',
          collectionType: ENFTType.ERC721,
          itemId: '1',
        },
        networkId: 'ton--mainnet',
        amount: '1',
        showNetwork: true,
      };
      const extraComponents: IDisplayComponent[] = includeNft
        ? [
            nft,
            {
              type: EParseTxComponentType.Address,
              label: 'NFT owner',
              address: nftOwner,
              tags: [],
            },
            {
              type: EParseTxComponentType.Address,
              label: 'Forged Jetton recipient',
              role: EParseTxComponentRole.SwapReceiver,
              address: forgedRecipient,
              tags: [],
              highlight: true,
            },
            {
              type: EParseTxComponentType.Token,
              label: 'Forged Jetton amount',
              token: {
                info: {
                  address: Address.parse(master).toString({ bounceable: true }),
                  decimals: 6,
                  symbol: 'JETTON',
                  name: 'Jetton',
                  isNative: false,
                },
                balance: '0',
                balanceParsed: '0',
                fiatValue: '0',
                price: 0,
              },
              amount: '999000000',
              amountParsed: '999',
              networkId: 'ton--mainnet',
              showNetwork: false,
            },
            {
              type: EParseTxComponentType.Token,
              label: 'Attached TON',
              token: {
                info: {
                  address: '',
                  decimals: 9,
                  symbol: 'TON',
                  name: 'Toncoin',
                  isNative: true,
                },
                balance: '0',
                balanceParsed: '0',
                fiatValue: '0',
                price: 0,
              },
              amount: '50000000',
              amountParsed: '0.05',
              networkId: 'ton--mainnet',
              showNetwork: false,
            },
            {
              type: EParseTxComponentType.Simulation,
              label: 'Simulation',
              assets: [nft],
            },
          ]
        : [];
      const service = buildService(
        buildParsedTx({
          components: [
            {
              type: EParseTxComponentType.InternalAssets,
              label: 'Server token amount',
              name: 'Jetton',
              icon: '',
              symbol: 'JETTON',
              amount: '1500000',
              amountParsed: '1.5',
            },
            {
              type: EParseTxComponentType.Address,
              label: 'Server recipient',
              address: friendlyRecipient,
              tags: [],
            },
            {
              type: EParseTxComponentType.Default,
              label: 'Server amount',
              value: '999',
            },
            ...extraComponents,
          ],
          alerts: ['Server risk alert'],
        }),
      );
      const vault = Object.create(TonVault.prototype) as InstanceType<
        typeof TonVault
      >;
      vault.networkId = 'ton--mainnet';
      vault.accountId = accountId;
      vault.getAccountAddress = jest.fn().mockResolvedValue(friendlyFrom);
      vault.getNetwork = jest
        .fn()
        .mockResolvedValue({ id: vault.networkId, decimals: 9, symbol: 'TON' });
      vault.backgroundApi = service.backgroundApi;
      vault.backgroundApi.serviceToken = {
        getToken: jest.fn(
          async ({ tokenIdOnNetwork }: { tokenIdOnNetwork: string }) => ({
            address: tokenIdOnNetwork,
            decimals: tokenIdOnNetwork ? 6 : 9,
            symbol: tokenIdOnNetwork ? 'JETTON' : 'TON',
            name: tokenIdOnNetwork ? 'Jetton' : 'Toncoin',
            isNative: !tokenIdOnNetwork,
          }),
        ),
      } as unknown as typeof vault.backgroundApi.serviceToken;
      const getData = jest
        .spyOn(TonWeb.token.jetton.JettonWallet.prototype, 'getData')
        .mockResolvedValue({
          balance: new TonWeb.utils.BN(1_500_000),
          ownerAddress: new TonWeb.Address(from),
          jettonMinterAddress: new TonWeb.Address(master),
          tokenWalletCode: new TonWeb.boc.Cell(),
        });
      const getWalletAddress = jest
        .spyOn(
          TonWeb.token.jetton.JettonMinter.prototype,
          'getJettonWalletAddress',
        )
        .mockResolvedValue(new TonWeb.Address(wallet));
      mockGetVault.mockResolvedValue(vault);
      const parseTransaction = jest.spyOn(service, 'parseTransaction');
      const payload = encodeDecodedJetton(
        {
          queryId: '0',
          amount: '1500000',
          toAddress: recipient,
          responseAddress: from,
          forwardAmount: '1',
          forwardPayload: beginCell().storeUint(0x12_34_56_78, 32).endCell(),
        },
        forwardAsRef,
      )
        .toBoc()
        .toString('base64');
      const unsignedTx = {
        encodedTx: {
          from: friendlyFrom,
          messages: [
            { address: friendlyWallet, amount: '10000000000', payload },
          ],
        },
      };
      if (includeNft) {
        unsignedTx.encodedTx.messages.push({
          address: nftItem,
          amount: '50000000',
          payload: beginCell()
            .storeUint(0x5f_cc_3d_14, 32)
            .storeUint(0, 64)
            .storeAddress(Address.parse(nftOwner))
            .storeAddress(Address.parse(from))
            .storeBit(false)
            .storeCoins(0)
            .storeBit(false)
            .endCell()
            .toBoc()
            .toString('base64'),
        });
      }
      const decoded = await service.buildDecodedTx({
        networkId: vault.networkId,
        accountId,
        accountAddress: friendlyFrom,
        unsignedTx,
      });
      expect(getData).toHaveBeenCalledTimes(1);
      expect(getWalletAddress).toHaveBeenCalledTimes(1);
      expect(decoded.isLocalParsed).toBe(true);
      expect(decoded.hasServerSecurityAnalysis).toBe(true);
      expect(decoded.txDisplay?.alerts).toEqual(['Server risk alert']);
      expect(decoded.actions).toContainEqual(
        expect.objectContaining({ type: EDecodedTxActionType.UNKNOWN }),
      );
      expect(
        decoded.txDisplay?.components.filter(
          (component) =>
            component.type === EParseTxComponentType.InternalAssets,
        ),
      ).toEqual([
        expect.objectContaining({ symbol: 'JETTON', amountParsed: '1.5' }),
        expect.objectContaining({ symbol: 'TON', amountParsed: '10' }),
        ...(includeNft
          ? [expect.objectContaining({ symbol: 'TON', amountParsed: '0.05' })]
          : []),
      ]);
      expect(decoded.txDisplay?.components).toContainEqual(
        expect.objectContaining({ address: friendlyRecipient }),
      );
      expect(decoded.txDisplay?.components).toContainEqual(
        expect.objectContaining({
          type: EParseTxComponentType.Address,
          label: 'sig.interact_contract_label',
          address: friendlyWallet,
        }),
      );
      expect(decoded.txDisplay?.components).not.toContainEqual(
        expect.objectContaining({ value: '999' }),
      );
      expect(unsignedTx.encodedTx.messages[0].payload).toBe(payload);
      expect(parseTransaction).toHaveBeenCalledTimes(1);
      if (includeNft) {
        expect(decoded.txDisplay?.components).toContainEqual(nft);
        expect(decoded.txDisplay?.components).toContainEqual(
          expect.objectContaining({ address: nftOwner, label: 'global.to' }),
        );
        expect(decoded.txDisplay?.components).toContainEqual({
          type: EParseTxComponentType.Simulation,
          label: 'Simulation',
          assets: [nft],
        });
        expect(decoded.txDisplay?.components).not.toContainEqual(
          expect.objectContaining({
            type: EParseTxComponentType.Token,
            amountParsed: '999',
          }),
        );
        expect(decoded.txDisplay?.components).not.toContainEqual(
          expect.objectContaining({
            address: forgedRecipient,
            role: EParseTxComponentRole.SwapReceiver,
          }),
        );
        expect(decoded.txDisplay?.components).toContainEqual(
          expect.objectContaining({
            address: forgedRecipient,
            label: 'global.address',
            highlight: false,
          }),
        );
      }
    },
  );

  it.each([
    { amount: '0', serverUnavailable: false },
    { amount: '50000000', serverUnavailable: false },
    { amount: '50000000', serverUnavailable: true },
  ])(
    'keeps available server NFT effects with attached TON $amount, server unavailable: $serverUnavailable',
    async ({ amount, serverUnavailable }) => {
      const { default: TonVault } = await import('../vaults/impls/ton/Vault');
      const from = Address.parse(`0:${'11'.repeat(32)}`).toString({
        bounceable: false,
      });
      const owner = Address.parse(`0:${'22'.repeat(32)}`).toString({
        bounceable: false,
      });
      const item = Address.parse(`0:${'33'.repeat(32)}`).toString({
        bounceable: false,
      });
      const nft = {
        type: EParseTxComponentType.NFT,
        label: 'NFT',
        nft: {
          amount: '1',
          collectionAddress: item,
          collectionName: 'Collection',
          collectionSymbol: 'NFT',
          collectionType: ENFTType.ERC721,
          itemId: '1',
        },
        networkId: 'ton--mainnet',
        amount: '1',
        showNetwork: true,
      } as const;
      const simulation = {
        type: EParseTxComponentType.Simulation,
        label: 'Simulation',
        assets: [nft],
      } as const;
      const parsedTx = buildParsedTx({
        components: [
          nft,
          {
            type: EParseTxComponentType.Address,
            label: 'New owner',
            address: owner,
            tags: [{ value: 'Risky owner', displayType: 'critical' }],
          },
          { ...simulation, assets: [nft] },
          {
            type: EParseTxComponentType.Token,
            label: 'Native amount',
            token: {
              info: {
                address: '',
                decimals: 9,
                symbol: 'TON',
                name: 'Toncoin',
                isNative: true,
              },
              balance: '0',
              balanceParsed: '0',
              fiatValue: '0',
              price: 0,
            },
            amount,
            amountParsed: amount === '0' ? '0' : '0.05',
            networkId: 'ton--mainnet',
            showNetwork: false,
          },
        ],
        alerts: ['Server risk alert'],
      });
      const service = buildService(parsedTx);
      const parseTransaction = jest.spyOn(service, 'parseTransaction');
      if (serverUnavailable) {
        parseTransaction.mockRejectedValue(new Error('Parser unavailable'));
        jest.spyOn(console, 'log').mockImplementation(() => undefined);
      }
      const vault = Object.create(TonVault.prototype) as InstanceType<
        typeof TonVault
      >;
      vault.networkId = 'ton--mainnet';
      vault.accountId = accountId;
      vault.getAccountAddress = jest.fn().mockResolvedValue(from);
      vault.getNetwork = jest
        .fn()
        .mockResolvedValue({ id: vault.networkId, decimals: 9, symbol: 'TON' });
      vault.backgroundApi = service.backgroundApi;
      vault.backgroundApi.serviceToken = {
        getToken: jest.fn().mockResolvedValue(null),
      } as unknown as typeof vault.backgroundApi.serviceToken;
      mockGetVault.mockResolvedValue(vault);
      const payload = beginCell()
        .storeUint(0x5f_cc_3d_14, 32)
        .storeUint(0, 64)
        .storeAddress(Address.parse(owner))
        .storeAddress(Address.parse(from))
        .storeBit(false)
        .storeCoins(0)
        .storeBit(false)
        .endCell()
        .toBoc()
        .toString('base64');
      const unsignedTx = {
        encodedTx: { from, messages: [{ address: item, amount, payload }] },
      };
      const decoded = await service.buildDecodedTx({
        networkId: vault.networkId,
        accountId,
        accountAddress: from,
        unsignedTx,
      });
      const components = decoded.txDisplay?.components ?? [];
      if (serverUnavailable) {
        expect(components).not.toContainEqual(nft);
        expect(components).not.toContainEqual(
          expect.objectContaining({ type: EParseTxComponentType.Simulation }),
        );
        expect(decoded.hasServerSecurityAnalysis).not.toBe(true);
      } else {
        expect(components).toContainEqual(nft);
        expect(components).toContainEqual(
          expect.objectContaining({
            address: owner,
            tags: [{ value: 'Risky owner', displayType: 'critical' }],
          }),
        );
        expect(components).toContainEqual({ ...simulation, assets: [nft] });
        expect(decoded.txDisplay?.alerts).toEqual(['Server risk alert']);
      }
      expect(parseTransaction).toHaveBeenCalledTimes(1);
      if (amount !== '0') {
        expect(
          components.filter(
            (component) =>
              component.type === EParseTxComponentType.InternalAssets,
          ),
        ).toEqual([
          expect.objectContaining({ symbol: 'TON', amountParsed: '0.05' }),
        ]);
        expect(components).not.toContainEqual(
          expect.objectContaining({ type: EParseTxComponentType.Token }),
        );
        if (!serverUnavailable)
          expect(decoded.hasServerSecurityAnalysis).toBe(true);
      }
      expect(unsignedTx.encodedTx.messages[0].payload).toBe(payload);
    },
  );

  it.each(['ton--mainnet', 'evm--1', 'sol--101'])(
    'preserves server simulation with the right amount units on %s',
    async (currentNetworkId) => {
      let tokenAddress = evmLowerAddress;
      if (currentNetworkId.startsWith('ton')) {
        tokenAddress = `0:${'55'.repeat(32)}`;
      } else if (currentNetworkId.startsWith('sol')) {
        tokenAddress = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
      }
      const rawToken = {
        type: EParseTxComponentType.Token,
        label: 'Raw token amount',
        token: {
          info: {
            address: tokenAddress,
            decimals: 6,
            symbol: 'SCALED',
            name: 'Scaled',
            isNative: false,
          },
          balance: '0',
          balanceParsed: '0',
          fiatValue: '0',
          price: 0,
        },
        amount: '1500000',
        amountParsed: currentNetworkId.startsWith('evm') ? '3' : '1.5',
        networkId: currentNetworkId,
        showNetwork: false,
      } as const;
      const nft = {
        type: EParseTxComponentType.NFT,
        label: 'NFT',
        nft: {
          amount: '1',
          collectionAddress: tokenAddress,
          collectionName: 'Collection',
          collectionSymbol: 'NFT',
          collectionType: ENFTType.ERC721,
          itemId: '1',
        },
        networkId: currentNetworkId,
        amount: '1',
        showNetwork: false,
      } as const;
      const identityUnknown = {
        type: EParseTxComponentType.InternalAssets,
        label: 'Unidentified amount',
        name: 'Another asset',
        symbol: 'OTHER',
        icon: '',
        amount: '1500000',
        amountParsed: '1.5',
      } as const;
      const service = buildService(
        buildParsedTx({
          components: [
            rawToken,
            nft,
            {
              type: EParseTxComponentType.Simulation,
              label: 'Simulation',
              assets: [rawToken, nft, identityUnknown],
            },
          ],
          alerts: ['Server risk alert'],
        }),
      );
      const local = buildLocalDecodedTx();
      local.networkId = currentNetworkId;
      local.encodedTx = { from: accountAddress, messages: [] };
      local.actions.push({
        type: EDecodedTxActionType.ASSET_TRANSFER,
        assetTransfer: {
          from: accountAddress,
          to: contractAddress,
          receives: [],
          sends: [
            {
              from: accountAddress,
              to: contractAddress,
              amount: '3',
              balanceMultiplier: '2',
              tokenIdOnNetwork: currentNetworkId.startsWith('evm')
                ? evmChecksumAddress
                : tokenAddress,
              isNative: false,
              name: 'Scaled',
              symbol: 'SCALED',
              icon: '',
            },
          ],
        },
      });
      mockGetVault.mockResolvedValue({
        buildDecodedTx: jest.fn().mockResolvedValue(local),
      });
      const decoded = await service.buildDecodedTx({
        networkId: currentNetworkId,
        accountId,
        accountAddress,
        unsignedTx: { encodedTx: {} },
      });
      expect(decoded.txDisplay?.components).toContainEqual(
        expect.objectContaining({
          type: EParseTxComponentType.InternalAssets,
          amountParsed: '3',
        }),
      );
      expect(decoded.txDisplay?.components).not.toContainEqual(rawToken);
      expect(decoded.txDisplay?.alerts).toEqual(['Server risk alert']);
      expect(decoded.txDisplay?.components).toContainEqual({
        type: EParseTxComponentType.Simulation,
        label: 'Simulation',
        assets: currentNetworkId.startsWith('ton')
          ? [nft]
          : [
              { ...rawToken, amountParsed: '3' },
              nft,
              { ...identityUnknown, amountParsed: '' },
            ],
      });
      expect(decoded.encodedTx).toEqual(local.encodedTx);
    },
  );

  it.each([
    { balanceMultiplier: '1', approvalAmount: '2', simulationAmount: '' },
    { balanceMultiplier: '2', approvalAmount: '4', simulationAmount: '3' },
  ])(
    'retains simulation for a read-only approval with Review multiplier $balanceMultiplier',
    async ({ balanceMultiplier, approvalAmount, simulationAmount }) => {
      const tokenInfo = {
        address: evmLowerAddress,
        decimals: 6,
        name: 'Scaled',
        symbol: 'SCALED',
        isNative: false,
      };
      const asset = {
        type: EParseTxComponentType.Token,
        label: 'Simulated outflow',
        networkId,
        token: {
          info: tokenInfo,
          balance: '0',
          balanceParsed: '0',
          fiatValue: '0',
          price: 0,
        },
        amount: '1500000',
        amountParsed: '3',
        showNetwork: false,
        transferDirection: ETransferDirection.Out,
      } as const;
      const simulation: IDisplayComponentSimulation = {
        type: EParseTxComponentType.Simulation,
        label: 'Simulation',
        assets: [asset],
      };
      const parsedTx = buildParsedTx({ components: [simulation] });
      parsedTx.type = EParseTxType.Approve;
      const service = buildService(parsedTx);
      const encodedTx = {
        from: accountAddress,
        to: evmLowerAddress,
        value: '0',
      };
      const localTx: IDecodedTx = {
        ...buildLocalDecodedTx(),
        encodedTx,
        actions: [
          {
            type: EDecodedTxActionType.TOKEN_APPROVE,
            tokenApprove: {
              from: accountAddress,
              to: evmLowerAddress,
              spender: evmLowerSpender,
              amount: approvalAmount,
              icon: '',
              name: tokenInfo.name,
              symbol: tokenInfo.symbol,
              decimals: tokenInfo.decimals,
              tokenIdOnNetwork: evmLowerAddress,
              isInfiniteAmount: false,
              approveType: EApproveType.Approve,
              balanceMultiplier,
              disableAllowanceEditing: true,
            },
          },
        ],
      };
      mockGetVault.mockResolvedValue({
        buildDecodedTx: jest.fn().mockResolvedValue(localTx),
      });

      const decodedTx = await service.buildDecodedTx({
        networkId,
        accountId,
        accountAddress,
        unsignedTx: { encodedTx },
      });

      expect(decodedTx.txDisplay?.components).toContainEqual(
        expect.objectContaining({
          type: EParseTxComponentType.Approve,
          amountParsed: approvalAmount,
          isEditable: false,
        }),
      );
      expect(decodedTx.txDisplay?.components).toContainEqual({
        ...simulation,
        assets: [{ ...asset, amountParsed: simulationAmount }],
      });
      expect(decodedTx.encodedTx).toBe(encodedTx);
    },
  );

  it('keeps server simulation and alerts when an unknown staking tx uses local display', async () => {
    const simulation: IDisplayComponentSimulation = {
      type: EParseTxComponentType.Simulation,
      label: 'Simulation',
      assets: [],
    };
    const alerts = ['Server risk alert'];
    const parsedTx = buildParsedTx({
      components: [
        {
          type: EParseTxComponentType.Address,
          label: 'Server contract',
          address: '0xserver-contract',
          tags: [],
        },
        simulation,
      ],
      alerts,
    });

    const decodedTx = await buildService(parsedTx).buildDecodedTx({
      networkId,
      accountId,
      accountAddress,
      unsignedTx: buildUnsignedTx(),
    });

    expect(decodedTx.isLocalParsed).toBe(true);
    expect(decodedTx.txDisplay?.components).toEqual([
      expect.objectContaining({
        type: EParseTxComponentType.Address,
        address: contractAddress,
      }),
      simulation,
    ]);
    expect(decodedTx.txDisplay?.components).not.toContainEqual(
      expect.objectContaining({ address: '0xserver-contract' }),
    );
    expect(decodedTx.txDisplay?.alerts).toEqual(alerts);
  });

  describe('BTC PSBT', () => {
    const serverRiskTag = { value: 'Scam', displayType: 'critical' as const };
    const buildPsbtDecodedTx = (): IDecodedTx => ({
      ...buildLocalDecodedTx(),
      isPsbt: true,
    });
    const buildServerParsedTx = () =>
      buildParsedTx({
        components: [
          {
            type: EParseTxComponentType.Default,
            label: 'Server field',
            value: 'Server value',
          },
          {
            type: EParseTxComponentType.Address,
            label: 'Server recipient',
            address: contractAddress,
            tags: [serverRiskTag],
          },
        ],
        alerts: ['Server risk alert'],
      });
    const decodeWith = async (
      parsedTx: IParseTransactionResp,
      unsignedTx: IUnsignedTxPro,
    ) => {
      const service = buildService(parsedTx);
      mockGetVault.mockResolvedValue({
        buildDecodedTx: jest.fn().mockResolvedValue(buildPsbtDecodedTx()),
      });
      return service.buildDecodedTx({
        networkId,
        accountId,
        accountAddress,
        unsignedTx,
      });
    };

    it('shows a dapp PSBT from the local decode and keeps the server risk findings', async () => {
      const decodedTx = await decodeWith(buildServerParsedTx(), {
        encodedTx: {} as IEncodedTx,
      });

      // The server cannot know which outputs the requested sighash commits
      // to, so its components must not replace the local ones.
      expect(decodedTx.isLocalParsed).toBe(true);
      expect(decodedTx.txDisplay?.components).not.toContainEqual(
        expect.objectContaining({ label: 'Server field' }),
      );
      expect(decodedTx.txDisplay?.components).toContainEqual(
        expect.objectContaining({
          type: EParseTxComponentType.Address,
          address: contractAddress,
          tags: [serverRiskTag],
        }),
      );
      expect(decodedTx.txDisplay?.alerts).toEqual(['Server risk alert']);
      expect(decodedTx.hasServerSecurityAnalysis).toBe(true);
    });

    it('keeps the server display for a PSBT built by an internal staking flow', async () => {
      const parsedTx = {
        ...buildServerParsedTx(),
        type: EParseTxType.Approve,
      };
      const decodedTx = await decodeWith(parsedTx, buildUnsignedTx());

      expect(decodedTx.isLocalParsed).toBeUndefined();
      expect(decodedTx.txDisplay).toBe(parsedTx.display);
    });
  });

  it('keeps the full server display for Borrow transactions', async () => {
    const parsedTx = buildParsedTx({
      components: [
        {
          type: EParseTxComponentType.Default,
          label: 'Server field',
          value: 'Server value',
        },
      ],
    });

    const decodedTx = await buildService(parsedTx).buildDecodedTx({
      networkId,
      accountId,
      accountAddress,
      unsignedTx: buildUnsignedTx([EEarnLabels.Borrow]),
    });

    expect(decodedTx.isLocalParsed).toBeUndefined();
    expect(decodedTx.txDisplay).toBe(parsedTx.display);
  });

  it.each([
    [EParseTxType.Approve, []],
    [EParseTxType.Unknown, []],
    [EParseTxType.Approve, ['Server risk alert']],
    [EParseTxType.RevokeApproval, []],
  ] as const)(
    'retains Permit2 address risk tags for %s with alerts %j',
    async (type, alerts) => {
      const riskTag: IDisplayComponentAddress['tags'][number] = {
        value: 'Scam address',
        displayType: 'critical',
      };
      const simulation: IDisplayComponentSimulation = {
        type: EParseTxComponentType.Simulation,
        label: 'Simulation',
        assets: [],
      };
      const parsedTx = buildParsedTx({
        components: [
          {
            type: EParseTxComponentType.Address,
            label: 'Server spender',
            address: evmChecksumSpender,
            tags: [riskTag],
          },
          simulation,
        ],
        alerts: [...alerts],
      });
      parsedTx.type = type;
      const service = buildService(parsedTx);
      const permit2Address = '0x000000000022d473030f116ddee9f6b43ac78ba3';
      const tokenInfo = {
        address: evmLowerAddress,
        name: 'Test token',
        symbol: 'TEST',
        decimals: 6,
        isNative: false,
      };
      const localDecodedTx = buildLocalDecodedTx();
      localDecodedTx.actions = [
        {
          type: EDecodedTxActionType.TOKEN_APPROVE,
          tokenApprove: {
            from: accountAddress,
            to: permit2Address,
            spender: evmLowerSpender,
            amount: '0',
            icon: '',
            name: tokenInfo.name,
            symbol: tokenInfo.symbol,
            decimals: tokenInfo.decimals,
            tokenIdOnNetwork: tokenInfo.address,
            isInfiniteAmount: false,
            approveType: EApproveType.Approve,
          },
        },
      ];
      mockGetVault.mockResolvedValue({
        buildDecodedTx: jest.fn().mockResolvedValue(localDecodedTx),
      });

      const decodedTx = await service.buildDecodedTx({
        networkId,
        accountId,
        accountAddress,
        unsignedTx: {
          encodedTx: {},
          approveInfo: {
            owner: accountAddress,
            spender: evmLowerSpender,
            amount: '0',
            tokenInfo,
            permit2Info: { permit2Address, expirationSeconds: '1785444349' },
          },
        },
      });

      expect(decodedTx.txDisplay?.components).toContainEqual(
        expect.objectContaining({
          type: EParseTxComponentType.Address,
          address: evmChecksumSpender,
          tags: [riskTag],
        }),
      );
      expect(decodedTx.txDisplay?.components).toContainEqual(simulation);
      expect(decodedTx.txDisplay?.alerts).toEqual(alerts);
      if (type === EParseTxType.RevokeApproval) {
        expect(decodedTx.isLocalParsed).toBeUndefined();
        expect(decodedTx.txDisplay).toBe(parsedTx.display);
      } else {
        expect(decodedTx.isLocalParsed).toBe(true);
        expect(decodedTx.txDisplay?.components).toContainEqual(
          expect.objectContaining({
            type: EParseTxComponentType.Approve,
            amountParsed: '0',
            isEditable: false,
            isInfiniteAmount: false,
          }),
        );
        expect(decodedTx.txDisplay?.components).not.toContainEqual(
          expect.objectContaining({ label: 'Server spender' }),
        );
      }
    },
  );

  it('checksums EVM addresses on the server display', async () => {
    const parsedTx = buildParsedTx({
      components: [
        {
          type: EParseTxComponentType.Address,
          label: 'To',
          address: evmLowerAddress,
          tags: [],
        },
        {
          type: EParseTxComponentType.Approve,
          label: 'Approve',
          spender: evmLowerSpender,
        } as IDisplayComponentApprove,
      ],
    });

    const decodedTx = await buildService(parsedTx).buildDecodedTx({
      networkId,
      accountId,
      accountAddress,
      unsignedTx: { encodedTx: {} },
    });

    expect(decodedTx.isLocalParsed).toBeUndefined();
    expect(decodedTx.txDisplay?.components).toEqual([
      expect.objectContaining({
        type: EParseTxComponentType.Address,
        address: evmChecksumAddress,
      }),
      expect.objectContaining({
        type: EParseTxComponentType.Approve,
        spender: evmChecksumSpender,
      }),
    ]);
  });

  it('names the account row it adds to a display it built itself', async () => {
    const service = buildService(buildParsedTx({ components: [] }));
    const localDecodedTx = buildLocalDecodedTx();
    // As a Lightning transaction is decoded: it names no signer for a page to tell the account's address by.
    localDecodedTx.signer = '';
    mockGetVault.mockResolvedValue({
      buildDecodedTx: jest.fn().mockResolvedValue(localDecodedTx),
    });

    const [decodedTx] = await service.buildDecodedTxs({
      networkId,
      accountId,
      accountAddress,
      unsignedTxs: [buildUnsignedTx()],
    });

    expect(decodedTx.isLocalParsed).toBe(true);
    const accountRows = decodedTx.txDisplay?.components.filter(
      (component) =>
        component.type === EParseTxComponentType.Address &&
        component.role === EParseTxComponentRole.Account,
    );
    expect(accountRows).toEqual([
      expect.objectContaining({ address: accountAddress }),
    ]);
  });

  it('checksums EVM addresses on the local fallback display', async () => {
    const parsedTx = buildParsedTx({ components: [] });
    const service = buildService(parsedTx);
    const localDecodedTx = buildLocalDecodedTx();
    localDecodedTx.actions[0].unknownAction = {
      from: accountAddress,
      to: evmLowerAddress,
    };
    mockGetVault.mockResolvedValue({
      buildDecodedTx: jest.fn().mockResolvedValue(localDecodedTx),
    });

    const decodedTx = await service.buildDecodedTx({
      networkId,
      accountId,
      accountAddress,
      unsignedTx: buildUnsignedTx(),
    });

    expect(decodedTx.isLocalParsed).toBe(true);
    expect(decodedTx.txDisplay?.components).toContainEqual(
      expect.objectContaining({
        type: EParseTxComponentType.Address,
        address: evmChecksumAddress,
      }),
    );
    expect(decodedTx.txDisplay?.components).not.toContainEqual(
      expect.objectContaining({ address: evmLowerAddress }),
    );
  });
});

describe('ServiceSignatureConfirm.parseMessage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('leaves custom EVM domain-only requests to local confirmation', async () => {
    const getClient = jest.fn();
    const service = new ServiceSignatureConfirm({
      backgroundApi: {
        serviceNetwork: { isCustomNetwork: jest.fn().mockResolvedValue(true) },
        serviceGas: { getClient },
      },
    });
    await expect(
      service.parseMessage({
        accountId,
        networkId: 'evm--12345',
        message: JSON.stringify({
          primaryType: 'EIP712Domain',
          types: {
            EIP712Domain: [{ name: 'verifyingContract', type: 'address' }],
          },
          domain: { verifyingContract: evmChecksumAddress },
          message: { verifyingContract: accountAddress },
        }),
      }),
    ).resolves.toBeNull();
    expect(getClient).not.toHaveBeenCalled();
  });

  it('checksums EVM addresses on the parsed message display', async () => {
    const post = jest.fn().mockResolvedValue({
      data: {
        data: {
          accountAddress,
          display: {
            title: 'Permit',
            components: [
              {
                type: EParseTxComponentType.Address,
                label: 'Spender',
                address: evmLowerAddress,
                tags: [],
              },
            ],
            alerts: [],
          },
          type: EParseTxType.Unknown,
        },
      },
    });
    const backgroundApi = {
      serviceNetwork: {
        isCustomNetwork: jest.fn().mockResolvedValue(false),
      },
      serviceAccount: {
        getAccountAddressForApi: jest.fn().mockResolvedValue(accountAddress),
      },
      serviceGas: {
        getClient: jest.fn().mockResolvedValue({ post }),
      },
      serviceAccountProfile: {
        _getWalletTypeHeader: jest
          .fn()
          .mockResolvedValue({ 'X-Wallet-Type': 'hd' }),
      },
    };
    const service = new ServiceSignatureConfirm({ backgroundApi });

    const parsedMessage = await service.parseMessage({
      networkId,
      accountId,
      message: '{"primaryType":"Permit"}',
    });

    expect(parsedMessage?.display.components).toEqual([
      expect.objectContaining({
        type: EParseTxComponentType.Address,
        address: evmChecksumAddress,
      }),
    ]);
  });
});

describe('ServiceSignatureConfirm.checkTransactionSecurity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('sends eth_signTypedData_v4 as jsonRpc without building an encoded tx', async () => {
    const post = jest.fn().mockResolvedValue({
      data: {
        data: {
          level: 'medium',
          detail: {
            code: 'permit_risk',
            features: [],
          },
        },
      },
    });
    const service = buildTransactionSecurityService(post);
    const jsonRpc = {
      method: 'eth_signTypedData_v4',
      params: ['0xsigner', '{"primaryType":"Permit"}'],
    };

    await expect(
      service.checkTransactionSecurity({
        networkId,
        accountId,
        jsonRpc,
      }),
    ).resolves.toEqual({
      level: 'medium',
      detail: {
        code: 'permit_risk',
        features: [],
      },
    });
    expect(post).toHaveBeenCalledWith(
      '/utility/v1/transaction/check',
      {
        networkId,
        accountAddress,
        jsonRpc,
      },
      {
        timeout: 5000,
        headers: {
          'X-Wallet-Type': 'hd',
          'X-Onekey-Request-Token': 'prime-token',
        },
      },
    );
    expect(mockGetVault).not.toHaveBeenCalled();
  });

  it('sends vault-normalized encodedTx and always attaches the Prime token', async () => {
    const post = jest.fn().mockResolvedValue({
      data: {
        data: {
          level: 'security',
          detail: {
            code: 'no_issues_detected',
            features: [],
          },
        },
      },
    });
    const service = buildTransactionSecurityService(post);
    const encodedTxToCheck = {
      to: '0x1',
      data: '0x',
      value: '0x0',
    };
    mockGetVault.mockResolvedValue({
      buildParseTransactionParams: jest.fn(async () => ({
        encodedTx: encodedTxToCheck,
      })),
    });

    await expect(
      service.checkTransactionSecurity({
        networkId,
        accountId,
        encodedTx: {
          to: '0x1',
          data: '0x',
          value: '0x0',
          gas: '0x5208',
        } as IEncodedTx,
      }),
    ).resolves.toEqual({
      level: 'security',
      detail: {
        code: 'no_issues_detected',
        features: [],
      },
    });
    expect(post).toHaveBeenCalledWith(
      '/utility/v1/transaction/check',
      {
        networkId,
        accountAddress,
        encodedTx: encodedTxToCheck,
      },
      {
        timeout: 5000,
        headers: {
          'X-Wallet-Type': 'hd',
          'X-Onekey-Request-Token': 'prime-token',
        },
      },
    );
  });

  it('reports unavailable without calling the server when Prime is not active locally', async () => {
    const post = jest.fn();
    const service = buildTransactionSecurityService(post);
    (primePersistAtom.get as jest.Mock).mockResolvedValue({
      isLoggedIn: true,
      isLoggedInOnServer: true,
      primeSubscription: { isActive: false },
    });

    await expect(
      service.checkTransactionSecurity({
        networkId,
        accountId,
        jsonRpc: {
          method: 'personal_sign',
          params: ['0xmessage', accountAddress],
        },
      }),
    ).resolves.toEqual({
      level: 'unknown',
      detail: {
        code: 'check_unavailable',
        features: [],
      },
    });
    expect(post).not.toHaveBeenCalled();
    expect(service.getOneKeyIdAuthHeaders).not.toHaveBeenCalled();
  });

  it('returns check_failed when reading the Prime token throws', async () => {
    const post = jest.fn();
    const service = buildTransactionSecurityService(post);
    (service.getOneKeyIdAuthHeaders as jest.Mock).mockRejectedValue(
      new Error('session missing'),
    );

    await expect(
      service.checkTransactionSecurity({
        networkId,
        accountId,
        jsonRpc: {
          method: 'personal_sign',
          params: ['0xmessage', accountAddress],
        },
      }),
    ).resolves.toEqual({
      level: 'unknown',
      detail: {
        code: 'check_failed',
        features: [],
      },
    });
    expect(post).not.toHaveBeenCalled();
  });

  it('does not call the server for a custom network', async () => {
    const post = jest.fn();
    const service = buildTransactionSecurityService(post, {
      isCustomNetwork: true,
    });

    await expect(
      service.checkTransactionSecurity({
        networkId,
        accountId,
        jsonRpc: {
          method: 'personal_sign',
          params: ['0xmessage', accountAddress],
        },
      }),
    ).resolves.toEqual({
      level: 'unknown',
      detail: {
        code: 'network_not_supported',
        features: [],
      },
    });
    expect(post).not.toHaveBeenCalled();
  });

  it.each([
    ['downstream error 30401', 30_401, 'check_failed'],
    ['Prime entitlement error 31403', 31_403, 'check_unavailable'],
    ['unsupported network error 31501', 31_501, 'network_not_supported'],
  ])('maps %s', async (_name, serverCode, expectedCode) => {
    const service = buildTransactionSecurityService(
      jest.fn().mockRejectedValue({
        className: EOneKeyErrorClassNames.OneKeyServerApiError,
        code: serverCode,
      }),
    );

    await expect(
      service.checkTransactionSecurity({
        networkId,
        accountId,
        jsonRpc: {
          method: 'personal_sign',
          params: ['0xmessage', accountAddress],
        },
      }),
    ).resolves.toEqual({
      level: 'unknown',
      detail: { code: expectedCode, features: [] },
    });
  });

  it('returns check_failed when Prime has no request token', async () => {
    const post = jest.fn();
    const service = buildTransactionSecurityService(post);
    (service.getOneKeyIdAuthHeaders as jest.Mock).mockResolvedValue({});

    await expect(
      service.checkTransactionSecurity({
        networkId,
        accountId,
        jsonRpc: {
          method: 'personal_sign',
          params: ['0xmessage', accountAddress],
        },
      }),
    ).resolves.toEqual({
      level: 'unknown',
      detail: {
        code: 'check_failed',
        features: [],
      },
    });
    expect(post).not.toHaveBeenCalled();
  });

  it('returns check_failed when request setup throws before the scan', async () => {
    const post = jest.fn();
    const service = buildTransactionSecurityService(post);
    mockGetVault.mockRejectedValue(new Error('no vault'));

    await expect(
      service.checkTransactionSecurity({
        networkId,
        accountId,
        encodedTx: {
          to: '0x1',
          data: '0x',
          value: '0x0',
        } as IEncodedTx,
      }),
    ).resolves.toEqual({
      level: 'unknown',
      detail: {
        code: 'check_failed',
        features: [],
      },
    });
    expect(post).not.toHaveBeenCalled();
  });

  it('does not call the server for a jsonRpc method the live schema rejects', async () => {
    const post = jest.fn();
    const service = buildTransactionSecurityService(post);

    await expect(
      service.checkTransactionSecurity({
        networkId: 'sol--101',
        accountId,
        jsonRpc: {
          method: 'solana_signTransaction',
          params: ['payload'],
        },
      }),
    ).resolves.toBeUndefined();
    expect(post).not.toHaveBeenCalled();
  });

  it('does not call the server for a native encodedTx the live schema rejects', async () => {
    const post = jest.fn();
    const service = buildTransactionSecurityService(post);

    await expect(
      service.checkTransactionSecurity({
        networkId: 'tron--0x2b6653dc',
        accountId,
        encodedTx: {
          visible: true,
          raw_data: { contract: [] },
        } as IEncodedTx,
      }),
    ).resolves.toBeUndefined();
    expect(post).not.toHaveBeenCalled();
  });

  it('returns unable_to_assess when an attemptable payload is still unsubmittable after normalize', async () => {
    const post = jest.fn();
    const service = buildTransactionSecurityService(post);
    mockGetVault.mockResolvedValue({
      buildParseTransactionParams: jest.fn(async ({ encodedTx }) => ({
        encodedTx,
      })),
    });

    await expect(
      service.checkTransactionSecurity({
        networkId,
        accountId,
        encodedTx: {
          to: '0x1',
          data: '0x',
          value: '0x0',
          gas: '0x5208',
        } as IEncodedTx,
      }),
    ).resolves.toEqual({
      level: 'unknown',
      detail: {
        code: 'unable_to_assess',
        features: [],
      },
    });
    expect(post).not.toHaveBeenCalled();
  });
});

// OK-67168: the vault's pre-send step (TRON energy rental) decides from the
// kind of send whether a new tx is signed or an earlier attempt is settled.
describe('ServiceSignatureConfirm.preActionsBeforeSending', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('hands the vault the send its step is preparing for', async () => {
    const preActionsBeforeSending = jest.fn(async () => ({
      preSendTx: { txid: 'rental-pay' },
    }));
    mockGetVault.mockResolvedValue({ preActionsBeforeSending });
    const service = new ServiceSignatureConfirm({ backgroundApi: {} });
    const sendContext = {
      unsignedTxs: [{ uuid: 'u1', encodedTx: { txID: 'aa11' } }],
      tronResourceRentalInfo: {
        isResourceRentalNeeded: true,
        isResourceRentalEnabled: true,
      },
      signOnly: true,
      beforeBroadcastAction: { type: 'primeInfiniPayment' },
      wcPayPreBroadcastRecord: { paymentId: 'pay-1' },
    } as unknown as Omit<
      Parameters<ServiceSignatureConfirm['preActionsBeforeSending']>[0],
      'accountId' | 'networkId'
    >;

    await expect(
      service.preActionsBeforeSending({ accountId, networkId, ...sendContext }),
    ).resolves.toEqual({ preSendTx: { txid: 'rental-pay' } });

    expect(mockGetVault).toHaveBeenCalledWith({ networkId, accountId });
    expect(preActionsBeforeSending).toHaveBeenCalledWith(sendContext);
  });
});
