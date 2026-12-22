/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import type {
  ISendConfirmationPreparation,
  ITransferInfo,
} from '@onekeyhq/kit-bg/src/vaults/types';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { InvalidLightningPaymentRequest } from '@onekeyhq/shared/src/errors';
import {
  EModalRoutes,
  EModalSignatureConfirmRoutes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';
import type { IModalSignatureConfirmParamList } from '@onekeyhq/shared/src/routes';
import {
  INVOICE,
  LNURL,
} from '@onekeyhq/shared/src/utils/lnUrlUtils.testFixtures';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import type {
  IBroadcastAcceptedFact,
  ISendTxOnSuccessData,
} from '@onekeyhq/shared/types/tx';

import { useSignatureConfirm } from './useSignatureConfirm';

type IConfirmParams =
  IModalSignatureConfirmParamList[EModalSignatureConfirmRoutes.TxConfirm];

const mockWaitForPrerequisite = jest.fn<Promise<boolean>, [unknown]>();
const mockPush = jest.fn<void, [string, IConfirmParams]>();
const mockPushModal = jest.fn();
const mockPushConfirmSheet = jest.fn();
const mockMarkEarnSent = jest.fn();
const mockCaptureEarnWindowReturn = jest.fn(
  (
    _label: EEarnLabels | undefined,
    _scope: { accountId: string; networkId: string },
  ) => mockMarkEarnSent,
);
const mockPreActionsBeforeConfirm = jest.fn(
  async (_params: unknown): Promise<Record<string, never>> => ({}),
);
// Most cases cover the page from before the redesign, which only the dev
// setting brings back; the confirm sheet cases switch it off again.
const mockDevSettings = {
  enabled: true,
  settings: { legacyConfirmLayout: true },
};
const mockPrepareUnsigned = jest.fn<Promise<IUnsignedTxPro>, [unknown]>();
const mockPrepareUnsignedTxs = jest.fn<
  Promise<IUnsignedTxPro[]>,
  [{ unsignedTxs: IUnsignedTxPro[] }]
>();
const mockPrerequisite = jest.fn<
  ISendConfirmationPreparation['prerequisite'],
  []
>();

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('./transactionConfirmationUtils', () => ({
  ...jest.requireActual<typeof import('./transactionConfirmationUtils')>(
    './transactionConfirmationUtils',
  ),
  waitForSendPrerequisite: (params: unknown) => mockWaitForPrerequisite(params),
}));

jest.mock('./useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    push: mockPush,
    // The wallet's own sheet is pushed as a route of its own, never navigated to.
    dispatch: (action: {
      type: string;
      payload: { name: string; params: IConfirmParams };
    }) => {
      if (action.type === 'PUSH') {
        mockPush(action.payload.name, action.payload.params);
      }
    },
    pushModal: mockPushModal,
    pushConfirmSheet: mockPushConfirmSheet,
  }),
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  getDevSettingsNewConfirmLayout: (devSettings: {
    enabled?: boolean;
    settings?: { legacyConfirmLayout?: boolean };
  }) => !(devSettings.enabled && devSettings.settings?.legacyConfirmLayout),
  useDevSettingsPersistAtom: () => [mockDevSettings],
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    ...jest.requireActual<{ default: Record<string, unknown> }>(
      '@onekeyhq/shared/src/platformEnv',
    ).default,
    isNativeIOS: false,
    isNativeIOSPad: false,
    isNativeAndroid: false,
  },
}));

const mockPlatformEnv = jest.requireMock<{
  default: {
    isNativeIOS: boolean;
    isNativeIOSPad: boolean;
    isNativeAndroid: boolean;
  };
}>('@onekeyhq/shared/src/platformEnv').default;

const mockReleaseUnsignedTxs = jest.fn(async (_params: unknown) => undefined);
// The keyboard goes away at once unless a case holds it
const mockDismissKeyboard = jest.fn(() => Promise.resolve());

jest.mock('@onekeyhq/shared/src/keyboard', () => ({
  ...jest.requireActual<typeof import('@onekeyhq/shared/src/keyboard')>(
    '@onekeyhq/shared/src/keyboard',
  ),
  dismissKeyboardWithDelay: () => mockDismissKeyboard(),
}));

jest.mock('../views/Earn/earnWindowReturn', () => ({
  captureEarnWindowReturnOnSend: (
    label: EEarnLabels | undefined,
    scope: { accountId: string; networkId: string },
  ) => mockCaptureEarnWindowReturn(label, scope),
}));

jest.mock('../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: {
      getVaultSettings: async ({ networkId }: { networkId: string }) => ({
        prepareSendConfirmation: networkId.startsWith('starknet--'),
      }),
    },
    serviceSignatureConfirm: {
      preActionsBeforeConfirm: async (
        params: unknown,
      ): Promise<Record<string, never>> => mockPreActionsBeforeConfirm(params),
    },
    serviceSend: {
      prepareSendConfirmation: async (params: {
        unsignedTxs: IUnsignedTxPro[];
      }) => ({
        unsignedTxs: await mockPrepareUnsignedTxs(params),
        prerequisite: mockPrerequisite(),
      }),
      prepareSendConfirmUnsignedTx: (params: unknown) =>
        mockPrepareUnsigned(params),
      releaseUnsignedTxs: (params: unknown) => mockReleaseUnsignedTxs(params),
    },
  },
}));

