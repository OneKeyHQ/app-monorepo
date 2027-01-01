/**
 * @jest-environment jsdom
 */

import type { ReactElement, ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import { holdPerpsInviteForNewWallet } from '@onekeyhq/kit/src/views/ReferFriends/components/AcceptInviteDialog/acceptedPerpsInvite';
import { AcceptInviteDialogContent } from '@onekeyhq/kit/src/views/ReferFriends/components/AcceptInviteDialog/AcceptInviteDialogContent';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  enterWalletAfterOnboarding,
  registerOnboardingCompletion,
} from '../../utils/enterWalletAfterOnboarding';

import { useShowOnboardingInviteCodeDialog } from './OnboardingInviteCodeDialog';

import type { IShowOnboardingInviteCodeDialog } from './OnboardingInviteCodeDialog';

// The whole path of an invite link that no wallet can take: "Create Wallet"
// in the accept dialog, then the end of the next wallet setups and their
// invite dialogs. Both dialogs, the bind hook, the end of a wallet setup and
// the held invite are real; the background services are mocked.

type IFooterProps = {
  onConfirm?: (params: {
    preventClose: () => void;
    close: () => Promise<void>;
  }) => Promise<void>;
};
type IDialogShowParams = {
  dialogContainer: (params: { ref: unknown }) => ReactElement;
  onClose: () => void;
};

const LINK_CODE = 'R7EKUT';
const NEW_WALLET = { id: 'hd-2', name: 'Wallet 2', type: 'hd' } as IDBWallet;
const LATER_WALLET = { id: 'hd-3', name: 'Wallet 3', type: 'hd' } as IDBWallet;
// The address the new wallet binds the invite with.
const NEW_WALLET_ADDRESS = '0x0000000000000000000000000000000000000002';

let mockFooterProps: IFooterProps | undefined;
const mockButtonPress: Record<string, (() => Promise<void>) | undefined> = {};
// What the invite code field holds: pre-filled or typed.
let mockFieldCode = '';
let mockInstallReferralCode: string | undefined;
const mockForm = {
  getValues: (name?: string) =>
    name ? mockFieldCode : { referralCode: mockFieldCode },
  setValue: (_name: string, value: string) => {
    mockFieldCode = value;
  },
  trigger: async () => true,
  setError: jest.fn(),
};
const mockDialogShow = jest.fn<void, [IDialogShowParams]>();
const mockGetWalletInfo = jest.fn(async (walletId: string | undefined) => ({
  wallet: { id: walletId },
  walletId,
  accountId: `${walletId ?? ''}--m/44'/60'/0'/0/0`,
  address: '0x0000000000000000000000000000000000000002',
  networkId: 'evm--1',
  pubkey: 'pubkey',
  isBtcOnlyWallet: false,
}));
const mockBoundReferralCodeWithSignedMessage = jest.fn<
  Promise<boolean>,
  [{ address: string; referralCode: string }]
>(async () => true);
const mockSetWalletReferralCode = jest.fn<Promise<void>, [unknown]>(
  async () => undefined,
);
const mockSetAcceptedPerpsInviteCode = jest.fn<
  Promise<void>,
  [{ address: string; referralCode: string }]
>(async () => undefined);

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
}));

