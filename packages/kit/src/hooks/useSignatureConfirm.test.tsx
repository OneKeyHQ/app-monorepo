/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  EModalRoutes,
  EModalSignatureConfirmRoutes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import { useSignatureConfirm } from './useSignatureConfirm';

const mockPush = jest.fn();
const mockPushModal = jest.fn();
const mockPushConfirmSheet = jest.fn();
const mockPreActionsBeforeConfirm = jest.fn(
  async (_params: unknown): Promise<Record<string, never>> => ({}),
);
const mockDevSettings = {
  enabled: false,
  settings: { newConfirmLayout: false },
};

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('./useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    push: mockPush,
    pushModal: mockPushModal,
    pushConfirmSheet: mockPushConfirmSheet,
  }),
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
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

const mockPrepareUnsignedTx = jest.fn<Promise<unknown>, [unknown]>();
const mockReleaseUnsignedTxs = jest.fn(async (_params: unknown) => undefined);

jest.mock('../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSignatureConfirm: {
      preActionsBeforeConfirm: async (
        params: unknown,
      ): Promise<Record<string, never>> => mockPreActionsBeforeConfirm(params),
    },
    serviceSend: {
      prepareSendConfirmUnsignedTx: (params: unknown) =>
        mockPrepareUnsignedTx(params),
      releaseUnsignedTxs: (params: unknown) => mockReleaseUnsignedTxs(params),
    },
  },
}));

describe('useSignatureConfirm', () => {
  const unsignedTx = {} as IUnsignedTxPro;

  beforeEach(() => {
    jest.clearAllMocks();
  });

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

  describe('the wallet send on iPhone with the new confirm page', () => {
    beforeEach(() => {
      mockPlatformEnv.isNativeIOS = true;
      mockPlatformEnv.isNativeIOSPad = false;
      mockDevSettings.enabled = true;
      mockDevSettings.settings.newConfirmLayout = true;
    });
    afterEach(() => {
      mockPlatformEnv.isNativeIOS = false;
      mockDevSettings.enabled = false;
      mockDevSettings.settings.newConfirmLayout = false;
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
      mockPrepareUnsignedTx.mockResolvedValueOnce(unsignedTx);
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
      expect(mockPrepareUnsignedTx).toHaveBeenCalledWith(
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
        mockPrepareUnsignedTx.mockImplementation(
          () =>
            new Promise((resolve, reject) => {
              finishBuild = resolve;
              failBuild = reject;
            }),
        );
      });

      const startSend = async (callbacks: {
        onCancel?: () => void;
        onFail?: (error: Error) => void;
      }) => {
        const { result } = renderHook(() =>
          useSignatureConfirm({
            accountId: 'account-id',
            networkId: 'network-id',
          }),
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
        const pushed = mockPush.mock.calls[0]?.[1] as
          | {
              params: {
                params: {
                  unsignedTxs: IUnsignedTxPro[];
                  opening?: {
                    preview: unknown;
                    request: Promise<unknown>;
                    onLeave: () => void;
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
    });
  });
});
