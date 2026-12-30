/** @jest-environment jsdom */

import { TextDecoder, TextEncoder } from 'util';

import { act, cleanup, render } from '@testing-library/react';

import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import MessageConfirmActions from './MessageConfirmActions';

const mockFooterActions = jest.fn();
const mockSignMessage = jest.fn(async (_params: unknown) => '0xsigned');
const mockDappReject = jest.fn();
const mockReferralService = {
  logReferralCheckboxInteraction: jest.fn(),
  snoozeReferralBanner: jest.fn(),
};
let mockReferralAddress: string | undefined;
let mockIsAccepted = false;
// The new page's footer: nothing to wait for, nothing found.
const mockGuardReady = {
  isChecking: false,
  isWaiting: false,
  lines: [],
  isCard: false,
  isRed: false,
  isTickNeeded: false,
  isGrowing: false,
  isGuarded: false,
  hasFlaggedRow: false,
  key: 'message-1',
  heard: [],
};
let mockGuard = mockGuardReady;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const { Fragment } = jest.requireActual<typeof import('react')>('react');
  return {
    Checkbox: () => null,
    Page: {
      Footer: Fragment,
      FooterActions: (props: unknown) => {
        mockFooterActions(props);
        return null;
      },
    },
    Stack: () => null,
    Toast: { success: jest.fn() },
    usePageNavigation: () => ({ pop: jest.fn() }),
    usePageUnMounted: jest.fn(),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSend: { signMessage: (params: unknown) => mockSignMessage(params) },
    serviceSignature: { addItemFromSignMessage: jest.fn() },
    get serviceHyperliquidReferral() {
      return mockReferralService;
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => ({
  useAccountData: () => ({ network: { impl: 'evm' } }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useDappApproveAction', () => ({
  __esModule: true,
  default: () => ({ resolve: jest.fn(), reject: mockDappReject }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: mockReferralAddress }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useScopedAcknowledgement', () => ({
  useScopedAcknowledgement: () => ({
    isAccepted: mockIsAccepted,
    setAccepted: jest.fn(),
  }),
}));
jest.mock('@onekeyhq/shared/src/utils/messageUtils', () => ({
  validateSignMessageData: jest.fn(),
  validateTypedSignMessageDataV1: jest.fn(),
  validateTypedSignMessageDataV3V4: jest.fn(),
}));
jest.mock('../../hooks/useHyperliquidReferralPromotion', () => ({
  useHyperliquidReferralPromotion: () => ({
    shouldShowReferralCheckbox: !!mockReferralAddress,
    isReferralChecked: !!mockReferralAddress,
    setIsReferralChecked: jest.fn(),
    bindReferralCodeAfterSign: jest.fn(),
  }),
}));
jest.mock('../ConfirmSheet/ConfirmFooterRoom', () => ({
  ConfirmFooterBox: () => null,
  useConfirmFooterOverProps: () => undefined,
}));
jest.mock('../ConfirmSheet/ConfirmModalSize', () => ({
  useConfirmModalFooterProps: () => undefined,
  useIsConfirmWide: () => false,
}));
jest.mock('../ConfirmSheet/ConfirmSheetHeight', () => ({
  ConfirmSheetFooterCurtain: () => null,
  useConfirmSheetFooterProps: () => undefined,
}));
jest.mock('../SignatureConfirmPage/signGuardCard', () => ({
  getSignGuardCardTop: () => 0,
}));
jest.mock('../SignatureConfirmPage/SignGuardCardParts', () => ({
  SignGuardHeard: () => null,
}));
jest.mock('../SignatureConfirmPage/SignGuardFooter', () => ({
  SignGuardFooter: () => null,
  useSignGuardFooter: () => mockGuard,
}));
jest.mock('../SignatureConfirmPage/SignGuardPush', () => ({
  useSignGuardPushFooter: ({
    page,
    renderButton,
  }: {
    page: unknown;
    renderButton: (page: unknown) => unknown;
  }) => ({ button: renderButton(page), isClear: false }),
}));
jest.mock('./useConfirmGlyph', () => ({ useConfirmGlyph: () => undefined }));

describe('MessageConfirmActions on the new page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockReferralAddress = undefined;
    mockIsAccepted = false;
  });
  afterEach(cleanup);

  const confirm = async (
    state: Partial<typeof mockGuardReady>,
    {
      networkId = 'evm--1',
      unsignedMessage = {
        type: EMessageTypesEth.PERSONAL_SIGN,
        message: '0x00',
      },
    }: { networkId?: string; unsignedMessage?: IUnsignedMessage } = {},
  ) => {
    mockGuard = { ...mockGuardReady, ...state };
    render(
      <MessageConfirmActions
        accountId="hd-1--0"
        networkId={networkId}
        unsignedMessage={unsignedMessage}
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="message-1"
        isNewLayout
      />,
    );
    const calls = mockFooterActions.mock.calls as [
      {
        confirmButton?: {
          props: {
            onConfirm: () => void;
            extra?: { props: { onChange: (checked: boolean) => void } };
          };
        };
      },
    ][];
    const button = calls[calls.length - 1][0].confirmButton;
    await act(async () => {
      button?.props.onConfirm();
    });
    return button?.props.extra;
  };

  it('keeps the address for snoozing but omits it from checkbox log calls', async () => {
    mockReferralAddress = 'test-address';
    const checkbox = await confirm({ isCard: true, isTickNeeded: true });
    checkbox?.props.onChange(false);
    expect(
      mockReferralService.logReferralCheckboxInteraction.mock.calls,
    ).toEqual([
      [{ action: 'shown', isChecked: true }],
      [{ action: 'unchecked', isChecked: false }],
    ]);
    expect(mockReferralService.snoozeReferralBanner).toHaveBeenCalledWith({
      userAddress: mockReferralAddress,
    });
    expect(mockSignMessage).not.toHaveBeenCalled();
  });

  it('signs once the check has ended with nothing to accept', async () => {
    await confirm({});
    expect(mockSignMessage).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the check runs', { isChecking: true }],
    ['the check runs again', { isWaiting: true }],
    ['what was found isn’t accepted', { isCard: true, isTickNeeded: true }],
  ])('signs nothing while %s, whatever asks it to', async (_name, state) => {
    await confirm(state);
    expect(mockSignMessage).not.toHaveBeenCalled();
  });

  it('signs past a finding once it is accepted', async () => {
    mockIsAccepted = true;
    await confirm({ isCard: true, isTickNeeded: true });
    expect(mockSignMessage).toHaveBeenCalledTimes(1);
  });

  describe('typed data, checked for real', () => {
    const signer = '0x52908400098527886E0F7030069857D2E4169EE7';
    const typedData = (chainId: number): IUnsignedMessage => {
      const message = JSON.stringify({
        types: {
          EIP712Domain: [
            { name: 'name', type: 'string' },
            { name: 'chainId', type: 'uint256' },
          ],
          Permit: [{ name: 'value', type: 'uint256' }],
        },
        primaryType: 'Permit',
        domain: { name: 'Token', chainId },
        message: { value: '1' },
      });
      return {
        type: EMessageTypesEth.TYPED_DATA_V4,
        message,
        payload: [signer, message],
      };
    };

    beforeEach(() => {
      // The real validator's dependencies need these and jsdom has neither.
      Object.assign(globalThis, { TextDecoder, TextEncoder });
      const mocked = jest.requireMock<{
        validateTypedSignMessageDataV3V4: jest.Mock;
      }>('@onekeyhq/shared/src/utils/messageUtils');
      const actual = jest.requireActual<
        typeof import('@onekeyhq/shared/src/utils/messageUtils')
      >('@onekeyhq/shared/src/utils/messageUtils');
      mocked.validateTypedSignMessageDataV3V4.mockImplementation(
        actual.validateTypedSignMessageDataV3V4,
      );
    });

    it('signs nothing for a chain other than the page’s, and tells the DApp', async () => {
      await confirm(
        {},
        { networkId: 'evm--11155111', unsignedMessage: typedData(1) },
      );
      expect(mockSignMessage).not.toHaveBeenCalled();
      expect(mockDappReject).toHaveBeenCalledWith({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'must match the active chainId "11155111"',
          ),
        }),
      });
    });

    it('signs for the page’s chain', async () => {
      await confirm(
        {},
        { networkId: 'evm--11155111', unsignedMessage: typedData(11_155_111) },
      );
      expect(mockSignMessage).toHaveBeenCalledTimes(1);
      expect(mockDappReject).not.toHaveBeenCalled();
    });
  });
});
