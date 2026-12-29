import { web3Errors } from '@onekeyfe/cross-inpage-provider-errors';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EWalletConnectSessionEvents } from '@onekeyhq/shared/src/walletConnect/types';

import ProviderApiWalletConnect from './ProviderApiWalletConnect';

import type { IWalletKit, WalletKitTypes } from '@reown/walletkit';
import type { getSdkError } from '@walletconnect/utils';

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    discovery: { dapp: { dappUse: jest.fn(), dappOpenModal: jest.fn() } },
  },
}));
jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: string, descriptor: unknown) =>
      descriptor,
}));
jest.mock('../../services/ServiceWalletConnect/walletConnectClient', () => ({
  __esModule: true,
  default: {
    getSdkErrorLazy: async (...args: Parameters<typeof getSdkError>) =>
      jest
        .requireActual<typeof import('@walletconnect/utils')>(
          '@walletconnect/utils',
        )
        .getSdkError(...args),
  },
}));
jest.mock('../backgroundProviders', () => ({ providerApiLoaders: {} }));
jest.mock('../../vaults/factory', () => ({ vaultFactory: {} }));
jest.mock('../../states/jotai/atoms', () => ({ settingsPersistAtom: {} }));
jest.mock('./WalletConnectRequestProxyAlgo', () => ({
  WalletConnectRequestProxyAlgo: jest.fn(),
}));
jest.mock('./WalletConnectRequestProxyCosmos', () => ({
  WalletConnectRequestProxyCosmos: jest.fn(),
}));
jest.mock('./WalletConnectRequestProxyEth', () => ({
  WalletConnectRequestProxyEth: jest.fn(),
}));

const proposal: WalletKitTypes.SessionProposal = {
  id: 1,
  params: {
    id: 1,
    expiryTimestamp: 2_000_000_000,
    pairingTopic: 'pairing-topic',
    relays: [{ protocol: 'irn' }],
    proposer: {
      publicKey: 'test-key',
      metadata: {
        name: 'Test DApp',
        description: '',
        url: 'https://example.com',
        icons: [],
      },
    },
    requiredNamespaces: {},
    optionalNamespaces: {
      solana: {
        chains: ['solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp'],
        methods: [],
        events: [],
      },
    },
  },
  verifyContext: {
    verified: {
      validation: 'VALID',
      origin: 'https://example.com',
      verifyUrl: 'https://verify.walletconnect.org',
    },
  },
};

function setup({
  canApprove = true,
  unsupportedChain,
  openModal = jest.fn(async () => ({
    accountsInfo: [],
    supportedNamespaces: {},
  })),
  approveSession = jest.fn(async () => ({ topic: 'session-topic' })),
}: {
  canApprove?: boolean;
  unsupportedChain?: string;
  openModal?: jest.Mock;
  approveSession?: jest.Mock;
} = {}) {
  const showToast = jest.fn();
  const rejectSession = jest.fn();
  const backgroundApi = {
    serviceApp: { showToast },
    serviceDApp: { openModal, saveConnectionSession: jest.fn() },
    serviceWalletConnect: {
      getSessionProposalSupport: jest.fn(async () => ({
        canApprove,
        unsupportedChain,
      })),
      batchEmitNetworkChangedEvent: jest.fn(),
    },
  };
  const provider = new ProviderApiWalletConnect({ backgroundApi });
  const on = jest.fn();
  provider.web3Wallet = {
    on,
    engine: { signClient: { events: { on: jest.fn() } } },
    approveSession,
    rejectSession,
  } as unknown as IWalletKit;
  provider.registerEvents();
  const listener = on.mock.calls.find(
    ([event]) => event === EWalletConnectSessionEvents.session_proposal,
  )?.[1] as (p: WalletKitTypes.SessionProposal) => Promise<void>;
  return { listener, openModal, rejectSession, showToast };
}

describe('WalletConnect session proposal rejection reasons', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });
  it('rejects a proposal without supported chains as unsupported, without opening the modal', async () => {
    const { listener, openModal, rejectSession, showToast } = setup({
      canApprove: false,
      unsupportedChain: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
    });

    await listener(proposal);

    expect(openModal).not.toHaveBeenCalled();
    expect(rejectSession).toHaveBeenCalledWith({
      id: 1,
      reason: { code: 5100, message: 'Unsupported chains.' },
    });
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'error',
        title: 'ChainId: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
      }),
    );
  });

  it('reports a dismissed approval modal as a user rejection', async () => {
    const { listener, rejectSession, showToast } = setup({
      openModal: jest.fn(async () => {
        throw web3Errors.provider.userRejectedRequest();
      }),
    });

    await listener(proposal);

    expect(rejectSession).toHaveBeenCalledWith({
      id: 1,
      reason: { code: 5000, message: 'User rejected.' },
    });
    expect(showToast).not.toHaveBeenCalled();
  });

  it('keeps account-bearing errors out of the rejection, toast, and telemetry', async () => {
    const trackDappUse = jest.spyOn(defaultLogger.discovery.dapp, 'dappUse');
    const { listener, rejectSession, showToast } = setup({
      approveSession: jest.fn(async () => {
        throw new OneKeyLocalError(
          'Unsupported account: eip155:1:TEST_ACCOUNT',
        );
      }),
    });

    await listener(proposal);

    expect(rejectSession).toHaveBeenCalledWith({
      id: 1,
      reason: { code: 7000, message: 'Session settlement failed.' },
    });
    expect(showToast).toHaveBeenCalledWith({
      method: 'error',
      title: 'Connection failed',
    });
    expect(trackDappUse).toHaveBeenCalledWith(
      expect.objectContaining({ failReason: 'Session settlement failed.' }),
    );
  });
});
