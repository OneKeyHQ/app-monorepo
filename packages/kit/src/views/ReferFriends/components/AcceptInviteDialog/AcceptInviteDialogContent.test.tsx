/**
 * @jest-environment jsdom
 */

import type { ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  claimPerpsInviteForWalletSetup,
  holdPerpsInviteForNewWallet,
} from './acceptedPerpsInvite';
import { AcceptInviteDialogContent } from './AcceptInviteDialogContent';

import type { IAcceptInviteCloseGuard } from './AcceptInviteDialogContent';

type IConfirmBindParams = {
  referralCode: string;
  walletInfo: { walletId: string };
  onBound?: () => Promise<void>;
  onSuccess?: () => void;
};
type IFooterProps = {
  onConfirmText?: string;
  onConfirm?: (params: {
    preventClose: () => void;
    close: () => Promise<void>;
  }) => Promise<void>;
};

const mockConfirmBindReferralCode = jest.fn<
  Promise<void>,
  [IConfirmBindParams]
>();
const mockSetAcceptedPerpsInviteCode = jest.fn<
  Promise<void>,
  [{ address: string; referralCode: string }]
>(async () => undefined);
const mockPushModal = jest.fn<void, unknown[]>();
let mockFooterProps: IFooterProps | undefined;
// `false`: no wallet at all, so the dialog offers "Create Wallet".
let mockHasBindableWallet = true;
// A third-party wallet without an EVM address, as the only wallet.
let mockNoAddressWallet: { id: string; name: string } | undefined;
const mockCloseDialog = jest.fn(async () => undefined);
const mockAddEvmAddress = jest.fn<
  Promise<boolean>,
  [
    {
      wallet: { id: string };
      isActive?: () => boolean;
      beforeCreate?: () => Promise<void>;
    },
  ]
>();
const mockReopen = jest.fn<void, [string]>();
// The address the mocked wallet lookup binds the invite with.
const BOUND_ADDRESS = '0x0000000000000000000000000000000000000001';

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
}));

jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  return {
    __esModule: true,
    Dialog: {
      Header: () => null,
      Footer: (props: IFooterProps) => {
        mockFooterProps = props;
        return null;
      },
    },
    Icon: () => null,
    Select: () => null,
    SizableText: Container,
    Skeleton: () => null,
    Toast: { error: jest.fn(), success: jest.fn() },
    XStack: Container,
    YStack: Container,
    useDialogInstance: () => ({ close: mockCloseDialog }),
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceReferralCode: {
      consumeInstallReferralIfBound: jest.fn(async () => false),
      fetchLatestPostConfigQuietly: jest.fn(async () => undefined),
      setAcceptedPerpsInviteCode: (params: {
        address: string;
        referralCode: string;
      }) => mockSetAcceptedPerpsInviteCode(params),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/components/WalletAvatar/WalletAvatar', () => ({
  WalletAvatar: () => null,
}));

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    pushModal: (...args: unknown[]) => mockPushModal(...args),
  }),
}));

jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({
    navigationToMessageConfirmAsync: jest.fn(),
  }),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: { wallet: { id: 'hd-1' } },
  }),
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    ReferralPostConfigUpdated: 'ReferralPostConfigUpdated',
  },
  appEventBus: { on: jest.fn(), off: jest.fn() },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { error: { log: jest.fn() } },
    referral: { page: { clickAcceptInviteButton: jest.fn() } },
  },
}));

jest.mock(
  '../../hooks/useWalletBoundReferralCode/useAddReferralEvmAddress',
  () => ({
    useAddReferralEvmAddress: () => ({
      addEvmAddress: mockAddEvmAddress,
      isAdding: false,
    }),
  }),
);

