import type { IEarnManagePageResponse } from '@onekeyhq/shared/types/staking';

import { resolveProviderWithdrawApproval } from './providerWithdrawApproval';

const mockGetToken = jest.fn<
  Promise<{ logoURI?: string } | undefined>,
  [unknown]
>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceToken: { getToken: (params: unknown) => mockGetToken(params) },
    serviceStaking: { getProtocolDetailsV2: jest.fn() },
  },
}));
jest.mock('@onekeyhq/kit/src/views/Earn/protocols', () => ({
  getEarnProtocol: () => ({ getWithdrawApprovalSource: () => 'managePage' }),
}));

const SHARE = '0xe60106a5cab7e7c64830919d36ab20caaf50ac91';

const managePage = (logoURI?: string) =>
  ({
    withdrawApprove: {
      approveType: 'legacy',
      approveTarget: '0xvault',
      tokenAddress: SHARE,
      inputToken: { symbol: 'XGLD', logoURI, price: '3758.61' },
    },
  }) as unknown as IEarnManagePageResponse;

const resolve = (data: IEarnManagePageResponse) =>
  resolveProviderWithdrawApproval({
    provider: 'unitas',
    networkId: 'evm--56',
    symbol: 'XAUt',
    vault: '0xvault',
    locale: 'en-US',
    currencyId: 'usd',
    managePageData: data,
    protocolList: [],
  });

beforeEach(() => {
  mockGetToken.mockReset();
});

// QA 095: the Earn server named the share of Unitas's gold vault with an
// empty logo, and the redeem box drew the placeholder coin
describe('the logo of the token a withdrawal takes in', () => {
  it('comes from the token service when the Earn server sends none', async () => {
    mockGetToken.mockResolvedValue({ logoURI: 'https://logo/xgld.png' });
    const { withdrawApprove } = await resolve(managePage(''));
    expect(withdrawApprove?.inputToken).toEqual({
      symbol: 'XGLD',
      logoURI: 'https://logo/xgld.png',
      price: '3758.61',
    });
    expect(mockGetToken).toHaveBeenCalledWith({
      accountId: '',
      networkId: 'evm--56',
      tokenIdOnNetwork: SHARE,
      tokenInfoOnly: true,
    });
  });

  it("stays the server's own when it sends one", async () => {
    const { withdrawApprove } = await resolve(managePage('https://own.png'));
    expect(withdrawApprove?.inputToken?.logoURI).toBe('https://own.png');
    expect(mockGetToken).not.toHaveBeenCalled();
  });

  it('leaves the form as it is when the token service has none or fails', async () => {
    mockGetToken.mockRejectedValue(new Error('offline'));
    const failed = await resolve(managePage(undefined));
    expect(failed.withdrawApprove?.inputToken?.logoURI).toBeUndefined();
    expect(failed.withdrawApprovalUnavailable).toBe(false);
    mockGetToken.mockResolvedValue({});
    const none = await resolve(managePage(''));
    expect(none.withdrawApprove?.inputToken?.logoURI).toBe('');
  });
});
