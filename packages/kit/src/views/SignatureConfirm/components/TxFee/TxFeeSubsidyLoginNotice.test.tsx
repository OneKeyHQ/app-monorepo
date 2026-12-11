/** @jest-environment jsdom */
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { TxFeeSubsidyLoginNotice } from './TxFeeSubsidyLoginNotice';

const mockLogin = jest.fn();
const mockClaim = jest.fn<
  Promise<{ isTronResourceAutoClaimed: boolean }>,
  [unknown]
>();
const mockSetParams = jest.fn();
const mockToastSuccess = jest.fn<void, [unknown]>();
const mockToastError = jest.fn<void, [unknown]>();
const mockRefresh = jest.fn();
const mockActions = {
  updateSendTxStatus: jest.fn(),
  updateTxFeeInfoInit: jest.fn(),
};

jest.mock('react-intl', () => {
  const actual = jest.requireActual<typeof import('react-intl')>('react-intl');
  const intl = actual.createIntl({
    locale: 'zh-CN',
    messages: jest.requireActual('@onekeyhq/shared/src/locale/json/zh_CN.json'),
  });
  return { ...actual, useIntl: () => intl };
});
jest.mock('@onekeyhq/components', () => ({
  Toast: {
    success: (params: unknown) => mockToastSuccess(params),
    error: (params: unknown) => mockToastError(params),
  },
  Notice: ({
    type,
    icon,
    title,
    description,
    action,
  }: {
    type: string;
    icon?: string;
    title?: string;
    description?: string;
    action?: {
      primary: string;
      onPrimaryPress: () => void;
      secondary?: string;
      onSecondaryPress?: () => void;
    };
  }) => (
    <div data-testid="fee-notice" data-type={type} data-icon={icon}>
      <span>{title}</span>
      {description ? (
        <span data-testid="notice-description">{description}</span>
      ) : null}
      {action ? (
        <button type="button" onClick={action.onPrimaryPress}>
          {action.primary}
        </button>
      ) : null}
      {action?.secondary ? (
        <button type="button" onClick={action.onSecondaryPress}>
          {action.secondary}
        </button>
      ) : null}
    </div>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth', () => ({
  useOneKeyAuth: () => ({ loginOneKeyId: mockLogin, isLoggedIn: false }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ setParams: mockSetParams }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSignatureConfirm: {
      preActionsBeforeConfirm: (params: unknown) => mockClaim(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm', () => ({
  useSendTxStatusAtom: () => [{}],
  useSignatureConfirmActions: () => ({ current: mockActions }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Prime/components/oneKeyIdLoginToastUtils',
  () => ({
    showOneKeyIdLoginFailedToast: jest.fn(),
  }),
);

const props = {
  accountId: 'sender-account',
  networkId: 'tron--0x2b6653dc',
  unsignedTxs: [{ uuid: 'tx-1', encodedTx: 'original-transaction' }],
  isTronClaim: true,
  loginAvailable: true,
  transferPayload: {
    originalRecipient: 'recipient',
    amountToSend: '42',
    isMaxSend: false,
    isNFT: false,
    tronResourceLoginTxUuid: 'tx-1',
  },
  refreshFee: mockRefresh,
};

describe('the login button on the network fee notice', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLogin.mockResolvedValue(undefined);
    mockClaim.mockResolvedValue({ isTronResourceAutoClaimed: true });
    mockRefresh.mockResolvedValue(undefined);
  });

  it('logs in once, then claims for the original transaction and refreshes its fee', async () => {
    render(<TxFeeSubsidyLoginNotice {...props} />);
    expect(screen.getByText('登录免费领取能量')).toBeTruthy();
    expect(screen.queryByTestId('notice-description')).toBeNull();
    const login = screen.getByRole('button');
    fireEvent.click(login);
    fireEvent.click(login);
    expect(mockLogin).toHaveBeenCalledTimes(1);
    // The login alone delivers no energy: it does not point at the history.
    expect(mockLogin).toHaveBeenCalledWith({ successToastMessage: undefined });
    expect(mockClaim).not.toHaveBeenCalled();
    expect(mockToastSuccess).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(mockSetParams).toHaveBeenCalledWith({
        transferPayload: {
          ...props.transferPayload,
          isTronResourceAutoClaimed: true,
          tronResourceLoginTxUuid: undefined,
        },
      }),
    );
    expect(mockClaim).toHaveBeenCalledTimes(1);
    expect(mockClaim).toHaveBeenCalledWith({
      accountId: props.accountId,
      networkId: props.networkId,
      unsignedTxs: props.unsignedTxs,
    });
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(mockToastSuccess).toHaveBeenCalledTimes(1);
    expect(mockToastSuccess).toHaveBeenCalledWith({
      title: '已领取',
      message: '可在补贴中心查看补贴记录',
    });
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it('says the fee is still self-paid when the claim is turned down', async () => {
    mockClaim.mockResolvedValueOnce({ isTronResourceAutoClaimed: false });
    render(<TxFeeSubsidyLoginNotice {...props} />);
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(mockToastError).toHaveBeenCalledWith({
      title:
        'Unable to claim free energy. The network fee shown is what you pay.',
    });
    expect(mockSetParams).toHaveBeenCalledWith({
      transferPayload: {
        ...props.transferPayload,
        isTronResourceAutoClaimed: false,
        tronResourceLoginTxUuid: undefined,
      },
    });
  });

  it('keeps the self-paid fee and releases confirmation when login is cancelled', async () => {
    mockLogin.mockRejectedValueOnce(new Error('cancelled'));
    render(<TxFeeSubsidyLoginNotice {...props} />);
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() =>
      expect(mockActions.updateSendTxStatus).toHaveBeenLastCalledWith({
        isSubsidyLoginPending: false,
      }),
    );
    expect(mockClaim).not.toHaveBeenCalled();
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(mockSetParams).not.toHaveBeenCalled();
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it('refreshes the actual fee even if the energy request fails', async () => {
    mockClaim.mockRejectedValueOnce(new Error('unavailable'));
    render(<TxFeeSubsidyLoginNotice {...props} />);
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(mockSetParams).toHaveBeenCalledWith({
      transferPayload: {
        ...props.transferPayload,
        tronResourceLoginTxUuid: undefined,
      },
    });
  });

  it('keeps the shortfall, login and top-up inside one notice', async () => {
    const onTopUp = jest.fn();
    const balanceNotice = {
      title: '至少需补充 0.0000002249 ETH',
      description: 'Maximum fee 0.02 ETH',
      onTopUp,
    };
    const { rerender } = render(
      <TxFeeSubsidyLoginNotice
        {...props}
        isTronClaim={false}
        balanceNotice={balanceNotice}
      />,
    );
    const notice = screen.getByTestId('fee-notice');
    expect(within(notice).getByText(balanceNotice.title)).toBeTruthy();
    expect(notice.dataset.type).toBe('success');
    expect(notice.dataset.icon).toBe('GiftOutline');
    expect(within(notice).queryByTestId('notice-description')).toBeNull();
    expect(
      within(notice)
        .getAllByRole('button')
        .map(({ textContent }) => textContent),
    ).toEqual(['登录领取补贴', '充值']);
    fireEvent.click(within(notice).getByRole('button', { name: '充值' }));
    expect(onTopUp).toHaveBeenCalledTimes(1);
    fireEvent.click(
      within(notice).getByRole('button', {
        name: '登录领取补贴',
      }),
    );
    await waitFor(() =>
      expect(mockActions.updateSendTxStatus).toHaveBeenLastCalledWith({
        isSubsidyLoginPending: false,
      }),
    );
    expect(mockLogin).toHaveBeenCalledWith({
      successToastMessage: '可在补贴中心查看补贴记录',
    });
    expect(mockClaim).not.toHaveBeenCalled();
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(mockToastError).not.toHaveBeenCalled();
    rerender(
      <TxFeeSubsidyLoginNotice
        {...props}
        loginAvailable={false}
        balanceNotice={balanceNotice}
      />,
    );
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: '充值' })).toBeTruthy();
    expect(screen.getByTestId('fee-notice').dataset.type).toBe('critical');
    expect(
      within(screen.getByTestId('fee-notice')).getByTestId('notice-description')
        .textContent,
    ).toBe(balanceNotice.description);

    rerender(<TxFeeSubsidyLoginNotice {...props} loginAvailable={false} />);
    expect(screen.queryByTestId('fee-notice')).toBeNull();
  });
});
