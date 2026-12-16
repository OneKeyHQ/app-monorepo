/** @jest-environment jsdom */

import type { ComponentProps, PropsWithChildren } from 'react';

import { act, cleanup, render } from '@testing-library/react';

import { validateTypedSignMessageDataV3V4 } from '@onekeyhq/shared/src/utils/messageUtils';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import MessageConfirmActions from './MessageConfirmActions';

const mockFooterActions = jest.fn();
const mockAddItemFromSignMessage = jest
  .fn<Promise<void>, [unknown]>()
  .mockResolvedValue(undefined);
const mockResolve = jest.fn();
const mockSignMessage = jest.fn(async (_params: unknown) => ({
  signature: '0xsigned',
  history: {
    message: '0x00',
    signingContext: { method: EMessageTypesEth.PERSONAL_SIGN },
  },
}));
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
  return {
    Checkbox: () => null,
    Page: {
      Footer: ({ children }: PropsWithChildren) => <>{children}</>,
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
    serviceSend: {
      signMessageWithHistory: (params: unknown) => mockSignMessage(params),
    },
    serviceSignature: {
      addItemFromSignMessage: (params: unknown) =>
        mockAddItemFromSignMessage(params),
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
  default: () => ({ resolve: mockResolve, reject: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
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
    shouldShowReferralCheckbox: false,
    isReferralChecked: false,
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
    mockIsAccepted = false;
  });
  afterEach(cleanup);

  const confirm = async (
    state: Partial<typeof mockGuardReady>,
    messageProps?: Pick<
      ComponentProps<typeof MessageConfirmActions>,
      'unsignedMessage' | 'originalUnsignedMessage'
    >,
    layoutProps?: Pick<
      ComponentProps<typeof MessageConfirmActions>,
      'isMessageSignerBlocked' | 'isNewLayout'
    >,
  ) => {
    mockGuard = { ...mockGuardReady, ...state };
    render(
      <MessageConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        unsignedMessage={{
          type: EMessageTypesEth.PERSONAL_SIGN,
          message: '0x00',
        }}
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="message-1"
        isNewLayout
        {...messageProps}
        {...layoutProps}
      />,
    );
    const calls = mockFooterActions.mock.calls as [
      {
        confirmButton?: {
          props: { onConfirm: () => void; isBlocked: boolean };
        };
        confirmButtonProps?: { disabled: boolean };
        onConfirm?: () => Promise<void>;
      },
    ][];
    const footer = calls[calls.length - 1][0];
    await act(async () => {
      if (footer.confirmButton) {
        footer.confirmButton.props.onConfirm();
      } else {
        await footer.onConfirm?.();
      }
    });
    return footer;
  };

  it('signs once the check has ended with nothing to accept', async () => {
    await confirm({});
    expect(mockSignMessage).toHaveBeenCalledTimes(1);
    expect(mockResolve).toHaveBeenCalledWith({ result: '0xsigned' });
    expect(mockAddItemFromSignMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        message: '0x00',
        signingContext: { method: EMessageTypesEth.PERSONAL_SIGN },
      }),
    );
  });

  it('validates the displayed typed data and submits it with the original request', async () => {
    const type = EMessageTypesEth.TYPED_DATA_V4;
    const address = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const original = '{"message":{"value1":"5","proof":null}}';
    const confirmed = '{"message":{"value":"5","value1":"5","proof":null}}';
    const unsignedMessage = {
      type,
      message: confirmed,
      payload: [address, confirmed],
    };
    const originalUnsignedMessage = {
      type,
      message: original,
      payload: [address, original],
    };
    await confirm({}, { unsignedMessage, originalUnsignedMessage });
    expect(validateTypedSignMessageDataV3V4).toHaveBeenCalledWith(
      unsignedMessage,
      '1',
      'evm',
    );
    expect(mockSignMessage).toHaveBeenCalledWith({
      unsignedMessage: originalUnsignedMessage,
      confirmedMessage: confirmed,
      networkId: 'evm--1',
      accountId: 'hd-1--0',
    });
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

  it.each([true, false])(
    'blocks signing while the signer lookup is unresolved (new layout: %s)',
    async (isNewLayout) => {
      const footer = await confirm({}, undefined, {
        isNewLayout,
        isMessageSignerBlocked: true,
      });
      expect(
        isNewLayout
          ? footer.confirmButton?.props.isBlocked
          : footer.confirmButtonProps?.disabled,
      ).toBe(true);
      expect(mockSignMessage).not.toHaveBeenCalled();
    },
  );
});