jest.mock('../../hooks/useWalletBoundReferralCode', () => {
  const wallet = { id: 'hd-1', name: 'Wallet 1' };
  const getWallets = () => {
    if (mockNoAddressWallet) {
      return [
        { wallet: mockNoAddressWallet, isBound: false, status: 'noAddress' },
      ];
    }
    if (!mockHasBindableWallet) {
      return [];
    }
    return [
      {
        wallet,
        walletInfo: {
          wallet,
          walletId: 'hd-1',
          accountId: "hd-1--m/44'/60'/0'/0/0",
          address: '0x0000000000000000000000000000000000000001',
          networkId: 'evm--1',
          isBtcOnlyWallet: false,
        },
        isBound: false,
        status: 'bindable',
      },
    ];
  };
  return {
    useWalletBoundReferralCode: () => ({
      confirmBindReferralCode: mockConfirmBindReferralCode,
    }),
    useFetchWalletsWithBoundStatus: () => ({
      walletsWithStatus: getWallets(),
      isWalletReadFailed: false,
      refreshWalletsWithStatus: jest.fn(),
    }),
  };
});

jest.mock('./InviterAvatar', () => ({
  InviterAvatar: () => null,
}));

async function acceptInvite({
  isPerpsInvite,
  closeGuard = { isBinding: false },
}: {
  isPerpsInvite: boolean;
  closeGuard?: IAcceptInviteCloseGuard;
}) {
  render(
    <AcceptInviteDialogContent
      referralCode="R7EKUT"
      isPerpsInvite={isPerpsInvite}
      lookup={{ validity: 'valid', profile: null }}
      initialPostConfig={undefined}
      closeGuard={closeGuard}
      onReopen={mockReopen}
    />,
  );
  const preventClose = jest.fn();
  await act(async () => {
    await mockFooterProps?.onConfirm?.({
      preventClose,
      close: async () => undefined,
    });
  });
  return { preventClose };
}

describe('AcceptInviteDialogContent accept', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFooterProps = undefined;
  });

  it('stores the code under the bound address after a Perps invite is bound', async () => {
    mockConfirmBindReferralCode.mockImplementationOnce(async (params) => {
      await params.onBound?.();
      params.onSuccess?.();
    });

    await acceptInvite({ isPerpsInvite: true });

    expect(mockConfirmBindReferralCode).toHaveBeenCalledWith(
      expect.objectContaining({
        referralCode: 'R7EKUT',
        walletInfo: expect.objectContaining({ walletId: 'hd-1' }),
      }),
    );
    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledTimes(1);
    const args = mockSetAcceptedPerpsInviteCode.mock.calls[0];
    expect(args).toEqual([{ address: BOUND_ADDRESS, referralCode: 'R7EKUT' }]);
    // iOS, Android and the extension send the arguments as JSON.
    expect(JSON.parse(JSON.stringify(args))).toEqual(args);
  });

  it('keeps the stored code when a local write fails after the server bind', async () => {
    mockConfirmBindReferralCode.mockImplementationOnce(async (params) => {
      await params.onBound?.();
      throw new OneKeyLocalError('local write failed');
    });

    const { preventClose } = await acceptInvite({ isPerpsInvite: true });

    expect(preventClose).toHaveBeenCalled();
    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledWith({
      address: BOUND_ADDRESS,
      referralCode: 'R7EKUT',
    });
  });

  it('stores nothing for Perps when the invite came from another page', async () => {
    mockConfirmBindReferralCode.mockImplementationOnce(async (params) => {
      await params.onBound?.();
      params.onSuccess?.();
    });

    await acceptInvite({ isPerpsInvite: false });

    expect(mockConfirmBindReferralCode).toHaveBeenCalledTimes(1);
    expect(
      mockConfirmBindReferralCode.mock.calls[0][0].onBound,
    ).toBeUndefined();
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();
  });

  it('stores nothing when the bind returns without binding', async () => {
    mockConfirmBindReferralCode.mockResolvedValueOnce(undefined);

    await acceptInvite({ isPerpsInvite: true });

    expect(mockConfirmBindReferralCode).toHaveBeenCalledTimes(1);
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();
  });

  it('stores nothing when the bind fails', async () => {
    mockConfirmBindReferralCode.mockRejectedValueOnce(
      new OneKeyLocalError('Failed to sign message'),
    );

    const { preventClose } = await acceptInvite({ isPerpsInvite: true });

    expect(preventClose).toHaveBeenCalled();
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();
  });
});