// Deep imports from components (`useForm`, the animation constants) resolve
// to this same mock.
jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  const Form = Object.assign(Container, { Field: Container });
  return {
    __esModule: true,
    ANIMATE_ONLY_OPACITY_TRANSFORM: [],
    AnimatePresence: Container,
    Button: ({
      testID,
      onPress,
    }: {
      testID?: string;
      onPress?: () => Promise<void>;
    }) => {
      if (testID) {
        mockButtonPress[testID] = onPress;
      }
      return null;
    },
    Dialog: {
      Header: () => null,
      Footer: (props: IFooterProps) => {
        mockFooterProps = props;
        return null;
      },
    },
    DialogContainer: ({ renderContent }: { renderContent?: ReactNode }) => (
      <div>{renderContent}</div>
    ),
    EInPageDialogType: {
      inModalPage: 'inModalPage',
      inTabPages: 'inTabPages',
    },
    Form,
    Icon: () => null,
    Illustration: () => null,
    Input: () => null,
    Keyboard: { dismiss: jest.fn() },
    Select: () => null,
    SizableText: Container,
    Skeleton: () => null,
    Spinner: () => null,
    Stack: Container,
    Theme: Container,
    Toast: { error: jest.fn(), success: jest.fn() },
    XStack: Container,
    YStack: Container,
    useDialogInstance: () => ({ close: jest.fn(async () => undefined) }),
    useForm: () => mockForm,
    useInPageDialog: () => ({
      show: (params: IDialogShowParams) => mockDialogShow(params),
    }),
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceReferralCode: {
      getBoundReferralCodeUnsignedMessage: jest.fn(async () => 'message'),
      autoSignBoundReferralCodeMessageByHDWallet: jest.fn(
        async () => '0xsigned',
      ),
      boundReferralCodeWithSignedMessage: (params: {
        address: string;
        referralCode: string;
      }) => mockBoundReferralCodeWithSignedMessage(params),
      setWalletReferralCode: (params: unknown) =>
        mockSetWalletReferralCode(params),
      setCachedInviteCode: jest.fn(async () => undefined),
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
  default: () => ({ pushModal: jest.fn() }),
}));

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: <T,>(fn: () => Promise<T>, deps: unknown[]) => {
      const [result, setResult] = React.useState<T | undefined>(undefined);
      React.useEffect(() => {
        let isActive = true;
        void fn().then((value) => {
          if (isActive) {
            setResult(value);
          }
        });
        return () => {
          isActive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return { result };
    },
  };
});

jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({
    navigationToMessageConfirmAsync: jest.fn(),
  }),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: undefined }),
}));

jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/components/AcceptInviteDialog/InviterAvatar',
  () => ({
    InviterAvatar: () => null,
  }),
);

jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/hooks/useWalletBoundReferralCode/InviteCodeDialog',
  () => ({
    InviteCodeDialog: () => null,
  }),
);

// No wallet at all, so the accept dialog offers "Create Wallet".
jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/hooks/useWalletBoundReferralCode/useAddReferralEvmAddress',
  () => ({
    useAddReferralEvmAddress: () => ({
      addEvmAddress: jest.fn(),
      isAdding: false,
    }),
  }),
);

jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/hooks/useWalletBoundReferralCode/useFetchWalletsWithBoundStatus',
  () => ({
    useFetchWalletsWithBoundStatus: () => ({
      walletsWithStatus: [],
      isWalletReadFailed: false,
      refreshWalletsWithStatus: jest.fn(),
    }),
  }),
);

jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/hooks/useWalletBoundReferralCode/useGetReferralCodeWalletInfo',
  () => ({
    lookupReferralCodeWallet: jest.fn(),
    useGetReferralCodeWalletInfo: () => mockGetWalletInfo,
  }),
);

jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/utils/installReferralAutoFill',
  () => ({
    readInstallReferralAutoFillCode: async () => mockInstallReferralCode,
  }),
);

jest.mock('@onekeyhq/kit/src/utils/toastExistingWalletSwitch', () => ({
  flushPendingExistingWalletSwitchToast: jest.fn(),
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
    referral: {
      page: {
        clickAcceptInviteButton: jest.fn(),
        installReferralAccepted: jest.fn(),
        installReferralOffered: jest.fn(),
        onboardingDialogBindFailed: jest.fn(),
        onboardingDialogShown: jest.fn(),
        onboardingDialogSkipped: jest.fn(),
        onboardingDialogSubmitted: jest.fn(),
        referralBindFailed: jest.fn(),
        referralBindingCompleted: jest.fn(),
      },
    },
  },
}));

jest.mock('@onekeyhq/shared/src/utils/messageUtils', () => ({
  autoFixPersonalSignMessage: ({ message }: { message: string }) => message,
}));

