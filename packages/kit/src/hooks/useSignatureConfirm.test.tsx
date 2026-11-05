/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  EModalRoutes,
  EModalSignatureConfirmRoutes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';

import { useSignatureConfirm } from './useSignatureConfirm';

const mockPush = jest.fn();
const mockPushModal = jest.fn();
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
  },
}));

const mockPlatformEnv = jest.requireMock<{
  default: { isNativeIOS: boolean; isNativeIOSPad: boolean };
}>('@onekeyhq/shared/src/platformEnv').default;

jest.mock('../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSignatureConfirm: {
      preActionsBeforeConfirm: async (
        params: unknown,
      ): Promise<Record<string, never>> => mockPreActionsBeforeConfirm(params),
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

    it('keeps several requests, and the iPad, on the form’s own stack', async () => {
      await sendFromForm([unsignedTx, unsignedTx]);
      mockPlatformEnv.isNativeIOSPad = true;
      await sendFromForm();

      expect(mockPush).toHaveBeenCalledTimes(2);
      for (const [routeName, params] of mockPush.mock.calls) {
        expect(routeName).toBe(EModalSignatureConfirmRoutes.TxConfirm);
        expect(params).not.toHaveProperty('isOverSendForm');
      }
    });
  });
});