async function createWallet({ isPerpsInvite }: { isPerpsInvite: boolean }) {
  render(
    <AcceptInviteDialogContent
      referralCode="R7EKUT"
      isPerpsInvite={isPerpsInvite}
      lookup={{ validity: 'valid', profile: null }}
      initialPostConfig={undefined}
      closeGuard={{ isBinding: false }}
      onReopen={mockReopen}
    />,
  );
  const close = jest.fn(async () => undefined);
  await act(async () => {
    await mockFooterProps?.onConfirm?.({ preventClose: jest.fn(), close });
  });
  return { close };
}

describe('AcceptInviteDialogContent create wallet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFooterProps = undefined;
    mockHasBindableWallet = false;
    holdPerpsInviteForNewWallet(undefined);
  });

  afterEach(() => {
    mockHasBindableWallet = true;
  });

  it('holds a Perps invite code for the wallet setup that finishes next, storing nothing', async () => {
    const { close } = await createWallet({ isPerpsInvite: true });

    expect(close).toHaveBeenCalledTimes(1);
    expect(mockPushModal).toHaveBeenCalledTimes(1);
    expect(mockConfirmBindReferralCode).not.toHaveBeenCalled();

    expect(claimPerpsInviteForWalletSetup('setup-1')).toBe('R7EKUT');
    expect(claimPerpsInviteForWalletSetup('setup-2')).toBeUndefined();
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();
  });

  it('holds nothing for an invite from another page and drops an earlier Perps one', async () => {
    holdPerpsInviteForNewWallet('R7EKUT');

    await createWallet({ isPerpsInvite: false });

    expect(mockPushModal).toHaveBeenCalledTimes(1);
    expect(claimPerpsInviteForWalletSetup('setup-1')).toBeUndefined();
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();
  });
});

describe('AcceptInviteDialogContent without an EVM address', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFooterProps = undefined;
    mockNoAddressWallet = { id: 'hw-ledger', name: 'Ledger' };
  });

  afterEach(() => {
    mockNoAddressWallet = undefined;
  });

  it.each([true, false])(
    'steps aside to add the address, then opens the invite again on that wallet (added: %s)',
    async (isAdded) => {
      mockAddEvmAddress.mockImplementationOnce(async ({ beforeCreate }) => {
        await beforeCreate?.();
        expect(mockCloseDialog).toHaveBeenCalledTimes(1);
        expect(mockReopen).not.toHaveBeenCalled();
        return isAdded;
      });

      await acceptInvite({ isPerpsInvite: true });

      expect(mockFooterProps?.onConfirmText).toBe(
        'referral_add_eth_address__action',
      );
      expect(mockAddEvmAddress).toHaveBeenCalledWith(
        expect.objectContaining({ wallet: mockNoAddressWallet }),
      );
      expect(mockReopen).toHaveBeenCalledWith('hw-ledger');
      expect(mockConfirmBindReferralCode).not.toHaveBeenCalled();
    },
  );

  it('stops once the user starts closing the dialog', async () => {
    const closeGuard: IAcceptInviteCloseGuard = { isBinding: false };
    mockAddEvmAddress.mockResolvedValueOnce(false);

    await acceptInvite({ isPerpsInvite: false, closeGuard });

    const { isActive } = mockAddEvmAddress.mock.calls[0][0];
    expect(isActive?.()).toBe(true);
    // Still mounted while the dialog slides out.
    closeGuard.isClosing = true;
    expect(isActive?.()).toBe(false);
  });

  it('stays open when the Ethereum app install is declined', async () => {
    mockAddEvmAddress.mockResolvedValueOnce(false);

    const { preventClose } = await acceptInvite({ isPerpsInvite: false });

    expect(preventClose).toHaveBeenCalled();
    expect(mockCloseDialog).not.toHaveBeenCalled();
    expect(mockReopen).not.toHaveBeenCalled();
  });
});