// The success state is held for a moment before the dialog closes.
jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => {
  const actual = jest.requireActual<{ default: Record<string, unknown> }>(
    '@onekeyhq/shared/src/utils/timerUtils',
  );
  return {
    __esModule: true,
    ...actual,
    default: { ...actual.default, wait: async () => undefined },
  };
});

// The accept dialog of an invite link, with no wallet that can take it.
async function pressCreateWallet({
  isPerpsInvite,
}: {
  isPerpsInvite: boolean;
}) {
  mockFooterProps = undefined;
  const view = render(
    <AcceptInviteDialogContent
      referralCode={LINK_CODE}
      isPerpsInvite={isPerpsInvite}
      lookup={{ validity: 'valid', profile: null }}
      initialPostConfig={undefined}
      closeGuard={{ isBinding: false }}
      onReopen={jest.fn()}
    />,
  );
  await act(async () => {
    await mockFooterProps?.onConfirm?.({
      preventClose: jest.fn(),
      close: async () => undefined,
    });
  });
  view.unmount();
}

let mockShowInviteDialog: IShowOnboardingInviteCodeDialog | null = null;
function OnboardingInviteDialogBridge() {
  mockShowInviteDialog = useShowOnboardingInviteCodeDialog();
  return null;
}

let setupCount = 0;
// A wallet setup that reached its ready step: the page with "Enter wallet".
function reachWalletReady({
  wallet = NEW_WALLET,
  isBindable = true,
  routeKey,
}: { wallet?: IDBWallet; isBindable?: boolean; routeKey?: string } = {}) {
  setupCount += 1;
  const key = routeKey ?? `FinalizeWalletSetup-${setupCount}`;
  render(<OnboardingInviteDialogBridge />);
  const leavePage = registerOnboardingCompletion(key, {
    getCreatedWallet: () => wallet,
    getReferralCheck: async () => ({
      data: !isBindable,
      bindable: isBindable,
      reason: isBindable ? undefined : 'already_bound',
    }),
    getInviteDialog: () => mockShowInviteDialog,
    isClosed: () => false,
    closePage: jest.fn(),
    openKeylessAutoConnectDappModal: async () => undefined,
  });
  return { routeKey: key, leavePage };
}

// "Enter wallet": shows the wallet's invite dialog when it can take an invite.
async function enterWallet({ routeKey }: { routeKey: string }) {
  mockDialogShow.mockClear();
  await act(async () => {
    await enterWalletAfterOnboarding(routeKey);
  });
  const [params] = mockDialogShow.mock.calls[0] ?? [];
  if (!params) {
    return undefined;
  }
  const view = render(params.dialogContainer({ ref: null }));
  // The wallet's account and the pre-fill are read after mount.
  await act(async () => undefined);
  return { ...view, dismiss: params.onClose };
}

// The invite dialog the onboarding shows for the wallet just set up.
async function openOnboardingInviteDialog(wallet: IDBWallet = NEW_WALLET) {
  const dialog = await enterWallet(reachWalletReady({ wallet }));
  if (!dialog) {
    throw new OneKeyLocalError('The invite dialog did not open');
  }
  return dialog;
}

async function pressButton(testID: string) {
  await act(async () => {
    await mockButtonPress[testID]?.();
  });
}

async function applyCode(code?: string) {
  if (code !== undefined) {
    mockFieldCode = code;
  }
  await pressButton('onboarding-invite-code-apply');
}

