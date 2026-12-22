/**
 * @jest-environment jsdom
 */

import type { ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  getHeldPerpsInviteOnBound,
  holdPerpsInviteForNewWallet,
} from './acceptedPerpsInvite';
import { AcceptInviteDialogContent } from './AcceptInviteDialogContent';

type IConfirmBindParams = {
  referralCode: string;
  walletInfo: { walletId: string };
  onBound?: () => Promise<void>;
  onSuccess?: () => void;
};
type IFooterProps = {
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
    useDialogInstance: () => ({ close: jest.fn(async () => undefined) }),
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

jest.mock('../../hooks/useWalletBoundReferralCode', () => {
  const wallet = { id: 'hd-1', name: 'Wallet 1' };
  return {
    useWalletBoundReferralCode: () => ({
      confirmBindReferralCode: mockConfirmBindReferralCode,
    }),
    useFetchWalletsWithBoundStatus: () => ({
      walletsWithStatus: mockHasBindableWallet
        ? [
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
          ]
        : [],
      isWalletReadFailed: false,
      refreshWalletsWithStatus: jest.fn(),
    }),
  };
});

jest.mock('./InviterAvatar', () => ({
  InviterAvatar: () => null,
}));

async function acceptInvite({ isPerpsInvite }: { isPerpsInvite: boolean }) {
  render(
    <AcceptInviteDialogContent
      referralCode="R7EKUT"
      isPerpsInvite={isPerpsInvite}
      lookup={{ validity: 'valid', profile: null }}
      initialPostConfig={undefined}
      closeGuard={{ isBinding: false }}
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

// The address the wallet created after "Create Wallet" binds the invite with.
const NEW_WALLET_ADDRESS = '0x0000000000000000000000000000000000000002';

async function createWallet({ isPerpsInvite }: { isPerpsInvite: boolean }) {
  render(
    <AcceptInviteDialogContent
      referralCode="R7EKUT"
      isPerpsInvite={isPerpsInvite}
      lookup={{ validity: 'valid', profile: null }}
      initialPostConfig={undefined}
      closeGuard={{ isBinding: false }}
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

  it('holds a Perps invite code for the wallet created next, storing nothing yet', async () => {
    const { close } = await createWallet({ isPerpsInvite: true });

    expect(close).toHaveBeenCalledTimes(1);
    expect(mockPushModal).toHaveBeenCalledTimes(1);
    expect(mockConfirmBindReferralCode).not.toHaveBeenCalled();
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();

    // The new wallet's invite dialog binds the same code.
    await getHeldPerpsInviteOnBound({
      referralCode: 'R7EKUT',
      address: NEW_WALLET_ADDRESS,
    })?.();
    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledTimes(1);
    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledWith({
      address: NEW_WALLET_ADDRESS,
      referralCode: 'R7EKUT',
    });
  });

  it('holds nothing for an invite from another page and drops an earlier Perps one', async () => {
    holdPerpsInviteForNewWallet('R7EKUT');

    await createWallet({ isPerpsInvite: false });

    expect(mockPushModal).toHaveBeenCalledTimes(1);
    expect(
      getHeldPerpsInviteOnBound({
        referralCode: 'R7EKUT',
        address: NEW_WALLET_ADDRESS,
      }),
    ).toBeUndefined();
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();
  });
});