describe('useSignatureConfirm', () => {
  const unsignedTx = {} as IUnsignedTxPro;

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrepareUnsigned.mockResolvedValue(unsignedTx);
    mockPrepareUnsignedTxs.mockImplementation(
      async (params) => params.unsignedTxs,
    );
  });

  it.each(['deposit', 'withdraw', 'transfer'] as const)(
    'prepares a %s intent once through the ordinary vault route',
    async (starknetPrivacyKind) => {
      const sender = { accountId: 'account', networkId: 'starknet--mainnet' };
      const transfersInfo: ITransferInfo[] = [
        { from: '0x12', to: '0x34', amount: '0.5', starknetPrivacyKind },
      ];
      const ui = renderHook(() => useSignatureConfirm(sender));
      await act(async () =>
        ui.result.current.navigationToTxConfirm({
          transfersInfo,
          sameModal: true,
        }),
      );
      expect(mockPrepareUnsigned).toHaveBeenCalledTimes(1);
      expect(mockPrepareUnsigned).toHaveBeenCalledWith(
        expect.objectContaining({ ...sender, transfersInfo }),
      );
      expect(mockPush).toHaveBeenCalledWith(
        EModalSignatureConfirmRoutes.TxConfirm,
        expect.objectContaining({ unsignedTxs: [unsignedTx] }),
      );
    },
  );

  it.each([true, false])(
    'opens the transfer only after its prerequisite confirms (submit=%s)',
    async (submit) => {
      const deployTx = {
        encodedTx: { type: 'DEPLOY_ACCOUNT' },
      } as IUnsignedTxPro;
      const transfersInfo = [{ to: '0x123', amount: '1' }] as ITransferInfo[];
      const transferTx = {
        encodedTx: { type: 'INVOKE', deploymentDependency: true },
        transfersInfo,
      } as IUnsignedTxPro;
      const rebuiltTransfer = {
        encodedTx: { type: 'INVOKE' },
      } as IUnsignedTxPro;
      mockPrepareUnsignedTxs.mockResolvedValueOnce([transferTx]);
      mockPrerequisite.mockReturnValueOnce({
        unsignedTx: deployTx,
        transfersInfo,
      });
      mockPrepareUnsigned
        .mockResolvedValueOnce(transferTx)
        .mockResolvedValueOnce(rebuiltTransfer);
      let acceptReceipt!: (confirmed: boolean) => void;
      mockWaitForPrerequisite.mockReturnValueOnce(
        new Promise((resolve) => {
          acceptReceipt = resolve;
        }),
      );
      const onCancel = jest.fn();
      const { result } = renderHook(() =>
        useSignatureConfirm({
          accountId: 'account-id',
          networkId: 'starknet--mainnet',
        }),
      );

      const attempt = result.current.navigationToTxConfirm({
        transfersInfo,
        prerequisites: { isCurrent: () => true },
        sameModal: true,
        onCancel,
      });
      await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
      const [, first] = mockPush.mock.calls[0];
      expect(first.unsignedTxs).toEqual([deployTx]);
      expect(first.transactionStep).toEqual({ step: 1, total: 2 });
      expect(first.popStack).toBe(false);
      if (!submit) {
        first.onCancel?.();
        await attempt;
        expect(onCancel).toHaveBeenCalledTimes(1);
        expect(mockWaitForPrerequisite).not.toHaveBeenCalled();
        expect(mockPush).toHaveBeenCalledTimes(1);
        return;
      }

      first.onSuccess?.([{ signedTx: { txid: '0x123' } }] as Parameters<
        NonNullable<IConfirmParams['onSuccess']>
      >[0]);
      await waitFor(() =>
        expect(mockWaitForPrerequisite).toHaveBeenCalledWith(
          expect.objectContaining({ txid: '0x123' }),
        ),
      );
      expect(mockPush).toHaveBeenCalledTimes(1);
      acceptReceipt(true);
      await attempt;
      expect(mockPush).toHaveBeenCalledTimes(2);
      const [, second] = mockPush.mock.calls[1];
      expect(second.unsignedTxs).toEqual([rebuiltTransfer]);
      expect(second.transactionStep).toEqual({ step: 2, total: 2 });
    },
  );

  it.each([false, true])(
    'passes chain-prepared activation and transfer to the existing confirmation (sameModal=%s)',
    async (sameModal) => {
      const activation = { uuid: 'activation' } as IUnsignedTxPro;
      const transfer = { uuid: 'transfer' } as IUnsignedTxPro;
      mockPrepareUnsignedTxs.mockResolvedValueOnce([activation, transfer]);
      const { result } = renderHook(() =>
        useSignatureConfirm({
          accountId: 'account-id',
          networkId: 'starknet--mainnet',
        }),
      );
      await act(async () => {
        await result.current.navigationToTxConfirm({ sameModal });
      });
      expect(mockPreActionsBeforeConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ unsignedTxs: [activation, transfer] }),
      );
      if (sameModal) {
        expect(mockPush).toHaveBeenCalledWith(
          EModalSignatureConfirmRoutes.TxConfirm,
          expect.objectContaining({ unsignedTxs: [activation, transfer] }),
        );
      } else {
        expect(mockPushModal).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({
            params: expect.objectContaining({
              unsignedTxs: [activation, transfer],
            }),
          }),
        );
      }
    },
  );

  it.each([false, true])(
    'forwards opt-in batch identity protection through confirmation (sameModal=%s)',
    async (sameModal) => {
      const { result } = renderHook(() =>
        useSignatureConfirm({ accountId: 'account-id', networkId: 'evm--1' }),
      );
      await act(async () => {
        await result.current.normalizeTxConfirm({
          unsignedTxs: [unsignedTx],
          sameModal,
          preserveBatchTxIds: true,
        });
      });
      if (sameModal) {
        expect(mockPush).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({ preserveBatchTxIds: true }),
        );
      } else {
        expect(mockPushModal).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({
            params: expect.objectContaining({ preserveBatchTxIds: true }),
          }),
        );
      }
    },
  );

  it('binds the Earn return ticket when opening confirmation and releases it on send', async () => {
    const onSuccess = jest.fn();
    const onLate = jest.fn();
    const { result } = renderHook(() =>
      useSignatureConfirm({ accountId: 'account-id', networkId: 'network-id' }),
    );
    await act(async () => {
      await result.current.normalizeTxConfirm({
        unsignedTxs: [unsignedTx],
        sameModal: true,
        stakingInfo: {
          protocol: 'EtherFi',
          label: EEarnLabels.Stake,
          tags: [],
        },
        onSuccess,
        onLateBroadcastAccepted: onLate,
      });
    });
    expect(mockCaptureEarnWindowReturn).toHaveBeenCalledWith(
      EEarnLabels.Stake,
      {
        accountId: 'account-id',
        networkId: 'network-id',
      },
    );
    const route = mockPush.mock.calls[0][1] as {
      onSuccess: (data: ISendTxOnSuccessData[]) => void;
      onLateBroadcastAccepted: (fact: IBroadcastAcceptedFact) => void;
    };
    const fact = {
      uuid: 'attempt',
      accountId: 'account-id',
      networkId: 'network-id',
      txid: 'txid',
    };
    route.onSuccess([]);
    route.onLateBroadcastAccepted({ ...fact, accountId: 'other-account' });
    expect(mockMarkEarnSent).toHaveBeenCalledTimes(1);
    route.onLateBroadcastAccepted(fact);
    expect(mockMarkEarnSent).toHaveBeenCalledTimes(2);
    expect(onSuccess).toHaveBeenCalledWith([]);
    expect(onLate).toHaveBeenCalledWith(fact);
  });

  it('does not clear an Earn return ticket for signing without broadcast', async () => {
    const { result } = renderHook(() =>
      useSignatureConfirm({ accountId: 'account-id', networkId: 'network-id' }),
    );
    await act(async () => {
      await result.current.normalizeTxConfirm({
        unsignedTxs: [unsignedTx],
        sameModal: true,
        signOnly: true,
        stakingInfo: {
          protocol: 'EtherFi',
          label: EEarnLabels.Stake,
          tags: [],
        },
      });
    });
    expect(mockCaptureEarnWindowReturn).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'passes the late broadcast observer to the confirmation route (sameModal=%s)',
    async (sameModal) => {
      const onLateBroadcastAccepted = jest.fn();
      const { result } = renderHook(() =>
        useSignatureConfirm({
          accountId: 'account-id',
          networkId: 'network-id',
        }),
      );
      await act(async () => {
        await result.current.navigationToTxConfirm({
          unsignedTx,
          sameModal,
          onLateBroadcastAccepted,
        });
      });
      if (sameModal) {
        expect(mockPush).toHaveBeenCalledWith(
          EModalSignatureConfirmRoutes.TxConfirm,
          expect.objectContaining({ onLateBroadcastAccepted }),
        );
      } else {
        expect(mockPushModal).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({
            params: expect.objectContaining({ onLateBroadcastAccepted }),
          }),
        );
      }
    },
  );

  it.each([false, true])(
    'passes the pre-action lifecycle observer to confirmation (sameModal=%s)',
    async (sameModal) => {
      const onPreActionsLifecycle = jest.fn();
      const { result } = renderHook(() =>
        useSignatureConfirm({
          accountId: 'account-id',
          networkId: 'network-id',
        }),
      );
      await act(async () => {
        await result.current.navigationToTxConfirm({
          unsignedTx,
          sameModal,
          onPreActionsLifecycle,
        });
      });
      if (sameModal) {
        expect(mockPush).toHaveBeenCalledWith(
          EModalSignatureConfirmRoutes.TxConfirm,
          expect.objectContaining({ onPreActionsLifecycle }),
        );
      } else {
        expect(mockPushModal).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({
            params: expect.objectContaining({ onPreActionsLifecycle }),
          }),
        );
      }
    },
  );

  it.each([false, true])(
    'preserves setup error semantics (onFail present=%s)',
    async (hasOnFail) => {
      const error = new Error('prepare failed');
      mockPrepareUnsigned.mockRejectedValueOnce(error);
      const onFail = jest.fn();
      const onConfirmationFail = jest.fn();
      const { result } = renderHook(() =>
        useSignatureConfirm({
          accountId: 'account-id',
          networkId: 'network-id',
        }),
      );
      const promise = result.current.navigationToTxConfirm({
        onFail: hasOnFail ? onFail : undefined,
        onConfirmationFail,
      });
      if (hasOnFail) {
        await expect(promise).resolves.toBeUndefined();
        expect(onFail).toHaveBeenCalledWith(error);
      } else {
        await expect(promise).rejects.toBe(error);
        expect(onFail).not.toHaveBeenCalled();
      }
      expect(onConfirmationFail).not.toHaveBeenCalled();
    },
  );

  it.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ])(
    'routes synchronous confirmation failures separately (sameModal=%s, onFail=%s)',
    async (sameModal, hasOnFail) => {
      const error = new Error('confirmation failed');
      const onFail = jest.fn();
      const onConfirmationFail = jest.fn();
      const { result } = renderHook(() =>
        useSignatureConfirm({
          accountId: 'account-id',
          networkId: 'network-id',
        }),
      );
      const push = sameModal ? mockPush : mockPushModal;
      push.mockImplementationOnce(
        (
          _route: unknown,
          args: {
            params?: { onFail?: (e: Error) => void };
            onFail?: (e: Error) => void;
          },
        ) => {
          (sameModal ? args.onFail : args.params?.onFail)?.(error);
        },
      );
      await result.current.navigationToTxConfirm({
        unsignedTxs: [unsignedTx],
        sameModal,
        onFail: hasOnFail ? onFail : undefined,
        onConfirmationFail,
      });
      expect(onConfirmationFail).toHaveBeenCalledWith(error);
      expect(onFail).not.toHaveBeenCalled();
    },
  );

  it('keeps BOLT11 confirmation and its failure observer', async () => {
    const onConfirmationFail = jest.fn();
    const { result } = renderHook(() =>
      useSignatureConfirm({
        accountId: 'account-id',
        networkId: getNetworkIdsMap().lightning,
      }),
    );
    await result.current.navigationToTxConfirm({
      transfersInfo: [{ to: INVOICE } as ITransferInfo],
      unsignedTxs: [unsignedTx],
      sameModal: true,
      onConfirmationFail,
    });
    expect(mockPush).toHaveBeenCalledWith(
      EModalSignatureConfirmRoutes.TxConfirm,
      expect.objectContaining({ onFail: onConfirmationFail }),
    );
  });

  it('keeps the legacy confirmation failure handler when no observer is provided', async () => {
    const onFail = jest.fn();
    const error = new Error('confirmation failed');
    const { result } = renderHook(() =>
      useSignatureConfirm({ accountId: 'account-id', networkId: 'network-id' }),
    );
    mockPush.mockImplementationOnce(
      (_route: unknown, args: { onFail?: (e: Error) => void }) =>
        args.onFail?.(error),
    );
    await result.current.navigationToTxConfirm({
      unsignedTxs: [unsignedTx],
      sameModal: true,
      onFail,
    });
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(onFail).toHaveBeenCalledWith(error);
  });

  it('does not pass the confirmation observer into unsigned transaction preparation', async () => {
    const onConfirmationFail = jest.fn();
    const { result } = renderHook(() =>
      useSignatureConfirm({ accountId: 'account-id', networkId: 'network-id' }),
    );
    await result.current.navigationToTxConfirm({ onConfirmationFail });
    expect(mockPrepareUnsigned).toHaveBeenCalledTimes(1);
    expect(mockPrepareUnsignedTxs).not.toHaveBeenCalled();
    expect(mockPrepareUnsigned.mock.calls[0][0]).not.toHaveProperty(
      'onConfirmationFail',
    );
  });

  it.each([LNURL, 'lightning:satoshi@example.com'])(
    'stops %s before preparing or confirming any transaction',
    async (to) => {
      const onFail = jest.fn();
      const onConfirmationFail = jest.fn();
      const { result } = renderHook(() =>
        useSignatureConfirm({
          accountId: 'account-id',
          networkId: getNetworkIdsMap().lightning,
        }),
      );
      const params = {
        transfersInfo: [{ to } as ITransferInfo],
        onConfirmationFail,
      };
      await expect(
        result.current.navigationToTxConfirm(params),
      ).rejects.toBeInstanceOf(InvalidLightningPaymentRequest);
      await result.current.navigationToTxConfirm({ ...params, onFail });
      expect(onFail).toHaveBeenCalledWith(
        expect.any(InvalidLightningPaymentRequest),
      );
      expect(onConfirmationFail).not.toHaveBeenCalled();
      expect(mockPrepareUnsigned).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
    },
  );

  it('opens Private Send directly in TxConfirm', async () => {
    const { result } = renderHook(() =>
      useSignatureConfirm({ accountId: 'account-id', networkId: 'network-id' }),
    );

    await act(async () => {
      await result.current.normalizeTxConfirm({
        unsignedTxs: [unsignedTx],
        sameModal: true,
        isInternalSwap: true,
        transferPayload: {
          amountToSend: '1',
          isMaxSend: false,
          isNFT: false,
          isPrivateSend: true,
          originalRecipient: 'recipient',
        },
      });
    });

    expect(mockPush).toHaveBeenCalledWith(
      EModalSignatureConfirmRoutes.TxConfirm,
      expect.objectContaining({
        unsignedTxs: [unsignedTx],
        gasAccountScenario: 'privateSend',
        transferPayload: expect.objectContaining({ isPrivateSend: true }),
      }),
    );
  });

  it('keeps regular internal swaps on TxConfirmFromSwap', async () => {
    const { result } = renderHook(() =>
      useSignatureConfirm({ accountId: 'account-id', networkId: 'network-id' }),
    );

    await act(async () => {
      await result.current.normalizeTxConfirm({
        unsignedTxs: [unsignedTx],
        sameModal: true,
        isInternalSwap: true,
      });
    });

    expect(mockPush).toHaveBeenCalledWith(
      EModalSignatureConfirmRoutes.TxConfirmFromSwap,
      expect.objectContaining({
        unsignedTxs: [unsignedTx],
        gasAccountScenario: 'swap',
      }),
    );
  });

  it('opens a confirmation on its own as a modal without the sheet', async () => {
    const { result } = renderHook(() =>
      useSignatureConfirm({ accountId: 'account-id', networkId: 'network-id' }),
    );

    await act(async () => {
      await result.current.normalizeTxConfirm({
        unsignedTxs: [unsignedTx],
        isInternalSwap: true,
      });
      result.current.navigationToMessageConfirm({
        accountId: 'account-id',
        networkId: 'network-id',
        unsignedMessage: {
          type: EMessageTypesEth.PERSONAL_SIGN,
          message: 'hello',
        },
      });
    });

    expect(mockPushModal).toHaveBeenCalledTimes(2);
    expect(mockPushModal).toHaveBeenCalledWith(
      EModalRoutes.SignatureConfirmModal,
      expect.objectContaining({
        screen: EModalSignatureConfirmRoutes.TxConfirmFromSwap,
      }),
    );
    expect(mockPushModal).toHaveBeenCalledWith(
      EModalRoutes.SignatureConfirmModal,
      expect.objectContaining({
        screen: EModalSignatureConfirmRoutes.MessageConfirm,
      }),
    );
    expect(mockPushConfirmSheet).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'does not open a stale confirmation after async preparation (sameModal=%s)',
    async (sameModal) => {
      let resolvePreparation!: (value: Record<string, never>) => void;
      mockPreActionsBeforeConfirm.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePreparation = resolve;
          }),
      );
      let active = true;
      const { result } = renderHook(() =>
        useSignatureConfirm({
          accountId: 'account-id',
          networkId: 'network-id',
        }),
      );
      let navigation!: Promise<void>;
      await act(async () => {
        navigation = result.current.normalizeTxConfirm({
          unsignedTxs: [unsignedTx],
          sameModal,
          isInternalSwap: true,
          isNavigationCurrent: () => active,
        });
      });
      await act(async () => {
        active = false;
        resolvePreparation({});
        await navigation;
      });
      expect(mockPush).not.toHaveBeenCalled();
      expect(mockPushModal).not.toHaveBeenCalled();
    },
  );

  describe('Lightning Self-Custody', () => {
    const sparkNetworkId = 'lightningspark--0';
    const transfersInfo = (to: string) =>
      [{ from: '', to, amount: '0' }] as ITransferInfo[];
    const renderSpark = () =>
      renderHook(() =>
        useSignatureConfirm({
          accountId: 'account-id',
          networkId: sparkNetworkId,
        }),
      );

    it('sends a valid BOLT11 invoice to the confirm page', async () => {
      const { result } = renderSpark();

      await act(async () => {
        await result.current.navigationToTxConfirm({
          transfersInfo: transfersInfo(INVOICE),
          sameModal: true,
        });
      });

      expect(mockPush).toHaveBeenCalledWith(
        EModalSignatureConfirmRoutes.TxConfirm,
        expect.objectContaining({ unsignedTxs: [unsignedTx] }),
      );
    });

    it.each([LNURL, 'lightning:satoshi@example.com'])(
      'stops %s before preparing or confirming any transaction',
      async (to) => {
        const onFail = jest.fn();
        const onConfirmationFail = jest.fn();
        const { result } = renderSpark();

        await act(async () => {
          await result.current.navigationToTxConfirm({
            transfersInfo: transfersInfo(to),
            sameModal: true,
            onFail,
            onConfirmationFail,
          });
        });

        expect(onFail).toHaveBeenCalledWith(
          expect.any(InvalidLightningPaymentRequest),
        );
        expect(onConfirmationFail).not.toHaveBeenCalled();
        expect(mockPrepareUnsigned).not.toHaveBeenCalled();
        expect(mockPush).not.toHaveBeenCalled();
      },
    );
  });

  describe('the wallet send on iPhone with the new confirm page', () => {
    beforeEach(() => {
      mockPlatformEnv.isNativeIOS = true;
      mockPlatformEnv.isNativeIOSPad = false;
      mockDevSettings.settings.legacyConfirmLayout = false;
    });
    afterEach(() => {
      mockPlatformEnv.isNativeIOS = false;
      mockDevSettings.settings.legacyConfirmLayout = true;
    });

    const sendFromForm = async (
      unsignedTxs: IUnsignedTxPro[] = [unsignedTx],
    ) => {
      const { result } = renderHook(() =>
        useSignatureConfirm({
          accountId: 'account-id',
          networkId: 'network-id',
        }),
      );
      await act(async () => {
        await result.current.normalizeTxConfirm({
          unsignedTxs,
          sameModal: true,
          isInternalTransfer: true,
        });
      });
    };

    it('floats the confirmation in its sheet over the form', async () => {
      await sendFromForm();

      expect(mockPush).toHaveBeenCalledTimes(1);
      expect(mockPush).toHaveBeenCalledWith(ERootRoutes.ConfirmSheet, {
        screen: EModalRoutes.SignatureConfirmModal,
        params: {
          screen: EModalSignatureConfirmRoutes.TxConfirm,
          params: expect.objectContaining({
            unsignedTxs: [unsignedTx],
            isOverSendForm: true,
          }),
        },
      });
    });

    it('attaches the sheet to the bottom on Android the same way', async () => {
      mockPlatformEnv.isNativeIOS = false;
      mockPlatformEnv.isNativeAndroid = true;
      try {
        await sendFromForm();
      } finally {
        mockPlatformEnv.isNativeAndroid = false;
      }

      expect(mockPush).toHaveBeenCalledWith(ERootRoutes.ConfirmSheet, {
        screen: EModalRoutes.SignatureConfirmModal,
        params: {
          screen: EModalSignatureConfirmRoutes.TxConfirm,
          params: expect.objectContaining({ isOverSendForm: true }),
        },
      });
    });

    it('floats several requests at once over the form too', async () => {
      await sendFromForm([unsignedTx, unsignedTx]);

      expect(mockPush).toHaveBeenCalledWith(ERootRoutes.ConfirmSheet, {
        screen: EModalRoutes.SignatureConfirmModal,
        params: {
          screen: EModalSignatureConfirmRoutes.TxConfirm,
          params: expect.objectContaining({
            unsignedTxs: [unsignedTx, unsignedTx],
            isOverSendForm: true,
          }),
        },
      });
    });

    it('keeps the iPad on the form’s own stack', async () => {
      mockPlatformEnv.isNativeIOSPad = true;
      try {
        await sendFromForm();
      } finally {
        mockPlatformEnv.isNativeIOSPad = false;
      }

      expect(mockPush).toHaveBeenCalledTimes(1);
      const [routeName, params] = mockPush.mock.calls[0] as [string, object];
      expect(routeName).toBe(EModalSignatureConfirmRoutes.TxConfirm);
      expect(params).not.toHaveProperty('isOverSendForm');
      expect(mockPushConfirmSheet).not.toHaveBeenCalled();
    });

    it('floats a form’s request that opts in (a private send) over the form', async () => {
      const { result } = renderHook(() =>
        useSignatureConfirm({
          accountId: 'account-id',
          networkId: 'network-id',
        }),
      );
      mockPrepareUnsigned.mockResolvedValueOnce(unsignedTx);
      await act(async () => {
        await result.current.normalizeTxConfirm({
          transfersInfo: [{ from: '0xme', to: '0xpayin', amount: '1' }],
          sameModal: true,
          floatsOverForm: true,
          isInternalSwap: true,
          transferPayload: {
            amountToSend: '1',
            isMaxSend: false,
            isNFT: false,
            isPrivateSend: true,
            originalRecipient: 'recipient',
          },
        });
      });

      expect(mockPush).toHaveBeenCalledWith(ERootRoutes.ConfirmSheet, {
        screen: EModalRoutes.SignatureConfirmModal,
        params: {
          screen: EModalSignatureConfirmRoutes.TxConfirm,
          params: expect.objectContaining({
            isOverSendForm: true,
            gasAccountScenario: 'privateSend',
          }),
        },
      });
      // Only the navigation reads it: the request is built as before.
      expect(mockPrepareUnsigned).toHaveBeenCalledWith(
        expect.not.objectContaining({ floatsOverForm: true }),
      );
    });

    it('keeps a form that doesn’t opt in (a site’s payment page) on its own stack', async () => {
      const { result } = renderHook(() =>
        useSignatureConfirm({
          accountId: 'account-id',
          networkId: 'network-id',
        }),
      );
      await act(async () => {
        await result.current.normalizeTxConfirm({
          unsignedTxs: [unsignedTx],
          sameModal: true,
        });
      });

      expect(mockPush).toHaveBeenCalledWith(
        EModalSignatureConfirmRoutes.TxConfirm,
        expect.not.objectContaining({ isOverSendForm: true }),
      );
      expect(mockPushConfirmSheet).not.toHaveBeenCalled();
    });

    it('floats a confirmation opened on its own (Earn, a swap) over the page it comes from', async () => {
      const { result } = renderHook(() =>
        useSignatureConfirm({
          accountId: 'account-id',
          networkId: 'network-id',
        }),
      );
      await act(async () => {
        await result.current.normalizeTxConfirm({
          unsignedTxs: [unsignedTx],
          isInternalSwap: true,
        });
      });

      expect(mockPushConfirmSheet).toHaveBeenCalledWith(
        EModalRoutes.SignatureConfirmModal,
        {
          screen: EModalSignatureConfirmRoutes.TxConfirmFromSwap,
          params: expect.objectContaining({
            unsignedTxs: [unsignedTx],
            gasAccountScenario: 'swap',
          }),
        },
      );
      expect(mockPushModal).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
    });

    // Another stake picked while the keyboard goes away ends the withdrawal
    // there: its confirmation never opens over the stake now picked
    it.each([
      {
        name: 'over the form',
        where: { sameModal: true, floatsOverForm: true },
      },
      { name: 'over the page', where: {} },
    ])(
      'opens nothing $name for a request left during the keyboard wait',
      async ({ where }) => {
        let keyboardGone!: () => void;
        mockDismissKeyboard.mockImplementationOnce(
          () =>
            new Promise<void>((resolve) => {
              keyboardGone = resolve;
            }),
        );
        let active = true;
        const { result } = renderHook(() =>
          useSignatureConfirm({
            accountId: 'account-id',
            networkId: 'network-id',
          }),
        );
        let navigation!: Promise<void>;
        await act(async () => {
          navigation = result.current.normalizeTxConfirm({
            unsignedTxs: [unsignedTx],
            isInternalSwap: true,
            isNavigationCurrent: () => active,
            ...where,
          });
        });
        await waitFor(() =>
          expect(mockDismissKeyboard).toHaveBeenCalledTimes(1),
        );
        await act(async () => {
          active = false;
          keyboardGone();
          await navigation;
        });
        expect(mockPush).not.toHaveBeenCalled();
        expect(mockPushConfirmSheet).not.toHaveBeenCalled();
        expect(mockPushModal).not.toHaveBeenCalled();
      },
    );

    it('floats a message the wallet asks for', async () => {
      const { result } = renderHook(() =>
        useSignatureConfirm({
          accountId: 'account-id',
          networkId: 'network-id',
        }),
      );
      await act(async () => {
        result.current.navigationToMessageConfirm({
          accountId: 'account-id',
          networkId: 'network-id',
          unsignedMessage: {
            type: EMessageTypesEth.PERSONAL_SIGN,
            message: 'hello',
          },
          walletInternalSign: true,
        });
        await Promise.resolve();
      });

      expect(mockPushConfirmSheet).toHaveBeenCalledWith(
        EModalRoutes.SignatureConfirmModal,
        {
          screen: EModalSignatureConfirmRoutes.MessageConfirm,
          params: expect.objectContaining({ walletInternalSign: true }),
        },
      );
      expect(mockPushModal).not.toHaveBeenCalled();
    });

    describe('a token send that opens at once on what its form knew', () => {
      const built = { uuid: 'built' } as IUnsignedTxPro;
      const transferPayload = {
        amountToSend: '0.0001',
        isMaxSend: false,
        isNFT: false,
        originalRecipient: '0xrecipient',
        tokenInfo: {
          address: '',
          decimals: 18,
          isNative: true,
          logoURI: '',
          name: 'Ethereum',
          symbol: 'ETH',
        },
      };
      let finishBuild: (unsignedTx: IUnsignedTxPro) => void = () => {};
      let failBuild: (error: Error) => void = () => {};
      beforeEach(() => {
        mockPrepareUnsigned.mockImplementation(
          () =>
            new Promise((resolve, reject) => {
              finishBuild = resolve;
              failBuild = reject;
            }),
        );
      });

      const startSend = async (
        callbacks: {
          onCancel?: () => void;
          onFail?: (error: Error) => void;
        },
        networkId = 'network-id',
      ) => {
        const { result } = renderHook(() =>
          useSignatureConfirm({ accountId: 'account-id', networkId }),
        );
        let sending: Promise<void> = Promise.resolve();
        await act(async () => {
          sending = result.current.normalizeTxConfirm({
            transfersInfo: [
              { from: '0xme', to: '0xrecipient', amount: '0.0001' },
            ],
            transferPayload,
            sameModal: true,
            isInternalTransfer: true,
            ...callbacks,
          });
        });
        const pushed = mockPush.mock.calls[0]?.[1] as unknown as
          | {
              params: {
                params: {
                  unsignedTxs: IUnsignedTxPro[];
                  opening?: {
                    preview: unknown;
                    request: Promise<unknown>;
                    onLeave: () => void;
                    onClosed: () => void;
                  };
                };
              };
            }
          | undefined;
        return { sending, opening: pushed?.params.params.opening };
      };

      it('opens the sheet before the request is built, then hands the built request over', async () => {
        const { sending, opening } = await startSend({});

        expect(mockPush).toHaveBeenCalledWith(
          ERootRoutes.ConfirmSheet,
          expect.objectContaining({
            params: expect.objectContaining({
              screen: EModalSignatureConfirmRoutes.TxConfirm,
            }),
          }),
        );
        expect(opening?.preview).toEqual({
          tokenInfo: transferPayload.tokenInfo,
          amount: '0.0001',
          toAddress: '0xrecipient',
        });
        await act(async () => {
          finishBuild(built);
          await sending;
        });
        await expect(opening?.request).resolves.toEqual(
          expect.objectContaining({
            unsignedTxs: [built],
            isOverSendForm: true,
          }),
        );
        expect(mockPush).toHaveBeenCalledTimes(1);
      });

      it('releases a request built after its sheet was left, and counts as a cancel', async () => {
        const onCancel = jest.fn();
        const { sending, opening } = await startSend({ onCancel });

        opening?.onLeave();
        await act(async () => {
          finishBuild(built);
          await sending;
        });

        await expect(opening?.request).resolves.toBeUndefined();
        expect(mockReleaseUnsignedTxs).toHaveBeenCalledWith({
          networkId: 'network-id',
          accountId: 'account-id',
          unsignedTxs: [built],
        });
        expect(onCancel).toHaveBeenCalledTimes(1);
      });

      it('closes the sheet when the request can’t be built, the error going to the form', async () => {
        const onFail = jest.fn();
        const { sending, opening } = await startSend({ onFail });
        const error = new Error('no nonce');

        await act(async () => {
          failBuild(error);
          await sending;
        });

        await expect(opening?.request).resolves.toBeUndefined();
        expect(onFail).toHaveBeenCalledWith(error);
        expect(mockReleaseUnsignedTxs).not.toHaveBeenCalled();
      });

      const transfersInfo = [
        { from: '0xme', to: '0xrecipient', amount: '0.0001' },
      ];
      const deployment = { uuid: 'deployment' } as IUnsignedTxPro;

      it('closes the sheet when another request comes first, and opens one anew after it', async () => {
        mockPrerequisite.mockReturnValueOnce({
          unsignedTx: deployment,
          transfersInfo,
        });
        mockWaitForPrerequisite.mockReset().mockResolvedValueOnce(true);
        const { sending, opening } = await startSend({}, 'starknet--mainnet');

        await act(async () => finishBuild(built));
        await expect(opening?.request).resolves.toBeUndefined();
        // The sheet is still sliding down: opened under it now, the request that comes first would take the focus
        // back to the form's modal and the stack would drop the sheet mid-way.
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 50));
        });
        expect(mockPush).toHaveBeenCalledTimes(1);
        await act(async () => opening?.onClosed?.());
        await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(2));
        const [firstRoute, first] = mockPush.mock.calls[1];
        expect(firstRoute).toBe(EModalSignatureConfirmRoutes.TxConfirm);
        expect(first.unsignedTxs).toEqual([deployment]);
        expect(first.transactionStep).toEqual({ step: 1, total: 2 });

        await act(async () =>
          first.onSuccess?.([{ signedTx: { txid: '0x123' } }] as Parameters<
            NonNullable<IConfirmParams['onSuccess']>
          >[0]),
        );
        await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(3));
        const [secondRoute, second] = mockPush.mock.calls[2];
        expect(secondRoute).toBe(ERootRoutes.ConfirmSheet);
        const { opening: secondOpening } = (
          second as unknown as { params: { params: IConfirmParams } }
        ).params.params;
        await act(async () => {
          finishBuild(built);
          await sending;
        });
        await expect(secondOpening?.request).resolves.toEqual(
          expect.objectContaining({
            unsignedTxs: [built],
            transactionStep: { step: 2, total: 2 },
          }),
        );
      });

      it('asks for nothing first once its sheet was left', async () => {
        const onCancel = jest.fn();
        mockPrerequisite.mockReturnValueOnce({
          unsignedTx: deployment,
          transfersInfo,
        });
        const { sending, opening } = await startSend(
          { onCancel },
          'starknet--mainnet',
        );

        opening?.onLeave();
        await act(async () => {
          finishBuild(built);
          await sending;
        });

        expect(mockPush).toHaveBeenCalledTimes(1);
        expect(mockWaitForPrerequisite).not.toHaveBeenCalled();
        expect(onCancel).toHaveBeenCalledTimes(1);
      });
    });
  });
});