describe('the invite dialog of a wallet created from a Perps invite link', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFieldCode = '';
    mockInstallReferralCode = undefined;
    holdPerpsInviteForNewWallet(undefined);
  });

  it('stores the link code for Perps once the new wallet binds it', async () => {
    await pressCreateWallet({ isPerpsInvite: true });
    await openOnboardingInviteDialog();
    // "Create Wallet" and opening the dialog store nothing.
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();

    await applyCode(LINK_CODE);

    expect(mockBoundReferralCodeWithSignedMessage).toHaveBeenCalledTimes(1);
    expect(mockBoundReferralCodeWithSignedMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        address: NEW_WALLET_ADDRESS,
        referralCode: LINK_CODE,
      }),
    );
    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledTimes(1);
    const args = mockSetAcceptedPerpsInviteCode.mock.calls[0];
    expect(args).toEqual([
      { address: NEW_WALLET_ADDRESS, referralCode: LINK_CODE },
    ]);
    // iOS, Android and the extension send the arguments as JSON.
    expect(JSON.parse(JSON.stringify(args))).toEqual(args);
    // Right after the server bind, before the local bookkeeping.
    expect(
      mockSetAcceptedPerpsInviteCode.mock.invocationCallOrder[0],
    ).toBeLessThan(mockSetWalletReferralCode.mock.invocationCallOrder[0]);
  });

  it('stores the link code when the field was pre-filled with it', async () => {
    mockInstallReferralCode = LINK_CODE;
    await pressCreateWallet({ isPerpsInvite: true });
    await openOnboardingInviteDialog();

    await applyCode();

    expect(mockBoundReferralCodeWithSignedMessage).toHaveBeenCalledWith(
      expect.objectContaining({ referralCode: LINK_CODE }),
    );
    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledTimes(1);
    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledWith({
      address: NEW_WALLET_ADDRESS,
      referralCode: LINK_CODE,
    });
  });

  it('stores nothing when the new wallet binds another code', async () => {
    await pressCreateWallet({ isPerpsInvite: true });
    await openOnboardingInviteDialog();

    await applyCode('OTHER1');

    expect(mockBoundReferralCodeWithSignedMessage).toHaveBeenCalledWith(
      expect.objectContaining({ referralCode: 'OTHER1' }),
    );
    expect(mockSetWalletReferralCode).toHaveBeenCalledTimes(1);
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();
  });

  it('stores nothing when the user skips the dialog', async () => {
    await pressCreateWallet({ isPerpsInvite: true });
    await openOnboardingInviteDialog();
    mockFieldCode = LINK_CODE;

    await pressButton('onboarding-invite-code-skip');

    expect(mockBoundReferralCodeWithSignedMessage).not.toHaveBeenCalled();
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();
  });

  it('stores nothing when the server does not bind the code', async () => {
    mockBoundReferralCodeWithSignedMessage.mockResolvedValueOnce(false);
    await pressCreateWallet({ isPerpsInvite: true });
    await openOnboardingInviteDialog();

    await applyCode(LINK_CODE);

    expect(mockBoundReferralCodeWithSignedMessage).toHaveBeenCalledTimes(1);
    expect(mockSetWalletReferralCode).not.toHaveBeenCalled();
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();
  });

  it('stores nothing when the bind fails, and stores the code on the retry that binds', async () => {
    mockBoundReferralCodeWithSignedMessage.mockRejectedValueOnce(
      new Error('Network Error'),
    );
    await pressCreateWallet({ isPerpsInvite: true });
    await openOnboardingInviteDialog();

    await applyCode(LINK_CODE);
    expect(mockBoundReferralCodeWithSignedMessage).toHaveBeenCalledTimes(1);
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();

    await applyCode(LINK_CODE);
    expect(mockBoundReferralCodeWithSignedMessage).toHaveBeenCalledTimes(2);
    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledTimes(1);
    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledWith({
      address: NEW_WALLET_ADDRESS,
      referralCode: LINK_CODE,
    });
  });

  it('stores nothing for an invite link to another page', async () => {
    await pressCreateWallet({ isPerpsInvite: false });
    await openOnboardingInviteDialog();

    await applyCode(LINK_CODE);

    expect(mockSetWalletReferralCode).toHaveBeenCalledTimes(1);
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();
  });

  it('stores nothing for a wallet set up without an invite link', async () => {
    await openOnboardingInviteDialog();

    await applyCode(LINK_CODE);

    expect(mockSetWalletReferralCode).toHaveBeenCalledTimes(1);
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();
  });

  it('stores the code for the first wallet created only', async () => {
    await pressCreateWallet({ isPerpsInvite: true });
    const first = await openOnboardingInviteDialog();
    await applyCode(LINK_CODE);
    first.unmount();
    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledTimes(1);

    await openOnboardingInviteDialog(LATER_WALLET);
    await applyCode(LINK_CODE);

    expect(mockBoundReferralCodeWithSignedMessage).toHaveBeenCalledTimes(2);
    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledTimes(1);
  });
});

describe('a later wallet after the first wallet set up from a Perps invite link', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFieldCode = '';
    mockInstallReferralCode = undefined;
    holdPerpsInviteForNewWallet(undefined);
  });

  // The later wallet binds the link's code as its wallet invite only.
  async function expectLaterWalletStoresNothing() {
    mockFieldCode = '';
    await openOnboardingInviteDialog(LATER_WALLET);
    await applyCode(LINK_CODE);

    expect(mockBoundReferralCodeWithSignedMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ referralCode: LINK_CODE }),
    );
    expect(mockSetWalletReferralCode).toHaveBeenCalled();
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();
  }

  it('stores nothing after the first wallet skipped its invite dialog', async () => {
    await pressCreateWallet({ isPerpsInvite: true });
    const first = await openOnboardingInviteDialog();
    await pressButton('onboarding-invite-code-skip');
    first.unmount();

    await expectLaterWalletStoresNothing();
  });

  it('stores nothing after the first wallet bound another code', async () => {
    await pressCreateWallet({ isPerpsInvite: true });
    const first = await openOnboardingInviteDialog();
    await applyCode('OTHER1');
    first.unmount();
    expect(mockBoundReferralCodeWithSignedMessage).toHaveBeenCalledTimes(1);

    await expectLaterWalletStoresNothing();
  });

  it('stores nothing after the first wallet closed its invite dialog', async () => {
    await pressCreateWallet({ isPerpsInvite: true });
    const first = await openOnboardingInviteDialog();
    act(() => first.dismiss());
    first.unmount();

    await expectLaterWalletStoresNothing();
  });

  it('stores nothing after a first wallet that got no invite dialog', async () => {
    await pressCreateWallet({ isPerpsInvite: true });
    const dialog = await enterWallet(reachWalletReady({ isBindable: false }));
    expect(dialog).toBeUndefined();

    await expectLaterWalletStoresNothing();
  });

  it('stores nothing after the first wallet left its ready page without entering', async () => {
    await pressCreateWallet({ isPerpsInvite: true });
    reachWalletReady().leavePage();

    await expectLaterWalletStoresNothing();
  });

  it('stores nothing after a failed bind in the first wallet dialog that was then skipped', async () => {
    mockBoundReferralCodeWithSignedMessage.mockRejectedValueOnce(
      new Error('Network Error'),
    );
    await pressCreateWallet({ isPerpsInvite: true });
    const first = await openOnboardingInviteDialog();
    await applyCode(LINK_CODE);
    await pressButton('onboarding-invite-code-skip');
    first.unmount();

    await expectLaterWalletStoresNothing();
  });

  it('keeps the code for a first wallet whose ready page registers again', async () => {
    await pressCreateWallet({ isPerpsInvite: true });
    const { routeKey, leavePage } = reachWalletReady();
    leavePage();
    await enterWallet(reachWalletReady({ routeKey }));

    await applyCode(LINK_CODE);

    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledTimes(1);
    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledWith({
      address: NEW_WALLET_ADDRESS,
      referralCode: LINK_CODE,
    });
  });

  it('stores the code for the wallet set up after another "Create Wallet"', async () => {
    await pressCreateWallet({ isPerpsInvite: true });
    const first = await openOnboardingInviteDialog();
    await pressButton('onboarding-invite-code-skip');
    first.unmount();

    await pressCreateWallet({ isPerpsInvite: true });
    await openOnboardingInviteDialog(LATER_WALLET);
    await applyCode(LINK_CODE);

    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledTimes(1);
    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledWith({
      address: NEW_WALLET_ADDRESS,
      referralCode: LINK_CODE,
    });
  });
});
